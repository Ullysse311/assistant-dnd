/* Service worker du Grimoire de la Guilde.
   - Coquille (index.html, dist/app.js, dist/app.css, manifeste, icônes) : mise en cache à l'installation,
     servie depuis le cache puis rafraîchie en arrière-plan.
   - Dictionnaires (/lang/<langue>.json?v=<version>) : mis en cache au passage, à l'adresse exacte (version comprise) :
     jamais le dictionnaire d'une autre version de l'appli.
   - Données SRD (data/*.json) : cache d'abord tant que la version de l'appli ne change pas ; après une mise à jour, réseau d'abord
     (les corrections de règles se voient tout de suite), l'ancienne copie restant le repli hors ligne.
   - Polices (fonts/*) hébergées par le Grimoire : cache d'abord (elles ne changent pas).
   - Notifications push : affichage (événement push) et ouverture de la bonne page au clic.
   - /api : toujours le réseau ; JAMAIS de mise en cache des réponses (elles sont authentifiées).
     Sans réseau, une requête /api reçoit 503 { error: { code: 'offline' } } (le client met alors l'écriture en file).
   La version vient de l'URL d'enregistrement (sw.js?v=<empreinte du build>). */
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const SHELL = `gdg-shell-${VERSION}`;
const DATA = 'gdg-data-v1';
// (les dictionnaires /lang/*.json ne sont pas préchargés : seul celui de la langue utilisée entre en cache, au passage)
const SHELL_FILES = ['./', 'index.html', 'dist/app.js', 'dist/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // 'no-cache' : revalidation auprès du serveur (304 si la page vient de les charger) au lieu d'un second téléchargement
    await cache.addAll(SHELL_FILES.map((u) => new Request(u, { cache: 'no-cache' })));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL, DATA]);
    for (const k of await caches.keys()) if (k.startsWith('gdg-') && !keep.has(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => { if (event.data === 'skipWaiting') self.skipWaiting(); });

const offline = () => new Response(JSON.stringify({ error: { code: 'offline', message: 'Hors ligne.' } }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

/** Données SRD : la copie en cache n'est servie d'emblée que si elle vient de cette version de l'appli ; après une mise à jour,
 *  le réseau d'abord (revalidation, 304 si rien n'a changé), et l'ancienne copie seulement hors ligne. Ainsi les corrections
 *  de règles d'une nouvelle version se voient dès le premier chargement, sans perdre le mode hors ligne. */
async function data(request, event) {
  const cache = await caches.open(DATA);
  const hit = await cache.match(request);
  const net = fetch(new Request(request, { cache: 'no-cache' })).then(async (res) => {
    if (res.ok) {
      const h = new Headers(res.headers); h.set('x-gdg-build', VERSION);
      await cache.put(request, new Response(await res.clone().blob(), { status: res.status, statusText: res.statusText, headers: h }));
    }
    return res;
  }).catch(() => null);
  if (hit && hit.headers.get('x-gdg-build') === VERSION) { event.waitUntil(net); return hit; }
  return (await net) || hit || new Response('', { status: 504 });
}

/** Adresse versionnée (?v=<version>) : la copie en cache à cette adresse exacte, sinon le réseau (mis en cache). */
async function exact(cacheName, request) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request).catch(() => null);
  if (res && res.ok) await cache.put(request, res.clone());
  return res || new Response('', { status: 504 });
}

/** Cache d'abord, réseau en arrière-plan (stale-while-revalidate). */
async function swr(cacheName, request, event) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request, { ignoreSearch: cacheName === SHELL });
  const net = fetch(request).then((res) => { if (res.ok || res.type === 'opaque') cache.put(request, res.clone()); return res; }).catch(() => null);
  if (hit) { event.waitUntil(net); return hit; }
  return (await net) || new Response('', { status: 504 });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') {
    // écritures vers /api : réseau seulement, réponse « hors ligne » normalisée si le réseau manque
    if (new URL(req.url).pathname.startsWith('/api/')) event.respondWith(fetch(req).catch(offline));
    return;
  }
  const url = new URL(req.url);
  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/api/')) {
      // flux temps réel : on ne s'en mêle pas
      if (req.headers.get('accept')?.includes('text/event-stream')) return;
      event.respondWith(fetch(req).catch(offline));
      return;
    }
    if (url.pathname.startsWith('/mcp') || url.pathname.startsWith('/.well-known') || ['/authorize', '/token', '/register', '/revoke'].includes(url.pathname)) return;
    if (req.mode === 'navigate') {
      // réseau d'abord pour la page (nouvelle version tout de suite), repli sur la coquille en cache
      // un Wi-Fi de salle qui ne répond pas : au bout de 3,5 s, la coquille en cache (si elle existe) plutôt qu'une attente sans fin
      const shell = async () => (await caches.match('index.html', { ignoreSearch: true })) || (await caches.match('./'));
      event.respondWith((async () => {
        const net = fetch(req);
        const late = new Promise((resolve) => setTimeout(() => resolve(null), 3500));
        const first = await Promise.race([net.catch(() => null), late]);
        if (first) return first;
        return (await shell()) || (await net.catch(() => null)) || offline();
      })());
      return;
    }
    if (url.pathname.startsWith('/lang/')) { event.respondWith(exact(SHELL, req)); return; }
    if (url.pathname.includes('/data/') && url.pathname.endsWith('.json')) { event.respondWith(data(req, event)); return; }
    if (url.pathname.startsWith('/fonts/')) { event.respondWith(swr(DATA, req, event)); return; }
    if (/\/(dist|icons)\/|manifest\.webmanifest$/.test(url.pathname)) event.respondWith(swr(SHELL, req, event));
  }
});

// ---------------------------------------------------------------- notifications push
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { title: 'Grimoire', body: event.data ? event.data.text() : '' }; }
  const title = d.title || 'Grimoire de la Guilde';
  event.waitUntil((async () => {
    // pas de doublon si l'appli est ouverte et visible : elle affiche déjà la notification en temps réel
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.some((w) => w.visibilityState === 'visible' && w.focused)) return;
    await self.registration.showNotification(title, {
      body: d.body || '', icon: 'icons/icon-192.png', badge: 'icons/icon-192.png',
      tag: d.kind === 'your_turn' ? 'gdg-your-turn' : `gdg-${d.kind || 'info'}-${(d.payload && (d.payload.entryId || d.payload.combatId)) || ''}`,
      renotify: d.kind === 'your_turn', requireInteraction: d.kind === 'your_turn',
      data: { url: d.url || '/', kind: d.kind, payload: d.payload, campaignId: d.campaignId },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  let url = data.url || '/';
  const p = data.payload || {};
  if (data.campaignId) {
    if (p.entryId) url = `/#/c/${data.campaignId}/e/${p.entryId}`;
    else if (data.kind === 'your_turn') url = `/#/c/${data.campaignId}/combat`;
  }
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) { await w.focus(); try { await w.navigate(new URL(url, self.location.origin).href); } catch (e) { w.postMessage({ type: 'navigate', url }); } return; }
    }
    await self.clients.openWindow(url);
  })());
});

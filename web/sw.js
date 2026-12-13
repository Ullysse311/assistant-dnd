/* Service worker du Grimoire de la Guilde.
   - Coquille (index.html, manifeste, icônes) et client de CETTE version (dist/app.js, dist/app.css et tous les morceaux
     dist/chunks/*, liste lue dans dist/build.json) : mis en cache à l'installation, puis servis depuis le cache. Un écran
     chargé à la demande (2.7) est donc disponible hors ligne dès la première visite. Un morceau à empreinte (même nom =
     même contenu) déjà en cache pour une version précédente est repris au lieu d'être retéléchargé.
     La nouvelle version est repérée par la page (dist/build.json, jamais mis en cache) : elle enregistre alors
     sw.js?v=<nouvelle version>, qui s'installe et attend « Recharger ».
   - Dictionnaires (/lang/<langue>.json?v=<version>) : mis en cache au passage, à l'adresse exacte (version comprise) :
     jamais le dictionnaire d'une autre version de l'appli.
   - Données SRD (data/*.json) : cache d'abord tant que la version de l'appli ne change pas ; après une mise à jour, réseau d'abord
     (les corrections de règles se voient tout de suite), l'ancienne copie restant le repli hors ligne.
   - Polices (fonts/*) hébergées par le Grimoire : cache d'abord (elles ne changent pas).
   - Notifications push : affichage (événement push) et ouverture de la bonne page au clic.
   - /api : toujours le réseau d'abord. 3.2 (lot 10, UX10, hors ligne de table) : les lectures de la liste LECTURES
     (compte, campagnes, fiches et leur chronique, entrées et notes, membres, réglages, couverture, sessions, combat en
     cours, dons, demandes, sondages, notifications, messages à tous) que le compte a VRAIMENT faites sont gardées dans un cache propre au compte (gdg-api-<compte>), tel
     que le serveur les a rendues (donc projetées pour lui : rien d'un autre joueur au-delà de ce qu'il voyait déjà) ;
     sans réseau, la dernière copie est rendue avec l'en-tête x-gdg-copie (date de la copie). Rien n'est lu à l'avance.
     Le compte est noté par la page (/__gdg-owner dans gdg-data-v1) et vérifié sur chaque réponse de /api/me : un autre
     compte, une session finie (401) ou la déconnexion effacent toutes les copies. Une copie de plus de 30 jours n'est
     plus rendue. Jamais : secrets, administration, export, IA, flux temps réel, jetons.
     Sans réseau ni copie, une requête /api reçoit 503 { error: { code: 'offline' } } (le client met alors l'écriture en file).
   La version est celle que le serveur écrit en tête de ce fichier (self.GDG_BUILD, 4.0.1), sinon celle de l'URL
   d'enregistrement (sw.js?v=<empreinte du build>).
   4.0.1 (demande du 13 déc. 2026 : chacun doit voir la nouvelle interface dès son prochain accès) : le serveur sert ce
   fichier avec l'empreinte du build en tête, quelle que soit l'adresse d'enregistrement ; le contrôle de mise à jour que
   le navigateur fait à chaque visite trouve donc un nouveau service worker même sous l'adresse d'une ancienne version.
   Il s'active aussitôt installé (plus d'attente de « Recharger ») ; à son activation, les caches des versions précédentes
   sont effacés et les onglets ouverts se rechargent sur la nouvelle version. Une fois par appareil (REMISE), tous les
   caches sont vidés, copies de lecture et données SRD comprises (seuls restent le compte et la langue notés par la page). */
const VERSION = (typeof self.GDG_BUILD === 'string' && /^[\w.-]{1,40}$/.test(self.GDG_BUILD) && self.GDG_BUILD) || new URL(self.location.href).searchParams.get('v') || 'dev';
// 4.0.1 : remise à zéro complète des caches, une fois par appareil (marque /__gdg-remise dans gdg-data-v1) ; une valeur
// plus grande dans une version future refait la remise
const REMISE = '1';
const MARQUE_REMISE = '/__gdg-remise';
// notes de la page gardées par la remise : le compte dont on garde les lectures (core/api.js) et la langue (core/i18n.js)
const NOTES = new Set(['/__gdg-owner', '/__gdg-lang']);
const SHELL = `gdg-shell-${VERSION}`;
const DATA = 'gdg-data-v1';
// (les dictionnaires /lang/*.json ne sont pas préchargés : seul celui de la langue utilisée entre en cache, au passage)
// icônes d'onglet des huit familles de thèmes (3.0 ; core/theme.js les pose quand le thème change) : en cache dès
// l'installation, sinon hors ligne l'icône de la famille répond 504
const FAMILLES = ['registre', 'registre-nuit', 'grimoire', 'atlas', 'forge', 'feerique', 'taverne', 'antre-mj'];
// 4.0 premium : le sprite Lucide dessine les icônes de la coquille sur chaque écran (core/icons.js, lucide()) : en cache
// dès l'installation, sinon hors ligne l'en-tête et la barre perdent leurs icônes
const SHELL_FILES = ['./', 'index.html', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
  'icons/lucide.svg', ...FAMILLES.map((f) => `icons/famille-${f}.svg`)];
const HASHED = /^dist\/chunks\//;
// 3.2 (UX10) : lectures gardées pour le hors ligne (réponses du serveur à CE compte, au fil de ses lectures)
const API_PREFIX = 'gdg-api-';
const LECTURES = [
  /^\/api\/me$/, /^\/api\/campaigns$/, /^\/api\/notifications$/, /^\/api\/announcements$/,
  /^\/api\/campaigns\/[\w-]+$/,
  /^\/api\/campaigns\/[\w-]+\/(?:characters|entries|members|prefs|couverture|first-steps|homebrew|gifts|roll-requests|polls|recaps|season|book|pantheon|combat)(?:\/[\w-]+)?$/,
  /^\/api\/campaigns\/[\w-]+\/characters\/[\w-]+\/chronicle$/,
  /^\/api\/campaigns\/[\w-]+\/sessions\/live$/,
  // 4.0 (finitions-c) : accueil d'un espace (« quoi de neuf » depuis ta dernière visite, views/_hub.js)
  /^\/api\/campaigns\/[\w-]+\/hubs\/[\w-]+$/,
  // 4.0.2 (accueil-campagnes) : de quoi habiller les cartes de l'écran des campagnes (services/hall.js)
  /^\/api\/me\/hall$/,
];
// lectures dont la recherche ne fait que régler un détail (?seen=… : depuis quand compter les nouveautés) : hors ligne,
// la dernière copie de la même adresse sert, quelle que soit sa recherche (la visite d'une page change ?seen=)
const SANS_RECHERCHE = /^\/api\/campaigns\/[\w-]+\/hubs\/[\w-]+$/;
const JAMAIS = /secret|token|admin|export|\/ai(?:\/|$)|events|2fa|mfa|discord|slack|invites|display-tokens/;
const COPIE_MAX_MS = 30 * 864e5;
const COPIES_MAX = 400;
const lisible = (url) => !JAMAIS.test(url.pathname) && LECTURES.some((re) => re.test(url.pathname));
let owner = { id: null, at: 0 };
/** Compte noté par la page (relu au plus toutes les 5 secondes). */
async function compte() {
  if (Date.now() - owner.at < 5000) return owner.id;
  let id = null;
  try { const r = await (await caches.open(DATA)).match('/__gdg-owner'); id = r ? (await r.text()).trim() || null : null; } catch (e) { /* */ }
  owner = { id: id && /^[\w-]{1,40}$/.test(id) ? id : null, at: Date.now() };
  return owner.id;
}
/** Efface les copies de lecture (toutes, ou toutes sauf celles de `garder`). */
async function oublier(garder = null) {
  for (const k of await caches.keys()) if (k.startsWith(API_PREFIX) && k !== `${API_PREFIX}${garder}`) await caches.delete(k);
  if (!garder) { try { await (await caches.open(DATA)).delete('/__gdg-owner'); } catch (e) { /* */ } owner = { id: null, at: Date.now() }; }
}
/** Lecture /api : réseau d'abord ; copie gardée pour le compte ; sans réseau, la copie (x-gdg-copie) ou 503. */
async function lecture(req, url) {
  const id = await compte();
  const net = await fetch(req).catch(() => null);
  if (net) {
    if (url.pathname === '/api/me') {
      // le compte réel de la session : un autre compte ou plus de session → aucune copie d'un autre ne reste
      if (net.status === 401) await oublier();
      else if (net.ok && id) {
        try { const me = await net.clone().json(); if (me?.user?.id && me.user.id !== id) { await oublier(); return net; } } catch (e) { /* */ }
      }
    }
    if (net.ok && id && lisible(url) && !(net.headers.get('cache-control') || '').includes('private-no-offline')) {
      try {
        const cache = await caches.open(`${API_PREFIX}${id}`);
        const h = new Headers(net.headers); h.set('x-gdg-at', new Date().toISOString());
        await cache.put(req, new Response(await net.clone().blob(), { status: net.status, statusText: net.statusText, headers: h }));
        const keys = await cache.keys();
        if (keys.length > COPIES_MAX) for (const k of keys.slice(0, keys.length - COPIES_MAX)) await cache.delete(k);
      } catch (e) { /* stockage plein : la lecture reste servie */ }
    }
    return net;
  }
  if (id && lisible(url)) {
    try {
      const cache = await caches.open(`${API_PREFIX}${id}`);
      let hit = await cache.match(req, { ignoreVary: true });
      if (!hit && SANS_RECHERCHE.test(url.pathname)) {
        // la plus récente des copies de cette adresse
        const at = (r) => Date.parse(r.headers.get('x-gdg-at') || '') || 0;
        hit = (await cache.matchAll(req, { ignoreVary: true, ignoreSearch: true })).sort((a, b) => at(b) - at(a))[0];
      }
      const at = hit?.headers.get('x-gdg-at');
      if (hit && at && Date.now() - Date.parse(at) < COPIE_MAX_MS) {
        const h = new Headers(hit.headers); h.set('x-gdg-copie', at);
        return new Response(await hit.blob(), { status: hit.status, statusText: hit.statusText, headers: h });
      }
    } catch (e) { /* */ }
  }
  return offline();
}

/** Langue de l'interface : notée par la page (core/i18n.js, cache gdg-data-v1, adresse /__gdg-lang), sinon celle du navigateur. */
async function langueDeLaPage() {
  try {
    const r = await (await caches.open(DATA)).match('/__gdg-lang');
    const l = r ? (await r.text()).trim() : '';
    if (l === 'fr' || l === 'en') return l;
  } catch (e) { /* stockage indisponible */ }
  return String(self.navigator?.language || 'fr').toLowerCase().startsWith('en') ? 'en' : 'fr';
}

/** Fichiers du client de la version servie (dist/build.json, 2.7) ; sans liste (client plus ancien) : app.js et app.css.
 *  3.0 (UX13) : plus les textes de chaque écran dans la langue de la page (build.json « textes ») ; ceux de l'autre langue
 *  viennent à la demande, au passage (fichiers à empreinte). */
async function clientFiles() {
  try {
    const r = await fetch('dist/build.json', { cache: 'no-store' });
    const b = r.ok ? await r.json() : null;
    const ok = (f) => typeof f === 'string' && /^[\w./-]+$/.test(f) && !f.includes('..');
    if (Array.isArray(b?.files) && b.files.length) {
      const textes = b.textes?.[await langueDeLaPage()];
      return [...b.files, ...(Array.isArray(textes) ? textes : [])].filter(ok).map((f) => `dist/${f}`);
    }
  } catch (e) { /* hors ligne ou ancien serveur */ }
  return ['dist/app.js', 'dist/app.css'];
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    const files = await clientFiles();
    // morceaux à empreinte déjà en cache (version précédente, ou chargés par la page avant l'installation) : repris tels quels
    const fetchList = [];
    for (const f of files) {
      if (HASHED.test(f)) {
        const hit = await caches.match(f);
        if (hit) { await cache.put(f, hit); continue; }
      }
      fetchList.push(f);
    }
    // 'no-cache' : revalidation auprès du serveur (304 si la page vient de les charger) au lieu d'un second téléchargement ;
    // un fichier à empreinte ne change jamais : le cache HTTP du navigateur suffit
    await cache.addAll([...SHELL_FILES, ...fetchList].map((u) => new Request(u, { cache: HASHED.test(u) ? 'default' : 'no-cache' })));
    // 4.0.1 : actif dès qu'il est prêt (les onglets ouverts sont rechargés à l'activation)
    await self.skipWaiting();
  })());
});

/** La remise complète (REMISE) est-elle déjà faite sur cet appareil ? */
async function remiseFaite() {
  try { const r = await (await caches.open(DATA)).match(MARQUE_REMISE); return !!r && (await r.text()).trim() === REMISE; } catch (e) { return false; }
}

self.addEventListener('activate', (event) => {
  const fin = (async () => {
    const cles = await caches.keys();
    // une version précédente était là (son cache de coquille) : c'est une mise à jour, les onglets ouverts se rechargent
    const miseAJour = cles.some((k) => k.startsWith('gdg-shell-') && k !== SHELL);
    if (!(await remiseFaite())) {
      // 4.0.1 : remise complète, une fois par appareil : tout sauf la coquille de cette version (anciennes coquilles,
      // copies de lecture, données SRD, polices). Restent les notes de la page (NOTES) : elle ne note le compte qu'à la
      // connexion, parfois pendant cette activation même ; sans lui, plus aucune copie hors ligne jusqu'à la prochaine
      for (const k of cles) if (k !== SHELL && k !== DATA) await caches.delete(k);
      try {
        const d = await caches.open(DATA);
        for (const r of await d.keys()) if (!NOTES.has(new URL(r.url).pathname)) await d.delete(r);
        await d.put(MARQUE_REMISE, new Response(REMISE, { headers: { 'Content-Type': 'text/plain' } }));
      } catch (e) { /* stockage plein */ }
    } else {
      // 3.2 (UX10) : les copies de lecture du compte (gdg-api-<compte>) survivent à une mise à jour de l'appli
      const keep = new Set([SHELL, DATA]);
      for (const k of cles) if (k.startsWith('gdg-') && !keep.has(k) && !k.startsWith(API_PREFIX)) await caches.delete(k);
    }
    await self.clients.claim();
    return miseAJour;
  })();
  event.waitUntil(fin);
  // les onglets ouverts tournaient sur l'ancienne version (son programme, ses feuilles) : rechargés sur la nouvelle. Hors
  // de waitUntil : la navigation d'un onglet passe par ce service worker, qui ne répond qu'une fois activé (attendre la
  // navigation pendant l'activation la bloquerait)
  fin.then((maj) => (maj ? rechargerOnglets() : null)).catch(() => {});
});

/** Recharge les onglets de l'appli sur la nouvelle version. L'adresse porte ?maj=<version> : vers la même adresse à # près,
 *  le navigateur ne ferait que suivre le #, sans recharger (main.js retire la marque de la barre d'adresse). Si le
 *  navigateur refuse, la page (4.0.1 et après) se recharge elle-même sur le message « gdg-recharger ». */
async function rechargerOnglets() {
  for (const w of await self.clients.matchAll({ type: 'window' })) {
    let u;
    try { u = new URL(w.url); u.searchParams.set('maj', VERSION); } catch (e) { continue; }
    w.navigate(u.href).catch(() => w.postMessage({ type: 'gdg-recharger' }));
  }
}

self.addEventListener('message', (event) => {
  if (event.data === 'skipWaiting') self.skipWaiting();
  // 3.2 (UX10) : la page vient de noter (ou d'effacer) le compte : relu tout de suite
  else if (event.data?.type === 'gdg-owner') owner = { id: null, at: 0 };
});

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

/** Client de cette version (dist/app.js, dist/app.css) : la copie de la coquille, sinon le réseau. Jamais remplacé en
 *  arrière-plan : app.js et ses morceaux restent de la même version (une nouvelle version passe par un nouveau service worker). */
async function shellFirst(request) {
  const cache = await caches.open(SHELL);
  const hit = await cache.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request).catch(() => null);
  if (res && res.ok) await cache.put(request, res.clone());
  return res || new Response('', { status: 504 });
}

/** Morceau à empreinte (dist/chunks) : n'importe quelle copie en cache (même nom = même contenu), sinon le réseau. */
async function immutable(request) {
  const hit = await caches.match(request, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(request).catch(() => null);
  if (res && res.ok) await (await caches.open(SHELL)).put(request, res.clone());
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
      event.respondWith(lecture(req, url));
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
    if (url.pathname.startsWith('/dist/')) {
      // dist/build.json : réseau seulement (c'est par lui que la page repère une nouvelle version)
      if (url.pathname === '/dist/build.json' || url.pathname.endsWith('.map')) return;
      if (url.pathname.startsWith('/dist/chunks/')) { event.respondWith(immutable(req)); return; }
      if (url.pathname.startsWith('/dist/i18n-')) { event.respondWith(exact(SHELL, req)); return; }
      event.respondWith(shellFirst(req));
      return;
    }
    if (/\/icons\/|manifest\.webmanifest$/.test(url.pathname)) event.respondWith(swr(SHELL, req, event));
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

/* Client de l'API REST : fetch JSON, en-tête anti-CSRF X-Grimoire: 1, erreurs normalisées (ApiError),
   401 → écran de connexion, file d'attente hors ligne persistée (Idempotency-Key, rejeu au retour du réseau),
   client SSE /api/campaigns/:cid/events avec reconnexion, état de synchro pour l'indicateur.
   3.2 (lot 10, UX10, hors ligne de table) : logique de la file dans core/file-logique.js (ordre, opération en cours
   d'envoi jamais remplacée, versions rebasées, conflits gardés avec les deux versions dans gdg.conflits) ; une lecture
   servie par la copie du service worker (en-tête x-gdg-copie) laisse l'état « hors ligne » avec la date de la copie.
   En mode démo (?mock=1), toutes les requêtes vont au faux serveur de mock.js. 3.0 (UX13) : ce faux serveur (et le
   moteur de règles qu'il emporte) n'est plus dans le socle : main.js le charge seulement en mode démo et le branche par
   api.useMock(). */
import { uid, ls, sleep } from './util.js';
import { t, has } from './i18n.js';
import { envoiSansFlou, ajouterFlou } from './flou.js';
import { enfiler, prochaine, sans, issue, rebaser, conflit, corpsGarder } from './file-logique.js';

/** Faux serveur de la démo : une place vide tant que main.js n'a pas chargé core/mock.js. */
let mock = { enabled: false, offline: false };

export class ApiError extends Error {
  constructor(status, code, message, data) {
    super(message || code || `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status; this.code = code || 'error'; this.data = data;
    /** Pour un 409 : version actuelle renvoyée par le serveur. */
    this.current = data?.error?.current;
  }
  get offline() { return this.status === 0 || this.code === 'offline'; }
}

const WRITE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const Q_KEY = 'gdg.queue';
const C_KEY = 'gdg.conflits';
const TIMEOUT = 20000;
const lireListe = (k) => { const v = ls.get(k, []); return Array.isArray(v) ? v : []; };
let queue = lireListe(Q_KEY);
/** 3.2 (UX10) : modifications refusées parce que l'entrée a changé entre-temps (les deux versions, jusqu'au choix). */
let conflicts = lireListe(C_KEY);
/** Opérations en cours d'envoi (jamais remplacées ni retirées pendant l'envoi). */
const enCours = new Set();
/** Date de la plus ancienne copie hors ligne affichée (lectures rendues par le service worker), ou null. */
let copyAt = null;
let conflictHandler = null;
let flushing = false;
let netDown = false;
let unauthorizedHandler = null;
let mfaRequiredHandler = null; // 2.7 (A4) : double authentification obligatoire et pas encore activée (403 mfa_required)
let queueErrorHandler = null;
/** Propriétaire de la file : chaque saisie hors ligne n'est rejouée que pour la personne qui l'a faite (appareil partagé). */
let ownerOf = () => null;
const syncListeners = new Set();
const eventListeners = new Set();

const norm = (path) => (path.startsWith('/api') ? path : '/api' + (path.startsWith('/') ? path : '/' + path));
const saveQueue = () => { ls.set(Q_KEY, queue); emitSync(); };
const saveConflicts = () => { ls.set(C_KEY, conflicts); emitSync(); };
const mine = (x) => !x.owner || x.owner === ownerOf();

function normalizeError(status, body) {
  const e = body && typeof body === 'object' ? body.error : null;
  const code = e?.code || (status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : status === 409 ? 'conflict' : status === 413 ? 'too_large' : status === 429 ? 'rate_limited' : 'error');
  const key = 'api.err.' + code;
  // le serveur écrit ses messages dans la langue de l'utilisateur ; à défaut, on traduit le code
  const msg = e?.message || (has(key) ? t(key) : t('api.err.error'));
  return new ApiError(status, code, msg, body);
}

async function send(method, url, body, headers, signal = null) {
  if (mock.enabled) return mock.handle(method, url, body, headers);
  // 3.0 (UX13) : premier GET /api/me déjà lancé par l'amorce (avant l'arrivée du socle), repris une seule fois
  const a = method === 'GET' && url === '/api/me' && typeof window !== 'undefined' ? window.__gdgAmorce : null;
  if (a?.me) {
    const p = a.me; a.me = null;
    const res = await p.catch(() => null);
    if (res) {
      const ct = res.headers.get('content-type') || '';
      const data = res.status === 204 ? null : ct.includes('json') ? await res.json().catch(() => null) : await res.text();
      return { status: res.status, body: data, copie: res.headers.get('x-gdg-copie') || null };
    }
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  // 3.1 (UX11) : requête annulable par l'appelant (recherche instantanée : la réponse d'une saisie dépassée n'est plus attendue)
  const stop = () => ctl.abort();
  if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', stop, { once: true }); }
  try {
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    const res = await fetch(url, {
      method, credentials: 'same-origin', signal: ctl.signal, cache: 'no-store',
      headers: { Accept: 'application/json', ...(body != null && !isForm ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body == null ? undefined : isForm ? body : JSON.stringify(body),
    });
    const ct = res.headers.get('content-type') || '';
    const data = res.status === 204 ? null : ct.includes('json') ? await res.json().catch(() => null) : await res.text();
    return { status: res.status, body: data, copie: res.headers.get('x-gdg-copie') || null };
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', stop); }
}

/**
 * Requête générique. o : { queue (écritures : mise en file si hors ligne, vrai par défaut sauf /api/auth et
 * /api/invites), collapse (une écriture plus récente au même endroit remplace celle en attente), idem (clé
 * d'idempotence imposée), label (sync.kind.<label> dans la file), noAuthRedirect, signal (AbortSignal : requête annulée
 * par l'appelant → ApiError 0 « aborted », sans passer « hors ligne »), meta (3.2, UX10 : { kind: 'entry', id, title,
 * base } pour une modification d'entrée : version de départ gardée pour montrer un conflit ; title : ce que la file
 * visible montre), replace (identifiant d'une opération en attente que celle-ci remplace) }
 * Renvoie le corps JSON ; une écriture mise en file renvoie { queued: true, id }.
 */
async function request(method, path, body, o = {}) {
  method = method.toUpperCase();
  const url = norm(path);
  const write = WRITE.has(method);
  const headers = {};
  if (write) { headers['X-Grimoire'] = '1'; headers['Idempotency-Key'] = o.idem || uid('k'); }
  const canQueue = write && o.queue !== false && !url.startsWith('/api/auth/') && !url.startsWith('/api/invites/');
  // 3.0 (VP11) : une image envoyée part avec son empreinte de flou, calculée ici (core/flou.js)
  if (method === 'POST' && envoiSansFlou(url, body)) await ajouterFlou(body);
  let res;
  try {
    res = await send(method, url, body, headers, o.signal || null);
  } catch (e) {
    if (o.signal?.aborted) throw new ApiError(0, 'aborted', 'aborted');
    netDown = true; emitSync();
    if (canQueue) return enqueue(method, url, body, headers['Idempotency-Key'], o);
    throw new ApiError(0, 'offline', t('api.err.offline'));
  }
  if (res.status === 503 && res.body?.error?.code === 'offline') {
    netDown = true; emitSync();
    if (canQueue) return enqueue(method, url, body, headers['Idempotency-Key'], o);
    throw new ApiError(0, 'offline', t('api.err.offline'));
  }
  if (res.copie) {
    // 3.2 (UX10) : lecture rendue par la copie hors ligne du service worker : toujours hors ligne, date de la copie
    netDown = true;
    if (!copyAt || res.copie < copyAt) copyAt = res.copie;
    emitSync();
  } else if (netDown) backOnline();
  if (res.status === 401 && !o.noAuthRedirect && unauthorizedHandler) unauthorizedHandler();
  if (res.status === 403 && res.body?.error?.code === 'mfa_required' && mfaRequiredHandler) mfaRequiredHandler();
  if (res.status < 200 || res.status >= 300) throw normalizeError(res.status, res.body);
  return res.body ?? {};
}

/** Le réseau répond de nouveau (réponse réelle) : la file repart ; les écrans lus sur la copie sont relus. */
function backOnline() {
  const fromCopy = !!copyAt;
  netDown = false; copyAt = null; emitSync();
  if (fromCopy && esCid) dispatch({ kind: 'resync', cid: esCid });
  if (queue.length) flush();
}

let lastN = 0;
const rang = (x) => x.n ?? (Date.parse(x.at) || 0) * 1000;
function enqueue(method, url, body, key, o = {}) {
  // un PUT remplace entièrement la ressource ; une écriture marquée collapse remplace la précédente au même endroit
  // (core/file-logique.js : jamais une opération en cours d'envoi)
  // n : rang croissant (deux saisies dans la même milliseconde gardent leur ordre ; « Rétablir » remet à sa place)
  lastN = Math.max(Date.now() * 1000, lastN + 1);
  const op = { id: uid('q'), method, url, body, key, label: o.label || '', at: new Date().toISOString(), n: lastN, owner: ownerOf() || null };
  if (o.meta) op.meta = o.meta;
  if (o.replace) op.replace = o.replace;
  queue = enfiler(queue, op, { collapse: !!o.collapse, enCours });
  saveQueue();
  return { queued: true, id: op.id };
}

/** 3.2 (UX10) : garde un conflit (une seule fois par opération) et le signale. */
function addConflict(c) {
  conflicts = [...conflicts.filter((x) => x.id !== c.id), c];
  saveConflicts();
  if (conflictHandler) { try { conflictHandler(c); } catch (e) { console.error(e); } }
}

/**
 * Rejoue la file dans l'ordre, avec l'identifiant d'opération de chaque saisie (rejeu sans doublon). S'arrête au premier
 * échec réseau (on réessaiera plus tard) ; une opération « déjà en cours d'envoi » (autre onglet) est réessayée un peu
 * plus tard ; un conflit de version est gardé avec les deux versions (gdg.conflits) et la file continue.
 */
async function flush() {
  if (flushing || !queue.length) return;
  flushing = true; emitSync();
  let attente = 0;
  try {
    for (;;) {
      // les saisies d'une autre personne (appareil partagé) attendent son retour : jamais rejouées sous ce compte
      const q = prochaine(queue, ownerOf());
      if (!q) break;
      let res;
      enCours.add(q.id);
      try {
        res = await send(q.method, q.url, q.body, { 'X-Grimoire': '1', 'Idempotency-Key': q.key });
      } catch (e) { netDown = true; break; } finally { enCours.delete(q.id); }
      if (res.status === 503 && res.body?.error?.code === 'offline') { netDown = true; break; }
      netDown = false; copyAt = null;
      const suite = issue(res.status, res.body, q);
      if (suite === 'auth') { if (unauthorizedHandler) unauthorizedHandler(); break; }
      if (suite === 'retry') {
        // même opération encore en cours ailleurs (autre onglet) : on attend sa fin, puis la réponse gardée revient
        if (res.status === 409 && attente < 3) { attente++; await sleep(700); continue; }
        await sleep(500); break;
      }
      attente = 0;
      queue = sans(queue, q.id);
      if (suite === 'done') queue = rebaser(queue, q, res.body);
      saveQueue();
      if (suite === 'conflict') addConflict(conflit(q, res.body.error.current));
      else if (suite === 'error') { if (queueErrorHandler) queueErrorHandler(q, normalizeError(res.status, res.body)); }
      else for (const fn of eventListeners) fn({ kind: 'replayed', url: q.url, method: q.method, id: q.id });
    }
  } finally { flushing = false; emitSync(); }
}

/**
 * 3.2 (UX10) : choix pour un conflit : 'mine' (ma version repart sur la version actuelle du serveur ; hors ligne, elle
 * attend dans la file), 'theirs' (la leur reste, la mienne est abandonnée). Rend { ok } ou { conflict } si l'entrée a
 * encore changé entre-temps (le conflit est mis à jour avec la nouvelle version).
 */
async function resolveConflict(id, choice) {
  const c = conflicts.find((x) => x.id === id && mine(x));
  if (!c) return { ok: false };
  if (choice === 'mine') {
    const meta = { kind: 'entry', id: c.entryId || null, title: c.mine.title || c.title, base: { ...c.base, version: c.theirs.version, title: c.theirs.title, body: c.theirs.body, data: c.theirs.data } };
    try {
      await request(c.method || 'PATCH', c.url, corpsGarder(c), { label: c.label, meta });
    } catch (e) {
      if (e.status === 409 && e.current) {
        conflicts = conflicts.map((x) => (x.id === id ? { ...conflit({ ...c, body: c.patch, meta: { kind: 'entry', id: c.entryId, title: c.title, base: c.base } }, e.current), id } : x));
        saveConflicts();
        return { conflict: true };
      }
      throw e;
    }
  }
  conflicts = conflicts.filter((x) => x.id !== id);
  saveConflicts();
  for (const fn of eventListeners) fn({ kind: 'replayed', url: c.url, method: c.method, id });
  return { ok: true };
}

// ------------------------------------------------------------ copies hors ligne (service worker)
/**
 * 3.2 (UX10) : note le compte dont le service worker garde les lectures (gdg-data-v1, /__gdg-owner) et efface les copies
 * de tout autre compte ; id null (déconnexion, session finie) : toutes les copies sont effacées.
 * @param {string|null} id
 */
async function offlineOwner(id) {
  if (mock.enabled || typeof caches === 'undefined') return;
  try {
    const data = await caches.open('gdg-data-v1');
    if (id) await data.put('/__gdg-owner', new Response(String(id), { headers: { 'Content-Type': 'text/plain' } }));
    else await data.delete('/__gdg-owner');
    for (const k of await caches.keys()) if (k.startsWith('gdg-api-') && (!id || k !== `gdg-api-${id}`)) await caches.delete(k);
    navigator.serviceWorker?.controller?.postMessage({ type: 'gdg-owner' });
  } catch (e) { /* navigation privée, stockage refusé : rien n'est gardé */ }
}

// ------------------------------------------------------------ état de synchro
let sseState = 'off'; // off | connecting | open | closed
/**
 * État : online | connecting | syncing | pending | offline | conflict, avec le nombre d'écritures en attente (de ce compte),
 * le nombre de conflits à trancher et la date de la copie hors ligne affichée (copyAt, sinon null).
 */
export function syncState() {
  const pending = queue.filter(mine).length;
  const conflictsN = conflicts.filter(mine).length;
  const offline = netDown || (typeof navigator !== 'undefined' && navigator.onLine === false) || (mock.enabled && mock.offline);
  const state = conflictsN && !offline && !flushing ? 'conflict' : offline ? (pending ? 'pending' : 'offline') : flushing ? 'syncing' : pending ? 'pending' : sseState === 'connecting' || sseState === 'closed' ? 'connecting' : 'online';
  return { state, pending, conflicts: conflictsN, copyAt: offline ? copyAt : null, sse: sseState };
}
function emitSync() { const s = syncState(); for (const fn of syncListeners) fn(s); }

// ------------------------------------------------------------ temps réel (SSE)
/* 2.13 (BK1, temps réel v2) : le serveur numérote les événements de la campagne (`seq`, aussi en `id:` SSE) ; le
   client garde le dernier numéro reçu et le redonne quand il rouvre le flux (?lastEventId=) : le serveur rejoue alors
   exactement ce qui a été manqué (hello.resume = 'exact') ou demande de tout relire ('reset'). Un serveur 2.12 (hello
   sans numéro) garde l'ancien comportement : tout relire après une coupure. Événements éphémères : `presence` (qui est
   là, où, qui écrit), `live` (gestes en direct sur la carte) et `coedit` (3.1, BK8 : opérations et curseurs de l'édition
   à plusieurs d'une entrée, seulement pour ses éditeurs), transmis tels quels aux abonnés. */
let es = null, esCid = null, retry = 0, retryTimer = null, lastPing = 0, unsubMock = null, watchdog = null;
let lastSeq = null, seqCid = null, wasDown = false;
const rt = { hellos: 0, resumes: { fresh: 0, exact: 0, reset: 0, legacy: 0 }, replayed: 0 };
/** Identifiant de cet onglet (présence : un même compte peut avoir plusieurs onglets). */
export const TAB = uid('t').slice(0, 16);
function setSse(s) { sseState = s; emitSync(); }
function dispatch(evt) { for (const fn of eventListeners) fn(evt); }
/** Adresse du flux : numéro de reprise (même campagne seulement) et onglet. */
export function eventsUrl(cid, seq = cid === seqCid ? lastSeq : null, tab = TAB) {
  const q = [`tab=${encodeURIComponent(tab)}`];
  if (Number.isSafeInteger(seq) && seq >= 0) q.unshift(`lastEventId=${seq}`);
  return `/api/campaigns/${encodeURIComponent(cid)}/events?${q.join('&')}`;
}
/**
 * hello du serveur : décide s'il faut tout relire. Rend { resync, seq } : un serveur 2.13 dit s'il a rejoué exactement ce
 * qui manquait ; un serveur 2.12 (sans numéro) : tout relire après une coupure.
 * @param {any} hello @param {boolean} down le flux revient d'une coupure
 */
export function onHello(hello, down) {
  if (!hello || typeof hello.seq !== 'number') return { resync: down, seq: null, resume: 'legacy' };
  const resume = ['fresh', 'exact', 'reset'].includes(hello.resume) ? hello.resume : 'reset';
  return { resync: resume === 'reset' || (resume === 'fresh' && down), seq: hello.seq, resume };
}
function openEvents() {
  clearTimeout(retryTimer);
  if (es) { es.close(); es = null; } // un flux encore en cours d'ouverture (retour du réseau, onglet revenu) : un seul à la fois
  if (!esCid) return;
  if (mock.enabled) {
    unsubMock = mock.subscribe(esCid, (evt) => dispatch({ ...evt, cid: esCid }));
    setSse('open');
    return;
  }
  setSse('connecting');
  const cid = esCid;
  try { es = new EventSource(eventsUrl(cid), { withCredentials: true }); } catch (e) { scheduleReconnect(); return; }
  es.onopen = () => {
    retry = 0; lastPing = Date.now(); netDown = false; setSse('open'); flush();
  };
  es.addEventListener('hello', (e) => {
    lastPing = Date.now();
    let h = null; try { h = JSON.parse(e.data); } catch (err) { /* illisible : comme un serveur 2.12 */ }
    const r = onHello(h, wasDown);
    wasDown = false; rt.hellos++; rt.resumes[r.resume]++;
    if (r.resume === 'exact') rt.replayed += Number(h.replayed) || 0;
    if (r.seq != null) { lastSeq = r.seq; seqCid = cid; } else if (seqCid === cid) lastSeq = null;
    if (r.resync) dispatch({ kind: 'resync', cid });
    dispatch({ kind: 'hello', cid, resume: r.resume }); // présence (views/_presence.js) : l'onglet redit son écran
  });
  es.addEventListener('change', (e) => {
    lastPing = Date.now();
    let d; try { d = JSON.parse(e.data); } catch (err) { return; } // message illisible ignoré
    if (typeof d?.seq === 'number' && seqCid === cid) lastSeq = Math.max(lastSeq ?? 0, d.seq);
    dispatch({ ...d, cid });
  });
  for (const name of ['presence', 'live', 'coedit']) es.addEventListener(name, (e) => { lastPing = Date.now(); try { dispatch({ ...JSON.parse(e.data), kind: name, cid }); } catch (err) { /* */ } });
  es.addEventListener('ping', () => { lastPing = Date.now(); });
  es.onerror = () => { wasDown = true; if (es) { es.close(); es = null; } setSse('closed'); scheduleReconnect(); };
  clearInterval(watchdog);
  watchdog = setInterval(() => { if (es && sseState === 'open' && Date.now() - lastPing > 70000) { wasDown = true; es.close(); es = null; setSse('closed'); scheduleReconnect(); } }, 15000);
}
function scheduleReconnect() {
  clearTimeout(retryTimer);
  retry++;
  // après plusieurs échecs, on vérifie la session (un 401 renvoie vers la connexion)
  if (retry === 3) request('GET', '/api/me').catch(() => {});
  const delay = Math.min(30000, 1000 * 2 ** Math.min(retry, 5)) + Math.random() * 800;
  retryTimer = setTimeout(openEvents, delay);
}
function closeEvents() {
  clearTimeout(retryTimer); clearInterval(watchdog);
  if (es) { es.close(); es = null; }
  if (unsubMock) { unsubMock(); unsubMock = null; }
  esCid = null; retry = 0; wasDown = false; setSse('off');
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { netDown = false; emitSync(); flush(); if (esCid && sseState !== 'open') { retry = 0; openEvents(); } });
  // 3.2 (UX10) : un autre onglet a changé la file ou les conflits : on relit (les opérations en cours ici restent)
  window.addEventListener('storage', (e) => {
    if (e.key === Q_KEY) { const autre = lireListe(Q_KEY); queue = [...queue.filter((x) => enCours.has(x.id) && !autre.some((y) => y.id === x.id)), ...autre]; emitSync(); }
    else if (e.key === C_KEY) { conflicts = lireListe(C_KEY); emitSync(); }
  });
  window.addEventListener('offline', () => emitSync());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && esCid && sseState === 'closed') { retry = 0; openEvents(); } });
  setInterval(() => { if (queue.length && !flushing) flush(); }, 30000);
}

export const api = {
  request,
  get: (path, o) => request('GET', path, null, o),
  post: (path, body, o) => request('POST', path, body ?? {}, o),
  put: (path, body, o) => request('PUT', path, body ?? {}, o),
  patch: (path, body, o) => request('PATCH', path, body ?? {}, o),
  del: (path, o) => request('DELETE', path, null, o),
  queue: {
    list: () => queue.filter(mine), size: () => queue.filter(mine).length, flush,
    clear() { queue = queue.filter((x) => enCours.has(x.id)); saveQueue(); conflicts = []; saveConflicts(); },
    /** Retire les saisies en attente d'une personne (déconnexion), et ses conflits. */
    clearFor(userId) { queue = queue.filter((x) => (x.owner && x.owner !== userId) || enCours.has(x.id)); saveQueue(); conflicts = conflicts.filter((x) => x.owner && x.owner !== userId); saveConflicts(); },
    /**
     * 3.2 (UX10) : met une écriture en file sans essayer le réseau (on le sait absent) : mêmes options que request
     * (label, meta, replace, collapse). Rend { queued: true, id }.
     */
    add(method, path, body, o = {}) {
      method = String(method).toUpperCase();
      const r = enqueue(method, norm(path), body ?? {}, o.idem || uid('k'), o);
      netDown = true; emitSync();
      return r;
    },
    /** 3.2 (UX10) : opération en attente (de ce compte) ; null si elle est déjà partie. */
    get: (id) => queue.find((x) => x.id === id && mine(x)) || null,
    /** L'opération est-elle en cours d'envoi ? (elle ne peut plus être retirée) */
    sending: (id) => enCours.has(id),
    /** Retire une opération en attente (« Retirer » de la file visible, ou Annuler) ; false si elle part déjà. */
    remove(id) { if (enCours.has(id) || !queue.some((x) => x.id === id && mine(x))) return false; queue = sans(queue, id); saveQueue(); return true; },
    /** Remet une opération retirée (Rétablir), à sa place d'origine (ordre d'arrivée). */
    restore(op) { if (!op?.id || queue.some((x) => x.id === op.id)) return; queue = [...queue, op].sort((a, b) => rang(a) - rang(b)); saveQueue(); },
    conflicts: () => conflicts.filter(mine),
    resolve: resolveConflict,
  },
  /** 3.2 (UX10) : fn(conflit) à chaque conflit gardé pendant un rejeu. */
  onConflict(fn) { conflictHandler = fn; },
  setOwner(fn) { ownerOf = typeof fn === 'function' ? fn : () => null; },
  /** 3.2 (UX10) : copies de lecture hors ligne du service worker (compte noté, ou tout effacé avec null). */
  offline: { owner: offlineOwner, forget: () => offlineOwner(null) },
  events: {
    connect(cid) { if (cid === esCid && sseState !== 'off') return; closeEvents(); esCid = cid; openEvents(); },
    // déconnexion (compte, campagne quittée) : le numéro de reprise est oublié, la prochaine connexion relit tout
    disconnect() { closeEvents(); lastSeq = null; seqCid = null; },
    /** Coupe le flux comme une panne du réseau (tests de reprise) : le numéro de reprise est gardé, le flux se rouvre seul. */
    drop() { if (!es) return false; wasDown = true; es.close(); es = null; setSse('closed'); scheduleReconnect(); return true; },
    /** Dernier numéro reçu, onglet, et compteurs de reprise (tests, mesure). */
    state: () => ({ cid: esCid, lastSeq, tab: TAB, ...rt, resumes: { ...rt.resumes } }),
    /** fn({ kind, id, action, cid, seq?, item?… }) ; kind 'resync' quand tout est à relire, 'replayed' après un rejeu de la file, 'hello' à chaque ouverture du flux, 'presence', 'live' et 'coedit' (éphémères ; 3.1, BK8 : édition à plusieurs). */
    on(fn) { eventListeners.add(fn); return () => eventListeners.delete(fn); },
  },
  sync: { get: syncState, on(fn) { syncListeners.add(fn); return () => syncListeners.delete(fn); } },
  onUnauthorized(fn) { unauthorizedHandler = fn; },
  onMfaRequired(fn) { mfaRequiredHandler = fn; },
  onQueueError(fn) { queueErrorHandler = fn; },
  /** Faux serveur de la démo (core/mock.js), branché par main.js en mode démo. */
  get mock() { return mock; },
  useMock(m) { mock = m; },
};

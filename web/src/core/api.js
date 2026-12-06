/* Client de l'API REST : fetch JSON, en-tête anti-CSRF X-Grimoire: 1, erreurs normalisées (ApiError),
   401 → écran de connexion, file d'attente hors ligne persistée (Idempotency-Key, rejeu au retour du réseau),
   client SSE /api/campaigns/:cid/events avec reconnexion, état de synchro pour l'indicateur.
   En mode démo (?mock=1), toutes les requêtes vont au faux serveur de mock.js. */
import { uid, ls, sleep } from './util.js';
import { t, has } from './i18n.js';
import { mock } from './mock.js';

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
const TIMEOUT = 20000;
let queue = ls.get(Q_KEY, []);
if (!Array.isArray(queue)) queue = [];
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

function normalizeError(status, body) {
  const e = body && typeof body === 'object' ? body.error : null;
  const code = e?.code || (status === 401 ? 'unauthorized' : status === 403 ? 'forbidden' : status === 404 ? 'not_found' : status === 409 ? 'conflict' : status === 413 ? 'too_large' : status === 429 ? 'rate_limited' : 'error');
  const key = 'api.err.' + code;
  // le serveur écrit ses messages dans la langue de l'utilisateur ; à défaut, on traduit le code
  const msg = e?.message || (has(key) ? t(key) : t('api.err.error'));
  return new ApiError(status, code, msg, body);
}

async function send(method, url, body, headers) {
  if (mock.enabled) return mock.handle(method, url, body, headers);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    const res = await fetch(url, {
      method, credentials: 'same-origin', signal: ctl.signal, cache: 'no-store',
      headers: { Accept: 'application/json', ...(body != null && !isForm ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body == null ? undefined : isForm ? body : JSON.stringify(body),
    });
    const ct = res.headers.get('content-type') || '';
    const data = res.status === 204 ? null : ct.includes('json') ? await res.json().catch(() => null) : await res.text();
    return { status: res.status, body: data };
  } finally { clearTimeout(timer); }
}

/**
 * Requête générique. o : { queue (écritures : mise en file si hors ligne, vrai par défaut sauf /api/auth et
 * /api/invites), collapse (une écriture plus récente au même endroit remplace celle en attente), idem (clé
 * d'idempotence imposée), label (sync.kind.<label> dans la file), noAuthRedirect }
 * Renvoie le corps JSON ; une écriture mise en file renvoie { queued: true }.
 */
async function request(method, path, body, o = {}) {
  method = method.toUpperCase();
  const url = norm(path);
  const write = WRITE.has(method);
  const headers = {};
  if (write) { headers['X-Grimoire'] = '1'; headers['Idempotency-Key'] = o.idem || uid('k'); }
  const canQueue = write && o.queue !== false && !url.startsWith('/api/auth/') && !url.startsWith('/api/invites/');
  let res;
  try {
    res = await send(method, url, body, headers);
  } catch (e) {
    netDown = true; emitSync();
    if (canQueue) return enqueue(method, url, body, headers['Idempotency-Key'], o.label, o.collapse);
    throw new ApiError(0, 'offline', t('api.err.offline'));
  }
  if (res.status === 503 && res.body?.error?.code === 'offline') {
    netDown = true; emitSync();
    if (canQueue) return enqueue(method, url, body, headers['Idempotency-Key'], o.label, o.collapse);
    throw new ApiError(0, 'offline', t('api.err.offline'));
  }
  if (netDown) { netDown = false; emitSync(); if (queue.length) flush(); }
  if (res.status === 401 && !o.noAuthRedirect && unauthorizedHandler) unauthorizedHandler();
  if (res.status === 403 && res.body?.error?.code === 'mfa_required' && mfaRequiredHandler) mfaRequiredHandler();
  if (res.status < 200 || res.status >= 300) throw normalizeError(res.status, res.body);
  return res.body ?? {};
}

function enqueue(method, url, body, key, label, collapse) {
  // un PUT remplace entièrement la ressource ; une écriture marquée collapse remplace la précédente au même endroit
  if (method === 'PUT' || collapse) queue = queue.filter((q) => !(q.method === method && q.url === url && (method === 'PUT' || q.label === (label || ''))));
  queue.push({ id: uid('q'), method, url, body, key, label: label || '', at: new Date().toISOString(), owner: ownerOf() || null });
  saveQueue();
  return { queued: true };
}

/** Rejoue la file dans l'ordre. S'arrête au premier échec réseau (on réessaiera plus tard). */
async function flush() {
  if (flushing || !queue.length) return;
  flushing = true; emitSync();
  try {
    while (queue.length) {
      // les saisies d'une autre personne (appareil partagé) attendent son retour : jamais rejouées sous ce compte
      const me = ownerOf();
      const idx = queue.findIndex((x) => !x.owner || x.owner === me);
      if (idx < 0) break;
      const q = queue[idx];
      let res;
      try {
        res = await send(q.method, q.url, q.body, { 'X-Grimoire': '1', 'Idempotency-Key': q.key });
      } catch (e) { netDown = true; break; }
      if (res.status === 503 && res.body?.error?.code === 'offline') { netDown = true; break; }
      netDown = false;
      if (res.status === 401) { if (unauthorizedHandler) unauthorizedHandler(); break; }
      if (res.status === 408 || res.status === 429 || res.status >= 500) { await sleep(500); break; }
      queue.splice(queue.indexOf(q), 1); saveQueue();
      if (res.status >= 400 && queueErrorHandler) queueErrorHandler(q, normalizeError(res.status, res.body));
      else if (res.status < 400) for (const fn of eventListeners) fn({ kind: 'replayed', url: q.url, method: q.method });
    }
  } finally { flushing = false; emitSync(); }
}

// ------------------------------------------------------------ état de synchro
let sseState = 'off'; // off | connecting | open | closed
/** État : online | connecting | syncing | pending | offline, avec le nombre d'écritures en attente. */
export function syncState() {
  const pending = queue.length;
  const offline = netDown || (typeof navigator !== 'undefined' && navigator.onLine === false) || (mock.enabled && mock.offline);
  const state = offline ? (pending ? 'pending' : 'offline') : flushing ? 'syncing' : pending ? 'pending' : sseState === 'connecting' || sseState === 'closed' ? 'connecting' : 'online';
  return { state, pending, sse: sseState };
}
function emitSync() { const s = syncState(); for (const fn of syncListeners) fn(s); }

// ------------------------------------------------------------ temps réel (SSE)
let es = null, esCid = null, retry = 0, retryTimer = null, lastPing = 0, unsubMock = null, watchdog = null;
function setSse(s) { sseState = s; emitSync(); }
function dispatch(evt) { for (const fn of eventListeners) fn(evt); }
function openEvents() {
  clearTimeout(retryTimer);
  if (!esCid) return;
  if (mock.enabled) {
    unsubMock = mock.subscribe(esCid, (evt) => dispatch({ ...evt, cid: esCid }));
    setSse('open');
    return;
  }
  setSse('connecting');
  try { es = new EventSource(`/api/campaigns/${encodeURIComponent(esCid)}/events`, { withCredentials: true }); } catch (e) { scheduleReconnect(); return; }
  es.onopen = () => {
    const wasDown = retry > 0;
    retry = 0; lastPing = Date.now(); netDown = false; setSse('open'); flush();
    if (wasDown) dispatch({ kind: 'resync', cid: esCid });
  };
  es.addEventListener('change', (e) => { lastPing = Date.now(); try { dispatch({ ...JSON.parse(e.data), cid: esCid }); } catch (err) { /* message illisible ignoré */ } });
  es.addEventListener('ping', () => { lastPing = Date.now(); });
  es.onerror = () => { if (es) { es.close(); es = null; } setSse('closed'); scheduleReconnect(); };
  clearInterval(watchdog);
  watchdog = setInterval(() => { if (es && sseState === 'open' && Date.now() - lastPing > 70000) { es.close(); es = null; setSse('closed'); scheduleReconnect(); } }, 15000);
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
  esCid = null; retry = 0; setSse('off');
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { netDown = false; emitSync(); flush(); if (esCid && sseState !== 'open') { retry = 0; openEvents(); } });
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
    list: () => queue.filter((x) => !x.owner || x.owner === ownerOf()), size: () => queue.filter((x) => !x.owner || x.owner === ownerOf()).length, flush,
    clear() { queue = []; saveQueue(); },
    /** Retire les saisies en attente d'une personne (déconnexion). */
    clearFor(userId) { queue = queue.filter((x) => x.owner && x.owner !== userId); saveQueue(); },
  },
  setOwner(fn) { ownerOf = typeof fn === 'function' ? fn : () => null; },
  events: {
    connect(cid) { if (cid === esCid && sseState !== 'off') return; closeEvents(); esCid = cid; openEvents(); },
    disconnect: closeEvents,
    /** fn({ kind, id, action, cid }) ; kind 'resync' après une coupure, 'replayed' après un rejeu de la file. */
    on(fn) { eventListeners.add(fn); return () => eventListeners.delete(fn); },
  },
  sync: { get: syncState, on(fn) { syncListeners.add(fn); return () => syncListeners.delete(fn); } },
  onUnauthorized(fn) { unauthorizedHandler = fn; },
  onMfaRequired(fn) { mfaRequiredHandler = fn; },
  onQueueError(fn) { queueErrorHandler = fn; },
  mock,
};

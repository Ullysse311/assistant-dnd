/* Cache de données par clé (la clé est le chemin d'API, ex. '/api/campaigns/c1/entries?type=quest'),
   abonnements, suivi des lectures pendant un rendu, invalidation par préfixe et sur événement SSE.
   Dans une vue : const q = store.use(path) → { data, error, loading, stale } ; le rendu se refait tout seul
   quand la donnée arrive ou change. */
import { api } from './api.js';

const cache = new Map();      // key → { data, error, status: 'loading'|'ok'|'error', stale, at, promise }
const listeners = new Set();  // fn(key) à chaque changement
let tracking = null;          // Set des clés lues pendant le rendu en cours
const DEFAULT_TTL = 5 * 60 * 1000;

function emit(key) { for (const fn of listeners) fn(key); }
const entry = (key) => cache.get(key);

/** Charge (ou recharge) une clé. loader par défaut : api.get(key). Les appels simultanés sont fusionnés. */
export function fetchKey(key, { loader, force = false } = {}) {
  const e = entry(key);
  if (e?.promise && !force) return e.promise;
  const run = loader || (() => api.get(key));
  const next = e ? { ...e } : { data: undefined, error: null, status: 'loading', stale: false, at: 0 };
  next.promise = Promise.resolve().then(run).then(
    (data) => { cache.set(key, { data, error: null, status: 'ok', stale: false, at: Date.now(), promise: null }); emit(key); return data; },
    (error) => { const cur = entry(key) || {}; cache.set(key, { ...cur, error, status: 'error', stale: false, at: Date.now(), promise: null }); emit(key); throw error; },
  );
  next.promise.catch(() => {});
  if (!e) next.status = 'loading';
  cache.set(key, next);
  return next.promise;
}

/**
 * Lecture réactive pendant un rendu. Lance le chargement si besoin (absent, périmé, trop vieux).
 * o : { loader, ttl, enabled }
 */
export function use(key, o = {}) {
  if (tracking) tracking.add(key);
  if (o.enabled === false) return { data: undefined, error: null, loading: false, stale: false };
  const e = entry(key);
  const ttl = o.ttl ?? DEFAULT_TTL;
  if (!e || ((e.stale || (e.status === 'ok' && Date.now() - e.at > ttl)) && !e.promise)) fetchKey(key, { loader: o.loader });
  const cur = entry(key);
  return { data: cur?.data, error: cur?.status === 'error' ? cur.error : null, loading: !!cur?.promise && cur?.data === undefined, refreshing: !!cur?.promise, stale: !!cur?.stale };
}

/** Valeur en cache (sans chargement ni suivi). */
export const get = (key) => entry(key)?.data;
/** Écrit une valeur (mise à jour optimiste ou donnée connue). */
export function set(key, data) { const e = entry(key) || {}; cache.set(key, { ...e, data, error: null, status: 'ok', stale: false, at: Date.now() }); emit(key); }
/** Modifie la valeur en cache via fn(ancienne) → nouvelle. */
export function patch(key, fn) { set(key, fn(get(key))); }
/**
 * Marque comme périmées la clé exacte et celles qui la prolongent (« prefix/… », « prefix?… ») ;
 * les vues qui les lisent rechargent. { exact: true } : la clé seule (et ses variantes « ?… »).
 */
export function invalidate(prefix, { exact = false } = {}) {
  for (const [k, e] of cache) {
    if (k === prefix || k.startsWith(prefix + '?') || (!exact && k.startsWith(prefix.endsWith('/') ? prefix : prefix + '/'))) {
      cache.set(k, { ...e, stale: true });
      emit(k);
    }
  }
}
/** Oublie tout (déconnexion). */
export function clear() { cache.clear(); emit('*'); }
/** Abonnement à tout changement : fn(key). */
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
/** Exécute fn en notant les clés lues : renvoie { result, deps }. */
export function track(fn) {
  const prev = tracking; tracking = new Set();
  try { return { result: fn(), deps: tracking }; } finally { tracking = prev; }
}

/** Correspondance événement temps réel → clés à recharger. */
export function onEvent(evt) {
  const base = `/api/campaigns/${evt.cid}`;
  switch (evt.kind) {
    case 'entry': invalidate(`${base}/entries`); invalidate(`${base}/search`); invalidate(`${base}/activity`); break;
    case 'character': invalidate(`${base}/characters`); break;
    case 'combat': invalidate(`${base}/combat`); invalidate(`${base}/combats`); break;
    case 'member': invalidate(`${base}/members`); invalidate(base, { exact: true }); break;
    case 'campaign': invalidate(base, { exact: true }); invalidate('/api/campaigns', { exact: true }); break;
    case 'dice': invalidate(`${base}/dice`); break;
    case 'notification': invalidate('/api/notifications'); break;
    case 'resync': invalidate(base); break;
    case 'replayed': invalidate(evt.url.split('?')[0]); break;
    default: break;
  }
}

export const store = { use, get, set, patch, fetch: fetchKey, invalidate, clear, onChange, track, onEvent };

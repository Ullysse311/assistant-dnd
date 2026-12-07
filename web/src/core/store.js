/* Cache de données par clé (la clé est le chemin d'API, ex. '/api/campaigns/c1/entries?type=quest'),
   abonnements, suivi des lectures pendant un rendu, invalidation par préfixe et sur événement SSE.
   Dans une vue : const q = store.use(path) → { data, error, loading, stale } ; le rendu se refait tout seul
   quand la donnée arrive ou change. */
import { api } from './api.js';

const cache = new Map();      // key → { data, error, status: 'loading'|'ok'|'error', stale, at, promise }
const listeners = new Set();  // fn(key) à chaque changement
let tracking = null;          // Set des clés lues pendant le rendu en cours
let seq = 0;                  // horloge des chargements et des invalidations (une invalidation pendant un chargement n'est pas perdue)
const DEFAULT_TTL = 5 * 60 * 1000;

function emit(key) { for (const fn of listeners) fn(key); }
const entry = (key) => cache.get(key);

/** Charge (ou recharge) une clé. loader par défaut : api.get(key). Les appels simultanés sont fusionnés. */
export function fetchKey(key, { loader, force = false } = {}) {
  const e = entry(key);
  if (e?.promise && !force) return e.promise;
  const run = loader || (() => api.get(key));
  const next = e ? { ...e } : { data: undefined, error: null, status: 'loading', stale: false, at: 0 };
  const started = ++seq;
  const p = Promise.resolve().then(run).then(
    (data) => {
      const cur = entry(key) || {};
      if (cur.promise && cur.promise !== p) return data; // un chargement plus récent fera foi
      // une valeur écrite pendant le chargement (réponse d'une écriture) est plus récente que cette lecture : on la garde
      if ((cur.setAt || 0) > started) { cache.set(key, { ...cur, promise: null }); return cur.data; }
      // invalidée pendant le chargement (événement temps réel arrivé entre-temps) : la réponse est peut-être déjà
      // dépassée → gardée mais marquée périmée, la prochaine lecture recharge
      cache.set(key, { data, error: null, status: 'ok', stale: (cur.inval || 0) > started, at: Date.now(), promise: null, inval: cur.inval || 0 });
      emit(key); return data;
    },
    (error) => { const cur = entry(key) || {}; if (cur.promise && cur.promise !== p) throw error; cache.set(key, { ...cur, error, status: 'error', stale: false, at: Date.now(), promise: null }); emit(key); throw error; },
  );
  next.promise = p;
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
export function set(key, data) { const e = entry(key) || {}; cache.set(key, { ...e, data, error: null, status: 'ok', stale: false, at: Date.now(), setAt: ++seq }); emit(key); }
/** Modifie la valeur en cache via fn(ancienne) → nouvelle. */
export function patch(key, fn) { set(key, fn(get(key))); }
/**
 * Marque comme périmées la clé exacte et celles qui la prolongent (« prefix/… », « prefix?… ») ;
 * les vues qui les lisent rechargent. { exact: true } : la clé seule (et ses variantes « ?… »).
 */
export function invalidate(prefix, { exact = false } = {}) {
  for (const [k, e] of cache) {
    if (k === prefix || k.startsWith(prefix + '?') || (!exact && k.startsWith(prefix.endsWith('/') ? prefix : prefix + '/'))) {
      cache.set(k, { ...e, stale: true, inval: ++seq });
      emit(k);
    }
  }
}
/** « Réessayer » d'un message d'erreur (revue de l'interface, 2.10) : les clés en échec sont relues par les vues. */
export function retryFailed() {
  for (const [k, e] of cache) if (e.status === 'error' && !e.promise) { cache.set(k, { ...e, stale: true, inval: ++seq }); emit(k); }
}
/**
 * Entrée modifiée (temps réel) : les listes filtrées sur d'autres types ne bougent pas (une ligne du fil de la
 * soirée ne recharge plus les quêtes, le butin, les PNJ… de tout l'écran) ; fiches détaillées toujours rechargées.
 */
function invalidateEntries(base, type) {
  const p = `${base}/entries`;
  for (const [k, e] of cache) {
    if (!(k === p || k.startsWith(p + '?') || k.startsWith(p + '/'))) continue;
    if (type && k.startsWith(p + '?')) {
      const types = (new URLSearchParams(k.slice(p.length + 1)).get('type') || '').split(',').map((x) => x.trim()).filter(Boolean);
      if (types.length && !types.includes(type)) continue;
    }
    cache.set(k, { ...e, stale: true, inval: ++seq });
    emit(k);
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

/** Plateaux de jeu des cartes (…/entries/<id>/board) : projetés selon le combat en cours. */
function invalidateBoards(base) {
  const p = `${base}/entries/`;
  for (const [k, e] of cache) if (k.startsWith(p) && k.endsWith('/board')) { cache.set(k, { ...e, stale: true, inval: ++seq }); emit(k); }
}

const SCENE_TYPES = ['plan', 'session', 'npc', 'place', 'clue', 'handout', 'encounter', 'expedition'];
/** Correspondance événement temps réel → clés à recharger. */
export function onEvent(evt) {
  const base = `/api/campaigns/${evt.cid}`;
  // « Premiers pas » (views/_aide.js) : cochés d'après ce qui vient d'être fait (requête légère, relue si affichée)
  if (['entry', 'character', 'dice', 'homebrew', 'member'].includes(evt.kind)) invalidate(`${base}/first-steps`, { exact: true });
  // 2.9 (M10) : plans de séance (vue Scènes, panneau « Scène en cours ») : le plan, sa soirée et les fiches reliées
  if (evt.kind === 'entry' && SCENE_TYPES.includes(evt.type)) invalidate(`${base}/scenes`);
  switch (evt.kind) {
    case 'entry': invalidateEntries(base, evt.type); invalidate(`${base}/search`); invalidate(`${base}/activity`); if (evt.type === 'expedition') invalidate(`${base}/expeditions/`); break; // préparatifs (2.4, J2)
    // une fiche qui change (PV, états) change aussi le combat en cours, l'écran du MJ et l'état des alliés
    // 2.10 (T4) : …/classic compte les fiches par version de règles (réglages du MJ)
    case 'character': invalidate(`${base}/characters`); invalidate(`${base}/combat`); invalidate(`${base}/combats`); invalidate(`${base}/activity`); invalidate(`${base}/classic`); break;
    // un combattant qui apparaît (ou se cache) change aussi les jetons que voit chacun (plateau de jeu, 2.2)
    case 'combat': invalidate(`${base}/combat`); invalidate(`${base}/combats`); invalidateBoards(base); break;
    case 'board': invalidate(`${base}/entries/${evt.id}/board`, { exact: true }); break;
    // suivants et mercenaires (2.9, M12) : la liste, et les préparatifs des expéditions (charge des porteurs)
    case 'followers': invalidate(`${base}/followers`); invalidate(`${base}/expeditions/`); break;
    case 'member': invalidate(`${base}/members`); invalidate(base, { exact: true }); break;
    // réglages : le temps qui passe éteint les torches et change la lumière du dehors (vision du plateau, 2.5)
    case 'campaign': invalidate(base, { exact: true }); invalidate('/api/campaigns', { exact: true }); invalidateBoards(base); invalidate(`${base}/homebrew`); invalidate(`${base}/reference`); invalidate(`${base}/layouts`); invalidate(`${base}/classic`); break;
    case 'dice': invalidate(`${base}/dice`); break;
    // contenu maison (version de règles personnalisée) : liste, index du compendium, référence et monstres fusionnés
    case 'homebrew': invalidate(`${base}/homebrew`); invalidate(`${base}/reference`); invalidate(`${base}/classic`); break;
    case 'notification': invalidate('/api/notifications'); break;
    // administration (QA MJ-25) : une action arrivée d'ailleurs (autre administrateur, lien de réinitialisation utilisé,
    // compte créé par invitation, sauvegarde) : comptes, invitations, journal et sauvegardes relus
    case 'admin': invalidate('/api/admin'); break;
    // message à tous posé, remplacé ou retiré (2.7, A7) : le bandeau se relit
    case 'announcement': invalidate('/api/announcements'); break;
    case 'resync': invalidate(base); break;
    case 'replayed': invalidate(evt.url.split('?')[0]); break;
    default: break;
  }
}

export const store = { use, get, set, patch, fetch: fetchKey, invalidate, retryFailed, clear, onChange, track, onEvent };

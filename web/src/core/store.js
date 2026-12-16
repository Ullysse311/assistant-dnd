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
// 3.0 (VP11) : chargeur propre de chaque clé lue par use() (fichiers de règles « data:… »), pour la prélecture (warm)
const loaders = new Map();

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
  if (o.loader) loaders.set(key, o.loader);
  if (o.enabled === false) return { data: undefined, error: null, loading: false, stale: false };
  const e = entry(key);
  const ttl = o.ttl ?? DEFAULT_TTL;
  if (!e || ((e.stale || (e.status === 'ok' && Date.now() - e.at > ttl)) && !e.promise)) fetchKey(key, { loader: o.loader });
  const cur = entry(key);
  return { data: cur?.data, error: cur?.status === 'error' ? cur.error : null, loading: !!cur?.promise && cur?.data === undefined, refreshing: !!cur?.promise, stale: !!cur?.stale };
}

/**
 * 3.0 (VP11, prélecture) : recharge une clé absente, périmée ou plus vieille que maxAge, sans suivi ni rendu (l'écran qui
 * la lira l'aura déjà). Rend vrai si un chargement part.
 */
export function warm(key, { maxAge = 30000 } = {}) {
  const e = entry(key);
  if (e?.promise) return false;
  const loader = loaders.get(key);
  // une clé qui n'est pas une adresse de l'API se charge seulement par son chargeur (jamais GET /api/data:…)
  if (!loader && !String(key).startsWith('/')) return false;
  // un fichier de règles (chargeur propre) ne change pas en cours de session : seulement s'il manque ou est périmé
  if (e && e.status === 'ok' && !e.stale && (loader || Date.now() - e.at < maxAge)) return false;
  if (e?.status === 'error' && Date.now() - e.at < maxAge) return false;
  fetchKey(key, { loader }).catch(() => {});
  return true;
}

/** Valeur en cache (sans chargement ni suivi). */
export const get = (key) => entry(key)?.data;
/** 4.0 (stabilité) : chargement en cours d'une clé encore sans valeur (sa promesse), sinon null. */
export function enAttente(key) { const e = entry(key); return e?.promise && e.data === undefined ? e.promise : null; }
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

/* ------------------------------------------------------------------------------------------------------------------
   2.13 (BK1, temps réel v2) : un événement numéroté (`seq`) porte l'objet tel que CE compte a le droit de le lire
   (`item`, calculé par le serveur avec le chemin de lecture) ; le store l'applique aux clés qu'il sait tenir exactement
   (même résultat qu'une relecture) et relit le reste (« repli relis »). Un événement rejoué après une coupure
   (`replay`), un événement sans objet (écran, effacement) ou venu d'un serveur 2.12 : relectures comme avant.
   ------------------------------------------------------------------------------------------------------------------ */
/** Valeur en cache fraîche (ni périmée, ni en cours de relecture) : seule celle-là peut être modifiée sur place. */
const fresh = (k) => { const e = entry(k); return e && e.status === 'ok' && !e.stale && !e.promise && e.data !== undefined ? e : null; };
const markStale = (k) => { const e = entry(k); if (e) { cache.set(k, { ...e, stale: true, inval: ++seq }); emit(k); } };
/** Marque comme périmées les clés pour lesquelles pred(k) est vrai. */
export function invalidateWhere(pred) { for (const k of [...cache.keys()]) if (pred(k)) markStale(k); }
const paramsOf = (k) => { const i = k.indexOf('?'); return new URLSearchParams(i < 0 ? '' : k.slice(i + 1)); };
const ORDER = {
  // tri par défaut des listes d'entrées (services/entries.js list) : épinglées d'abord, puis la plus récemment modifiée
  updated: (a, b) => (Number(!!b.pinned) - Number(!!a.pinned)) || cmp(b.updatedAt, a.updatedAt) || cmp(a.id, b.id),
  created: (a, b) => cmp(b.createdAt, a.createdAt) || cmp(a.id, b.id),
};
function cmp(a, b) { return a === b ? 0 : (a ?? '') < (b ?? '') ? -1 : 1; }

/**
 * Applique une entrée (ou son retrait) à une liste en cache { items, next? } triée par `order`. matches : l'entrée
 * appartient-elle à cette liste ? Rend la nouvelle liste, ou null quand on ne peut pas être exact (relire).
 * @param {{ items: any[], next?: any }} data @param {string} id @param {any} item null : retrait
 * @param {boolean} matches @param {(a: any, b: any) => number} order @param {number} limit
 */
export function listApply(data, id, item, matches, order, limit) {
  if (!data || !Array.isArray(data.items)) return null;
  const i = data.items.findIndex((x) => x && x.id === id);
  const more = data.next != null;
  if (!item || !matches) {
    if (i < 0) return data;
    if (more) return null; // une ligne de la page suivante remonterait : relire
    return { ...data, items: data.items.filter((_, k) => k !== i) };
  }
  if (i < 0 && (more || data.items.length >= limit)) return null; // place inconnue (pages suivantes) : relire
  const items = i < 0 ? [...data.items, item] : data.items.map((x, k) => (k === i ? item : x));
  items.sort(order);
  if (more && items.at(-1)?.id === id) return null; // descendue en bas de la page : sa place est peut-être plus loin
  return { ...data, items };
}
const SAFE_LIST = new Set(['type', 'limit', 'full', 'sort', 'withChildren']);
/** Entrée → liste d'entrées …/entries?… : exacte seulement pour une liste complète (full) filtrée par type au plus. */
function entryList(k, type, id, item, gone) {
  const q = paramsOf(k);
  const keys = [...q.keys()];
  const types = (q.get('type') || '').split(',').map((x) => x.trim()).filter(Boolean);
  const e = fresh(k);
  const inList = !!e && Array.isArray(e.data?.items) && e.data.items.some((x) => x && x.id === id);
  const typeOk = (t) => !types.length || types.includes(t);
  const exactable = e && keys.every((x) => SAFE_LIST.has(x)) && ['1', 'true'].includes(q.get('full') || '') && q.get('sort') !== 'title';
  // repli : relire les listes qui la contiennent ou qui pourraient la contenir (même règle que la 2.12, par type)
  if (!exactable) { if (inList || typeOk(item?.type || type)) markStale(k); return; }
  const matches = !!item && typeOk(item.type) && (q.has('withChildren') || !item.parentId);
  const limit = Number(q.get('limit')) || 50;
  const next = listApply(e.data, id, gone ? null : item, matches, q.get('sort') === 'created' ? ORDER.created : ORDER.updated, limit);
  if (next === null) markStale(k); else if (next !== e.data) set(k, next);
}

/** Événement d'entrée numéroté (v2) : objet appliqué aux listes complètes, au fil de la soirée et aux soirées en cours. */
function applyEntry(base, evt) {
  const p = `${base}/entries`;
  const id = evt.id;
  const gone = evt.action === 'deleted' || !!evt.gone || !evt.item;
  const item = gone ? null : evt.item;
  // le détail de l'entrée et de celles qui la montrent (parent, liens) : relu s'il est affiché (contexte : commentaires,
  // liens, enfants) ; le plateau d'une carte seulement si c'est elle (brouillard, réglages)
  for (const x of [id, ...(Array.isArray(evt.rel) ? evt.rel : [])]) {
    const d = `${p}/${x}`;
    invalidateWhere((k) => (k === d || k.startsWith(d + '?') || k.startsWith(d + '/')) && (!k.startsWith(d + '/board') || (x === id && evt.type === 'map')));
  }
  for (const k of [...cache.keys()]) {
    if (k.startsWith(p + '?')) {
      if (k.includes('trash=')) { markStale(k); continue; }
      entryList(k, evt.type, id, item, gone);
    } else if (k.startsWith(`${base}/sessions/`) && k.endsWith('/feed')) {
      // fil d'une soirée (services/sessions.js feed : entrées rattachées, de la plus ancienne à la plus récente, 500 au plus)
      const sid = k.slice(`${base}/sessions/`.length, -'/feed'.length);
      const e = fresh(k);
      if (!e) { if (item?.sessionId === sid || evt.type === 'session') markStale(k); continue; }
      const next = listApply(e.data, id, item, !!item && item.sessionId === sid, (a, b) => -ORDER.created(a, b), 500);
      if (next === null) markStale(k); else if (next !== e.data) set(k, next);
    } else if (k === `${base}/sessions/live` && evt.type === 'session') {
      const e = fresh(k);
      const next = e && listApply(e.data, id, item, !!item && item.data?.status === 'live' && !item.parentId, ORDER.updated, 10);
      if (!next) markStale(k); else if (next !== e.data) set(k, next);
    }
  }
}

/** Personnage (v2) : la ligne reçue remplace la sienne dans les listes et le détail ; ses sous-ressources sont relues. */
function applyCharacter(base, evt) {
  const p = `${base}/characters`;
  const id = evt.id;
  const it = evt.item;
  for (const k of [...cache.keys()]) {
    if (k === p || k.startsWith(p + '?')) {
      const e = fresh(k);
      if (!e || !Array.isArray(e.data?.items)) { markStale(k); continue; }
      const q = paramsOf(k);
      const owner = q.get('owner'), status = q.get('status');
      const matches = (!owner || (owner === 'me' ? it.mine : it.ownerId === owner)) && (!status || it.status === status);
      const i = e.data.items.findIndex((x) => x && x.id === id);
      const old = i >= 0 ? e.data.items[i] : null;
      // place dans la liste (statut, puis nom) : changée → relire ; absente → relire (création)
      if (!matches) { if (old) set(k, { ...e.data, items: e.data.items.filter((_, j) => j !== i) }); continue; }
      if (!old || old.name !== it.name || old.status !== it.status) { markStale(k); continue; }
      set(k, { ...e.data, items: e.data.items.map((x, j) => (j === i ? it : x)) });
    } else if (k === `${p}/${id}`) {
      const { active: _a, ...detail } = it;
      set(k, detail);
    } else if (k.startsWith(`${p}/${id}/`) || k.startsWith(`${p}/${id}?`)) markStale(k);
  }
}

/** Combat (v2) : le combat reçu (tel que ce compte le voit) devient le combat en cours, et sa ligne dans l'historique. */
function applyCombat(base, evt) {
  const it = evt.item;
  for (const k of [...cache.keys()]) {
    if (k === `${base}/combat`) {
      const cur = entry(k)?.data?.current;
      if (it.status === 'active') set(k, { current: it });
      else if (!cur || cur.id === it.id) set(k, { current: null });
    } else if (k === `${base}/combats/${it.id}`) set(k, it);
    else if (k === `${base}/combats` || k.startsWith(`${base}/combats?`)) {
      const e = fresh(k);
      if (!e || !Array.isArray(e.data?.items)) { markStale(k); continue; }
      const i = e.data.items.findIndex((x) => x && x.id === it.id);
      const limit = Number(paramsOf(k).get('limit')) || 20;
      if (i >= 0) set(k, { ...e.data, items: e.data.items.map((x, j) => (j === i ? it : x)) });
      else if (evt.action === 'created') set(k, { ...e.data, items: [it, ...e.data.items].slice(0, limit) });
      else markStale(k);
    }
  }
  // plateaux projetés (joueurs) : un combattant caché qui change cache ou montre son jeton ; le MJ et l'auteur de la
  // carte voient tout le plateau (canEdit), le combat n'y change rien
  invalidateWhere((k) => k.startsWith(`${base}/entries/`) && k.endsWith('/board') && entry(k)?.data?.canEdit !== true);
}

/** Jet de dés (v2) : ajouté en tête des historiques (sauf « mes jets », relus) ; statistiques relues. */
function applyDice(base, evt) {
  const p = `${base}/dice`;
  for (const k of [...cache.keys()]) {
    if (!(k === p || k.startsWith(p + '?'))) { if (k.startsWith(`${p}/stats`)) markStale(k); continue; }
    const q = paramsOf(k);
    const e = fresh(k);
    if (!e || !Array.isArray(e.data?.items) || q.get('mine') === '1') { markStale(k); continue; }
    if (e.data.items.some((x) => x && x.id === evt.id)) continue;
    set(k, { ...e.data, items: [evt.item, ...e.data.items].slice(0, Number(q.get('limit')) || 30) });
  }
}

/** Correspondance événement temps réel → clés à recharger (ou à mettre à jour sur place, v2). */
export function onEvent(evt) {
  const base = `/api/campaigns/${evt.cid}`;
  // v2 : événement numéroté, en direct (pas un rejeu), avec l'objet tel que ce compte peut le lire
  const v2 = typeof evt.seq === 'number' && !evt.replay;
  const hasItem = v2 && evt.item && typeof evt.item === 'object';
  // « Premiers pas » (views/_aide.js) : cochés d'après ce qui vient d'être fait (requête légère, relue si affichée)
  if (['entry', 'character', 'dice', 'homebrew', 'member'].includes(evt.kind)) invalidate(`${base}/first-steps`, { exact: true });
  // 2.9 (M10) : plans de séance (vue Scènes, panneau « Scène en cours ») : le plan, sa soirée et les fiches reliées
  if (evt.kind === 'entry' && SCENE_TYPES.includes(evt.type)) invalidate(`${base}/scenes`);
  // 3.1 (lot 6, MJ4) : « pendant ce temps… » (une note du MJ, brouillon puis publiée) : carte de l'accueil et outils du MJ
  if (evt.kind === 'entry' && evt.type === 'note') invalidate(`${base}/pendant`, { exact: true });
  // 3.1 (lot 6, MJ5) : atlas (cartes et repères qui mènent de l'une à l'autre)
  if (evt.kind === 'entry' && (evt.type === 'map' || evt.type === 'pin')) invalidate(`${base}/atlas`);
  // 3.1 (lot 6, MJ10) : documents en morceaux (un morceau donné, une énigme résolue)
  if (evt.kind === 'entry' && evt.type === 'handout') invalidate(`${base}/documents/`);
  // 3.2 (lot 10, MJ7, MJ8) : une session qui commence ou finit change le carnet de bord (reprises) et les projecteurs
  if (evt.kind === 'entry' && evt.type === 'session') { invalidate(`${base}/logbook`); invalidate(`${base}/spotlight`); }
  switch (evt.kind) {
    case 'entry':
      if (v2 && (hasItem || evt.gone || evt.action === 'deleted')) applyEntry(base, evt); else invalidateEntries(base, evt.type);
      invalidate(`${base}/search`); invalidate(`${base}/activity`); invalidate(`${base}/trash`); if (evt.type === 'expedition') invalidate(`${base}/expeditions/`); break; // préparatifs (2.4, J2)
    // une fiche qui change (PV, états) change aussi le combat en cours, l'écran du MJ et l'état des alliés
    // 2.10 (T4) : …/classic compte les fiches par version de règles (réglages du MJ)
    // v2 : le combat en cours où elle figure est annoncé par le serveur avec son propre objet
    case 'character':
      if (hasItem) { applyCharacter(base, evt); invalidate(`${base}/combats`); invalidate(`${base}/activity`); if (evt.action !== 'updated') invalidate(`${base}/classic`); break; }
      invalidate(`${base}/characters`); invalidate(`${base}/combat`); invalidate(`${base}/combats`); invalidate(`${base}/activity`); invalidate(`${base}/classic`); break;
    // un combattant qui apparaît (ou se cache) change aussi les jetons que voit chacun (plateau de jeu, 2.2)
    case 'combat': if (hasItem) { applyCombat(base, evt); break; } invalidate(`${base}/combat`); invalidate(`${base}/combats`); invalidateBoards(base); break;
    case 'board': if (hasItem) set(`${base}/entries/${evt.id}/board`, evt.item); else invalidate(`${base}/entries/${evt.id}/board`, { exact: true }); break;
    // suivants et mercenaires (2.9, M12) : la liste, et les préparatifs des expéditions (charge des porteurs)
    case 'followers': invalidate(`${base}/followers`); invalidate(`${base}/expeditions/`); break;
    case 'member': invalidate(`${base}/members`); invalidate(base, { exact: true }); break;
    // réglages : le temps qui passe éteint les torches et change la lumière du dehors (vision du plateau, 2.5)
    case 'campaign': invalidate(base, { exact: true }); invalidate('/api/campaigns', { exact: true }); invalidateBoards(base); invalidate(`${base}/homebrew`); invalidate(`${base}/reference`); invalidate(`${base}/layouts`); invalidate(`${base}/classic`); invalidate(`${base}/visuels`, { exact: true }); break;
    case 'dice': if (hasItem) applyDice(base, evt); else invalidate(`${base}/dice`); break;
    // 3.0 (lot 4, JO4) : réactions d'une ligne du fil (l'objet porte celles que ce compte voit) ; chuchotements : rangés
    // par views/_soiree-chuchotements.js (l'avis ne part qu'aux participants), relus ici sans objet
    case 'reaction': {
      const k = hasItem && evt.item.sessionId ? `${base}/sessions/${evt.item.sessionId}/reactions` : null;
      const e = k ? fresh(k) : null;
      if (e && e.data?.items) set(k, { ...e.data, items: { ...e.data.items, [evt.id]: evt.item.reactions || [] } });
      else invalidateWhere((key) => key.startsWith(`${base}/sessions/`) && key.endsWith('/reactions'));
      break;
    }
    case 'whisper': if (!hasItem && !evt.gone) invalidate(`${base}/whispers`, { exact: true }); break;
    // 3.2 (lot 10, MJ7 + MJ8) : carnet de bord du MJ (l'avis ne part qu'aux MJ) et projecteurs qui en dépendent
    case 'logbook': invalidate(`${base}/logbook`); invalidate(`${base}/spotlight`); break;
    // contenu maison (version de règles personnalisée) : liste, index du compendium, référence et monstres fusionnés
    case 'homebrew': invalidate(`${base}/homebrew`); invalidate(`${base}/reference`); invalidate(`${base}/classic`); invalidate(`${base}/visuels`); break;
    // 4.0 (visuels) : visuel d'une fiche posé, proposé, accepté, refusé ou retiré : visuels affichés et propositions
    case 'visual': invalidate(`${base}/visuels`, { exact: true }); invalidate(`${base}/visuels/propositions`, { exact: true }); break;
    case 'notification': invalidate('/api/notifications'); break;
    // administration (QA MJ-25) : une action arrivée d'ailleurs (autre administrateur, lien de réinitialisation utilisé,
    // compte créé par invitation, sauvegarde) : comptes, invitations, journal et sauvegardes relus
    case 'admin': invalidate('/api/admin'); break;
    // message à tous posé, remplacé ou retiré (2.7, A7) : le bandeau se relit
    case 'announcement': invalidate('/api/announcements'); break;
    // télécommande du conteur (après la 4.3.1) : créée, ouverte, un geste, éteinte (l'avis ne part qu'aux organisateurs)
    case 'conteur': invalidate(`${base}/telecommandes`, { exact: true }); break;
    case 'resync': invalidate(base); break;
    case 'replayed': invalidate(evt.url.split('?')[0]); break;
    default: break;
  }
}

/** Clés en cache (tests de bout en bout : rien de ce qui n'est pas pour ce compte ne doit s'y trouver). */
export const keys = () => [...cache.keys()];
export const store = { use, get, enAttente, set, patch, fetch: fetchKey, warm, invalidate, invalidateWhere, retryFailed, clear, onChange, track, onEvent, keys };

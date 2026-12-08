/* Hubs de navigation (3.0, UX2) : les espaces Compagnie et MJ ont une page d'accueil en grille (une carte par rubrique,
   avec son compteur et ses nouveautés depuis la dernière visite) et quatre onglets épinglés au choix de chacun, les
   autres derrière « Tout ». Module pur (aucun DOM, aucun Node) partagé par le client et le serveur :
   - HUB_RUBRICS : pour chaque hub, les rubriques comptées et les types d'entrée qu'elles comptent (le serveur compte
     avec les droits de lecture de l'acteur, GET /api/campaigns/:cid/hubs/:space) ;
   - préférences du membre dans la campagne (GET/PATCH …/prefs, nettoyées par sanitizeLayoutPrefs) :
     `hubPins` ({ compagnie: [ids], mj: [ids] }, quatre au plus par hub ; absent : les quatre premiers onglets),
     `hubSeen` ({ <rubrique>: date ISO } : dernière visite de chaque rubrique, pour « nouveau depuis ta visite »),
     `recents` ([{ v, id?, t?, at }] : les huit derniers écrans ou fiches ouverts, le plus récent d'abord). */

/** Espaces qui ont un hub. */
export const HUB_SPACES = Object.freeze(['compagnie', 'mj']);
/** Onglets épinglés par hub (les autres derrière « Tout »). */
export const HUB_PINS = 4;
/** Écrans gardés dans « Récents ». */
export const RECENTS_MAX = 8;
const ID_RE = /^[a-z][a-z0-9-]{0,39}$/;
const ENTRY_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/g;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Rubriques comptées de chaque hub : id de l'onglet → { types, mine?, open? }.
 * - types : types d'entrée comptés (lisibles par l'acteur) ;
 * - mine : seulement les entrées de l'acteur (rencontres, notes de préparation du MJ) ;
 * - open : seulement celles qui ne sont pas terminées (quêtes ouvertes ou en cours) ; notStatus : sauf ce statut
 *   (rencontres déjà jouées) ; tag : seulement les entrées qui portent cette étiquette (notes de préparation) ;
 * - view : écran de la rubrique quand il ne porte pas son nom (module éteint → rubrique absente).
 * Une rubrique absente (Activité, Bilans, Livre, écran du MJ…) n'a pas de compteur : sa carte n'en montre pas.
 */
export const HUB_RUBRICS = Object.freeze({
  compagnie: Object.freeze({
    wiki: { types: ['npc', 'place', 'faction', 'item', 'creature', 'clue'] },
    quetes: { types: ['quest'], open: ['open', 'active'] },
    chronologie: { types: ['session', 'event'] },
    butin: { types: ['loot', 'stash', 'debt'] },
    suivants: { types: ['follower'] },
    rumeurs: { types: ['rumor', 'theory'] },
    citations: { types: ['quote'] },
    relations: { types: ['relation'] },
    documents: { types: ['handout'] },
    boite: { types: ['question'] },
    trophees: { types: ['achievement'], view: 'pantheon' },
  }),
  mj: Object.freeze({
    ambiance: { types: ['ambiance'] },
    preparation: { types: ['note'], mine: true, tag: 'prep' },
    scenes: { types: ['plan'] },
    rencontres: { types: ['encounter'], mine: true, notStatus: 'used' },
  }),
});
export const isHubSpace = (id) => HUB_SPACES.includes(id);

/** Liste d'identifiants d'écrans propre (sans doublon, bornée). */
function idList(v, max) {
  return Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && ID_RE.test(x)))].slice(0, max) : [];
}
/** Onglets épinglés propres : { compagnie?: [ids], mj?: [ids] } (quatre au plus chacun), ou null. */
export function cleanHubPins(v) {
  if (!isObj(v)) return null;
  const out = {};
  for (const s of HUB_SPACES) if (Array.isArray(v[s])) out[s] = idList(v[s], HUB_PINS);
  return out;
}
/** Dernières visites propres : { <rubrique>: date ISO } (40 rubriques au plus), ou null. */
export function cleanHubSeen(v) {
  if (!isObj(v)) return null;
  const out = {};
  for (const [k, d] of Object.entries(v).slice(0, 60)) {
    if (ID_RE.test(k) && typeof d === 'string' && ISO_RE.test(d)) out[k] = d;
    if (Object.keys(out).length >= 40) break;
  }
  return out;
}
/** Récents propres : [{ v, id?, t?, at }] (huit au plus, sans doublon d'écran et de fiche), ou null. */
export function cleanRecents(v) {
  if (!Array.isArray(v)) return null;
  const out = [];
  const seen = new Set();
  for (const r of v) {
    if (!isObj(r) || typeof r.v !== 'string' || !ID_RE.test(r.v)) continue;
    const id = typeof r.id === 'string' && ENTRY_ID_RE.test(r.id) ? r.id : null;
    const key = `${r.v}/${id || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const item = { v: r.v, at: typeof r.at === 'string' && ISO_RE.test(r.at) ? r.at : null };
    if (id) item.id = id;
    if (typeof r.t === 'string') { const t = r.t.replace(CONTROL_RE, ' ').trim().slice(0, 80); if (t) item.t = t; }
    out.push(item);
    if (out.length >= RECENTS_MAX) break;
  }
  return out;
}
/**
 * Ajoute un écran ouvert en tête des récents (le même écran ou la même fiche remonte). Rend la nouvelle liste.
 * r : { v, id?, t? } ; at : date ISO.
 */
export function pushRecent(list, r, at) {
  const cur = cleanRecents(list) || [];
  const id = r?.id || null;
  const prev = cur.find((x) => x.v === r?.v && (x.id || null) === id);
  const item = { v: r?.v, ...(id ? { id } : {}), ...(r?.t || prev?.t ? { t: r?.t || prev.t } : {}), at };
  return cleanRecents([item, ...cur.filter((x) => x !== prev)]) || [];
}

/**
 * Lit le paramètre `seen` de la route du résumé : « rubrique:date,rubrique:date… » → { rubrique: date } (dates ISO
 * valides seulement, rubriques du hub seulement).
 */
export function parseSeen(space, raw) {
  const rubrics = HUB_RUBRICS[space] || {};
  const out = {};
  for (const part of String(raw || '').split(',').slice(0, 40)) {
    const i = part.indexOf(':');
    if (i < 1) continue;
    const k = part.slice(0, i);
    const d = part.slice(i + 1);
    if (Object.hasOwn(rubrics, k) && ISO_RE.test(d)) out[k] = d;
  }
  return out;
}
/** Paramètre `seen` (inverse de parseSeen), dans l'ordre des rubriques du hub. */
export function seenParam(space, seen) {
  const rubrics = HUB_RUBRICS[space] || {};
  return Object.keys(rubrics).filter((k) => typeof seen?.[k] === 'string' && ISO_RE.test(seen[k])).map((k) => `${k}:${seen[k]}`).join(',');
}

/**
 * Nettoie les clés de navigation d'un objet de préférences de membre (écriture côté serveur, avec sanitizeLayoutPrefs de
 * shared/layouts.js) : hubPins, hubSeen, recents (null permis : rien de réglé), navAt (instant de la dernière écriture).
 * Les autres clés restent.
 */
export function sanitizeNavPrefs(prefs) {
  if (!isObj(prefs)) return prefs;
  const out = { ...prefs };
  if ('hubPins' in out && out.hubPins !== null) out.hubPins = cleanHubPins(out.hubPins);
  if ('hubSeen' in out && out.hubSeen !== null) out.hubSeen = cleanHubSeen(out.hubSeen);
  if ('recents' in out && out.recents !== null) out.recents = cleanRecents(out.recents);
  if ('navAt' in out) { const n = Number(out.navAt); out.navAt = Number.isFinite(n) && n > 0 ? Math.round(n) : 0; }
  return out;
}

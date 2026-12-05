/* Fiches précises de la version de règles masquées par le MJ (settings.hiddenRefs = { genre: [ids] }) : logique pure
   (sans DOM), testée par test/web/masquer.test.js. Le serveur fait foi (services/homebrew.js : recherche, fiche,
   connecteur) ; le client applique la même règle à ses listes tirées des fichiers de la version :
   - joueur et invité : une fiche masquée disparaît (compendium, recherche, info-bulles, création, sorts) ;
   - MJ : il la voit, marquée « masquée », et peut la ré-afficher ;
   - tirages et générateurs (rencontres aléatoires, trésor, marchand) : jamais de fiche masquée, quel que soit le rôle.
   Les fiches des personnages ne changent pas (un sort déjà appris reste sur la fiche). */

export const MAX_HIDDEN = 1000;
const kindOf = (r) => (Array.isArray(r) ? r[0] : r?.kind);
const idOf = (r) => String(Array.isArray(r) ? r[1] : r?.id);

/** Fiche masquée dans la table (Map genre → Set(ids)) ? */
export const isHiddenIn = (map, kind, id) => !!map?.get?.(kind)?.has(String(id));

/**
 * Lignes vues selon le rôle. rows : objets { kind, id, … } ou tableaux [genre, id, …] (srd-index.json).
 * o.kind : genre de toutes les lignes (données d'un seul genre, par ex. srd-sorts.json : { id, … }).
 * MJ (o.gm) : tout, les objets masqués marqués hidden: true ; sinon les fiches masquées sont retirées.
 */
export function applyHidden(rows, map, { gm = false, kind = null } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  if (!map?.size) return list;
  const k = (r) => kind || kindOf(r);
  if (gm) return list.map((r) => (!Array.isArray(r) && r && isHiddenIn(map, k(r), idOf(r)) ? { ...r, hidden: true } : r));
  return list.filter((r) => r && !isHiddenIn(map, k(r), idOf(r)));
}

/** Données d'un genre sans les fiches masquées (tirages et générateurs : pour tout le monde). */
export const withoutHidden = (rows, map, kind) => applyHidden(rows, map, { gm: false, kind });

/** Réglage après masquage (on) ou ré-affichage d'une fiche : nouvel objet { genre: [ids] }, genres vides retirés. */
export function toggled(v, kind, id, on) {
  const out = {};
  for (const [k, ids] of Object.entries(v && typeof v === 'object' && !Array.isArray(v) ? v : {})) if (Array.isArray(ids) && ids.length) out[k] = [...new Set(ids.map(String))];
  const set = new Set(out[kind] || []);
  if (on) set.add(String(id)); else set.delete(String(id));
  if (set.size) out[kind] = [...set]; else delete out[kind];
  return out;
}

/** Nombre de fiches masquées. */
export const hiddenCount = (map) => [...(map?.values?.() || [])].reduce((n, s) => n + s.size, 0);

/**
 * Fiches masquées pour la liste des réglages, avec leur nom quand l'index de la version les connaît :
 * [{ kind, id, en, fr, known }] rangées dans l'ordre des genres (order), puis par nom ; dans un genre, les fiches
 * inconnues de la version actuelle (changement de version) viennent à la fin, par id.
 */
export function hiddenList(map, rows = [], { order = [], lang = 'fr' } = {}) {
  if (!map?.size) return [];
  const byKey = new Map();
  for (const r of rows || []) {
    const o = Array.isArray(r) ? { kind: r[0], id: r[1], en: r[2], fr: r[3] || '' } : r;
    if (o && isHiddenIn(map, o.kind, o.id)) byKey.set(`${o.kind}:${o.id}`, o);
  }
  const out = [];
  for (const [kind, ids] of map) for (const id of ids) {
    const r = byKey.get(`${kind}:${id}`);
    out.push(r ? { kind, id, en: r.en || r.n || id, fr: r.fr || '', known: true } : { kind, id, en: id, fr: '', known: false });
  }
  const rank = (k) => { const i = order.indexOf(k); return i < 0 ? order.length : i; };
  const name = (x) => (lang === 'fr' && x.fr ? x.fr : x.en);
  return out.sort((a, b) => rank(a.kind) - rank(b.kind) || String(a.kind).localeCompare(String(b.kind)) || (b.known - a.known) || name(a).localeCompare(name(b), lang));
}

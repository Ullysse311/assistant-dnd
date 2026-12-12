/* 4.0 (chantier lieux-ville) : le dessin vectoriel d'une carte de village ou de ville (map.data.ville), sa validation à
   l'écriture et sa PROJECTION pour les joueurs (seuls les éléments posés sur des cases révélées partent). Logique pure,
   partagée par le serveur (shared/mapdata.js : validateMapData, projectMapData) et le client. Aucune dépendance.

   map.data.ville (unités de carte, entiers ; 32 par case de 3 m) :
     { v: 1, t: hameau|village|bourg|ville, e: aucune|riviere|cote, m: aucune|palissade|muraille, nom (nom de la ville),
       rues: [{ id, k: 1 route | 2 principale | 3 secondaire | 4 ruelle, w (largeur), p: [x0, y0, x1, y1…] }],
       places: [{ k: marche|parvis|cour, p }], bat: [{ p (polygone), t?: temple|donjon|logis|halle, q?: quartier (une
       lettre, QCODE de shared/ville.js) }], murs: [{ k: muraille|palissade|chateau, p (ligne) }], tours: [{ x, y, r, g? }],
       portes: [{ x, y, dx, dy (direction × 100), w }], ponts: [{ p: [x1, y1, x2, y2], w }], quais: [{ p }],
       jetees: [{ p }], champs: [{ k: ble|pre|vigne|verger|potager, p, s: [dx, dy] (sens des sillons × 100) }] }
   Les cases restent la règle du jeu : le dessin n'est montré que là où la case le permet (views/_carte-ville-dessin.js). */

/** Lieux notables d'une ville (repères « pin » : data.lieu { type, variante, taille, graine, nom }) : types, variantes,
    tailles. Le générateur d'intérieurs (chantier lieux-batiments) reçoit ces valeurs telles quelles. */
export const TYPES_LIEU = Object.freeze(['taverne', 'boutique', 'maison', 'temple', 'chateau']);
export const VARIANTES_LIEU = Object.freeze({ taverne: ['taverne', 'auberge'], boutique: ['general', 'forge', 'apothicaire', 'magie', 'armurier', 'libraire'], maison: ['modeste', 'aisee'], temple: ['sanctuaire', 'temple'], chateau: ['manoir', 'citadelle'] });
export const TAILLES_LIEU = Object.freeze(['petite', 'moyenne', 'grande']);

export const VILLE_LIMITES = Object.freeze({ rues: 800, points: 600, places: 24, bat: 5000, sommets: 16, murs: 120, tours: 600, portes: 60, ponts: 30, quais: 60, jetees: 30, champs: 600, nom: 120 });
const K = Object.freeze({
  t: ['hameau', 'village', 'bourg', 'ville'], e: ['aucune', 'riviere', 'cote'], m: ['aucune', 'palissade', 'muraille'],
  place: ['marche', 'parvis', 'cour'], bat: ['temple', 'donjon', 'logis', 'halle'], q: ['m', 't', 'a', 'p', 'b', 'f', 'c'],
  mur: ['muraille', 'palissade', 'chateau'], champ: ['ble', 'pre', 'vigne', 'verger', 'potager'],
});
const fini = (v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e6;
const err = (quoi) => { throw new Error(`ville : ${quoi}`); };
function ligne(p, min, max, quoi) {
  if (!Array.isArray(p) || p.length % 2 || p.length < min * 2 || p.length > max * 2 || !p.every(fini)) err(quoi);
}
function liste(v, max, quoi) {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max) err(quoi);
  return v;
}
const objet = (x, quoi) => { if (!x || typeof x !== 'object' || Array.isArray(x)) err(quoi); return x; };

/** Vérifie map.data.ville (erreur lisible sinon). */
export function validerVille(v) {
  if (v === undefined || v === null) return;
  objet(v, 'objet attendu');
  const L = VILLE_LIMITES;
  if (v.t !== undefined && !K.t.includes(v.t)) err('taille inconnue');
  if (v.e !== undefined && !K.e.includes(v.e)) err('eau inconnue');
  if (v.m !== undefined && !K.m.includes(v.m)) err('enceinte inconnue');
  if (v.nom !== undefined && (typeof v.nom !== 'string' || v.nom.length > L.nom)) err('nom trop long');
  for (const r of liste(v.rues, L.rues, 'trop de rues')) { objet(r, 'rue invalide'); if (![1, 2, 3, 4].includes(r.k) || !fini(r.w) || !Number.isInteger(r.id)) err('rue invalide'); ligne(r.p, 2, L.points, 'rue invalide'); }
  for (const x of liste(v.places, L.places, 'trop de places')) { objet(x, 'place invalide'); if (!K.place.includes(x.k)) err('place invalide'); ligne(x.p, 3, L.sommets, 'place invalide'); }
  for (const b of liste(v.bat, L.bat, 'trop de bâtiments')) { objet(b, 'bâtiment invalide'); ligne(b.p, 3, L.sommets, 'bâtiment invalide'); if (b.t !== undefined && !K.bat.includes(b.t)) err('bâtiment invalide'); if (b.q !== undefined && !K.q.includes(b.q)) err('bâtiment invalide'); }
  for (const m of liste(v.murs, L.murs, 'trop de murs')) { objet(m, 'mur invalide'); if (!K.mur.includes(m.k)) err('mur invalide'); ligne(m.p, 2, L.points, 'mur invalide'); }
  for (const t of liste(v.tours, L.tours, 'trop de tours')) { objet(t, 'tour invalide'); if (![t.x, t.y, t.r].every(fini)) err('tour invalide'); }
  for (const g of liste(v.portes, L.portes, 'trop de portes')) { objet(g, 'porte invalide'); if (![g.x, g.y, g.dx, g.dy, g.w].every(fini)) err('porte invalide'); }
  for (const b of liste(v.ponts, L.ponts, 'trop de ponts')) { objet(b, 'pont invalide'); ligne(b.p, 2, 2, 'pont invalide'); if (!fini(b.w)) err('pont invalide'); }
  for (const q of liste(v.quais, L.quais, 'trop de quais')) { objet(q, 'quai invalide'); ligne(q.p, 2, L.points, 'quai invalide'); }
  for (const j of liste(v.jetees, L.jetees, 'trop de jetées')) { objet(j, 'jetée invalide'); ligne(j.p, 3, L.sommets, 'jetée invalide'); }
  for (const c of liste(v.champs, L.champs, 'trop de champs')) {
    objet(c, 'champ invalide');
    if (!K.champ.includes(c.k)) err('champ invalide');
    ligne(c.p, 3, L.sommets, 'champ invalide');
    if (c.s !== undefined && (!Array.isArray(c.s) || c.s.length !== 2 || !c.s.every(fini))) err('champ invalide');
  }
}

/** Centre (moyenne des sommets) d'une liste plate. */
const milieu = (p) => { let x = 0, y = 0; const n = p.length / 2; for (let k = 0; k < p.length; k += 2) { x += p[k]; y += p[k + 1]; } return [x / n, y / n]; };
/** Morceaux d'une ligne plate dont les points sont sur des cases révélées (deux points au moins). */
function morceaux(p, vu) {
  const out = [];
  let cur = [];
  for (let k = 0; k < p.length; k += 2) {
    if (vu(p[k], p[k + 1])) cur.push(p[k], p[k + 1]);
    else { if (cur.length >= 4) out.push(cur); cur = []; }
  }
  if (cur.length >= 4) out.push(cur);
  return out;
}

/**
 * Ce qu'un joueur reçoit du dessin quand le brouillard couvre la carte : vu(x, y) dit si la case sous un point (unités
 * de carte) est révélée. Rues, murs et quais coupés aux cases cachées ; places, bâtiments, tours, portes, ponts,
 * jetées et champs gardés si leur centre est révélé. Une donnée illisible donne null (rien n'est envoyé).
 */
export function projeterVille(v, vu) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  try {
    validerVille(v);
    const garde = (arr, f) => (Array.isArray(arr) ? arr.filter(f) : []);
    const centreVu = (x) => { const [cx, cy] = milieu(x.p); return vu(cx, cy); };
    const rues = [];
    for (const r of v.rues || []) for (const p of morceaux(r.p, vu)) rues.push({ ...r, p });
    const murs = [];
    for (const m of v.murs || []) for (const p of morceaux(m.p, vu)) murs.push({ ...m, p });
    const quais = [];
    for (const q of v.quais || []) for (const p of morceaux(q.p, vu)) quais.push({ ...q, p });
    return {
      v: v.v, t: v.t, e: v.e, m: v.m, ...(v.nom !== undefined ? { nom: v.nom } : {}),
      rues, murs, quais,
      places: garde(v.places, centreVu), bat: garde(v.bat, centreVu), jetees: garde(v.jetees, centreVu), champs: garde(v.champs, centreVu),
      ponts: garde(v.ponts, centreVu),
      tours: garde(v.tours, (t) => vu(t.x, t.y)), portes: garde(v.portes, (g) => vu(g.x, g.y)),
    };
  } catch { return null; }
}

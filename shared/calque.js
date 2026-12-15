/* 4.3 (chantier cartographes) : la « Carte des joueurs », calque que les membres tracent de mémoire par-dessus une carte
   (la carte du MJ, montrée en pâle, n'est jamais touchée), ou sur un fond vierge ou une image qu'ils déposent (carte des
   joueurs seule : entrée `map` avec `data.joueurs = true`). Module pur, partagé par le serveur (services/calque.js :
   écritures, droits, projection), le client (views/carte-joueurs.js : simplification du tracé avant l'envoi) et le
   connecteur (résumé de get_map). Aucun DOM, aucun accès à Node.

   map.data.calque (écrit seulement par les routes …/entries/:id/calque, jamais par le PATCH de la carte ni servi avec
   elle, comme le plateau `board`, la région et le donjon : SIDE_KEYS de services/cartes.js) :
   { items: [Element], masque?: { by, at } (calque masqué par le MJ ou un organisateur), retires?: [Element & { rb, ra }]
     (derniers éléments retirés, pour « Annuler » ; jamais servis) }
   Element : { id, k: 'p' (repère) | 't' (tracé), by (auteur), at (pose), maj? (dernière correction), sur (true : sûr,
     false : incertain), nom? (80), note? (300) ; repère : x, y (0..1, relatifs à la carte comme les repères `pin`) ;
     tracé : g ('riviere' | 'chemin' | 'autre'), pts: [[x, y]…] (2 à 200 points, 0..1) }
   Une écriture par geste ; les désaccords restent côte à côte (deux tracés de la même rivière sont deux éléments
   signés) ; chacun corrige ou retire les siens ; le MJ ou un organisateur (geste `calque` de shared/tenue.js) retire
   un élément déplacé et masque le calque d'un geste. */

/** Bornes du calque. pointsTotal : points de tous les tracés réunis (taille de la data de la carte). */
export const CALQUE = Object.freeze({ items: 400, points: 200, pointsTotal: 8000, nom: 80, note: 300, retires: 30 });
/** Genres d'un tracé (couleur et légende côté client). */
export const GENRES_TRACE = Object.freeze(['riviere', 'chemin', 'autre']);
/** Opérations d'écriture (POST …/calque). */
export const OPS_CALQUE = Object.freeze(['add', 'edit', 'remove', 'restore', 'mask']);

/**
 * Refus d'une opération : `code` stable, traduit en message par le service (services/calque.js MSG_CALQUE).
 * Codes : op, position, trace, nom, plein, points, inconnu, auteur, masque, moderateur, retour.
 */
export class CalqueError extends Error { constructor(code) { super(code); this.code = code; } }
const refus = (code) => { throw new CalqueError(code); };

const rond = (v) => Math.round(v * 10000) / 10000;
/** Coordonnée relative (0..1, quatre décimales), ou null si ce n'est pas un nombre. */
export function coord(v) {
  if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null;
  const n = Number(v);
  return Number.isFinite(n) ? rond(Math.min(1, Math.max(0, n))) : null;
}
/** Texte d'un membre nettoyé (caractères de contrôle retirés, sauf les retours à la ligne d'une note), borné. */
export function texteCalque(v, max, { lignes = false } = {}) {
  if (v === null || v === undefined) return '';
  // eslint-disable-next-line no-control-regex
  const s = String(v).replace(lignes ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, ' ');
  return (lignes ? s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ')).trim().slice(0, max);
}

/** Distance d'un point au segment [a, b] (coordonnées relatives). */
function distSegment(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
/**
 * Ligne simplifiée (Ramer-Douglas-Peucker, tolérance `eps` en coordonnées relatives) : un tracé à main levée garde sa
 * forme avec bien moins de points. Les extrémités restent.
 * @param {number[][]} pts
 * @param {number} [eps]
 * @returns {number[][]}
 */
export function simplifierTrace(pts, eps = 0.002) {
  if (!Array.isArray(pts) || pts.length < 3) return Array.isArray(pts) ? pts.slice() : [];
  const garder = new Uint8Array(pts.length);
  garder[0] = 1; garder[pts.length - 1] = 1;
  const pile = [[0, pts.length - 1]];
  while (pile.length) {
    const [i, j] = /** @type {number[]} */ (pile.pop());
    let max = 0, k = -1;
    for (let m = i + 1; m < j; m++) { const d = distSegment(pts[m], pts[i], pts[j]); if (d > max) { max = d; k = m; } }
    if (k >= 0 && max > eps) { garder[k] = 1; pile.push([i, k], [k, j]); }
  }
  return pts.filter((_, i) => garder[i]);
}
/**
 * Points d'un tracé reçu : chaque point [x, y] borné et arrondi, doublons consécutifs retirés, simplifié au besoin
 * (au plus CALQUE.points points, un point sur k pour un gribouillis). Rend null si le tracé est illisible ou fait
 * moins de deux points distincts.
 * @param {any} pts
 * @returns {number[][]|null}
 */
export function pointsTrace(pts) {
  if (!Array.isArray(pts) || pts.length < 2 || pts.length > 5000) return null;
  /** @type {number[][]} */
  const out = [];
  for (const p of pts) {
    if (!Array.isArray(p) || p.length < 2) return null;
    const x = coord(p[0]), y = coord(p[1]);
    if (x === null || y === null) return null;
    const der = out[out.length - 1];
    if (!der || der[0] !== x || der[1] !== y) out.push([x, y]);
  }
  if (out.length < 2) return null;
  let s = out;
  for (let eps = 0.0005; s.length > CALQUE.points && eps < 0.05; eps *= 2) s = simplifierTrace(out, eps);
  // gribouillis qui résiste à la simplification : un point sur k, extrémités gardées
  if (s.length > CALQUE.points) {
    const k = (s.length - 1) / (CALQUE.points - 1);
    s = Array.from({ length: CALQUE.points }, (_, i) => s[Math.round(i * k)]);
  }
  return s;
}

const ID_RE = /^[A-Za-z0-9]{4,16}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/;
/** Élément enregistré relu (tolérant) : null s'il est illisible. */
function elementLu(e) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
  if (typeof e.id !== 'string' || !ID_RE.test(e.id) || typeof e.by !== 'string' || !e.by) return null;
  /** @type {Record<string, any>} */
  const out = { id: e.id, k: e.k === 't' ? 't' : 'p', by: e.by, at: typeof e.at === 'string' && DATE_RE.test(e.at) ? e.at : '', sur: e.sur !== false };
  if (typeof e.maj === 'string' && DATE_RE.test(e.maj)) out.maj = e.maj;
  const nom = texteCalque(e.nom, CALQUE.nom);
  if (nom) out.nom = nom;
  const note = texteCalque(e.note, CALQUE.note, { lignes: true });
  if (note) out.note = note;
  if (out.k === 'p') {
    const x = coord(e.x), y = coord(e.y);
    if (x === null || y === null) return null;
    out.x = x; out.y = y;
  } else {
    const pts = pointsTrace(e.pts);
    if (!pts) return null;
    out.g = GENRES_TRACE.includes(e.g) ? e.g : 'autre';
    out.pts = pts;
  }
  return out;
}
/** Nombre de points de tous les tracés. */
export const pointsDe = (items) => items.reduce((n, e) => n + (e.k === 't' ? e.pts.length : 0), 0);

/**
 * data.calque relu : éléments lisibles (identifiants uniques, au plus CALQUE.items), masque, éléments retirés gardés.
 * Une valeur absente ou illisible donne un calque vide.
 * @param {any} raw
 * @returns {{ items: Record<string, any>[], masque: { by: string, at: string }|null, retires: Record<string, any>[] }}
 */
export function normaliserCalque(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const vus = new Set();
  const items = [];
  for (const e of Array.isArray(src.items) ? src.items : []) {
    const x = elementLu(e);
    if (!x || vus.has(x.id) || items.length >= CALQUE.items) continue;
    vus.add(x.id); items.push(x);
  }
  const m = src.masque;
  const masque = m && typeof m === 'object' && typeof m.by === 'string' ? { by: m.by, at: typeof m.at === 'string' ? m.at : '' } : null;
  const retires = [];
  for (const e of Array.isArray(src.retires) ? src.retires : []) {
    const x = elementLu(e);
    if (!x || vus.has(x.id) || typeof e.rb !== 'string') continue;
    vus.add(x.id); retires.push({ ...x, rb: e.rb, ra: typeof e.ra === 'string' ? e.ra : '' });
  }
  return { items, masque, retires: retires.slice(-CALQUE.retires) };
}

/** Champs communs d'un élément (nom, note, certitude) lus dans une opération. */
function champs(op, base = {}) {
  /** @type {Record<string, any>} */
  const out = { ...base };
  if ('nom' in op) { const n = texteCalque(op.nom, CALQUE.nom); if (n) out.nom = n; else delete out.nom; }
  if ('note' in op) { const n = texteCalque(op.note, CALQUE.note, { lignes: true }); if (n) out.note = n; else delete out.note; }
  if ('sur' in op) out.sur = op.sur !== false;
  return out;
}

/**
 * Applique une opération au calque (pur). qui : { userId, moderateur (MJ ou organisateur), now (ISO), newId () → id }.
 * Rend { calque, item } (item : l'élément créé, corrigé, retiré ou rendu ; null pour le masque). CalqueError sinon.
 * - add { k: 'p', x, y, nom, note?, sur? } (nom obligatoire) · add { k: 't', pts, g?, nom?, note?, sur? }
 * - edit { id, nom?, note?, sur?, g?, x?, y?, pts? } : l'auteur seul
 * - remove { id } : l'auteur, ou un modérateur ; l'élément est gardé dans `retires` (Annuler)
 * - restore { id } : qui l'a retiré seulement (un élément retiré par le MJ ne revient pas par son auteur)
 * - mask { on } : un modérateur
 * Calque masqué : seul un modérateur écrit.
 * @param {any} raw data.calque actuelle
 * @param {any} op
 * @param {{ userId: string, moderateur: boolean, now: string, newId: () => string }} qui
 */
export function appliquerCalque(raw, op, qui) {
  const c = normaliserCalque(raw);
  const o = op && typeof op === 'object' ? op : {};
  if (!OPS_CALQUE.includes(o.op)) refus('op');
  if (o.op === 'mask') {
    if (!qui.moderateur) refus('moderateur');
    const masque = o.on ? (c.masque || { by: qui.userId, at: qui.now }) : null;
    return { calque: { ...c, masque }, item: null };
  }
  if (c.masque && !qui.moderateur) refus('masque');
  const trouve = (id) => c.items.find((e) => e.id === String(id ?? '')) || refus('inconnu');
  if (o.op === 'add') {
    if (c.items.length >= CALQUE.items) refus('plein');
    /** @type {Record<string, any>} */
    let item = { id: qui.newId(), k: o.k === 't' ? 't' : 'p', by: qui.userId, at: qui.now, sur: o.sur !== false };
    if (item.k === 'p') {
      const x = coord(o.x), y = coord(o.y);
      if (x === null || y === null) refus('position');
      item = champs(o, { ...item, x, y });
      if (!item.nom) refus('nom');
    } else {
      const pts = pointsTrace(o.pts) || refus('trace');
      item = champs(o, { ...item, g: GENRES_TRACE.includes(o.g) ? o.g : 'autre', pts });
      if (pointsDe(c.items) + pts.length > CALQUE.pointsTotal) refus('points');
    }
    return { calque: { ...c, items: [...c.items, item] }, item };
  }
  const cible = o.op === 'restore' ? null : trouve(o.id);
  if (o.op === 'edit') {
    if (!cible || cible.by !== qui.userId) refus('auteur');
    let item = champs(o, { ...cible, maj: qui.now });
    if (item.k === 'p') {
      if ('x' in o || 'y' in o) {
        const x = coord('x' in o ? o.x : item.x), y = coord('y' in o ? o.y : item.y);
        if (x === null || y === null) refus('position');
        item = { ...item, x, y };
      }
      if (!item.nom) refus('nom');
    } else {
      if ('g' in o) item.g = GENRES_TRACE.includes(o.g) ? o.g : 'autre';
      if ('pts' in o) {
        const pts = pointsTrace(o.pts) || refus('trace');
        if (pointsDe(c.items) - item.pts.length + pts.length > CALQUE.pointsTotal) refus('points');
        item.pts = pts;
      }
    }
    return { calque: { ...c, items: c.items.map((e) => (e.id === item.id ? item : e)) }, item };
  }
  if (o.op === 'remove') {
    if (!cible || (cible.by !== qui.userId && !qui.moderateur)) refus('auteur');
    const retire = { ...cible, rb: qui.userId, ra: qui.now };
    return { calque: { ...c, items: c.items.filter((e) => e.id !== cible?.id), retires: [...c.retires, retire].slice(-CALQUE.retires) }, item: cible };
  }
  // restore : seulement un élément encore gardé, par qui l'a retiré
  const r = c.retires.find((e) => e.id === String(o.id ?? ''));
  if (!r || r.rb !== qui.userId) refus('retour');
  if (c.items.length >= CALQUE.items) refus('plein');
  const { rb: _rb, ra: _ra, ...item } = /** @type {Record<string, any>} */ (r);
  if (item.k === 't' && pointsDe(c.items) + item.pts.length > CALQUE.pointsTotal) refus('points');
  return { calque: { ...c, items: [...c.items, item], retires: c.retires.filter((e) => e.id !== item.id) }, item };
}

/**
 * Calque tel qu'un lecteur le reçoit : sans les éléments retirés ; masqué, rien d'autre que le masque pour qui ne
 * modère pas.
 * @param {any} raw
 * @param {{ moderateur?: boolean }} [o]
 */
export function projeterCalque(raw, { moderateur = false } = {}) {
  const c = normaliserCalque(raw);
  if (c.masque && !moderateur) return { masque: true, items: [] };
  return { masque: !!c.masque, items: c.items };
}

/** Résumé chiffré (connecteur, aide) : repères, tracés, auteurs distincts, éléments incertains. */
export function resumeCalque(items) {
  const l = Array.isArray(items) ? items : [];
  return { reperes: l.filter((e) => e.k === 'p').length, traces: l.filter((e) => e.k === 't').length, auteurs: new Set(l.map((e) => e.by)).size, incertains: l.filter((e) => e.sur === false).length };
}

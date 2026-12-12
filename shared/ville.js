/* 4.0 (chantier lieux-ville) : générateur de HAMEAUX, VILLAGES, BOURGS et VILLES (cartes à cases carrées, une case vaut
   3 m, 10 pieds). Écrit à la main, sans copier aucun générateur (principes seulement : routes d'arrivée qui deviennent
   les rues principales, place du marché au croisement, îlots bordés de maisons alignées sur la rue — parcelles en
   lanières —, ruelles qui recoupent les îlots, enceinte et portes, faubourgs le long des routes, champs en lanières
   autour). Déterministe : même graine, mêmes réglages → même ville, sur tout moteur (directions tirées d'une table
   arrondie, bruit de valeur, aucune exponentielle) ; rapide (moins de 100 ms pour une ville murée).

   Appel : genererVille({ taille, cols, rows, density, seed, eau, enceinte, lang }) depuis shared/mapgen.js (type
   « town »). Renvoie { cells, labels, symbols, ville, lieux } :
   - cells : une lettre par case, celles des souterrains (« . » sol où l'on marche : rue, place, pont, jardin, pré,
     champ ; « # » bâtiment, mur, tour ; « + » porte de l'enceinte ; « ~ » eau ; « % » bois, terrain difficile) : la
     règle du jeu (déplacement, vision, brouillard, éditeur) ; le dessin suit les cases que le MJ repeint ;
   - labels : noms des quartiers (k 'q'), des rues (k 'r', r : identifiant de la rue, posé le long de son tracé), des
     places (k 'pl'), de l'eau (k 'w'), des portes (k 'pt') et des villages où mènent les routes (k 'dest') ;
   - ville : le dessin vectoriel, en unités de carte (entiers ; 32 par case) — rues { id, k (1 route, 2 principale,
     3 secondaire, 4 ruelle), w, p }, places, bâtiments bat { p, t? }, enceinte murs, tours, portes, ponts, quais,
     jetées, champs { k, p, s } ; format complet et projection des joueurs : shared/mapdata.js ;
   - lieux : lieux notables { id, x, y (fractions de la carte), lieu: { type, variante, taille, graine, nom } }, posés
     par le client en repères (entrées « pin » enfants de la carte, cachés aux joueurs à la création). */
import { rng, hashSeed } from './mapgen-base.js';
import { bruit2 } from './cartographie.js';
import * as N from './ville-noms.js';

export const TAILLES_VILLE = Object.freeze(['hameau', 'village', 'bourg', 'ville']);
/** Colonnes × lignes par taille (cases de 3 m). */
export const DIM_VILLE = Object.freeze({ hameau: [56, 42], village: [80, 60], bourg: [112, 84], ville: [160, 120] });
export const EAUX_VILLE = Object.freeze(['auto', 'aucune', 'riviere', 'cote']);
export const ENCEINTES_VILLE = Object.freeze(['auto', 'aucune', 'palissade', 'muraille']);
/** Échelle d'une carte de ville : une case vaut 3 m (10 pieds). */
export const METRES_CASE_VILLE = 3;
export const PIEDS_CASE_VILLE = 10;
/** Types de lieux notables (repères) et leurs variantes (définis dans shared/ville-donnees.js, module sans import). */
export { TYPES_LIEU, VARIANTES_LIEU, TAILLES_LIEU } from './ville-donnees.js';
/** Unités de carte par case (comme les autres cartes à cases carrées). */
const U = 32;

/** Quartier d'un bâtiment dans les données (une lettre). */
export const QCODE = Object.freeze({ marche: 'm', temple: 't', artisans: 'a', port: 'p', beaux: 'b', faubourg: 'f', chateau: 'c' });

const PARAMS = {
  hameau: { rayon: 0.2, routes: [2, 3], marche: [4, 3], rue: [1.7, 1.3, 1], lot: [2.8, 4.4], prof: [2.6, 3.8], vide: 0.6, ecart: [1.5, 4.5], riv: 2.4, ruelle: 0, lien: 0 },
  village: { rayon: 0.26, routes: [3, 3], marche: [7, 5], rue: [1.9, 1.4, 1], lot: [2.5, 4.2], prof: [2.8, 4.4], vide: 0.24, ecart: [0.8, 2.6], riv: 3.2, ruelle: 22, lien: 0.6 },
  bourg: { rayon: 0.33, routes: [3, 4], marche: [9, 7], rue: [2.1, 1.5, 1], lot: [2.2, 3.6], prof: [3.2, 5], vide: 0.12, ecart: [0.5, 1.6], riv: 4.2, ruelle: 17, lien: 1 },
  ville: { rayon: 0.37, routes: [4, 5], marche: [12, 9], rue: [2.3, 1.6, 1.05], lot: [2, 3.4], prof: [3.4, 5.6], vide: 0.04, ecart: [0.4, 1.2], riv: 5.2, ruelle: 15, lien: 2 },
};

// ------------------------------------------------------------ directions (table arrondie : même valeur sur tout moteur)
const NDIR = 512;
const DIRS = Array.from({ length: NDIR }, (_, k) => { const a = (k / NDIR) * 2 * Math.PI; return [Math.round(Math.cos(a) * 1e9) / 1e9, Math.round(Math.sin(a) * 1e9) / 1e9]; });
/** Vecteur unitaire d'un angle en fraction de tour. */
const dir = (t) => DIRS[((Math.round(t * NDIR) % NDIR) + NDIR) % NDIR];
/** Fraction de tour d'un vecteur (approchée, sans trigonométrie : octant puis rapport). */
function tourDe(v) {
  const x = v[0], y = v[1], ax = Math.abs(x), ay = Math.abs(y);
  if (!ax && !ay) return 0;
  const r = ax >= ay ? ay / ax : ax / ay; // 0..1
  const a = r * (0.125 - 0.0305 * (r - 1) * r); // ≈ atan(r) / 2π, erreur < 0,2 %
  let t = ax >= ay ? a : 0.25 - a;
  if (x < 0) t = 0.5 - t;
  if (y < 0) t = 1 - t;
  return t;
}
const tourner = (v, t) => { const [c, s] = dir(t); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c]; };
const lg = (v) => Math.sqrt(v[0] * v[0] + v[1] * v[1]);
const unit = (v) => { const l = lg(v) || 1; return [v[0] / l, v[1] / l]; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const longueur = (pts) => { let s = 0; for (let k = 1; k < pts.length; k++) s += lg([pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]]); return s; };
/** Point et tangente à l'abscisse curviligne s d'une ligne. */
function surLigne(pts, s) {
  let acc = 0;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k], l = lg([b[0] - a[0], b[1] - a[1]]);
    if (acc + l >= s || k === pts.length - 1) {
      const t = l ? clamp((s - acc) / l, 0, 1) : 0;
      return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], t: unit([b[0] - a[0], b[1] - a[1]]), k };
    }
    acc += l;
  }
  return { p: pts[0], t: [1, 0], k: 1 };
}
/** Coupe une ligne entre les abscisses s0 et s1. */
function tronçon(pts, s0, s1) {
  const out = [surLigne(pts, s0).p];
  let acc = 0;
  for (let k = 1; k < pts.length; k++) {
    acc += lg([pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]]);
    if (acc > s0 && acc < s1) out.push(pts[k]);
  }
  out.push(surLigne(pts, s1).p);
  return out;
}
/** Carré de la distance d'un point à un segment. */
function d2seg(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = ax + dx * t - px, y = ay + dy * t - py;
  return x * x + y * y;
}
function dedans(x, y, poly) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
/** Intersection des segments ab et cd : t sur ab (0..1) ou -1. */
function croise(a, b, c, d) {
  const r = [b[0] - a[0], b[1] - a[1]], s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (!den) return -1;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den, u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : -1;
}
const centre = (poly) => { let x = 0, y = 0; for (const p of poly) { x += p[0]; y += p[1]; } return [x / poly.length, y / poly.length]; };
const aireP = (poly) => { let s = 0; for (let k = 0; k < poly.length; k++) { const a = poly[k], b = poly[(k + 1) % poly.length]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s / 2); };

// ------------------------------------------------------------ grille fine (demi-case) : ce qui occupe le sol
const Q = 2;
const EAU = 1, MER = 2;
function grilleFine(cols, rows) {
  const W = cols * Q, H = rows * Q, n = W * H;
  return {
    W, H, n,
    eau: new Uint8Array(n), // 1 rivière, 2 mer
    rue: new Uint16Array(n), // rue (indice + 1)
    pres: new Uint8Array(n), // nombre de rues à moins de 3 cases (écart des ruelles)
    place: new Uint8Array(n), // place, parvis, cour (sol ouvert)
    bat: new Uint8Array(n), // bâtiment
    mur: new Uint8Array(n), // enceinte et tours
    porte: new Uint8Array(n),
    pont: new Uint8Array(n), // pont, jetée (passage sur l'eau)
    zone: new Uint8Array(n), // 1 ville (intra-muros ou village), 2 faubourg
    res: new Uint8Array(n), // réservé : 1 château, 2 temple et parvis
    champ: new Uint8Array(n),
  };
}
const fx = (i) => (i + 0.5) / Q; // centre d'une demi-case (en cases)
/** Parcourt les demi-cases d'une boîte (en cases). */
function boite(G, x0, y0, x1, y1, fn) {
  const i0 = Math.max(0, Math.floor(x0 * Q)), i1 = Math.min(G.W - 1, Math.ceil(x1 * Q));
  const j0 = Math.max(0, Math.floor(y0 * Q)), j1 = Math.min(G.H - 1, Math.ceil(y1 * Q));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (fn(j * G.W + i, fx(i), fx(j)) === false) return false;
  return true;
}
/** Couloir d'une ligne (demi-largeur hw) : fn(k) pour chaque demi-case. */
function couloir(G, pts, hw, fn) {
  const h2 = hw * hw;
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k];
    boite(G, Math.min(a[0], b[0]) - hw, Math.min(a[1], b[1]) - hw, Math.max(a[0], b[0]) + hw, Math.max(a[1], b[1]) + hw, (q, x, y) => { if (d2seg(x, y, a[0], a[1], b[0], b[1]) <= h2) fn(q); });
  }
}
function polygone(G, poly, fn) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of poly) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  return boite(G, x0, y0, x1, y1, (q, x, y) => (dedans(x, y, poly) ? fn(q) : undefined));
}
const at = (G, x, y) => { const i = Math.floor(x * Q), j = Math.floor(y * Q); return i < 0 || j < 0 || i >= G.W || j >= G.H ? -1 : j * G.W + i; };

/** Rectangle orienté : origine a, axes t (façade) et n (profondeur), largeur f, profondeur d → 4 coins. */
const rect = (a, t, n, f, d) => [a, [a[0] + t[0] * f, a[1] + t[1] * f], [a[0] + t[0] * f + n[0] * d, a[1] + t[1] * f + n[1] * d], [a[0] + n[0] * d, a[1] + n[1] * d]];
/** Le rectangle (rentré de `marge`) ne touche-t-il que des demi-cases qui passent test(k) ? (bord : tout sur la carte ; un champ peut en sortir) */
/** Tous les sommets sur la carte (une marge d'une demi-case au bord) : rien ne se pose hors de la grille. */
const dansCarte = (G, pts) => pts.every((p) => p[0] >= 0.5 && p[1] >= 0.5 && p[0] <= G.W / Q - 0.5 && p[1] <= G.H / Q - 0.5);
function libreRect(G, a, t, n, f, d, test, marge = 0.12, bord = true) {
  const pts = rect(a, t, n, f, d);
  if (bord && !dansCarte(G, pts)) return false;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  return boite(G, x0, y0, x1, y1, (q, x, y) => {
    const u = (x - a[0]) * t[0] + (y - a[1]) * t[1], v = (x - a[0]) * n[0] + (y - a[1]) * n[1];
    if (u < marge || u > f - marge || v < marge || v > d - marge) return undefined;
    return test(q) ? undefined : false;
  });
}
/** Le quadrilatère convexe (rentré vers son centre) ne touche-t-il que des demi-cases qui passent test(k) ? */
function libreQuad(G, poly, test, marge = 0.16) {
  if (!dansCarte(G, poly)) return false;
  const c = centre(poly);
  const in2 = poly.map((p) => { const v = [p[0] - c[0], p[1] - c[1]], l = lg(v) || 1, k = Math.max(0, (l - marge) / l); return [c[0] + v[0] * k, c[1] + v[1] * k]; });
  return polygone(G, in2, (q) => (test(q) ? undefined : false)) !== false;
}
function marquerRect(G, a, t, n, f, d, fn) {
  const pts = rect(a, t, n, f, d);
  return polygone(G, pts, fn);
}

/** Deux polygones convexes sont-ils séparés (un axe sépare leurs projections ; un contact compte comme séparé) ? */
function separes(A, B) {
  for (const P of [A, B]) {
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], n = [b[1] - a[1], a[0] - b[0]];
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const p of A) { const d = p[0] * n[0] + p[1] * n[1]; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
      for (const p of B) { const d = p[0] * n[0] + p[1] * n[1]; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
      if (a1 <= b0 || b1 <= a0) return true;
    }
  }
  return false;
}

/** Graine d'un lieu notable : tirée de celle de la ville sans la laisser lire (un joueur voit le repère révélé ; la
    graine de la carte, qui redonnerait tout le plan, reste au MJ). */
const grainLieu = (seed, k) => `l${(hashSeed(`${seed}|lieu|${k}`) >>> 0).toString(36)}${k}`;

// ------------------------------------------------------------ le générateur
/**
 * Génère un hameau, un village, un bourg ou une ville. o : { taille, cols, rows, density (0..1), seed, eau (auto, aucune,
 * riviere, cote), enceinte (auto, aucune, palissade, muraille), lang ('fr'|'en' : langue des noms) }.
 */
export function genererVille(o = {}) {
  const taille = TAILLES_VILLE.includes(o.taille) ? o.taille : 'village';
  const [dc, dr] = DIM_VILLE[taille];
  const cols = Number(o.cols) || dc, rows = Number(o.rows) || dr;
  const density = clamp(Number.isFinite(Number(o.density)) ? Number(o.density) : 0.5, 0, 1);
  const seed = String(o.seed ?? 'grimoire');
  const lang = o.lang === 'en' ? 'en' : 'fr';
  const P = PARAMS[taille];
  const R = rng(`ville|${taille}|${cols}x${rows}|${density}|${o.eau || 'auto'}|${o.enceinte || 'auto'}|${seed}`);
  const rnd = (a, b) => a + R() * (b - a);
  const nz = (k) => bruit2(Math.floor(R() * 2147483647));
  const G = grilleFine(cols, rows);
  // emprises des bâtiments posés (seaux de 4 cases) : la grille fine laisse passer un coin entre deux demi-cases ; un
  // bâtiment n'en recouvre jamais un autre (test des axes séparateurs, polygones convexes, contact permis)
  const seaux = new Map();
  const boiteP = (poly) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of poly) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); } return [Math.floor(x0 / 4), Math.floor(y0 / 4), Math.floor(x1 / 4), Math.floor(y1 / 4)]; };
  const enregistrer = (poly) => { const [i0, j0, i1, j1] = boiteP(poly); for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * 4096 + i; const l = seaux.get(k); if (l) l.push(poly); else seaux.set(k, [poly]); } };
  const chevauche = (poly) => {
    const c = centre(poly);
    const P2 = poly.map((p) => { const v = [p[0] - c[0], p[1] - c[1]], l = lg(v) || 1, k = Math.max(0, (l - 0.08) / l); return [c[0] + v[0] * k, c[1] + v[1] * k]; });
    const [i0, j0, i1, j1] = boiteP(P2);
    const vus = new Set();
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const Q of seaux.get(j * 4096 + i) || []) {
      if (vus.has(Q)) continue;
      vus.add(Q);
      if (!separes(P2, Q)) return true;
    }
    return false;
  };
  const W = cols, H = rows, M = Math.min(W, H);

  // ---------------------------------------------------- eau et enceinte : choix
  const re = R(), rm = R();
  const auto = { hameau: [0.35, 0.4], village: [0.45, 0.55], bourg: [0.5, 0.72], ville: [0.55, 0.85] }[taille];
  const eau = ['aucune', 'riviere', 'cote'].includes(o.eau) ? o.eau : re < auto[0] ? 'riviere' : re < auto[1] ? 'cote' : 'aucune';
  const enceinte = ['aucune', 'palissade', 'muraille'].includes(o.enceinte) ? o.enceinte : taille === 'ville' ? 'muraille' : taille === 'bourg' ? (rm < 0.6 ? 'palissade' : 'aucune') : 'aucune';
  const mure = enceinte !== 'aucune';

  // ---------------------------------------------------- centre et forme de la ville
  let C = [W * (0.5 + (R() - 0.5) * 0.08), H * (0.5 + (R() - 0.5) * 0.08)];
  const RX = P.rayon * W, RY = P.rayon * H;
  const nForme = nz();
  /** Rayon relatif de la ville dans la direction u (bord irrégulier). */
  const forme = (u) => 1 + 0.18 * (nForme(u[0] * 1.6 + 5, u[1] * 1.6 + 5) - 0.5);

  // ---------------------------------------------------- côte (mer d'un côté de la carte)
  let mer = null;
  if (eau === 'cote') {
    const r = R();
    const vs = r < 0.35 ? [0, 1] : r < 0.65 ? [1, 0] : r < 0.85 ? [-1, 0] : [0, -1];
    const us = [-vs[1], vs[0]];
    const ext = vs[0] ? W : H;
    const bord = vs[0] > 0 || vs[1] > 0 ? ext : 0; // coordonnée du bord côté mer
    const sgn = vs[0] + vs[1]; // +1 ou -1
    const n1 = nz(), n2 = nz();
    const base = (bord * sgn) - ext * (0.2 + R() * 0.06); // « travers » de la côte (produit scalaire avec vs)
    const rive = (along) => base + ext * 0.07 * (n1(along / 26, 3.3) - 0.5) * 2 + ext * 0.025 * (n2(along / 7, 8.1) - 0.5) * 2;
    mer = { vs, us, rive };
    // la ville touche la côte : son centre à 0,55 rayon du rivage
    const ray = vs[0] ? RX : RY;
    const al = C[0] * us[0] + C[1] * us[1];
    const tr = rive(al) - ray * 0.55;
    C = [C[0] + vs[0] * (tr - (C[0] * vs[0] + C[1] * vs[1])), C[1] + vs[1] * (tr - (C[0] * vs[0] + C[1] * vs[1]))];
    boite(G, 0, 0, W, H, (q, x, y) => { if (x * vs[0] + y * vs[1] > rive(x * us[0] + y * us[1])) G.eau[q] = MER; });
  }
  const enMer = (p) => !!mer && p[0] * mer.vs[0] + p[1] * mer.vs[1] > mer.rive(p[0] * mer.us[0] + p[1] * mer.us[1]);

  // ---------------------------------------------------- rivière (traverse la carte, passe à côté du marché)
  let riv = null;
  if (eau === 'riviere') {
    const d = dir(R());
    const n = [-d[1], d[0]];
    const wr = P.riv * (0.9 + R() * 0.25);
    // assez loin du marché pour une rangée de maisons et un quai entre la place et l'eau
    const need = Math.sqrt(P.marche[0] ** 2 + P.marche[1] ** 2) * 0.6 + wr / 2 + P.rue[1] + 5;
    const sg = R() < 0.5 ? -1 : 1;
    const off = sg * (need + R() * 4);
    const P0 = [C[0] + n[0] * off, C[1] + n[1] * off];
    const n1 = nz(), n2 = nz();
    const A = 0.07 * M + 1.5;
    const m = (s) => A * (n1(s / 24, 1.7) - 0.5) * 2 + A * 0.3 * (n2(s / 8, 4.2) - 0.5) * 2;
    const m0 = m(0);
    const L = W + H;
    const pts = [];
    for (let s = -L; s <= L; s += 2) {
      const amo = clamp(Math.abs(s) / (need * 2.2), 0, 1);
      const lat = (m(s) - m0) * amo * amo;
      const p = [P0[0] + d[0] * s + n[0] * lat, P0[1] + d[1] * s + n[1] * lat];
      if (p[0] < -14 || p[1] < -14 || p[0] > W + 14 || p[1] > H + 14) { if (pts.length) break; continue; }
      pts.push(p);
    }
    // les méandres ne reviennent pas sur la place : on écarte le cours si besoin
    for (let it = 0; it < 4; it++) {
      let dmin = Infinity;
      for (let k = 1; k < pts.length; k++) dmin = Math.min(dmin, Math.sqrt(d2seg(C[0], C[1], pts[k - 1][0], pts[k - 1][1], pts[k][0], pts[k][1])));
      if (dmin >= need) break;
      const sh = (need - dmin + 0.5) * sg;
      for (const p of pts) { p[0] += n[0] * sh; p[1] += n[1] * sh; }
    }
    riv = { pts, w: wr, d };
    couloir(G, pts, wr / 2, (q) => { if (!G.eau[q]) G.eau[q] = EAU; });
  }
  const eauA = (p) => { const q = at(G, p[0], p[1]); return q >= 0 && G.eau[q] > 0; };

  // ---------------------------------------------------- routes d'arrivée (deviendront les rues principales)
  const nR = P.routes[0] + Math.floor(R() * (P.routes[1] - P.routes[0] + 1));
  const t0 = R();
  let angles = [];
  for (let k = 0; k < nR; k++) angles.push(t0 + k / nR + (R() - 0.5) * 0.45 / nR);
  if (riv) {
    // une route ne suit pas le lit de la rivière : écartée d'au moins 0,09 tour de son axe
    const td = tourDe(riv.d);
    angles = angles.map((t) => {
      for (const a of [td, td + 0.5]) {
        let e = (((t - a) % 1) + 1.5) % 1 - 0.5;
        if (Math.abs(e) < 0.09) return a + (e < 0 ? -0.09 : 0.09);
      }
      return t;
    });
  }
  if (mer) {
    angles = angles.filter((t) => { const u = dir(t); return u[0] * mer.vs[0] + u[1] * mer.vs[1] < 0.3; });
    const loin = tourDe([-mer.vs[0], -mer.vs[1]]);
    while (angles.length < 2) angles.push(loin + (angles.length ? 0.16 : -0.16));
  }
  const ponts = [];
  const maxPonts = { hameau: 1, village: 1, bourg: 2, ville: 3 }[taille];
  const routes = [];
  for (const t of angles) {
    const u = dir(t), v = [-u[1], u[0]];
    const nl = nz();
    const pts = [];
    const Rt = lg([u[0] * RX, u[1] * RY]);
    for (let s = 0; ; s += 2) {
      const amp = clamp((s - Rt * 0.55) / Rt, 0, 1) * (2.5 + M * 0.03);
      const lat = amp * (nl(s / 15, 2.5) - 0.5) * 2;
      const p = [C[0] + u[0] * s + v[0] * lat, C[1] + u[1] * s + v[1] * lat];
      pts.push(p);
      if (p[0] < -3 || p[1] < -3 || p[0] > W + 3 || p[1] > H + 3 || s > W + H) break;
      if (enMer(p)) break;
    }
    // traversées de la rivière : un pont droit d'une rive à l'autre, ou la route s'arrête à la rive
    const out = [pts[0]];
    let coupe = false;
    for (let k = 1; k < pts.length && !coupe; k++) {
      if (!eauA(pts[k]) || !riv) { out.push(pts[k]); continue; }
      // rive : on avance jusqu'à la terre
      let j = k; while (j < pts.length && eauA(pts[j])) j++;
      if (j >= pts.length || (j - k) * 2 > riv.w * 2.6 || ponts.filter((b) => b.route !== routes.length).length >= maxPonts) { coupe = true; break; }
      // bords précis : demi-pas
      const a = out[out.length - 1], b = pts[j];
      ponts.push({ a, b, route: routes.length });
      out.push(b);
      k = j;
    }
    routes.push({ u, pts: out, coupe, t });
  }

  // ---------------------------------------------------- enceinte (anneau), portes, faubourgs
  const NM = taille === 'ville' ? 26 : 20;
  const anneau = [];
  for (let k = 0; k < NM; k++) {
    const u = dir(k / NM), r = forme(u);
    anneau.push([clamp(C[0] + u[0] * RX * r, 3, W - 3), clamp(C[1] + u[1] * RY * r, 3, H - 3)]);
  }
  const portes = [];
  for (const ro of routes) {
    // première sortie de l'anneau en partant du centre
    let s = 0, hit = null;
    for (let k = 1; k < ro.pts.length && !hit; k++) {
      for (let e = 0; e < NM; e++) {
        const t = croise(ro.pts[k - 1], ro.pts[k], anneau[e], anneau[(e + 1) % NM]);
        if (t >= 0) { const l = lg([ro.pts[k][0] - ro.pts[k - 1][0], ro.pts[k][1] - ro.pts[k - 1][1]]); hit = { s: s + l * t, e }; break; }
      }
      s += lg([ro.pts[k][0] - ro.pts[k - 1][0], ro.pts[k][1] - ro.pts[k - 1][1]]);
    }
    ro.sBord = hit ? hit.s : longueur(ro.pts);
    if (hit && !enMer(surLigne(ro.pts, hit.s).p) && !eauA(surLigne(ro.pts, hit.s).p)) {
      const { p, t } = surLigne(ro.pts, hit.s);
      if (mure) portes.push({ p, t, route: ro });
      ro.porte = mure;
    }
  }
  // zone de la ville : l'anneau (hors de l'eau) ; village ouvert : aussi des bandes le long des routes
  polygone(G, anneau, (q) => { if (!G.eau[q]) G.zone[q] = 1; });
  for (const ro of routes) {
    const ext = mure ? (taille === 'ville' ? 15 : 11) : taille === 'hameau' ? 6 : 9;
    if (ro.sBord >= longueur(ro.pts)) continue;
    const bout = tronçon(ro.pts, ro.sBord, Math.min(longueur(ro.pts), ro.sBord + ext));
    couloir(G, bout, mure ? 5 : 4.5, (q) => { if (!G.eau[q] && !G.zone[q]) G.zone[q] = mure ? 2 : 1; });
  }

  // ---------------------------------------------------- rues : registre, couloirs
  const rues = [];
  /** Ajoute une rue (k : 1 route, 2 principale, 3 secondaire, 4 ruelle). */
  const ajouterRue = (pts, k, w, extra = {}) => {
    const id = rues.length + 1;
    rues.push({ id, k, w, pts, ...extra });
    const hw = Math.max(w / 2, 0.8);
    couloir(G, pts, hw, (q) => { G.rue[q] = id; });
    couloir(G, pts, hw + 3, (q) => { if (G.pres[q] < 250) G.pres[q]++; });
    return rues[rues.length - 1];
  };
  const [wP, wS, wR] = P.rue;
  // place du marché (ou pré communal du hameau)
  const u0 = routes[0].u, v0 = [-u0[1], u0[0]];
  const [mw, mh] = P.marche.map((x) => x * (0.9 + R() * 0.25));
  const coin = (sx, sy) => [C[0] + u0[0] * sx * mw / 2 + v0[0] * sy * mh / 2 + (R() - 0.5) * mw * 0.14, C[1] + u0[1] * sx * mw / 2 + v0[1] * sy * mh / 2 + (R() - 0.5) * mh * 0.14];
  const marche = [coin(-1, -1), coin(1, -1), coin(1, 1), coin(-1, 1)];
  polygone(G, marche, (q) => { if (!G.eau[q]) G.place[q] = 1; });
  // rues principales (intérieur) et routes (extérieur)
  const principales = [];
  for (const ro of routes) {
    const L = longueur(ro.pts);
    const sIn = Math.min(ro.sBord, L);
    if (sIn > 1) principales.push(ajouterRue(tronçon(ro.pts, 0, sIn), 2, wP, { route: ro }));
    if (sIn < L - 1) ajouterRue(tronçon(ro.pts, sIn, L), 1, wP * 0.85, { route: ro, dehors: true });
  }
  for (const b of ponts) couloir(G, [b.a, b.b], wP / 2 + 0.3, (q) => { G.pont[q] = 1; });

  // ---------------------------------------------------- château (ville ; bourg murée, parfois) : réservé avant les rues
  let chateau = null;
  if (taille === 'ville' || (taille === 'bourg' && mure && R() < 0.45)) {
    const tri = routes.map((r) => tourDe(r.u)).sort((a, b) => a - b);
    const trous = [];
    for (let k = 0; k < tri.length; k++) { const a = tri[k], b = k + 1 < tri.length ? tri[k + 1] : tri[0] + 1; trous.push([a, b]); }
    trous.sort((x, y) => (y[1] - y[0]) - (x[1] - x[0]));
    for (let essai = 0; essai < 6 * trous.length && !chateau; essai++) {
      const best = trous[Math.floor(essai / 6)], e2 = essai % 6;
      const tm = (best[0] + best[1]) / 2 + (e2 ? (e2 % 2 ? 1 : -1) * Math.ceil(e2 / 2) * 0.03 : 0);
      const u = dir(tm), n = [-u[1], u[0]];
      const [ew, ed] = taille === 'ville' ? [15, 12] : [11, 9];
      const rad = lg([u[0] * RX, u[1] * RY]) * forme(u) - ed * 0.5 - 2.5;
      const c = [C[0] + u[0] * rad, C[1] + u[1] * rad];
      const a = [c[0] - n[0] * ew / 2 - u[0] * ed / 2, c[1] - n[1] * ew / 2 - u[1] * ed / 2];
      const ok = libreRect(G, a, n, u, ew, ed, (q) => G.zone[q] === 1 && !G.eau[q] && !G.rue[q] && !G.place[q], 0);
      if (!ok) continue;
      marquerRect(G, [a[0] - n[0] * 0.8 - u[0] * 0.8, a[1] - n[1] * 0.8 - u[1] * 0.8], n, u, ew + 1.6, ed + 1.6, (q) => { G.res[q] = 1; });
      chateau = { a, t: n, n: u, f: ew, d: ed, c };
    }
  }

  // enceinte d'abord marquée (les maisons s'adossent au mur sans le chevaucher)
  const murs = [], tours = [], portesV = [];
  if (mure) {
    const largeurMur = enceinte === 'muraille' ? 1.25 : 0.6;
    // morceaux de l'anneau, coupés aux portes, à la mer et à la rivière
    const ech = [];
    for (let e = 0; e < NM; e++) {
      const a = anneau[e], b = anneau[(e + 1) % NM], n = Math.max(1, Math.ceil(lg([b[0] - a[0], b[1] - a[1]]) / 0.5));
      for (let s = 0; s < n; s++) ech.push({ p: [a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n], som: s === 0 });
    }
    const coupe = (p) => eauA(p) || enMer(p) || portes.some((g) => lg([g.p[0] - p[0], g.p[1] - p[1]]) < wP / 2 + 1) || (chateau && (() => { const q = at(G, p[0], p[1]); return q >= 0 && G.res[q] === 1; })());
    // départ sur un point coupé (s'il y en a) : chaque morceau d'un seul tenant
    let k0 = ech.findIndex((x) => coupe(x.p));
    const tout = k0 < 0;
    if (tout) k0 = 0;
    let cur = [];
    for (let i = 0; i <= ech.length; i++) {
      const x = ech[(k0 + i) % ech.length];
      if (i < ech.length && !coupe(x.p)) { cur.push(x); continue; }
      if (tout && i === ech.length) cur.push(ech[k0]);
      if (cur.length > 2) {
        const pts = cur.filter((y, j) => y.som || j === 0 || j === cur.length - 1).map((y) => y.p);
        murs.push({ k: enceinte, pts });
        // tours : aux sommets (muraille), aux extrémités d'un morceau
        cur.forEach((y, j) => { if (enceinte === 'muraille' ? y.som || j === 0 || j === cur.length - 1 : (j === 0 || j === cur.length - 1)) tours.push({ p: y.p, r: enceinte === 'muraille' ? 1.35 : 0.75 }); });
      }
      cur = [];
    }
    for (const m of murs) couloir(G, m.pts, largeurMur / 2 + 0.25, (q) => { G.mur[q] = 1; });
    for (const tr of tours) boite(G, tr.p[0] - tr.r, tr.p[1] - tr.r, tr.p[0] + tr.r, tr.p[1] + tr.r, (q, x, y) => { if ((x - tr.p[0]) ** 2 + (y - tr.p[1]) ** 2 <= tr.r * tr.r) G.mur[q] = 1; });
    for (const g of portes) {
      portesV.push({ p: g.p, t: g.t, w: wP + 0.6 });
      couloir(G, [[g.p[0] - g.t[0] * 0.6, g.p[1] - g.t[1] * 0.6], [g.p[0] + g.t[0] * 0.6, g.p[1] + g.t[1] * 0.6]], wP / 2 + 0.2, (q) => { G.porte[q] = 1; });
      for (const sd of [1, -1]) {
        const n = [-g.t[1] * sd, g.t[0] * sd];
        tours.push({ p: [g.p[0] + n[0] * (wP / 2 + 1.1), g.p[1] + n[1] * (wP / 2 + 1.1)], r: enceinte === 'muraille' ? 1.15 : 0.7, porte: true });
      }
    }
  }
  // ---------------------------------------------------- temple et parvis (village et plus ; sanctuaire au hameau, parfois)
  let temple = null;
  const veutTemple = taille !== 'hameau' || R() < 0.55;
  if (veutTemple) {
    const dims = { hameau: [3, 4, 0, 0], village: [4, 7, 5, 4], bourg: [4.6, 9, 7, 5], ville: [5.4, 11, 9, 6] }[taille];
    const [tw, tl, pl, pd] = dims;
    const ordre = principales.map((r, k) => k).sort((a, b) => Number(a === 0) - Number(b === 0) || a - b);
    for (const k of ordre) {
      if (temple) break;
      const rue = principales[k];
      const L = longueur(rue.pts);
      for (const frac of [0.38, 0.5, 0.28, 0.62]) {
        if (temple) break;
        const s = Math.max(mw / 2 + 2, L * frac);
        if (s > L - 3) continue;
        for (const side of [1, -1]) {
          const { p, t } = surLigne(rue.pts, s);
          const n = side > 0 ? [-t[1], t[0]] : [t[1], -t[0]];
          const sb = rue.w / 2 + 0.3;
          const libre = (q) => G.zone[q] === 1 && !G.eau[q] && !G.rue[q] && !G.place[q] && !G.res[q];
          const aP = [p[0] + n[0] * sb - t[0] * (pl || tw + 2) / 2, p[1] + n[1] * sb - t[1] * (pl || tw + 2) / 2];
          const pdx = pd || 0.6;
          if (!libreRect(G, aP, t, n, pl || tw + 2, pdx + tl + 2.5, libre, 0)) continue;
          const parvis = pd ? rect(aP, t, n, pl, pd) : null;
          // nef perpendiculaire à la rue, abside au fond
          const base = [p[0] + n[0] * (sb + pdx) - t[0] * tw / 2, p[1] + n[1] * (sb + pdx) - t[1] * tw / 2];
          const nef = rect(base, t, n, tw, tl);
          const fond = [base[0] + n[0] * tl + t[0] * tw / 2, base[1] + n[1] * tl + t[1] * tw / 2];
          const r2 = tw / 2;
          const abside = [-0.21, -0.1, 0, 0.1, 0.21].map((f2) => { const d = tourner(n, f2); return [fond[0] + d[0] * r2, fond[1] + d[1] * r2]; })
            .sort((x, y) => ((y[0] - fond[0]) * t[0] + (y[1] - fond[1]) * t[1]) - ((x[0] - fond[0]) * t[0] + (x[1] - fond[1]) * t[1]));
          const poly = [nef[0], nef[1], nef[2], ...abside, nef[3]];
          if (parvis) polygone(G, parvis, (q) => { G.place[q] = 2; G.res[q] = 2; });
          polygone(G, poly, (q) => { G.bat[q] = 1; G.res[q] = 2; });
          enregistrer(poly);
          temple = { poly, parvis, p, n, t, c: centre(nef), rue: rue.id, tour: taille === 'ville' || taille === 'bourg' };
          break;
        }
      }
    }
  }

  // ---------------------------------------------------- rues secondaires : chemin de ronde, liaisons entre principales
  const libreRue = (q) => !G.eau[q] && !G.res[q] && !G.bat[q] && !G.mur[q] && G.zone[q] > 0;
  /** Ajoute une rue si elle passe (pas d'eau, pas de réserve) et touche le réseau ; sinon la coupe en morceaux qui passent. */
  const essayerRue = (pts, k, w, extra = {}) => {
    const morceaux = [];
    let cur = [];
    const ech = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], l = lg([b[0] - a[0], b[1] - a[1]]), n = Math.max(1, Math.ceil(l / 0.5));
      for (let s = i === 1 ? 0 : 1; s <= n; s++) ech.push([a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n]);
    }
    for (const p of ech) {
      const q = at(G, p[0], p[1]);
      const ok = q >= 0 && libreRue(q);
      if (ok) cur.push(p); else { if (cur.length > 4) morceaux.push(cur); cur = []; }
    }
    if (cur.length > 4) morceaux.push(cur);
    const faits = [];
    for (const m of morceaux) {
      if (longueur(m) < 3) continue;
      // relié au réseau : une extrémité touche une rue existante
      const touche = (p) => { const q = at(G, p[0], p[1]); return q >= 0 && (G.rue[q] > 0 || G.place[q] === 1); };
      if (!touche(m[0]) && !touche(m[m.length - 1]) && !m.some((p, i) => i % 4 === 0 && touche(p))) continue;
      const simp = m.filter((p, i) => i % 3 === 0 || i === m.length - 1);
      faits.push(ajouterRue(simp, k, w, extra));
    }
    return faits;
  };
  // rues rayonnantes depuis la place dans les grands secteurs sans route (vers le port, le château, les remparts)
  if (taille !== 'hameau') {
    const tri = principales.map((r) => tourDe(r.route.u)).sort((a, b) => a - b);
    for (let k = 0; k < tri.length; k++) {
      const a = tri[k], g = (k + 1 < tri.length ? tri[k + 1] : tri[0] + 1) - a;
      const nr = Math.floor(g / (taille === 'village' ? 0.3 : 0.17));
      for (let i = 0; i < nr; i++) {
        const t = a + (g * (i + 1)) / (nr + 1) + (R() - 0.5) * 0.04;
        const u = dir(t), v = [-u[1], u[0]];
        const nl = nz();
        let s0 = 0;
        while (s0 < 30) { const q = at(G, C[0] + u[0] * (s0 + 0.5), C[1] + u[1] * (s0 + 0.5)); if (q < 0 || G.place[q] !== 1) break; s0 += 0.5; }
        const Rt = lg([u[0] * RX, u[1] * RY]) * forme(u) * (mure ? 0.97 : 0.8);
        const pts = [];
        for (let x = s0; x <= Rt; x += 1) { const lat = 2.2 * (nl(x / 9, 1.3) - 0.5) * clamp((x - s0) / 6, 0, 1); pts.push([C[0] + u[0] * x + v[0] * lat, C[1] + u[1] * x + v[1] * lat]); }
        if (pts.length > 4) essayerRue(pts, 3, wS);
      }
    }
  }
  // chemin de ronde (ville et bourg murés)
  if (mure && taille !== 'hameau' && taille !== 'village') {
    const ronde = anneau.map((p) => { const d = unit([p[0] - C[0], p[1] - C[1]]); return [p[0] - d[0] * 3.4, p[1] - d[1] * 3.4]; });
    essayerRue([...ronde, ronde[0]], 3, wS, { ronde: true });
  }
  // liaisons entre principales voisines (anneaux à mi-rayon)
  const tries = principales.slice().sort((a, b) => tourDe(a.route.u) - tourDe(b.route.u));
  const fracs = P.lien >= 2 ? [0.42, 0.74] : P.lien >= 1 ? [0.55] : P.lien > 0 ? [0.62] : [];
  for (const f of fracs) {
    for (let k = 0; k < tries.length; k++) {
      if (P.lien < 1 && R() > P.lien) continue;
      const A = tries[k], B = tries[(k + 1) % tries.length];
      if (A === B) continue;
      let gap = tourDe(B.route.u) - tourDe(A.route.u); if (gap <= 0) gap += 1;
      if (gap > 0.4) continue;
      const pa = surLigne(A.pts, longueur(A.pts) * (f + (R() - 0.5) * 0.08)).p, pb = surLigne(B.pts, longueur(B.pts) * (f + (R() - 0.5) * 0.08)).p;
      const mid = [(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2];
      const out = unit([mid[0] - C[0], mid[1] - C[1]]), l = lg([pb[0] - pa[0], pb[1] - pa[1]]);
      const ctl = [mid[0] + out[0] * l * 0.16, mid[1] + out[1] * l * 0.16];
      const pts = [];
      for (let i = 0; i <= 12; i++) { const s = i / 12; pts.push([(1 - s) * (1 - s) * pa[0] + 2 * (1 - s) * s * ctl[0] + s * s * pb[0], (1 - s) * (1 - s) * pa[1] + 2 * (1 - s) * s * ctl[1] + s * s * pb[1]]); }
      essayerRue(pts, 3, wS);
    }
  }
  // quai le long de la rivière (bourg et ville) : une rue qui longe une rive dans la ville
  const quais = [];
  if (riv && (taille === 'ville' || taille === 'bourg')) {
    for (const side of [1, -1]) {
      const off = riv.w / 2 + wS / 2 + 0.4;
      const pts = [];
      for (let k = 1; k < riv.pts.length; k++) {
        const a = riv.pts[k - 1], b = riv.pts[k], t = unit([b[0] - a[0], b[1] - a[1]]), n = [-t[1] * side, t[0] * side];
        pts.push([a[0] + n[0] * off, a[1] + n[1] * off]);
      }
      const faits = essayerRue(pts, 3, wS, { quai: true });
      for (const f of faits) quais.push(f.pts.map((p) => {
        let best = null;
        for (let k = 1; k < riv.pts.length; k++) { const d = d2seg(p[0], p[1], riv.pts[k - 1][0], riv.pts[k - 1][1], riv.pts[k][0], riv.pts[k][1]); if (!best || d < best[0]) best = [d, k]; }
        const a = riv.pts[best[1] - 1], b = riv.pts[best[1]], tt = unit([b[0] - a[0], b[1] - a[1]]);
        const sgn = ((p[0] - a[0]) * -tt[1] + (p[1] - a[1]) * tt[0]) > 0 ? 1 : -1;
        const nn = [-tt[1] * sgn, tt[0] * sgn];
        const dd = Math.sqrt(best[0]) - riv.w / 2;
        return [p[0] - nn[0] * dd, p[1] - nn[1] * dd];
      }));
    }
  }
  // port (côte) : quai le long du rivage près de la ville, jetées
  const jetees = [];
  if (mer) {
    const al0 = C[0] * mer.us[0] + C[1] * mer.us[1];
    const ray = mer.vs[0] ? RY : RX;
    const pts = [];
    for (let al = al0 - ray * 0.85; al <= al0 + ray * 0.85; al += 1) {
      const tr = mer.rive(al) - (wS / 2 + 0.5);
      pts.push([mer.us[0] * al + mer.vs[0] * tr, mer.us[1] * al + mer.vs[1] * tr]);
    }
    const faits = essayerRue(pts, 3, wS * 1.1, { quai: true, port: true });
    for (const f of faits) quais.push(f.pts.map((p) => [p[0] + mer.vs[0] * (wS * 0.55 + 0.5), p[1] + mer.vs[1] * (wS * 0.55 + 0.5)]));
    const nj = taille === 'ville' ? 4 : taille === 'bourg' ? 3 : 2;
    for (let k = 0; k < nj; k++) {
      const al = al0 + (k - (nj - 1) / 2) * ray * 0.32 + (R() - 0.5) * 2;
      const tr = mer.rive(al);
      const pied = [mer.us[0] * al + mer.vs[0] * (tr - 0.4), mer.us[1] * al + mer.vs[1] * (tr - 0.4)];
      const lj = 5 + R() * (taille === 'ville' ? 6 : 3), wj = 1.3;
      const a = [pied[0] - mer.us[0] * wj / 2, pied[1] - mer.us[1] * wj / 2];
      if (!libreRect(G, a, mer.us, mer.vs, wj, lj, (q) => G.eau[q] === MER || G.rue[q] > 0 || G.zone[q] > 0, 0.3)) continue;
      const poly = rect(a, mer.us, mer.vs, wj, lj);
      polygone(G, poly, (q) => { G.pont[q] = 1; });
      jetees.push({ poly, bout: [pied[0] + mer.vs[0] * lj, pied[1] + mer.vs[1] * lj] });
    }
  }
  // ruelles : partent d'une rue, vont droit jusqu'à une autre (jamais trop près d'une rue parallèle)
  if (P.ruelle) {
    const meres = rues.filter((r) => r.k === 2 || r.k === 3).slice();
    const maxL = taille === 'ville' ? 20 : taille === 'bourg' ? 18 : 14;
    for (const r of meres) {
      const L = longueur(r.pts);
      for (const side of [1, -1]) {
        for (let s = 3 + R() * P.ruelle * 0.8; s < L - 3; s += P.ruelle * (0.55 + R() * 0.9) * (1.25 - density * 0.5)) {
          if (R() < 0.18) continue;
          const { p, t } = surLigne(r.pts, s);
          let n = side > 0 ? [-t[1], t[0]] : [t[1], -t[0]];
          n = tourner(n, (R() - 0.5) * 0.09);
          const pts = [[p[0] + n[0] * (r.w / 2 - 0.2), p[1] + n[1] * (r.w / 2 - 0.2)]];
          let ok = false, sortiePres = -1;
          for (let d = r.w / 2 + 0.5; d <= maxL; d += 0.5) {
            const x = [p[0] + n[0] * d, p[1] + n[1] * d];
            const q = at(G, x[0], x[1]);
            if (q < 0 || G.eau[q] || G.res[q] || G.bat[q] || G.mur[q] || !G.zone[q]) break;
            if (G.rue[q] && G.rue[q] !== r.id) { pts.push(x); ok = true; break; }
            if (G.place[q] === 1) { pts.push(x); ok = true; break; }
            if (d > r.w / 2 + 3.6 && G.pres[q] > 1 && sortiePres < 0) sortiePres = d;
            if (sortiePres > 0 && d > sortiePres + 3.5) break; // longe une autre rue sans la rejoindre
          }
          if (!ok) {
            // impasse, parfois, dans une ville dense
            continue;
          }
          if (longueur(pts) < 3.5) continue;
          ajouterRue(pts, 4, wR);
        }
      }
    }
  }

  // ---------------------------------------------------- bâtiments : parcelles alignées sur les rues
  const bats = [];
  const libreBat = (zones) => (q) => zones.includes(G.zone[q]) && !G.eau[q] && !G.rue[q] && !G.place[q] && !G.bat[q] && !G.mur[q] && !G.res[q] && !G.pont[q];
  const poser = (a, t, n, f, d, extra = {}) => {
    const poly = rect(a, t, n, f, d);
    polygone(G, poly, (q) => { G.bat[q] = 1; });
    enregistrer(poly);
    bats.push({ poly, t, n, f, d, ...extra });
  };
  // château : enceinte propre, donjon, tours d'angle, cour
  if (chateau) {
    const { a, t, n, f, d } = chateau;
    const cr = rect(a, t, n, f, d);
    murs.push({ k: 'chateau', pts: [...cr, cr[0]] });
    for (const p of cr) tours.push({ p, r: 1.4, chateau: true });
    polygone(G, cr, (q) => { G.place[q] = 3; });
    couloir(G, [...cr, cr[0]], 0.9, (q) => { G.mur[q] = 1; });
    const kd = Math.min(f, d) * 0.42;
    const ka = [a[0] + t[0] * (f - kd) / 2 + n[0] * (d - kd - 2), a[1] + t[1] * (f - kd) / 2 + n[1] * (d - kd - 2)];
    poser(ka, t, n, kd, kd, { type: 'donjon' });
    // logis le long d'un côté
    const lp = Math.min(3, (f - kd) / 2 - 1.6);
    if (lp >= 1.6) poser([a[0] + t[0] * 1.3 + n[0] * 1.6, a[1] + t[1] * 1.3 + n[1] * 1.6], n, t, d - 3.6, lp, { type: 'logis' });
    // communs (écuries, chapelle, magasins) contre la courtine d'en face, la cour reste ouverte devant la porte
    const lc = Math.min(2.6, lp);
    if (lc >= 1.6) {
      const ac = [a[0] + t[0] * (f - 1.3) + n[0] * (d * 0.42), a[1] + t[1] * (f - 1.3) + n[1] * (d * 0.42)];
      poser(ac, n, [-t[0], -t[1]], d * 0.58 - 2, lc);
    }
    // porte du château face au centre
    const gp = [a[0] + t[0] * f / 2, a[1] + t[1] * f / 2];
    portesV.push({ p: gp, t: [-n[0], -n[1]], w: 2.2, chateau: true });
    couloir(G, [gp, [gp[0] - n[0] * 0.01, gp[1] - n[1] * 0.01]], 1.1, (q) => { G.mur[q] = 0; G.porte[q] = 1; });
    // rue jusqu'à la porte du château (depuis la rue la plus proche)
    const vers = [gp[0] - n[0] * 1.2, gp[1] - n[1] * 1.2];
    const pts = [vers];
    let bloque = false;
    for (let s = 1; s < 26; s += 0.5) {
      const x = [vers[0] - n[0] * s, vers[1] - n[1] * s];
      const q = at(G, x[0], x[1]);
      if (q < 0 || G.eau[q]) break;
      // jamais à travers le temple ni une maison : le château garde alors sa porte sur le terrain libre
      if (G.bat[q] || G.res[q] === 2) { bloque = true; break; }
      pts.push(x);
      if (G.rue[q] || G.place[q] === 1) break;
    }
    if (pts.length > 2 && !bloque) ajouterRue(pts, 3, wS, { chateau: true });
  }
  if (temple) bats.push({ poly: temple.poly, type: 'temple', t: temple.t, n: temple.n, c: temple.c, tour: temple.tour });
  // halle couverte au milieu de la grand-place (ville, bourg)
  if (taille === 'ville' || taille === 'bourg') {
    const [hw, hd] = taille === 'ville' ? [6, 3.6] : [4.4, 3];
    const a = [C[0] - u0[0] * hw / 2 - v0[0] * hd / 2, C[1] - u0[1] * hw / 2 - v0[1] * hd / 2];
    bats.push({ poly: rect(a, u0, v0, hw, hd), type: 'halle', t: u0, n: v0, f: hw, d: hd });
  }
  // façades : place du marché, rues principales, secondaires, ruelles, routes du faubourg
  const vide = P.vide * (1.3 - density * 0.6);
  const facade = (pts, side, w, zones, o2 = {}) => {
    const L = longueur(pts);
    const libre = libreBat(zones);
    const sb = Math.max(w / 2, 0.8) + 0.25 + (o2.recul || 0);
    const nrm = (t) => (side > 0 ? [-t[1], t[0]] : [t[1], -t[0]]);
    const dMin = o2.dMin || 1.8;
    let s = 0.2 + R() * 0.6;
    while (s < L - 1.4) {
      let f = rnd(P.lot[0], P.lot[1]) * (o2.lot || 1);
      if (s + f > L - 0.2) f = L - 0.2 - s;
      if (f < 1.5) break;
      const A = surLigne(pts, s), B = surLigne(pts, s + f);
      const na = nrm(A.t), nb = nrm(B.t);
      const fa = [A.p[0] + na[0] * sb, A.p[1] + na[1] * sb], fb = [B.p[0] + nb[0] * sb, B.p[1] + nb[1] * sb];
      const d0 = rnd(P.prof[0], P.prof[1]) * (o2.prof || 1);
      let pose = null;
      for (let d = d0; d >= dMin; d -= 0.45) {
        const ba = [fa[0] + na[0] * d, fa[1] + na[1] * d], bb = [fb[0] + nb[0] * d, fb[1] + nb[1] * d];
        if (lg([bb[0] - ba[0], bb[1] - ba[1]]) < f * 0.5) continue; // intérieur d'un virage serré
        const poly = [fa, fb, bb, ba];
        if (libreQuad(G, poly, libre) && !chevauche(poly)) { pose = { poly, d }; break; }
      }
      if (pose) {
        polygone(G, pose.poly, (q) => { G.bat[q] = 1; });
        enregistrer(pose.poly);
        const t = unit([fb[0] - fa[0], fb[1] - fa[1]]);
        bats.push({ poly: pose.poly, t, n: unit([na[0] + nb[0], na[1] + nb[1]]), f: lg([fb[0] - fa[0], fb[1] - fa[1]]), d: pose.d, rue: o2.rue });
        s += f + (R() < vide ? rnd(P.ecart[0], P.ecart[1]) : 0);
      } else s += 0.5;
    }
  };
  // les côtés de la place
  for (let k = 0; k < marche.length; k++) {
    const a = marche[k], b = marche[(k + 1) % marche.length];
    const t = unit([b[0] - a[0], b[1] - a[1]]);
    // dehors de la place : à droite du sens de parcours si le polygone tourne dans le sens horaire (écran)
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const nn = [-t[1], t[0]];
    const side = dedans(mid[0] + nn[0] * 0.5, mid[1] + nn[1] * 0.5, marche) ? -1 : 1;
    facade([a, b], side, 0, [1], { lot: 0.9, recul: -0.75 });
  }
  if (temple?.parvis) {
    for (let k = 0; k < 4; k++) {
      if (k === 0) continue; // côté de la rue
      const a = temple.parvis[k], b = temple.parvis[(k + 1) % 4];
      const t = unit([b[0] - a[0], b[1] - a[1]]), nn = [-t[1], t[0]];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const side = dedans(mid[0] + nn[0] * 0.5, mid[1] + nn[1] * 0.5, temple.parvis) ? -1 : 1;
      facade([a, b], side, 0, [1], { recul: -0.75 });
    }
  }
  const ordreRues = rues.slice().sort((a, b) => a.k - b.k || a.id - b.id);
  for (const r of ordreRues) {
    if (r.k === 1) continue;
    for (const side of [1, -1]) facade(r.pts, side, r.w, [1], { rue: r.id, prof: r.k === 4 ? 0.85 : 1 });
  }
  // faubourgs (hors les murs) et écarts des villages : le long des routes
  for (const r of rues) {
    if (r.k !== 1) continue;
    for (const side of [1, -1]) facade(r.pts, side, r.w, mure ? [2] : [1], { rue: r.id, lot: 1.15, recul: mure ? 0.2 : 0.6 });
  }
  // dépendances au fond des cours (ville dense)
  if (taille !== 'hameau') {
    const n0 = bats.length;
    for (let k = 0; k < n0; k++) {
      const b = bats[k];
      if (b.type || !b.d || b.annexe || R() > (taille === 'village' ? 0.3 : 0.55) + density * 0.35) continue;
      const cour = rnd(0.7, 1.6);
      const bp = b.poly;
      const ga = unit([bp[3][0] - bp[0][0], bp[3][1] - bp[0][1]]), gb = unit([bp[2][0] - bp[1][0], bp[2][1] - bp[1][1]]);
      const plein = R() < 0.6;
      const ra = plein ? 0 : rnd(0, 0.35), rb = plein ? 1 : rnd(0.6, 1);
      const lerp = (x, y, k) => [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k];
      const fa = lerp(bp[3], bp[2], ra), fb = lerp(bp[3], bp[2], rb);
      const fa2 = [fa[0] + ga[0] * cour, fa[1] + ga[1] * cour], fb2 = [fb[0] + gb[0] * cour, fb[1] + gb[1] * cour];
      if (lg([fb2[0] - fa2[0], fb2[1] - fa2[1]]) < 1.5) continue;
      for (let d = rnd(2.2, 4); d >= 1.6; d -= 0.4) {
        const poly = [fa2, fb2, [fb2[0] + gb[0] * d, fb2[1] + gb[1] * d], [fa2[0] + ga[0] * d, fa2[1] + ga[1] * d]];
        if (libreQuad(G, poly, libreBat([1]), 0.2) && !chevauche(poly)) {
          polygone(G, poly, (q) => { G.bat[q] = 1; });
          enregistrer(poly);
          bats.push({ poly, t: b.t, n: b.n, f: lg([fb2[0] - fa2[0], fb2[1] - fa2[1]]), d, annexe: true });
          break;
        }
      }
    }
  }

  // ---------------------------------------------------- champs, vergers, jardins, bois (hors de la ville)
  const champs = [];
  const libreChamp = (q) => !G.eau[q] && !G.zone[q] && !G.rue[q] && !G.champ[q] && !G.bat[q] && !G.mur[q] && !G.res[q];
  // quartiers de culture (« soles ») autour de la ville : chacun a son orientation et ses lanières parallèles ;
  // plus on s'éloigne, plus il y a de prés et de friches. Vergers et potagers tout près des maisons.
  const KINDS = ['ble', 'ble', 'ble', 'pre', 'vigne', 'pre'];
  const FZ = { hameau: 12, village: 14, bourg: 16, ville: 18 }[taille];
  for (let gy = -FZ / 2; gy < H + FZ / 2; gy += FZ) {
    for (let gx = -FZ / 2; gx < W + FZ / 2; gx += FZ) {
      const c = [gx + FZ / 2 + (R() - 0.5) * FZ * 0.35, gy + FZ / 2 + (R() - 0.5) * FZ * 0.35];
      const dd = lg([(c[0] - C[0]) / RX, (c[1] - C[1]) / RY]);
      const pr = clamp(2.1 - dd * 0.62, 0.1, 0.95);
      const t = dir(R()), n = [-t[1], t[0]];
      const sole = dd < 1.35 && R() < 0.4 ? (R() < 0.5 ? 'verger' : 'potager') : KINDS[Math.floor(R() * KINDS.length)];
      if (dd < 0.5 || R() > pr) continue;
      const len = FZ * rnd(0.7, 0.95);
      for (let x = -FZ / 2; x < FZ / 2 - 1.5;) {
        const sw = sole === 'pre' ? rnd(3.5, 6) : sole === 'potager' ? rnd(1.6, 2.6) : rnd(2, 3.6);
        const a = [c[0] + t[0] * x - n[0] * len / 2, c[1] + t[1] * x - n[1] * len / 2];
        const l2 = len * rnd(0.82, 1);
        if (R() < 0.85 && libreRect(G, a, t, n, sw, l2, libreChamp, 0.25, false)) {
          const poly = rect(a, t, n, sw, l2).map((q2) => [q2[0] + (R() - 0.5) * 0.35, q2[1] + (R() - 0.5) * 0.35]);
          polygone(G, poly, (q) => { G.champ[q] = 1; });
          const k = R() < 0.12 ? (sole === 'ble' ? 'pre' : 'ble') : sole;
          champs.push({ k, poly, s: n });
        }
        x += sw + rnd(0.25, 0.6);
      }
    }
  }
  // jardins clos derrière les maisons d'un village (les îlots qui restent)
  // bois : taches de bruit loin de la ville
  const nb = nz();
  const bois = new Uint8Array(W * H);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const x = c + 0.5, y = r + 0.5;
    const dd = lg([(x - C[0]) / RX, (y - C[1]) / RY]);
    if (dd < 1.45) continue;
    const v = nb(x / 11, y / 11) * 0.75 + nb(x / 4 + 9, y / 4 + 9) * 0.25;
    if (v > 0.6 - (dd - 1.45) * 0.04) bois[r * W + c] = 1;
  }

  // ---------------------------------------------------- cases (la règle du jeu)
  const cells = new Array(W * H);
  for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
    const qs = [(2 * r) * G.W + 2 * c, (2 * r) * G.W + 2 * c + 1, (2 * r + 1) * G.W + 2 * c, (2 * r + 1) * G.W + 2 * c + 1];
    let eauN = 0, batN = 0, murN = 0, rueN = 0, porteN = 0, pontN = 0, placeN = 0, champN = 0;
    for (const q of qs) {
      if (G.eau[q]) eauN++;
      if (G.bat[q]) batN++;
      if (G.mur[q]) murN++;
      if (G.rue[q]) rueN++;
      if (G.porte[q]) porteN++;
      if (G.pont[q]) pontN++;
      if (G.place[q]) placeN++;
      if (G.champ[q]) champN++;
    }
    let ch = '.';
    if (bois[r * W + c] && !champN && !rueN) ch = '%';
    if (eauN >= 2) ch = '~';
    if ((rueN || placeN) && (eauN < 2 || pontN)) ch = '.';
    if (pontN) ch = '.';
    // un bâtiment ou un mur l'emporte sur le sol ouvert (donjon dans la cour du château, courtine) ; jamais sur une rue
    if (batN >= 2 && !rueN) ch = '#';
    if (murN >= 1) ch = '#';
    if (porteN) ch = '+';
    if (eauN >= 3 && !pontN) ch = '~';
    cells[r * W + c] = ch;
  }

  // ---------------------------------------------------- quartiers, lieux notables, noms
  const RN = rng(`ville-noms|${lang}|${taille}|${seed}`);
  const rivNom = riv ? N.nomRiviere(RN, lang) : null;
  const nomV = N.nomVille(RN, lang, { riviere: rivNom, cote: !!mer, taille });
  for (const ro of routes) ro.dest = N.nomVillage(RN, lang);
  const portQ = !!(mer || (riv && (taille === 'ville' || taille === 'bourg')));
  // quartier de chaque bâtiment
  const centreB = (b) => b.c || centre(b.poly);
  const secteur = (p) => tourDe([p[0] - C[0], p[1] - C[1]]);
  const tArt = tourDe(routes[Math.floor(R() * routes.length)].u);
  const distEau = (p) => { for (let rr = 0; rr <= 6; rr += 1) { for (const [dx, dy] of [[rr, 0], [-rr, 0], [0, rr], [0, -rr]]) if (eauA([p[0] + dx, p[1] + dy])) return rr; } return 99; };
  const mR = Math.max(mw, mh);
  for (const b of bats) {
    const p = centreB(b);
    const q = at(G, p[0], p[1]);
    const dsec = (t) => { let d = Math.abs(secteur(p) - t); return Math.min(d, 1 - d); };
    let g;
    if (b.type === 'donjon' || b.type === 'logis') g = 'chateau';
    else if (q >= 0 && G.zone[q] === 2) g = 'faubourg';
    else if (lg([p[0] - C[0], p[1] - C[1]]) < mR * 1.25) g = 'marche';
    else if (temple && lg([p[0] - temple.c[0], p[1] - temple.c[1]]) < 9) g = 'temple';
    else if (portQ && distEau(p) <= 5) g = 'port';
    else if (dsec(tArt) < 0.14) g = 'artisans';
    else if (dsec(tArt + 0.5) < 0.2) g = 'beaux';
    else g = lg([p[0] - C[0], p[1] - C[1]]) < mR * 2.6 ? 'marche' : dsec(tArt) < dsec(tArt + 0.5) ? 'artisans' : 'beaux';
    b.q = g;
  }
  // routes : la plus proche pour un faubourg
  const routeDe = (p) => { let best = null; for (const r of rues) if (r.k === 1 || r.k === 2) for (const x of r.pts) { const d = (x[0] - p[0]) ** 2 + (x[1] - p[1]) ** 2; if (!best || d < best[0]) best = [d, r.route]; } return best?.[1] || routes[0]; };

  // lieux notables, choisis avec logique
  const lieux = [];
  const pris = new Set();
  const aireB = (b) => aireP(b.poly);
  const tailleB = (b) => { const a = aireB(b); return a < 10 ? 'petite' : a < 17 ? 'moyenne' : 'grande'; };
  const choisir = (filtre, score) => {
    let best = null;
    bats.forEach((b, i) => { if (pris.has(i) || b.annexe || b.type === 'halle' || !filtre(b)) return; const s = score(b) + R() * 0.001; if (!best || s > best[0]) best = [s, i]; });
    if (!best) return -1;
    pris.add(best[1]);
    return best[1];
  };
  const dC = (b) => lg([centreB(b)[0] - C[0], centreB(b)[1] - C[1]]);
  const surPlace = (b) => { for (const p of b.poly) { for (const [dx, dy] of [[0.9, 0], [-0.9, 0], [0, 0.9], [0, -0.9]]) { const q = at(G, p[0] + dx, p[1] + dy); if (q >= 0 && G.place[q] === 1) return true; } } return false; };
  const presPorte = (b) => { let m = 99; for (const g of portes) m = Math.min(m, lg([centreB(b)[0] - g.p[0], centreB(b)[1] - g.p[1]])); for (const r of routes) { const e = surLigne(r.pts, r.sBord).p; m = Math.min(m, lg([centreB(b)[0] - e[0], centreB(b)[1] - e[1]])); } return m; };
  const ajouterLieu = (i, type, variante, tl = null) => {
    if (i < 0) return;
    const b = bats[i];
    const c = centreB(b);
    const k = lieux.length + 1;
    const nom = N.nomNotable(RN, lang, type, variante, { ville: nomV, port: b.q === 'port' });
    lieux.push({ id: `l${k}`, x: Math.round((c[0] / W) * 10000) / 10000, y: Math.round((c[1] / H) * 10000) / 10000, b: i, lieu: { type, variante, taille: tl || tailleB(b), graine: grainLieu(seed, k), nom } });
    b.lieu = k;
  };
  const tl = taille;
  if (temple) ajouterLieu(bats.findIndex((b) => b.type === 'temple'), 'temple', tl === 'hameau' || tl === 'village' ? 'sanctuaire' : 'temple', tl === 'ville' ? 'grande' : tl === 'bourg' ? 'moyenne' : 'petite');
  if (chateau) ajouterLieu(bats.findIndex((b) => b.type === 'donjon'), 'chateau', tl === 'ville' ? 'citadelle' : 'manoir', tl === 'ville' ? 'grande' : 'moyenne');
  pris.add(bats.findIndex((b) => b.type === 'donjon')); pris.add(bats.findIndex((b) => b.type === 'logis')); pris.add(bats.findIndex((b) => b.type === 'temple'));
  // tavernes : l'auberge près d'une porte (ou de l'entrée du village), une taverne sur la place, une au port
  const nbTav = { hameau: 1, village: 1, bourg: 2, ville: 3 }[tl];
  ajouterLieu(choisir((b) => b.q !== 'chateau', (b) => -presPorte(b) + aireB(b) * 0.3), 'taverne', tl === 'hameau' || tl === 'ville' || tl === 'bourg' ? 'auberge' : 'taverne', tl === 'hameau' ? 'moyenne' : 'grande');
  if (nbTav > 1) ajouterLieu(choisir((b) => surPlace(b), (b) => aireB(b) - dC(b) * 0.2), 'taverne', 'taverne');
  if (nbTav > 2) ajouterLieu(choisir((b) => b.q === 'port' || b.q === 'artisans' || b.q === 'faubourg', (b) => aireB(b) * 0.2 - dC(b) * 0.05), 'taverne', 'taverne', 'petite');
  // boutiques
  const veut = { hameau: [], village: ['forge', 'general'], bourg: ['general', 'forge', 'apothicaire', 'armurier'], ville: ['general', 'forge', 'apothicaire', 'magie', 'armurier', 'libraire'] }[tl];
  for (const v of veut) {
    if (v === 'forge') ajouterLieu(choisir((b) => b.q === 'faubourg' || b.q === 'artisans' || tl === 'village', (b) => -presPorte(b) * 0.5 + aireB(b) * 0.1), 'boutique', 'forge');
    else if (v === 'magie') ajouterLieu(choisir((b) => b.q === 'beaux' || b.q === 'temple', (b) => -dC(b) * 0.1 + aireB(b) * 0.05), 'boutique', 'magie');
    else if (v === 'libraire') ajouterLieu(choisir((b) => b.q === 'temple' || b.q === 'beaux' || b.q === 'marche', (b) => (temple ? -lg([centreB(b)[0] - temple.c[0], centreB(b)[1] - temple.c[1]]) : 0)), 'boutique', 'libraire');
    else if (v === 'armurier') ajouterLieu(choisir((b) => b.q !== 'faubourg', (b) => (chateau ? -lg([centreB(b)[0] - chateau.c[0], centreB(b)[1] - chateau.c[1]]) : -presPorte(b))), 'boutique', 'armurier');
    else ajouterLieu(choisir((b) => b.q === 'marche' || tl === 'village', (b) => (surPlace(b) ? 20 : 0) - dC(b) * 0.3), 'boutique', v);
  }
  // demeures : la plus grande des beaux quartiers ; une maison modeste chez les artisans ou au hameau
  if (tl === 'ville' || tl === 'bourg') ajouterLieu(choisir((b) => b.q === 'beaux', (b) => aireB(b)), 'maison', 'aisee');
  if (tl === 'ville') ajouterLieu(choisir((b) => b.q === 'beaux', (b) => aireB(b)), 'maison', 'aisee');
  ajouterLieu(choisir((b) => tl === 'hameau' || tl === 'village' || b.q === 'artisans' || b.q === 'faubourg', (b) => aireB(b) * (tl === 'hameau' ? 1 : 0.1) + R()), 'maison', tl === 'hameau' ? 'aisee' : 'modeste');
  if (tl === 'hameau') ajouterLieu(choisir(() => true, (b) => R()), 'maison', 'modeste');

  // étiquettes : quartiers (bourg, ville), rues principales et quelques secondaires, places, eau, portes, routes
  const labels = [];
  const lab = (id, x, y, text, size, k, extra = {}) => { if (text) labels.push({ id, x: Math.round(x * U * 10) / 10, y: Math.round(y * U * 10) / 10, text, size, k, ...extra }); };
  if (tl === 'ville' || tl === 'bourg') {
    const parQ = {};
    for (const b of bats) { if (!b.q || b.annexe) continue; (parQ[b.q] ||= []).push(centreB(b)); }
    const faubDest = new Map();
    for (const b of bats) if (b.q === 'faubourg') { const r = routeDe(centreB(b)); if (!faubDest.has(r)) faubDest.set(r, []); faubDest.get(r).push(centreB(b)); }
    // cœur d'un quartier en couronne (artisans, beaux quartiers, port) : sa direction moyenne vue du centre, pas son
    // barycentre (qui tomberait au milieu de la ville, sur le nom d'un autre quartier)
    const coeur = (pts) => {
      let sx = 0, sy = 0;
      for (const p of pts) { const v = [p[0] - C[0], p[1] - C[1]]; const l = lg(v) || 1; sx += v[0] / l; sy += v[1] / l; }
      if (Math.hypot(sx, sy) < pts.length * 0.25) return centre(pts);
      const t = tourDe([sx, sy]);
      const sel = pts.filter((p) => { const d = Math.abs(secteur(p) - t); return Math.min(d, 1 - d) < 0.09; });
      return sel.length >= 3 ? centre(sel) : centre(pts);
    };
    // nom du château : devant sa porte si elle regarde le nord ou le sud ; sinon au-dessus ou au-dessous de l'enceinte,
    // côté ville (un nom horizontal devant une porte à l'est ou à l'ouest traverserait la courtine)
    const nomChateau = () => {
      const { c, n, t, d, f } = chateau;
      if (Math.abs(n[1]) >= Math.abs(n[0])) return [c[0] - n[0] * (d / 2 + 2.6), c[1] - n[1] * (d / 2 + 2.6)];
      const e = (Math.abs(t[1]) * f + Math.abs(n[1]) * d) / 2 + 2.6; // demi-hauteur de l'enceinte tournée, tours comprises
      return [c[0], c[1] + (C[1] >= c[1] ? e : -e)];
    };
    let k = 0;
    for (const g of ['marche', 'temple', 'artisans', 'port', 'beaux', 'chateau']) {
      const pts = parQ[g];
      if (!pts || pts.length < (g === 'chateau' ? 1 : 6)) continue;
      // le château : nom posé devant sa porte, côté ville (jamais sur le donjon ni le logis)
      const c = g === 'chateau' && chateau ? nomChateau() : g === 'artisans' || g === 'beaux' || g === 'port' ? coeur(pts) : centre(pts);
      lab(`vq${++k}`, c[0], c[1], N.nomQuartier(RN, lang, g), 2, 'q', { q: g });
    }
    for (const [r, pts] of faubDest) if (pts.length >= 4) { const c = centre(pts); lab(`vq${++k}`, c[0], c[1], N.nomQuartier(RN, lang, 'faubourg', r?.dest || ''), 2, 'q', { q: 'faubourg' }); }
  }
  const NR = N.nomsRues(RN, lang);
  const maxSec = { hameau: 0, village: 2, bourg: 5, ville: 9 }[tl];
  let nSec = 0;
  const pontsR = new Set(ponts.map((b) => b.route));
  principales.slice().sort((a, b) => longueur(b.pts) - longueur(a.pts)).forEach((r, k) => {
    if (tl === 'hameau') return;
    const ro = r.route;
    const nom = k === 0 ? NR.grande() : pontsR.has(routes.indexOf(ro)) ? NR.pont() || NR.vers(ro.dest) : NR.vers(ro.dest);
    const m = surLigne(r.pts, longueur(r.pts) * 0.55).p;
    lab(`vr${r.id}`, m[0], m[1], nom, 1, 'r', { r: r.id });
  });
  for (const r of rues) {
    if (r.k !== 3 || nSec >= maxSec || longueur(r.pts) < 10) continue;
    const nom = r.port ? NR.port() : r.ronde ? NR.remparts() : temple && r.chateau ? NR.metier() : NR.metier();
    if (!nom) continue;
    nSec++;
    const m = surLigne(r.pts, longueur(r.pts) * 0.5).p;
    lab(`vr${r.id}`, m[0], m[1], nom, 1, 'r', { r: r.id });
  }
  lab('vpl1', C[0], C[1] - mh * 0.18, N.nomMarche(lang, tl), 1, 'pl');
  if (temple?.parvis) { const c = centre(temple.parvis); lab('vpl2', c[0], c[1], N.nomParvis(lang), 1, 'pl'); }
  if (riv) {
    // le nom de la rivière, hors de la ville, sur son cours
    let best = null;
    for (const p of riv.pts) { if (p[0] < 6 || p[1] < 6 || p[0] > W - 6 || p[1] > H - 6) continue; const d = lg([(p[0] - C[0]) / RX, (p[1] - C[1]) / RY]); if (d > 1.25 && (!best || Math.abs(d - 1.6) < best[0])) best = [Math.abs(d - 1.6), p]; }
    if (best) lab('vw1', best[1][0], best[1][1], rivNom.dit.charAt(0).toUpperCase() + rivNom.dit.slice(1), 2, 'w');
  }
  if (mer) {
    const al0 = C[0] * mer.us[0] + C[1] * mer.us[1];
    const tr = mer.rive(al0) + (mer.vs[0] ? W : H) * 0.1;
    lab('vw2', mer.us[0] * al0 + mer.vs[0] * tr, mer.us[1] * al0 + mer.vs[1] * tr, lang === 'en' ? `${N.nomVillage(RN, 'en')} Bay` : `Baie ${N.de(N.nomVillage(RN, 'fr'))}`, 2, 'w');
  }
  routes.forEach((ro, k) => {
    if (mure && ro.porte) { const g = portes.find((x) => x.route === ro); if (g) lab(`vpt${k}`, g.p[0], g.p[1], N.nomPorte(lang, ro.dest), 1, 'pt'); }
    // destination au bord de la carte
    const L = longueur(ro.pts);
    if (L - ro.sBord < 8) return;
    let s = L;
    for (; s > ro.sBord; s -= 1) { const p = surLigne(ro.pts, s).p; if (p[0] > 3 && p[1] > 3 && p[0] < W - 3 && p[1] < H - 3) break; }
    const p = surLigne(ro.pts, Math.max(ro.sBord, s - 3)).p;
    lab(`vd${k}`, p[0], p[1], N.nomVers(lang, ro.dest), 1, 'dest');
  });

  // symboles : puits de la place, bateaux au port
  const symbols = [];
  const ci = (p) => clamp(Math.floor(p[1]), 0, H - 1) * W + clamp(Math.floor(p[0]), 0, W - 1);
  const puits = [C[0] + u0[0] * mw * 0.28, C[1] + u0[1] * mw * 0.28];
  if (cells[ci(puits)] === '.') symbols.push({ id: 'vs1', i: ci(puits), s: 'well' });
  jetees.forEach((j, k) => {
    const p = [j.bout[0] + mer.us[0] * 2.2, j.bout[1] + mer.us[1] * 2.2];
    if (k % 2 === 0 && p[0] > 1 && p[1] > 1 && p[0] < W - 1 && p[1] < H - 1 && cells[ci(p)] === '~') symbols.push({ id: `vs${k + 2}`, i: ci(p), s: 'boat' });
  });

  // ---------------------------------------------------- sortie en unités de carte (entiers)
  const I = (v) => Math.round(v * U);
  // les dépendances d'abord : une maison sur rue se dessine par-dessus l'appentis de sa cour
  const ordreB = bats.map((b, i) => i).sort((a, b) => (bats[b].annexe ? 1 : 0) - (bats[a].annexe ? 1 : 0) || a - b);
  const rang = new Map(ordreB.map((i, k) => [i, k]));
  for (const l of lieux) l.b = rang.get(l.b);
  const plat = (pts) => pts.flatMap((p) => [I(p[0]), I(p[1])]);
  // une rue secondaire ou une ruelle qui bute contre un mur, une tour ou un pignon s'arrête avant : les bouts posés sur
  // une case bâtie (« # ») sont retirés du dessin (les cases restent la règle)
  const bati = (p) => cells[ci(p)] === '#';
  const rogner = (r) => {
    if (r.k < 3) return r.pts;
    const L = longueur(r.pts), pas = 0.25;
    let s0 = 0, s1 = L;
    while (s0 < L && bati(surLigne(r.pts, s0).p)) s0 += pas;
    while (s1 > s0 && bati(surLigne(r.pts, s1).p)) s1 -= pas;
    if (s1 - s0 < 1.5) return null;
    if (s0 === 0 && s1 === L) return r.pts;
    const out = [surLigne(r.pts, s0).p];
    let acc = 0;
    for (let k = 1; k < r.pts.length; k++) {
      acc += lg([r.pts[k][0] - r.pts[k - 1][0], r.pts[k][1] - r.pts[k - 1][1]]);
      if (acc > s0 && acc < s1) out.push(r.pts[k]);
    }
    out.push(surLigne(r.pts, s1).p);
    return out;
  };
  const ruesV = rues.map((r) => ({ r, pts: rogner(r) })).filter((x) => x.pts);
  const gardees = new Set(ruesV.map((x) => x.r.id));
  for (let k = labels.length - 1; k >= 0; k--) if (labels[k].k === 'r' && !gardees.has(labels[k].r)) labels.splice(k, 1);
  // tours qui se chevauchent (angle du château contre la muraille, bouts de deux morceaux) : une seule, la plus noble
  const toursV = [];
  for (const tr of [...tours.filter((x) => x.chateau), ...tours.filter((x) => x.porte && !x.chateau), ...tours.filter((x) => !x.porte && !x.chateau)]) {
    if (!toursV.some((o) => lg([o.p[0] - tr.p[0], o.p[1] - tr.p[1]]) < (o.r + tr.r) * 0.85)) toursV.push(tr);
  }
  const ville = {
    v: 1, t: taille, e: eau, m: enceinte,
    rues: ruesV.map(({ r, pts }) => ({ id: r.id, k: r.k, w: I(r.w), p: plat(pts) })),
    places: [{ k: 'marche', p: plat(marche) }, ...(temple?.parvis ? [{ k: 'parvis', p: plat(temple.parvis) }] : []), ...(chateau ? [{ k: 'cour', p: plat(rect(chateau.a, chateau.t, chateau.n, chateau.f, chateau.d)) }] : [])],
    bat: ordreB.map((i) => bats[i]).map((b) => ({ p: plat(b.poly), ...(b.type ? { t: b.type } : {}), ...(b.q ? { q: QCODE[b.q] } : {}) })),
    murs: murs.map((m) => ({ k: m.k, p: plat(m.pts) })),
    tours: toursV.map((t) => ({ x: I(t.p[0]), y: I(t.p[1]), r: I(t.r), ...(t.porte ? { g: 1 } : {}) })),
    portes: portesV.map((g) => ({ x: I(g.p[0]), y: I(g.p[1]), dx: Math.round(g.t[0] * 100), dy: Math.round(g.t[1] * 100), w: I(g.w) })),
    ponts: ponts.map((b) => ({ p: plat([b.a, b.b]), w: I(wP + 0.6) })),
    quais: quais.map((pts) => ({ p: plat(pts) })),
    jetees: jetees.map((j) => ({ p: plat(j.poly) })),
    champs: champs.map((c) => ({ k: c.k, p: plat(c.poly), s: [Math.round(c.s[0] * 100), Math.round(c.s[1] * 100)] })),
    nom: nomV,
  };
  return { cells: cells.join(''), labels, symbols, ville, lieux, nom: nomV };
}

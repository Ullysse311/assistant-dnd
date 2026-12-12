/* Cartes (chantier D) : rendu SVG « dessiné à la plume » d'une carte quadrillée (donjon, grotte, région en hexagones,
   grille posée sur une image), brouillard compris. Une poignée d'éléments quelle que soit la taille (chaque couche est
   UN chemin) : léger au téléphone. Couleurs : variables --ct-* (styles/cartes.css) dérivées du thème, donc justes dans
   les 18 thèmes, en sombre et sous l'ambiance de nuit. Les règles de classes vivent ici (une seule source) : injectées
   une fois dans la page, et recopiées avec les couleurs résolues dans l'export PNG. Dessins de symboles originaux. */
import { SQ, HEX, FEAT, UNKNOWN, isWalk, cellCenter, cellCorners, featMask, cellAt, decodeMap, hasGrid, TERRAIN_LETTERS } from '../../../shared/mapdata.js';
// 3.1 (VP8, carte vivante) : relief ombré des régions (petit module : ce fichier vit dans le noyau de campagne)
import { reliefOmbre } from '../core/carte-fx/relief-region.js';
// 4.0 (plans-lieux) : plan d'un bâtiment (sols, mobilier, murs fins, portes) dessiné par-dessus la grille
import { planSvg, PLAN_RULES } from './_carte-plan.js';
import { estBatiment, batimentSvg, BAT_RULES } from './_carte-batiment.js'; // 4.0 (lieux-batiments) : bâtiments générés
// 4.0 (cartes-v4) : encres par apparence, dessin de cartographe des souterrains, habillage (cartouche, échelle, rose…)
import { varsEncre } from '../../../shared/encres.js';
import { encreActive } from './_carte-encre.js';
import { souterrainSvg, symbolesSvg, numerosSvg, sallesD, DESSIN_RULES, estGrotte } from './_carte-dessin.js';
import { palOf } from '../../../shared/mapdata.js';
import { echelleSvg, HABILLAGE_RULES } from './_carte-habillage.js';
import { regionSvg, etiquettesRegion, placementNoms, REGION_RULES } from './_carte-region-dessin.js';
// 4.0 (cartes-v4-2) : matière du papier et cadre de la feuille, propres à chaque encre
import { papierDefs, papierDessous, papierDessus, bordureSvg, PAPIER_RULES } from './_carte-papier.js';
import { brouillardDefs, bordDoux, styleBrouillard, BROUILLARD_RULES } from './_carte-brouillard.js'; // 4.0 (cartes-v4-2) : brouillard de chaque encre
// 4.0 (lieux-ville) : dessin des villes générées (toits, rues, enceinte, champs) et leurs couleurs par encre
import { villeSvg, VILLE_RULES } from './_carte-ville-dessin.js';
import { varsVille } from '../../../shared/ville-encres.js';

// ------------------------------------------------------------ outils
const f = (v) => String(Math.round(v * 10) / 10);
const hh = (a) => { a = Math.imul(a ^ (a >>> 16), 0x45d9f3b); a = Math.imul(a ^ (a >>> 16), 0x45d9f3b); return ((a ^ (a >>> 16)) >>> 0) / 4294967296; };
/** Petit écart reproductible dans [-1, 1] (le trait « tremble » toujours de la même façon). */
const jit = (i, k) => hh((i * 7919 + k * 104729 + 17) | 0) * 2 - 1;
const escX = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Variables de couleur (déclarées dans styles/cartes.css) : résolues pour l'export PNG. */
export const CT_VARS = ['paper', 'ink', 'floor', 'rock', 'hatch', 'grid', 'water', 'wave', 'fog', 'fogline', 'road', 'gm', 'sel',
  't-p', 't-f', 't-h', 't-m', 't-w', 't-s', 'g-p', 'g-f', 'g-h', 'g-m', 'g-w', 'g-s'];

/** Règles des classes du SVG (une seule source pour l'écran et l'export). */
export const SVG_RULES = `
.ct-svg{overflow:hidden}
.ct-bg{fill:var(--ct-paper)}
.ct-floor{fill:var(--ct-floor)}
.ct-rockt{fill:var(--ct-rock)}
.ct-hatch{fill:none;stroke:var(--ct-hatch);stroke-linecap:round}
.ct-gridl{fill:none;stroke:var(--ct-grid)}
.ct-ovl .ct-gridt{stroke:var(--ct-ink);stroke-opacity:.45}
.ct-wall{fill:none;stroke:var(--ct-ink);stroke-linecap:round;stroke-linejoin:round}
.ct-wat{fill:var(--ct-water)}
.ct-wave{fill:none;stroke:var(--ct-wave);stroke-linecap:round}
.ct-rough{fill:var(--ct-hatch)}
.ct-door{fill:var(--ct-floor);stroke:var(--ct-ink)}
.ct-stairs{fill:none;stroke:var(--ct-ink);stroke-linecap:round}
.ct-hexl{stroke:var(--ct-grid);stroke-linejoin:round}
.ct-ovl .ct-hexl{stroke:var(--ct-ink);stroke-opacity:.45}
.ct-t-p{fill:var(--ct-t-p)}.ct-t-f{fill:var(--ct-t-f)}.ct-t-h{fill:var(--ct-t-h)}.ct-t-m{fill:var(--ct-t-m)}.ct-t-w{fill:var(--ct-t-w)}.ct-t-s{fill:var(--ct-t-s)}.ct-t-_{fill:var(--ct-paper)}
.ct-ovl .ct-t-p,.ct-ovl .ct-t-f,.ct-ovl .ct-t-h,.ct-ovl .ct-t-m,.ct-ovl .ct-t-w,.ct-ovl .ct-t-s{fill-opacity:.55}
.ct-ovl .ct-t-_{fill:none}
.ct-g{fill:none;stroke-linecap:round;stroke-linejoin:round}
.ct-g-p{stroke:var(--ct-g-p)}.ct-g-f{stroke:var(--ct-g-f)}.ct-g-h{stroke:var(--ct-g-h)}.ct-g-m{stroke:var(--ct-g-m)}.ct-g-w{stroke:var(--ct-g-w)}.ct-g-s{stroke:var(--ct-g-s)}
.ct-g-fc{fill:var(--ct-t-f);stroke:var(--ct-g-f)}
.ct-road{fill:none;stroke:var(--ct-road);stroke-linecap:round;stroke-linejoin:round}
.ct-house{fill:var(--ct-floor);stroke:var(--ct-ink);stroke-linejoin:round}
.ct-sym{fill:var(--ct-floor);stroke:var(--ct-ink);stroke-linecap:round;stroke-linejoin:round}
.ct-sym.gm{stroke:var(--ct-gm)}
.ct-label{fill:var(--ct-label,var(--ct-ink));stroke:var(--ct-halo,var(--ct-paper));paint-order:stroke;stroke-linejoin:round;font-family:var(--ct-font-title,var(--font-title, Georgia, serif));font-weight:700;text-anchor:middle;dominant-baseline:middle}
.ct-label.gm{fill:var(--ct-gm);font-style:italic}
.ct-fog{fill:var(--ct-fog);stroke:var(--ct-fog);stroke-linejoin:round}
.ct-fog-edge{stroke:var(--ct-fog);stroke-linecap:round;stroke-linejoin:round}
.ct-fogp{fill:none;stroke:var(--ct-fogline)}
.ct-fog-gm{fill:var(--ct-fog);fill-opacity:.5}
.ct-fogp-gm{stroke:var(--ct-fogline);stroke-opacity:.8}
.ct-sel{fill:none;stroke:var(--ct-sel);stroke-linejoin:round}
.ct-cur{fill:none;stroke:var(--ct-sel);stroke-dasharray:4 3}
.ct-prev{fill:var(--ct-sel);fill-opacity:.18;stroke:var(--ct-sel);stroke-dasharray:5 4}
.ct-pick{fill:none;stroke:var(--ct-sel);stroke-linejoin:round;stroke-linecap:round;stroke-dasharray:6 3}
.ct-pickf{fill:var(--ct-sel);fill-opacity:.14}
.ct-kc{fill:none;stroke:var(--ct-sel);stroke-linecap:round}
.ct-wall-sh{fill:none;stroke:#000;stroke-opacity:.26;stroke-linecap:round;stroke-linejoin:round}
.cv-tx{fill:none;stroke:var(--ct-ink);stroke-opacity:.14;stroke-linecap:round;stroke-linejoin:round}
.cv-txd{fill:var(--ct-ink);fill-opacity:.09}
.cv-txg{fill:none;stroke:var(--ct-g-p);stroke-opacity:.5;stroke-linecap:round}
.cv-clair{fill:#fff;fill-opacity:.16}
.cv-ombre{fill:#000;fill-opacity:.14}
.cv-volute{fill:none;stroke:var(--ct-fog);stroke-linecap:round;stroke-opacity:.8}
.cv-mur-face{fill:color-mix(in oklch,var(--ct-rock) 55%,var(--ct-ink));stroke:none}
.cv-mur-haut{fill:var(--ct-rock);stroke:var(--ct-ink);stroke-linejoin:round}
${PLAN_RULES}${BAT_RULES}${DESSIN_RULES}${HABILLAGE_RULES}${REGION_RULES}${PAPIER_RULES}${BROUILLARD_RULES}${VILLE_RULES}`;

let styled = false;
/** Injecte les règles du SVG dans la page (une fois). */
export function ensureSvgStyle() {
  if (styled || typeof document === 'undefined') return;
  styled = true;
  const st = document.createElement('style');
  st.dataset.ct = '1';
  st.textContent = SVG_RULES;
  document.head.appendChild(st);
}

// ------------------------------------------------------------ symboles (24 × 24, dessins originaux)
export const SYM_PATHS = {
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.5 2.9 1-6.1L3.2 9.5l6.1-.9z',
  chest: 'M4 10h16v9H4zM4 10c0-3 2-5 8-5s8 2 8 5M4 13h16M12 12v3',
  altar: 'M5 9h14v3H5zM7 12v7M17 12v7M4 19h16M10 4.5h4V9h-4z',
  statue: 'M12 3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM9 9h6l1 7H8zM6 17h12v3H6z',
  trap: 'M3 19l3-7 3 7 3-7 3 7 3-7 3 7zM12 4v4M12 10.5h.01',
  pillar: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  fire: 'M12 3c1 4 5 5.5 5 10.5a5 5 0 0 1-10 0c0-3 1.8-4.2 2.2-6.4 1 1 1.8 2.1 1.8 3.4 0-3 .5-5.3 1-7.5zM5 21l14-3M5 18l14 3',
  skull: 'M12 3a8 8 0 0 0-8 8c0 3 1.5 5 4 6v3h8v-3c2.5-1 4-3 4-6a8 8 0 0 0-8-8zM9 11h.01M15 11h.01M10 20v-2M14 20v-2',
  well: 'M5 11h14v9H5zM5 11c0-1 3-2 7-2s7 1 7 2M7 9V4h10v5M12 4v3M5 15h14',
  tree: 'M12 3c-4 0-6 3-6 6 0 3 3 5 6 5s6-2 6-5c0-3-2-6-6-6zM12 14v7M9 21h6',
  tower: 'M7 21V8L6 7V3h3v2h2V3h2v2h2V3h3v4l-1 1v13zM10 21v-4a2 2 0 0 1 4 0v4M11 10h2',
  ruin: 'M3 20h18M5 20v-9l2-1V7M9 20v-6h2v-2M14 20v-4M17 20v-8l2 1v7',
  cave: 'M2.5 19c1-7 4.5-12 9.5-12s8.5 5 9.5 12zM8 19c0-3 2-6 4-6s4 3 4 6z',
  camp: 'M3 19l9-14 9 14zM12 5v14M9 19l3-5 3 5',
  castle: 'M4 21V9l2-1V5h3v2h2V5h2v2h2V5h3v3l2 1v12zM10 21v-4a2 2 0 0 1 4 0v4',
  boat: 'M3 14h18l-3 5H6zM12 14V4M12 4l6 8h-6',
};

// ------------------------------------------------------------ couches : cases carrées
/** 4.0 : amplitude du tremblé des murs, réglée par l'encre (1 : le tremblé d'avant ; 0 : trait net). */
let TREMBLE = 1;
/** 4.0 (cartes-v4-2) : dépassement des traits aux angles (relevé au crayon : les traits se croisent aux coins). */
let DEPASSE = 0;
function wobbleLine(x0, y0, x1, y1, S0, seed, out) {
  if (DEPASSE) {
    const l0 = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / l0, uy = (y1 - y0) / l0;
    const a = S0 * DEPASSE * (0.6 + 0.8 * hh(seed * 3 + 1)), b = S0 * DEPASSE * (0.6 + 0.8 * hh(seed * 3 + 2));
    x0 -= ux * a; y0 -= uy * a; x1 += ux * b; y1 += uy * b;
  }
  // segment découpé en morceaux d'au plus ~2 cases, points intermédiaires décalés de quelques % de case
  const S = S0 * TREMBLE, len = Math.hypot(x1 - x0, y1 - y0);
  const parts = Math.max(1, Math.round(len / (S0 * 2)));
  const nx = -(y1 - y0) / (len || 1), ny = (x1 - x0) / (len || 1);
  let d = `M${f(x0 + jit(seed, 1) * S * 0.03)} ${f(y0 + jit(seed, 2) * S * 0.03)}`;
  for (let k = 1; k <= parts; k++) {
    const t = k / parts;
    const off = k < parts ? jit(seed, k + 3) * S * 0.045 : 0;
    const mx = x0 + (x1 - x0) * (t - 0.5 / parts) + nx * jit(seed, k + 9) * S * 0.04, my = y0 + (y1 - y0) * (t - 0.5 / parts) + ny * jit(seed, k + 9) * S * 0.04;
    d += `Q${f(mx)} ${f(my)} ${f(x0 + (x1 - x0) * t + nx * off)} ${f(y0 + (y1 - y0) * t + ny * off)}`;
  }
  out.push(d);
}

const HATCH_DIRS = [[1, 0], [0.71, 0.71], [0, 1], [0.71, -0.71]];
const polyD = (pts) => { let d = `M${f(pts[0][0])} ${f(pts[0][1])}`; for (let k = 1; k < pts.length; k++) d += `l${f(pts[k][0] - pts[k - 1][0])} ${f(pts[k][1] - pts[k - 1][1])}`; return d + 'z'; };
const isTer = (ch) => ch != null && TERRAIN_LETTERS.includes(ch);
const isW = (ch) => ch != null && isWalk(ch);
/**
 * Nature d'un bord entre deux cases (a, b : lettres, null hors de la carte) : 1 mur (passage contre roche ou bord de la
 * carte), 2 ligne de grille d'un souterrain, 3 ligne de grille de l'extérieur (terrain contre terrain ou passage), 0 rien.
 */
function edgeKind(a, b) {
  const wa = isW(a), wb = isW(b);
  if (wa && wb) return 2;
  const ta = isTer(a), tb = isTer(b);
  if (ta || tb) return (ta || wa) && (tb || wb) ? 3 : 0;
  if (wa === wb) return 0;
  const other = wa ? b : a;
  if (other === UNKNOWN || other === SQ.empty) return 0;
  return 1;
}
/** Couches communes aux deux formes : remplies case par case par cellDeco(). */
const emptyLayers = () => ({ rockt: [], hatch: [], floor: [], grid: [], gridt: [], water: [], waves: [], rough: [], doors: [], stairs: [], walls: [], roads: [], houses: [], gl: { p: [], f: [], fc: [], h: [], m: [], w: [], s: [] }, t: {} });
/** Décor d'une case d'un souterrain (eau, éboulis, escalier, hachures) ou glyphe d'un terrain, en son centre. */
function cellDeco(m, i, ch, cx, cy, S, L, nearWalk) {
  if (ch === SQ.water && (m.kind === 'hex' || ((i % m.cols) + Math.floor(i / m.cols)) % 2 === 0)) L.waves.push(`M${f(cx - S * 0.3)} ${f(cy + jit(i, 1) * S * 0.1)}q${f(S * 0.075)} ${f(-S * 0.1)} ${f(S * 0.15)} 0t${f(S * 0.15)} 0t${f(S * 0.15)} 0`);
  else if (ch === SQ.rough) {
    for (let k = 0; k < 3; k++) { const px = cx + jit(i, k) * S * 0.28, py = cy + jit(i, k + 5) * S * 0.28, rr = S * (0.05 + 0.03 * (jit(i, k + 9) + 1)); L.rough.push(`M${f(px - rr)} ${f(py)}a${f(rr)} ${f(rr)} 0 1 0 ${f(2 * rr)} 0a${f(rr)} ${f(rr)} 0 1 0 ${f(-2 * rr)} 0`); }
  } else if (ch === SQ.stairs) {
    for (let k = 0; k < 5; k++) { const y = cy - S / 2 + S * (0.18 + k * 0.16), half = S * (0.36 - k * 0.04); L.stairs.push(`M${f(cx - half)} ${f(y)}h${f(2 * half)}`); }
  } else if (ch === SQ.rock && nearWalk) {
    const dirs = HATCH_DIRS[Math.floor(hh(i * 31 + 7) * 4)];
    const len = S * 0.36;
    for (let k = -1; k <= 1; k++) {
      const px = cx + -dirs[1] * k * S * 0.24 + jit(i, k + 20) * S * 0.04, py = cy + dirs[0] * k * S * 0.24 + jit(i, k + 30) * S * 0.04;
      const l = len * (k ? 0.75 : 1);
      L.hatch.push(`M${f(px - dirs[0] * l)} ${f(py - dirs[1] * l)}l${f(dirs[0] * 2 * l)} ${f(dirs[1] * 2 * l)}`);
    }
  } else if (isTer(ch)) glyph(ch, cx, cy, S * 0.5, i, L.gl);
}
/** Routes (vers les voisins routiers, un trait par paire) et villages d'une case. diag : voisins en diagonale (carrés). */
function featDeco(m, i, mask, x, y, R, L) {
  if (mask & FEAT.road) {
    let linked = false;
    const nb = neighborsOf(m, i, true);
    for (const j of nb) {
      if (!(featMask(m.feat[j]) & FEAT.road)) continue;
      // carrés : une diagonale seulement si aucun voisin commun ne la relie déjà (pas de triangle)
      if (m.kind === 'square') {
        const ci = i % m.cols, cj = j % m.cols, ri = (i - ci) / m.cols, rj = (j - cj) / m.cols;
        if (ci !== cj && ri !== rj && ((featMask(m.feat[ri * m.cols + cj]) & FEAT.road) || (featMask(m.feat[rj * m.cols + ci]) & FEAT.road))) continue;
      }
      linked = true;
      if (j < i) continue;
      const [x2, y2] = cellCenter(m, j);
      const mx = (x + x2) / 2 + jit(i * 7 + j, 1) * R * 0.12, my = (y + y2) / 2 + jit(i * 7 + j, 2) * R * 0.12;
      L.roads.push(`M${f(x)} ${f(y)}Q${f(mx)} ${f(my)} ${f(x2)} ${f(y2)}`);
    }
    if (!linked) L.roads.push(`M${f(x - R * 0.3)} ${f(y)}h${f(R * 0.6)}`);
  }
  if (mask & FEAT.village) {
    const hs = R * 0.26;
    for (const [dx, dy, sc] of [[-0.18, 0.05, 1], [0.2, -0.08, 0.8]]) {
      const hx = x + dx * R, hy = y + dy * R, w = hs * sc;
      L.houses.push(`M${f(hx - w)} ${f(hy + w)}v${f(-w * 1.1)}l${f(w)} ${f(-w)}l${f(w)} ${f(w)}v${f(w * 1.1)}z`);
    }
  }
}
/** Porte : barre en travers du passage. dir : angle du passage (radians). */
function doorPath(cx, cy, S, dir) {
  const w = S * 0.72, h = S * 0.26;
  const ux = Math.cos(dir + Math.PI / 2), uy = Math.sin(dir + Math.PI / 2), vx = Math.cos(dir), vy = Math.sin(dir);
  const p = (a, b) => [cx + ux * a + vx * b, cy + uy * a + vy * b];
  return polyD([p(-w / 2, -h / 2), p(w / 2, -h / 2), p(w / 2, h / 2), p(-w / 2, h / 2)]);
}
const flatLayers = (L) => {
  const out = {};
  for (const k of ['rockt', 'hatch', 'floor', 'grid', 'gridt', 'water', 'waves', 'rough', 'doors', 'stairs', 'walls', 'roads', 'houses']) out[k] = L[k].join('');
  for (const k of Object.keys(L.gl)) out['g' + k] = L.gl[k].join('');
  for (const code of TER_CODES) out['t' + code] = (L.t[code] || []).join('');
  return out;
};
const TER_CODES = ['_', 'p', 'f', 'h', 'm', 'w', 's'];

/** Couches d'une bande de lignes [r0, r1) d'une carte en cases carrées (souterrain et extérieur). */
function squareBand(m, r0, r1) {
  const { cols, rows, cell: S, ox, oy, cells } = m;
  const at = (c, r) => (c < 0 || r < 0 || c >= cols || r >= rows ? null : cells[r * cols + c]);
  const walkAt = (c, r) => isW(at(c, r));
  const solidAt = (c, r) => { const ch = at(c, r); return ch === null || ch === SQ.rock; };
  const X = (c) => ox + c * S, Y = (r) => oy + r * S;
  const L = emptyLayers();
  const hasFeat = m.feat && m.feat.length === m.n;
  // sols, eau, terrains : une bande par suite de cases d'une ligne
  const runs = (r, test, arr) => {
    for (let c = 0; c < cols;) {
      if (!test(at(c, r))) { c++; continue; }
      let e = c; while (e < cols && test(at(e, r))) e++;
      arr.push(`M${f(X(c))} ${f(Y(r))}h${f((e - c) * S)}v${f(S)}h${f(-(e - c) * S)}z`);
      c = e;
    }
  };
  for (let r = r0; r < r1; r++) {
    runs(r, isW, L.floor);
    runs(r, (ch) => ch === SQ.water, L.water);
    for (const code of TER_CODES.slice(1)) runs(r, (ch) => ch === code, (L.t[code] ||= []));
  }
  for (let r = r0; r < r1; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, ch = cells[i];
    const cx = X(c) + S / 2, cy = Y(r) + S / 2;
    // routes et villages : sur toute case (même de la roche)
    const mask = hasFeat ? featMask(m.feat[i]) : 0;
    if (mask && ch !== UNKNOWN) featDeco(m, i, mask, cx, cy, S * 0.55, L);
    if (ch === SQ.door) { L.doors.push(doorPath(cx, cy, S, solidAt(c - 1, r) && solidAt(c + 1, r) ? Math.PI / 2 : 0)); continue; }
    let near = false;
    if (ch === SQ.rock) {
      // hachures : seulement la roche qui borde un passage (style « plan de donjon » dessiné)
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) if ((dx || dy) && walkAt(c + dx, r + dy)) near = true;
      if (!near) continue;
      L.rockt.push(`M${f(X(c))} ${f(Y(r))}h${f(S)}v${f(S)}h${f(-S)}z`);
    }
    cellDeco(m, i, ch, cx, cy, S, L, near);
  }
  // murs (bord passage / roche) et lignes de la grille, regroupés en traits continus
  const push = (kind, d, seed, walls) => { if (kind === 1) wobbleLine(...d, S, seed, walls); else (kind === 2 ? L.grid : L.gridt).push(`M${f(d[0])} ${f(d[1])}L${f(d[2])} ${f(d[3])}`); };
  for (let r = r0; r < (r1 === rows ? rows + 1 : r1); r++) {
    for (const kind of [1, 2, 3]) {
      for (let c = 0; c < cols;) {
        if (edgeKind(at(c, r - 1), at(c, r)) !== kind) { c++; continue; }
        let e = c; while (e < cols && edgeKind(at(e, r - 1), at(e, r)) === kind) e++;
        push(kind, [X(c), Y(r), X(e), Y(r)], r * 1000 + c, L.walls);
        c = e;
      }
    }
  }
  for (let c = 0; c <= cols; c++) {
    for (const kind of [1, 2, 3]) {
      for (let r = r0; r < r1;) {
        if (edgeKind(at(c - 1, r), at(c, r)) !== kind) { r++; continue; }
        let e = r; while (e < r1 && edgeKind(at(c - 1, e), at(c, e)) === kind) e++;
        push(kind, [X(c), Y(r), X(c), Y(e)], 7777777 + c * 1000 + r, L.walls);
        r = e;
      }
    }
  }
  return flatLayers(L);
}

// ------------------------------------------------------------ couches : hexagones
function glyph(code, x, y, R, i, out) {
  const k = R; // unité
  const p = (dx, dy) => `${f(x + dx * k)} ${f(y + dy * k)}`;
  const jx = (n) => jit(i, n) * 0.08;
  switch (code) {
    case HEX.forest: {
      for (const [dx, dy] of [[-0.38, -0.12], [0.3, -0.2], [-0.02, 0.28]]) {
        const tx = dx + jx(1 + dx * 10), ty = dy + jx(2 + dy * 10);
        out.fc.push(`M${p(tx - 0.17, ty + 0.06)}Q${p(tx - 0.22, ty - 0.28)} ${p(tx, ty - 0.3)}Q${p(tx + 0.22, ty - 0.28)} ${p(tx + 0.17, ty + 0.06)}z`);
        out.f.push(`M${p(tx, ty + 0.06)}L${p(tx, ty + 0.24)}`);
      }
      break;
    }
    case HEX.hills:
      out.h.push(`M${p(-0.5 + jx(1), 0.12)}Q${p(-0.3, -0.26)} ${p(-0.08, 0.12)}M${p(0.02, 0.32 + jx(2))}Q${p(0.24, -0.04)} ${p(0.46, 0.32)}`);
      break;
    case HEX.mountain:
      out.m.push(`M${p(-0.5, 0.34)}L${p(-0.08 + jx(1), -0.42)}L${p(0.3, 0.34)}M${p(-0.08 + jx(1), -0.42)}L${p(0.02, -0.12)}L${p(-0.04, 0.04)}L${p(0.06, 0.3)}M${p(0.14, 0.34)}L${p(0.38, -0.06)}L${p(0.6, 0.34)}`);
      break;
    case HEX.water:
      for (const dy of [-0.14, 0.2]) out.w.push(`M${p(-0.38 + jx(dy * 10), dy)}q${f(0.1 * k)} ${f(-0.12 * k)} ${f(0.2 * k)} 0t${f(0.2 * k)} 0t${f(0.2 * k)} 0`);
      break;
    case HEX.swamp:
      out.s.push(`M${p(-0.45, 0.18)}h${f(0.3 * k)}M${p(0.05, 0.3)}h${f(0.3 * k)}M${p(-0.1, -0.02)}h${f(0.25 * k)}M${p(-0.22, 0.18)}v${f(-0.3 * k)}M${p(-0.22, -0.12)}l${f(-0.08 * k)} ${f(-0.1 * k)}M${p(-0.22, -0.12)}l${f(0.08 * k)} ${f(-0.12 * k)}M${p(0.22, 0.3)}v${f(-0.24 * k)}`);
      break;
    case HEX.plain:
      for (const [dx, dy] of [[-0.3, 0.1], [0.22, -0.18], [0.12, 0.3]]) { if (hh(i * 13 + Math.round(dx * 100)) < 0.45) continue; out.p.push(`M${p(dx + jx(5), dy)}l${f(0.06 * k)} ${f(-0.12 * k)}l${f(0.06 * k)} ${f(0.12 * k)}`); }
      break;
    default:
  }
}
/** Couches d'une bande de lignes [r0, r1) d'une carte en hexagones (extérieur et souterrain). */
function hexBand(m, r0, r1) {
  const { cols, n, cell: R, cells, feat } = m;
  const L = emptyLayers();
  const hasFeat = feat && feat.length === n;
  const S = R * 1.55; // échelle des décors de souterrain (proche de la largeur utile d'un hexagone)
  for (let i = r0 * cols; i < r1 * cols; i++) {
    const ch = cells[i];
    if (ch === UNKNOWN) continue;
    const pts = cellCorners(m, i);
    const [x, y] = cellCenter(m, i);
    if (isTer(ch) || ch === HEX.none) {
      (L.t[ch] ||= []).push(polyD(pts));
      glyph(ch, x, y, R, i, L.gl);
    } else {
      // souterrain en hexagones : sol, eau, roche hachurée au bord des passages, murs sur les arêtes
      const nb = neighborsOf(m, i);
      let near = false;
      if (isW(ch)) { L.floor.push(polyD(pts)); if (ch === SQ.water) L.water.push(polyD(pts)); } else if (ch === SQ.rock) {
        near = nb.some((j) => isW(cells[j]));
        if (near) L.rockt.push(polyD(pts));
      }
      if (ch === SQ.door) {
        // la barre se met en travers : perpendiculaire à l'axe des deux passages voisins les plus opposés
        const ws = nb.filter((j) => isW(cells[j])).map((j) => cellCenter(m, j));
        let dir = 0;
        if (ws.length >= 2) { let best = -1; for (let a = 0; a < ws.length; a++) for (let b = a + 1; b < ws.length; b++) { const d = Math.hypot(ws[a][0] - ws[b][0], ws[a][1] - ws[b][1]); if (d > best) { best = d; dir = Math.atan2(ws[b][1] - ws[a][1], ws[b][0] - ws[a][0]); } } } else if (ws.length === 1) dir = Math.atan2(ws[0][1] - y, ws[0][0] - x);
        L.doors.push(doorPath(x, y, R * 1.25, dir));
      } else cellDeco(m, i, ch, x, y, S, L, near);
    }
    // arêtes : chacune une fois (vers un voisin d'indice plus grand, ou le bord de la carte)
    for (let k = 0; k < 6; k++) {
      const a = pts[k], b = pts[(k + 1) % 6];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const j = cellAt(m, 2 * mx - x, 2 * my - y);
      if (j >= 0 && j < i) continue;
      const kind = edgeKind(ch, j >= 0 ? cells[j] : null);
      if (kind === 1) wobbleLine(a[0], a[1], b[0], b[1], R * 1.2, i * 6 + k, L.walls);
      else if (kind === 2) L.grid.push(`M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`);
    }
    const mask = hasFeat ? featMask(feat[i]) : 0;
    if (mask) featDeco(m, i, mask, x, y, R, L);
  }
  return flatLayers(L);
}
function neighborsOf(m, i, diag = false) {
  const c = i % m.cols, r = (i - c) / m.cols;
  const D = m.kind === 'square' ? (diag ? [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1]] : [[1, 0], [0, -1], [-1, 0], [0, 1]])
    : m.orient === 'flat' ? [[[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [0, 1]], [[1, 1], [1, 0], [0, -1], [-1, 0], [-1, 1], [0, 1]]][c & 1]
      : [[[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]], [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]]][r & 1];
  const out = [];
  for (const [dc, dr] of D) { const cc = c + dc, rr = r + dr; if (cc >= 0 && rr >= 0 && cc < m.cols && rr < m.rows) out.push(rr * m.cols + cc); }
  return out;
}

const BAND = 6; // lignes par bande : un coup de pinceau ne recalcule qu'une à trois bandes
const LAYERS = new Map(); // clé de rendu → { géométrie, bandes: [{ sig, layers }] }
/** Couches du terrain, recalculées par bandes de lignes (seules les bandes dont les cases ont changé). */
function baseLayers(m, o) {
  // 4.0 (cartes-v4) : o.encre (épaisseur et tremblé du trait), o.carto ('donjon' | 'grotte' : couches remplacées par le
  // dessin de cartographe, voir _carte-dessin.js), o.apresSol (sols des salles, posés sur celui des couloirs)
  const e = o.encre || null;
  const carto = o.carto || '';
  const k = `${o.key}|${o.overlay ? 1 : 0}|${o.gridLines === false ? 0 : 1}|${e ? e.cle : ''}|${carto}`;
  const geo = `${m.kind}|${m.cols}|${m.rows}|${m.cell}|${m.ox}|${m.oy}|${m.orient}`;
  let c = LAYERS.get(k);
  if (c && c.cells === m.cells && c.feat === m.feat && c.geo === geo && c.apres === (o.apresSol || '')) return c.html;
  if (!c || c.geo !== geo) c = { geo, bands: [] };
  TREMBLE = e ? Math.min(2, e.trait.tremble / 0.6) : 1;
  DEPASSE = e && !o.overlay && e.dessin?.mur === 'crayon' ? 0.2 : 0;
  const nb = Math.ceil(m.rows / BAND);
  const bands = [];
  for (let b = 0; b < nb; b++) {
    const r0 = b * BAND, r1 = Math.min(m.rows, r0 + BAND);
    const a = Math.max(0, r0 - 1) * m.cols, z = Math.min(m.rows, r1 + 1) * m.cols;
    const sig = m.cells.slice(a, z) + (m.feat ? '|' + m.feat.slice(a, z) : '');
    const old = c.bands[b];
    bands.push(old && old.sig === sig ? old : { sig, layers: m.kind === 'square' ? squareBand(m, r0, r1) : hexBand(m, r0, r1) });
  }
  TREMBLE = 1; DEPASSE = 0;
  // un chemin par couche ET par bande (clé stable) : un coup de pinceau ne change que les chemins de sa bande,
  // le navigateur ne relit et ne redessine que ceux-là
  const parts = [];
  const skip = new Set(carto === 'grotte' ? ['rockt', 'hatch', 'floor', 'grid', 'water', 'waves', 'stairs', 'walls', 'doors'] : carto === 'region' ? ['gfc', 'gp', 'gf', 'gh', 'gm', 'gw', 'gs', 'roads', 'houses'] : carto ? ['rockt', 'hatch', 'stairs', 'doors'] : []);
  // 4.0 (cartes-v4-2) : quadrillage en points, en croix ou papier quadrillé (posé par le dessin) ; sol plus ou moins couvrant
  const D = e?.dessin || {};
  if (carto && carto !== 'region' && D.grille && D.grille !== 'lignes') skip.add('grid');
  if (carto === 'donjon') { skip.add('water'); skip.add('waves'); } // bassins arrondis dessinés par _carte-dessin.js
  const solOp = !carto || carto === 'region' ? 1 : D.sol === 'lavis' ? 0 : D.sol === 'frotte' ? 0.55 : D.sol === 'velin' ? 0.7 : 1;
  const emit = (name, attrs, alias = name) => { if (skip.has(name)) return; bands.forEach((x, b) => { const d = x.layers[name]; if (d) parts.push(`<path data-key="${alias}${b}" ${attrs} d="${d}"/>`); }); };
  // 3.1 (VP8) : sols texturés (motif du sol choisi, défini par mapSvg), murs épais à l'ombre portée, eau qui ondule
  const pid = String(o.key || 'm').replace(/[^\w-]/g, '');
  const S = m.kind === 'square' ? m.cell : m.cell * 1.55;
  const R = m.kind === 'square' ? m.cell * 0.55 : m.cell;
  const overlay = !!o.overlay;
  // terrains (extérieur) : contour de chaque hexagone porté par son chemin ; cases carrées : lignes de grille à part
  const outline = m.kind === 'hex' && (!overlay || o.gridLines !== false);
  const lw = f(m.cell * (overlay ? 0.035 : 0.045));
  if (carto === 'region') { if (m.kind === 'hex') for (const code of TER_CODES) emit('t' + code, `class="c4-hexg" stroke-width="${f(m.cell * 0.035)}"`); } else for (const code of TER_CODES) emit('t' + code, `class="ct-t-${code}${outline ? ' ct-hexl' : ''}"${outline ? ` stroke-width="${lw}"` : ''}${code === 'p' && !overlay ? ` style="fill:url(#${pid}-herbe)"` : ''}`);
  emit('rockt', 'class="ct-rockt"');
  emit('hatch', `class="ct-hatch" stroke-width="${f(S * 0.05)}"`);
  emit('floor', overlay ? 'class="ct-floor"' : carto ? `class="c4-couloir"${solOp < 1 ? ` fill-opacity="${solOp}"` : ''}` : `class="ct-floor" style="fill:url(#${pid}-sol)"`);
  if (o.apresSol) parts.push(o.apresSol);
  emit('grid', `class="ct-gridl" stroke-width="${f(S * (carto ? 0.016 : 0.03))}"`);
  emit('gridt', carto === 'region' ? `class="c4-hexg" stroke-width="${f(m.cell * 0.03)}"` : `class="ct-gridl ct-gridt" stroke-width="${f(m.cell * 0.04)}"`);
  if (carto === 'region' && e) {
    // routes et villages à l'encre : balisage, double trait gravé, craie, pointillés, trait
    const st = e.route, rw = R * 0.1;
    const road = (attrs, alias) => { skip.delete('roads'); emit('roads', attrs, alias); skip.add('roads'); };
    if (st === 'double') { road(`class="c4-roads c4-road-ink" stroke-width="${f(rw * 1.7)}"`, 'rd1'); road(`class="c4-roads c4-road-in" stroke-width="${f(rw * 0.7)}"`, 'rd2'); } else road(`class="c4-roads c4-road-ink" stroke-width="${f(rw * (st === 'balisage' ? 1 : st === 'pointilles' ? 1.3 : 0.9))}"${st === 'balisage' ? ` stroke-dasharray="${f(R * 0.3)} ${f(R * 0.14)}"` : st === 'pointilles' ? ` stroke-dasharray="0.1 ${f(R * 0.22)}"` : st === 'craie' ? ` stroke-dasharray="${f(R * 0.4)} ${f(R * 0.08)}"` : ''}`, 'rd1');
    skip.delete('houses'); emit('houses', `class="c4-house" stroke-width="${f(R * 0.06)}"`); skip.add('houses');
  }
  emit('water', carto ? `class="c4-eau" stroke-width="${f(S * 0.03)}"` : 'class="ct-wat"');
  emit('waves', `class="ct-wave cv-houle" style="--cv-houle:${f(S * 0.12)}px" stroke-width="${f(S * 0.045)}"`);
  emit('rough', 'class="ct-rough"');
  emit('stairs', `class="ct-stairs" stroke-width="${f(S * 0.06)}"`);
  const gw = f(R * 0.06);
  emit('gfc', `class="ct-g ct-g-fc" stroke-width="${gw}"`);
  for (const g of ['p', 'f', 'h', 'm', 'w', 's']) emit('g' + g, `class="ct-g ct-g-${g}" stroke-width="${gw}"`);
  emit('roads', `class="ct-road" stroke-width="${f(R * 0.13)}" stroke-dasharray="${f(R * 0.32)} ${f(R * 0.12)}"`);
  emit('houses', `class="ct-house" stroke-width="${f(R * 0.05)}"`);
  if (!overlay && (!e || e.trait.ombre)) emit('walls', `class="ct-wall-sh" transform="translate(${f(S * 0.07)} ${f(S * 0.09)})" stroke-width="${f(S * 0.24)}"`, 'wsh');
  const ww = e && !overlay ? e.trait.mur : overlay ? 0.14 : 0.19;
  // 4.0 (cartes-v4-2) : passes du mur selon l'encre (fusain estompé, craie poudreuse et cassée, crayon repassé)
  const mst = e && !overlay ? D.mur : '';
  if (mst === 'fusain') emit('walls', `class="ct-wall c42-fusain" stroke-width="${f(S * ww * 2.8)}"`, 'wf');
  if (mst === 'craie') emit('walls', `class="ct-wall c42-poussiere" stroke-width="${f(S * ww * 2.4)}"`, 'wp');
  emit('walls', `class="ct-wall${mst === 'craie' ? ' c4-craie' : ''}" stroke-width="${f(S * ww)}"`);
  if (mst === 'craie' || mst === 'fusain') emit('walls', `class="ct-wall${mst === 'craie' ? ' c4-craie' : ''}" stroke-opacity=".45" transform="translate(${f(S * 0.04)} ${f(-S * 0.03)})" stroke-width="${f(S * ww * 0.45)}"`, 'w2');
  if (mst === 'crayon') emit('walls', `class="ct-wall" stroke-opacity=".4" transform="translate(${f(S * 0.03)} ${f(S * 0.025)})" stroke-width="${f(S * ww * 0.55)}"`, 'w2');
  emit('doors', `class="ct-door" stroke-width="${f(S * 0.06)}"`);
  c = { geo, bands, cells: m.cells, feat: m.feat, apres: o.apresSol || '', html: parts.join('') };
  LAYERS.delete(k);
  LAYERS.set(k, c);
  if (LAYERS.size > 16) LAYERS.delete(LAYERS.keys().next().value);
  return c.html;
}

// ------------------------------------------------------------ 3.1 (VP8) : textures, relief ombré, murs en volume
/** Sols au choix du MJ (réglage du plateau) ; « auto » : dalles de pierre. Dessins originaux, en motifs SVG. */
export const SOLS = ['pierre', 'bois', 'sable', 'herbe', 'terre'];
const dots = (S, n, seed, w, h) => { let d = ''; for (let k = 0; k < n; k++) { const x = (hh(seed * 97 + k * 13) * w), y = (hh(seed * 89 + k * 31 + 5) * h), r = S * (0.018 + 0.02 * hh(seed + k * 7)); d += `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`; } return d; };
/** Motif d'un sol (tuile carrée) : fond de la couleur du sol, joints et grain à l'encre très légère. */
function motifSol(id, sol, S, base = 'ct-floor') {
  const lw = f(S * 0.035), lw2 = f(S * 0.02);
  if (sol === 'bois') {
    const T = S;
    const d = `M0 0H${f(T)}M0 ${f(T / 4)}H${f(T)}M0 ${f(T / 2)}H${f(T)}M0 ${f((3 * T) / 4)}H${f(T)}M${f(T * 0.3)} 0V${f(T / 4)}M${f(T * 0.8)} ${f(T / 4)}V${f(T / 2)}M${f(T * 0.15)} ${f(T / 2)}V${f((3 * T) / 4)}M${f(T * 0.62)} ${f((3 * T) / 4)}V${f(T)}`;
    const g = `M${f(T * 0.45)} ${f(T * 0.12)}q${f(T * 0.12)} ${f(-T * 0.05)} ${f(T * 0.24)} 0M${f(T * 0.05)} ${f(T * 0.38)}q${f(T * 0.1)} ${f(T * 0.05)} ${f(T * 0.2)} 0M${f(T * 0.36)} ${f(T * 0.62)}q${f(T * 0.14)} ${f(-T * 0.05)} ${f(T * 0.28)} 0M${f(T * 0.7)} ${f(T * 0.88)}q${f(T * 0.1)} ${f(T * 0.04)} ${f(T * 0.2)} 0`;
    return `<pattern id="${id}" width="${f(T)}" height="${f(T)}" patternUnits="userSpaceOnUse"><rect class="${base}" width="${f(T)}" height="${f(T)}"/><path class="cv-tx" stroke-width="${lw}" d="${d}"/><path class="cv-tx" stroke-width="${lw2}" d="${g}"/></pattern>`;
  }
  if (sol === 'sable') {
    const T = S * 0.8;
    return `<pattern id="${id}" width="${f(T)}" height="${f(T)}" patternUnits="userSpaceOnUse"><rect class="${base}" width="${f(T)}" height="${f(T)}"/><path class="cv-txd" d="${dots(S, 9, 3, T, T)}"/><path class="cv-tx" stroke-width="${lw2}" d="M${f(T * 0.1)} ${f(T * 0.7)}q${f(T * 0.2)} ${f(-T * 0.1)} ${f(T * 0.4)} 0t${f(T * 0.4)} 0"/></pattern>`;
  }
  if (sol === 'herbe') {
    const T = S * 0.9;
    let d = '';
    for (const [x, y] of [[0.2, 0.3], [0.7, 0.2], [0.45, 0.72], [0.88, 0.8]]) d += `M${f(T * x - S * 0.06)} ${f(T * y - S * 0.08)}l${f(S * 0.06)} ${f(S * 0.1)}l${f(S * 0.06)} ${f(-S * 0.12)}M${f(T * x)} ${f(T * y + S * 0.02)}v${f(-S * 0.13)}`;
    return `<pattern id="${id}" width="${f(T)}" height="${f(T)}" patternUnits="userSpaceOnUse"><rect class="${base}" width="${f(T)}" height="${f(T)}"/><path class="cv-txg" stroke-width="${lw}" d="${d}"/></pattern>`;
  }
  if (sol === 'terre') {
    const T = S * 1.4;
    return `<pattern id="${id}" width="${f(T)}" height="${f(T)}" patternUnits="userSpaceOnUse"><rect class="${base}" width="${f(T)}" height="${f(T)}"/><path class="cv-txd" d="M${f(T * 0.2)} ${f(T * 0.3)}a${f(T * 0.14)} ${f(T * 0.08)} 0 1 0 ${f(T * 0.28)} 0a${f(T * 0.14)} ${f(T * 0.08)} 0 1 0 ${f(-T * 0.28)} 0M${f(T * 0.55)} ${f(T * 0.75)}a${f(T * 0.12)} ${f(T * 0.07)} 0 1 0 ${f(T * 0.24)} 0a${f(T * 0.12)} ${f(T * 0.07)} 0 1 0 ${f(-T * 0.24)} 0${dots(S, 6, 11, T, T)}"/></pattern>`;
  }
  // pierre : dalles irrégulières sur une tuile de 2 × 2 cases
  const T = S * 2;
  const d = `M0 0H${f(T)}M0 ${f(S * 0.7)}H${f(T)}M0 ${f(S * 1.35)}H${f(T)}`
    + `M${f(S * 0.55)} 0V${f(S * 0.7)}M${f(S * 1.3)} 0V${f(S * 0.7)}M${f(S * 0.2)} ${f(S * 0.7)}V${f(S * 1.35)}M${f(S * 0.95)} ${f(S * 0.7)}V${f(S * 1.35)}M${f(S * 1.7)} ${f(S * 0.7)}V${f(S * 1.35)}M${f(S * 0.6)} ${f(S * 1.35)}V${f(T)}M${f(S * 1.45)} ${f(S * 1.35)}V${f(T)}`;
  return `<pattern id="${id}" width="${f(T)}" height="${f(T)}" patternUnits="userSpaceOnUse"><rect class="${base}" width="${f(T)}" height="${f(T)}"/><path class="cv-tx" stroke-width="${lw}" d="${d}"/><path class="cv-txd" d="${dots(S, 7, 1, T, T)}"/></pattern>`;
}
const OMBRES = new Map();
/** Relief ombré (régions) : deux chemins, mis en cache par carte. */
function reliefHtml(m, key) {
  if (!m.cells || !/[pfhmws]/.test(m.cells)) return '';
  const k = `${key}|${m.kind}|${m.cols}|${m.rows}|${m.cell}`;
  const c = OMBRES.get(k);
  if (c && c.cells === m.cells) return c.html;
  const { clair, ombre } = reliefOmbre(m);
  const a = new Set(clair), b = new Set(ombre);
  const dc = a.size ? cellsPath(m, (i) => a.has(i)) : '', dO = b.size ? cellsPath(m, (i) => b.has(i)) : '';
  const html = `${dc ? `<path class="cv-clair" d="${dc}"/>` : ''}${dO ? `<path class="cv-ombre" d="${dO}"/>` : ''}`;
  OMBRES.delete(k); OMBRES.set(k, { cells: m.cells, html });
  if (OMBRES.size > 8) OMBRES.delete(OMBRES.keys().next().value);
  return html;
}
/**
 * Murs en volume (vue en relief, VP33) : la roche qui borde un passage, recopiée de plus en plus haut ; le décalage suit
 * l'inclinaison et la rotation de la vue par deux variables CSS (--cv-dx, --cv-dy : posées par la scène), sans redessin.
 */
function mursRelief(m) {
  if (m.kind !== 'square' && m.kind !== 'hex') return '';
  const near = new Uint8Array(m.n);
  for (let i = 0; i < m.n; i++) {
    if (m.cells[i] !== SQ.rock) continue;
    for (const j of neighborsOf(m, i, true)) if (isW(m.cells[j])) { near[i] = 1; break; }
  }
  const d = cellsPath(m, (i) => near[i] === 1);
  if (!d) return '';
  const H = m.cell * 0.55;
  const tr = (k) => `transform:translate(calc(var(--cv-dx, 0) * ${f(H * k)}px), calc(var(--cv-dy, 0) * ${f(H * k)}px))`;
  return `<g class="cv-murs3d">${[0.25, 0.5, 0.75].map((k) => `<path class="cv-mur-face" style="${tr(k)}" d="${d}"/>`).join('')}<path class="cv-mur-haut" style="${tr(1)}" stroke-width="${f(m.cell * 0.05)}" d="${d}"/></g>`;
}

// ------------------------------------------------------------ zones (brouillard, sélection)
/**
 * 4.0 (lieux-ville) : contour d'un ensemble de cases carrées (boucles fermées, coins seulement), sans les arêtes
 * intérieures : un trou fait de bandes (cellsPath) laisse voir une couture claire entre deux rangées, très visible sur
 * le dessin serré d'une ville. Même surface que cellsPath, en règle evenodd comme en nonzero (les bords d'un trou
 * tournent à l'envers). Grille d'hexagones : cellsPath.
 */
export function cellsContour(m, test) {
  if (m.kind !== 'square') return cellsPath(m, test);
  const C = m.cols, R = m.rows, V = C + 1;
  const dans = (c, r) => c >= 0 && r >= 0 && c < C && r < R && test(r * C + c);
  // arêtes orientées (la case de l'ensemble à droite, sens des aiguilles d'une montre à l'écran) : sommet → suivants
  const suite = new Map();
  const arete = (a, b) => { const l = suite.get(a); if (l) l.push(b); else suite.set(a, [b]); };
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    if (!test(r * C + c)) continue;
    const p = r * V + c;
    if (!dans(c, r - 1)) arete(p, p + 1);
    if (!dans(c + 1, r)) arete(p + 1, p + 1 + V);
    if (!dans(c, r + 1)) arete(p + 1 + V, p + V);
    if (!dans(c - 1, r)) arete(p + V, p);
  }
  const xy = (v) => `${f(m.ox + (v % V) * m.cell)} ${f(m.oy + Math.floor(v / V) * m.cell)}`;
  const out = [];
  for (const depart of [...suite.keys()].sort((a, b) => a - b)) {
    while (suite.get(depart)?.length) {
      const pts = [depart];
      let v = depart;
      for (let garde = 0; garde < 4 * C * R + 4; garde++) {
        const l = suite.get(v);
        if (!l?.length) break;
        v = l.shift();
        if (v === depart) break;
        pts.push(v);
      }
      // coins seulement (deux arêtes de même direction se suivent : le point du milieu tombe)
      const n = pts.length, coins = [];
      for (let k = 0; k < n; k++) {
        const a = pts[(k + n - 1) % n], b = pts[k], c = pts[(k + 1) % n];
        if (b - a !== c - b) coins.push(b);
      }
      if (coins.length > 2) out.push(`M${coins.map(xy).join('L')}Z`);
    }
  }
  return out.join('');
}

/** Chemin couvrant un ensemble de cases (bandes pour les carrés, polygones pour les hexagones). */
export function cellsPath(m, test) {
  const out = [];
  if (m.kind === 'square') {
    for (let r = 0; r < m.rows; r++) for (let c = 0; c < m.cols;) {
      if (!test(r * m.cols + c)) { c++; continue; }
      let e = c; while (e < m.cols && test(r * m.cols + e)) e++;
      out.push(`M${f(m.ox + c * m.cell)} ${f(m.oy + r * m.cell)}h${f((e - c) * m.cell)}v${f(m.cell)}h${f(-(e - c) * m.cell)}z`);
      c = e;
    }
  } else for (let i = 0; i < m.n; i++) if (test(i)) out.push(polyD(cellCorners(m, i)));
  return out.join('');
}

/** Contour d'un ensemble de cases : seulement les arêtes entre une case de l'ensemble et une case hors de l'ensemble
 *  (une arête partagée par deux cases de l'ensemble est retirée). Sert au bord adouci du brouillard des joueurs :
 *  tracé sur les seules frontières révélé / caché, il ne recouvre ni les murs ni l'intérieur des pièces (QA MJ-03). */
export function cellsBorder(m, test) {
  const edges = new Map();
  const key = (p) => `${Math.round(p[0] * 64)},${Math.round(p[1] * 64)}`;
  for (let i = 0; i < m.n; i++) {
    if (!test(i)) continue;
    const pts = cellCorners(m, i);
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length];
      const ka = key(a), kb = key(b), id = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      if (edges.has(id)) edges.delete(id); else edges.set(id, [a, b]);
    }
  }
  let d = '';
  for (const [a, b] of edges.values()) d += `M${f(a[0])} ${f(a[1])}L${f(b[0])} ${f(b[1])}`;
  return d;
}

/**
 * SVG d'une carte quadrillée. m : modèle décodé (decodeMap). o : {
 *   key (identifiants uniques dans la page), view: 'full' (MJ : brouillard translucide) | 'player' (cases « ? » opaques),
 *   overlay (une image est dessous : pas de fond), gridLines, showGm (étiquettes et symboles « MJ »),
 *   sel, cursor (indices), preview ([c0, r0, c1, r1] : pièce en cours), recent ({ id, cells } : fondu du brouillard),
 *   kc ([x, y] en unités de carte : réticule du clavier), attrs (attributs en plus), style (règles embarquées : export),
 *   doors (4.0 : états en jeu des portes d'un plan, board.doors), vie (4.0, immersion-cartes : (encre, clé) →
 *   { svg, style, cls }, calque fixe de la vie de la carte, _carte-vie.js preparerVie), fogTexte (4.0 premium : false,
 *   brouillard sans les mots « non levé », qu'un cadrage couperait) }
 */
export function mapSvg(m, o = {}) {
  ensureSvgStyle();
  const key = String(o.key || 'm').replace(/[^\w-]/g, '');
  const W = m.width, H = m.height, S = m.cell;
  // 4.0 (cartes-v4) : encre de l'apparence (o.encre, sinon celle de la page) ; dessin de cartographe des souterrains
  const e = o.encre || encreActive();
  const showGm = o.showGm !== false && o.view !== 'player';
  // 4.0 (lieux-batiments) : bâtiment généré (taverne, boutique…) : son propre dessin à la place des cases et du plan simple
  const BT = !o.overlay && estBatiment(m) ? batimentSvg(m, e, { key, view: o.view, showGm, doors: o.doors || null, lang: o.lang }) : null;
  // 4.0 (lieux-ville) : une ville générée (dessin vectoriel enregistré) se dessine en ville, pas en souterrain
  const VL = !BT && !o.overlay && m.ville && m.kind === 'square' && m.cells ? villeSvg(m, e, { key, showGm }) : null;
  const carto = !BT && !VL && !o.overlay && palOf(m) === 'dungeon' && m.cells && /[.+~%>]/.test(m.cells) ? (estGrotte(m) ? 'grotte' : 'donjon') : '';
  const U = carto ? souterrainSvg(m, e, { key, view: o.view, showGm, lang: o.lang, t: o.t }) : null;
  const regionC = !o.overlay && palOf(m) === 'terrain' && m.cells && /[pfhmws]/.test(m.cells);
  // 4.0 (cartes-montagnes) : les noms d'une région sont placés avant le relief (aucun pic sous un nom)
  const villages = [];
  if (regionC && m.feat) for (let i = 0; i < m.n; i++) if (m.cells[i] !== UNKNOWN && (featMask(m.feat[i]) & FEAT.village)) villages.push(cellCenter(m, i));
  const nomsRG = regionC ? placementNoms(m, { showGm, villages }) : null;
  const RG = regionC ? regionSvg(m, e, { key, showGm, noms: nomsRG.boites }) : null;
  const parts = [];
  if (o.style) parts.push(`<style>${o.style}</style>`);
  const pat = `${key}-fp`;
  // 3.1 (VP8) : motifs du sol (choisi par le MJ dans les réglages du plateau : o.sol) et de l'herbe des plaines
  const sol = SOLS.includes(o.sol) ? o.sol : 'pierre';
  const motifs = o.overlay ? '' : motifSol(`${key}-sol`, sol, S) + motifSol(`${key}-herbe`, 'herbe', S, 'ct-t-p');
  // sols des salles : le sol choisi par le MJ, sinon les dalles de l'encre
  const solSalles = U && carto === 'donjon' ? sallesD(m) : '';
  // 4.0 (cartes-v4-2) : sans sol choisi, le sol de l'encre (papier, ardoise, planche ou vélin qui transparaît), puis lavis et quadrillage
  const solMj = o.sol && SOLS.includes(o.sol);
  const apresSol = (solSalles ? `<path class="c4-salle" ${solMj ? `style="fill:url(#${key}-sol)"` : U.solOp < 1 ? `fill-opacity="${U.solOp}"` : ''} d="${solSalles}"/>` : '') + (U && carto === 'donjon' ? U.lavis + U.grille : '');
  parts.push(`<defs><pattern id="${pat}" width="${f(S * 0.45)}" height="${f(S * 0.45)}" patternUnits="userSpaceOnUse" patternTransform="rotate(40)"><path class="ct-fogp${o.view === 'player' ? '' : ' ct-fogp-gm'}" stroke-width="${f(S * 0.04)}" d="M0 0V${f(S * 0.45)}"/></pattern>${motifs}${o.overlay ? '' : papierDefs(key, e, m)}${m.fogOn && o.view === 'player' ? brouillardDefs(key, e, m, { t: o.t, lang: o.lang, texte: o.fogTexte !== false }) : ''}${U ? U.defs : ''}${BT ? BT.defs : ''}${U?.grotte ? `<clipPath id="${key}-c4-clip"><path fill-rule="evenodd" d="${U.clip}"/></clipPath>` : ''}${VL ? VL.defs : ''}</defs>`);
  if (!o.overlay) parts.push(`<rect class="ct-bg" x="0" y="0" width="${f(W)}" height="${f(H)}"/>`, papierDessous(key, e, m));
  if (U) parts.push(U.dessous);
  if (RG) parts.push(RG.fond);
  if (BT) parts.push(BT.dessous, BT.sols, BT.dessus);
  else if (VL) parts.push(VL.fond, VL.dessus);
  else parts.push(baseLayers(m, { ...o, encre: e, carto: RG ? 'region' : carto, apresSol }));
  if (RG) parts.push(RG.dessus);
  if (U?.grotte && m.kind === 'square' && U.grille) parts.push(U.grille);
  else if (U?.grotte && m.kind === 'square' && (e.dessin?.grille || 'lignes') === 'lignes') {
    let d = '';
    for (let c = 1; c < m.cols; c++) d += `M${f(m.ox + c * S)} ${f(m.oy)}V${f(m.oy + m.rows * S)}`;
    for (let r = 1; r < m.rows; r++) d += `M${f(m.ox)} ${f(m.oy + r * S)}H${f(m.ox + m.cols * S)}`;
    parts.push(`<path class="c4-grille" clip-path="url(#${key}-c4-clip)" stroke-width="${f(S * 0.02)}" d="${d}"/>`);
  }
  if (U) parts.push(U.dessus);
  // 4.0 (plans-lieux) : plan du bâtiment (o.doors : portes ouvertes ou fermées en jeu, plateau)
  if (m.plan && !BT) parts.push(planSvg(m, { key, view: o.view, showGm: o.showGm, doors: o.doors || null, overlay: o.overlay, motif: motifSol, encre: e }));
  if (!o.overlay && !RG && !BT && !VL) parts.push(reliefHtml(m, key));
  if (o.relief && !o.overlay && !BT) parts.push(mursRelief(m));
  // 4.0 (cartes-v4-2) : matière du papier par-dessus (régions) et bords brunis ou assombris de la feuille
  if (!o.overlay) parts.push(papierDessus(key, e, m, { region: !!RG || !!VL }));
  // 4.0 (immersion-cartes) : vie de la carte (nuit, fenêtres et lanternes allumées, soleil, météo fixe : _carte-vie.js),
  // sous les symboles, les noms, le brouillard et le cadre
  const VIE = typeof o.vie === 'function' && !o.overlay ? o.vie(e, key) : null;
  if (VIE?.svg) parts.push(VIE.svg);
  // symboles et étiquettes
  let numIds = null;
  const surBrouillard = !!m.fogOn && o.view === 'player' && !!m.rev;
  const nomRevele = (l) => { const ci = cellAt(m, l.x, l.y); return ci >= 0 && m.rev[ci] === 'r'; };
  const apresBrouillard = [];
  if (VL) {
    parts.push(symbolesSvg(m, e, { showGm }));
    parts.push(VL.etiquettes);
    numIds = VL.ids;
  } else if (RG) {
    parts.push(symbolesSvg(m, e, { showGm }));
    // 4.0 (premium-finitions) : vue des joueurs sous brouillard : les noms des cases révélées passent par-dessus le
    // brouillard (son bord doux et le « non levé » de l'encre topo ne couvrent jamais un nom), les autres restent dessous
    if (surBrouillard) {
      parts.push(etiquettesRegion(m, e, { showGm, villages, place: nomsRG, garder: (l) => !nomRevele(l) }));
      apresBrouillard.push(etiquettesRegion(m, e, { showGm, villages, place: nomsRG, garder: nomRevele }));
    } else parts.push(etiquettesRegion(m, e, { showGm, villages, place: nomsRG }));
    numIds = new Set((m.labels || []).map((l) => l.id));
  } else if (U) {
    parts.push(symbolesSvg(m, e, { showGm }));
    const nums = numerosSvg(m, e, { showGm });
    parts.push(nums.svg);
    numIds = nums.ids;
  } else {
    if (BT) numIds = BT.ids;
    const sz = S * 0.84, sc = sz / 24;
    for (const s of m.symbols || []) {
      if (!SYM_PATHS[s.s] || !(s.i >= 0 && s.i < m.n) || m.cells[s.i] === UNKNOWN || (s.gm && !showGm)) continue;
      const [x, y] = cellCenter(m, s.i);
      parts.push(`<path class="ct-sym${s.gm ? ' gm' : ''}" transform="translate(${f(x - sz / 2)} ${f(y - sz / 2)}) scale(${(Math.round(sc * 1000) / 1000)})" stroke-width="2" d="${SYM_PATHS[s.s]}"/>`);
    }
  }
  const LS = { 1: 0.55, 2: 0.85, 3: 1.25 };
  for (const l of m.labels || []) {
    if ((l.gm && !showGm) || numIds?.has(l.id)) continue;
    const ci = cellAt(m, l.x, l.y);
    if (ci >= 0 && m.cells[ci] === UNKNOWN) continue;
    const fs = S * (LS[l.size] || LS[2]);
    (surBrouillard && nomRevele(l) ? apresBrouillard : parts).push(`<text class="ct-label${l.gm ? ' gm' : ''}" x="${f(l.x)}" y="${f(l.y)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.22)}">${escX(l.text)}</text>`);
  }
  // 4.0 (cartes-v4) : échelle graphique dans la carte (juste à tout zoom), sauf aperçu réduit ou image dessous
  if (!o.overlay && o.echelle !== false) parts.push(echelleSvg(m, e, { t: o.t, lang: o.lang, milles: o.milles }));
  // brouillard
  if (m.fogOn) {
    if (o.view === 'player') {
      // tout est brouillard (bords compris), sauf les cases révélées (trous, règle evenodd)
      const shown = (i) => m.cells[i] !== UNKNOWN && m.rev[i] === 'r';
      // 4.0 (lieux-ville) : la ville révélée se découpe d'un seul contour (aucune couture entre les rangées)
      const d = `M0 0H${f(W)}V${f(H)}H0Z${VL ? cellsContour(m, shown) : cellsPath(m, shown)}`;
      // remplissage sans trait (sinon un trait par bande de cases recouvre les murs), puis bord adouci sur la seule frontière
      const edge = cellsBorder(m, shown);
      // 3.1 (VP8) : volutes le long du bord (du brouillard en plus, jamais en moins : rien ne se voit dessous)
      // 4.0 (cartes-v4-2) : matière du brouillard propre à l'encre (feuille non levée, ardoise effacée, papier crayonné,
      // vélin pâli ; hachures gravées sinon) et bord doux (trois passes de plus en plus larges et légères)
      const motifFog = styleBrouillard(e) === 'hachures' ? pat : `${key}-c42-fog`;
      parts.push(`<path class="ct-fog" fill-rule="evenodd" stroke="none" d="${d}"/><path fill="url(#${motifFog})" fill-rule="evenodd" d="${d}"/>${edge ? `${bordDoux(edge, S)}<path class="cv-volute" stroke-width="${f(S * 0.46)}" stroke-dasharray="0 ${f(S * 0.62)}" style="--cv-vol:${f(S * 0.62 * 4)}px" d="${edge}"/>` : ''}`);
      // 4.0 (lieux-batiments) : murs et portes d'un bâtiment au bord du brouillard, redessinés par-dessus son bord doux
      if (BT?.brume) parts.push(BT.brume);
    } else {
      const d = cellsPath(m, (i) => m.rev[i] !== 'r');
      if (d) parts.push(`<path class="ct-fog-gm" d="${d}"/><path fill="url(#${pat})" d="${d}"/>`);
    }
    if (o.recent?.cells?.length) {
      const set = new Set(o.recent.cells);
      const d = cellsPath(m, (i) => set.has(i));
      if (d) parts.push(`<path class="ct-fog ct-fade" data-key="fade-${escX(o.recent.id)}" stroke-width="${f(S * 0.34)}" d="${d}"/>`);
    }
  }
  if (apresBrouillard.length) parts.push(...apresBrouillard);
  // 4.0 (cartes-v4-2) : cadre de la feuille (au bord de la carte, par-dessus le brouillard)
  if (!o.overlay && o.cadre !== false) parts.push(bordureSvg(key, e, m));
  if (o.preview) {
    const [c0, r0, c1, r1] = o.preview;
    if (m.kind === 'square') parts.push(`<rect class="ct-prev" stroke-width="${f(S * 0.08)}" x="${f(m.ox + Math.min(c0, c1) * S)}" y="${f(m.oy + Math.min(r0, r1) * S)}" width="${f((Math.abs(c1 - c0) + 1) * S)}" height="${f((Math.abs(r1 - r0) + 1) * S)}"/>`);
    else {
      // hexagones : les cases du rectangle (colonnes et lignes)
      const xa = Math.min(c0, c1), xb = Math.max(c0, c1), ya = Math.min(r0, r1), yb = Math.max(r0, r1);
      const d = cellsPath(m, (i) => { const c = i % m.cols, r = (i - c) / m.cols; return c >= xa && c <= xb && r >= ya && r <= yb; });
      if (d) parts.push(`<path class="ct-prev" stroke-width="${f(S * 0.06)}" d="${d}"/>`);
    }
  }
  // élément sélectionné (éditeur) : cases encadrées, ou boîte d'une étiquette
  if (o.pick) {
    if (o.pick.box) { const b = o.pick.box; parts.push(`<rect class="ct-pick" data-key="pick" stroke-width="${f(S * 0.09)}" x="${f(b.x)}" y="${f(b.y)}" width="${f(b.w)}" height="${f(b.h)}" rx="${f(S * 0.15)}"/>`); }
    if (o.pick.cells?.length) {
      const set = new Set(o.pick.cells);
      const d = o.pick.cells.length > 1 ? cellsBorder(m, (i) => set.has(i)) : polyD(cellCorners(m, o.pick.cells[0]));
      if (o.pick.cells.length > 1) parts.push(`<path class="ct-pickf" d="${cellsPath(m, (i) => set.has(i))}"/>`);
      if (d) parts.push(`<path class="ct-pick" data-key="pickc" stroke-width="${f(S * 0.11)}" d="${d}"/>`);
    }
  }
  if (o.sel != null && o.sel >= 0 && o.sel < m.n) parts.push(`<path class="ct-sel" stroke-width="${f(S * 0.14)}" d="${polyD(cellCorners(m, o.sel))}"/>`);
  if (o.cursor != null && o.cursor >= 0 && o.cursor < m.n) parts.push(`<path class="ct-cur" stroke-width="${f(S * 0.1)}" d="${polyD(cellCorners(m, o.cursor))}"/>`);
  if (o.kc) parts.push(kcMark(o.kc[0], o.kc[1], Math.max(S, Math.min(W, H) / 30)));
  // variables de l'encre en style de l'élément (un style déjà donné dans o.attrs y est ajouté)
  let attrs = o.attrs || 'aria-hidden="true" focusable="false"';
  let style = varsEncre(e) + (VL ? ';' + varsVille(e) : '') + (VIE?.style ? ';' + VIE.style : '');
  attrs = attrs.replace(/\sstyle="([^"]*)"/, (_, st) => { style += ';' + st; return ''; });
  return `<svg class="ct-svg${m.kind === 'hex' ? ' ct-hex' : ' ct-sq'}${o.overlay ? ' ct-ovl' : ''}${o.cls ? ' ' + o.cls : ''}${VIE?.cls ? ' ' + VIE.cls : ''}" data-encre="${e.cle}" style="${style}" viewBox="0 0 ${f(W)} ${f(H)}" preserveAspectRatio="none" ${attrs}>${parts.join('')}</svg>`;
}
/** Réticule (placement au clavier d'un repère sur n'importe quelle carte). */
export function kcMark(x, y, s) {
  return `<path class="ct-kc" stroke-width="${f(s * 0.12)}" d="M${f(x - s)} ${f(y)}h${f(s * 0.6)}M${f(x + s * 0.4)} ${f(y)}h${f(s * 0.6)}M${f(x)} ${f(y - s)}v${f(s * 0.6)}M${f(x)} ${f(y + s * 0.4)}v${f(s * 0.6)}M${f(x - s * 0.25)} ${f(y)}a${f(s * 0.25)} ${f(s * 0.25)} 0 1 0 ${f(s * 0.5)} 0a${f(s * 0.25)} ${f(s * 0.25)} 0 1 0 ${f(-s * 0.5)} 0"/>`;
}

// ------------------------------------------------------------ modèle mis en cache
const cache = new Map(); // clé (id + version ou chaînes) → modèle
/** Modèle décodé d'une entrée carte (mis en cache), ou null (carte sans grille ou illisible). */
export function modelOf(entry) {
  const d = entry?.data;
  if (!hasGrid(d)) return null;
  const k = `${entry.id}|${entry.version}|${d.grid.cells?.length}|${d.fog?.rev?.length}|${entry.updatedAt}`;
  if (cache.has(k)) return cache.get(k);
  let m = null;
  try { m = decodeMap(d); } catch { m = null; }
  if (cache.size > 12) cache.delete(cache.keys().next().value);
  cache.set(k, m);
  return m;
}

/** Résumé chiffré pour les lecteurs d'écran et la légende : { total, shown, byTerrain: { code: n } }. */
export function mapStats(m, view) {
  const by = {};
  let shown = 0;
  for (let i = 0; i < m.n; i++) {
    const ch = m.cells[i];
    const vis = view === 'player' ? ch !== UNKNOWN && (!m.fogOn || m.rev[i] === 'r') : true;
    if (!vis) continue;
    if (!m.fogOn || m.rev[i] === 'r') shown++;
    by[ch] = (by[ch] || 0) + 1;
  }
  return { total: m.n, shown, byTerrain: by };
}

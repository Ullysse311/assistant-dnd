/* Cartes (chantier D) : rendu SVG « dessiné à la plume » d'une carte quadrillée (donjon, grotte, région en hexagones,
   grille posée sur une image), brouillard compris. Une poignée d'éléments quelle que soit la taille (chaque couche est
   UN chemin) : léger au téléphone. Couleurs : variables --ct-* (styles/cartes.css) dérivées du thème, donc justes dans
   les 18 thèmes, en sombre et sous l'ambiance de nuit. Les règles de classes vivent ici (une seule source) : injectées
   une fois dans la page, et recopiées avec les couleurs résolues dans l'export PNG. Dessins de symboles originaux. */
import { SQ, HEX, FEAT, UNKNOWN, isWalk, cellCenter, cellCorners, featMask, cellAt, decodeMap, hasGrid } from '../../../shared/mapdata.js';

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
.ct-label{fill:var(--ct-ink);stroke:var(--ct-paper);paint-order:stroke;stroke-linejoin:round;font-family:var(--font-title, Georgia, serif);font-weight:700;text-anchor:middle;dominant-baseline:middle}
.ct-label.gm{fill:var(--ct-gm);font-style:italic}
.ct-fog{fill:var(--ct-fog);stroke:var(--ct-fog);stroke-linejoin:round}
.ct-fog-edge{stroke:var(--ct-fog);stroke-linecap:round;stroke-linejoin:round}
.ct-fogp{fill:none;stroke:var(--ct-fogline)}
.ct-fog-gm{fill:var(--ct-fog);fill-opacity:.5}
.ct-fogp-gm{stroke:var(--ct-fogline);stroke-opacity:.8}
.ct-sel{fill:none;stroke:var(--ct-sel);stroke-linejoin:round}
.ct-cur{fill:none;stroke:var(--ct-sel);stroke-dasharray:4 3}
.ct-prev{fill:var(--ct-sel);fill-opacity:.18;stroke:var(--ct-sel);stroke-dasharray:5 4}
.ct-kc{fill:none;stroke:var(--ct-sel);stroke-linecap:round}
`;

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
function wobbleLine(x0, y0, x1, y1, S, seed, out) {
  // segment découpé en morceaux d'au plus ~2 cases, points intermédiaires décalés de quelques % de case
  const len = Math.hypot(x1 - x0, y1 - y0);
  const parts = Math.max(1, Math.round(len / (S * 2)));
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

/** Couches d'une bande de lignes [r0, r1) d'une carte carrée : chaînes de chemin par couche. */
function squareBand(m, r0, r1) {
  const { cols, rows, cell: S, ox, oy, cells } = m;
  const at = (c, r) => (c < 0 || r < 0 || c >= cols || r >= rows ? null : cells[r * cols + c]);
  const walkAt = (c, r) => { const ch = at(c, r); return ch != null && isWalk(ch); };
  const solidAt = (c, r) => { const ch = at(c, r); return ch === null || ch === SQ.rock; };
  const X = (c) => ox + c * S, Y = (r) => oy + r * S;
  const floor = [], water = [], waves = [], rough = [], doors = [], stairs = [], hatch = [], rockt = [], grid = [], walls = [];
  // sols et eau : une bande par suite de cases d'une ligne
  for (let r = r0; r < r1; r++) {
    for (let c = 0; c < cols;) {
      if (!walkAt(c, r)) { c++; continue; }
      let e = c; while (e < cols && walkAt(e, r)) e++;
      floor.push(`M${f(X(c))} ${f(Y(r))}h${f((e - c) * S)}v${f(S)}h${f(-(e - c) * S)}z`);
      c = e;
    }
    for (let c = 0; c < cols;) {
      if (at(c, r) !== SQ.water) { c++; continue; }
      let e = c; while (e < cols && at(e, r) === SQ.water) e++;
      water.push(`M${f(X(c))} ${f(Y(r))}h${f((e - c) * S)}v${f(S)}h${f(-(e - c) * S)}z`);
      c = e;
    }
  }
  for (let r = r0; r < r1; r++) for (let c = 0; c < cols; c++) {
    const i = r * cols + c, ch = cells[i];
    const cx = X(c) + S / 2, cy = Y(r) + S / 2;
    if (ch === SQ.water && (c + r) % 2 === 0) waves.push(`M${f(cx - S * 0.3)} ${f(cy + jit(i, 1) * S * 0.1)}q${f(S * 0.075)} ${f(-S * 0.1)} ${f(S * 0.15)} 0t${f(S * 0.15)} 0t${f(S * 0.15)} 0`);
    else if (ch === SQ.rough) {
      for (let k = 0; k < 3; k++) { const px = cx + jit(i, k) * S * 0.28, py = cy + jit(i, k + 5) * S * 0.28, rr = S * (0.05 + 0.03 * (jit(i, k + 9) + 1)); rough.push(`M${f(px - rr)} ${f(py)}a${f(rr)} ${f(rr)} 0 1 0 ${f(2 * rr)} 0a${f(rr)} ${f(rr)} 0 1 0 ${f(-2 * rr)} 0`); }
    } else if (ch === SQ.door) {
      const horiz = solidAt(c - 1, r) && solidAt(c + 1, r);
      const w = S * 0.72, h = S * 0.26;
      doors.push(horiz ? `M${f(cx - w / 2)} ${f(cy - h / 2)}h${f(w)}v${f(h)}h${f(-w)}z` : `M${f(cx - h / 2)} ${f(cy - w / 2)}h${f(h)}v${f(w)}h${f(-h)}z`);
    } else if (ch === SQ.stairs) {
      for (let k = 0; k < 5; k++) { const y = Y(r) + S * (0.18 + k * 0.16), half = S * (0.36 - k * 0.04); stairs.push(`M${f(cx - half)} ${f(y)}h${f(2 * half)}`); }
    } else if (ch === SQ.rock) {
      // hachures : seulement la roche qui borde un passage (style « plan de donjon » dessiné)
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1 && !near; dx++) if ((dx || dy) && walkAt(c + dx, r + dy)) near = true;
      if (!near) continue;
      rockt.push(`M${f(X(c))} ${f(Y(r))}h${f(S)}v${f(S)}h${f(-S)}z`);
      const dirs = HATCH_DIRS[Math.floor(hh(i * 31 + 7) * 4)];
      const L = S * 0.36;
      for (let k = -1; k <= 1; k++) {
        const px = cx + -dirs[1] * k * S * 0.24 + jit(i, k + 20) * S * 0.04, py = cy + dirs[0] * k * S * 0.24 + jit(i, k + 30) * S * 0.04;
        const l = L * (k ? 0.75 : 1);
        hatch.push(`M${f(px - dirs[0] * l)} ${f(py - dirs[1] * l)}l${f(dirs[0] * 2 * l)} ${f(dirs[1] * 2 * l)}`);
      }
    }
  }
  // murs (bord passage / roche) et lignes de la grille (entre deux passages), regroupés en traits continus
  const wallKind = (a, b) => {
    // a, b : caractères des deux côtés (null hors carte). 1 = mur, 2 = ligne de grille, 0 = rien
    const wa = a != null && isWalk(a), wb = b != null && isWalk(b);
    if (wa && wb) return 2;
    if (wa === wb) return 0;
    const other = wa ? b : a;
    if (other === UNKNOWN || other === SQ.empty) return 0;
    return 1;
  };
  for (let r = r0; r < (r1 === rows ? rows + 1 : r1); r++) {
    for (const kind of [1, 2]) {
      for (let c = 0; c < cols;) {
        if (wallKind(at(c, r - 1), at(c, r)) !== kind) { c++; continue; }
        let e = c; while (e < cols && wallKind(at(e, r - 1), at(e, r)) === kind) e++;
        if (kind === 1) wobbleLine(X(c), Y(r), X(e), Y(r), S, r * 1000 + c, walls); else grid.push(`M${f(X(c))} ${f(Y(r))}H${f(X(e))}`);
        c = e;
      }
    }
  }
  for (let c = 0; c <= cols; c++) {
    for (const kind of [1, 2]) {
      for (let r = r0; r < r1;) {
        if (wallKind(at(c - 1, r), at(c, r)) !== kind) { r++; continue; }
        let e = r; while (e < r1 && wallKind(at(c - 1, e), at(c, e)) === kind) e++;
        if (kind === 1) wobbleLine(X(c), Y(r), X(c), Y(e), S, 7777777 + c * 1000 + r, walls); else grid.push(`M${f(X(c))} ${f(Y(r))}V${f(Y(e))}`);
        r = e;
      }
    }
  }
  return { rockt: rockt.join(''), hatch: hatch.join(''), floor: floor.join(''), grid: grid.join(''), water: water.join(''), waves: waves.join(''), rough: rough.join(''), stairs: stairs.join(''), walls: walls.join(''), doors: doors.join('') };
}
const HATCH_DIRS = [[1, 0], [0.71, 0.71], [0, 1], [0.71, -0.71]];
const SQ_LAYERS = [['rockt', 'ct-rockt', 0], ['hatch', 'ct-hatch', 0.05], ['floor', 'ct-floor', 0], ['grid', 'ct-gridl', 0.03], ['water', 'ct-wat', 0], ['waves', 'ct-wave', 0.045], ['rough', 'ct-rough', 0], ['stairs', 'ct-stairs', 0.06], ['walls', 'ct-wall', 0.14], ['doors', 'ct-door', 0.06]];

// ------------------------------------------------------------ couches : hexagones
const polyD = (pts) => { let d = `M${f(pts[0][0])} ${f(pts[0][1])}`; for (let k = 1; k < pts.length; k++) d += `l${f(pts[k][0] - pts[k - 1][0])} ${f(pts[k][1] - pts[k - 1][1])}`; return d + 'z'; };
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
/** Couches d'une bande de lignes [r0, r1) d'une carte en hexagones. */
function hexBand(m, r0, r1) {
  const { cols, n, cell: R, cells, feat } = m;
  const fills = {};
  const gl = { p: [], f: [], fc: [], h: [], m: [], w: [], s: [] };
  const roads = [], houses = [];
  const hasFeat = feat && feat.length === n;
  for (let i = r0 * cols; i < r1 * cols; i++) {
    const ch = cells[i];
    if (ch === UNKNOWN) continue;
    (fills[ch] ||= []).push(polyD(cellCorners(m, i)));
    const [x, y] = cellCenter(m, i);
    glyph(ch, x, y, R, i, gl);
    // routes : du centre d'un hexagone au centre de chaque voisin routier (un seul trait par paire)
    const mask = hasFeat ? featMask(feat[i]) : 0;
    if (!mask) continue;
    if (mask & FEAT.road) {
      let linked = false;
      for (const j of neighborsOf(m, i)) {
        if (!(featMask(feat[j]) & FEAT.road)) continue;
        linked = true;
        if (j < i) continue;
        const [x2, y2] = cellCenter(m, j);
        const mx = (x + x2) / 2 + jit(i * 7 + j, 1) * R * 0.12, my = (y + y2) / 2 + jit(i * 7 + j, 2) * R * 0.12;
        roads.push(`M${f(x)} ${f(y)}Q${f(mx)} ${f(my)} ${f(x2)} ${f(y2)}`);
      }
      if (!linked) roads.push(`M${f(x - R * 0.3)} ${f(y)}h${f(R * 0.6)}`);
    }
    if (mask & FEAT.village) {
      const hs = R * 0.26;
      for (const [dx, dy, sc] of [[-0.18, 0.05, 1], [0.2, -0.08, 0.8]]) {
        const hx = x + dx * R, hy = y + dy * R, w = hs * sc;
        houses.push(`M${f(hx - w)} ${f(hy + w)}v${f(-w * 1.1)}l${f(w)} ${f(-w)}l${f(w)} ${f(w)}v${f(w * 1.1)}z`);
      }
    }
  }
  const out = { roads: roads.join(''), houses: houses.join('') };
  for (const code of HEX_CODES_ALL) out['t' + code] = (fills[code] || []).join('');
  for (const k of Object.keys(gl)) out['g' + k] = gl[k].join('');
  return out;
}
const HEX_CODES_ALL = ['_', 'p', 'f', 'h', 'm', 'w', 's'];
function neighborsOf(m, i) {
  const c = i % m.cols, r = (i - c) / m.cols;
  const D = m.orient === 'flat' ? [[[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [0, 1]], [[1, 1], [1, 0], [0, -1], [-1, 0], [-1, 1], [0, 1]]][c & 1]
    : [[[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]], [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]]][r & 1];
  const out = [];
  for (const [dc, dr] of D) { const cc = c + dc, rr = r + dr; if (cc >= 0 && rr >= 0 && cc < m.cols && rr < m.rows) out.push(rr * m.cols + cc); }
  return out;
}

const BAND = 6; // lignes par bande : un coup de pinceau ne recalcule qu'une à trois bandes
const LAYERS = new Map(); // clé de rendu → { géométrie, bandes: [{ sig, layers }] }
/** Couches du terrain, recalculées par bandes de lignes (seules les bandes dont les cases ont changé). */
function baseLayers(m, o) {
  const k = `${o.key}|${o.overlay ? 1 : 0}|${o.gridLines === false ? 0 : 1}`;
  const geo = `${m.kind}|${m.cols}|${m.rows}|${m.cell}|${m.ox}|${m.oy}|${m.orient}`;
  let c = LAYERS.get(k);
  if (c && c.cells === m.cells && c.feat === m.feat && c.geo === geo) return c.html;
  if (!c || c.geo !== geo) c = { geo, bands: [] };
  const nb = Math.ceil(m.rows / BAND);
  const bands = [];
  for (let b = 0; b < nb; b++) {
    const r0 = b * BAND, r1 = Math.min(m.rows, r0 + BAND);
    const a = Math.max(0, r0 - 1) * m.cols, z = Math.min(m.rows, r1 + 1) * m.cols;
    const sig = m.cells.slice(a, z) + (m.feat ? '|' + m.feat.slice(a, z) : '');
    const old = c.bands[b];
    bands.push(old && old.sig === sig ? old : { sig, layers: m.kind === 'square' ? squareBand(m, r0, r1) : hexBand(m, r0, r1) });
  }
  // un chemin par couche ET par bande (clé stable) : un coup de pinceau ne change que les chemins de sa bande,
  // le navigateur ne relit et ne redessine que ceux-là
  const parts = [];
  const emit = (name, attrs) => bands.forEach((x, b) => { const d = x.layers[name]; if (d) parts.push(`<path data-key="${name}${b}" ${attrs} d="${d}"/>`); });
  if (m.kind === 'square') {
    const S = m.cell;
    for (const [name, cls, w] of SQ_LAYERS) emit(name, `class="${cls}"${w ? ` stroke-width="${f(S * w)}"` : ''}`);
  } else {
    const R = m.cell, overlay = !!o.overlay;
    // contours portés par les chemins de terrain eux-mêmes (une seule géométrie par hexagone)
    const outline = !overlay || o.gridLines !== false;
    const lw = f(R * (overlay ? 0.035 : 0.045));
    for (const code of HEX_CODES_ALL) emit('t' + code, `class="ct-t-${code}${outline ? ' ct-hexl' : ''}"${outline ? ` stroke-width="${lw}"` : ''}`);
    const gw = f(R * 0.06);
    emit('gfc', `class="ct-g ct-g-fc" stroke-width="${gw}"`);
    for (const g of ['p', 'f', 'h', 'm', 'w', 's']) emit('g' + g, `class="ct-g ct-g-${g}" stroke-width="${gw}"`);
    emit('roads', `class="ct-road" stroke-width="${f(R * 0.13)}" stroke-dasharray="${f(R * 0.32)} ${f(R * 0.12)}"`);
    emit('houses', `class="ct-house" stroke-width="${f(R * 0.05)}"`);
  }
  c = { geo, bands, cells: m.cells, feat: m.feat, html: parts.join('') };
  LAYERS.delete(k);
  LAYERS.set(k, c);
  if (LAYERS.size > 16) LAYERS.delete(LAYERS.keys().next().value);
  return c.html;
}

// ------------------------------------------------------------ zones (brouillard, sélection)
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
 *   kc ([x, y] en unités de carte : réticule du clavier), attrs (attributs en plus), style (règles embarquées : export) }
 */
export function mapSvg(m, o = {}) {
  ensureSvgStyle();
  const key = String(o.key || 'm').replace(/[^\w-]/g, '');
  const W = m.width, H = m.height, S = m.cell;
  const parts = [];
  if (o.style) parts.push(`<style>${o.style}</style>`);
  const pat = `${key}-fp`;
  parts.push(`<defs><pattern id="${pat}" width="${f(S * 0.45)}" height="${f(S * 0.45)}" patternUnits="userSpaceOnUse" patternTransform="rotate(40)"><path class="ct-fogp${o.view === 'player' ? '' : ' ct-fogp-gm'}" stroke-width="${f(S * 0.04)}" d="M0 0V${f(S * 0.45)}"/></pattern></defs>`);
  if (!o.overlay) parts.push(`<rect class="ct-bg" x="0" y="0" width="${f(W)}" height="${f(H)}"/>`);
  parts.push(baseLayers(m, o));
  // symboles et étiquettes
  const showGm = o.showGm !== false && o.view !== 'player';
  const sz = S * 0.84, sc = sz / 24;
  for (const s of m.symbols || []) {
    if (!SYM_PATHS[s.s] || !(s.i >= 0 && s.i < m.n) || m.cells[s.i] === UNKNOWN || (s.gm && !showGm)) continue;
    const [x, y] = cellCenter(m, s.i);
    parts.push(`<path class="ct-sym${s.gm ? ' gm' : ''}" transform="translate(${f(x - sz / 2)} ${f(y - sz / 2)}) scale(${(Math.round(sc * 1000) / 1000)})" stroke-width="2" d="${SYM_PATHS[s.s]}"/>`);
  }
  const LS = { 1: 0.55, 2: 0.85, 3: 1.25 };
  for (const l of m.labels || []) {
    if (l.gm && !showGm) continue;
    const ci = cellAt(m, l.x, l.y);
    if (ci >= 0 && m.cells[ci] === UNKNOWN) continue;
    const fs = S * (LS[l.size] || LS[2]);
    parts.push(`<text class="ct-label${l.gm ? ' gm' : ''}" x="${f(l.x)}" y="${f(l.y)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.22)}">${escX(l.text)}</text>`);
  }
  // brouillard
  if (m.fogOn) {
    if (o.view === 'player') {
      // tout est brouillard (bords compris), sauf les cases révélées (trous, règle evenodd)
      const shown = (i) => m.cells[i] !== UNKNOWN && m.rev[i] === 'r';
      const d = `M0 0H${f(W)}V${f(H)}H0Z${cellsPath(m, shown)}`;
      // remplissage sans trait (sinon un trait par bande de cases recouvre les murs), puis bord adouci sur la seule frontière
      const edge = cellsBorder(m, shown);
      parts.push(`<path class="ct-fog" fill-rule="evenodd" stroke="none" d="${d}"/><path fill="url(#${pat})" fill-rule="evenodd" d="${d}"/>${edge ? `<path class="ct-fog-edge" fill="none" stroke-width="${f(S * 0.34)}" d="${edge}"/>` : ''}`);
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
  if (o.preview) {
    const [c0, r0, c1, r1] = o.preview;
    if (m.kind === 'square') parts.push(`<rect class="ct-prev" stroke-width="${f(S * 0.08)}" x="${f(m.ox + Math.min(c0, c1) * S)}" y="${f(m.oy + Math.min(r0, r1) * S)}" width="${f((Math.abs(c1 - c0) + 1) * S)}" height="${f((Math.abs(r1 - r0) + 1) * S)}"/>`);
  }
  if (o.sel != null && o.sel >= 0 && o.sel < m.n) parts.push(`<path class="ct-sel" stroke-width="${f(S * 0.14)}" d="${polyD(cellCorners(m, o.sel))}"/>`);
  if (o.cursor != null && o.cursor >= 0 && o.cursor < m.n) parts.push(`<path class="ct-cur" stroke-width="${f(S * 0.1)}" d="${polyD(cellCorners(m, o.cursor))}"/>`);
  if (o.kc) parts.push(kcMark(o.kc[0], o.kc[1], Math.max(S, Math.min(W, H) / 30)));
  return `<svg class="ct-svg${m.kind === 'hex' ? ' ct-hex' : ' ct-sq'}${o.overlay ? ' ct-ovl' : ''}${o.cls ? ' ' + o.cls : ''}" viewBox="0 0 ${f(W)} ${f(H)}" preserveAspectRatio="none" ${o.attrs || 'aria-hidden="true" focusable="false"'}>${parts.join('')}</svg>`;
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

/* 4.0 (poids-2) : partie légère des cartes, sans le moteur de dessin (_carte-render.js la réexporte) : modèle décodé
   d'une entrée carte mis en cache, résumé chiffré, symboles, sols du plateau, chemins d'un ensemble de cases (brouillard,
   sélection). Petit et pur : le module « Carte » du tableau de bord (noyau) connaît les proportions de la carte avant que
   le moteur, chargé à la demande (_carte-moteur-pont.js), ne soit arrivé (son cadre ne saute pas) ; le plateau, le voile
   et la vie des cartes s'en servent sans tirer le moteur. */
import { decodeMap, hasGrid, cellCorners, UNKNOWN } from '../../../shared/mapdata.js';

const f = (v) => String(Math.round(v * 10) / 10); // même arrondi que le moteur (_carte-render.js)
/** Chemin fermé d'un polygone (coordonnées relatives, une décimale). */
export const polyD = (pts) => { let d = `M${f(pts[0][0])} ${f(pts[0][1])}`; for (let k = 1; k < pts.length; k++) d += `l${f(pts[k][0] - pts[k - 1][0])} ${f(pts[k][1] - pts[k - 1][1])}`; return d + 'z'; };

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

// ------------------------------------------------------------ 3.1 (VP8) : sols du plateau
export const SOLS = ['pierre', 'bois', 'sable', 'herbe', 'terre'];

// ------------------------------------------------------------ zones (brouillard, sélection)
/**
 * 4.0 (lieux-ville) : contour d'un ensemble de cases carrées (boucles fermées, coins seulement), sans les arêtes
 * intérieures : un trou fait de bandes (cellsPath) laisse voir une couture claire entre deux rangées, très visible sur
 * le dessin serré d'une ville. Même surface que cellsPath, en règle evenodd comme en nonzero (les bords d'un trou
 * tournent à l'envers). Grille d'hexagones : cellsPath.
 */
export function cellsContour(m, test) {
  if (m.kind !== 'square') return contourPolygones(m, test);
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

/**
 * 4.0 (finitions-3) : contour d'un ensemble de cases quelconques (hexagones) : les arêtes communes à deux cases de
 * l'ensemble s'annulent, les autres s'enchaînent en boucles fermées (même surface que cellsPath, sans couture).
 */
function contourPolygones(m, test) {
  const cle = (p) => `${Math.round(p[0] * 64)},${Math.round(p[1] * 64)}`;
  const aretes = new Map(); // « a|b » → [a, b, pa, pb] (orientées comme le polygone de la case)
  for (let i = 0; i < m.n; i++) {
    if (!test(i)) continue;
    const pts = cellCorners(m, i);
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length], ka = cle(a), kb = cle(b);
      if (aretes.has(`${kb}|${ka}`)) aretes.delete(`${kb}|${ka}`); else aretes.set(`${ka}|${kb}`, [ka, kb, a, b]);
    }
  }
  const suite = new Map();
  for (const [ka, kb, a, b] of aretes.values()) { const l = suite.get(ka); const e = { kb, a, b }; if (l) l.push(e); else suite.set(ka, [e]); }
  const out = [];
  for (const depart of suite.keys()) {
    while (suite.get(depart)?.length) {
      const pts = [];
      let k = depart;
      for (let garde = 0; garde <= aretes.size; garde++) {
        const e = suite.get(k)?.shift();
        if (!e) break;
        pts.push(e.a);
        k = e.kb;
        if (k === depart) break;
      }
      if (pts.length > 2) out.push(`M${pts.map((q) => `${f(q[0])} ${f(q[1])}`).join('L')}Z`); // absolu : aucun écart cumulé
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

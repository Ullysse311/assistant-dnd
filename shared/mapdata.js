/* Cartes (chantier D) : format des données d'une carte quadrillée, codec RLE, géométrie (cases carrées et hexagones),
   validation à l'écriture et PROJECTION du brouillard (ce qu'un joueur a le droit de recevoir).
   Partagé par le serveur (services/cartes.js : filtrage avant tout envoi) et le client (rendu, « voir comme les joueurs »).

   map.data (champs nouveaux, tous facultatifs ; une carte 1.x { image, width, height } reste valable telle quelle) :
     grid    { kind: 'square'|'hex', cols, rows, cell (côté d'une case ou rayon d'un hexagone, en unités de carte),
               orient: 'flat'|'pointy' (hexagones), ox, oy (décalage de la grille, unités de carte = pixels de l'image),
               cells: RLE (une lettre par case, ligne par ligne), feat: RLE (route, village ; toute grille),
               pal: 'dungeon'|'terrain' (palette proposée par l'éditeur ; défaut : carrés → souterrain, hexagones →
               extérieur) }. Depuis la 2.2, toute grille accepte les deux familles de lettres (souterrain « #.+~%>_ »
               et extérieur « pfhmws ») : donjon en hexagones, région en cases carrées, entrée de donjon dans une région.
     fog     { on: bool, rev: RLE ('r' révélée, 'h' cachée) }
     labels  [{ id, x, y (unités de carte), text, size: 1|2|3, gm?: true }]
     symbols [{ id, i (indice de case), s (SYMBOLS), gm?: true }]
     rooms   [{ x, y, w, h, id?, name?, note?, read?, enc?, loot? }]  salles (cases) : « révéler la salle » ; fiche de
             la salle (2.5, M6 : identifiant, nom, description, texte à lire, rencontre liée, trésor ; shared/rooms.js)
                                                                                            — MJ seulement
     notes   { [indice]: texte }            notes secrètes par case ou hexagone             — MJ seulement
     gen     { type, seed, density, cols, rows, orient, grid, v, conv? }  paramètres du générateur — MJ seulement (la graine
             permettrait de recalculer toute la carte)
     playerImage  image masquée (seules les zones révélées) servie aux joueurs à la place de image quand le brouillard
             couvre une image importée
     width, height  dimensions en unités de carte (pixels de l'image, ou grille générée × cell)
     plan    (4.0, chantier plans-lieux) murs fins, portes et fenêtres sur les arêtes, mobilier, sols, lumières et étage
             d'un plan de bâtiment (cases carrées) : format, validation et projection dans shared/plan.js
     ville   (4.0, chantier lieux-ville) dessin vectoriel d'un village ou d'une ville générée (rues, bâtiments, enceinte,
             ponts, champs…) : format, validation et projection dans shared/ville-donnees.js
   RLE : suite de « lettre[nombre] » (nombre omis s'il vaut 1) ; les alphabets ne contiennent aucun chiffre. */

import { decodePlan, encodePlan, projectPlan, validatePlan } from './plan.js';
import { validerVille, projeterVille } from './ville-donnees.js';

export const MAP_V = 1;
export const LIMITS = { maxCells: 20000, maxSide: 200, labels: 400, symbols: 1500, rooms: 300, notes: 1500, labelLen: 120, noteLen: 2000, idLen: 24, roomName: 80, roomText: 2000, roomLoot: 600 };

/** Cases carrées : roche, sol, porte, eau, terrain difficile, escalier, vide (transparent : grille posée sur une image). */
export const SQ = { rock: '#', floor: '.', door: '+', water: '~', rough: '%', stairs: '>', empty: '_' };
export const SQ_CODES = '#.+~%>_';
/** Hexagones : plaine, forêt, colline, montagne, eau, marais, sans terrain (image dessous). */
export const HEX = { plain: 'p', forest: 'f', hills: 'h', mountain: 'm', water: 'w', swamp: 's', none: '_' };
export const HEX_CODES = 'pfhmws_';
export const HEX_TERRAINS = ['plain', 'forest', 'hills', 'mountain', 'water', 'swamp'];
/** Lettres « extérieur » (terrains) et alphabet commun à toutes les grilles (les deux familles ne partagent que « _ »). */
export const TERRAIN_LETTERS = 'pfhmws';
export const CODES = SQ_CODES + TERRAIN_LETTERS;
export const isTerrain = (ch) => !!ch && ch.length === 1 && TERRAIN_LETTERS.includes(ch);
/** Palettes de l'éditeur : souterrain (sol, murs, portes…) ou extérieur (plaine, forêt…, routes et villages). */
export const PALS = ['dungeon', 'terrain'];
export const palOf = (m) => (m && PALS.includes(m.pal) ? m.pal : m?.kind === 'hex' ? 'terrain' : 'dungeon');
/** Case inconnue : n'existe que dans une projection (jamais stockée). */
export const UNKNOWN = '?';
/** Éléments d'un hexagone (bits) : route 1, village 2 ; codés 'a' + masque. */
export const FEAT = { road: 1, village: 2 };
export const FEAT_CODES = 'abcd';
export const featChar = (mask) => String.fromCharCode(97 + (mask & 3));
export const featMask = (ch) => Math.max(0, (ch || 'a').charCodeAt(0) - 97) & 3;
export const REV_CODES = 'hr';
/** Symboles posables (dessins originaux, voir _carte-render.js). */
// 4.0 (cartes-v4) : « lock » (porte verrouillée, posé sur une porte) et « secret » (porte secrète, posé par le MJ sur le mur)
export const SYMBOLS = ['star', 'chest', 'altar', 'statue', 'trap', 'pillar', 'fire', 'skull', 'well', 'tree', 'tower', 'ruin', 'cave', 'camp', 'castle', 'boat', 'lock', 'secret'];
export const WALKABLE = '.+~%>';
export const isWalk = (ch) => WALKABLE.includes(ch);

/** Clés réservées au MJ (jamais projetées) et clés de carte qu'un non-propriétaire ne peut pas modifier. */
export const GM_KEYS = ['gen', 'notes', 'rooms'];
export const PROTECTED_KEYS = ['grid', 'fog', 'labels', 'symbols', 'rooms', 'notes', 'gen', 'image', 'playerImage', 'width', 'height', 'plan', 'ville'];

// ------------------------------------------------------------ RLE
/** « ####.. » → « #4.2 ». */
export function rleEncode(s) {
  const str = String(s ?? '');
  const out = [];
  for (let i = 0, n = str.length; i < n;) {
    const c = str[i];
    let j = i + 1;
    while (j < n && str[j] === c) j++;
    out.push(j - i > 1 ? c + (j - i) : c);
    i = j;
  }
  return out.join('');
}
/** « #4.2 » → « ####.. ». n : longueur attendue (sinon erreur) ; alphabet : lettres permises. */
export function rleDecode(r, n = null, alphabet = null) {
  if (typeof r !== 'string') throw new Error('rle: chaîne attendue');
  const parts = [];
  let total = 0;
  for (let i = 0; i < r.length;) {
    const c = r[i++];
    if (c >= '0' && c <= '9') throw new Error('rle: chiffre inattendu');
    if (alphabet && !alphabet.includes(c)) throw new Error(`rle: lettre « ${c} » inconnue`);
    let k = 0, digits = 0;
    while (i < r.length && r[i] >= '0' && r[i] <= '9') { k = k * 10 + (r.charCodeAt(i) - 48); i++; if (++digits > 6) throw new Error('rle: nombre trop long'); }
    if (!digits) k = 1;
    if (k < 1) throw new Error('rle: répétition nulle');
    total += k;
    if (n != null && total > n) throw new Error('rle: trop de cases');
    parts.push(k === 1 ? c : c.repeat(k));
  }
  if (n != null && total !== n) throw new Error('rle: nombre de cases incorrect');
  return parts.join('');
}

// ------------------------------------------------------------ géométrie
const S3 = Math.sqrt(3);
const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);

/** Grille normalisée { kind, cols, rows, n, cell, orient, ox, oy } ; erreur si invalide. */
export function gridInfo(g) {
  if (!g || typeof g !== 'object') throw new Error('grille absente');
  const kind = g.kind === 'hex' ? 'hex' : g.kind === 'square' ? 'square' : null;
  if (!kind) throw new Error('type de grille inconnu');
  const cols = Math.trunc(num(g.cols)), rows = Math.trunc(num(g.rows));
  if (cols < 1 || rows < 1 || cols > LIMITS.maxSide || rows > LIMITS.maxSide || cols * rows > LIMITS.maxCells) throw new Error('taille de grille hors limites');
  const cell = num(g.cell, 32);
  if (!(cell > 0.5 && cell < 5000)) throw new Error('taille de case hors limites');
  const ox = num(g.ox), oy = num(g.oy);
  if (Math.abs(ox) > 100000 || Math.abs(oy) > 100000) throw new Error('décalage hors limites');
  return { kind, cols, rows, n: cols * rows, cell, orient: g.orient === 'pointy' ? 'pointy' : 'flat', ox, oy, pal: PALS.includes(g.pal) ? g.pal : null };
}
/**
 * Lettres permises dans une grille : les deux familles, quelle que soit la forme des cases (2.2).
 * @type {(g?: any) => string}
 */
export const alphabetOf = () => CODES;

/** Centre d'une case (unités de carte). Hexagones : « odd-q » (à plats) ou « odd-r » (à pointes). */
export function cellCenter(g, i) {
  const c = i % g.cols, r = (i - c) / g.cols, s = g.cell;
  if (g.kind === 'square') return [g.ox + (c + 0.5) * s, g.oy + (r + 0.5) * s];
  if (g.orient === 'flat') return [g.ox + s * (1 + 1.5 * c), g.oy + s * S3 * (r + 0.5 + 0.5 * (c & 1))];
  return [g.ox + s * S3 * (c + 0.5 + 0.5 * (r & 1)), g.oy + s * (1 + 1.5 * r)];
}
/** Sommets d'un hexagone (6 points) ou d'une case (4 points). */
export function cellCorners(g, i) {
  const [x, y] = cellCenter(g, i), s = g.cell;
  if (g.kind === 'square') { const h = s / 2; return [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h]]; }
  const out = [];
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 180) * (60 * k + (g.orient === 'flat' ? 0 : 30));
    out.push([x + s * Math.cos(a), y + s * Math.sin(a)]);
  }
  return out;
}
/** Étendue de la grille (unités de carte). */
export function gridExtent(g) {
  const s = g.cell;
  if (g.kind === 'square') return { w: g.ox + g.cols * s, h: g.oy + g.rows * s };
  if (g.orient === 'flat') return { w: g.ox + s * (1.5 * g.cols + 0.5), h: g.oy + s * S3 * (g.rows + (g.cols > 1 ? 0.5 : 0)) };
  return { w: g.ox + s * S3 * (g.cols + (g.rows > 1 ? 0.5 : 0)), h: g.oy + s * (1.5 * g.rows + 0.5) };
}
/** Nombre de colonnes et de lignes pour couvrir w × h (grille posée sur une image). */
export function gridCover(kind, orient, cell, ox, oy, w, h) {
  const s = Math.max(1, cell);
  let cols, rows;
  if (kind === 'square') { cols = Math.ceil((w - ox) / s); rows = Math.ceil((h - oy) / s); } else if (orient === 'flat') { cols = Math.ceil((w - ox - 0.5 * s) / (1.5 * s)); rows = Math.ceil((h - oy) / (S3 * s)); } else { cols = Math.ceil((w - ox) / (S3 * s)); rows = Math.ceil((h - oy - 0.5 * s) / (1.5 * s)); }
  cols = Math.max(1, Math.min(LIMITS.maxSide, cols)); rows = Math.max(1, Math.min(LIMITS.maxSide, rows));
  while (cols * rows > LIMITS.maxCells) { if (cols >= rows) cols--; else rows--; }
  return { cols, rows };
}

function cubeRound(q, r) {
  const s = -q - r;
  let rq = Math.round(q), rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs; else if (dr > ds) rr = -rq - rs;
  return [rq, rr];
}
/** Indice de la case sous un point (unités de carte), ou -1 hors de la grille. */
export function cellAt(g, x, y) {
  const s = g.cell;
  let c, r;
  if (g.kind === 'square') { c = Math.floor((x - g.ox) / s); r = Math.floor((y - g.oy) / s); } else if (g.orient === 'flat') {
    const px = x - g.ox - s, py = y - g.oy - (s * S3) / 2;
    const [q, ar] = cubeRound(((2 / 3) * px) / s, ((-1 / 3) * px + (S3 / 3) * py) / s);
    c = q; r = ar + (q - (q & 1)) / 2;
  } else {
    const px = x - g.ox - (s * S3) / 2, py = y - g.oy - s;
    const [q, ar] = cubeRound(((S3 / 3) * px - (1 / 3) * py) / s, ((2 / 3) * py) / s);
    c = q + (ar - (ar & 1)) / 2; r = ar;
  }
  if (!Number.isFinite(c) || !Number.isFinite(r) || c < 0 || r < 0 || c >= g.cols || r >= g.rows) return -1;
  return r * g.cols + c;
}
const ODDQ = [[[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [0, 1]], [[1, 1], [1, 0], [0, -1], [-1, 0], [-1, 1], [0, 1]]];
const ODDR = [[[1, 0], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1]], [[1, 0], [1, -1], [0, -1], [-1, 0], [0, 1], [1, 1]]];
const D4 = [[1, 0], [0, -1], [-1, 0], [0, 1]];
const D8 = [[1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1], [0, 1], [1, 1]];
/** Voisins d'une case : 4 (ou 8 avec diag) pour les carrés, 6 pour les hexagones. */
export function neighbors(g, i, diag = false) {
  const c = i % g.cols, r = (i - c) / g.cols;
  const dirs = g.kind === 'square' ? (diag ? D8 : D4) : g.orient === 'flat' ? ODDQ[c & 1] : ODDR[r & 1];
  const out = [];
  for (const [dc, dr] of dirs) {
    const cc = c + dc, rr = r + dr;
    if (cc >= 0 && rr >= 0 && cc < g.cols && rr < g.rows) out.push(rr * g.cols + cc);
  }
  return out;
}
/** Distance en cases (Chebyshev pour les carrés, distance hexagonale sinon). */
export function cellDistance(g, a, b) {
  const ca = a % g.cols, ra = (a - ca) / g.cols, cb = b % g.cols, rb = (b - cb) / g.cols;
  if (g.kind === 'square') return Math.max(Math.abs(ca - cb), Math.abs(ra - rb));
  const cube = (c, r) => {
    if (g.orient === 'flat') { const q = c, z = r - (c - (c & 1)) / 2; return [q, z, -q - z]; }
    const q = c - (r - (r & 1)) / 2; return [q, r, -q - r];
  };
  const [x1, y1, z1] = cube(ca, ra), [x2, y2, z2] = cube(cb, rb);
  return Math.max(Math.abs(x1 - x2), Math.abs(y1 - y2), Math.abs(z1 - z2));
}
/** Nom d'une case pour les humains : hexagones « 0712 » (colonne, ligne, depuis 01), carrés « C7 ». */
export function cellName(g, i) {
  const c = i % g.cols, r = (i - c) / g.cols;
  if (g.kind === 'hex') return String(c + 1).padStart(2, '0') + String(r + 1).padStart(2, '0');
  let col = '', k = c + 1;
  while (k > 0) { const m = (k - 1) % 26; col = String.fromCharCode(65 + m) + col; k = (k - m - 1) / 26; }
  return `${col}${r + 1}`;
}

// ------------------------------------------------------------ éléments et transformations (éditeur 2.2)
/** Colonne et ligne d'une case. */
export const cellCR = (g, i) => { const c = i % g.cols; return [c, (i - c) / g.cols]; };
// coordonnées axiales (hexagones) : un déplacement y garde la forme d'un groupe de cases, même d'une colonne impaire
function toAxial(g, c, r) {
  if (g.kind === 'square') return [c, r];
  if (g.orient === 'flat') return [c, r - (c - (c & 1)) / 2];
  return [c - (r - (r & 1)) / 2, r];
}
function fromAxial(g, q, a) {
  if (g.kind === 'square') return [q, a];
  if (g.orient === 'flat') return [q, a + (q - (q & 1)) / 2];
  return [q + (a - (a & 1)) / 2, a];
}
/** Case i déplacée du vecteur qui mène de la case a à la case b (forme gardée, hexagones compris) ; -1 hors de la grille. */
export function shiftCell(g, i, a, b) {
  if (a === b) return i;
  const [ca, ra] = cellCR(g, a), [cb, rb] = cellCR(g, b), [c, r] = cellCR(g, i);
  const A = toAxial(g, ca, ra), B = toAxial(g, cb, rb), P = toAxial(g, c, r);
  const [nc, nr] = fromAxial(g, P[0] + B[0] - A[0], P[1] + B[1] - A[1]);
  if (nc < 0 || nr < 0 || nc >= g.cols || nr >= g.rows) return -1;
  return nr * g.cols + nc;
}
/** Case voisine dans une direction du clavier (dc, dr : -1, 0, 1), k fois ; hexagones : à gauche/droite d'une colonne. */
export function stepCell(g, i, dc, dr, k = 1) {
  const [c, r] = cellCR(g, i);
  const nc = Math.max(0, Math.min(g.cols - 1, c + dc * k)), nr = Math.max(0, Math.min(g.rows - 1, r + dr * k));
  return nr * g.cols + nc;
}
/** Lettre « vide » d'une carte : roche pour un souterrain dessiné, sans terrain pour l'extérieur ou une grille sur image. */
export const blankCode = (m) => (m.image || palOf(m) === 'terrain' ? SQ.empty : SQ.rock);
/** Cases d'une salle (rectangle en colonnes et lignes), dans la grille. */
export function roomCells(g, room) {
  const out = [];
  for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (x >= 0 && y >= 0 && x < g.cols && y < g.rows) out.push(y * g.cols + x);
  return out;
}
/** Indice de la salle qui contient la case i, ou -1. */
export function roomAt(m, i) {
  const [c, r] = cellCR(m, i);
  const rooms = m.rooms || [];
  for (let k = rooms.length - 1; k >= 0; k--) { const o = rooms[k]; if (o && c >= o.x && c < o.x + o.w && r >= o.y && r < o.y + o.h) return k; }
  return -1;
}
/** Zone peinte : cases reliées qui portent la même lettre que la case i (au plus max cases). */
export function floodSame(m, i, max = 6000) {
  if (i < 0 || i >= m.n) return [];
  const ch = m.cells[i];
  const out = [i]; const seen = new Set(out);
  for (let k = 0; k < out.length && out.length < max; k++) for (const j of neighbors(m, out[k])) if (!seen.has(j) && m.cells[j] === ch) { seen.add(j); out.push(j); }
  return out;
}
/** Lettre qui remplace une zone qu'on efface ou qu'on déplace : la plus fréquente autour d'elle (sinon la lettre vide). */
export function fillAround(m, cells) {
  const set = new Set(cells), count = new Map();
  const own = cells.length ? m.cells[cells[0]] : null;
  for (const i of cells) for (const j of neighbors(m, i)) { if (set.has(j)) continue; const ch = m.cells[j]; if (ch === own || ch === UNKNOWN) continue; count.set(ch, (count.get(ch) || 0) + 1); }
  let best = null, n = 0;
  for (const [ch, k] of count) if (k > n || (k === n && ch < best)) { best = ch; n = k; }
  return best || blankCode(m);
}
/** Boîte (colonnes et lignes) d'un ensemble de cases : { x, y, w, h }. */
export function cellsBox(g, cells) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of cells) { const [c, r] = cellCR(g, i); x0 = Math.min(x0, c); y0 = Math.min(y0, r); x1 = Math.max(x1, c); y1 = Math.max(y1, r); }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } : null;
}

/**
 * Conversion d'une carte en cases carrées ↔ hexagones : la nouvelle grille couvre la même étendue et chaque case reprend
 * la lettre (et la route, le brouillard) de l'ancienne case sous son centre. Les cases sont un peu plus petites pour un
 * souterrain (un couloir d'une case reste d'un seul tenant). Étiquettes à la même place (unités de carte) ; symboles,
 * notes et salles suivent leur position. Renvoie un nouveau modèle (l'ancien n'est pas touché).
 */
export function convertModel(m, kind, orient = 'flat') {
  const pal = palOf(m);
  const k2 = kind === 'hex' ? 'hex' : 'square';
  let cell;
  if (k2 === m.kind) cell = m.cell;
  else if (k2 === 'hex') cell = m.cell * (pal === 'dungeon' ? 0.55 : 0.62);
  else cell = m.cell * (pal === 'dungeon' ? 1.3 : 1.6);
  const W = m.width, H = m.height;
  const cov = gridCover(k2, orient, cell, m.ox || 0, m.oy || 0, W, H);
  const g = gridInfo({ kind: k2, cols: cov.cols, rows: cov.rows, cell, orient, ox: m.ox || 0, oy: m.oy || 0, pal: m.pal || pal });
  const blank = blankCode({ ...m, kind: k2 });
  const cells = new Array(g.n), feat = new Array(g.n), rev = new Array(g.n);
  const srcOf = new Int32Array(g.n);
  for (let j = 0; j < g.n; j++) {
    const [x, y] = cellCenter(g, j);
    const i = cellAt(m, x, y);
    srcOf[j] = i;
    cells[j] = i >= 0 ? m.cells[i] : blank;
    feat[j] = i >= 0 && m.feat && m.feat.length === m.n ? m.feat[i] : 'a';
    rev[j] = i >= 0 ? (m.rev ? m.rev[i] : 'h') : 'h';
  }
  const at = (i) => { if (!(i >= 0 && i < m.n)) return -1; const [x, y] = cellCenter(m, i); return cellAt(g, x, y); };
  const symbols = [], seenSym = new Set();
  for (const s of m.symbols || []) { const j = at(s.i); if (j < 0 || seenSym.has(`${j}|${s.s}`)) continue; seenSym.add(`${j}|${s.s}`); symbols.push({ ...s, i: j }); }
  const notes = {};
  for (const [k, v] of Object.entries(m.notes || {})) { const j = at(Number(k)); if (j >= 0) notes[j] = notes[j] ? `${notes[j]}\n${v}`.slice(0, LIMITS.noteLen) : v; }
  const rooms = [];
  for (const o of m.rooms || []) {
    const inside = new Set(roomCells(m, o));
    const list = [];
    for (let j = 0; j < g.n; j++) if (inside.has(srcOf[j])) list.push(j);
    const b = cellsBox(g, list);
    if (b) rooms.push({ ...o, ...b }); // la fiche de la salle (nom, textes…) suit sa nouvelle géométrie
  }
  return {
    ...m, ...g, cells: cells.join(''), feat: feat.join(''), rev: rev.join(''), symbols, notes, rooms,
    labels: (m.labels || []).map((l) => ({ ...l })), width: W, height: H,
    gen: m.gen ? { ...m.gen, grid: k2, orient, conv: true } : null,
  };
}

// ------------------------------------------------------------ modèle décodé
export const hasGrid = (d) => !!(d && typeof d === 'object' && d.grid && typeof d.grid === 'object');
export const isFogged = (d) => !!(d && typeof d === 'object' && d.fog && d.fog.on);
/** Image que reçoivent les joueurs : l'image masquée quand le brouillard couvre l'image importée. */
export function publicImageOf(d) {
  if (!d || typeof d !== 'object') return null;
  return isFogged(d) ? (d.playerImage || null) : (d.image || d.assetId || null);
}

/** Données → modèle de travail (couches en clair). Erreur si la grille est invalide. */
export function decodeMap(d) {
  const g = gridInfo(d.grid);
  const cells = rleDecode(d.grid.cells ?? (g.kind === 'hex' ? '_' : '#') + g.n, g.n, alphabetOf(g) + UNKNOWN);
  const feat = d.grid.feat ? rleDecode(d.grid.feat, g.n, FEAT_CODES) : 'a'.repeat(g.n);
  const fogOn = isFogged(d);
  const rev = fogOn ? (d.fog.rev ? rleDecode(d.fog.rev, g.n, REV_CODES) : 'h'.repeat(g.n)) : 'r'.repeat(g.n);
  const ext = gridExtent(g);
  return {
    ...g, cells, feat, rev, fogOn,
    labels: Array.isArray(d.labels) ? d.labels.filter((l) => l && typeof l === 'object') : [],
    symbols: Array.isArray(d.symbols) ? d.symbols.filter((s) => s && typeof s === 'object') : [],
    rooms: Array.isArray(d.rooms) ? d.rooms : [],
    notes: d.notes && typeof d.notes === 'object' && !Array.isArray(d.notes) ? d.notes : {},
    width: num(d.width) > 0 ? num(d.width) : ext.w, height: num(d.height) > 0 ? num(d.height) : ext.h,
    image: d.image || null, gen: d.gen || null,
    // 4.0 (plans-lieux) : plan du bâtiment en clair (vide sans data.plan ; jamais lu sur des hexagones)
    plan: decodePlan(d.plan, g), planWas: !!d.plan,
    // 4.0 (lieux-ville) : dessin d'un village ou d'une ville (tel quel ; null sans)
    ville: d.ville && typeof d.ville === 'object' && !Array.isArray(d.ville) ? d.ville : null, villeWas: !!d.ville,
  };
}
/** Modèle → champs de data (RLE), à fusionner dans la data existante. */
export function encodeMap(m) {
  const grid = { kind: m.kind, cols: m.cols, rows: m.rows, cell: m.cell, ox: m.ox || 0, oy: m.oy || 0, cells: rleEncode(m.cells) };
  if (m.kind === 'hex') grid.orient = m.orient;
  // routes et villages : toujours écrits pour les hexagones (format 2.0), seulement s'il y en a pour les cases carrées
  if (m.feat && m.feat.length === m.n && (m.kind === 'hex' || /[^a]/.test(m.feat))) grid.feat = rleEncode(m.feat);
  if (PALS.includes(m.pal)) grid.pal = m.pal;
  /** @type {Record<string, any>} */
  const out = { grid, fog: { on: !!m.fogOn, rev: rleEncode(m.fogOn ? m.rev : 'r'.repeat(m.n)) }, labels: m.labels || [], symbols: m.symbols || [], rooms: m.rooms || [], notes: m.notes || {} };
  if (!m.fogOn) out.fog = { on: false };
  // 4.0 (plans-lieux) : le plan n'est écrit que s'il a un contenu (une carte sans plan reste identique) ; null l'efface
  // un plan d'une autre taille de grille (grille recalée ou convertie) n'est pas écrit : la carte resterait illisible
  const fits = m.plan && m.plan.eh?.length === (m.rows + 1) * m.cols && m.plan.ev?.length === m.rows * (m.cols + 1) && m.plan.sol?.length === m.n;
  const plan = m.kind === 'square' && fits ? encodePlan(m.plan) : undefined;
  if (plan) out.plan = plan; else if (m.planWas) out.plan = null;
  // 4.0 (lieux-ville) : dessin d'une ville gardé tel quel ; une carte qui n'en a plus (générée autrement) l'efface
  if (m.ville) out.ville = m.ville; else if (m.villeWas) out.ville = null;
  return out;
}

// ------------------------------------------------------------ projection (brouillard)
/**
 * Ce qu'un lecteur qui n'est ni l'auteur ni MJ reçoit d'une carte : sans graine ni notes ni salles du MJ, sans les
 * étiquettes et symboles « MJ », et, si le brouillard est actif, chaque case non révélée remplacée par « ? » (route
 * et village effacés), étiquettes et symboles des cases cachées retirés, l'image d'origine remplacée par l'image
 * masquée. Toute donnée illisible est retirée (jamais renvoyée telle quelle). Une carte 1.x est rendue inchangée.
 */
export function projectMapData(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;
  const v2 = ['grid', 'fog', 'labels', 'symbols', 'notes', 'gen', 'rooms', 'playerImage', 'plan', 'ville'].some((k) => data[k] !== undefined);
  if (!v2) return data;
  const out = { ...data };
  for (const k of GM_KEYS) delete out[k];
  const labels = Array.isArray(data.labels) ? data.labels.filter((l) => l && typeof l === 'object' && !l.gm) : [];
  const symbols = Array.isArray(data.symbols) ? data.symbols.filter((s) => s && typeof s === 'object' && !s.gm) : [];
  // dernière annonce du MJ (fog.ann) : jamais transmise (la branche « brouillard » reconstruit fog sans elle)
  if (out.fog && typeof out.fog === 'object' && 'ann' in out.fog) { const fog = { ...out.fog }; delete fog.ann; out.fog = fog; }
  // 4.0 (plans-lieux) : plan projeté (portes secrètes en murs, mobilier du MJ retiré, brouillard appliqué)
  if (out.plan !== undefined) { const pl = data.grid ? projectPlan(data.plan, data.grid, null) : undefined; if (pl) out.plan = pl; else delete out.plan; }
  if (!isFogged(data)) {
    delete out.playerImage;
    if (data.labels !== undefined) out.labels = labels;
    if (data.symbols !== undefined) out.symbols = symbols;
    return out;
  }
  // brouillard : l'image d'origine n'est jamais transmise
  if (data.image !== undefined || data.playerImage !== undefined) out.image = data.playerImage || null;
  delete out.playerImage;
  try {
    const g = gridInfo(data.grid);
    const rev = data.fog.rev ? rleDecode(data.fog.rev, g.n, REV_CODES) : 'h'.repeat(g.n);
    // « ? » accepté : une carte déjà projetée se projette à l'identique (QA MJ-21 : double projection = grille perdue)
    const cells = rleDecode(data.grid.cells, g.n, alphabetOf(g) + UNKNOWN);
    const feat = data.grid.feat ? rleDecode(data.grid.feat, g.n, FEAT_CODES) : null;
    const c2 = new Array(g.n), f2 = feat ? new Array(g.n) : null;
    for (let i = 0; i < g.n; i++) {
      const shown = rev[i] === 'r';
      c2[i] = shown ? cells[i] : UNKNOWN;
      if (f2) f2[i] = shown ? feat[i] : 'a';
    }
    const grid = { kind: g.kind, cols: g.cols, rows: g.rows, cell: g.cell, ox: g.ox, oy: g.oy, cells: rleEncode(c2.join('')) };
    if (g.kind === 'hex') grid.orient = g.orient;
    if (f2) grid.feat = rleEncode(f2.join(''));
    if (g.pal) grid.pal = g.pal;
    out.grid = grid;
    out.fog = { on: true, rev: rleEncode(rev) };
    const shownAt = (i) => i >= 0 && i < g.n && rev[i] === 'r';
    out.labels = labels.filter((l) => shownAt(cellAt(g, num(l.x, -1e9), num(l.y, -1e9))));
    out.symbols = symbols.filter((s) => Number.isInteger(s.i) && shownAt(s.i));
    if (data.plan !== undefined) { const pl = projectPlan(data.plan, data.grid, rev); if (pl) out.plan = pl; else delete out.plan; }
    // 4.0 (lieux-ville) : seulement les rues, bâtiments… posés sur des cases révélées
    if (data.ville !== undefined && data.ville !== null) { const vl = projeterVille(data.ville, (x, y) => shownAt(cellAt(g, x, y))); if (vl) out.ville = vl; else delete out.ville; }
  } catch {
    delete out.grid;
    delete out.plan;
    delete out.ville;
    out.fog = { on: true };
    out.labels = [];
    out.symbols = [];
  }
  return out;
}

// ------------------------------------------------------------ validation (écriture par l'auteur ou le MJ)
const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= LIMITS.idLen && /^[A-Za-z0-9_-]+$/.test(v);
/**
 * Vérifie les champs de carte avant enregistrement (erreur lisible sinon). Ne touche pas aux cartes 1.x.
 * Les lettres « ? » (inconnu) sont refusées : une projection ne peut pas être réenregistrée comme carte.
 */
export function validateMapData(d) {
  if (!d || typeof d !== 'object') return;
  let g = null;
  if (d.grid !== undefined && d.grid !== null) {
    g = gridInfo(d.grid);
    rleDecode(d.grid.cells ?? '', g.n, alphabetOf(g));
    if (d.grid.feat !== undefined) rleDecode(d.grid.feat, g.n, FEAT_CODES);
    if (d.grid.pal !== undefined && !PALS.includes(d.grid.pal)) throw new Error('palette inconnue');
  }
  if (d.fog !== undefined && d.fog !== null) {
    if (typeof d.fog !== 'object') throw new Error('brouillard invalide');
    if (d.fog.on && !g && !d.image) throw new Error('brouillard sans grille');
    if (d.fog.rev !== undefined) { if (!g) throw new Error('brouillard sans grille'); rleDecode(d.fog.rev, g.n, REV_CODES); }
    // cases révélées lors de la dernière annonce à la table (éditeur du MJ, QA MJ-14) : même grille
    if (d.fog.ann !== undefined) { if (!g) throw new Error('brouillard sans grille'); rleDecode(d.fog.ann, g.n, REV_CODES); }
  }
  if (d.labels !== undefined) {
    if (!Array.isArray(d.labels) || d.labels.length > LIMITS.labels) throw new Error('trop d’étiquettes');
    for (const l of d.labels) {
      if (!l || typeof l !== 'object' || !isId(l.id) || typeof l.text !== 'string' || l.text.length > LIMITS.labelLen || !Number.isFinite(l.x) || !Number.isFinite(l.y)) throw new Error('étiquette invalide');
      if (l.size !== undefined && ![1, 2, 3].includes(l.size)) throw new Error('étiquette invalide');
    }
  }
  if (d.symbols !== undefined) {
    if (!Array.isArray(d.symbols) || d.symbols.length > LIMITS.symbols) throw new Error('trop de symboles');
    for (const s of d.symbols) if (!s || typeof s !== 'object' || !isId(s.id) || !SYMBOLS.includes(s.s) || !Number.isInteger(s.i) || s.i < 0 || (g && s.i >= g.n)) throw new Error('symbole invalide');
  }
  if (d.rooms !== undefined) {
    if (!Array.isArray(d.rooms) || d.rooms.length > LIMITS.rooms) throw new Error('trop de salles');
    const ids = new Set();
    for (const r of d.rooms) {
      if (!r || ![r.x, r.y, r.w, r.h].every(Number.isInteger) || r.w < 1 || r.h < 1) throw new Error('salle invalide');
      // fiche de la salle (2.5, M6) : champs facultatifs bornés ; identifiant unique
      if (r.id !== undefined && (!isId(r.id) || ids.has(r.id))) throw new Error('salle invalide');
      if (r.id !== undefined) ids.add(r.id);
      for (const [k, max] of /** @type {[string, number][]} */ ([['name', LIMITS.roomName], ['note', LIMITS.roomText], ['read', LIMITS.roomText], ['loot', LIMITS.roomLoot]])) {
        if (r[k] !== undefined && (typeof r[k] !== 'string' || r[k].length > max)) throw new Error('fiche de salle trop longue');
      }
      if (r.enc !== undefined && r.enc !== '' && !isId(r.enc)) throw new Error('salle invalide');
    }
  }
  if (d.notes !== undefined) {
    if (!d.notes || typeof d.notes !== 'object' || Array.isArray(d.notes)) throw new Error('notes invalides');
    const keys = Object.keys(d.notes);
    if (keys.length > LIMITS.notes) throw new Error('trop de notes');
    for (const k of keys) if (!/^\d+$/.test(k) || (g && Number(k) >= g.n) || typeof d.notes[k] !== 'string' || d.notes[k].length > LIMITS.noteLen) throw new Error('note invalide');
  }
  if (d.gen !== undefined && d.gen !== null && (typeof d.gen !== 'object' || String(d.gen.seed ?? '').length > 64)) throw new Error('générateur invalide');
  // 4.0 (plans-lieux) : plan d'un bâtiment (cases carrées), bornes de shared/plan.js
  if (d.plan !== undefined && d.plan !== null) validatePlan(d.plan, d.grid);
  // 4.0 (lieux-ville) : dessin d'un village ou d'une ville, bornes de shared/ville-donnees.js
  if (d.ville !== undefined && d.ville !== null) validerVille(d.ville);
}

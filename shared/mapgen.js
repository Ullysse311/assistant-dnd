/* Cartes (chantier D) : générateurs DÉTERMINISTES (même graine, mêmes paramètres → même carte, sur tout moteur JS).
   Donjon (salles, couloirs, portes, escaliers), grotte (automate cellulaire) et région (terrains, villages, routes),
   chacun en cases carrées OU en hexagones (2.2) : le plan se trace en colonnes et lignes, que la géométrie relie (une
   ligne ou une colonne de cases voisines l'est aussi en hexagones) ; même graine, autre forme : le même plan. Seules opérations utilisées pour décider : + − × ÷, racine carrée, plancher (exactes en IEEE 754 sur tous
   les moteurs) ; aucun sinus ni exponentielle. Rapide : une grande carte se génère en quelques millisecondes. */
import { SQ, HEX, FEAT, featChar, featMask, gridInfo, gridExtent, cellCenter, neighbors, cellDistance, encodeMap, MAP_V, LIMITS, cellAt } from './mapdata.js';
import { carryDetails } from './rooms.js';
import { nomLieu } from './cartographie.js';
import { genererEtage, fusionnerPlan } from './lieux.js';
import { genererVille, TAILLES_VILLE, DIM_VILLE, EAUX_VILLE, ENCEINTES_VILLE } from './ville.js';

// ------------------------------------------------------------ hasard reproductible
/** Empreinte 32 bits d'une chaîne (xmur3). */
export function hashSeed(str) {
  let h = 1779033703 ^ String(str).length;
  for (let i = 0; i < String(str).length; i++) { h = Math.imul(h ^ String(str).charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}
/** Générateur pseudo-aléatoire (mulberry32) : nombres dans [0, 1). */
export function rng(seed) {
  let a = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (n) => Math.floor(next() * n);
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  return next;
}
/** Graine lisible au hasard (6 caractères). */
export function randomSeed(rand = Math.random) {
  const A = 'abcdefghjkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += A[Math.floor(rand() * A.length)];
  return s;
}

// 4.0 (lieux-ville) : « town », hameau, village, bourg ou ville (shared/ville.js), à la suite (l'ordre des autres ne change pas)
export const GEN_TYPES = ['dungeon', 'cave', 'hex', 'world', 'town'];
/** Tailles proposées (colonnes × lignes). */
export const GEN_SIZES = {
  dungeon: { s: [40, 30], m: [60, 45], l: [80, 60] },
  cave: { s: [48, 36], m: [72, 54], l: [96, 72] },
  hex: { s: [16, 12], m: [24, 18], l: [36, 27] },
  world: { s: [28, 20], m: [40, 28], l: [56, 40] },
  // (ville : pas ici — sa taille se choisit par son nom, hameau, village, bourg ou ville : TAILLES_VILLE, DIM_VILLE)
};
export const CELL = { square: 32, hex: 24 };
/** Taille d'une case selon le type et la forme : un hexagone de souterrain est un peu plus petit (largeur proche d'une case). */
export const cellFor = (type, kind) => (kind === 'hex' ? (type === 'hex' || type === 'world' ? CELL.hex : 20) : CELL.square);
/** Forme par défaut d'un type (cartes d'avant la 2.2) : région en hexagones, donjon et grotte en cases carrées. */
export const defaultGrid = (type) => (type === 'hex' || type === 'world' ? 'hex' : 'square');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let uid = 0;
const mkId = (r, p) => `${p}${(++uid).toString(36)}${Math.floor(r() * 1e8).toString(36)}`.slice(0, 20);

// ------------------------------------------------------------ donjon
/**
 * 4.0 (cartes-v4-2, génération 3) : coins de la feuille laissés à l'habillage (cartouche en haut à gauche, rose en haut
 * à droite, légende en bas à droite, échelle en bas à gauche) : aucune salle n'y est posée, leurs numéros restent visibles.
 * En fractions de la carte : [x0, y0, x1, y1].
 */
export const COINS_HABILLAGE = Object.freeze([[0, 0, 0.34, 0.14], [0.88, 0, 1, 0.17], [0.78, 0.64, 1, 1], [0, 0.92, 0.3, 1]]);
function dungeon(R, cols, rows, density, geo, algo = 2) {
  const n = cols * rows;
  const c = new Array(n).fill(SQ.rock);
  const at = (x, y) => y * cols + x;
  const target = clamp(Math.round(((cols * rows) / 95) * (0.55 + density * 0.9)), 4, 90);
  const rooms = [];
  const v3 = algo >= 3;
  // génération 3 : les coins de l'habillage restent libres (une salle peut les frôler, pas y entrer)
  const coins = v3 ? COINS_HABILLAGE.map(([a, b, cc, d]) => [Math.floor(a * cols), Math.floor(b * rows), Math.ceil(cc * cols), Math.ceil(d * rows)]) : [];
  for (let k = 0; k < target * 40 && rooms.length < target; k++) {
    const w = 3 + R.int(4 + R.int(5)), h = 3 + R.int(3 + R.int(4));
    if (w + 3 > cols || h + 3 > rows) continue;
    const x = 1 + R.int(cols - w - 2), y = 1 + R.int(rows - h - 2);
    if (rooms.some((o) => x < o.x + o.w + 3 && x + w + 3 > o.x && y < o.y + o.h + 3 && y + h + 3 > o.y)) continue;
    if (v3 && coins.some(([a, b, cc, d]) => x < cc && x + w > a && y < d && y + h > b)) continue;
    rooms.push({ x, y, w, h });
  }
  for (const r of rooms) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) c[at(x, y)] = SQ.floor;
  const cx = (r) => r.x + Math.floor(r.w / 2), cy = (r) => r.y + Math.floor(r.h / 2);
  const dist = (a, b) => Math.abs(cx(a) - cx(b)) + Math.abs(cy(a) - cy(b));
  const couloir = new Uint8Array(n); // génération 3 : cases traversées par un couloir (jamais rebouchées)
  const carve = (x0, y0, x1, y1, hFirst) => {
    const line = (ax, ay, bx, by) => {
      const dx = Math.sign(bx - ax), dy = Math.sign(by - ay);
      for (let x = ax, y = ay; ; x += dx, y += dy) { if (c[at(x, y)] === SQ.rock) c[at(x, y)] = SQ.floor; couloir[at(x, y)] = 1; if (x === bx && y === by) break; }
    };
    if (hFirst) { line(x0, y0, x1, y0); line(x1, y0, x1, y1); } else { line(x0, y0, x0, y1); line(x0, y1, x1, y1); }
  };
  // arbre couvrant (Prim) puis quelques boucles : un donjon qu'on peut parcourir en rond
  const links = new Set();
  if (rooms.length > 1) {
    const inTree = new Set([0]);
    while (inTree.size < rooms.length) {
      let best = null;
      for (const i of inTree) for (let j = 0; j < rooms.length; j++) if (!inTree.has(j)) { const d = dist(rooms[i], rooms[j]); if (!best || d < best[0]) best = [d, i, j]; }
      inTree.add(best[2]); links.add(`${Math.min(best[1], best[2])}-${Math.max(best[1], best[2])}`);
    }
    for (let i = 0; i < rooms.length; i++) {
      if (R() > 0.12 + density * 0.2) continue;
      const order = rooms.map((r, j) => [dist(rooms[i], r), j]).filter(([, j]) => j !== i).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const j = order[1]?.[1] ?? order[0]?.[1];
      if (j != null) links.add(`${Math.min(i, j)}-${Math.max(i, j)}`);
    }
    for (const l of [...links].sort()) { const [i, j] = l.split('-').map(Number); carve(cx(rooms[i]), cy(rooms[i]), cx(rooms[j]), cy(rooms[j]), R() < 0.5); }
  }
  if (v3) formesSalles(R, c, rooms, cols, rows, couloir);
  // portes : un couloir qui entre dans une salle entre deux murs
  for (const r of rooms) {
    const ring = [];
    for (let x = r.x; x < r.x + r.w; x++) { ring.push([x, r.y - 1, 'h']); ring.push([x, r.y + r.h, 'h']); }
    for (let y = r.y; y < r.y + r.h; y++) { ring.push([r.x - 1, y, 'v']); ring.push([r.x + r.w, y, 'v']); }
    for (const [x, y, o] of ring) {
      if (x < 1 || y < 1 || x >= cols - 1 || y >= rows - 1 || c[at(x, y)] !== SQ.floor) continue;
      const sides = o === 'h' ? [c[at(x - 1, y)], c[at(x + 1, y)]] : [c[at(x, y - 1)], c[at(x, y + 1)]];
      if (sides.every((s) => s === SQ.rock) && R() < 0.75) c[at(x, y)] = SQ.door;
    }
  }
  // eau, éboulis, escaliers
  for (const r of rooms) {
    if (r.w >= 5 && r.h >= 5 && R() < 0.1 + density * 0.12) {
      const rx = (r.w - 2) / 2, ry = (r.h - 2) / 2, mx = r.x + r.w / 2 - 0.5, my = r.y + r.h / 2 - 0.5;
      for (let y = r.y + 1; y < r.y + r.h - 1; y++) for (let x = r.x + 1; x < r.x + r.w - 1; x++) {
        const dx = (x - mx) / rx, dy = (y - my) / ry;
        if (dx * dx + dy * dy <= 0.8 && (!v3 || c[at(x, y)] === SQ.floor)) c[at(x, y)] = SQ.water;
      }
    }
  }
  for (let i = 0; i < n; i++) if (c[i] === SQ.floor && R() < 0.015 * density) c[i] = SQ.rough;
  if (rooms.length) c[at(cx(rooms[0]), cy(rooms[0]))] = SQ.stairs;
  if (rooms.length > 3) { const far = rooms.map((r, j) => [dist(rooms[0], r), j]).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0][1]; c[at(cx(rooms[far]), cy(rooms[far]))] = SQ.stairs; }
  // symboles : mobilier (visible une fois révélé), pièges et numéros de salle (MJ)
  const symbols = [], labels = [];
  const furniture = ['chest', 'statue', 'altar', 'pillar', 'fire', 'skull', 'well'];
  rooms.forEach((r, k) => {
    if (v3) {
      // génération 3 : le meuble d'abord, puis le numéro sur la première case libre en partant du coin nord-ouest
      // (ni meuble, ni escalier, ni eau, ni porte, ni pilier) : jamais l'un sur l'autre
      let meuble = -1;
      if (R() < 0.35) {
        const x = r.x + 1 + R.int(Math.max(1, r.w - 2)), y = r.y + 1 + R.int(Math.max(1, r.h - 2));
        if (c[at(x, y)] === SQ.floor) { meuble = at(x, y); symbols.push({ id: mkId(R, 's'), i: meuble, s: furniture[R.int(furniture.length)] }); }
      }
      let place = -1;
      for (let s = 0; s < r.w + r.h && place < 0; s++) for (let dy = 0; dy <= s && place < 0; dy++) {
        const x = r.x + s - dy, y = r.y + dy;
        if (x < r.x + r.w && y < r.y + r.h && c[at(x, y)] === SQ.floor && at(x, y) !== meuble) place = at(x, y);
      }
      if (place < 0) place = at(r.x, r.y);
      const [lx, ly] = geo && geo.kind === 'hex' ? cellCenter(geo, place) : [((place % cols) + 0.5) * CELL.square, (Math.floor(place / cols) + 0.55) * CELL.square];
      labels.push({ id: mkId(R, 'l'), x: Math.round(lx * 10) / 10, y: Math.round(ly * 10) / 10, text: String(k + 1), size: 1, gm: true });
      return;
    }
    // numéro de salle (MJ) dans sa première case ; hexagones : au centre de cette case
    const [lx, ly] = geo && geo.kind === 'hex' ? cellCenter(geo, at(r.x, r.y)) : [(r.x + 0.5) * CELL.square, (r.y + 0.6) * CELL.square];
    labels.push({ id: mkId(R, 'l'), x: Math.round(lx * 10) / 10, y: Math.round(ly * 10) / 10, text: String(k + 1), size: 1, gm: true });
    if (R() < 0.35) {
      const x = r.x + R.int(r.w), y = r.y + R.int(r.h);
      if (c[at(x, y)] === SQ.floor) symbols.push({ id: mkId(R, 's'), i: at(x, y), s: furniture[R.int(furniture.length)] });
    }
  });
  const corridor = [];
  for (let i = 0; i < n; i++) if (c[i] === SQ.floor && !rooms.some((r) => { const x = i % cols, y = (i - x) / cols; return x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h; })) corridor.push(i);
  for (let k = 0; k < Math.round(rooms.length / 4) && corridor.length; k++) symbols.push({ id: mkId(R, 's'), i: corridor[R.int(corridor.length)], s: 'trap', gm: true });
  return { cells: c.join(''), rooms, symbols, labels };
}

/**
 * 4.0 (cartes-v4-2, génération 3) : salles de formes variées, taillées dans leur rectangle (qui reste la salle du MJ) :
 * rondes (ellipse), octogonales (coins coupés), à piliers (colonnade à une case des murs), cavernes ouvertes (bord
 * rongé, irrégulier). Une case de couloir n'est jamais rebouchée ; si une forme coupait le donjon, la salle reste
 * rectangulaire (tout reste relié). Seules opérations : + − × ÷, comparaisons (aucun sinus : même carte partout).
 */
function formesSalles(R, c, rooms, cols, rows, couloir) {
  const at = (x, y) => y * cols + x;
  const centre = (r) => at(r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2));
  const relie = () => {
    const start = centre(rooms[0]);
    const seen = new Uint8Array(c.length); seen[start] = 1; const q = [start];
    for (let k = 0; k < q.length; k++) {
      const x = q[k] % cols, y = (q[k] - x) / cols;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= cols || yy >= rows) continue;
        const j = at(xx, yy);
        if (!seen[j] && c[j] !== SQ.rock) { seen[j] = 1; q.push(j); }
      }
    }
    return rooms.every((r) => seen[centre(r)]);
  };
  for (const r of rooms) {
    const p = R();
    if (r.w < 5 || r.h < 5) continue;
    const grande = r.w >= 6 && r.h >= 6;
    const forme = p < 0.24 ? 'ronde' : p < 0.46 ? 'octo' : p < 0.62 ? (grande ? 'piliers' : 'octo') : p < 0.8 ? 'caverne' : '';
    if (!forme) continue;
    // rayons de la caverne : un par huitième de tour (multiplicateurs tirés une fois)
    const oct = [0, 1, 2, 3, 4, 5, 6, 7].map(() => 0.8 + R() * 0.42);
    const pas = r.w >= 8 ? 3 : 2;
    const k = Math.max(1, Math.floor(Math.min(r.w, r.h) / 3));
    const cx = r.x + (r.w - 1) / 2, cy = r.y + (r.h - 1) / 2, ctr = centre(r);
    const avant = [];
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      const i = at(x, y);
      if (couloir[i] || i === ctr || c[i] !== SQ.floor) continue;
      const dx = (x - cx) / (r.w / 2), dy = (y - cy) / (r.h / 2), d2 = dx * dx + dy * dy;
      let roche = false;
      if (forme === 'ronde') roche = d2 > 1.08;
      else if (forme === 'octo') roche = Math.min(x - r.x, r.x + r.w - 1 - x) + Math.min(y - r.y, r.y + r.h - 1 - y) < k;
      else if (forme === 'piliers') {
        const px = x - r.x - 1, py = y - r.y - 1;
        roche = (y === r.y + 1 || y === r.y + r.h - 2) && x > r.x && x < r.x + r.w - 1 && px % pas === 0 && px <= r.w - 3 && py >= 0;
      } else {
        // octant (sans trigonométrie) : signes de dx, dy et comparaison de |dx| et |dy|
        const ax = dx < 0 ? -dx : dx, ay = dy < 0 ? -dy : dy;
        const o = (dx >= 0 ? 0 : 4) + (dy >= 0 ? 0 : 2) + (ax >= ay ? 0 : 1);
        roche = d2 > oct[o] * oct[o];
      }
      if (roche) { avant.push(i); c[i] = SQ.rock; }
    }
    if (avant.length && !relie()) for (const i of avant) c[i] = SQ.floor;
  }
}

// ------------------------------------------------------------ grotte (automate cellulaire)
function cave(R, cols, rows, density, geo) {
  const n = cols * rows;
  const at = (x, y) => y * cols + x;
  let c = new Uint8Array(n); // 1 = roche
  const fill = 0.45 - (density - 0.5) * 0.06;
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) c[at(x, y)] = x === 0 || y === 0 || x === cols - 1 || y === rows - 1 || R() < fill ? 1 : 0;
  const rockAround = (g, x, y, rad) => {
    let k = 0;
    for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= cols || yy >= rows || g[at(xx, yy)]) k++;
    }
    return k;
  };
  for (let it = 0; it < 5; it++) {
    const nx = new Uint8Array(n);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      if (x === 0 || y === 0 || x === cols - 1 || y === rows - 1) { nx[at(x, y)] = 1; continue; }
      const r1 = rockAround(c, x, y, 1);
      nx[at(x, y)] = it < 3 ? (r1 >= 5 || rockAround(c, x, y, 2) <= 2 ? 1 : 0) : (r1 >= 5 ? 1 : 0);
    }
    c = nx;
  }
  // on garde la plus grande poche (tout est relié)
  const region = new Int32Array(n).fill(-1);
  let best = -1, bestSize = 0, id = 0;
  for (let i = 0; i < n; i++) {
    if (c[i] || region[i] >= 0) continue;
    const stack = [i]; region[i] = id; let size = 0;
    while (stack.length) {
      const k = stack.pop(); size++;
      const x = k % cols, y = (k - x) / cols;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const j = at(x + dx, y + dy); if (!c[j] && region[j] < 0) { region[j] = id; stack.push(j); } }
    }
    if (size > bestSize) { bestSize = size; best = id; }
    id++;
  }
  if (bestSize < n * 0.22) return null; // trop petit : on recommence avec une graine dérivée
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = !c[i] && region[i] === best ? SQ.floor : SQ.rock;
  const floors = []; for (let i = 0; i < n; i++) if (out[i] === SQ.floor) floors.push(i);
  // mares : quelques taches d'eau dans la poche
  const g = geo || { kind: 'square', cols, rows };
  const pools = Math.round(1 + density * 3);
  for (let p = 0; p < pools; p++) {
    const start = floors[R.int(floors.length)];
    const size = 4 + R.int(10 + Math.round(density * 14));
    const q = [start]; const seen = new Set(q);
    for (let k = 0; k < q.length && k < size; k++) {
      out[q[k]] = SQ.water;
      for (const j of neighbors(g, q[k])) if (!seen.has(j) && out[j] === SQ.floor && R() < 0.8) { seen.add(j); q.push(j); }
    }
  }
  // éboulis le long des parois
  for (const i of floors) if (out[i] === SQ.floor && neighbors(g, i).some((j) => out[j] === SQ.rock) && R() < 0.06 * density + 0.01) out[i] = SQ.rough;
  // escaliers : une entrée et le point le plus éloigné (parcours en largeur)
  const entry = floors.find((i) => out[i] === SQ.floor);
  const symbols = [];
  if (entry != null) {
    const d = new Int32Array(n).fill(-1); d[entry] = 0; const q = [entry]; let far = entry;
    for (let k = 0; k < q.length; k++) for (const j of neighbors(g, q[k])) if (d[j] < 0 && out[j] !== SQ.rock) { d[j] = d[q[k]] + 1; q.push(j); if (d[j] > d[far] && out[j] === SQ.floor) far = j; }
    out[entry] = SQ.stairs;
    if (far !== entry) out[far] = SQ.stairs;
    const spots = floors.filter((i) => out[i] === SQ.floor);
    const kinds = ['skull', 'fire', 'chest', 'pillar'];
    for (let k = 0; k < 2 + Math.round(density * 3) && spots.length; k++) symbols.push({ id: mkId(R, 's'), i: spots[R.int(spots.length)], s: kinds[R.int(kinds.length)] });
  }
  return { cells: out.join(''), rooms: [], symbols, labels: [] };
}

// ------------------------------------------------------------ région en hexagones
function valueNoise(R, w, h, scale) {
  const gw = Math.floor(w / scale) + 3, gh = Math.floor(h / scale) + 3;
  const lat = new Float64Array(gw * gh);
  for (let i = 0; i < lat.length; i++) lat[i] = R();
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const fx = x / scale, fy = y / scale;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = sm(fx - x0), ty = sm(fy - y0);
    const v = (a, b) => lat[(b + 1) * gw + (a + 1)];
    const top = v(x0, y0) + (v(x0 + 1, y0) - v(x0, y0)) * tx;
    const bot = v(x0, y0 + 1) + (v(x0 + 1, y0 + 1) - v(x0, y0 + 1)) * tx;
    return top + (bot - top) * ty;
  };
}
/** File de priorité (tas binaire) : à priorité égale, le plus petit indice d'abord (ordre reproductible). */
class Heap {
  constructor() { this.p = []; this.v = []; }
  get size() { return this.v.length; }
  less(a, b) { return this.p[a] < this.p[b] || (this.p[a] === this.p[b] && this.v[a] < this.v[b]); }
  swap(a, b) { [this.p[a], this.p[b]] = [this.p[b], this.p[a]]; [this.v[a], this.v[b]] = [this.v[b], this.v[a]]; }
  push(prio, val) {
    this.p.push(prio); this.v.push(val);
    for (let i = this.v.length - 1; i > 0;) { const up = (i - 1) >> 1; if (!this.less(i, up)) break; this.swap(i, up); i = up; }
  }
  pop() {
    const top = this.v[0], last = this.v.length - 1;
    this.swap(0, last); this.p.pop(); this.v.pop();
    for (let i = 0; ;) {
      const l = 2 * i + 1, r = l + 1; let m = i;
      if (l < this.v.length && this.less(l, m)) m = l;
      if (r < this.v.length && this.less(r, m)) m = r;
      if (m === i) break;
      this.swap(i, m); i = m;
    }
    return top;
  }
}

/** Villages, routes et lieux remarquables d'une carte de terrain (région ; monde avec o.monde : villes plus rares,
 * plus espacées, jamais de route sur la mer). Écrit dans feat ; renvoie { symbols }. */
function peupler(R, g, cells, feat, density, kind, o = {}) {
  const near = (i) => neighbors(g, i, kind === 'square');
  const n = g.n;
  // villages : sur la plaine, de préférence près de l'eau, espacés d'au moins 4 hexagones
  const want = o.monde ? clamp(Math.round((n / 110) * (1.15 - 0.4 * density)), 3, 18) : clamp(Math.round((n / 70) * (1.25 - 0.5 * density)), 2, 24);
  const cand = [];
  for (let i = 0; i < n; i++) if (cells[i] === HEX.plain) cand.push([neighbors(g, i).some((j) => cells[j] === HEX.water) ? 3 : 1, i]);
  const villages = [];
  for (let k = 0; k < want * 30 && villages.length < want && cand.length; k++) {
    const total = cand.reduce((s, [wgt]) => s + wgt, 0);
    let r = R() * total, pick = cand[0][1];
    for (const [wgt, i] of cand) { r -= wgt; if (r <= 0) { pick = i; break; } }
    if (villages.every((v) => cellDistance(g, v, pick) >= (o.monde ? 5 : 4))) villages.push(pick);
  }
  for (const v of villages) feat[v] |= FEAT.village;
  // routes : arbre couvrant entre villages, chemins A* selon le terrain (les routes existantes coûtent moins)
  const COST = { [HEX.plain]: 1, [HEX.forest]: 2.2, [HEX.hills]: 3, [HEX.swamp]: 4, [HEX.mountain]: 9, [HEX.water]: o.monde ? 1e4 : 40 };
  const path = (a, b) => {
    const dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), done = new Uint8Array(n);
    dist[a] = 0;
    const heap = new Heap();
    heap.push(cellDistance(g, a, b), a);
    while (heap.size) {
      const cur = heap.pop();
      if (cur === b) break;
      if (done[cur]) continue;
      done[cur] = 1;
      for (const j of near(cur)) {
        const step = (feat[j] & FEAT.road ? 0.6 : COST[cells[j]] || 2);
        if (dist[cur] + step < dist[j]) { dist[j] = dist[cur] + step; prev[j] = cur; heap.push(dist[j] + cellDistance(g, j, b), j); }
      }
    }
    const out = [];
    for (let k = b; k >= 0; k = prev[k]) { out.push(k); if (k === a) break; }
    return out;
  };
  // monde : terres (composantes de cases hors de l'eau), pour ne relier que les villes d'une même terre
  let terre = null;
  if (o.monde) {
    terre = new Int32Array(n).fill(-1);
    for (let i = 0, id = 0; i < n; i++) {
      if (terre[i] >= 0 || cells[i] === HEX.water) continue;
      const q = [i]; terre[i] = id;
      for (let k = 0; k < q.length; k++) for (const j of neighbors(g, q[k])) if (terre[j] < 0 && cells[j] !== HEX.water) { terre[j] = id; q.push(j); }
      id++;
    }
  }
  if (villages.length > 1) {
    const inTree = new Set([0]);
    while (inTree.size < villages.length) {
      let best = null;
      for (const i of inTree) for (let j = 0; j < villages.length; j++) if (!inTree.has(j)) {
        if (terre && terre[villages[i]] !== terre[villages[j]]) continue;
        const d = cellDistance(g, villages[i], villages[j]); if (!best || d < best[0]) best = [d, i, j];
      }
      // monde : un autre continent, un autre réseau de routes (jamais de route sur la mer)
      if (!best) { inTree.add(villages.findIndex((v, k) => !inTree.has(k))); continue; }
      inTree.add(best[2]);
      for (const k of path(villages[best[1]], villages[best[2]])) feat[k] |= FEAT.road;
    }
  }
  // lieux remarquables (visibles une fois révélés)
  const symbols = [];
  const POI = { [HEX.mountain]: ['cave', 'tower'], [HEX.hills]: ['ruin', 'tower', 'cave'], [HEX.forest]: ['ruin', 'camp'], [HEX.plain]: ['camp', 'castle'], [HEX.swamp]: ['ruin'] };
  const spots = [];
  for (let i = 0; i < n; i++) if (POI[cells[i]] && !feat[i]) spots.push(i);
  for (let k = 0; k < clamp(Math.round(n / 90 * (0.6 + density)), 1, 20) && spots.length; k++) {
    const i = spots.splice(R.int(spots.length), 1)[0];
    symbols.push({ id: mkId(R, 's'), i, s: POI[cells[i]][R.int(POI[cells[i]].length)] });
  }
  return { symbols };
}

/**
 * 4.0 (cartes-v4-2) : carte du monde. Deux à quatre continents (masses autour de centres tirés, bord de la carte en
 * pleine mer), côtes découpées par trois octaves de bruit, chaînes de montagnes sur les crêtes d'un bruit « en arête »
 * (au cœur des terres), collines à leurs pieds, forêts et marais selon l'humidité ; villes rares, routes jamais sur la mer.
 */
function monde(R, cols, rows, density, orient, kind = 'hex') {
  const g = gridInfo({ kind, cols, rows, cell: 1, orient });
  const n = g.n;
  const { w, h } = gridExtent(g);
  const e1 = valueNoise(R, w, h, 6), e2 = valueNoise(R, w, h, 3), e3 = valueNoise(R, w, h, 1.5);
  const r1 = valueNoise(R, w, h, 4.5), m1 = valueNoise(R, w, h, 5), m2 = valueNoise(R, w, h, 2);
  const wild = (density - 0.5) * 2;
  const nc = 2 + Math.floor(R() * 3);
  const centres = [];
  for (let k = 0; k < nc * 8 && centres.length < nc; k++) {
    const c = [w * (0.16 + 0.68 * R()), h * (0.2 + 0.6 * R()), 0.15 + 0.1 * R()];
    if (centres.every(([x, y, r]) => Math.hypot((x - c[0]) / w, (y - c[1]) / h) > (r + c[2]) * 1.25)) centres.push(c);
  }
  const elev = new Float64Array(n), cells = new Array(n), feat = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const [x, y] = cellCenter(g, i);
    let c = 0;
    for (const [cx, cy, rad] of centres) c = Math.max(c, 1 - Math.hypot((x - cx) / w, ((y - cy) / h) * 0.8) / rad);
    const bord = Math.min(x / w, 1 - x / w, y / h, 1 - y / h);
    const e = (Math.max(-0.4, c) * 0.62 + e1(x, y) * 0.22 + e2(x, y) * 0.11 + e3(x, y) * 0.05) * Math.min(1, 0.35 + bord / 0.09);
    elev[i] = e;
  }
  // mer : un peu plus de la moitié de la carte (seuil au rang, quelle que soit la graine)
  const tri = [...elev].sort((a, b) => a - b);
  const mer = tri[Math.floor(n * (0.56 - 0.06 * wild))];
  for (let i = 0; i < n; i++) {
    const [x, y] = cellCenter(g, i);
    const e = elev[i];
    if (e <= mer) { cells[i] = HEX.water; continue; }
    const ar = 1 - Math.abs(r1(x, y) * 2 - 1); // arête : 1 sur la crête
    const haut = (e - mer) / Math.max(0.01, 1 - mer);
    const m = m1(x, y) * 0.65 + m2(x, y) * 0.35;
    let t;
    if (ar > 0.86 - 0.04 * wild && haut > 0.12) t = HEX.mountain;
    else if (ar > 0.72 && haut > 0.08) t = HEX.hills;
    else if (m > 0.66 && haut < 0.1) t = HEX.swamp;
    else if (m > 0.5 - 0.08 * wild) t = HEX.forest;
    else t = HEX.plain;
    cells[i] = t;
  }
  const { symbols } = peupler(R, g, cells, feat, density, kind, { monde: true });
  return { cells: cells.join(''), feat: feat.map(featChar).join(''), rooms: [], symbols, labels: [] };
}

/** Noms des continents d'une carte du monde : les terres d'au moins 24 cases, les plus vastes d'abord (six au plus). */
function nomsContinents(res, g, seed) {
  const R = rng(`continents|${g.cols}x${g.rows}|${seed}`);
  const c = res.cells;
  const vu = new Uint8Array(g.n), terres = [];
  for (let i = 0; i < g.n; i++) {
    if (vu[i] || c[i] === HEX.water) continue;
    const comp = [i]; vu[i] = 1;
    for (let k = 0; k < comp.length; k++) for (const j of neighbors(g, comp[k])) if (!vu[j] && c[j] !== HEX.water) { vu[j] = 1; comp.push(j); }
    if (comp.length >= 24) terres.push(comp);
  }
  terres.sort((a, b) => b.length - a.length || a[0] - b[0]);
  const pris = new Set((res.labels || []).map((l) => l.text));
  const labels = terres.slice(0, 6).map((comp) => {
    let sx = 0, sy = 0; for (const j of comp) { const [x, y] = cellCenter(g, j); sx += x; sy += y; }
    sx /= comp.length; sy /= comp.length;
    // posé sur une case de terre proche du centre, mais sous lui (les noms de zones restent lisibles au-dessus)
    let best = comp[0], bd = Infinity;
    for (const j of comp) { const [x, y] = cellCenter(g, j); const d = (x - sx) ** 2 + (y - sy - 1) ** 2; if (d < bd) { bd = d; best = j; } }
    const [x, y] = cellCenter(g, best);
    return { id: mkId(R, 'l'), x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, text: nomCourt(R, 'royaume', pris), size: 3, k: 'c' };
  });
  return { ...res, labels: [...labels, ...(res.labels || [])].slice(0, LIMITS.labels) };
}

function hexRegion(R, cols, rows, density, orient, kind = 'hex') {
  const g = gridInfo({ kind, cols, rows, cell: 1, orient });
  const n = g.n;
  const { w, h } = gridExtent(g);
  const e1 = valueNoise(R, w, h, 5), e2 = valueNoise(R, w, h, 2.5), m1 = valueNoise(R, w, h, 4), m2 = valueNoise(R, w, h, 2);
  const cells = new Array(n), feat = new Array(n).fill(0);
  const wild = (density - 0.5) * 2; // -1 … 1
  for (let i = 0; i < n; i++) {
    const [x, y] = cellCenter(g, i);
    const e = e1(x, y) * 0.68 + e2(x, y) * 0.32;
    const m = m1(x, y) * 0.65 + m2(x, y) * 0.35;
    let t;
    if (e < 0.3) t = HEX.water;
    else if (e > 0.72 - 0.04 * wild) t = HEX.mountain;
    else if (e > 0.6 - 0.03 * wild) t = HEX.hills;
    else if (m > 0.64 && e < 0.44) t = HEX.swamp;
    else if (m > 0.5 - 0.1 * wild) t = HEX.forest;
    else t = HEX.plain;
    cells[i] = t;
  }
  const { symbols } = peupler(R, g, cells, feat, density, kind);
  return { cells: cells.join(''), feat: feat.map(featChar).join(''), rooms: [], symbols, labels: [] };
}

// ------------------------------------------------------------ 4.0 (cartes-v4) : finitions de la génération 2
/** Génération demandée (1 à GEN_ALGO) ; défaut : la courante. */
const algoDe = (a) => (Number.isInteger(a) && a >= 1 && a <= GEN_ALGO ? a : GEN_ALGO);
/** Version courante des générateurs (gen.algo) ; une carte sans gen.algo vient de la génération 1 (avant la 4.0). */
export const GEN_ALGO = 3;
/**
 * Donjon, génération 2 : portes verrouillées (symbole « lock », vu des joueurs) et portes secrètes (la porte devient
 * mur, symbole « secret » du MJ ; seulement sur une boucle : tout reste accessible). Tirage à part (rng « portes »),
 * après le reste : les identifiants de la génération 1 ne bougent pas.
 */
function finitionsDonjon(res, cols, rows, seed) {
  const R = rng(`portes|${cols}x${rows}|${seed}`);
  const c = res.cells.split('');
  const n = cols * rows;
  const doors = [];
  for (let i = 0; i < n; i++) if (c[i] === SQ.door) doors.push(i);
  const walk = (ch) => ch !== SQ.rock && ch !== SQ.empty;
  const reach = () => {
    const start = c.findIndex((ch) => ch === SQ.stairs);
    if (start < 0) return 0;
    const seen = new Uint8Array(n); seen[start] = 1; const q = [start];
    for (let k = 0; k < q.length; k++) {
      const x = q[k] % cols, y = (q[k] - x) / cols;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= cols || yy >= rows) continue; const j = yy * cols + xx; if (!seen[j] && walk(c[j])) { seen[j] = 1; q.push(j); } }
    }
    return q.length;
  };
  const total = reach();
  const symbols = [...res.symbols];
  let secrets = 0;
  for (const i of doors) {
    const r = R();
    if (r < 0.1 && secrets < Math.max(1, Math.round(doors.length / 8))) {
      c[i] = SQ.rock;
      if (reach() === total - 1) { secrets++; symbols.push({ id: mkId(R, 's'), i, s: 'secret', gm: true }); continue; }
      c[i] = SQ.door;
    } else if (r > 0.82) symbols.push({ id: mkId(R, 's'), i, s: 'lock' });
  }
  return { ...res, cells: c.join(''), symbols };
}

/**
 * Région, génération 2 : frontières de biomes adoucies (une case isolée prend le terrain de la majorité de ses
 * voisines), noms des villages et des grandes zones (forêts, montagnes, eaux, marais) posés en étiquettes
 * (k : 'v' village, sinon la lettre du terrain). Tirage à part, après le reste.
 */
function finitionsRegion(res, g, seed, o = {}) {
  const R = rng(`noms|${g.cols}x${g.rows}|${seed}`);
  const c = res.cells.split('');
  const feat = res.feat || '';
  const diag = g.kind === 'square';
  const seuil = diag ? 5 : 4;
  const next = c.slice();
  for (let i = 0; i < g.n; i++) {
    if (feat[i] && featMask(feat[i]) & (o.monde ? FEAT.village | FEAT.road : FEAT.village)) continue; // monde : une route ne devient pas mer
    const cnt = {};
    for (const j of neighbors(g, i, diag)) cnt[c[j]] = (cnt[c[j]] || 0) + 1;
    if ((cnt[c[i]] || 0) > 1) continue;
    let best = null;
    for (const [t, k] of Object.entries(cnt)) if (k >= seuil && (!best || k > best[1] || (k === best[1] && t < best[0]))) best = [t, k];
    if (best) next[i] = best[0];
  }
  const cells = next.join('');
  const labels = [...res.labels];
  const pos = (i) => { const [x, y] = cellCenter(g, i); return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }; };
  const pris = new Set();
  for (let i = 0; i < g.n; i++) if (feat[i] && featMask(feat[i]) & FEAT.village) {
    const nom = nomCourt(R, 'village', pris);
    labels.push({ id: mkId(R, 'l'), ...pos(i), text: nom, size: 1, k: 'v' });
  }
  // grandes zones : composantes connexes d'un même terrain (au moins 7 cases) ; sur une grande carte, seules les plus
  // vastes sont nommées (une zone pour 120 cases au plus), comme sur une carte imprimée
  const vu = new Uint8Array(g.n);
  const zones = [];
  const GENRE = { f: 'foret', m: 'montagne', w: 'eau', s: 'marais' };
  for (let i = 0; i < g.n; i++) {
    const t = cells[i];
    if (vu[i] || !GENRE[t]) continue;
    const comp = [i]; vu[i] = 1;
    for (let k = 0; k < comp.length; k++) for (const j of neighbors(g, comp[k])) if (!vu[j] && cells[j] === t) { vu[j] = 1; comp.push(j); }
    if (comp.length < 7) continue;
    let sx = 0, sy = 0; for (const j of comp) { const [x, y] = cellCenter(g, j); sx += x; sy += y; }
    sx /= comp.length; sy /= comp.length;
    let best = comp[0], bd = Infinity;
    for (const j of comp) { const [x, y] = cellCenter(g, j); const d = (x - sx) ** 2 + (y - sy) ** 2; if (d < bd) { bd = d; best = j; } }
    zones.push({ best, t, n: comp.length });
  }
  const garde = new Set(zones.slice().sort((a, b) => b.n - a.n || a.best - b.best).slice(0, Math.max(4, Math.round(g.n / 120))));
  for (const z of zones) if (garde.has(z)) labels.push({ id: mkId(R, 'l'), ...pos(z.best), text: nomCourt(R, GENRE[z.t], pris), size: 2, k: z.t });
  return { ...res, cells, labels: labels.slice(0, LIMITS.labels) };
}
function nomCourt(R, genre, pris) {
  for (let k = 0; k < 6; k++) { const n = nomLieu(Math.floor(R() * 4294967296), genre); if (!pris.has(n) && n.length <= 14) { pris.add(n); return n; } }
  const n = nomLieu(Math.floor(R() * 4294967296), genre); pris.add(n); return n;
}

/**
 * Génère une carte. o : { type: 'dungeon'|'cave'|'hex' (région), grid: 'square'|'hex' (défaut selon le type), cols, rows,
 * density (0..1), seed, orient ('flat'|'pointy'), algo (1 : génération d'avant la 4.0, pour les cartes qui l'ont ;
 * défaut : GEN_ALGO) }.
 * Renvoie le modèle de travail (couches en clair) : { kind, cols, rows, n, cell, orient, ox, oy, cells, feat, rev,
 * fogOn, labels, symbols, rooms, notes, width, height, gen }.
 */
export function generate(o = {}) {
  // 4.0 (lieux-batiments) : un niveau d'un bâtiment (taverne, boutique, maison, temple), tiré par shared/lieux.js
  if (o.type === 'building') return genererEtage(o);
  const type = GEN_TYPES.includes(o.type) ? o.type : 'dungeon';
  if (type === 'town') return carteVille(o);
  const size = GEN_SIZES[type].m;
  const terre = type === 'hex' || type === 'world';
  const cols = clamp(Math.trunc(Number(o.cols) || size[0]), terre ? 4 : 12, terre ? 80 : 160);
  const rows = clamp(Math.trunc(Number(o.rows) || size[1]), terre ? 4 : 10, terre ? 80 : 120);
  const density = clamp(Number.isFinite(Number(o.density)) ? Number(o.density) : 0.5, 0, 1);
  const seed = String(o.seed ?? '').slice(0, 64) || 'grimoire';
  const orient = o.orient === 'pointy' ? 'pointy' : 'flat';
  const kind = o.grid === 'hex' || o.grid === 'square' ? o.grid : defaultGrid(type);
  // même tirage quelle que soit la forme : le même plan en cases carrées ou en hexagones
  const g = gridInfo({ kind, cols, rows, cell: cellFor(type, kind), orient });
  uid = 0;
  let res = null;
  for (let attempt = 0; !res && attempt < 8; attempt++) {
    const R = rng(`${type}|${cols}x${rows}|${density}|${seed}${attempt ? '#' + attempt : ''}`);
    res = type === 'dungeon' ? dungeon(R, cols, rows, density, g, algoDe(o.algo)) : type === 'cave' ? cave(R, cols, rows, density, kind === 'hex' ? g : null)
      : type === 'world' ? monde(R, cols, rows, density, orient, kind) : hexRegion(R, cols, rows, density, orient, kind);
  }
  if (!res) res = { cells: SQ.floor.repeat(cols * rows), rooms: [], symbols: [], labels: [] };
  const algo = algoDe(o.algo);
  if (algo >= 2 && type === 'dungeon') res = finitionsDonjon(res, cols, rows, seed);
  if (algo >= 2 && terre) res = finitionsRegion(res, g, seed, { monde: type === 'world' });
  if (type === 'world') res = nomsContinents(res, g, seed);
  const ext = gridExtent(g);
  const terrain = terre;
  const pal = terrain ? 'terrain' : 'dungeon';
  return {
    ...g, pal: pal === (kind === 'hex' ? 'terrain' : 'dungeon') ? null : pal,
    cells: res.cells, feat: res.feat || (kind === 'hex' ? 'a'.repeat(g.n) : ''), rev: 'h'.repeat(g.n), fogOn: true,
    labels: res.labels, symbols: res.symbols, rooms: res.rooms, notes: {},
    width: Math.round(ext.w), height: Math.round(ext.h),
    gen: { type, seed, density, cols, rows, orient, v: MAP_V, ...(kind !== defaultGrid(type) ? { grid: kind } : {}), ...(algo > 1 ? { algo } : {}) },
  };
}

/**
 * 4.0 (lieux-ville) : carte d'un hameau, d'un village, d'un bourg ou d'une ville (cases carrées de 3 m). o : { taille,
 * density, seed, eau, enceinte, lang } (voir shared/ville.js). Le modèle porte en plus `ville` (dessin vectoriel,
 * enregistré) et `lieux` (lieux notables, que le client pose en repères ; jamais enregistrés dans la carte).
 */
function carteVille(o) {
  const taille = TAILLES_VILLE.includes(o.taille) ? o.taille : 'village';
  const [cols, rows] = DIM_VILLE[taille];
  const density = clamp(Number.isFinite(Number(o.density)) ? Number(o.density) : 0.5, 0, 1);
  const seed = String(o.seed ?? '').slice(0, 64) || 'grimoire';
  const eau = EAUX_VILLE.includes(o.eau) ? o.eau : 'auto';
  const enceinte = ENCEINTES_VILLE.includes(o.enceinte) ? o.enceinte : 'auto';
  const lang = o.lang === 'en' ? 'en' : 'fr';
  const g = gridInfo({ kind: 'square', cols, rows, cell: CELL.square });
  const res = genererVille({ taille, cols, rows, density, seed, eau, enceinte, lang });
  const ext = gridExtent(g);
  return {
    ...g, pal: null, cells: res.cells, feat: '', rev: 'h'.repeat(g.n), fogOn: true,
    labels: res.labels, symbols: res.symbols, rooms: [], notes: {}, ville: res.ville, lieux: res.lieux, nom: res.nom,
    width: Math.round(ext.w), height: Math.round(ext.h),
    gen: { type: 'town', seed, density, cols, rows, orient: 'flat', v: MAP_V, taille, eau, enceinte, lang },
  };
}

/** Forme d'une carte générée : celle de ses paramètres (défaut du type pour une carte d'avant la 2.2). */
export const genGrid = (gen) => (gen && (gen.grid === 'hex' || gen.grid === 'square') ? gen.grid : defaultGrid(gen?.type));

/** La génération d'origine d'une carte (recalculée : même graine, mêmes réglages), ou null (carte dessinée, convertie…). */
function previousGen(cur) {
  if (!cur?.gen || cur.gen.conv) return null;
  try {
    const g0 = generate({ ...cur.gen, grid: genGrid(cur.gen), algo: cur.gen.algo || 1 });
    return g0.n === cur.n && g0.kind === cur.kind ? g0 : null;
  } catch { return null; }
}
/** Ce que le MJ a ajouté à la main (ni généré, ni numéro de salle) : { labels, symbols, notes }, en nombre. */
export function handmade(cur) {
  const prev = previousGen(cur);
  const ids = new Set(prev ? [...prev.labels, ...prev.symbols].map((x) => x.id) : []);
  return {
    labels: (cur.labels || []).filter((l) => !ids.has(l.id)).length,
    symbols: (cur.symbols || []).filter((x) => !ids.has(x.id)).length,
    notes: Object.keys(cur.notes || {}).length,
  };
}

/**
 * Générer à nouveau sans perdre ce que le MJ a ajouté à la main. cur : modèle actuel ; next : la nouvelle génération.
 * keep : 'none' (tout remplacer), 'items' (garder étiquettes, symboles et notes ajoutés), 'cells' (garder aussi les cases
 * peintes et les salles tracées à la main). Ce qui vient de l'ancienne génération est reconnu en la recalculant (même
 * graine, mêmes réglages : mêmes identifiants et mêmes cases) ; une carte dessinée sans générateur : tout est « à la main ».
 * Le brouillard repart caché (le nouveau plan n'a jamais été montré). Renvoie { m, kept: { labels, symbols, notes, cells } }.
 */
export function regenMerge(cur, next, keep = 'items') {
  const out = { ...next, fogOn: cur.fogOn, rev: (cur.fogOn ? 'h' : 'r').repeat(next.n), image: null };
  const kept = { labels: 0, symbols: 0, notes: 0, cells: 0 };
  if (keep === 'none') {
    // les passages restent reliés aux autres niveaux du bâtiment, même en repartant de zéro
    if (next.plan && cur.plan) out.plan = fusionnerPlan(cur.plan, null, next.plan, { seulementLiens: true }).plan;
    return { m: out, kept };
  }
  const prev = previousGen(cur);
  const genIds = new Set(prev ? [...prev.labels, ...prev.symbols].map((x) => x.id) : []);
  const same = next.n === cur.n && next.kind === cur.kind && next.cols === cur.cols && next.cell === cur.cell && next.orient === cur.orient;
  const remap = (i) => { if (same) return i; const [x, y] = cellCenter(cur, i); return cellAt(next, x, y); };
  const labels = (cur.labels || []).filter((l) => !genIds.has(l.id) && l.x <= next.width && l.y <= next.height);
  const symbols = [];
  for (const s of cur.symbols || []) { if (genIds.has(s.id)) continue; const j = remap(s.i); if (j >= 0) symbols.push({ ...s, i: j }); }
  const notes = { ...(next.notes || {}) };
  for (const [k, v] of Object.entries(cur.notes || {})) { const j = remap(Number(k)); if (j >= 0) { notes[j] = v; kept.notes++; } }
  out.labels = [...next.labels, ...labels].slice(0, LIMITS.labels);
  out.symbols = [...next.symbols.filter((s) => !symbols.some((x) => x.i === s.i)), ...symbols].slice(0, LIMITS.symbols);
  out.notes = notes;
  kept.labels = labels.length; kept.symbols = symbols.length;
  if (keep === 'cells' && same) {
    const cells = out.cells.split(''), feat = out.feat ? out.feat.split('') : null;
    for (let i = 0; i < cur.n; i++) {
      const base = prev ? prev.cells[i] : null;
      if (base !== null && cur.cells[i] === base) continue;
      if (base === null && cur.cells[i] === SQ.rock) continue; // carte dessinée : la roche n'est pas un ajout
      if (cells[i] !== cur.cells[i]) { cells[i] = cur.cells[i]; kept.cells++; }
      if (feat && cur.feat && cur.feat.length === cur.n && (!prev || cur.feat[i] !== (prev.feat || '')[i])) feat[i] = cur.feat[i];
    }
    out.cells = cells.join('');
    if (feat) out.feat = feat.join('');
    const genRooms = new Set((prev?.rooms || []).map((r) => `${r.x},${r.y},${r.w},${r.h}`));
    const manualRooms = (cur.rooms || []).filter((r) => !genRooms.has(`${r.x},${r.y},${r.w},${r.h}`));
    out.rooms = [...next.rooms, ...manualRooms].slice(0, LIMITS.rooms);
  }
  // fiches des salles (2.5, M6) : une salle recalculée à l'identique garde son nom, ses textes, sa rencontre, son trésor
  if (same) out.rooms = carryDetails(cur.rooms, out.rooms);
  // 4.0 (lieux-batiments) : plan d'un bâtiment (mobilier et lumières ajoutés, passages reliés ; murs et sols retouchés)
  if (next.plan && cur.plan) {
    const f = fusionnerPlan(cur.plan, /** @type {any} */ (prev)?.plan || null, next.plan, { cells: keep === 'cells' && same, cols: next.cols, rows: next.rows });
    out.plan = f.plan;
    kept.items = f.items;
    kept.cells += f.edges;
  }
  return { m: out, kept };
}

/** Données d'entrée « map » prêtes à enregistrer pour un modèle (généré ou édité). */
export function modelToData(m, { fog = m.fogOn } = {}) {
  /** @type {Record<string, any>} */
  const out = { ...encodeMap({ ...m, fogOn: !!fog }), width: m.width, height: m.height };
  if (m.gen) out.gen = m.gen;
  return out;
}

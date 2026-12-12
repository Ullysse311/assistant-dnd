/* 4.0 (chantier plans-lieux) : plans de bâtiments posés sur une carte en cases carrées — murs fins et ouvertures sur les
   arêtes des cases, mobilier posé sur la grille, matériau de sol par case, lumières du plan, étage d'un bâtiment.
   Module pur, partagé par le serveur (validation à l'écriture, PROJECTION pour les joueurs, vision : services/vision.js, passage des jetons :
   services/board.js)
   et le client (éditeur, rendu). Rétrocompatible : une carte sans `plan` s'ouvre et s'enregistre à l'identique.

   map.data.plan (facultatif ; cases carrées seulement) :
     v       1
     eh      RLE des arêtes horizontales ((rows + 1) × cols, ligne par ligne : arête du haut de la case (c, r), r = rows : bas
             de la dernière ligne) ; lettres EDGE_CODES
     ev      RLE des arêtes verticales (rows × (cols + 1) : arête de gauche de la case (c, r), c = cols : bord droit)
     sol     RLE d'un matériau par case (SOL_CODES ; « _ » : le sol de la carte)
     items   [{ id, t (MOBILIER), c, r (case du coin haut-gauche), w?, h? (cases ; défaut du modèle), rot? (0, 90, 180, 270),
               nom?, gm?: true (MJ seulement), off?: true (lumière éteinte), to? (escalier : carte de l'étage relié) }]
     lights  [{ id, x, y (unités de carte), bright, dim (pieds) }]  lumières fixes du plan (import UVTT)
     etage   { b (identifiant du bâtiment, commun à ses étages), n (niveau, -9 à 99), nom? }
   Arêtes : « _ » rien, « w » mur, « n » fenêtre (arrête le passage, pas la vue), « d » porte fermée, « o » porte ouverte,
   « l » porte verrouillée, « s » porte secrète (un mur pour les joueurs tant que le MJ ne l'a pas montrée). Clé d'une
   arête : « h<indice> » ou « v<indice> ». État en jeu : map.data.board.doors { clé: lettre de porte } (shared/board.js,
   opération door { edges, state }), qui l'emporte sur l'état préparé sans toucher la carte (l'éditeur n'est pas dérangé).
   Projection (joueur, écran de table) : porte secrète → mur, porte verrouillée → fermée ; brouillard : arêtes, sols,
   mobilier et lumières des seules cases révélées ; mobilier « MJ » et lien d'escalier retirés. */
import { rleEncode, rleDecode, gridInfo, cellAt, LIMITS } from './mapdata.js';

export const PLAN_V = 1;
export const PLAN_LIMITS = Object.freeze({ items: 800, lights: 60, name: 60, doors: 2000, ft: 1000 });
/** Lettres des arêtes. */
export const EDGE = Object.freeze({ none: '_', wall: 'w', window: 'n', door: 'd', open: 'o', locked: 'l', secret: 's' });
export const EDGE_CODES = '_wndols';
export const DOOR_CODES = 'dols';
export const isDoorCode = (ch) => !!ch && ch.length === 1 && DOOR_CODES.includes(ch);
/** Une arête arrête-t-elle la vue et la lumière ? (mur, porte fermée, verrouillée ou secrète ; pas une fenêtre). */
export const edgeBlocksSight = (ch) => ch === 'w' || ch === 'd' || ch === 'l' || ch === 's';
/** Une arête arrête-t-elle le passage ? (tout sauf rien et porte ouverte). */
export const edgeBlocksMove = (ch) => !!ch && ch !== '_' && ch !== 'o';

/** Matériaux de sol (lettre → nom) ; « _ » : le sol de la carte. */
export const SOLS_PLAN = Object.freeze({ p: 'parquet', k: 'pierre', v: 'paves', t: 'terre', a: 'tapis', e: 'eau', h: 'herbe', s: 'sable', m: 'marbre', c: 'carrelage', y: 'paille' });
export const SOL_CODES = '_' + Object.keys(SOLS_PLAN).join('');
export const SOL_IDS = Object.values(SOLS_PLAN);
export const solCode = (id) => Object.keys(SOLS_PLAN).find((k) => SOLS_PLAN[k] === id) || '_';

/**
 * Mobilier (≈ 60 objets) : id → { en, fr, w, h (cases), bloque (arrête la vue), forme ('rect' | 'round' | 'flat' : posé
 * à plat, sous le reste), icone (game-icons.net, CC BY 3.0 : web/icones, crédits dans web/icones/credits.json),
 * lum? [vive, faible] (pieds : lumière propre au Grimoire, allumée par défaut), cat }.
 * @type {Readonly<Record<string, { en: string, fr: string, w: number, h: number, bloque?: boolean, forme: string, icone: string, lum?: [number, number], cat: string }>>}
 */
export const MOBILIER = Object.freeze({
  table: { en: 'Table', fr: 'Table', w: 2, h: 1, forme: 'rect', icone: 'table', cat: 'salle' },
  'table-ronde': { en: 'Round table', fr: 'Table ronde', w: 2, h: 2, forme: 'round', icone: 'round-table', cat: 'salle' },
  chaise: { en: 'Chair', fr: 'Chaise', w: 1, h: 1, forme: 'rect', icone: 'wooden-chair', cat: 'salle' },
  fauteuil: { en: 'Armchair', fr: 'Fauteuil', w: 1, h: 1, forme: 'rect', icone: 'armchair', cat: 'salle' },
  tabouret: { en: 'Stool', fr: 'Tabouret', w: 1, h: 1, forme: 'round', icone: 'bar-stool', cat: 'salle' },
  banc: { en: 'Bench', fr: 'Banc', w: 2, h: 1, forme: 'rect', icone: 'park-bench', cat: 'salle' },
  comptoir: { en: 'Counter', fr: 'Comptoir', w: 3, h: 1, forme: 'rect', icone: 'wine-bottle', cat: 'salle' },
  bureau: { en: 'Desk', fr: 'Bureau', w: 2, h: 1, forme: 'rect', icone: 'desk', cat: 'salle' },
  tonneau: { en: 'Barrel', fr: 'Tonneau', w: 1, h: 1, forme: 'round', icone: 'barrel', cat: 'reserve' },
  caisse: { en: 'Crate', fr: 'Caisse', w: 1, h: 1, forme: 'rect', icone: 'wooden-crate', cat: 'reserve' },
  coffre: { en: 'Chest', fr: 'Coffre', w: 1, h: 1, forme: 'rect', icone: 'chest', cat: 'reserve' },
  etagere: { en: 'Shelf', fr: 'Étagère', w: 2, h: 1, bloque: true, forme: 'rect', icone: 'bookshelf', cat: 'reserve' },
  bibliotheque: { en: 'Bookcase', fr: 'Bibliothèque', w: 3, h: 1, bloque: true, forme: 'rect', icone: 'book-pile', cat: 'reserve' },
  armoire: { en: 'Wardrobe', fr: 'Armoire', w: 2, h: 1, bloque: true, forme: 'rect', icone: 'door', cat: 'reserve' },
  sac: { en: 'Sacks', fr: 'Sacs', w: 1, h: 1, forme: 'round', icone: 'swap-bag', cat: 'reserve' },
  lit: { en: 'Bed', fr: 'Lit', w: 1, h: 2, forme: 'rect', icone: 'bed', cat: 'chambre' },
  'lits-superposes': { en: 'Bunk beds', fr: 'Lits superposés', w: 1, h: 2, forme: 'rect', icone: 'bunk-beds', cat: 'chambre' },
  baignoire: { en: 'Bathtub', fr: 'Baignoire', w: 1, h: 2, forme: 'round', icone: 'bathtub', cat: 'chambre' },
  miroir: { en: 'Mirror', fr: 'Miroir', w: 1, h: 1, forme: 'rect', icone: 'mirror-mirror', cat: 'chambre' },
  tapis: { en: 'Rug', fr: 'Tapis', w: 2, h: 3, forme: 'flat', icone: 'red-carpet', cat: 'chambre' },
  cheminee: { en: 'Fireplace', fr: 'Cheminée', w: 2, h: 1, bloque: true, forme: 'rect', icone: 'fireplace', lum: [20, 20], cat: 'feu' },
  brasero: { en: 'Brazier', fr: 'Brasero', w: 1, h: 1, forme: 'round', icone: 'fire-bowl', lum: [10, 10], cat: 'feu' },
  'feu-de-camp': { en: 'Campfire', fr: 'Feu de camp', w: 1, h: 1, forme: 'round', icone: 'campfire', lum: [20, 20], cat: 'feu' },
  chandelier: { en: 'Candelabra', fr: 'Chandelier', w: 1, h: 1, forme: 'round', icone: 'candle-holder', lum: [5, 10], cat: 'feu' },
  four: { en: 'Oven', fr: 'Four', w: 1, h: 1, bloque: true, forme: 'rect', icone: 'cooking-pot', lum: [5, 5], cat: 'feu' },
  chaudron: { en: 'Cauldron', fr: 'Chaudron', w: 1, h: 1, forme: 'round', icone: 'cauldron', cat: 'feu' },
  forge: { en: 'Forge', fr: 'Forge', w: 2, h: 2, bloque: true, forme: 'rect', icone: 'hammer-drop', lum: [15, 15], cat: 'feu' },
  enclume: { en: 'Anvil', fr: 'Enclume', w: 1, h: 1, forme: 'rect', icone: 'anvil', cat: 'feu' },
  autel: { en: 'Altar', fr: 'Autel', w: 2, h: 1, forme: 'rect', icone: 'star-altar', cat: 'temple' },
  statue: { en: 'Statue', fr: 'Statue', w: 1, h: 1, bloque: true, forme: 'round', icone: 'stone-bust', cat: 'temple' },
  colonne: { en: 'Pillar', fr: 'Colonne', w: 1, h: 1, bloque: true, forme: 'round', icone: 'ionic-column', cat: 'temple' },
  trone: { en: 'Throne', fr: 'Trône', w: 1, h: 1, forme: 'rect', icone: 'stone-throne', cat: 'temple' },
  orgue: { en: 'Organ', fr: 'Orgue', w: 2, h: 1, bloque: true, forme: 'rect', icone: 'pipe-organ', cat: 'temple' },
  pupitre: { en: 'Lectern', fr: 'Pupitre', w: 1, h: 1, forme: 'rect', icone: 'open-book', cat: 'temple' },
  cercueil: { en: 'Coffin', fr: 'Cercueil', w: 1, h: 2, forme: 'rect', icone: 'coffin', cat: 'temple' },
  sarcophage: { en: 'Sarcophagus', fr: 'Sarcophage', w: 1, h: 2, forme: 'rect', icone: 'sarcophagus', cat: 'temple' },
  'pierre-tombale': { en: 'Tombstone', fr: 'Pierre tombale', w: 1, h: 1, forme: 'rect', icone: 'tombstone', cat: 'temple' },
  'cercle-rituel': { en: 'Ritual circle', fr: 'Cercle rituel', w: 3, h: 3, forme: 'flat', icone: 'pentacle', cat: 'temple' },
  escalier: { en: 'Stairs', fr: 'Escalier', w: 1, h: 2, forme: 'flat', icone: 'stairs', cat: 'passage' },
  echelle: { en: 'Ladder', fr: 'Échelle', w: 1, h: 1, forme: 'flat', icone: 'ladder', cat: 'passage' },
  trappe: { en: 'Trapdoor', fr: 'Trappe', w: 1, h: 1, forme: 'flat', icone: 'airtight-hatch', cat: 'passage' },
  puits: { en: 'Well', fr: 'Puits', w: 1, h: 1, forme: 'round', icone: 'well', cat: 'dehors' },
  fontaine: { en: 'Fountain', fr: 'Fontaine', w: 2, h: 2, forme: 'round', icone: 'fountain', cat: 'dehors' },
  arbre: { en: 'Tree', fr: 'Arbre', w: 1, h: 1, bloque: true, forme: 'round', icone: 'oak', cat: 'dehors' },
  plante: { en: 'Potted plant', fr: 'Plante en pot', w: 1, h: 1, forme: 'round', icone: 'flower-pot', cat: 'dehors' },
  'botte-de-foin': { en: 'Hay bale', fr: 'Botte de foin', w: 1, h: 1, forme: 'rect', icone: 'wheat', cat: 'dehors' },
  etal: { en: 'Market stall', fr: 'Étal', w: 2, h: 1, forme: 'rect', icone: 'knapsack', cat: 'dehors' },
  cage: { en: 'Cage', fr: 'Cage', w: 1, h: 1, forme: 'rect', icone: 'cage', cat: 'dehors' },
  mannequin: { en: 'Training dummy', fr: 'Mannequin d’entraînement', w: 1, h: 1, forme: 'round', icone: 'target-dummy', cat: 'dehors' },
  banniere: { en: 'Banner', fr: 'Bannière', w: 1, h: 1, forme: 'flat', icone: 'knight-banner', cat: 'dehors' },
  piano: { en: 'Piano', fr: 'Piano', w: 2, h: 2, forme: 'rect', icone: 'grand-piano', cat: 'salle' },
  // 4.0 (chantier lieux-chateau) : château et fort
  ratelier: { en: 'Weapon rack', fr: 'Râtelier d’armes', w: 2, h: 1, forme: 'rect', icone: 'spears', cat: 'chateau' },
  baliste: { en: 'Ballista', fr: 'Baliste', w: 2, h: 2, forme: 'rect', icone: 'ballista', cat: 'chateau' },
  herse: { en: 'Portcullis', fr: 'Herse', w: 2, h: 1, forme: 'flat', icone: 'dungeon-gate', cat: 'chateau' },
  'pont-levis': { en: 'Drawbridge', fr: 'Pont-levis', w: 2, h: 3, forme: 'flat', icone: 'drawbridge', cat: 'chateau' },
  treuil: { en: 'Winch', fr: 'Treuil', w: 2, h: 1, forme: 'rect', icone: 'gears', cat: 'chateau' },
  chaines: { en: 'Shackles', fr: 'Chaînes', w: 1, h: 1, forme: 'flat', icone: 'manacles', cat: 'chateau' },
  cible: { en: 'Archery target', fr: 'Cible', w: 1, h: 1, forme: 'round', icone: 'archery-target', cat: 'chateau' },
  potager: { en: 'Vegetable bed', fr: 'Carré potager', w: 2, h: 1, forme: 'flat', icone: 'sprout', cat: 'chateau' },
});
export const MOBILIER_IDS = Object.keys(MOBILIER);
/** Familles de mobilier (ordre du choix dans l'éditeur). */
export const MOBILIER_CATS = ['salle', 'reserve', 'chambre', 'feu', 'temple', 'chateau', 'passage', 'dehors'];
/** Icônes game-icons citées par le plan (copiées par scripts/icones.mjs avec celles des fiches). */
export const ICONES_PLAN = Object.freeze([...new Set(Object.values(MOBILIER).map((o) => o.icone))].sort());
export const ROTS = [0, 90, 180, 270];

const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= LIMITS.idLen && /^[A-Za-z0-9_-]+$/.test(v);
const isRef = (v) => typeof v === 'string' && v.length > 0 && v.length <= 64 && /^[A-Za-z0-9_:-]+$/.test(v);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN);
const r1 = (v) => Math.round(v * 10) / 10;

// ------------------------------------------------------------ géométrie des arêtes (cases carrées)
/** Nombre d'arêtes horizontales et verticales d'une grille. */
export const edgeCounts = (g) => ({ nh: (g.rows + 1) * g.cols, nv: g.rows * (g.cols + 1) });
/** Indice de l'arête du haut de la case (c, r) (r = rows : bas de la grille). */
export const hIndex = (g, c, r) => r * g.cols + c;
/** Indice de l'arête de gauche de la case (c, r) (c = cols : bord droit). */
export const vIndex = (g, c, r) => r * (g.cols + 1) + c;
/** Clé d'arête → { o: 'h'|'v', k } ou null. */
export function parseEdgeKey(key) {
  const m = /^([hv])(\d{1,6})$/.exec(String(key ?? ''));
  return m ? { o: m[1], k: Number(m[2]) } : null;
}
/** Arête entre deux cases voisines (côté commun), ou null (pas voisines par un côté). */
export function edgeBetween(g, a, b) {
  const ca = a % g.cols, ra = (a - ca) / g.cols, cb = b % g.cols, rb = (b - cb) / g.cols;
  if (ra === rb && Math.abs(ca - cb) === 1) return { o: 'v', k: vIndex(g, Math.max(ca, cb), ra) };
  if (ca === cb && Math.abs(ra - rb) === 1) return { o: 'h', k: hIndex(g, ca, Math.max(ra, rb)) };
  return null;
}
/** Les deux cases d'une arête : [avant (haut ou gauche), après (bas ou droite)], -1 hors de la grille. */
export function edgeCells(g, o, k) {
  if (o === 'h') {
    const c = k % g.cols, r = (k - c) / g.cols;
    return [r > 0 ? (r - 1) * g.cols + c : -1, r < g.rows ? r * g.cols + c : -1];
  }
  const W = g.cols + 1, c = k % W, r = (k - c) / W;
  return [c > 0 ? r * g.cols + c - 1 : -1, c < g.cols ? r * g.cols + c : -1];
}
/** Segment d'une arête (unités de carte) : [x0, y0, x1, y1]. */
export function edgeSegment(g, o, k) {
  const s = g.cell;
  if (o === 'h') { const c = k % g.cols, r = (k - c) / g.cols; return [g.ox + c * s, g.oy + r * s, g.ox + (c + 1) * s, g.oy + r * s]; }
  const W = g.cols + 1, c = k % W, r = (k - c) / W;
  return [g.ox + c * s, g.oy + r * s, g.ox + c * s, g.oy + (r + 1) * s];
}
/**
 * Arête la plus proche d'un point (unités de carte), à moins de tol × côté d'une case de sa ligne ; null sinon.
 * Sert au toucher de l'éditeur (un doigt vise une arête à un tiers de case près).
 */
export function edgeNear(g, x, y, tol = 0.34) {
  const s = g.cell, u = (x - g.ox) / s, v = (y - g.oy) / s;
  const cu = Math.round(u), rv = Math.round(v);
  const du = Math.abs(u - cu), dv = Math.abs(v - rv);
  const okH = rv >= 0 && rv <= g.rows && u >= 0 && u < g.cols;
  const okV = cu >= 0 && cu <= g.cols && v >= 0 && v < g.rows;
  if (okH && (dv <= du || !okV) && dv <= tol) return { o: 'h', k: hIndex(g, Math.floor(u), rv) };
  if (okV && du <= tol) return { o: 'v', k: vIndex(g, cu, Math.floor(v)) };
  return null;
}
/**
 * Arêtes le long d'un trait de sommet en sommet (coins de cases, colonnes et lignes) : pas à pas horizontal puis vertical
 * (un trait en biais devient un escalier). Renvoie [{ o, k }].
 */
export function edgesAlong(g, c0, r0, c1, r1) {
  const out = [];
  const clampC = (c) => Math.max(0, Math.min(g.cols, c)), clampR = (r) => Math.max(0, Math.min(g.rows, r));
  let c = clampC(c0), r = clampR(r0);
  const tc = clampC(c1), tr = clampR(r1);
  const dx = Math.abs(tc - c), dy = Math.abs(tr - r);
  const n = dx + dy;
  for (let k = 0; k < n; k++) {
    // avance sur l'axe le plus en retard par rapport à la droite idéale
    const doneX = Math.abs(c - clampC(c0)), doneY = Math.abs(r - clampR(r0));
    const goX = dy === 0 || (dx > 0 && (doneX + 0.5) / dx <= (doneY + 0.5) / dy);
    if (goX && c !== tc) { const nc = c + Math.sign(tc - c); if (r >= 0 && r <= g.rows) out.push({ o: 'h', k: hIndex(g, Math.min(c, nc), r) }); c = nc; } else if (r !== tr) { const nr = r + Math.sign(tr - r); out.push({ o: 'v', k: vIndex(g, c, Math.min(r, nr)) }); r = nr; } else if (c !== tc) { const nc = c + Math.sign(tc - c); out.push({ o: 'h', k: hIndex(g, Math.min(c, nc), r) }); c = nc; }
  }
  return out.filter((e) => (e.o === 'h' ? e.k >= 0 && e.k < (g.rows + 1) * g.cols && (e.k % g.cols) < g.cols : e.k >= 0 && e.k < g.rows * (g.cols + 1)));
}
/** Sommet (coin de cases) le plus proche d'un point : [c, r]. */
export const vertexNear = (g, x, y) => [Math.max(0, Math.min(g.cols, Math.round((x - g.ox) / g.cell))), Math.max(0, Math.min(g.rows, Math.round((y - g.oy) / g.cell)))];

// ------------------------------------------------------------ mobilier
/** Emprise d'un objet (colonnes et lignes), rotation comprise : { c, r, w, h }. */
export function itemBox(it) {
  const d = MOBILIER[it.t] || { w: 1, h: 1 };
  const w = Number.isInteger(it.w) ? it.w : d.w, h = Number.isInteger(it.h) ? it.h : d.h;
  const turned = it.rot === 90 || it.rot === 270;
  return { c: it.c, r: it.r, w: turned ? h : w, h: turned ? w : h };
}
/** Cases couvertes par un objet (dans la grille). */
export function itemCells(g, it) {
  const b = itemBox(it), out = [];
  for (let r = b.r; r < b.r + b.h; r++) for (let c = b.c; c < b.c + b.w; c++) if (c >= 0 && r >= 0 && c < g.cols && r < g.rows) out.push(r * g.cols + c);
  return out;
}
/** Objet posé sous une case (le dernier posé d'abord), ou -1. */
export function itemAt(items, c, r) {
  for (let k = (items || []).length - 1; k >= 0; k--) { const b = itemBox(items[k]); if (c >= b.c && c < b.c + b.w && r >= b.r && r < b.r + b.h) return k; }
  return -1;
}
/** Lumière propre d'un objet allumé (cheminée, brasero…) : { bright, dim } ou null. */
export function itemLight(it) {
  const d = MOBILIER[it?.t];
  if (!d?.lum || it.off) return null;
  return { bright: d.lum[0], dim: d.lum[1] };
}

// ------------------------------------------------------------ modèle décodé
/** Plan vide pour une grille : arêtes et sols vides, ni mobilier ni lumière. */
export function emptyPlan(g) {
  const { nh, nv } = edgeCounts(g);
  return { eh: '_'.repeat(nh), ev: '_'.repeat(nv), sol: '_'.repeat(g.n ?? g.cols * g.rows), items: [], lights: [], etage: null };
}
/** data.plan → couches en clair { eh, ev, sol, items, lights, etage } ; plan vide si absent ; erreur si illisible. */
export function decodePlan(p, g) {
  const out = emptyPlan(g);
  if (!p || typeof p !== 'object' || Array.isArray(p) || g.kind !== 'square') return out;
  const { nh, nv } = edgeCounts(g);
  if (p.eh) out.eh = rleDecode(p.eh, nh, EDGE_CODES);
  if (p.ev) out.ev = rleDecode(p.ev, nv, EDGE_CODES);
  if (p.sol) out.sol = rleDecode(p.sol, g.cols * g.rows, SOL_CODES);
  if (Array.isArray(p.items)) out.items = p.items.filter((it) => it && typeof it === 'object' && MOBILIER[it.t]);
  if (Array.isArray(p.lights)) out.lights = p.lights.filter((l) => l && typeof l === 'object');
  if (p.etage && typeof p.etage === 'object') out.etage = p.etage;
  return out;
}
/** Le plan a-t-il un contenu ? (sinon il n'est pas écrit : une carte sans plan reste sans plan). */
export const planHasContent = (pl) => !!pl && (/[^_]/.test(pl.eh || '') || /[^_]/.test(pl.ev || '') || /[^_]/.test(pl.sol || '') || (pl.items || []).length > 0 || (pl.lights || []).length > 0 || !!pl.etage);
/** Couches en clair → data.plan (RLE), ou undefined si le plan est vide. */
export function encodePlan(pl) {
  if (!planHasContent(pl)) return undefined;
  /** @type {Record<string, any>} */
  const out = { v: PLAN_V };
  if (/[^_]/.test(pl.eh)) out.eh = rleEncode(pl.eh);
  if (/[^_]/.test(pl.ev)) out.ev = rleEncode(pl.ev);
  if (/[^_]/.test(pl.sol)) out.sol = rleEncode(pl.sol);
  if (pl.items?.length) out.items = pl.items;
  if (pl.lights?.length) out.lights = pl.lights;
  if (pl.etage) out.etage = pl.etage;
  return out;
}

// ------------------------------------------------------------ validation (écriture par l'auteur ou le MJ)
/** Un objet de mobilier vérifié (erreur lisible sinon). */
export function normalizeItem(it, g = null) {
  if (!it || typeof it !== 'object' || !isId(it.id) || !MOBILIER[it.t]) throw new Error('objet invalide');
  if (!Number.isInteger(it.c) || !Number.isInteger(it.r) || it.c < 0 || it.r < 0 || (g && (it.c >= g.cols || it.r >= g.rows))) throw new Error('objet hors de la carte');
  const out = { id: it.id, t: it.t, c: it.c, r: it.r };
  for (const k of ['w', 'h']) if (it[k] !== undefined) { if (!Number.isInteger(it[k]) || it[k] < 1 || it[k] > 12) throw new Error('objet invalide'); out[k] = it[k]; }
  if (it.rot !== undefined && it.rot !== 0) { if (!ROTS.includes(it.rot)) throw new Error('objet invalide'); out.rot = it.rot; }
  if (it.nom !== undefined && it.nom !== '') { if (typeof it.nom !== 'string' || it.nom.length > PLAN_LIMITS.name) throw new Error('objet invalide'); out.nom = it.nom; }
  if (it.gm) out.gm = true;
  if (it.off) out.off = true;
  if (it.to !== undefined && it.to !== '' && it.to !== null) { if (!isRef(it.to)) throw new Error('objet invalide'); out.to = it.to; }
  return out;
}
/** Une lumière du plan vérifiée. */
export function normalizePlanLight(l) {
  if (!l || typeof l !== 'object' || !isId(l.id)) throw new Error('lumière invalide');
  const x = num(l.x), y = num(l.y), b = num(l.bright ?? 0), d = num(l.dim ?? 0);
  if (![x, y, b, d].every(Number.isFinite) || b < 0 || d < 0 || b > PLAN_LIMITS.ft || d > PLAN_LIMITS.ft || b + d <= 0) throw new Error('lumière invalide');
  return { id: l.id, x: r1(x), y: r1(y), bright: Math.round(b), dim: Math.round(d) };
}
/** Vérifie data.plan avant l'enregistrement (erreur lisible sinon). g : grille de la carte (gridInfo). */
export function validatePlan(p, grid) {
  if (p === undefined || p === null) return;
  if (typeof p !== 'object' || Array.isArray(p)) throw new Error('plan invalide');
  if (!grid) throw new Error('plan sans grille');
  const g = gridInfo(grid);
  if (g.kind !== 'square') throw new Error('plan : cases carrées seulement');
  const { nh, nv } = edgeCounts(g);
  if (p.eh !== undefined) rleDecode(p.eh, nh, EDGE_CODES);
  if (p.ev !== undefined) rleDecode(p.ev, nv, EDGE_CODES);
  if (p.sol !== undefined) rleDecode(p.sol, g.n, SOL_CODES);
  if (p.items !== undefined) {
    if (!Array.isArray(p.items) || p.items.length > PLAN_LIMITS.items) throw new Error('trop d’objets');
    const ids = new Set();
    for (const it of p.items) { const n = normalizeItem(it, g); if (ids.has(n.id)) throw new Error('objet en double'); ids.add(n.id); }
  }
  if (p.lights !== undefined) {
    if (!Array.isArray(p.lights) || p.lights.length > PLAN_LIMITS.lights) throw new Error('trop de lumières');
    for (const l of p.lights) normalizePlanLight(l);
  }
  if (p.etage !== undefined && p.etage !== null) {
    const e = p.etage;
    if (typeof e !== 'object' || !isId(e.b) || !Number.isInteger(e.n) || e.n < -9 || e.n > 99) throw new Error('étage invalide');
    if (e.nom !== undefined && (typeof e.nom !== 'string' || e.nom.length > PLAN_LIMITS.name)) throw new Error('étage invalide');
  }
}

// ------------------------------------------------------------ portes en jeu
/** États de porte en jeu, vérifiés (board.doors) : { clé: lettre de porte } ; undefined si vide. */
export function normalizeDoors(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return undefined;
  const out = {};
  let n = 0;
  for (const [k, v] of Object.entries(d)) {
    if (!parseEdgeKey(k) || !isDoorCode(v)) continue;
    if (++n > PLAN_LIMITS.doors) throw new Error('trop de portes');
    out[k] = v;
  }
  return n ? out : undefined;
}
/**
 * Lettre en vigueur d'une arête : l'état en jeu d'une porte l'emporte sur l'état préparé (seulement sur une porte).
 * onWall : aussi sur un mur — plan projeté d'un joueur, où une porte secrète est un mur ; le serveur ne lui envoie un état
 * en jeu (projectDoors) que sur une vraie porte du plan complet.
 */
export const effectiveEdge = (planCode, override, onWall = false) => ((isDoorCode(planCode) || (onWall && planCode === EDGE.wall)) && isDoorCode(override) ? override : planCode);
/** Arêtes en vigueur (état en jeu appliqué) : { eh, ev } en clair. onWall : voir effectiveEdge. */
export function effectiveEdges(pl, doors, onWall = false) {
  if (!doors || !pl) return { eh: pl?.eh || '', ev: pl?.ev || '' };
  const eh = pl.eh.split(''), ev = pl.ev.split('');
  for (const [key, v] of Object.entries(doors)) {
    const e = parseEdgeKey(key);
    if (!e) continue;
    const arr = e.o === 'h' ? eh : ev;
    if (e.k < arr.length) arr[e.k] = effectiveEdge(arr[e.k], v, onWall);
  }
  return { eh: eh.join(''), ev: ev.join('') };
}
/** Portes du plan (en vigueur) : [{ key, o, k, code, cells: [a, b] }]. */
export function doorsOf(g, pl, doors = null) {
  const { eh, ev } = effectiveEdges(pl, doors);
  const out = [];
  for (const [o, s] of [['h', eh], ['v', ev]]) for (let k = 0; k < s.length; k++) if (isDoorCode(s[k])) out.push({ key: o + k, o, k, code: s[k], cells: edgeCells(g, o, k) });
  return out;
}

// ------------------------------------------------------------ vision : ce qui arrête la vue
/**
 * Ce qui arrête la vue et la lumière dans un plan (portes en jeu appliquées) : { h, v } (Uint8Array, 1 = arête opaque)
 * et cells (cases couvertes par un objet qui bloque la vue), ou null sans plan.
 */
export function sightBlocking(g, pl, doors = null, onWall = false) {
  if (!pl || g.kind !== 'square') return null;
  const { eh, ev } = effectiveEdges(pl, doors, onWall);
  const { nh, nv } = edgeCounts(g);
  if (eh.length !== nh || ev.length !== nv) return null;
  const h = new Uint8Array(nh), v = new Uint8Array(nv);
  let any = false;
  for (let k = 0; k < nh; k++) if (edgeBlocksSight(eh[k])) { h[k] = 1; any = true; }
  for (let k = 0; k < nv; k++) if (edgeBlocksSight(ev[k])) { v[k] = 1; any = true; }
  const cells = [];
  for (const it of pl.items || []) if (MOBILIER[it.t]?.bloque) cells.push(...itemCells(g, it));
  return any || cells.length ? { h, v, cells, any } : null;
}
// ------------------------------------------------------------ passage : ce qui arrête un jeton (finitions-c)
/**
 * Bords d'un plan qui arrêtent le passage d'un jeton (portes en jeu appliquées) : mur fin, fenêtre, porte fermée,
 * verrouillée ou secrète (edgeBlocksMove) ; { g, h, v } (Uint8Array, 1 = infranchissable), ou null (pas de plan, cases
 * qui ne sont pas carrées, ou rien n'y arrête le passage). onWall : voir effectiveEdge (plan projeté d'un joueur).
 */
export function moveBlocking(g, pl, doors = null, onWall = false) {
  if (!pl || g?.kind !== 'square') return null;
  const { eh, ev } = effectiveEdges(pl, doors, onWall);
  const { nh, nv } = edgeCounts(g);
  if (eh.length !== nh || ev.length !== nv) return null;
  const h = new Uint8Array(nh), v = new Uint8Array(nv);
  let any = false;
  for (let k = 0; k < nh; k++) if (edgeBlocksMove(eh[k])) { h[k] = 1; any = true; }
  for (let k = 0; k < nv; k++) if (edgeBlocksMove(ev[k])) { v[k] = 1; any = true; }
  return any ? { g, h, v } : null;
}
/** Le côté commun de deux cases voisines est-il fermé ? (deux cases qui ne partagent pas de côté : oui) */
const sideClosed = (bl, a, b) => { const e = edgeBetween(bl.g, a, b); return !e || (e.o === 'h' ? bl.h[e.k] : bl.v[e.k]) === 1; };
/**
 * Un pas d'une case à sa voisine franchit-il un passage fermé ? Par un côté : le bord commun ; en diagonale (une case
 * selon les règles 2024, par le coin) : libre si l'un des deux détours par les côtés l'est (on ne se faufile pas entre deux
 * murs qui se touchent au coin). Même case : non ; deux cases qui ne se touchent pas : oui (ce n'est pas un pas).
 */
export function stepBlocked(bl, a, b) {
  if (a === b) return false;
  const W = bl.g.cols;
  const ca = a % W, ra = (a - ca) / W, cb = b % W, rb = (b - cb) / W;
  if (Math.abs(cb - ca) > 1 || Math.abs(rb - ra) > 1) return true;
  if (ca === cb || ra === rb) return sideClosed(bl, a, b);
  const parC = ra * W + cb, parR = rb * W + ca;
  return (sideClosed(bl, a, parC) || sideClosed(bl, parC, b)) && (sideClosed(bl, a, parR) || sideClosed(bl, parR, b));
}
/** Cases d'un trait droit de la case a à la case b, de proche en proche (chaque pas par un côté ou un coin), a et b comprises. */
export function cellsAlong(g, a, b) {
  const W = g.cols;
  const c0 = a % W, rr0 = (a - c0) / W, c1 = b % W, rr1 = (b - c1) / W;
  const n = Math.max(Math.abs(c1 - c0), Math.abs(rr1 - rr0));
  const out = [a];
  for (let i = 1; i <= n; i++) {
    const k = Math.round(rr0 + ((rr1 - rr0) * i) / n) * W + Math.round(c0 + ((c1 - c0) * i) / n);
    if (k !== out[out.length - 1]) out.push(k);
  }
  return out;
}
/**
 * Trajet d'un jeton, case à case : jalons [départ, cases traversées pendant le glisser…, arrivée] (deux jalons qui ne se
 * touchent pas sont reliés en ligne droite). Rend la première case qu'il n'atteint qu'en franchissant un passage fermé,
 * ou -1 si le trajet est libre.
 */
export function pathBlockedAt(bl, jalons) {
  let prev = -1;
  for (const j of jalons) {
    if (prev >= 0 && j !== prev) {
      const seg = cellsAlong(bl.g, prev, j);
      for (let i = 1; i < seg.length; i++) if (stepBlocked(bl, seg[i - 1], seg[i])) return seg[i];
    }
    prev = j;
  }
  return -1;
}

/** Lumières d'un plan (posées à l'import, et objets allumés : cheminée, brasero…) au format des lumières du plateau. */
export function planLights(g, pl) {
  const out = [];
  if (!pl) return out;
  for (const l of pl.lights || []) out.push({ id: `pl-${l.id}`, kind: 'custom', x: l.x, y: l.y, bright: l.bright, dim: l.dim });
  for (const it of pl.items || []) {
    const L = itemLight(it);
    if (!L) continue;
    const b = itemBox(it);
    out.push({ id: `pi-${it.id}`, kind: 'custom', x: r1(g.ox + (b.c + b.w / 2) * g.cell), y: r1(g.oy + (b.r + b.h / 2) * g.cell), ...L });
  }
  return out;
}

// ------------------------------------------------------------ projection (joueurs, écran de table)
const hideCode = (ch) => (ch === 's' ? 'w' : ch === 'l' ? 'd' : ch);
/**
 * Plan tel qu'un lecteur qui n'est ni l'auteur ni MJ doit le recevoir : portes secrètes en murs, portes verrouillées en
 * portes fermées, mobilier « MJ » et liens d'escalier retirés ; sous le brouillard (rev : « r »/« h » par case, null
 * sans brouillard), seules les arêtes qui touchent une case révélée, les sols, objets et lumières des cases révélées.
 * Toute donnée illisible est retirée.
 */
export function projectPlan(p, grid, rev = null) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return undefined;
  try {
    const g = gridInfo(grid);
    const pl = decodePlan(p, g);
    const shown = (i) => i >= 0 && (!rev || rev[i] === 'r');
    const edges = (s, o) => { const a = s.split(''); for (let k = 0; k < a.length; k++) { if (a[k] === '_') continue; const [x, y] = edgeCells(g, o, k); a[k] = shown(x) || shown(y) ? hideCode(a[k]) : '_'; } return a.join(''); };
    const sol = rev ? pl.sol.split('').map((ch, i) => (shown(i) ? ch : '_')).join('') : pl.sol;
    const items = pl.items.filter((it) => !it.gm && itemCells(g, it).some(shown)).map(({ to: _to, gm: _gm, ...it }) => it);
    const lights = pl.lights.filter((l) => shown(cellAt(g, num(l.x), num(l.y))));
    return encodePlan({ eh: edges(pl.eh, 'h'), ev: edges(pl.ev, 'v'), sol, items, lights, etage: pl.etage }) || undefined;
  } catch { return undefined; }
}
/** États des portes en jeu tels qu'un joueur les reçoit (verrouillée ou secrète → fermée ; arêtes des cases révélées). */
export function projectDoors(doors, grid, rev = null, plan = null) {
  if (!doors) return undefined;
  let g;
  try { g = gridInfo(grid); } catch { return undefined; }
  let full = null;
  try { full = plan ? decodePlan(plan, g) : null; } catch { return undefined; }
  const out = {};
  for (const [key, v] of Object.entries(doors)) {
    const e = parseEdgeKey(key);
    if (!e) continue;
    // seulement une vraie porte du plan (un état resté sur un bord redessiné en mur ne dit rien au joueur)
    if (full && !isDoorCode((e.o === 'h' ? full.eh : full.ev)[e.k])) continue;
    const [a, b] = edgeCells(g, e.o, e.k);
    if (rev && !((a >= 0 && rev[a] === 'r') || (b >= 0 && rev[b] === 'r'))) continue;
    // remise en « secrète » : rien (le joueur garde le mur de son plan) ; verrouillée : une porte fermée
    if (v === 's') continue;
    out[key] = v === 'l' ? 'd' : v;
  }
  return Object.keys(out).length ? out : undefined;
}

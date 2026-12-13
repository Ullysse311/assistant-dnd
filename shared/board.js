/* Cartes 2.2 (chantier « combat ») : plateau de jeu posé sur une carte quadrillée — jetons (personnages des joueurs,
   monstres et PNJ, trésors, pièges, objets, marqueurs), gabarits de zone partagés, réglages (déplacement par les
   joueurs, échelle d'une case, carte montrée sur l'écran de table). Partagé par le serveur (services/board.js :
   validation, opérations, PROJECTION avant tout envoi) et le client (rendu, glisser, règle de mesure, gabarits).

   map.data.board (facultatif ; jamais écrit par PATCH de l'entrée, jamais servi avec elle : routes /board) :
     tokens    [{ id, k (KINDS), name, x, y (centre, unités de carte), size (SIZES), color?, hidden?: true,
                  ctrl? (userId du joueur qui peut le déplacer), charId?, combatantId?, srd? (monstre du SRD : MJ
                  seulement), note? (MJ seulement), cr? (créature d'un personnage « idPerso:idCréature », 2.5 J3),
                  fl? (suivant ou mercenaire : identifiant de son entrée, 2.9 M12) }]
     templates [{ id, shape (SHAPES), x, y (point d'origine), dir (degrés), size (pieds), color? }]
     playersMove  bool : un joueur déplace son propre jeton (ctrl === lui)
     ft        pieds par case (5 par défaut)
     tv, tvAt  carte montrée sur l'écran de table (la plus récente l'emporte)
     vision    (2.5, M9) vision et lumière : format et calcul dans shared/vision.js
     doors     (4.0, plans-lieux) { clé d'arête: lettre de porte } état en jeu des portes du plan (shared/plan.js), qui
               l'emporte sur l'état préparé dans l'éditeur ; écrit par l'opération door { edges, state } (auteur ou MJ)
     meteo     (4.0, immersion-cartes) false : le MJ coupe la météo et l'heure sur cette carte (ni pluie, ni nuit ; les
               feux et l'eau vivent toujours) ; absent : la carte suit la météo et l'heure de la campagne
   Projection (lecteur qui n'est ni l'auteur ni MJ, écran de table) : jetons cachés retirés, jetons liés à un
   combattant caché retirés, jetons qui ne sont pas des personnages de joueurs (ni leurs créatures) posés sur une case sous le brouillard
   retirés, notes du MJ et monstre du SRD retirés (un jeton « Silhouette » ne trahit pas le vampire) ; vision activée :
   jetons (sauf personnages des joueurs et leurs créatures) hors de la vue du groupe retirés aussi. */
import { cellAt, cellCenter, cellDistance, gridInfo, rleDecode, REV_CODES, LIMITS } from './mapdata.js';
import { normalizeVision, applyVisionOp, projectVision, sightRle, litRle } from './vision.js';
import { normalizeDoors, projectDoors, parseEdgeKey, isDoorCode, PLAN_LIMITS, pathBlockedAt } from './plan.js';
// 3.0 (combat-direct) : couleurs et initiales dans un module sans dépendance (présence vivante, socle du client)
import { COLORS, KIND_COLOR, playerColor, initials } from './board-couleurs.js';
export { COLORS, KIND_COLOR, playerColor, initials };

export const KINDS = ['pc', 'npc', 'monster', 'treasure', 'trap', 'object', 'marker'];
/** Taille d'une créature (SRD : Tiny … Gargantuan) → cases couvertes de côté (Très petite : un demi-jeton). */
export const SIZES = { T: 0.5, S: 1, M: 1, L: 2, H: 3, G: 4 };
export const SIZE_IDS = Object.keys(SIZES);
export const SHAPES = ['cone', 'sphere', 'line', 'cube'];
/** 3.1 (carte vivante, VP29) : types de dégâts d'un gabarit de sort (effet joué, couleur) ; VP8 : sols au choix du MJ. */
export const TPL_FX = ['fire', 'cold', 'lightning', 'acid', 'necrotic', 'radiant', 'psychic', 'thunder', 'force', 'poison'];
export const BOARD_SOLS = ['pierre', 'bois', 'sable', 'herbe', 'terre'];
export const COLOR_IDS = Object.keys(COLORS);
export const BOARD_LIMITS = { tokens: 300, templates: 40, name: 60, note: 500, ft: 5280, tplFt: 1000, path: 400 };

const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= LIMITS.idLen && /^[A-Za-z0-9_-]+$/.test(v);
const isRef = (v) => typeof v === 'string' && v.length > 0 && v.length <= 64 && /^[A-Za-z0-9_:-]+$/.test(v);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN);
const r1 = (v) => Math.round(v * 10) / 10;

/** Couleur CSS d'un jeton (couleur choisie, sinon celle de son genre). */
export const tokenColor = (t) => COLORS[t?.color] || (typeof t?.color === 'string' && /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : COLORS[KIND_COLOR[t?.k] || 'slate']);

/** Taille SRD d'un monstre (« Large », « Medium or Small ») → identifiant de taille d'un jeton (M par défaut). */
export function sizeFromSrd(sz) {
  const w = String(sz || '').trim().toLowerCase().split(/[\s,]+/)[0];
  return { tiny: 'T', small: 'S', medium: 'M', large: 'L', huge: 'H', gargantuan: 'G' }[w] || 'M';
}
/** Nom libre pour un nouveau jeton : « Gobelin », puis « Gobelin 2 », « Gobelin 3 »… (selon les noms déjà posés). */
export function nextName(base, names) {
  const b = String(base || '').trim().replace(/\s+\d+$/, '');
  if (!b) return '';
  const list = (names || []).map((n) => String(n || '').trim());
  let max = 0;
  for (const n of list) {
    if (n === b) max = Math.max(max, 1);
    const mm = n.startsWith(b + ' ') ? n.slice(b.length + 1).match(/^(\d+)$/) : null;
    if (mm) max = Math.max(max, Number(mm[1]));
  }
  return max ? `${b} ${max + 1}` : b;
}
/**
 * count cases libres les plus proches de start (blocked(i) : case interdite ou occupée), de la plus proche à la plus lointaine.
 * @param {any} g
 * @param {number} start
 * @param {number} count
 * @param {(i: number) => boolean} [blocked]
 */
export function nearestFree(g, start, count, blocked = () => false) {
  if (start < 0 || start >= g.n) start = 0;
  const all = [];
  for (let i = 0; i < g.n; i++) if (!blocked(i)) all.push([cellDistance(g, start, i), i]);
  all.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return all.slice(0, Math.max(0, count)).map((x) => x[1]);
}

/**
 * Jeton tiré d'un combattant du combat partagé (lien combatantId) : personnage d'un joueur (il le contrôle, à sa couleur),
 * allié (PNJ) ou adversaire (monstre) ; un combattant caché donne un jeton caché. Les actions de repaire n'ont pas de jeton.
 */
export function tokenFromCombatant(c, { id, x, y, size = 'M' }) {
  if (!c || c.kind === 'lair') return null;
  const k = c.kind === 'pc' ? 'pc' : c.kind === 'ally' ? 'npc' : 'monster';
  const t = { id, k, name: String(c.name || '').slice(0, BOARD_LIMITS.name), x, y, size: SIZE_IDS.includes(size) ? size : 'M', combatantId: c.id };
  if (c.kind === 'pc' && c.ownerId) { t.ctrl = c.ownerId; t.color = playerColor(c.ownerId); }
  if (c.kind === 'pc' && c.characterId) t.charId = c.characterId;
  // créature d'un personnage (2.5, J3) : son joueur la déplace, à sa couleur
  if (c.creature?.charId && c.creature?.id) { t.cr = `${c.creature.charId}:${c.creature.id}`; if (c.ownerId) { t.ctrl = c.ownerId; t.color = playerColor(c.ownerId); } }
  // suivant ou mercenaire (2.9, M12) : le joueur à qui le MJ l'a confié le déplace, à sa couleur
  if (c.follower?.id && isRef(c.follower.id)) { t.fl = c.follower.id; if (c.ownerId) { t.ctrl = c.ownerId; t.color = playerColor(c.ownerId); } }
  if (c.srd?.id && isRef(c.srd.id)) t.srd = c.srd.id;
  if (c.hidden) t.hidden = true;
  return t;
}

/** Distance (unités de carte) entre deux centres de cases voisines. */
export const stepOf = (g) => (g.kind === 'square' ? g.cell : g.cell * Math.sqrt(3));
/** Pieds par case de la carte (5 par défaut). */
/** Pieds par case du plateau ; def : valeur d'un plateau qui n'en a pas (4.0.2 : 10 sur un plan de ville, shared/echelle.js). */
/** Pieds par case d'un plateau neuf sur cette carte (données enregistrées) : 10 sur un plan de ville (4.0, lieux-ville), 5 ailleurs. */
export const ftDefautCarte = (data) => (data && data.ville && typeof data.ville === 'object' && !Array.isArray(data.ville) && data.grid?.kind === 'square' ? 10 : 5);
export const ftOf = (board, def = 5) => { const v = num(board?.ft); return v > 0 && v <= BOARD_LIMITS.ft ? v : def; };

/**
 * Centre d'un jeton posé au point (x, y) : sur le centre d'une case (taille impaire, hexagones), ou sur le coin commun
 * de quatre cases (cases carrées, taille paire : un Grand couvre 2 × 2 cases). Renvoie [x, y] ou null hors de la grille.
 */
export function snapToken(g, x, y, size = 'M') {
  const span = SIZES[size] || 1;
  if (g.kind === 'square' && span >= 2 && span % 2 === 0) {
    const c = Math.round((x - g.ox) / g.cell), r = Math.round((y - g.oy) / g.cell);
    const h = span / 2;
    const cc = Math.max(h, Math.min(g.cols - h, c)), rr = Math.max(h, Math.min(g.rows - h, r));
    return [r1(g.ox + cc * g.cell), r1(g.oy + rr * g.cell)];
  }
  const i = cellAt(g, x, y);
  if (i < 0) return null;
  const [cx, cy] = cellCenter(g, i);
  return [r1(cx), r1(cy)];
}
/** Cases couvertes par un jeton (empreinte au sol). */
export function tokenCells(g, t) {
  const span = SIZES[t.size] || 1;
  if (span <= 1) { const i = cellAt(g, t.x, t.y); return i >= 0 ? [i] : []; }
  const out = [];
  if (g.kind === 'square') {
    const h = (span * g.cell) / 2;
    for (let y = t.y - h + g.cell / 2; y < t.y + h; y += g.cell) for (let x = t.x - h + g.cell / 2; x < t.x + h; x += g.cell) { const i = cellAt(g, x, y); if (i >= 0) out.push(i); }
    return out;
  }
  const c = cellAt(g, t.x, t.y);
  if (c < 0) return out;
  const rad = Math.floor(span / 2);
  for (let i = 0; i < g.n; i++) if (cellDistance(g, c, i) <= rad) out.push(i);
  return out;
}
/** Diamètre affiché d'un jeton (unités de carte). */
export const tokenDiameter = (g, t) => (SIZES[t.size] || 1) * stepOf(g) * 0.92;

/** Règle de mesure : distance en cases (diagonale = une case, règles 2024 ; hexagones : distance hexagonale), pieds, mètres. */
export function measure(g, a, b, board = null) {
  if (a < 0 || b < 0) return null;
  const cells = cellDistance(g, a, b);
  const ft = cells * ftOf(board);
  return { cells, ft, m: Math.round(ft * 0.3 * 10) / 10 };
}

/**
 * Cases touchées par un gabarit (centre de la case dans la zone, comme sur une grille de table) : sphère (rayon autour
 * du point), cube (côté, une face sur le point d'origine, vers dir), cône (longueur = largeur au bout, depuis le point
 * vers dir), ligne (longueur, 5 pieds de large, depuis le point vers dir).
 */
export function templateCells(g, tpl, board = null) {
  const k = stepOf(g) / ftOf(board); // unités de carte par pied
  const L = Math.max(1, num(tpl.size) || 0) * k;
  const a = ((num(tpl.dir) || 0) * Math.PI) / 180;
  const ux = Math.cos(a), uy = Math.sin(a);
  const out = [];
  for (let i = 0; i < g.n; i++) {
    const [cx, cy] = cellCenter(g, i);
    const dx = cx - tpl.x, dy = cy - tpl.y;
    const along = dx * ux + dy * uy, across = -dx * uy + dy * ux;
    let hit = false;
    if (tpl.shape === 'sphere') hit = Math.hypot(dx, dy) <= L + 1e-6;
    else if (tpl.shape === 'cube') hit = along >= -1e-6 && along <= L + 1e-6 && Math.abs(across) <= L / 2 + 1e-6;
    else if (tpl.shape === 'line') hit = along >= -1e-6 && along <= L + 1e-6 && Math.abs(across) <= (5 * k) / 2 + 1e-6;
    else if (tpl.shape === 'cone') hit = along > 1e-6 && along <= L + 1e-6 && Math.abs(across) <= along / 2 + 1e-6;
    if (hit) out.push(i);
  }
  return out;
}

/** Jetons touchés par un gabarit : au moins une case de leur emprise dans la zone (dégâts de zone, 2.3). */
export function tokensInTemplate(g, tpl, tokens, board = null) {
  const cells = new Set(templateCells(g, tpl, board));
  return (tokens || []).filter((t) => tokenCells(g, t).some((i) => cells.has(i)));
}
/**
 * Combattants du combat en cours sous un gabarit : jeton lié à un combattant, ou jeton d'un personnage dont le
 * combattant porte le même personnage.
 */
export function combatantsInTemplate(g, tpl, tokens, order, board = null) {
  const ids = new Set();
  for (const t of tokensInTemplate(g, tpl, tokens, board)) {
    const c = (order || []).find((x) => (t.combatantId && x.id === t.combatantId) || (t.charId && x.characterId === t.charId) || (t.cr && x.creature && `${x.creature.charId}:${x.creature.id}` === t.cr));
    if (c && c.kind !== 'lair') ids.add(c.id);
  }
  return [...ids];
}

// ------------------------------------------------------------ validation
function cleanColor(v) {
  if (v === undefined || v === null || v === '') return undefined;
  if (COLOR_IDS.includes(v) || (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v))) return v;
  throw new Error('couleur inconnue');
}
/** Jeton vérifié et normalisé (erreur lisible sinon). w, h : étendue de la carte. */
export function normalizeToken(t, { w = 1e6, h = 1e6 } = {}) {
  if (!t || typeof t !== 'object') throw new Error('jeton invalide');
  if (!isId(t.id)) throw new Error('jeton invalide');
  const k = KINDS.includes(t.k) ? t.k : null;
  if (!k) throw new Error('genre de jeton inconnu');
  const x = num(t.x), y = num(t.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < -1 || y < -1 || x > w + 1 || y > h + 1) throw new Error('position hors de la carte');
  const size = SIZE_IDS.includes(t.size) ? t.size : 'M';
  const out = { id: t.id, k, name: String(t.name ?? '').slice(0, BOARD_LIMITS.name), x: r1(x), y: r1(y), size };
  const color = cleanColor(t.color); if (color) out.color = color;
  if (t.hidden) out.hidden = true;
  for (const key of ['ctrl', 'charId', 'combatantId', 'srd', 'cr', 'fl']) if (t[key] !== undefined && t[key] !== null && t[key] !== '') { if (!isRef(t[key])) throw new Error('jeton invalide'); out[key] = t[key]; }
  if (t.note) out.note = String(t.note).slice(0, BOARD_LIMITS.note);
  return out;
}
export function normalizeTemplate(tpl, { w = 1e6, h = 1e6 } = {}) {
  if (!tpl || typeof tpl !== 'object' || !isId(tpl.id) || !SHAPES.includes(tpl.shape)) throw new Error('gabarit invalide');
  const x = num(tpl.x), y = num(tpl.y), size = num(tpl.size), dir = num(tpl.dir ?? 0);
  if (![x, y, size, dir].every(Number.isFinite) || x < -1 || y < -1 || x > w + 1 || y > h + 1 || size < 1 || size > BOARD_LIMITS.tplFt) throw new Error('gabarit invalide');
  const out = { id: tpl.id, shape: tpl.shape, x: r1(x), y: r1(y), size: Math.round(size), dir: Math.round((((dir % 360) + 360) % 360) * 10) / 10 };
  const color = cleanColor(tpl.color); if (color) out.color = color;
  // 3.1 (VP29) : sort du gabarit (type de dégâts, nom montré, rayon : nombre de projectiles d'une ligne)
  if (TPL_FX.includes(tpl.fx)) out.fx = tpl.fx;
  if (typeof tpl.sp === 'string' && tpl.sp.trim()) out.sp = tpl.sp.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  const ray = Math.round(num(tpl.ray));
  if (tpl.shape === 'line' && ray >= 1 && ray <= 10) out.ray = ray;
  return out;
}
/** Plateau vérifié (forme stockée) ; un plateau absent donne un plateau vide. */
export function normalizeBoard(b, ext = {}) {
  const src = b && typeof b === 'object' && !Array.isArray(b) ? b : {};
  const tokens = Array.isArray(src.tokens) ? src.tokens : [];
  const templates = Array.isArray(src.templates) ? src.templates : [];
  if (tokens.length > BOARD_LIMITS.tokens) throw new Error('trop de jetons');
  if (templates.length > BOARD_LIMITS.templates) throw new Error('trop de gabarits');
  const out = { tokens: tokens.map((t) => normalizeToken(t, ext)), templates: templates.map((t) => normalizeTemplate(t, ext)), playersMove: !!src.playersMove, ft: ftOf(src, ext.ftDefaut > 0 ? ext.ftDefaut : 5) };
  if (src.tv) { out.tv = true; if (typeof src.tvAt === 'string') out.tvAt = src.tvAt.slice(0, 40); }
  if (BOARD_SOLS.includes(src.sol)) out.sol = src.sol;
  if (src.meteo === false) out.meteo = false;
  const vision = normalizeVision(src.vision, ext, out.tokens);
  if (vision) out.vision = vision;
  const doors = normalizeDoors(src.doors);
  if (doors) out.doors = doors;
  const ids = new Set();
  for (const t of out.tokens) { if (ids.has(t.id)) throw new Error('jeton en double'); ids.add(t.id); }
  return out;
}

// ------------------------------------------------------------ projection
/**
 * Plateau tel qu'un lecteur doit le recevoir. full : auteur de la carte ou MJ (tout). Sinon : jetons cachés, liés à un
 * combattant caché, ou (sauf personnages des joueurs) posés sur une case sous le brouillard retirés ; notes retirées.
 * mapData : data de la carte (pour le brouillard) ; hiddenCombatants : identifiants des combattants cachés du combat en
 * cours. Toute donnée illisible est retirée.
 */
export function projectBoard(board, { full = false, mapData = null, hiddenCombatants = null, sight = null } = {}) {
  let b;
  const ftDefaut = ftDefautCarte(mapData); // 4.0.2 : un plan de ville compte 10 pieds par case, comme son échelle
  try { b = normalizeBoard(board, { ftDefaut }); } catch { b = normalizeBoard(null, { ftDefaut }); }
  // vision (2.5) : sight = vue du groupe calculée avec toute la carte (services/vision.js) ; { level, lit, eyes, ambient, clock }
  if (full) return b.vision && sight?.level ? { ...b, sight: sightRle(sight.level), lit: litRle(sight.lit), eyes: sight.eyes, amb: sight.ambient } : b;
  /** @type {(t: any) => boolean} */
  let shownAt = () => true;
  let rev = null;
  if (mapData && mapData.fog && mapData.fog.on) {
    try {
      const g = gridInfo(mapData.grid);
      const r = mapData.fog.rev ? rleDecode(mapData.fog.rev, g.n, REV_CODES) : 'h'.repeat(g.n);
      rev = r;
      shownAt = (t) => { const i = cellAt(g, t.x, t.y); return i >= 0 && r[i] === 'r'; };
    } catch { shownAt = () => false; }
  }
  // vision activée : un jeton (autre qu'un personnage) n'est envoyé que si une case de son emprise est vue par le
  // groupe (et révélée) ; sans vue calculable, aucun (on n'envoie jamais plus que ce que voit le groupe)
  /** @type {(t: any) => boolean} */
  let seen = () => true;
  let level = null, vg = null;
  if (b.vision?.on) {
    try { vg = gridInfo(mapData?.grid); if (sight?.level?.length === vg.n) level = rev ? sight.level.map((x, i) => (rev[i] === 'r' ? x : 0)) : sight.level; } catch { level = null; }
    seen = level ? (t) => tokenCells(vg, t).some((i) => level[i] > 0) : () => false;
  }
  const hc = hiddenCombatants instanceof Set ? hiddenCombatants : new Set(hiddenCombatants || []);
  const tokens = b.tokens
    .filter((t) => !t.hidden && !(t.combatantId && hc.has(t.combatantId)) && (t.k === 'pc' || t.cr || t.fl || (shownAt(t) && seen(t))))
    .map(({ note: _n, srd: _s, ...t }) => t);
  // 3.1 : un gabarit n'est envoyé que s'il touche une case que le groupe voit (révélée ; vue quand la vision est active) :
  // posé dans le noir, il ne dit rien de ce qui s'y trouve (ni effet, ni nom de sort)
  /** @type {(tp: any) => boolean} */
  let tplShown = () => true;
  if (rev || b.vision?.on) {
    try {
      const g = vg || gridInfo(mapData?.grid);
      tplShown = (tp) => templateCells(g, tp, b).some((i) => (b.vision?.on ? !!level && level[i] > 0 : rev[i] === 'r'));
    } catch { tplShown = () => false; }
  }
  const out = { tokens, templates: b.templates.filter(tplShown), playersMove: b.playersMove, ft: b.ft };
  // 4.0 (plans-lieux) : portes en jeu des cases révélées, vraies portes du plan seulement (verrouillée : fermée ; remise
  // en secrète : rien, le joueur garde le mur de son plan)
  if (b.doors && mapData?.grid) { const d = projectDoors(b.doors, mapData.grid, rev, mapData.plan || null); if (d) out.doors = d; }
  if (b.tv) out.tv = true;
  if (b.sol) out.sol = b.sol;
  if (b.meteo === false) out.meteo = false;
  if (b.vision?.on) {
    const shownIds = new Set(tokens.map((t) => t.id));
    out.vision = projectVision(b.vision, { level, g: vg, shownIds, tokensById: new Map(tokens.map((t) => [t.id, t])), clock: sight?.clock });
    if (level) out.sight = sightRle(level);
  }
  return out;
}

// ------------------------------------------------------------ opérations
/** Erreur d'opération : code (traduit par le serveur) et message français. */
export class BoardError extends Error { constructor(code, message) { super(message); this.code = code; } }
const deny = (msg = 'Seul le MJ ou l’auteur de la carte modifie ce plateau.') => { throw new BoardError('forbidden', msg); };
const missing = () => { throw new BoardError('not_found', 'Jeton introuvable.'); };
const badInput = (e) => { throw new BoardError('bad_board', e?.message || 'Plateau illisible.'); };

/**
 * Applique une opération au plateau (forme stockée) et renvoie le nouveau plateau. who : { full (auteur ou MJ),
 * userId, canWrite (rôle joueur ou MJ : un invité ne déplace rien) } ; ext : { w, h } étendue de la carte ; at : date ISO.
 * Ops : add { tokens }, move { id, x, y }, update { id, patch }, remove { ids }, settings { playersMove, ft, tv, sol, meteo },
 * tplAdd { tpl }, tplRemove { ids }, clear { what: 'tokens'|'templates' }, link { links: [{ id, combatantId }] } (jetons
 * reliés aux combattants d'un combat lancé depuis la carte), reveal { ids } (jetons cachés montrés d'un geste ; sans ids :
 * tous, sauf les pièges) ; vision, light, unlight, door, eye : vision et lumière (shared/vision.js applyVisionOp) ;
 * door { edges, state ('d'|'o'|'l'|'s', null : état préparé) } : portes d'un plan (4.0).
 */
export function applyBoardOp(board, op, who, ext = {}, at = new Date().toISOString()) {
  const b = normalizeBoard(board, ext);
  const o = op && typeof op === 'object' ? op : {};
  const full = !!who?.full;
  const find = (id) => b.tokens.find((t) => t.id === id) || missing();
  try {
    switch (o.op) {
      case 'add': {
        if (!full) deny();
        const list = (Array.isArray(o.tokens) ? o.tokens : [o.token]).filter(Boolean);
        if (!list.length) throw new Error('aucun jeton');
        if (b.tokens.length + list.length > BOARD_LIMITS.tokens) throw new Error('trop de jetons');
        for (const t of list) {
          const n = normalizeToken(t, ext);
          if (b.tokens.some((x) => x.id === n.id)) throw new Error('jeton en double');
          b.tokens.push(n);
        }
        return b;
      }
      case 'move': {
        const t = find(o.id);
        const mayMove = full || (who?.canWrite && b.playersMove && t.ctrl && t.ctrl === who.userId && !t.hidden);
        if (!mayMove) deny('Tu ne peux déplacer que ton propre jeton, si le MJ le permet.');
        const n = normalizeToken({ ...t, x: o.x, y: o.y }, ext);
        // finitions-c : un joueur ne fait franchir à son jeton ni mur fin, ni fenêtre, ni porte fermée du plan (ext.passage,
        // moveBlocking) ; trajet vérifié case à case depuis la place enregistrée, par les cases traversées pendant le glisser
        // (path), sinon en ligne droite. Le MJ et l'auteur de la carte passent outre.
        if (!full && ext.passage) {
          const g = ext.passage.g;
          const from = cellAt(g, t.x, t.y), to = cellAt(g, n.x, n.y);
          const via = (Array.isArray(o.path) ? o.path.slice(0, BOARD_LIMITS.path) : []).map(Number).filter((i) => Number.isInteger(i) && i >= 0 && i < g.n);
          if (from >= 0 && to >= 0 && pathBlockedAt(ext.passage, [from, ...via, to]) >= 0) throw new BoardError('blocked', 'Un mur ou une porte fermée barre le passage.');
        }
        t.x = n.x; t.y = n.y;
        return b;
      }
      case 'update': {
        if (!full) deny();
        const t = find(o.id);
        const p = o.patch && typeof o.patch === 'object' ? o.patch : {};
        const allowed = ['name', 'k', 'size', 'color', 'hidden', 'ctrl', 'charId', 'combatantId', 'srd', 'note', 'x', 'y', 'cr', 'fl'];
        const next = { ...t };
        for (const key of allowed) if (key in p) { if (p[key] === null || p[key] === '' || p[key] === false) delete next[key]; else next[key] = p[key]; }
        if (!next.k) next.k = t.k;
        if (next.name === undefined) next.name = '';
        const n = normalizeToken(next, ext);
        for (const key of Object.keys(t)) delete t[key];
        Object.assign(t, n);
        return b;
      }
      case 'remove': {
        if (!full) deny();
        const ids = new Set(Array.isArray(o.ids) ? o.ids : [o.id]);
        b.tokens = b.tokens.filter((t) => !ids.has(t.id));
        return b;
      }
      case 'settings': {
        if (!full) deny();
        if ('playersMove' in o) b.playersMove = !!o.playersMove;
        if ('ft' in o) { const v = num(o.ft); if (!(v > 0 && v <= BOARD_LIMITS.ft)) throw new Error('échelle invalide'); b.ft = v; }
        if ('tv' in o) { if (o.tv) { b.tv = true; b.tvAt = at; } else { delete b.tv; delete b.tvAt; } }
        if ('sol' in o) { if (o.sol && !BOARD_SOLS.includes(o.sol)) throw new Error('sol invalide'); if (o.sol) b.sol = o.sol; else delete b.sol; }
        if ('meteo' in o) { if (o.meteo === false) b.meteo = false; else delete b.meteo; }
        return b;
      }
      case 'tplAdd': {
        if (!full) deny();
        if (b.templates.length >= BOARD_LIMITS.templates) throw new Error('trop de gabarits');
        b.templates.push(normalizeTemplate(o.tpl, ext));
        return b;
      }
      case 'tplRemove': {
        if (!full) deny();
        const ids = new Set(Array.isArray(o.ids) ? o.ids : [o.id]);
        b.templates = b.templates.filter((t) => !ids.has(t.id));
        return b;
      }
      case 'link': {
        if (!full) deny();
        const links = Array.isArray(o.links) ? o.links : [];
        if (!links.length || links.length > BOARD_LIMITS.tokens) throw new Error('aucun lien');
        for (const l of links) {
          const t = find(l?.id);
          if (l.combatantId === null || l.combatantId === '') { delete t.combatantId; continue; }
          if (!isRef(l.combatantId)) throw new Error('jeton invalide');
          t.combatantId = l.combatantId;
        }
        return b;
      }
      case 'reveal': {
        if (!full) deny();
        const ids = Array.isArray(o.ids) ? new Set(o.ids) : null;
        // « tout montrer » laisse les pièges cachés (2.5, M8) : un piège se montre seul, en le désignant
        for (const t of b.tokens) if (ids ? ids.has(t.id) : t.k !== 'trap') delete t.hidden;
        return b;
      }
      case 'clear': {
        if (!full) deny();
        if (o.what === 'templates') b.templates = []; else b.tokens = [];
        return b;
      }
      // 4.0 (plans-lieux) : porte d'un plan ouverte, fermée, verrouillée ou cachée en direct (arêtes, sans toucher la carte)
      case 'door': {
        if (!full) deny();
        if (o.edges === undefined) return applyVisionOp(b, o, ext);
        const keys = (Array.isArray(o.edges) ? o.edges : [o.edges]).map(String);
        if (!keys.length || keys.length > 50 || !keys.every((k) => parseEdgeKey(k))) throw new Error('porte invalide');
        const state = o.state !== undefined ? o.state : o.open ? 'o' : 'd';
        if (state !== null && !isDoorCode(state)) throw new Error('état de porte inconnu');
        const doors = { ...(b.doors || {}) };
        for (const k of keys) { if (state === null) delete doors[k]; else doors[k] = state; }
        if (Object.keys(doors).length > PLAN_LIMITS.doors) throw new Error('trop de portes');
        if (Object.keys(doors).length) b.doors = doors; else delete b.doors;
        return b;
      }
      // vision et lumière (2.5) : shared/vision.js
      case 'vision': case 'light': case 'unlight': case 'eye': {
        if (!full) deny();
        return applyVisionOp(b, o, ext);
      }
      default: throw new Error('opération inconnue');
    }
  } catch (e) {
    if (e instanceof BoardError) throw e;
    return badInput(e);
  }
}

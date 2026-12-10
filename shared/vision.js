/* Lot 4 (M9) « Plateau : vision et lumière ». Module pur, partagé par le serveur (services/vision.js : vue du groupe,
   brouillard levé au passage, PROJECTION avant tout envoi) et le client (voile de ténèbres, panneau du MJ, écran de
   table). Rien n'est calculé tant que le MJ n'a pas activé la vision d'un plateau (cartes existantes inchangées).

   Règles (SRD 5.2.1, « Vision and Light » et glossaire) : Bright Light (lumière vive), Dim Light (lumière faible, zone
   à visibilité réduite), Darkness (ténèbres, visibilité nulle) ; Darkvision : dans son rayon, la lumière faible compte
   comme vive et les ténèbres comme de la lumière faible. Rayons des sources (Torch, Candle, Lamp, Hooded Lantern ;
   sorts Light, Daylight, Continual Flame, Produce Flame, Dancing Lights, Darkness) : LIGHT_PRESETS, vérifiés contre les
   textes des données du dépôt par test/shared/vision.test.js. Darkness (sort) : ténèbres magiques que la vision dans
   le noir ne perce pas et qu'aucune lumière n'éclaire ; zone opaque (on ne voit ni dedans ni au travers).

   Méthode propre au Grimoire : une case est vue si son centre est dans le rayon (distance entre centres, comme les
   gabarits) et en ligne de vue depuis le centre du jeton ; les murs (« # ») et les portes fermées (« + » non ouvertes)
   arrêtent la vue et la lumière ; un mur se voit lui-même. 4.0 (plans-lieux) : les murs fins et les portes fermées posés
   sur les arêtes d'un plan (shared/plan.js) arrêtent aussi la vue et la lumière (leur ombre part de l'arête : la case
   d'en face n'est pas vue), un objet qui bloque la vue (étagère, colonne…) se comporte comme un mur sur ses cases.
   Ligne de vue par ombres angulaires, anneau par anneau autour du jeton (cases carrées comme hexagones) ; le calcul est
   borné au rayon utile (vision dans le noir, lumières à portée ; toute la carte seulement quand la lumière ambiante
   éclaire). Vue du groupe = union des yeux : personnages
   des joueurs et jetons contrôlés par un joueur, non cachés.

   map.data.board.vision (facultatif ; écrit seulement par les opérations du plateau, jamais servi tel quel aux joueurs) :
     on        bool : vision activée (voile, projection des jetons selon la vue du groupe)
     reveal    bool : le brouillard de la carte se lève au passage (cases vues par un jeton de personnage, côté serveur)
     ambient   'bright' | 'dim' | 'dark' | 'clock' (lumière du dehors d'après l'heure du jeu : settings.clock.minute)
     lights    [{ id, tok? (jeton porteur) | x, y (lumière posée, unités de carte), kind (LIGHT_KINDS), bright, dim
                 (pieds : rayon de lumière vive, puis de lumière faible en plus), dark?: true (ténèbres magiques, rayon
                 bright + dim), track? (id d'un suivi de settings.clock.trackers : éteinte quand le suivi est fini),
                 off?: true (éteinte par le MJ), name? }]                                   — 60 au plus
     dv        { [id du jeton]: pieds } vision dans le noir réglée sur un jeton (sinon : fiche du personnage relié,
               puis bloc du monstre)
     open      [indices de cases] portes ouvertes (une porte « + » est fermée par défaut et arrête la vue)
   Vue calculée (jamais stockée) : niveau par case, 0 non vue, 1 vue en lumière faible, 2 vue en lumière vive ; lumière
   par case (carte du MJ) : 0 ténèbres, 1 faible, 2 vive, 3 ténèbres magiques. */
import { cellAt } from './mapdata.js';
import { lightOf, gameNow, hasGameTime } from './gametime.js';
import { sightBlocking, planLights, edgeCounts } from './plan.js';

export const AMBIENTS = ['bright', 'dim', 'dark', 'clock'];
export const VISION_LIMITS = Object.freeze({ lights: 60, ft: 1000, name: 60, open: 2000 });
/**
 * Sources de lumière proposées (pieds) : src = fiche des données du dépôt d'où viennent les rayons (genre, identifiant),
 * track = genre de suivi du temps qui passe (views/_temps-logic.js LIGHTS) ; spell = sort dont la durée se suit.
 */
export const LIGHT_PRESETS = Object.freeze({
  torch: { bright: 20, dim: 20, src: ['equipement', 'torch'], track: 'torch' },
  lantern: { bright: 30, dim: 30, src: ['equipement', 'lantern-hooded'], track: 'lantern' },
  lanternLow: { bright: 0, dim: 5, src: ['equipement', 'lantern-hooded'], track: 'lantern' },
  lamp: { bright: 15, dim: 30, src: ['equipement', 'lamp'], track: 'lamp' },
  candle: { bright: 5, dim: 5, src: ['equipement', 'candle'], track: 'candle' },
  light: { bright: 20, dim: 20, src: ['sort', 'light'], spell: 'light' },
  daylight: { bright: 60, dim: 60, src: ['sort', 'daylight'], spell: 'daylight' },
  continual: { bright: 20, dim: 20, src: ['sort', 'continual-flame'], spell: 'continual-flame' },
  produce: { bright: 20, dim: 20, src: ['sort', 'produce-flame'], spell: 'produce-flame' },
  dancing: { bright: 0, dim: 10, src: ['sort', 'dancing-lights'], spell: 'dancing-lights' },
  darkness: { bright: 15, dim: 0, dark: true, src: ['sort', 'darkness'], spell: 'darkness' },
});
export const LIGHT_KINDS = [...Object.keys(LIGHT_PRESETS), 'custom'];
/** Noms des sources (termes de jeu : anglais du SRD, puis VF). */
export const LIGHT_TERMS = Object.freeze({
  torch: ['Torch', 'Torche'], lantern: ['Hooded Lantern', 'Lanterne à capote'], lanternLow: ['Hooded Lantern', 'Lanterne à capote'], lamp: ['Lamp', 'Lampe'],
  candle: ['Candle', 'Bougie'], light: ['Light', 'Lumière'], daylight: ['Daylight', 'Lumière du jour'], continual: ['Continual Flame', 'Flamme éternelle'],
  produce: ['Produce Flame', 'Flammes'], dancing: ['Dancing Lights', 'Lumières dansantes'], darkness: ['Darkness', 'Ténèbres'],
});

const S3 = Math.sqrt(3);
const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN);
const r1 = (v) => Math.round(v * 10) / 10;
const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 24 && /^[A-Za-z0-9_-]+$/.test(v);
const isRef = (v) => typeof v === 'string' && v.length > 0 && v.length <= 64 && /^[A-Za-z0-9_:-]+$/.test(v);
const feet = (v) => { const n = num(v); if (!Number.isFinite(n) || n < 0 || n > VISION_LIMITS.ft) throw new Error('rayon invalide'); return Math.round(n); };

// ------------------------------------------------------------ données
/** Une lumière vérifiée (erreur lisible sinon). tokenIds : jetons du plateau ; ext : { w, h } étendue de la carte. */
export function normalizeLight(l, { w = 1e6, h = 1e6 } = {}) {
  if (!l || typeof l !== 'object' || !isId(l.id)) throw new Error('lumière invalide');
  const kind = LIGHT_KINDS.includes(l.kind) ? l.kind : 'custom';
  const p = LIGHT_PRESETS[kind] || {};
  const out = { id: l.id, kind, bright: feet(l.bright ?? p.bright ?? 0), dim: feet(l.dim ?? p.dim ?? 0) };
  if (out.bright + out.dim <= 0) throw new Error('rayon invalide');
  if (l.dark ?? p.dark) out.dark = true;
  if (l.tok !== undefined && l.tok !== null && l.tok !== '') {
    if (!isId(l.tok)) throw new Error('lumière invalide');
    out.tok = l.tok;
  } else {
    const x = num(l.x), y = num(l.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < -1 || y < -1 || x > w + 1 || y > h + 1) throw new Error('position hors de la carte');
    out.x = r1(x); out.y = r1(y);
  }
  if (l.track !== undefined && l.track !== null && l.track !== '') { if (!isRef(l.track)) throw new Error('lumière invalide'); out.track = l.track; }
  if (l.off) out.off = true;
  if (l.name) out.name = String(l.name).slice(0, VISION_LIMITS.name);
  return out;
}
/**
 * Réglages de vision vérifiés (forme stockée) ; undefined si absents. tokens : jetons du plateau (une lumière portée par
 * un jeton retiré disparaît avec lui, comme sa vision dans le noir réglée).
 */
export function normalizeVision(v, ext = {}, tokens = []) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const ids = new Set((tokens || []).map((t) => t.id));
  const lights = (Array.isArray(v.lights) ? v.lights : []);
  if (lights.length > VISION_LIMITS.lights) throw new Error('trop de lumières');
  const out = { on: !!v.on, reveal: !!v.reveal, ambient: AMBIENTS.includes(v.ambient) ? v.ambient : 'dark', lights: [] };
  const seen = new Set();
  for (const l of lights) {
    const n = normalizeLight(l, ext);
    if (n.tok && !ids.has(n.tok)) continue;
    if (seen.has(n.id)) throw new Error('lumière en double');
    seen.add(n.id);
    out.lights.push(n);
  }
  const dv = {};
  if (v.dv && typeof v.dv === 'object' && !Array.isArray(v.dv)) for (const [k, ft] of Object.entries(v.dv)) if (ids.has(k)) dv[k] = feet(ft);
  if (Object.keys(dv).length) out.dv = dv;
  const open = [...new Set((Array.isArray(v.open) ? v.open : []).filter((i) => Number.isInteger(i) && i >= 0 && i < 1e6))].sort((a, b) => a - b);
  if (open.length > VISION_LIMITS.open) throw new Error('trop de portes ouvertes');
  if (open.length) out.open = open;
  return out;
}

/**
 * Opérations de vision sur un plateau normalisé (b.vision modifié en place). Réservées à l'auteur de la carte et au MJ
 * (vérifié par applyBoardOp). vision { on?, reveal?, ambient? } · light { light } (ajoute ou remplace, même id ;
 * rayons du modèle si absents) · unlight { ids } · door { cells, open } · eye { id, dv (pieds ; null = d'après la
 * fiche ou le bloc) }.
 */
export function applyVisionOp(b, o, ext = {}) {
  const v = b.vision || { on: false, reveal: false, ambient: 'dark', lights: [] };
  switch (o.op) {
    case 'vision': {
      if ('on' in o) v.on = !!o.on;
      if ('reveal' in o) v.reveal = !!o.reveal;
      if ('ambient' in o) { if (!AMBIENTS.includes(o.ambient)) throw new Error('lumière ambiante inconnue'); v.ambient = o.ambient; }
      break;
    }
    case 'light': {
      const n = normalizeLight(o.light, ext);
      if (n.tok && !b.tokens.some((t) => t.id === n.tok)) throw new Error('jeton introuvable');
      const k = v.lights.findIndex((x) => x.id === n.id);
      if (k >= 0) v.lights[k] = n;
      else { if (v.lights.length >= VISION_LIMITS.lights) throw new Error('trop de lumières'); v.lights.push(n); }
      break;
    }
    case 'unlight': {
      const ids = new Set(Array.isArray(o.ids) ? o.ids : [o.id]);
      v.lights = v.lights.filter((x) => !ids.has(x.id));
      break;
    }
    case 'door': {
      const cells = (Array.isArray(o.cells) ? o.cells : [o.cell]).filter((i) => Number.isInteger(i) && i >= 0 && i < 1e6);
      if (!cells.length) throw new Error('case invalide');
      const set = new Set(v.open || []);
      for (const i of cells) { if (o.open) set.add(i); else set.delete(i); }
      if (set.size > VISION_LIMITS.open) throw new Error('trop de portes ouvertes');
      if (set.size) v.open = [...set].sort((a, c) => a - c); else delete v.open;
      break;
    }
    case 'eye': {
      if (!b.tokens.some((t) => t.id === o.id)) throw new Error('jeton introuvable');
      const dv = { ...(v.dv || {}) };
      if (o.dv === null || o.dv === undefined || o.dv === '') delete dv[o.id]; else dv[o.id] = feet(o.dv);
      if (Object.keys(dv).length) v.dv = dv; else delete v.dv;
      break;
    }
    default: throw new Error('opération inconnue');
  }
  b.vision = v;
  return b;
}
export const VISION_OPS = ['vision', 'light', 'unlight', 'door', 'eye'];

// ------------------------------------------------------------ vision dans le noir
/**
 * Vision dans le noir (pieds) lue dans un texte : champ « vision » d'une fiche (« Darkvision 60 ft. », « Vision dans le
 * noir 18 m ») ou sens d'un monstre (« Blindsight 10 ft., Darkvision 60 ft.; Passive Perception 14 ») ; 0 sinon.
 */
export function darkvisionFromText(s) {
  const m = /(?:darkvision|vision dans le noir|vision nocturne)[^0-9]{0,24}(\d+(?:[.,]\d+)?)\s*(ft|feet|foot|pieds?|pi|m\b|mètres?|metres?)?/i.exec(String(s || ''));
  if (!m) return 0;
  const v = Number(m[1].replace(',', '.'));
  if (!(v > 0)) return 0;
  // 3 m = 10 pieds (comme la règle de mesure du plateau) ; arrondi aux 5 pieds
  return Math.min(VISION_LIMITS.ft, /^m/i.test(m[2] || '') ? Math.round(v / 0.3 / 5) * 5 : Math.round(v));
}

// ------------------------------------------------------------ lumière et temps qui passe
/**
 * Temps de la campagne utile à la vision, d'après ses réglages : { now (instant absolu en minutes, null sans temps de
 * jeu), minute (heure du jour, null sans horloge), trackers (suivis du temps qui passe) }.
 */
export function clockInfo(settings) {
  const c = settings?.clock && typeof settings.clock === 'object' ? settings.clock : null;
  const now = hasGameTime(settings) ? gameNow(settings) : null;
  return { now: Number.isFinite(now) ? now : null, minute: c ? ((int(c.minute, 480) % 1440) + 1440) % 1440 : null, trackers: c && Array.isArray(c.trackers) ? c.trackers : [] };
}
/** Lumière ambiante en vigueur : la lumière du dehors à cette heure (« clock »), sinon le réglage. */
export function ambientNow(vision, minute = null) {
  const a = vision?.ambient;
  if (a === 'clock') return Number.isFinite(minute) ? ({ darkness: 'dark', dim: 'dim', bright: 'bright' }[lightOf(minute)]) : 'bright';
  return a === 'bright' || a === 'dim' ? a : 'dark';
}
const AMB = { dark: 0, dim: 1, bright: 2 };
/**
 * Une lumière brille-t-elle ? Éteinte par le MJ, ou reliée à un suivi du temps qui passe qui n'existe plus ou qui est
 * fini (now : instant absolu de la campagne en minutes, null sans horloge).
 */
export function lightLit(l, trackers = [], now = null) {
  if (!l || l.off) return false;
  if (!l.track) return true;
  const t = (trackers || []).find((x) => x && x.id === l.track);
  if (!t) return false;
  return !Number.isFinite(now) || Number(t.end) > now;
}
/** Minutes qui restent au suivi d'une lumière (null sans suivi, 0 fini). */
export function lightLeft(l, trackers = [], now = null) {
  if (!l?.track) return null;
  const t = (trackers || []).find((x) => x && x.id === l.track);
  if (!t) return 0;
  return Number.isFinite(now) ? Math.max(0, Number(t.end) - now) : null;
}
/** Jetons dont la vue compte pour le groupe : personnages des joueurs et jetons contrôlés par un joueur, non cachés. */
export const isEye = (t) => !!t && !t.hidden && (t.k === 'pc' || !!t.ctrl);
/** Position d'une lumière : son jeton (non caché), sinon le point posé ; null si elle ne brille pas pour la table. */
export function lightPos(l, tokensById) {
  if (l.tok) { const t = tokensById.get(l.tok); return t && !t.hidden ? [t.x, t.y] : null; }
  return Number.isFinite(l.x) && Number.isFinite(l.y) ? [l.x, l.y] : null;
}

// ------------------------------------------------------------ ligne de vue (ombres angulaires)
/** Pseudo-angle de (dx, dy) dans [0, 4) : croît avec l'angle, sans trigonométrie. */
const PA = (dx, dy) => (dy >= 0 ? (dx >= 0 ? dy / (dx + dy) : 1 - dx / (-dx + dy)) : (dx < 0 ? 2 - dy / (-dx - dy) : 3 + dx / (dx - dy)));
const EPS = 1e-9;
function covered(S, E, lo, hi) {
  let a = 0, b = S.length - 1, k = -1;
  while (a <= b) { const mid = (a + b) >> 1; if (S[mid] <= lo + EPS) { k = mid; a = mid + 1; } else b = mid - 1; }
  return k >= 0 && E[k] >= hi - EPS;
}
const coveredW = (S, E, lo, hi) => (hi > 4 ? covered(S, E, lo, 4) && covered(S, E, 0, hi - 4) : covered(S, E, lo, hi));
function addOne(S, E, lo, hi) {
  let i = 0;
  while (i < S.length && E[i] < lo - EPS) i++;
  let j = i, a = lo, b = hi;
  while (j < S.length && S[j] <= hi + EPS) { if (S[j] < a) a = S[j]; if (E[j] > b) b = E[j]; j++; }
  S.splice(i, j - i, a); E.splice(i, j - i, b);
}
const addShadow = (S, E, lo, hi) => { if (hi > 4) { addOne(S, E, lo, 4); addOne(S, E, 0, hi - 4); } else addOne(S, E, lo, hi); };
const full = (S, E) => S.length === 1 && S[0] <= EPS && E[0] >= 4 - EPS;

/** Décalages des sommets d'une case depuis son centre. */
function cornerOffsets(g) {
  if (g.kind === 'square') { const h = g.cell / 2; return [[-h, -h], [h, -h], [h, h], [-h, h]]; }
  const out = [];
  for (let k = 0; k < 6; k++) { const a = (Math.PI / 180) * (60 * k + (g.orient === 'flat' ? 0 : 30)); out.push([g.cell * Math.cos(a), g.cell * Math.sin(a)]); }
  return out;
}

/**
 * Cases en ligne de vue depuis le point (ox, oy) (unités de carte), à une distance (entre centres) d'au plus rangeU
 * (Infinity : toute la carte). block : Uint8Array par case, 0 transparente, 1 mur (opaque, se voit), 2 opaque et jamais
 * vue (ténèbres magiques). visit(i, d) est appelé une fois par case vue (d : distance du centre). Anneau par anneau
 * autour de la case de départ : une case transparente est vue si le milieu de son ouverture angulaire n'est pas
 * entièrement dans l'ombre, un mur s'il en dépasse une partie ; les murs atteints ajoutent leur ombre après l'anneau.
 * Le calcul ne parcourt que la boîte du rayon utile. edges (4.0, cases carrées) : { h, v } arêtes opaques d'un plan
 * (shared/plan.js sightBlocking) ; l'ombre d'une arête s'ajoute après l'anneau de la plus proche de ses deux cases.
 */
export function fov(g, ox, oy, rangeU, block, visit, edges = null) {
  const start = cellAt(g, ox, oy);
  if (start < 0 || block[start] === 2) return;
  visit(start, 0);
  if (!(rangeU > 0)) return;
  const sq = g.kind === 'square', flat = g.orient === 'flat', s = g.cell, cols = g.cols;
  const step = sq ? s : s * S3;
  // origine décalée d'un rien : jamais un sommet de case exactement sur l'œil (jeton Grand au coin de quatre cases)
  const px = ox + s * 1.37e-4, py = oy + s * 2.11e-4;
  const sc = start % cols, sr = (start - sc) / cols;
  const inf = !(rangeU < Infinity);
  const maxR = inf ? Math.max(g.cols, g.rows) + 1 : Math.ceil(rangeU / (sq ? step : step * 0.8660254)) + 1;
  const c0 = Math.max(0, sc - maxR - 1), c1 = Math.min(cols - 1, sc + maxR + 1), rr0 = Math.max(0, sr - maxR - 1), rr1 = Math.min(g.rows - 1, sr + maxR + 1);
  const W = c1 - c0 + 1, H = rr1 - rr0 + 1;
  const ring = new Int32Array(W * H), dist = new Float64Array(W * H), cxs = new Float64Array(W * H), cys = new Float64Array(W * H);
  const counts = new Int32Array(maxR + 2);
  const lim2 = inf ? Infinity : (rangeU + 1e-6) * (rangeU + 1e-6);
  const cube = (c, r) => (sq ? [c, r] : flat ? [c, r - (c - (c & 1)) / 2] : [c - (r - (r & 1)) / 2, r]);
  const [sq0, sz0] = cube(sc, sr);
  let walls = 0, total = 0;
  for (let r = rr0; r <= rr1; r++) {
    for (let c = c0; c <= c1; c++) {
      const k = (r - rr0) * W + (c - c0), i = r * cols + c;
      ring[k] = -1;
      if (i === start) continue;
      let d;
      if (sq) d = Math.max(Math.abs(c - sc), Math.abs(r - sr));
      else { const [q, z] = cube(c, r); const dq = q - sq0, dz = z - sz0; d = (Math.abs(dq) + Math.abs(dz) + Math.abs(dq + dz)) / 2; }
      if (d > maxR) continue;
      let cx, cy;
      if (sq) { cx = g.ox + (c + 0.5) * s; cy = g.oy + (r + 0.5) * s; } else if (flat) { cx = g.ox + s * (1 + 1.5 * c); cy = g.oy + s * S3 * (r + 0.5 + 0.5 * (c & 1)); } else { cx = g.ox + s * S3 * (c + 0.5 + 0.5 * (r & 1)); cy = g.oy + s * (1 + 1.5 * r); }
      const dx = cx - ox, dy = cy - oy, d2 = dx * dx + dy * dy;
      if (d2 > lim2) continue;
      ring[k] = d; dist[k] = Math.sqrt(d2); cxs[k] = cx; cys[k] = cy; counts[d]++; total++;
      if (block[i]) walls++;
    }
  }
  // 4.0 (plans-lieux) : arêtes opaques de la boîte (murs fins, portes fermées), rangées par anneau (le plus proche)
  /** @type {number[][] | null} */
  let eRing = null;
  if (edges && sq && edges.any !== false) {
    const ringOf = (i) => { if (i < 0) return -1; if (i === start) return 0; const c = i % cols, r = (i - c) / cols; if (c < c0 || c > c1 || r < rr0 || r > rr1) return -1; return ring[(r - rr0) * W + (c - c0)]; };
    const tiny = s * 1e-3;
    const add = (x0, y0, x1, y1, ra, rb) => {
      const d = ra < 0 ? rb : rb < 0 ? ra : Math.min(ra, rb);
      if (d < 0) return;
      // l'œil sur l'arête (jeton Grand posé au coin de quatre cases) : elle ne fait pas d'ombre
      const ex = x1 - x0, ey = y1 - y0, t = Math.max(0, Math.min(1, ((px - x0) * ex + (py - y0) * ey) / (ex * ex + ey * ey)));
      if (Math.hypot(x0 + ex * t - px, y0 + ey * t - py) < tiny) return;
      let a = PA(x0 - px, y0 - py), b = PA(x1 - px, y1 - py);
      if (a > b) { const tmp = a; a = b; b = tmp; }
      if (b - a > 2) { const tmp = a + 4; a = b; b = tmp; }
      if (!eRing) eRing = [];
      (eRing[d] || (eRing[d] = [])).push(a, b);
      walls++;
    };
    const { h, v } = edges;
    for (let r = rr0; r <= rr1 + 1; r++) for (let c = c0; c <= c1; c++) {
      const k = r * cols + c;
      if (!h[k]) continue;
      add(g.ox + c * s, g.oy + r * s, g.ox + (c + 1) * s, g.oy + r * s, r > 0 ? ringOf((r - 1) * cols + c) : -1, r < g.rows ? ringOf(r * cols + c) : -1);
    }
    for (let r = rr0; r <= rr1; r++) for (let c = c0; c <= c1 + 1; c++) {
      const k = r * (cols + 1) + c;
      if (!v[k]) continue;
      add(g.ox + c * s, g.oy + r * s, g.ox + c * s, g.oy + (r + 1) * s, c > 0 ? ringOf(r * cols + c - 1) : -1, c < cols ? ringOf(r * cols + c) : -1);
    }
  }
  // rien n'arrête la vue dans la boîte : toutes les cases du rayon sont vues
  if (!walls) {
    for (let r = rr0; r <= rr1; r++) for (let c = c0; c <= c1; c++) { const k = (r - rr0) * W + (c - c0); if (ring[k] >= 0) visit(r * cols + c, dist[k]); }
    return;
  }
  // cases triées par anneau (tri par dénombrement)
  const first = new Int32Array(maxR + 3);
  for (let d = 1; d <= maxR + 1; d++) first[d + 1] = first[d] + counts[d];
  const fill = first.slice(), order = new Int32Array(total);
  for (let k = 0; k < W * H; k++) if (ring[k] > 0) order[fill[ring[k]]++] = k;
  const offs = cornerOffsets(g);
  const S = [], E = [], pend = [];
  // arêtes de la case de départ : leur ombre compte dès le premier anneau
  if (eRing?.[0]) for (let j = 0; j < eRing[0].length; j += 2) addShadow(S, E, eRing[0][j], eRing[0][j + 1]);
  for (let d = 1; d <= maxR; d++) {
    for (let p = first[d]; p < first[d + 1]; p++) {
      const k = order[p];
      const c = c0 + (k % W), r = rr0 + ((k - (k % W)) / W), i = r * cols + c;
      const cx = cxs[k], cy = cys[k];
      let lo = 9, hi = -1;
      for (let j = 0; j < offs.length; j++) { const a = PA(cx + offs[j][0] - px, cy + offs[j][1] - py); if (a < lo) lo = a; if (a > hi) hi = a; }
      let mid = PA(cx - px, cy - py);
      if (hi - lo > 2) { // l'ouverture passe par l'angle 0 : valeurs sous 2 décalées d'un tour
        lo = 9; hi = -1;
        for (let j = 0; j < offs.length; j++) { let a = PA(cx + offs[j][0] - px, cy + offs[j][1] - py); if (a < 2) a += 4; if (a < lo) lo = a; if (a > hi) hi = a; }
        if (mid < 2) mid += 4;
      }
      const b = block[i];
      if (!b) {
        if (!coveredW(S, E, mid - (mid - lo) * 0.5, mid + (hi - mid) * 0.5)) visit(i, dist[k]);
      } else if (!coveredW(S, E, lo + 1e-7, hi - 1e-7)) {
        if (b === 1) visit(i, dist[k]);
        pend.push(lo, hi);
      }
    }
    for (let j = 0; j < pend.length; j += 2) addShadow(S, E, pend[j], pend[j + 1]);
    pend.length = 0;
    const er = eRing?.[d];
    if (er) for (let j = 0; j < er.length; j += 2) addShadow(S, E, er[j], er[j + 1]);
    if (full(S, E)) break;
  }
}

// ------------------------------------------------------------ vue du groupe
/** Cases qui arrêtent la vue : murs (« # »), portes fermées (« + » hors de open) et, 4.0, cases d'un objet opaque (extra). */
export function blockOf(g, cells, open = [], extra = null) {
  const block = new Uint8Array(g.n);
  const op = new Set(open || []);
  for (let i = 0; i < g.n; i++) { const ch = cells[i]; if (ch === '#' || (ch === '+' && !op.has(i))) block[i] = 1; }
  if (extra) for (const i of extra) if (i >= 0 && i < g.n) block[i] = 1;
  return block;
}

/**
 * Lumière et vue du groupe sur un plateau. o : { g (grille), cells (lettres en clair), vision (réglages normalisés),
 * tokens, ft (pieds par case), minute (heure du jour, null sans horloge), now (instant absolu, null), trackers
 * (suivis du temps qui passe), dvOf(t) (vision dans le noir d'un jeton d'après sa fiche ou son bloc), only (Set : yeux
 * limités à ces jetons, pour le brouillard levé au passage), plan (4.0 : plan en clair, shared/plan.js decodePlan),
 * doors (états des portes en jeu, board.doors) }. Les lumières du plan (import, objets allumés) s'ajoutent à celles du
 * plateau.
 * → { level: Uint8Array (0 non vue, 1 faible, 2 vive), lit: Uint8Array (0 ténèbres, 1 faible, 2 vive, 3 magiques),
 *     ambient, eyes: [{ id, dv }] }
 */
export function computeSight(o) {
  const { g, cells } = o;
  const v = o.vision || {};
  const k = (g.kind === 'square' ? g.cell : g.cell * S3) / (o.ft > 0 ? o.ft : 5); // unités de carte par pied
  const tokens = o.tokens || [];
  const byId = new Map(tokens.map((t) => [t.id, t]));
  const ambient = ambientNow(v, o.minute);
  const base = AMB[ambient];
  // 4.0 (plans-lieux) : arêtes opaques et objets qui bloquent la vue
  const pb = o.plan && g.kind === 'square' ? sightBlocking(g, o.plan, o.doors || null) : null;
  const edges = pb && pb.any && pb.h.length === edgeCounts(g).nh ? pb : null;
  const walls = blockOf(g, cells, v.open, pb?.cells || null);
  const lit = new Uint8Array(g.n).fill(base);
  const lights = [];
  for (const l of [...(v.lights || []), ...(o.plan && g.kind === 'square' ? planLights(g, o.plan) : [])]) {
    if (!lightLit(l, o.trackers, o.now)) continue;
    const pos = lightPos(l, byId);
    if (!pos) continue;
    lights.push({ x: pos[0], y: pos[1], R: (l.bright + l.dim) * k, Rb: l.bright * k, dark: !!l.dark });
  }
  // ténèbres magiques d'abord : elles éteignent toute lumière et arrêtent la vue
  let magic = false;
  for (const L of lights) if (L.dark) fov(g, L.x, L.y, L.R, walls, (i) => { lit[i] = 3; magic = true; }, edges);
  const block = magic ? walls.map((b, i) => (b ? b : lit[i] === 3 ? 2 : 0)) : walls;
  for (const L of lights) {
    if (L.dark) continue;
    fov(g, L.x, L.y, L.R, block, (i, d) => { if (lit[i] === 3) return; const lv = d <= L.Rb + 1e-6 ? 2 : 1; if (lv > lit[i]) lit[i] = lv; }, edges);
  }
  const level = new Uint8Array(g.n);
  const eyes = [];
  for (const t of tokens) {
    if (!isEye(t) || (o.only && !o.only.has(t.id))) continue;
    const dvFt = Number.isFinite(v.dv?.[t.id]) ? v.dv[t.id] : Math.max(0, Number(o.dvOf ? o.dvOf(t) : 0) || 0);
    eyes.push({ id: t.id, dv: dvFt });
    const dvU = dvFt * k;
    // rayon utile : toute la carte si la lumière ambiante éclaire ; sinon la vision dans le noir et les lumières à portée
    let R = base > 0 ? Infinity : dvU;
    if (base === 0) for (const L of lights) if (!L.dark) R = Math.max(R, Math.hypot(L.x - t.x, L.y - t.y) + L.R);
    fov(g, t.x, t.y, R, block, (i, d) => {
      const L = lit[i];
      if (L === 3) return;
      const p = dvU > 0 && d <= dvU + 1e-6 ? (L === 0 ? 1 : 2) : L;
      if (p > level[i]) level[i] = p;
    }, edges);
  }
  return { level, lit, ambient, eyes };
}

// ------------------------------------------------------------ transport (RLE) et projection
const SIGHT_CODES = 'ndb';
const LIT_CODES = 'kdbm';
function rle(arr, codes) {
  let out = '';
  for (let i = 0, n = arr.length; i < n;) {
    const v = arr[i];
    let j = i + 1;
    while (j < n && arr[j] === v) j++;
    out += j - i > 1 ? codes[v] + (j - i) : codes[v];
    i = j;
  }
  return out;
}
function unrle(s, n, codes) {
  const out = new Uint8Array(n);
  if (typeof s !== 'string') return null;
  let p = 0;
  for (let i = 0; i < s.length;) {
    const v = codes.indexOf(s[i++]);
    if (v < 0) return null;
    let k = 0, digits = 0;
    while (i < s.length && s[i] >= '0' && s[i] <= '9') { k = k * 10 + (s.charCodeAt(i) - 48); i++; digits++; }
    if (!digits) k = 1;
    if (p + k > n) return null;
    out.fill(v, p, p + k);
    p += k;
  }
  return p === n ? out : null;
}
/** Vue du groupe en RLE (« n » non vue, « d » faible, « b » vive) ; rev (r/h) : cases sous le brouillard rendues non vues. */
export function sightRle(level, rev = null) {
  if (!rev) return rle(level, SIGHT_CODES);
  const out = new Uint8Array(level.length);
  for (let i = 0; i < level.length; i++) out[i] = rev[i] === 'r' ? level[i] : 0;
  return rle(out, SIGHT_CODES);
}
export const decodeSight = (s, n) => unrle(s, n, SIGHT_CODES);
export const litRle = (lit) => rle(lit, LIT_CODES);
export const decodeLit = (s, n) => unrle(s, n, LIT_CODES);
/** Nombre de cases vues (lumière faible comprise). */
export const seenCount = (level) => { let n = 0; for (let i = 0; i < (level?.length || 0); i++) if (level[i]) n++; return n; };

/**
 * Réglages de vision tels qu'un joueur (ou l'écran de table) les reçoit : activée, lumière en vigueur, et seulement les
 * lumières qui brillent sur une case vue par le groupe (portées par un jeton qui lui reste visible, ou posées sur une
 * case vue) — ni suivi, ni vision réglée des jetons, ni portes. shownIds : jetons envoyés à ce lecteur.
 * @param {any} vision
 * @param {{ level?: ArrayLike<number>|null, g?: any, shownIds?: Set<string>, tokensById?: Map<string, any>, clock?: Record<string, any> }} [options]
 */
export function projectVision(vision, { level, g, shownIds, tokensById, clock = {} } = {}) {
  const { trackers = [], now = null, minute = null } = clock || {};
  const out = { on: true, amb: ambientNow(vision, minute), lights: [] };
  for (const l of vision.lights || []) {
    if (!lightLit(l, trackers, now)) continue;
    if (l.tok) { if (!shownIds.has(l.tok)) continue; } else {
      const i = g ? cellAt(g, l.x, l.y) : -1;
      if (!(i >= 0 && level && level[i])) continue;
    }
    const pos = lightPos(l, tokensById);
    if (!pos) continue;
    out.lights.push({ id: l.id, kind: l.kind, bright: l.bright, dim: l.dim, ...(l.dark ? { dark: true } : {}), ...(l.tok ? { tok: l.tok } : { x: l.x, y: l.y }) });
  }
  return out;
}

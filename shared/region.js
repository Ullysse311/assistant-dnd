/* 2.4 (lot 3, M5) : carte de région vivante. Module pur, partagé par le serveur (services/region.js : écritures,
   projection) et le client (views/_carte-region.js : calque, journal des cases, temps de marche affiché).

   Une carte quadrillée (hexagones ou cases carrées, lettres d'extérieur « pfhmws ») devient la mémoire commune des
   expéditions : chaque expédition trace sa route case par case ; les cases découvertes se dégagent du brouillard pour
   tout le monde ; chaque case garde un niveau de danger et des événements notés, en plus des repères (lieux,
   rumeurs) et des rapports des expéditions passées par là, retrouvés par le client. Le danger peut monter avec la
   distance au point de départ (option). Un pas d'une case calcule le temps de marche selon le rythme et le terrain
   (le client fait passer le temps de jeu) et propose un jet de rencontre selon le terrain et le danger.

   Méthode propre au Grimoire, d'après les règles de voyage du SRD 5.2.1 (rythmes de marche, shared/travel.js) :
   temps d'une case = taille de la case en milles ÷ milles par heure du rythme, multiplié par le terrain (plaine × 1,
   forêt, collines, marais, eau × 2, montagne × 3 ; une route ramène à × 1). Jet de rencontre : d20, réussite à partir
   de 19, 17, 15 ou 13 selon le danger (0 à 3) ; village : 20 seulement. Le MJ ajuste ce qu'il veut.

   map.data.region (écrit seulement par les routes /region, jamais par PATCH de la carte ni servi avec elle) :
   { on, home: indice|null, dist: 0..10 (un cran de danger toutes les `dist` cases depuis home, 0 = non),
     miles: 1..100 (taille d'une case), pace: fast|normal|slow, sight: 0..2 (cases dégagées autour du groupe),
     clock: bool (le pas fait passer le temps de jeu), enc: ask|auto|off (jet de rencontre à chaque pas), party: indice|null,
     routes: [{ id, exp: id d'expédition|null, title, by, steps: [{ i, at (minutes de jeu absolues|null), min,
       t (lettre du terrain), road?: true, enc?: { need, env, diff, roll?, hit? } }], end?: minutes|true }],
     cells: { [indice]: { d?: 0..3, log?: [{ id, text, at, by, gm?: true }] } } } */
import { PACES } from './travel.js';
import { cellDistance, neighbors, isTerrain, FEAT, featMask, LIMITS as MAP_LIMITS } from './mapdata.js';

export const REGION_LIMITS = Object.freeze({ routes: 50, steps: 400, cells: 2000, logs: 20, text: 300, title: 120, miles: 100, dist: 10, sight: 2, danger: 3 });
export const REGION_DEFAULTS = Object.freeze({ on: false, home: null, dist: 0, miles: 6, pace: 'normal', sight: 1, clock: true, enc: 'ask', party: null });
/** Jet de rencontre à chaque pas : demandé au MJ, lancé tout de suite, ou jamais. */
export const ENC_MODES = Object.freeze(['ask', 'auto', 'off']);
/** Multiplicateur du temps de marche par lettre (extérieur, puis souterrain sur une carte mixte). */
export const TERRAIN_FACTOR = Object.freeze({ p: 1, f: 2, h: 2, m: 3, w: 2, s: 2, '%': 2, '~': 2 });
/** Milieu des rencontres aléatoires (views/_mj-random.js) pour chaque terrain. */
export const TERRAIN_ENV = Object.freeze({ p: 'grassland', f: 'forest', h: 'hills', m: 'mountain', w: 'coast', s: 'swamp' });
/** Réussite du d20 de rencontre selon le danger (0 à 3) ; village : 20. */
export const ENCOUNTER_NEED = Object.freeze([19, 17, 15, 13]);
export const VILLAGE_NEED = 20;
/** Difficulté proposée au tirage selon le danger. */
export const DANGER_DIFF = Object.freeze(['low', 'low', 'moderate', 'high']);

const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isIdx = (n, i) => Number.isInteger(i) && i >= 0 && i < n;

export class RegionError extends Error { constructor(code, message) { super(message); this.code = code; } }
const bad = (m) => { throw new RegionError('bad_region', m); };

/** data.region normalisé (valeurs par défaut, bornes, éléments illisibles retirés). n : nombre de cases de la grille. */
export function regionOf(data, n = MAP_LIMITS.maxCells) {
  const r = data?.region && typeof data.region === 'object' && !Array.isArray(data.region) ? data.region : {};
  const idx = (v) => (isIdx(n, v) ? v : null);
  const routes = (Array.isArray(r.routes) ? r.routes : []).filter((x) => x && typeof x === 'object' && Array.isArray(x.steps)).slice(-REGION_LIMITS.routes).map((x) => ({
    id: String(x.id || ''), exp: x.exp ? String(x.exp) : null, title: String(x.title || '').slice(0, REGION_LIMITS.title), by: x.by ? String(x.by) : null,
    steps: x.steps.filter((s) => s && isIdx(n, s.i)).slice(0, REGION_LIMITS.steps).map((s) => ({
      i: s.i, at: Number.isFinite(s.at) ? s.at : null, min: Math.max(0, int(s.min)), t: typeof s.t === 'string' ? s.t.slice(0, 1) : '_',
      ...(s.road ? { road: true } : {}), ...(s.enc && typeof s.enc === 'object' ? { enc: { ...s.enc } } : {}),
    })),
    ...(x.end !== undefined && x.end !== null && x.end !== false ? { end: x.end } : {}),
  })).filter((x) => x.id && x.steps.length);
  const cells = {};
  if (r.cells && typeof r.cells === 'object' && !Array.isArray(r.cells)) {
    for (const [k, v] of Object.entries(r.cells).slice(0, REGION_LIMITS.cells)) {
      const i = Number(k);
      if (!isIdx(n, i) || !v || typeof v !== 'object') continue;
      const c = {};
      if (Number.isInteger(v.d) && v.d >= 0 && v.d <= REGION_LIMITS.danger) c.d = v.d;
      const log = (Array.isArray(v.log) ? v.log : []).filter((l) => l && String(l.text || '').trim()).slice(-REGION_LIMITS.logs)
        .map((l) => ({ id: String(l.id || ''), text: String(l.text).slice(0, REGION_LIMITS.text), at: Number.isFinite(l.at) ? l.at : null, by: l.by ? String(l.by) : null, ...(l.gm ? { gm: true } : {}) }));
      if (log.length) c.log = log;
      if (Object.keys(c).length) cells[i] = c;
    }
  }
  return {
    on: !!r.on, home: idx(r.home), dist: clamp(int(r.dist), 0, REGION_LIMITS.dist), miles: clamp(int(r.miles, 6) || 6, 1, REGION_LIMITS.miles),
    pace: PACES[r.pace] ? r.pace : 'normal', sight: clamp(int(r.sight, 1), 0, REGION_LIMITS.sight), clock: r.clock !== false, enc: ENC_MODES.includes(r.enc) ? r.enc : 'ask', party: idx(r.party),
    routes, cells,
  };
}

/** Route en cours (la dernière, si elle n'est pas terminée). */
export const currentRoute = (reg) => { const r = reg.routes[reg.routes.length - 1]; return r && r.end === undefined ? r : null; };
/** Minutes de marche d'une route, et nombre de cases parcourues (la case de départ ne compte pas). */
export const routeTotals = (route) => ({ cells: Math.max(0, (route?.steps?.length || 0) - 1), min: (route?.steps || []).reduce((t, s) => t + s.min, 0) });

/** Temps de marche (minutes, arrondi à 5) pour entrer dans une case. */
export function stepMinutes({ letter, road = false, pace = 'normal', miles = 6 }) {
  const P = PACES[pace] || PACES.normal;
  const factor = road ? 1 : TERRAIN_FACTOR[letter] || 1;
  return Math.max(5, Math.round((miles / P.milesPerHour) * 60 * factor / 5) * 5);
}

/** Danger d'une case : celui que le MJ a posé, sinon selon la distance au départ (option), sinon 0. */
export function dangerAt(reg, g, i) {
  const set = reg.cells[i]?.d;
  if (Number.isInteger(set)) return set;
  if (reg.dist > 0 && reg.home !== null && isIdx(g.n, i)) return clamp(Math.floor(cellDistance(g, reg.home, i) / reg.dist), 0, REGION_LIMITS.danger);
  return 0;
}

/** Jet de rencontre proposé en entrant dans une case : { need, env, diff } (village : 20, milieu urbain). */
export function encounterFor(letter, feat, danger) {
  const village = (featMask(feat) & FEAT.village) !== 0;
  const d = clamp(int(danger), 0, REGION_LIMITS.danger);
  return { need: village ? VILLAGE_NEED : ENCOUNTER_NEED[d], env: village ? 'urban' : TERRAIN_ENV[letter] || 'any', diff: DANGER_DIFF[d] };
}

/** Cases dégagées autour d'une case (distance ≤ sight), elle comprise. */
export function sightCells(g, i, sight = 1) {
  if (sight <= 0) return [i];
  if (sight === 1) return [i, ...neighbors(g, i, true)];
  const out = [];
  const c0 = i % g.cols, r0 = (i - c0) / g.cols;
  for (let r = Math.max(0, r0 - sight - 1); r <= Math.min(g.rows - 1, r0 + sight + 1); r++) {
    for (let c = Math.max(0, c0 - sight - 1); c <= Math.min(g.cols - 1, c0 + sight + 1); c++) {
      const j = r * g.cols + c;
      if (cellDistance(g, i, j) <= sight) out.push(j);
    }
  }
  return out;
}

/**
 * Projection pour qui ne voit pas toute la carte : jets de rencontre et événements secrets retirés, et rien de ce qui
 * se trouve sur une case cachée (pas, position du groupe, départ, danger, événements). rev : chaîne r/h (null = tout
 * visible).
 */
export function projectRegion(reg, { full = false, rev = null } = {}) {
  if (full) return reg;
  const shown = (i) => !rev || rev[i] === 'r';
  const cells = {};
  for (const [k, c] of Object.entries(reg.cells)) {
    if (!shown(Number(k))) continue;
    const log = (c.log || []).filter((l) => !l.gm).map(({ by: _b, ...l }) => l);
    const out = { ...(Number.isInteger(c.d) ? { d: c.d } : {}), ...(log.length ? { log } : {}) };
    if (Object.keys(out).length) cells[k] = out;
  }
  const routes = reg.routes.map((r) => ({ ...r, steps: r.steps.filter((s) => shown(s.i)).map(({ enc: _e, ...s }) => s) })).filter((r) => r.steps.length);
  return { ...reg, home: reg.home !== null && shown(reg.home) ? reg.home : null, party: reg.party !== null && shown(reg.party) ? reg.party : null, routes, cells };
}

/**
 * Applique une opération ; renvoie { region, reveal: [indices à dégager], offer?, roll? }.
 * env : { g (gridInfo), cells (lettres), feat (masques), now (minutes de jeu|null), userId, newId(), rng(n) → 1..n }.
 */
export function applyRegionOp(reg, body, env) {
  const { g, cells, feat } = env;
  const op = String(body?.op || '');
  const next = { ...reg, routes: reg.routes.map((r) => ({ ...r, steps: [...r.steps] })), cells: { ...reg.cells } };
  const cellArg = (v) => { const i = int(v, -1); if (!isIdx(g.n, i)) bad('Case hors de la carte.'); return i; };
  /** @type {(i: number, min: number) => Record<string, any>} */
  const step = (i, min) => {
    const f = feat ? featMask(feat[i]) : 0;
    return { i, at: Number.isFinite(env.now) ? env.now : null, min, t: cells[i] || '_', ...(f & FEAT.road ? { road: true } : {}) };
  };
  const out = { region: next, reveal: [] };
  switch (op) {
    case 'settings': {
      if (body.on !== undefined) next.on = !!body.on;
      if (body.home !== undefined) next.home = body.home === null ? null : cellArg(body.home);
      if (body.dist !== undefined) next.dist = clamp(int(body.dist), 0, REGION_LIMITS.dist);
      if (body.miles !== undefined) { const m = int(body.miles); if (m < 1 || m > REGION_LIMITS.miles) bad(`Taille de case invalide : de 1 à ${REGION_LIMITS.miles} milles.`); next.miles = m; }
      if (body.pace !== undefined) { if (!PACES[body.pace]) bad('Rythme inconnu.'); next.pace = body.pace; }
      if (body.sight !== undefined) next.sight = clamp(int(body.sight), 0, REGION_LIMITS.sight);
      if (body.clock !== undefined) next.clock = !!body.clock;
      if (body.enc !== undefined) { if (!ENC_MODES.includes(body.enc)) bad('Réglage du jet de rencontre inconnu.'); next.enc = body.enc; }
      return out;
    }
    case 'start': {
      if (!next.on) bad('Active d’abord la carte de région.');
      const i = cellArg(body.at);
      const cur = currentRoute(next);
      if (cur) cur.end = Number.isFinite(env.now) ? env.now : true;
      if (next.routes.length >= REGION_LIMITS.routes) next.routes.shift();
      next.routes.push({ id: env.newId(), exp: body.exp ? String(body.exp) : null, title: String(body.title || '').trim().slice(0, REGION_LIMITS.title), by: env.userId || null, steps: [step(i, 0)] });
      next.party = i;
      out.reveal = sightCells(g, i, next.sight);
      return out;
    }
    case 'move': {
      const cur = currentRoute(next);
      if (!cur || next.party === null) bad('Place d’abord le groupe sur la carte.');
      const to = cellArg(body.to);
      if (cellDistance(g, next.party, to) !== 1) bad('Le groupe avance d’une case à la fois.');
      if (cur.steps.length >= REGION_LIMITS.steps) bad(`Route trop longue : ${REGION_LIMITS.steps} cases au plus.`);
      const pace = PACES[body.pace] ? body.pace : next.pace;
      const s = step(to, 0);
      s.min = stepMinutes({ letter: s.t, road: !!s.road, pace, miles: next.miles });
      const offer = encounterFor(s.t, feat ? feat[to] : 'a', dangerAt(next, g, to));
      s.enc = offer;
      cur.steps.push(s);
      next.party = to;
      out.reveal = sightCells(g, to, next.sight);
      out.offer = { ...offer, min: s.min, danger: dangerAt(next, g, to), terrain: s.t };
      return out;
    }
    case 'roll': {
      const cur = currentRoute(next);
      const last = cur?.steps[cur.steps.length - 1];
      if (!last?.enc) bad('Aucun jet de rencontre en attente.');
      if (last.enc.roll !== undefined) throw new RegionError('conflict', 'Le jet de rencontre de cette case est déjà fait.');
      const roll = env.rng(20);
      last.enc = { ...last.enc, roll, hit: roll >= last.enc.need };
      out.roll = { ...last.enc, cell: last.i };
      return out;
    }
    case 'undo': {
      const cur = currentRoute(next);
      if (!cur) bad('Aucune route en cours.');
      cur.steps.pop();
      if (!cur.steps.length) next.routes.pop();
      const now = currentRoute(next);
      next.party = now ? now.steps[now.steps.length - 1].i : null;
      return out;
    }
    case 'end': {
      const cur = currentRoute(next);
      if (!cur) bad('Aucune route en cours.');
      cur.end = Number.isFinite(env.now) ? env.now : true;
      return out;
    }
    case 'danger': {
      const i = cellArg(body.cell);
      const c = { ...(next.cells[i] || {}) };
      if (body.level === null || body.level === undefined || body.level === '') delete c.d;
      else { const d = int(body.level, -1); if (d < 0 || d > REGION_LIMITS.danger) bad('Danger : de 0 à 3.'); c.d = d; }
      if (Object.keys(c).length) next.cells[i] = c; else delete next.cells[i];
      return out;
    }
    case 'log': {
      const i = cellArg(body.cell);
      const text = String(body.text || '').trim();
      if (!text) bad('Écris ce qui s’est passé.');
      if (text.length > REGION_LIMITS.text) bad(`Texte trop long : ${REGION_LIMITS.text} caractères au plus.`);
      if (Object.keys(next.cells).length >= REGION_LIMITS.cells && !next.cells[i]) bad('Trop de cases notées sur cette carte.');
      const c = { ...(next.cells[i] || {}) };
      c.log = [...(c.log || []), { id: env.newId(), text, at: Number.isFinite(env.now) ? env.now : null, by: env.userId || null, ...(body.gm ? { gm: true } : {}) }].slice(-REGION_LIMITS.logs);
      next.cells[i] = c;
      return out;
    }
    case 'unlog': {
      const i = cellArg(body.cell);
      const c = { ...(next.cells[i] || {}) };
      const before = (c.log || []).length;
      c.log = (c.log || []).filter((l) => l.id !== String(body.id || ''));
      if (c.log.length === before) throw new RegionError('not_found', 'Événement introuvable.');
      if (!c.log.length) delete c.log;
      if (Object.keys(c).length) next.cells[i] = c; else delete next.cells[i];
      return out;
    }
    default: bad('Opération inconnue.');
  }
  return out;
}

/** Résumé d'une route pour la carte de l'expédition : { mapId, n (cases), min, from, to (indices), end }. */
export const routeSummary = (mapId, route) => ({ mapId, n: routeTotals(route).cells, min: routeTotals(route).min, from: route.steps[0].i, to: route.steps[route.steps.length - 1].i, end: route.end !== undefined });

/** Le terrain d'une lettre est-il un terrain d'extérieur ? (la carte de région se propose sur les cartes qui en ont) */
export const hasTerrain = (cells) => typeof cells === 'string' && [...'pfhmws'].some((ch) => cells.includes(ch));
export { isTerrain };

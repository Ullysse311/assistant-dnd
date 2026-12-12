/* Conduite de séance en scènes (2.9, M10). Module pur, partagé par le serveur (services/scenes.js), le client
   (views/scenes.js, _scenes-live.js) et le connecteur : aucun DOM, aucun accès à Node.

   Un plan de séance est une entrée `plan` (visibilité « private » = moi seul, ou « gm » = tous les MJ ; jamais
   montrée aux joueurs), écrite seulement par services/scenes.js. Sa data :

   { v: 1,
     sessionId: id | null,      soirée rattachée (à venir, en cours ou finie)
     expeditionId: id | null,   sortie rattachée (le MJ invité de la sortie conduit son plan)
     planned: id | null,        soirée planifiée pour laquelle il a été préparé, quand il passe à la soirée lancée
     status: 'draft' | 'live' | 'closed', startedAt, closedAt,
     current: idScène | null,   scène en cours
     scenes: [scène],           dans l'ordre du plan
     clues: [id],               indices à placer pendant la soirée sans scène précise
     found: [{ id, scene, at }], indices marqués trouvés (scene : null pour un indice du plan)
     tv: { id, at } | null,     lieu ou PNJ envoyé sur l'écran de table par le MJ
     from: { id, title } | null, to: { id, title } | null }   glissement depuis / vers un autre plan

   Une scène : { id, title, hook, place: id | null, npcs: [id], encounters: [id], handouts: [id], clues: [id],
     ambiance: id | null (3.0, lot 4, MJ11 : ambiance sonore lancée toute seule quand la scène commence),
     music: musique de la scène | null (4.0, chantier musique : lien Spotify ou YouTube, shared/musique.js cleanMusic),
     image: id d'un fichier image de la campagne | null, caption: titre montré à la table (80 caractères) (4.0, chantier
     immersion-scenes : scène illustrée, montrée plein écran à l'écran de table ; shared/immersion.js),
     notes, minutes (durée prévue), status: 'todo' | 'live' | 'played' | 'skipped' | 'slipped', startedAt,
     spent (secondes passées, scène en cours non comprise), playedAt, from, to }.

   Les fiches (lieu, PNJ, rencontres préparées, documents, indices) sont reliées par leur identifiant : rien n'est
   recopié ; le serveur résout chaque lien avec les droits du lecteur. */

import { cleanMusic } from './musique.js';
import { CAPTION_MAX } from './immersion.js';

export const PLAN_STATUS = Object.freeze(['draft', 'live', 'closed']);
export const SCENE_STATUS = Object.freeze(['todo', 'live', 'played', 'skipped', 'slipped']);
/** Bornes d'un plan (le serveur refuse au-delà ; la normalisation tronque une donnée ancienne). */
export const LIMITS = Object.freeze({ scenes: 40, title: 120, hook: 500, notes: 4000, minutes: 600, npcs: 12, encounters: 4, handouts: 8, clues: 12, planClues: 40, found: 200, body: 20000, caption: CAPTION_MAX });
/** Liens d'une scène → types d'entrée acceptés. */
export const LINKS = Object.freeze({ place: Object.freeze(['place']), npcs: Object.freeze(['npc']), encounters: Object.freeze(['encounter']), handouts: Object.freeze(['handout']), clues: Object.freeze(['clue']) });
export const LIST_LINKS = Object.freeze(['npcs', 'encounters', 'handouts', 'clues']);
/** Champs qu'une modification du plan peut changer (l'état de jeu reste celui du serveur). */
export const EDIT_FIELDS = Object.freeze(['title', 'hook', 'place', 'npcs', 'encounters', 'handouts', 'clues', 'ambiance', 'notes', 'minutes']);
export const OPS = Object.freeze(['start', 'next', 'played', 'skip', 'reset', 'found', 'reorder', 'move', 'close', 'reopen']);

const ID_RE = /^[A-Za-z0-9]{12}$/;
const SCENE_ID_RE = /^[a-z0-9]{4,16}$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const isIso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) && !Number.isNaN(Date.parse(v));

export const isEntryId = (v) => typeof v === 'string' && ID_RE.test(v);
export const isSceneId = (v) => typeof v === 'string' && SCENE_ID_RE.test(v);
/** Texte court propre (une ligne : sans caractère de contrôle ni espaces en trop). */
export const cleanLine = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).replace(CONTROL_RE, '').replace(/\s+/g, ' ').trim().slice(0, max) : '');
/** Texte long (retours à la ligne gardés). */
export const cleanText = (v, max) => (typeof v === 'string' ? v.replace(CONTROL_RE, '').replace(/\r\n?/g, '\n').trim().slice(0, max) : '');
/** Liste d'identifiants d'entrée, sans doublon, bornée. */
export function cleanIds(list, max) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    if (isEntryId(x) && !out.includes(x)) out.push(x);
    if (out.length >= max) break;
  }
  return out;
}
const cleanRef = (r) => (isObj(r) && isEntryId(r.id) ? { id: r.id, title: cleanLine(r.title, LIMITS.title) } : null);
const cleanMinutes = (v) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(0, Math.min(LIMITS.minutes, n)) : 0; };

/** Identifiant de scène (minuscules et chiffres) ; rng facultatif pour les tests. */
export function newSceneId(rng = Math.random) {
  let s = 's';
  for (let i = 0; i < 9; i++) s += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(rng() * 36) % 36];
  return s;
}

/** Scène normalisée (tolérante : champs inconnus retirés, bornes appliquées), ou null sans identifiant valable. */
export function cleanScene(s) {
  if (!isObj(s) || !isSceneId(s.id)) return null;
  const out = {
    id: s.id, title: cleanLine(s.title, LIMITS.title), hook: cleanText(s.hook, LIMITS.hook),
    place: isEntryId(s.place) ? s.place : null,
    npcs: cleanIds(s.npcs, LIMITS.npcs), encounters: cleanIds(s.encounters, LIMITS.encounters),
    handouts: cleanIds(s.handouts, LIMITS.handouts), clues: cleanIds(s.clues, LIMITS.clues),
    ambiance: isEntryId(s.ambiance) ? s.ambiance : null,
    music: cleanMusic(s.music),
    image: isEntryId(s.image) ? s.image : null,
    caption: cleanLine(s.caption, LIMITS.caption),
    notes: cleanText(s.notes, LIMITS.notes), minutes: cleanMinutes(s.minutes),
    status: SCENE_STATUS.includes(s.status) ? s.status : 'todo',
    startedAt: isIso(s.startedAt) ? s.startedAt : null,
    spent: Math.max(0, Math.min(366 * 86400, Math.round(Number(s.spent) || 0))),
    playedAt: isIso(s.playedAt) ? s.playedAt : null,
    from: cleanRef(s.from), to: cleanRef(s.to),
  };
  if (out.status !== 'live') out.startedAt = null;
  return out;
}

/** Plan normalisé (data d'une entrée `plan`), toujours lisible : une donnée abîmée donne un plan vide. */
export function cleanPlan(d) {
  const src = isObj(d) ? d : {};
  const scenes = [];
  const seen = new Set();
  for (const s of Array.isArray(src.scenes) ? src.scenes : []) {
    const c = cleanScene(s);
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    scenes.push(c);
    if (scenes.length >= LIMITS.scenes) break;
  }
  // une seule scène en cours : celle de `current` si elle l'est, sinon la première trouvée
  let current = isSceneId(src.current) && scenes.some((s) => s.id === src.current && s.status === 'live') ? src.current : null;
  for (const s of scenes) {
    if (s.status !== 'live') continue;
    if (!current) current = s.id;
    else if (s.id !== current) { s.status = 'todo'; s.startedAt = null; }
  }
  const found = [];
  for (const f of Array.isArray(src.found) ? src.found : []) {
    if (!isObj(f) || !isEntryId(f.id) || found.some((x) => x.id === f.id)) continue;
    found.push({ id: f.id, scene: isSceneId(f.scene) && seen.has(f.scene) ? f.scene : null, at: isIso(f.at) ? f.at : null });
    if (found.length >= LIMITS.found) break;
  }
  const tv = isObj(src.tv) && isEntryId(src.tv.id) && isIso(src.tv.at) ? { id: src.tv.id, at: src.tv.at } : null;
  return {
    v: 1,
    sessionId: isEntryId(src.sessionId) ? src.sessionId : null,
    expeditionId: isEntryId(src.expeditionId) ? src.expeditionId : null,
    planned: isEntryId(src.planned) ? src.planned : null,
    status: PLAN_STATUS.includes(src.status) ? src.status : 'draft',
    startedAt: isIso(src.startedAt) ? src.startedAt : null,
    closedAt: isIso(src.closedAt) ? src.closedAt : null,
    current, scenes, clues: cleanIds(src.clues, LIMITS.planClues), found, tv,
    from: cleanRef(src.from), to: cleanRef(src.to),
  };
}

/** Tous les identifiants reliés par le plan (scènes et indices du plan), par genre de lien. */
export function linksOf(plan) {
  const p = plan?.scenes ? plan : cleanPlan(plan);
  const out = { place: new Set(), npcs: new Set(), encounters: new Set(), handouts: new Set(), clues: new Set(p.clues) };
  for (const s of p.scenes) {
    if (s.place) out.place.add(s.place);
    for (const k of LIST_LINKS) for (const id of s[k]) out[k].add(id);
  }
  return out;
}
/** Ensemble de tous les identifiants reliés (tous genres confondus). */
export function allLinks(plan) {
  const l = linksOf(plan);
  return new Set(Object.values(l).flatMap((s) => [...s]));
}

/**
 * Modification du plan (éditeur) : la liste et l'ordre des scènes, et leurs champs modifiables, viennent de `input` ;
 * l'état de jeu (statut, temps passé, glissement) reste celui de `prev` pour une scène déjà connue. Une scène nouvelle
 * reçoit un identifiant si elle n'en a pas. Renvoie la data normalisée.
 * @param {any} prev
 * @param {any} input
 * @param {{ rng?: any }} [options]
 */
export function mergeEdit(prev, input, { rng } = {}) {
  const p = cleanPlan(prev);
  const byId = new Map(p.scenes.map((s) => [s.id, s]));
  const scenes = [];
  const used = new Set();
  for (const raw of Array.isArray(input?.scenes) ? input.scenes : []) {
    if (!isObj(raw)) continue;
    const old = isSceneId(raw.id) && !used.has(raw.id) ? byId.get(raw.id) : null;
    let id = old ? old.id : isSceneId(raw.id) && !used.has(raw.id) && !byId.has(raw.id) ? raw.id : newSceneId(rng);
    while (used.has(id)) id = newSceneId(rng);
    used.add(id);
    const edited = {};
    for (const k of EDIT_FIELDS) edited[k] = raw[k];
    // 4.0 (musique) : une scène envoyée sans `music` (client d'avant) garde sa musique ; de même l'image et le titre
    // montré à la table (4.0, immersion-scenes)
    for (const k of ['music', 'image', 'caption']) if (k in raw) edited[k] = raw[k];
    const c = cleanScene({ ...(old || { status: 'todo', spent: 0 }), ...edited, id });
    if (c) scenes.push(c);
    if (scenes.length >= LIMITS.scenes) break;
  }
  const next = { ...p, scenes, clues: input && 'clues' in input ? cleanIds(input.clues, LIMITS.planClues) : p.clues };
  // scène en cours retirée du plan : plus de scène en cours
  if (next.current && !scenes.some((s) => s.id === next.current)) next.current = null;
  return cleanPlan(next);
}

/** Secondes passées dans une scène, y compris le temps depuis qu'elle est en cours. */
export function spentNow(scene, nowIso = new Date().toISOString()) {
  const base = Math.max(0, Number(scene?.spent) || 0);
  if (scene?.status !== 'live' || !isIso(scene.startedAt)) return base;
  return base + Math.max(0, Math.round((Date.parse(nowIso) - Date.parse(scene.startedAt)) / 1000));
}
/** Ferme le chronomètre d'une scène en cours (le temps s'ajoute à `spent`). */
function stopClock(s, nowIso) {
  if (s.status === 'live') { s.spent = spentNow(s, nowIso); s.startedAt = null; }
}

/** Chiffres du plan : durée prévue (minutes), temps passé (secondes), scènes par statut. */
export function totals(plan, nowIso) {
  const p = plan?.scenes ? plan : cleanPlan(plan);
  const out = { count: p.scenes.length, planned: 0, plannedLeft: 0, spent: 0, todo: 0, live: 0, played: 0, skipped: 0, slipped: 0, clues: 0, found: p.found.length };
  const clues = new Set(p.clues);
  for (const s of p.scenes) {
    out.planned += s.minutes;
    if (s.status === 'todo' || s.status === 'live') out.plannedLeft += s.minutes;
    out.spent += spentNow(s, nowIso);
    out[s.status] += 1;
    for (const c of s.clues) clues.add(c);
  }
  out.clues = clues.size;
  return out;
}
/** Scènes non jouées qu'on peut faire glisser à une autre soirée (pas encore jouées, en cours, ou passées). */
export const unplayed = (plan) => (plan?.scenes ? plan : cleanPlan(plan)).scenes.filter((s) => ['todo', 'live', 'skipped'].includes(s.status));
/** Scène suivante à jouer après `fromId` (dans l'ordre du plan, puis depuis le début), ou null. */
export function nextTodo(plan, fromId = null) {
  const list = plan.scenes;
  const i = fromId ? list.findIndex((s) => s.id === fromId) : -1;
  return list.slice(i + 1).find((s) => s.status === 'todo') || list.slice(0, Math.max(0, i)).find((s) => s.status === 'todo') || null;
}
const isFound = (plan, clueId) => plan.found.some((f) => f.id === clueId);

/**
 * Geste de conduite sur un plan (pur). op ∈ OPS ; args : { scene, clue, on, ids, to }.
 * Renvoie { ok: true, data, changed } ou { ok: false, error } (codes : bad_op, no_scene, no_clue, bad_order, closed).
 *  - start : la scène devient la scène en cours (la précédente est marquée jouée) ; le plan passe « en cours » ;
 *  - next : la scène en cours est jouée, la suivante à jouer commence (aucune : plus de scène en cours) ;
 *  - played / skip / reset : jouée, passée (pas jouée ce soir), remise à jouer ;
 *  - found : indice trouvé (on: false le retire) ; un indice du plan ou d'une scène, une seule fois par plan ;
 *  - reorder : ordre complet (ids) ; move : une scène vers la position `to` (clavier) ;
 *  - close / reopen : plan clos (la scène en cours est jouée) ou rouvert.
 */
export function applyOp(planData, op, args = {}, nowIso = new Date().toISOString()) {
  if (!OPS.includes(op)) return { ok: false, error: 'bad_op' };
  const p = JSON.parse(JSON.stringify(cleanPlan(planData)));
  const a = isObj(args) ? args : {};
  const scene = isSceneId(a.scene) ? p.scenes.find((s) => s.id === a.scene) : null;
  const needScene = ['start', 'played', 'skip', 'reset', 'move'].includes(op);
  if (needScene && !scene) return { ok: false, error: 'no_scene' };
  if (p.status === 'closed' && !['reopen', 'reorder', 'move'].includes(op)) return { ok: false, error: 'closed' };
  const cur = p.current ? p.scenes.find((s) => s.id === p.current) : null;
  const finish = (s) => { stopClock(s, nowIso); s.status = 'played'; s.playedAt = s.playedAt || nowIso; if (p.current === s.id) p.current = null; };
  const begin = (s) => {
    if (cur && cur.id !== s.id) finish(cur);
    s.status = 'live'; s.startedAt = nowIso; p.current = s.id;
    p.status = 'live'; p.startedAt = p.startedAt || nowIso;
  };
  switch (op) {
    case 'start':
      if (scene.status === 'slipped') return { ok: false, error: 'no_scene' };
      if (p.current === scene.id) return { ok: true, data: p, changed: false };
      begin(scene);
      break;
    case 'next': {
      const nxt = nextTodo(p, cur?.id || null);
      if (cur) finish(cur);
      if (nxt) begin(nxt);
      else if (!cur) return { ok: true, data: p, changed: false };
      break;
    }
    case 'played':
      if (scene.status === 'slipped') return { ok: false, error: 'no_scene' };
      finish(scene);
      break;
    case 'skip':
      if (scene.status === 'slipped') return { ok: false, error: 'no_scene' };
      stopClock(scene, nowIso); scene.status = 'skipped'; scene.playedAt = null;
      if (p.current === scene.id) p.current = null;
      break;
    case 'reset':
      if (scene.status === 'slipped') return { ok: false, error: 'no_scene' };
      stopClock(scene, nowIso); scene.status = 'todo'; scene.playedAt = null;
      if (p.current === scene.id) p.current = null;
      break;
    case 'found': {
      if (!isEntryId(a.clue)) return { ok: false, error: 'no_clue' };
      const inScene = isSceneId(a.scene) ? p.scenes.find((s) => s.id === a.scene && s.clues.includes(a.clue)) : null;
      const where = inScene || p.scenes.find((s) => s.clues.includes(a.clue));
      if (!where && !p.clues.includes(a.clue)) return { ok: false, error: 'no_clue' };
      const on = a.on !== false;
      if (on === isFound(p, a.clue)) return { ok: true, data: p, changed: false };
      if (on) p.found.push({ id: a.clue, scene: where ? where.id : null, at: nowIso });
      else p.found = p.found.filter((f) => f.id !== a.clue);
      break;
    }
    case 'reorder': {
      const ids = Array.isArray(a.ids) ? a.ids.filter(isSceneId) : [];
      if (new Set(ids).size !== ids.length || ids.some((id) => !p.scenes.some((s) => s.id === id))) return { ok: false, error: 'bad_order' };
      const rest = p.scenes.filter((s) => !ids.includes(s.id));
      p.scenes = [...ids.map((id) => p.scenes.find((s) => s.id === id)), ...rest];
      break;
    }
    case 'move': {
      const to = Math.max(0, Math.min(p.scenes.length - 1, Math.trunc(Number(a.to))));
      if (!Number.isFinite(Number(a.to))) return { ok: false, error: 'bad_order' };
      const from = p.scenes.indexOf(scene);
      if (from === to) return { ok: true, data: p, changed: false };
      p.scenes.splice(from, 1);
      p.scenes.splice(to, 0, scene);
      break;
    }
    case 'close':
      if (cur) finish(cur);
      p.status = 'closed'; p.closedAt = nowIso;
      break;
    case 'reopen':
      if (p.status !== 'closed') return { ok: true, data: p, changed: false };
      p.status = p.scenes.some((s) => s.status === 'played') ? 'live' : 'draft'; p.closedAt = null;
      break;
    default:
      return { ok: false, error: 'bad_op' };
  }
  return { ok: true, data: cleanPlan(p), changed: true };
}

/**
 * Faire glisser ce qui n'a pas été joué vers un autre plan (pur) :
 *  - les scènes choisies (non jouées : à jouer, en cours, passées) passent EN TÊTE du plan cible, dans leur ordre, avec
 *    un état neuf (à jouer, temps à zéro) et la mention de leur plan d'origine ; dans le plan source elles restent,
 *    marquées « glissée » vers le plan cible ;
 *  - avec `clues` : les indices pas encore trouvés (ni marqués trouvés dans ce plan, ni publiés : `revealed`) des
 *    scènes jouées ou passées qui ne glissent pas, et ceux du plan, rejoignent les indices à placer du plan cible ;
 *  - le plan source est clos.
 * Renvoie { source, target, moved: [ids], clues: [ids] }.
 * @param {any} srcData
 * @param {any} dstData
 * @param {{ scenes?: string[]|null, clues?: boolean, revealed?: Set<string>, source?: { id: string, title: string }|null, target?: { id: string, title: string }|null, now?: string, rng?: any }} [options]
 */
export function slipPlan(srcData, dstData, { scenes: ids = null, clues = true, revealed = new Set(), source = null, target = null, now = new Date().toISOString(), rng } = {}) {
  const src = JSON.parse(JSON.stringify(cleanPlan(srcData)));
  const dst = JSON.parse(JSON.stringify(cleanPlan(dstData)));
  const want = ids === null ? null : new Set((Array.isArray(ids) ? ids : []).filter(isSceneId));
  const pick = unplayed(src).filter((s) => (want ? want.has(s.id) : s.status !== 'skipped'));
  const taken = new Set(dst.scenes.map((s) => s.id));
  const srcRef = source && isEntryId(source.id) ? { id: source.id, title: cleanLine(source.title, LIMITS.title) } : null;
  const dstRef = target && isEntryId(target.id) ? { id: target.id, title: cleanLine(target.title, LIMITS.title) } : null;
  const room = Math.max(0, LIMITS.scenes - dst.scenes.length);
  const copies = [];
  for (const s of pick.slice(0, room)) {
    let id = s.id;
    while (taken.has(id)) id = newSceneId(rng);
    taken.add(id);
    copies.push({ ...s, id, status: 'todo', startedAt: null, spent: 0, playedAt: null, from: srcRef, to: null });
    stopClock(s, now);
    s.status = 'slipped'; s.to = dstRef;
    if (src.current === s.id) src.current = null;
  }
  dst.scenes = [...copies, ...dst.scenes];
  const moved = new Set(copies.flatMap((c) => c.clues));
  const carried = [];
  if (clues) {
    const pool = [...src.clues, ...src.scenes.filter((s) => s.status !== 'slipped').flatMap((s) => s.clues)];
    const inDst = new Set([...dst.clues, ...dst.scenes.flatMap((s) => s.clues)]);
    for (const c of pool) {
      if (carried.includes(c) || moved.has(c) || inDst.has(c) || isFound(src, c) || revealed.has(c)) continue;
      carried.push(c);
    }
    dst.clues = cleanIds([...dst.clues, ...carried], LIMITS.planClues);
  }
  if (src.current) { const c = src.scenes.find((s) => s.id === src.current); if (c) { stopClock(c, now); c.status = 'played'; c.playedAt = c.playedAt || now; } src.current = null; }
  src.status = 'closed'; src.closedAt = src.closedAt || now; src.to = dstRef;
  dst.from = srcRef;
  return { source: cleanPlan(src), target: cleanPlan(dst), moved: copies.map((c) => c.id), clues: carried.filter((c) => dst.clues.includes(c)) };
}

/**
 * Où chaque indice peut apparaître : Map id d'indice → [{ plan, scene }] (scene null : indice du plan, sans scène).
 * plans : [{ id, data }] (data normalisée ou brute) ; les plans clos et les scènes glissées ne comptent pas.
 */
export function cluePlaces(plans) {
  const out = new Map();
  const add = (id, v) => { if (!out.has(id)) out.set(id, []); out.get(id).push(v); };
  for (const pl of plans || []) {
    const p = pl.data?.scenes ? pl.data : cleanPlan(pl.data);
    if (p.status === 'closed') continue;
    for (const c of p.clues) add(c, { plan: pl.id, scene: null });
    for (const s of p.scenes) if (s.status !== 'slipped') for (const c of s.clues) add(c, { plan: pl.id, scene: s.id });
  }
  return out;
}
/** Indices marqués trouvés dans l'un des plans. */
export function foundClues(plans) {
  const out = new Set();
  for (const pl of plans || []) for (const f of (pl.data?.found ? pl.data : cleanPlan(pl.data)).found) out.add(f.id);
  return out;
}

/**
 * Place un indice dans des scènes (plusieurs possibles) et/ou parmi les indices du plan : `targets` = [{ scene }]
 * (scene null : indice du plan) pour CE plan ; l'indice est retiré des autres scènes du plan. Renvoie la data, ou
 * { error: 'too_many' } si une scène (ou le plan) a déjà son nombre maximal d'indices.
 */
export function placeClue(planData, clueId, targets = []) {
  const p = JSON.parse(JSON.stringify(cleanPlan(planData)));
  if (!isEntryId(clueId)) return { error: 'no_clue' };
  const wantPlan = targets.some((t) => !t.scene);
  const wantScenes = new Set(targets.map((t) => t.scene).filter(isSceneId));
  for (const s of p.scenes) {
    if (s.status === 'slipped') continue;
    const has = s.clues.includes(clueId);
    if (wantScenes.has(s.id) && !has) {
      if (s.clues.length >= LIMITS.clues) return { error: 'too_many' };
      s.clues.push(clueId);
    } else if (!wantScenes.has(s.id) && has) s.clues = s.clues.filter((c) => c !== clueId);
  }
  const hasPlan = p.clues.includes(clueId);
  if (wantPlan && !hasPlan) { if (p.clues.length >= LIMITS.planClues) return { error: 'too_many' }; p.clues.push(clueId); }
  if (!wantPlan && hasPlan) p.clues = p.clues.filter((c) => c !== clueId);
  return { data: cleanPlan(p) };
}

/** Durée lisible « 1 h 05 » / « 45 min » (fr) ou « 1 h 05 » / « 45 min » (en) à partir de secondes. */
export function fmtSpent(seconds) {
  const m = Math.round(Math.max(0, Number(seconds) || 0) / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

// Conduite de séance en scènes (2.9, M10) : plan de séance d'une soirée à venir (ou d'une sortie), scène par scène,
// ce qui reste à placer et ce qui glisse à la soirée suivante. REST et connecteur appellent ces mêmes fonctions.
//
// Stockage : une entrée `plan` par plan (aucune migration), visibilité « private » (moi seul) ou « gm » (tous les MJ),
// data décrite en tête de shared/scenes.js. Les fiches (lieu, PNJ, rencontres préparées, documents, indices) sont
// reliées par leur identifiant et résolues à chaque lecture avec les droits du lecteur : rien n'est recopié, et une
// fiche qu'il ne peut pas lire n'apparaît que comme « fiche non accessible ».
//
// Droits (vérifiés ici ; POST/PATCH /entries refusent le type `plan`) :
//   - un plan n'est lu et conduit que par un MJ de la campagne (le sien, ou celui d'un autre MJ partagé « tous les
//     MJ ») ou par le MJ invité de la sortie à laquelle il est rattaché (2.6, M13) quand il est partagé ou à lui ;
//     un joueur, un invité, un ancien MJ redevenu joueur et l'écran de table n'en voient rien ;
//   - seul l'auteur change la visibilité et supprime le plan (corbeille des entrées) ;
//   - montrer un lieu ou un PNJ sur l'écran de table : MJ de la campagne, fiche déjà publiée au groupe ;
//   - module « scenes » (A14) : éteint, tout est refusé (403 module_off) et l'écran de table n'affiche plus rien ;
//   - 4.0 (immersion-scenes) : l'image d'une scène est un fichier image de la campagne que le MJ peut lire (jamais un
//     son, une note vocale ni l'image d'origine d'une carte sous brouillard) ; elle ne sort vers la table qu'une fois la
//     scène montrée (services/regie.js).
import { AppError, bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { now } from '../lib/ids.js';
import { parseJson, toJson } from '../db/index.js';
import { canReadEntry, leadsExpedition, entryReadableSql, sqlParams } from '../lib/perms.js';
import { assertModule, moduleOn } from '../lib/modules.js';
import { str, oneOf } from '../lib/validate.js';
import * as entries from './entries.js';
import { excerptOf } from '../../shared/excerpt.js';
import { onSceneStart, sceneChange, sceneImageRow } from './regie.js'; // 4.0 (immersion-scenes) : scène illustrée
import { sceneCommence } from './musique.js'; // 4.0 (musique) : la musique d'une scène suit, si le MJ l'a voulu
import {
  cleanPlan, mergeEdit, applyOp, slipPlan, totals, spentNow, unplayed, linksOf, allLinks, cluePlaces, foundClues, placeClue,
  LIMITS, LINKS, isEntryId, isSceneId, cleanLine,
} from '../../shared/scenes.js';

export const MODULE = 'scenes';
const TV_TYPES = ['place', 'npc'];
const OP_MSG = {
  no_scene: 'Scène introuvable dans ce plan.',
  no_clue: 'Indice introuvable dans ce plan.',
  bad_order: 'Ordre des scènes invalide.',
  closed: 'Ce plan est clos : rouvre-le d’abord.',
  bad_op: 'Geste inconnu.',
};

const rowOf = (ctx, id) => (id ? ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id)) : null);
const dataOf = (row) => cleanPlan(parseJson(row?.data));
const userName = (ctx, id) => ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(id)?.display_name || '?';

/** Droits de MJ sur un plan : MJ de la campagne, ou MJ invité (aujourd'hui) de la sortie du plan. */
const gmScope = (actor, data) => !!actor?.isGm || leadsExpedition(actor, data?.expeditionId);
/**
 * Lecture (et conduite) d'un plan : MJ de la campagne ou MJ invité de sa sortie, ET auteur du plan ou plan partagé
 * avec tous les MJ. Rien pour un joueur, un invité, l'écran de table.
 */
export function canReadPlan(ctx, actor, row) {
  if (!row || row.type !== 'plan' || row.deleted_at || row.campaign_id !== actor?.campaignId || actor.display) return false;
  if (!gmScope(actor, parseJson(row.data))) return false;
  return row.owner_id === actor.userId || row.visibility === 'gm';
}
/** Module allumé, et l'acteur est MJ de la campagne ou MJ invité d'une sortie aujourd'hui. */
function assertAccess(ctx, actor) {
  assertModule(ctx, actor, MODULE);
  if (!actor.isGm && !(Array.isArray(actor.expGm) && actor.expGm.length)) throw forbidden('Réservé au MJ.');
}
function planRow(ctx, actor, id) {
  const row = rowOf(ctx, id);
  if (!canReadPlan(ctx, actor, row)) throw notFound('Plan de session introuvable.');
  return row;
}
/** Plans lisibles par l'acteur (récents d'abord), avec leur data normalisée. */
function readablePlans(ctx, actor, limit = 300) {
  return ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'plan' AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT ?")
    .all(actor.campaignId, limit).filter((r) => canReadPlan(ctx, actor, r)).map((row) => ({ row, data: dataOf(row) }));
}
/** Un MJ invité au rôle « invité » écrit comme un joueur dans les seuls gestes de sa sortie (comme services/gmteam.js). */
const asWriter = (actor, expeditionId) => (actor.role === 'guest' && leadsExpedition(actor, expeditionId) ? { ...actor, role: 'player' } : actor);

// ------------------------------------------------------------ résolution des liens (droits du lecteur)
function refOf(ctx, actor, id, cache) {
  if (cache.has(id)) return cache.get(id);
  const r = rowOf(ctx, id);
  let out;
  if (!r || r.deleted_at || !canReadEntry(ctx, actor, r)) out = { id, missing: true };
  else {
    const d = parseJson(r.data);
    out = { id, type: r.type, title: r.title, visibility: r.visibility, revealed: r.visibility === 'group', mine: r.owner_id === actor.userId };
    if (r.type === 'npc' || r.type === 'place') {
      out.excerpt = excerptOf(r.body, 160);
      for (const k of ['role', 'attitude', 'region', 'summary']) if (typeof d[k] === 'string' && d[k].trim()) out[k] = cleanLine(d[k], 120);
      if (typeof d.portrait === 'string' && d.portrait) out.portrait = d.portrait;
      if (r.type === 'npc' && d.alive === false) out.dead = true;
    } else if (r.type === 'encounter') {
      out.used = d.status === 'used';
      out.count = (Array.isArray(d.monsters) ? d.monsters : []).reduce((n, m) => n + (Math.max(0, Number(m?.count) || 0)), 0);
    } else if (r.type === 'handout') out.revealAt = typeof d.revealAt === 'string' ? d.revealAt : null;
    else if (r.type === 'clue') out.excerpt = excerptOf(r.body, 160);
  }
  cache.set(id, out);
  return out;
}
function sessionInfo(ctx, actor, id) {
  const s = rowOf(ctx, id);
  if (!s || s.type !== 'session' || s.deleted_at || !canReadEntry(ctx, actor, s)) return id ? { id, missing: true } : null;
  const d = parseJson(s.data);
  return { id: s.id, title: s.title, status: d.status || 'live', date: d.date || null, time: d.time || null, number: d.number ?? null, startedAt: d.startedAt || null, endedAt: d.endedAt || null, expeditionId: d.expeditionId || null };
}
function expeditionInfo(ctx, actor, id) {
  const x = rowOf(ctx, id);
  if (!x || x.type !== 'expedition' || x.deleted_at || !moduleOn(ctx, actor.campaignId, 'expeditions') || !canReadEntry(ctx, actor, x)) return id ? { id, missing: true } : null;
  const d = parseJson(x.data);
  return { id: x.id, title: x.title, status: d.status || 'proposed', date: d.date || null, time: d.time || null, lead: leadsExpedition(actor, x.id) };
}

/** Plan complet pour le lecteur : scènes avec leurs fiches résolues, chiffres, soirée et sortie rattachées. */
export function view(ctx, actor, row) {
  const d = dataOf(row);
  const cache = new Map();
  const R = (id) => refOf(ctx, actor, id, cache);
  const t = now();
  return {
    id: row.id, title: row.title, body: row.body, visibility: row.visibility, ownerId: row.owner_id, ownerName: userName(ctx, row.owner_id),
    mine: row.owner_id === actor.userId, canEdit: true, canTv: !!actor.isGm, version: row.version, createdAt: row.created_at, updatedAt: row.updated_at,
    status: d.status, current: d.current, startedAt: d.startedAt, closedAt: d.closedAt, from: d.from, to: d.to,
    session: d.sessionId ? sessionInfo(ctx, actor, d.sessionId) : null,
    expedition: d.expeditionId ? expeditionInfo(ctx, actor, d.expeditionId) : null,
    scenes: d.scenes.map((s) => ({
      ...s, spentNow: spentNow(s, t), place: s.place ? R(s.place) : null,
      npcs: s.npcs.map(R), encounters: s.encounters.map(R), handouts: s.handouts.map(R), clues: s.clues.map(R),
      ambiance: s.ambiance ? R(s.ambiance) : null, // 3.0 (lot 4, MJ11)
      imageOk: s.image ? !!sceneImageRow(ctx, row.campaign_id, s.image) : false, // 4.0 (immersion-scenes)
    })),
    clues: d.clues.map(R),
    found: d.found,
    tv: d.tv ? { ...d.tv, ref: R(d.tv.id) } : null,
    totals: totals(d, t),
    now: t,
  };
}
/** Résumé d'un plan pour les listes. */
function summary(ctx, actor, row, d = dataOf(row)) {
  const t = now();
  const cur = d.current ? d.scenes.find((s) => s.id === d.current) : null;
  return {
    id: row.id, title: row.title, visibility: row.visibility, ownerId: row.owner_id, ownerName: userName(ctx, row.owner_id), mine: row.owner_id === actor.userId,
    status: d.status, version: row.version, createdAt: row.created_at, updatedAt: row.updated_at,
    session: d.sessionId ? sessionInfo(ctx, actor, d.sessionId) : null,
    expedition: d.expeditionId ? expeditionInfo(ctx, actor, d.expeditionId) : null,
    current: cur ? { id: cur.id, title: cur.title } : null,
    scenes: d.scenes.map((s) => ({ id: s.id, title: s.title, status: s.status })),
    totals: totals(d, t), unplayed: unplayed(d).length, from: d.from, to: d.to, planned: d.planned,
  };
}

// ------------------------------------------------------------ écriture
/** Écrit un plan (version suivante) et prévient ceux qui le lisent (et ceux qui le lisaient). */
function write(ctx, row, { title = row.title, body = row.body, visibility = row.visibility, data }) {
  ctx.db.prepare('UPDATE entries SET title = ?, body = ?, visibility = ?, data = ?, version = version + 1, updated_at = ? WHERE id = ?')
    .run(title, body, visibility, toJson(data), now(), row.id);
  const after = rowOf(ctx, row.id);
  notifyPlan(ctx, after, row);
  return after;
}
function notifyPlan(ctx, row, before) {
  ctx.hub?.publish(row.campaign_id, { kind: 'entry', id: row.id, type: 'plan', action: 'updated' }, (a) => canReadPlan(ctx, a, row) || (!!before && canReadPlan(ctx, a, before)));
}
/** L'écran de table relit son état (lieu ou PNJ montré, ou retiré). */
const tvPublish = (ctx, cid) => ctx.hub?.publish(cid, { kind: 'tv', action: 'scene' }, (a) => !!a.display);

function checkExpedition(ctx, actor, id) {
  if (id == null || id === '') return null;
  const x = rowOf(ctx, id);
  if (!x || x.type !== 'expedition' || x.deleted_at || x.campaign_id !== actor.campaignId || !moduleOn(ctx, actor.campaignId, 'expeditions') || !canReadEntry(ctx, actor, x)) throw bad('Expédition introuvable.');
  if (!actor.isGm && !leadsExpedition(actor, x.id)) throw forbidden('Réservé aux MJ de l’expédition.');
  return x.id;
}
function checkSession(ctx, actor, id, expeditionId) {
  if (id == null || id === '') return null;
  const s = rowOf(ctx, id);
  if (!s || s.type !== 'session' || s.deleted_at || s.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, s)) throw bad('Session introuvable.');
  // MJ invité : seulement la soirée de sa sortie
  if (!actor.isGm && (!expeditionId || parseJson(s.data).expeditionId !== expeditionId)) throw forbidden('Réservé aux MJ de l’expédition.');
  return s.id;
}
/** Fiches nouvellement reliées : lisibles par l'acteur et du bon type (celles déjà reliées restent, même hors de sa vue). */
function checkLinks(ctx, actor, prev, next) {
  const before = linksOf(prev);
  const after = linksOf(next);
  for (const [kind, ids] of Object.entries(after)) {
    for (const id of ids) {
      if (before[kind].has(id)) continue;
      const r = rowOf(ctx, id);
      if (!r || r.deleted_at || r.campaign_id !== actor.campaignId || !LINKS[kind].includes(r.type) || !canReadEntry(ctx, actor, r)) {
        throw bad('Fiche liée introuvable : vérifie le lieu, les PNJ, les rencontres, les documents et les indices de la scène.', 'bad_link', { id });
      }
    }
  }
}
function editedData(ctx, actor, prev, input) {
  if (input.scenes !== undefined && (!Array.isArray(input.scenes) || input.scenes.length > LIMITS.scenes)) throw bad('Un plan de session compte 40 scènes au plus.');
  if (input.clues !== undefined && (!Array.isArray(input.clues) || input.clues.length > LIMITS.planClues)) throw bad('Un plan de session garde 40 indices à placer au plus.');
  for (const s of Array.isArray(input.scenes) ? input.scenes : []) {
    if (s && typeof s === 'object') {
      for (const [k, max] of /** @type {[string, number][]} */ ([['npcs', LIMITS.npcs], ['encounters', LIMITS.encounters], ['handouts', LIMITS.handouts], ['clues', LIMITS.clues]])) {
        if (Array.isArray(s[k]) && s[k].length > max) throw bad('Trop de fiches reliées à une scène : 12 PNJ, 4 rencontres, 8 documents et 12 indices au plus.');
      }
    }
  }
  const next = mergeEdit(prev, { scenes: input.scenes !== undefined ? input.scenes : prev.scenes, ...(input.clues !== undefined ? { clues: input.clues } : {}) });
  checkLinks(ctx, actor, prev, next);
  // 3.0 (lot 4, MJ11) : ambiance rattachée à une scène, une ambiance de la campagne (lue par un MJ)
  const had = new Set(prev.scenes.map((x) => x.ambiance).filter(Boolean));
  for (const sc of next.scenes) {
    if (!sc.ambiance || had.has(sc.ambiance)) continue;
    const r = rowOf(ctx, sc.ambiance);
    if (!r || r.deleted_at || r.campaign_id !== actor.campaignId || r.type !== 'ambiance' || !canReadEntry(ctx, actor, r)) throw bad('Ambiance introuvable : choisis une ambiance de la campagne.', 'bad_link', { id: sc.ambiance });
  }
  // 4.0 (immersion-scenes) : image nouvellement attachée à une scène, un fichier image de la campagne lisible par l'auteur
  const pics = new Set(prev.scenes.map((x) => x.image).filter(Boolean));
  for (const sc of next.scenes) {
    if (!sc.image || pics.has(sc.image)) continue;
    const a = sceneImageRow(ctx, actor.campaignId, sc.image);
    if (!a || !(a.owner_id === actor.userId || a.visibility === 'group' || a.visibility === 'gm')) throw bad('Image introuvable : choisis une image (PNG, JPEG, WebP, GIF ou AVIF) envoyée dans la campagne.', 'bad_image', { id: sc.image });
  }
  return next;
}
const bodyOf = (v) => str(v ?? '', { name: 'texte', max: LIMITS.body, trim: false });
const titleOf = (v) => str(v, { name: 'titre', min: 1, max: LIMITS.title });

// ------------------------------------------------------------ lectures
/** Plans de l'acteur et de l'équipe des MJ, soirées à venir et sorties à rattacher. */
export function list(ctx, actor, { all = false } = {}) {
  assertAccess(ctx, actor);
  const plans = readablePlans(ctx, actor);
  const open = plans.filter((p) => p.data.status !== 'closed');
  const closed = plans.filter((p) => p.data.status === 'closed');
  const sessionDate = (p) => (p.data.sessionId ? sessionInfo(ctx, actor, p.data.sessionId)?.date : null) || '9999-99-99';
  open.sort((a, b) => (a.data.status === 'live' ? 0 : 1) - (b.data.status === 'live' ? 0 : 1) || sessionDate(a).localeCompare(sessionDate(b)) || String(b.row.updated_at).localeCompare(String(a.row.updated_at)));
  const items = [...open, ...(all ? closed : closed.slice(0, 20))].map((p) => summary(ctx, actor, p.row, p.data));
  return { items, closedCount: closed.length, canCreate: true, gm: !!actor.isGm, expeditions: attachableExpeditions(ctx, actor), sessions: upcomingSessions(ctx, actor) };
}
/** Soirées à venir (planifiées, à partir d'aujourd'hui) et soirée en cours, lisibles par l'acteur. */
function upcomingSessions(ctx, actor) {
  const today = now().slice(0, 10);
  return ctx.db.prepare(`SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND data_status IN ('planned', 'live') ORDER BY created_at DESC LIMIT 60`)
    .all(actor.campaignId).filter((s) => canReadEntry(ctx, actor, s)).map((s) => sessionInfo(ctx, actor, s.id))
    .filter((s) => s.status === 'live' || !s.date || s.date >= today)
    .filter((s) => actor.isGm || actor.expGm?.includes(s.expeditionId))
    .sort((a, b) => (a.status === 'live' ? 0 : 1) - (b.status === 'live' ? 0 : 1) || String(a.date || '9999').localeCompare(String(b.date || '9999'))).slice(0, 12);
}
/** Sorties auxquelles rattacher un plan : MJ, les sorties proposées ou prévues ; MJ invité, les siennes. */
function attachableExpeditions(ctx, actor) {
  if (!moduleOn(ctx, actor.campaignId, 'expeditions')) return [];
  return ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'expedition' AND deleted_at IS NULL AND COALESCE(data_status, 'proposed') IN ('proposed', 'scheduled') ORDER BY updated_at DESC LIMIT 60")
    .all(actor.campaignId).filter((x) => canReadEntry(ctx, actor, x) && (actor.isGm || leadsExpedition(actor, x.id)))
    .map((x) => expeditionInfo(ctx, actor, x.id)).sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999'))).slice(0, 30);
}
export function get(ctx, actor, id) {
  assertAccess(ctx, actor);
  return view(ctx, actor, planRow(ctx, actor, id));
}

/** Soirée en cours lisible par l'acteur (celle de sa sortie d'abord, pour un MJ invité), ou null. */
function liveSession(ctx, actor) {
  const rows = ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND data_status = 'live' ORDER BY created_at DESC LIMIT 10")
    .all(actor.campaignId).filter((s) => canReadEntry(ctx, actor, s));
  if (actor.isGm) return rows[0] || null;
  return rows.find((s) => actor.expGm?.includes(parseJson(s.data).expeditionId)) || null;
}
/**
 * Plan de la soirée en cours, pour le panneau « Scène en cours » : le plan rattaché à la soirée, sinon celui de sa
 * sortie, sinon un plan déjà commencé sans soirée, sinon celui de la soirée planifiée du même jour. Hors soirée : un
 * plan commencé sans soirée. Avec : les plans à faire glisser (soirée finie, scènes non jouées), les prochains plans.
 */
export function current(ctx, actor) {
  assertAccess(ctx, actor);
  const plans = readablePlans(ctx, actor);
  const live = liveSession(ctx, actor);
  const open = plans.filter((p) => p.data.status !== 'closed');
  const sessionOf = (p) => (p.data.sessionId ? sessionInfo(ctx, actor, p.data.sessionId) : null);
  let plan = null;
  if (live) {
    const ld = parseJson(live.data);
    plan = open.find((p) => p.data.sessionId === live.id)
      || (ld.expeditionId ? open.find((p) => p.data.expeditionId === ld.expeditionId) : null)
      || open.find((p) => p.data.status === 'live' && !['live', 'ended'].includes(sessionOf(p)?.status))
      || open.find((p) => { const s = sessionOf(p); return s?.status === 'planned' && s.date && s.date === ld.date && (!p.data.expeditionId || p.data.expeditionId === ld.expeditionId); })
      || null;
  } else plan = open.find((p) => p.data.status === 'live' && !p.data.sessionId) || null;
  const toSlip = open.filter((p) => p !== plan && sessionOf(p)?.status === 'ended' && (unplayed(p.data).length || p.data.status === 'live'));
  const upcoming = open.filter((p) => p !== plan && p.data.status === 'draft' && !toSlip.includes(p))
    .sort((a, b) => String(sessionOf(a)?.date || '9999').localeCompare(String(sessionOf(b)?.date || '9999'))).slice(0, 3);
  return {
    session: live ? sessionInfo(ctx, actor, live.id) : null,
    plan: plan ? view(ctx, actor, plan.row) : null,
    candidates: live && !plan ? open.slice(0, 8).map((p) => summary(ctx, actor, p.row, p.data)) : [],
    toSlip: toSlip.slice(0, 5).map((p) => summary(ctx, actor, p.row, p.data)),
    upcoming: upcoming.map((p) => summary(ctx, actor, p.row, p.data)),
    sessions: upcomingSessions(ctx, actor).filter((s) => s.status === 'planned'),
  };
}

/**
 * Indices à placer sur toute la campagne : les indices (entrées « clue ») que l'acteur peut lire et qui ne sont pas
 * encore publiés au groupe, avec où chacun peut apparaître (scènes des plans ouverts, plusieurs possibles) et s'il a
 * été marqué trouvé ; plus les plans ouverts et leurs scènes, pour « Placer… ».
 */
export function clues(ctx, actor) {
  assertAccess(ctx, actor);
  const plans = readablePlans(ctx, actor);
  const byId = new Map(plans.map((p) => [p.row.id, p]));
  const places = cluePlaces(plans.map((p) => ({ id: p.row.id, data: p.data })));
  const found = foundClues(plans.map((p) => ({ id: p.row.id, data: p.data })));
  const rows = ctx.db.prepare(`SELECT e.* FROM entries e WHERE e.campaign_id = @cid AND e.type = 'clue' AND e.visibility <> 'group' AND ${entryReadableSql('e')} ORDER BY e.title COLLATE NOCASE LIMIT 500`)
    .all({ cid: actor.campaignId, ...sqlParams(actor) });
  const items = rows.map((r) => ({
    id: r.id, title: r.title, excerpt: excerptOf(r.body, 160), visibility: r.visibility, mine: r.owner_id === actor.userId,
    found: found.has(r.id),
    places: (places.get(r.id) || []).map((pl) => {
      const p = byId.get(pl.plan);
      const s = pl.scene ? p.data.scenes.find((x) => x.id === pl.scene) : null;
      return { plan: pl.plan, planTitle: p.row.title, scene: pl.scene, sceneTitle: s ? s.title : null, status: s ? s.status : null };
    }),
  }));
  const open = plans.filter((p) => p.data.status !== 'closed').map((p) => ({
    id: p.row.id, title: p.row.title, status: p.data.status,
    session: p.data.sessionId ? sessionInfo(ctx, actor, p.data.sessionId) : null,
    scenes: p.data.scenes.filter((s) => s.status !== 'slipped').map((s) => ({ id: s.id, title: s.title, status: s.status, clues: s.clues.length })),
  }));
  return { items, plans: open };
}

/** Plans d'une soirée et ce qui s'y est joué (bilan de la soirée, vu par les MJ seulement). */
export function forSession(ctx, actor, sessionId) {
  assertAccess(ctx, actor);
  const s = rowOf(ctx, sessionId);
  if (!s || s.type !== 'session' || s.deleted_at || !canReadEntry(ctx, actor, s)) throw notFound('Session introuvable.');
  const sx = parseJson(s.data).expeditionId || null;
  const t = now();
  const items = readablePlans(ctx, actor).filter((p) => p.data.sessionId === s.id || (sx && p.data.expeditionId === sx && !p.data.sessionId)).map(({ row, data }) => {
    const cache = new Map();
    return {
      id: row.id, title: row.title, status: data.status, totals: totals(data, t), to: data.to,
      scenes: data.scenes.map((x) => ({ id: x.id, title: x.title, status: x.status, minutes: x.minutes, spent: spentNow(x, t), to: x.to })),
      found: data.found.map((f) => { const r = refOf(ctx, actor, f.id, cache); return { id: f.id, title: r.missing ? null : r.title, revealed: !!r.revealed }; }),
    };
  });
  return { items };
}

// ------------------------------------------------------------ écritures
/** Nouveau plan : titre, visibilité (moi seul par défaut), soirée et sortie rattachées, scènes éventuelles. */
export function create(ctx, actor, input = {}) {
  assertAccess(ctx, actor);
  const title = titleOf(input.title);
  const visibility = input.visibility === 'gm' ? 'gm' : 'private';
  const expeditionId = checkExpedition(ctx, actor, input.expeditionId);
  if (!actor.isGm && !expeditionId) throw forbidden('Réservé au MJ.');
  const sessionId = checkSession(ctx, actor, input.sessionId, expeditionId);
  const base = cleanPlan({ sessionId, expeditionId });
  const data = input.scenes !== undefined || input.clues !== undefined ? { ...editedData(ctx, actor, base, input), sessionId, expeditionId } : base;
  const e = entries.create(ctx, asWriter(actor, expeditionId), { type: 'plan', title, body: bodyOf(input.body), visibility, data }, { trusted: true });
  const row = rowOf(ctx, e.id);
  // MJ invité : les avis des entrées ne lui parviennent pas (sa portée passe par la sortie du plan)
  notifyPlan(ctx, row);
  return view(ctx, actor, row);
}

/** Modification (éditeur) : titre, notes, visibilité (auteur), soirée, sortie, scènes et indices du plan. */
export function save(ctx, actor, id, input = {}) {
  assertAccess(ctx, actor);
  const row = planRow(ctx, actor, id);
  if (input.ifVersion != null && Number(input.ifVersion) !== row.version) throw conflict('Quelqu’un a modifié ce plan entre-temps. Recharge pour voir sa version.', { current: view(ctx, actor, row) });
  const prev = dataOf(row);
  const title = input.title !== undefined ? titleOf(input.title) : row.title;
  const body = input.body !== undefined ? bodyOf(input.body) : row.body;
  let visibility = row.visibility;
  if (input.visibility !== undefined) {
    const v = oneOf(input.visibility, ['private', 'gm'], { name: 'visibilité' });
    if (v !== row.visibility && row.owner_id !== actor.userId) throw forbidden('Seul l’auteur peut changer la visibilité.');
    visibility = v;
  }
  const data = input.scenes !== undefined || input.clues !== undefined ? editedData(ctx, actor, prev, input) : { ...prev };
  if (input.expeditionId !== undefined && (input.expeditionId || null) !== prev.expeditionId) {
    if (!actor.isGm) throw forbidden('Réservé au MJ.');
    data.expeditionId = checkExpedition(ctx, actor, input.expeditionId);
  }
  if (input.sessionId !== undefined) data.sessionId = checkSession(ctx, actor, input.sessionId, data.expeditionId);
  // le plan reste à portée de qui le modifie : un MJ invité ne le détache pas de sa sortie
  if (!actor.isGm && !leadsExpedition(actor, data.expeditionId)) throw forbidden('Réservé aux MJ de l’expédition.');
  const after = write(ctx, row, { title, body, visibility, data: cleanPlan(data) });
  try { sceneChange(ctx, actor, row.id, prev, dataOf(after)); } catch (e) { ctx.log?.warn?.('régie', e?.message || String(e)); }
  return view(ctx, actor, after);
}

/**
 * Rattache le plan à la soirée en cours au premier geste de conduite, s'il ne l'est encore à aucune soirée commencée
 * (une soirée planifiée depuis les disponibilités est une autre entrée que la soirée lancée ce soir-là).
 */
function attachLive(ctx, actor, d) {
  const live = liveSession(ctx, actor);
  if (!live || d.sessionId === live.id) return d;
  const ld = parseJson(live.data);
  if (d.expeditionId && ld.expeditionId !== d.expeditionId) return d;
  if (!actor.isGm && !leadsExpedition(actor, ld.expeditionId)) return d;
  const cur = d.sessionId ? rowOf(ctx, d.sessionId) : null;
  if (cur && !cur.deleted_at && parseJson(cur.data).status !== 'planned') return d;
  // la soirée planifiée reste notée (elle n'est plus « sans plan » dans la liste)
  return { ...d, sessionId: live.id, planned: cur && !cur.deleted_at ? cur.id : d.planned };
}

/**
 * Geste de conduite (scène suivante, commencer, jouée, passée, remise, indice trouvé, ordre, clore, rouvrir).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ op?: string, args?: any }} [options]
 */
export function op(ctx, actor, id, { op: name, args } = {}) {
  assertAccess(ctx, actor);
  const row = planRow(ctx, actor, id);
  const prev = dataOf(row);
  const d = ['start', 'next'].includes(name) ? attachLive(ctx, actor, prev) : prev;
  const r = applyOp(d, String(name || ''), args && typeof args === 'object' ? args : {}, now());
  if (!r.ok) throw bad(OP_MSG[r.error] || OP_MSG.bad_op, `scene_${r.error}`);
  if (!r.changed && d === prev) return view(ctx, actor, row);
  const after = write(ctx, row, { data: r.data });
  // 3.0 (lot 4) : une scène commence → l'ambiance qui lui est rattachée part toute seule (MJ11), le lieu de départ de
  // l'ouverture de la soirée (VP25)
  const nd = dataOf(after);
  if (['start', 'next'].includes(name) && nd.current && nd.current !== prev.current) {
    try { onSceneStart(ctx, actor, nd.scenes.find((x) => x.id === nd.current)); } catch (e) { ctx.log?.warn?.('régie', e?.message || String(e)); }
    try { sceneCommence(ctx, actor, nd.scenes.find((x) => x.id === nd.current)); } catch (e) { ctx.log?.warn?.('musique', e?.message || String(e)); }
  }
  // 4.0 (immersion-scenes) : la scène illustrée suit (montrée dès son début si la campagne le veut, effacée sinon)
  try { sceneChange(ctx, actor, row.id, prev, nd); } catch (e) { ctx.log?.warn?.('régie', e?.message || String(e)); }
  return view(ctx, actor, after);
}

/**
 * Faire glisser ce qui n'a pas été joué vers un autre plan (existant et ouvert, ou nouveau) : scènes choisies (par
 * défaut : à jouer et en cours), indices pas encore trouvés ni publiés (sauf clues: false). Le plan source est clos.
 */
export function slip(ctx, actor, id, input = {}) {
  assertAccess(ctx, actor);
  const row = planRow(ctx, actor, id);
  const src = dataOf(row);
  let target = null;
  if (input.to) {
    target = planRow(ctx, actor, input.to);
    if (target.id === row.id) throw bad('Choisis un autre plan.');
    if (dataOf(target).status === 'closed') throw bad(OP_MSG.closed);
  }
  const ids = input.scenes === undefined || input.scenes === null ? null : (Array.isArray(input.scenes) ? input.scenes : []).filter(isSceneId);
  const revealed = new Set([...allLinks(src)].filter((cid) => rowOf(ctx, cid)?.visibility === 'group'));
  let out;
  ctx.db.transaction(() => {
    if (!target) {
      const expeditionId = actor.isGm ? checkExpedition(ctx, actor, input.expeditionId) : src.expeditionId;
      const sessionId = checkSession(ctx, actor, input.sessionId, expeditionId);
      const e = entries.create(ctx, asWriter(actor, expeditionId), { type: 'plan', title: titleOf(input.title || row.title), body: '', visibility: row.visibility, data: cleanPlan({ sessionId, expeditionId }) }, { trusted: true });
      target = rowOf(ctx, e.id);
    }
    const r = slipPlan(src, dataOf(target), { scenes: ids, clues: input.clues !== false, revealed, source: { id: row.id, title: row.title }, target: { id: target.id, title: target.title }, now: now() });
    const s2 = write(ctx, row, { data: r.source });
    const t2 = write(ctx, target, { data: r.target });
    out = { source: view(ctx, actor, s2), target: view(ctx, actor, t2), moved: r.moved.length, clues: r.clues.length };
  })();
  try { sceneChange(ctx, actor, row.id, src, dataOf(rowOf(ctx, row.id))); } catch (e) { ctx.log?.warn?.('régie', e?.message || String(e)); }
  return out;
}

/**
 * Place un indice dans des scènes (plusieurs possibles) et/ou parmi les indices à placer d'un plan, pour tous les plans
 * ouverts de l'acteur : places = [{ plan, scene }] (scene null : indice du plan). Il est retiré des autres places.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} clueId
 * @param {{ places?: any }} [options]
 */
export function placeClueIn(ctx, actor, clueId, { places } = {}) {
  assertAccess(ctx, actor);
  const clue = rowOf(ctx, clueId);
  if (!clue || clue.type !== 'clue' || clue.deleted_at || !canReadEntry(ctx, actor, clue)) throw notFound('Indice introuvable.');
  const list = (Array.isArray(places) ? places : []).filter((p) => p && isEntryId(p.plan)).slice(0, 60).map((p) => ({ plan: p.plan, scene: isSceneId(p.scene) ? p.scene : null }));
  const plans = readablePlans(ctx, actor).filter((p) => p.data.status !== 'closed');
  for (const p of list) if (!plans.some((x) => x.row.id === p.plan)) throw notFound('Plan de session introuvable.');
  ctx.db.transaction(() => {
    for (const p of plans) {
      const here = list.filter((x) => x.plan === p.row.id);
      if (!here.length && !allLinks(p.data).has(clue.id)) continue;
      const r = placeClue(p.data, clue.id, here);
      if (r.error) throw bad('Trop d’indices au même endroit : 12 par scène et 40 par plan au plus.');
      write(ctx, p.row, { data: r.data });
    }
  })();
  return clues(ctx, actor);
}

/**
 * Montrer un lieu ou un PNJ de la scène sur l'écran de table (MJ de la campagne) : la fiche doit déjà être publiée au
 * groupe (l'écran ne montre que ce que la table peut lire). entryId vide : retirer. Un seul envoi à la fois.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ entryId?: string }} [options]
 */
export function showOnTv(ctx, actor, id, { entryId } = {}) {
  assertAccess(ctx, actor);
  if (!actor.isGm) throw forbidden('Réservé au MJ.');
  const row = planRow(ctx, actor, id);
  const d = dataOf(row);
  if (!entryId) d.tv = null;
  else {
    const e = rowOf(ctx, entryId);
    if (!e || e.deleted_at || e.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, e) || !TV_TYPES.includes(e.type)) throw bad('Seul un lieu ou un PNJ se montre sur l’écran de table.');
    if (e.visibility !== 'group') throw new AppError(409, 'not_published', 'Publie d’abord cette fiche au groupe : l’écran de table ne montre que ce que la table peut lire.');
    const others = ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'plan' AND id <> ? AND deleted_at IS NULL AND json_extract(data, '$.tv') IS NOT NULL").all(actor.campaignId, row.id);
    for (const o of others) write(ctx, o, { data: { ...dataOf(o), tv: null } });
    d.tv = { id: e.id, at: now() };
  }
  const after = write(ctx, row, { data: d });
  tvPublish(ctx, actor.campaignId);
  return view(ctx, actor, after);
}

/**
 * Ce que l'écran de table montre d'un plan (services/display.js) : le dernier lieu ou PNJ envoyé par un MJ, s'il est
 * toujours publié au groupe et envoyé pendant la soirée en cours (s'il y en a une) ; rien d'autre du plan ne sort.
 */
export function tvShown(ctx, actor, token, session, assetUrl = (id) => `/api/display/${encodeURIComponent(token)}/assets/${encodeURIComponent(id)}`) {
  if (!moduleOn(ctx, actor.campaignId, MODULE)) return null;
  const r = ctx.db.prepare("SELECT data FROM entries WHERE campaign_id = ? AND type = 'plan' AND deleted_at IS NULL AND json_extract(data, '$.tv.at') IS NOT NULL ORDER BY json_extract(data, '$.tv.at') DESC LIMIT 1").get(actor.campaignId);
  const tv = r ? cleanPlan(parseJson(r.data)).tv : null;
  if (!tv || (session?.startedAt && tv.at < session.startedAt)) return null;
  const e = rowOf(ctx, tv.id);
  if (!e || e.deleted_at || e.campaign_id !== actor.campaignId || e.visibility !== 'group' || !TV_TYPES.includes(e.type)) return null;
  const d = parseJson(e.data);
  const img = typeof d.portrait === 'string' && d.portrait && ctx.db.prepare("SELECT 1 FROM assets WHERE id = ? AND campaign_id = ? AND visibility = 'group'").get(d.portrait, actor.campaignId)
    ? assetUrl(d.portrait) : null;
  return { id: e.id, type: e.type, title: e.title, body: String(e.body || '').slice(0, 4000), revealedAt: tv.at, image: img };
}

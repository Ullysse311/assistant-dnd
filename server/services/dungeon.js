// 2.5 (M6 + M8) : salles de donjon et pièges (logique dans shared/rooms.js et shared/traps.js).
//
// - Catalogue des pièges (MJ) : les pièges du SRD de la version de règles de la campagne (2024 : SRD 5.2.1 ; 2014 :
//   SRD 5.1), avec le passage du texte anglais de chacun, et les pièges maison du MJ (entrées « trap », visibilité MJ,
//   écrites seulement ici : services/entries.js refuse de les créer ou d'en changer les données par ailleurs).
// - Donjon d'une carte : map.data.dungeon = { traps (pièges posés), tv (salle et texte montrés sur l'écran de table),
//   launch (dernier lancement de rencontre, pour l'annuler) }. Jamais écrit par PATCH de la carte (services/cartes.js
//   guardMapWrite le garde) ni servi avec elle (projectEntryData le retire) : routes …/entries/:id/dungeon, MJ et auteur
//   de la carte seulement ; l'écran de table, le lancement d'une rencontre, le déclenchement (demande de jet) : MJ.
//   Une écriture ici ne change pas la version de la carte (l'éditeur ouvert n'est pas dérangé).
// - Rien ne s'applique tout seul aux fiches des joueurs : un piège déclenché hors combat tire les dégâts et envoie la
//   sauvegarde en demande de jet (le mot de la demande dit les dégâts) ; en combat, la feuille « Dégâts de zone » (M3)
//   fait le reste, et chaque joueur subit les dégâts sur sa fiche.
import { randomInt } from 'node:crypto';
import { newId, now } from '../lib/ids.js';
import { notFound, forbidden, bad } from '../lib/errors.js';
import { assertReadEntry } from '../lib/perms.js';
import { parseJson, toJson } from '../db/index.js';
import { gridInfo, rleDecode, alphabetOf, cellCenter, REV_CODES, isFogged, roomCells } from '../../shared/mapdata.js';
import { roomById, roomSpots, roomBox } from '../../shared/rooms.js';
import {
  trapsOf, srdTrap, trapText, normalizeTrap, isTrapError, homebrewTrap, normalizePlaced, validRef, TRAP_LIMITS, TRAP_STATES, ON_SAVE,
  triggerPlan, tierIndex, partyLevel, resetsAfter,
} from '../../shared/traps.js';
import { snapToken, sizeFromSrd, tokenFromCombatant, tokenCells, normalizeBoard } from '../../shared/board.js';
import { roll as rollDice } from '../../shared/rules/dice.js';
import { RULESETS } from '../../shared/rulesets.js';
import { DAMAGE_TYPES, ABILITY_IDS } from '../../shared/i18n-terms.js';
import { REQ_LIMITS } from '../../shared/rollrequest.js';
import { fullMapView } from './cartes.js';
import * as entries from './entries.js';
import * as boardSvc from './board.js';
import * as srd from './srd.js';
import * as rollrequests from './rollrequests.js';
import * as characters from './characters.js';
import * as combatSvc from './combat.js';
import * as encounters from './encounters.js';

const rng = (n) => randomInt(1, Math.max(1, n) + 1);
const gmOnly = (actor, msg = 'Réservé au MJ.') => { if (!actor.isGm || actor.readOnly || actor.display) throw forbidden(msg); };

// ------------------------------------------------------------ catalogue
/** Édition des pièges de la campagne ('2014' | '2024') et sa version de règles. */
export function editionOf(ctx, campaignId) {
  const ruleset = srd.rulesetFor(ctx, campaignId);
  return { ruleset, edition: RULESETS[ruleset]?.edition === '2014' ? '2014' : '2024' };
}
/** Passage du texte du SRD d'un piège (anglais), '' si la version de règles ne l'a pas. */
function textOf(ctx, trap, ruleset) {
  const rec = srd.get(ctx, 'outil', trap.rule, { ruleset }) || srd.get(ctx, 'regle', trap.rule, { ruleset });
  return rec ? trapText(rec.d, trap) : '';
}
function homebrewRows(ctx, campaignId) {
  return ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'trap' AND deleted_at IS NULL ORDER BY title COLLATE NOCASE").all(campaignId);
}
function homebrewOut(row) {
  let data;
  try { data = normalizeTrap({ name: row.title, ...parseJson(row.data) }); } catch { data = normalizeTrap({ name: row.title || '?' }); }
  return { ...homebrewTrap(row.id, data), ref: `hb:${row.id}`, entryId: row.id, version: row.version, updatedAt: row.updated_at };
}
/** Catalogue (MJ) : { edition, ruleset, attribution, items (SRD, avec text), homebrew }. */
export function catalog(ctx, actor) {
  gmOnly(actor);
  const { ruleset, edition } = editionOf(ctx, actor.campaignId);
  const items = trapsOf(edition).map((t) => ({ ...t, ref: `srd:${t.id}`, text: textOf(ctx, t, ruleset) }));
  return { edition, ruleset, source: RULESETS[ruleset].short, license: RULESETS[ruleset].license, items, homebrew: homebrewRows(ctx, actor.campaignId).map(homebrewOut) };
}
/** Piège d'une référence (« srd:<id> » de l'édition de la campagne, « hb:<entrée> »), ou null. */
export function resolveRef(ctx, actor, ref, edition = editionOf(ctx, actor.campaignId).edition) {
  if (!validRef(ref)) return null;
  const [kind, id] = String(ref).split(':');
  if (kind === 'srd') return srdTrap(edition, id) || srdTrap(edition === '2014' ? '2024' : '2014', id);
  const row = ctx.db.prepare("SELECT * FROM entries WHERE id = ? AND campaign_id = ? AND type = 'trap' AND deleted_at IS NULL").get(id, actor.campaignId);
  return row && actor.isGm ? homebrewOut(row) : null;
}

const cleanTrap = (body) => {
  try { return normalizeTrap(body); } catch (e) { if (isTrapError(e)) throw bad(e.message, 'bad_trap'); throw e; }
};
function trapRow(ctx, actor, id) {
  const row = ctx.db.prepare("SELECT * FROM entries WHERE id = ? AND campaign_id = ? AND type = 'trap' AND deleted_at IS NULL").get(String(id || ''), actor.campaignId);
  if (!row) throw notFound('Piège maison introuvable.');
  return row;
}
/** Nouveau piège maison (MJ) : entrée « trap » visible des MJ seulement. */
export function createTrap(ctx, actor, body = {}) {
  gmOnly(actor, 'Seul le MJ crée un piège maison.');
  const data = cleanTrap(body);
  const n = ctx.db.prepare("SELECT COUNT(*) AS n FROM entries WHERE campaign_id = ? AND type = 'trap' AND deleted_at IS NULL").get(actor.campaignId).n;
  if (n >= TRAP_LIMITS.custom) throw bad(`Pièges maison : ${TRAP_LIMITS.custom} au plus par campagne.`, 'too_many');
  const { name, ...rest } = data;
  const e = entries.create(ctx, actor, { type: 'trap', title: name, visibility: 'gm', data: rest }, { trusted: true });
  return homebrewOut(ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(e.id));
}
/** Piège maison modifié (MJ). */
export function updateTrap(ctx, actor, id, body = {}) {
  gmOnly(actor, 'Seul le MJ modifie un piège maison.');
  const row = trapRow(ctx, actor, id);
  const { name, ...rest } = cleanTrap(body);
  const t = now();
  ctx.db.prepare('INSERT INTO entry_revisions (entry_id, editor_id, title, body, data, visibility, acl, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, actor.userId, row.title, row.body, row.data, row.visibility, null, t);
  ctx.db.prepare('UPDATE entries SET title = ?, data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(name, toJson(rest), t, row.id);
  const after = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id);
  entries.notify(ctx, after, 'updated');
  return homebrewOut(after);
}
/** Piège maison supprimé (corbeille de son auteur, comme toute entrée). */
export function removeTrap(ctx, actor, id) {
  gmOnly(actor, 'Seul le MJ supprime un piège maison.');
  const row = trapRow(ctx, actor, id);
  return entries.remove(ctx, actor, row.id);
}

// ------------------------------------------------------------ donjon d'une carte
function mapRow(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL').get(String(id || ''));
  assertReadEntry(ctx, actor, row);
  if (row.type !== 'map') throw notFound('Élément introuvable.');
  if (actor.readOnly || actor.display || actor.role === 'guest' || !fullMapView(actor, row)) throw forbidden('Seuls le MJ et l’auteur de la carte voient ses salles et ses pièges.');
  return row;
}
const fresh = (ctx, id) => ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
function cleanTv(v) {
  if (!v || typeof v !== 'object' || typeof v.room !== 'string' || typeof v.at !== 'string') return null;
  const out = { room: v.room.slice(0, 40), at: v.at.slice(0, 40) };
  if (typeof v.text === 'string' && v.text) out.text = v.text.slice(0, 2000);
  if (typeof v.title === 'string' && v.title) out.title = v.title.slice(0, 80);
  return out;
}
/** Donjon stocké d'une carte, nettoyé : { traps, tv, launch }. */
export function dungeonOf(data) {
  const d = data?.dungeon && typeof data.dungeon === 'object' ? data.dungeon : {};
  const traps = (Array.isArray(d.traps) ? d.traps : []).map(normalizePlaced).filter(Boolean).slice(0, TRAP_LIMITS.placed);
  const launch = d.launch && typeof d.launch === 'object' && typeof d.launch.combat === 'string' ? d.launch : null;
  return { traps, tv: cleanTv(d.tv), launch };
}
/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {any} row
 * @param {any} [dz]
 * @param {Record<string, any>} [extra]
 * @returns {Record<string, any>}
 */
function present(ctx, actor, row, dz = dungeonOf(parseJson(row.data)), extra = {}) {
  const { edition } = editionOf(ctx, row.campaign_id);
  const launch = dz.launch ? { room: dz.launch.room, enc: dz.launch.enc, combat: dz.launch.combat, created: !!dz.launch.created, tokens: (dz.launch.tokens || []).length, at: dz.launch.at } : null;
  return { id: row.id, edition, traps: dz.traps, tv: dz.tv, launch, canGm: !!actor.isGm, ...extra };
}
export function get(ctx, actor, mapId) { return present(ctx, actor, mapRow(ctx, actor, mapId)); }

/** Écrit le donjon sur la data la plus fraîche de la carte (le plateau a pu changer juste avant). */
function save(ctx, rowId, dz) {
  const row = fresh(ctx, rowId);
  const data = parseJson(row.data) || {};
  // 4.3 (plans-peuples) : brouillon du peuplement et zones (services/peuplement.js) gardés tels quels
  const { traps: _t, tv: _v, launch: _l, ...autres } = data.dungeon && typeof data.dungeon === 'object' ? data.dungeon : {};
  const out = { ...autres, traps: dz.traps };
  if (dz.tv) out.tv = dz.tv;
  if (dz.launch) out.launch = dz.launch;
  ctx.db.prepare('UPDATE entries SET data = ?, updated_at = ? WHERE id = ?').run(toJson({ ...data, dungeon: out }), now(), row.id);
  const after = fresh(ctx, row.id);
  entries.notify(ctx, after, 'updated');
  return after;
}
function gridOf(data) {
  if (!data?.grid) return null;
  try { const g = gridInfo(data.grid); return { g, cells: rleDecode(data.grid.cells ?? '', g.n, alphabetOf(g)) }; } catch { return null; }
}
function occupiedOf(g, board) {
  const occ = new Set();
  let b; try { b = normalizeBoard(board); } catch { b = normalizeBoard(null); }
  for (const t of b.tokens) for (const i of tokenCells(g, t)) occ.add(i);
  return { occ, tokens: b.tokens };
}
const roomOf = (data, id) => {
  const hit = roomById(Array.isArray(data?.rooms) ? data.rooms : [], id);
  if (!hit) throw bad('Salle introuvable : enregistre la carte, puis réessaie.', 'no_room');
  return hit.room;
};
/** Niveau du groupe : moyenne des niveaux des personnages actifs des joueurs. */
function groupLevel(ctx, actor) {
  const pcs = rollrequests.playerChars(ctx, actor.campaignId);
  return partyLevel(characters.list(ctx, actor, { status: 'active' }).filter((c) => pcs.has(c.id)).map((c) => c.level));
}
/** Nom d'un piège dans la langue de la table (jeton, mot de la demande de jet). */
const trapName = (trap, lang) => (trap.hb ? trap.name : lang === 'fr' ? trap.fr : trap.en);
const dmgName = (type, lang) => { const d = DAMAGE_TYPES.find((x) => x.id === type); return d ? (lang === 'fr' ? d.fr.toLowerCase() : d.en) : ''; };

/** Une opération sur le donjon d'une carte ; renvoie le donjon, et ce que l'opération a produit. */
export async function op(ctx, actor, mapId, body = {}) {
  const row = mapRow(ctx, actor, mapId);
  const data = parseJson(row.data) || {};
  const dz = dungeonOf(data);
  const { edition } = editionOf(ctx, row.campaign_id);
  const lang = encounters.tableLang(ctx, row.campaign_id);
  const find = (id) => { const p = dz.traps.find((x) => x.id === id); if (!p) throw notFound('Piège introuvable sur cette carte.'); return p; };
  const trapOf = (p) => resolveRef(ctx, actor, p.ref, edition);
  const line = (p, l) => { p.log = [...(p.log || []), { at: now(), ...l }].slice(-TRAP_LIMITS.log); };
  switch (body.op) {
    case 'trapAdd': {
      const trap = resolveRef(ctx, actor, body.ref, edition);
      if (!trap) throw bad('Piège inconnu.', 'bad_trap');
      if (dz.traps.length >= TRAP_LIMITS.placed) throw bad(`Pièges posés : ${TRAP_LIMITS.placed} au plus par carte.`, 'too_many');
      const room = body.room ? roomOf(data, String(body.room)) : null;
      const tier = Number.isInteger(body.tier) ? Math.max(0, Math.min(trap.tiers.length - 1, body.tier)) : tierIndex(trap, groupLevel(ctx, actor));
      const p = normalizePlaced({ id: newId(10), ref: body.ref, tier, room: room?.id, name: body.name, note: body.note });
      if (body.token) {
        const gr = gridOf(data);
        if (!gr) throw bad('Cette carte n’a pas de grille : pose le piège sans jeton.', 'no_grid');
        const { occ } = occupiedOf(gr.g, data.board);
        let cell = Number.isInteger(body.cell) && body.cell >= 0 && body.cell < gr.g.n ? body.cell : null;
        if (cell === null && room) [cell] = roomSpots(gr.g, gr.cells, room, occ, 1);
        if (cell === null || cell === undefined) throw bad('Choisis une case ou une salle pour le jeton du piège.', 'no_cell');
        const [cx, cy] = cellCenter(gr.g, cell);
        const [x, y] = snapToken(gr.g, cx, cy, 'M') || [cx, cy];
        const tok = { id: newId(), k: 'trap', name: (p.name || trapName(trap, lang)).slice(0, 60), x, y, size: 'M', hidden: true };
        boardSvc.op(ctx, actor, row.id, { op: 'add', tokens: [tok] });
        p.tok = tok.id; p.x = cell % gr.g.cols; p.y = Math.floor(cell / gr.g.cols);
      }
      dz.traps.push(p);
      return present(ctx, actor, save(ctx, row.id, dz), dz, { trap: p });
    }
    case 'trapUpdate': {
      const p = find(body.id);
      const trap = trapOf(p);
      const patch = body.patch && typeof body.patch === 'object' ? body.patch : {};
      if (Number.isInteger(patch.tier) && trap) p.tier = Math.max(0, Math.min(trap.tiers.length - 1, patch.tier));
      if (patch.st !== undefined) {
        if (!TRAP_STATES.includes(patch.st)) throw bad('État de piège inconnu.', 'bad_trap');
        if (patch.st !== p.st) line(p, { k: patch.st === 'found' ? 'found' : patch.st === 'disarmed' ? 'disarmed' : patch.st === 'armed' ? 'armed' : 'note' });
        p.st = patch.st;
        if (patch.st === 'armed') delete p.fired;
      }
      if (patch.name !== undefined) { const n = String(patch.name || '').trim().slice(0, TRAP_LIMITS.name); if (n) p.name = n; else delete p.name; }
      if (patch.note !== undefined) { const n = String(patch.note || '').trim().slice(0, TRAP_LIMITS.note); if (n) p.note = n; else delete p.note; }
      if (patch.room !== undefined) { if (patch.room) p.room = roomOf(data, String(patch.room)).id; else delete p.room; }
      Object.assign(p, normalizePlaced(p));
      return present(ctx, actor, save(ctx, row.id, dz), dz, { trap: p });
    }
    case 'trapRemove': {
      const p = find(body.id);
      if (p.tok) { try { boardSvc.op(ctx, actor, row.id, { op: 'remove', ids: [p.tok] }); } catch { /* jeton déjà retiré */ } }
      dz.traps = dz.traps.filter((x) => x !== p);
      return present(ctx, actor, save(ctx, row.id, dz), dz, { removed: p });
    }
    case 'trapLog': {
      // une demande de jet (Chercher, Désamorcer) ou une zone de combat (Déclencher en combat) lancée par l'appli
      const p = find(body.id);
      const k = ['search', 'disarm', 'trigger'].includes(body.k) ? body.k : null;
      if (!k) throw bad('Action de piège inconnue.', 'bad_trap');
      line(p, { k, req: body.req, combat: body.combat, dc: body.dc, total: body.total, ab: body.ab, type: body.type });
      if (k === 'trigger') {
        p.fired = (p.fired || 0) + 1;
        if (!resetsAfter(trapOf(p), p.fired)) p.st = 'spent';
      }
      Object.assign(p, normalizePlaced(p));
      return present(ctx, actor, save(ctx, row.id, dz), dz, { trap: p });
    }
    case 'trapTrigger': {
      gmOnly(actor, 'Seul le MJ déclenche un piège.');
      const p = find(body.id);
      const trap = trapOf(p);
      if (!trap) throw bad('Piège inconnu.', 'bad_trap');
      const darts = trap.per ? (Number.isInteger(body.darts) && body.darts >= 1 && body.darts <= 9 ? body.darts : rng(3)) : 1;
      const plan = triggerPlan(trap, p.tier, { darts });
      const ab = body.ab !== undefined ? (body.ab === '' || body.ab === null ? '' : ABILITY_IDS.includes(body.ab) ? body.ab : null) : plan.ab;
      if (ab === null) throw bad('Sauvegarde inconnue.', 'bad_trap');
      const dc = ab ? (body.dc !== undefined && body.dc !== null && body.dc !== '' ? Number(body.dc) : plan.dc) : null;
      if (ab && !(Number.isInteger(dc) && dc >= REQ_LIMITS.dcMin && dc <= REQ_LIMITS.dcMax)) throw bad('DD de la sauvegarde : entre 1 et 40.', 'bad_trap');
      const expr = body.expr !== undefined ? String(body.expr || '').replace(/\s+/g, '').slice(0, 40) : plan.expr;
      const type = body.type !== undefined ? (DAMAGE_TYPES.some((x) => x.id === body.type) ? body.type : '') : plan.type;
      const onSave = ON_SAVE.includes(body.onSave) ? body.onSave : plan.onSave;
      let r = null;
      if (expr) { try { r = rollDice(expr, { rng, lang: actor.user?.lang }); } catch (e) { throw bad(e.message || 'Expression de dés invalide.'); } }
      const chars = rollrequests.playerChars(ctx, actor.campaignId);
      const targets = [...new Set((Array.isArray(body.targets) ? body.targets : []).map(String))];
      if (targets.some((id) => !chars.has(id))) throw bad('Liste de personnages invalide.', 'bad_targets');
      let request = null;
      if (ab && targets.length) {
        const name = p.name || trapName(trap, lang);
        const dmg = r ? `${r.total}${type ? ` ${dmgName(type, lang)}` : ''}` : '';
        const tail = !r ? '' : lang === 'fr'
          ? (onSave === 'half' ? ', moitié si réussite' : onSave === 'none' ? ', rien si réussite' : ' (la sauvegarde évite l’état)')
          : (onSave === 'half' ? ', half on a success' : onSave === 'none' ? ', none on a success' : ' (the save avoids the condition)');
        const note = `${name}${dmg ? (lang === 'fr' ? ` : ${dmg}` : `: ${dmg}`) : ''}${tail}`.slice(0, REQ_LIMITS.note);
        request = rollrequests.create(ctx, actor, { check: { type: 'save', id: ab }, targets, dc, showDc: true, note });
      }
      line(p, { k: 'trigger', req: request?.id, total: r?.total, detail: r ? r.detail || '' : '', dc, ab: ab || undefined, type: type || undefined, onSave, chars: targets, n: trap.per ? darts : undefined });
      p.fired = (p.fired || 0) + 1;
      if (!resetsAfter(trap, p.fired)) p.st = 'spent';
      Object.assign(p, normalizePlaced(p));
      return present(ctx, actor, save(ctx, row.id, dz), dz, { trap: p, roll: r ? { total: r.total, detail: r.detail || '', expr } : null, request, darts: trap.per ? darts : null });
    }
    case 'tv': {
      gmOnly(actor, 'Seul le MJ choisit ce que montre l’écran de table.');
      if (row.visibility !== 'group') throw bad('Publie d’abord la carte au groupe pour la montrer sur l’écran de table.', 'not_group');
      const room = roomOf(data, String(body.room || ''));
      boardSvc.op(ctx, actor, row.id, { op: 'settings', tv: true });
      dz.tv = { room: room.id, at: now() };
      if (body.text && room.read) dz.tv.text = String(room.read).slice(0, 2000);
      if (body.title && room.name) dz.tv.title = String(room.name).slice(0, 80);
      return present(ctx, actor, save(ctx, row.id, dz), dz);
    }
    case 'tvClear': {
      gmOnly(actor, 'Seul le MJ choisit ce que montre l’écran de table.');
      dz.tv = null;
      return present(ctx, actor, save(ctx, row.id, dz), dz);
    }
    case 'encounter': {
      gmOnly(actor, 'Seul le MJ lance une rencontre.');
      const room = roomOf(data, String(body.room || ''));
      const encId = String(body.enc || room.enc || '');
      if (!encId) throw bad('Aucune rencontre liée à cette salle.', 'no_encounter');
      const chars = Array.isArray(body.chars) ? body.chars : [];
      const res = await encounters.launch(ctx, actor, encId, { hidden: body.hidden === undefined ? undefined : !!body.hidden, merge: !!body.merge, characterIds: chars });
      const placed = placeInRoom(ctx, actor, row.id, room, res);
      dz.launch = { room: room.id, enc: encId, combat: res.combat.id, created: res.created, added: res.added, tokens: placed.tokens, before: res.encounter.before, at: now() };
      return present(ctx, actor, save(ctx, row.id, dz), dz, { combat: { id: res.combat.id, name: res.combat.name, created: res.created, added: res.added.length }, placed: placed.tokens.length, linked: placed.linked, ...(placed.error ? { placeError: placed.error } : {}) });
    }
    case 'encounterUndo': {
      gmOnly(actor, 'Seul le MJ lance une rencontre.');
      const L = dz.launch;
      if (!L) throw bad('Aucun lancement à annuler.', 'nothing');
      const ids = new Set(L.tokens || []);
      const onBoard = boardSvc.get(ctx, actor, row.id).board.tokens.filter((t) => ids.has(t.id)).map((t) => t.id);
      if (onBoard.length) boardSvc.op(ctx, actor, row.id, { op: 'remove', ids: onBoard });
      const cb = combatSvc.current(ctx, actor);
      if (cb && cb.id === L.combat) {
        if (L.created) await combatSvc.op(ctx, actor, cb.id, 'end', {});
        else for (const id of L.added || []) { if ((cb.order || []).some((c) => c.id === id)) { try { await combatSvc.op(ctx, actor, cb.id, 'remove', { id }); } catch { /* déjà retiré */ } } }
      }
      encounters.restore(ctx, actor, L.enc, L.before);
      dz.launch = null;
      return present(ctx, actor, save(ctx, row.id, dz), dz, { undone: { tokens: onBoard.length, ended: !!(cb && cb.id === L.combat && L.created) } });
    }
    default: throw bad('Opération inconnue.', 'bad_request');
  }
}

/**
 * Jetons des créatures d'une rencontre lancée, posés dans la salle (cases praticables libres, du centre vers les
 * murs ; si la salle est pleine, au plus près) ; les jetons des personnages déjà posés sur la carte sont reliés à leur
 * combattant. → { tokens: [ids], linked, error? }.
 */
function placeInRoom(ctx, actor, rowId, room, res) {
  const out = { tokens: [], linked: 0 };
  const data = parseJson(fresh(ctx, rowId).data) || {};
  const gr = gridOf(data);
  if (!gr) return out;
  const { occ, tokens: existing } = occupiedOf(gr.g, data.board);
  const added = (res.combat.order || []).filter((c) => res.added.includes(c.id));
  const links = [];
  for (const c of added.filter((x) => x.kind === 'pc' && x.characterId)) {
    const t = existing.find((x) => x.charId === c.characterId && !x.combatantId);
    if (t) links.push({ id: t.id, combatantId: c.id });
  }
  const tokens = [];
  for (const c of added.filter((x) => x.kind !== 'pc' && x.kind !== 'lair')) {
    const rec = c.srd?.id ? res.recs.get(c.srd.id) || encounters.monsterRec(ctx, actor, c.srd.id) : null;
    const size = rec ? sizeFromSrd(rec.sz) : 'M';
    const [spot] = roomSpots(gr.g, gr.cells, room, occ, 1);
    if (spot === undefined) break;
    const [cx, cy] = cellCenter(gr.g, spot);
    const [x, y] = snapToken(gr.g, cx, cy, size) || [cx, cy];
    const t = tokenFromCombatant(c, { id: newId(), x, y, size });
    if (!t) continue;
    occ.add(spot);
    for (const i of tokenCells(gr.g, t)) occ.add(i);
    tokens.push(t);
  }
  try {
    if (tokens.length) boardSvc.op(ctx, actor, rowId, { op: 'add', tokens });
    if (links.length) boardSvc.op(ctx, actor, rowId, { op: 'link', links });
    out.tokens = tokens.map((t) => t.id); out.linked = links.length;
  } catch (e) { out.error = e.message || 'board'; }
  return out;
}

// ------------------------------------------------------------ écran de table (services/display.js)
/**
 * Ce que l'écran de table montre en plus du plateau d'une carte : le texte à lire envoyé par le MJ (read) et le cadre
 * de la salle révélée (focus, unités de carte), seulement s'ils ont été envoyés après que la carte est passée à
 * l'écran. Le texte est une copie faite à l'envoi : modifier la salle ensuite ne change pas l'écran.
 */
export function tvExtra(data, board) {
  const tv = cleanTv(data?.dungeon?.tv);
  if (!tv || !board?.tv || (data?.board?.tvAt && tv.at < data.board.tvAt)) return {};
  const out = {};
  if (tv.text || tv.title) out.read = { ...(tv.title ? { title: tv.title } : {}), ...(tv.text ? { text: tv.text } : {}), at: tv.at };
  const hit = roomById(Array.isArray(data.rooms) ? data.rooms : [], tv.room);
  const gr = hit ? gridOf(data) : null;
  if (gr) {
    // le cadre seulement si la salle est (au moins en partie) révélée : rien n'est montré de ce que la table ne voit pas
    let shown = true;
    if (isFogged(data)) {
      try { const rev = data.fog.rev ? rleDecode(data.fog.rev, gr.g.n, REV_CODES) : 'h'.repeat(gr.g.n); shown = roomCells(gr.g, hit.room).some((i) => rev[i] === 'r'); } catch { shown = false; }
    }
    const box = shown ? roomBox(gr.g, hit.room) : null;
    if (box) out.focus = box;
  }
  return out;
}

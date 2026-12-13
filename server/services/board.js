// Cartes 2.2 : plateau de jeu d'une carte (jetons, gabarits, réglages), logique dans shared/board.js.
// Règles : lecture = droit de lire la carte, puis PROJECTION pour qui n'en est ni l'auteur ni MJ (jetons cachés, liés à
// un combattant caché du combat en cours, ou hors des cases révélées : jamais envoyés) ; écriture = auteur ou MJ, sauf
// « move » : un joueur déplace le jeton qu'il contrôle si le MJ l'a permis. Le plateau vit dans map.data.board mais
// n'est jamais écrit par PATCH de l'entrée (services/cartes.js guardMapWrite le garde) ni servi avec elle
// (projectEntryData le retire) : une écriture ici ne change pas la version de la carte (l'éditeur n'est pas dérangé).
// Lot 4 (M9) : vision et lumière (services/vision.js) — vue du groupe calculée ici, projection des jetons selon elle,
// brouillard levé au passage (seule écriture du plateau qui change la version de la carte, quand une case s'ouvre).
import { notFound, forbidden, bad, AppError } from '../lib/errors.js';
import { assertReadEntry, canReadEntry } from '../lib/perms.js';
import { parseJson, toJson, prep } from '../db/index.js';
import { now } from '../lib/ids.js';
import { projectBoard, applyBoardOp, BoardError, ftDefautCarte } from '../../shared/board.js';
import { gridInfo, gridExtent } from '../../shared/mapdata.js';
import { moveBlocking } from '../../shared/plan.js';
import { fullMapView } from './cartes.js';
import { sightOf, revealAfter, gridOf } from './vision.js';
import * as entries from './entries.js';

function mapRow(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ? AND deleted_at IS NULL').get(String(id || ''));
  assertReadEntry(ctx, actor, row);
  if (row.type !== 'map') throw notFound('Élément introuvable.');
  return row;
}
/** Identifiants des combattants cachés du combat en cours de la campagne. */
export function hiddenCombatants(ctx, campaignId) {
  const r = ctx.db.prepare("SELECT state FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(campaignId);
  const s = r ? parseJson(r.state, {}) : {};
  return new Set((s.order || []).filter((c) => c && c.hidden).map((c) => c.id));
}
/** Étendue de la carte (unités de carte) : celle de sa data, sinon celle de sa grille. */
function extentOf(d) {
  let w = Number(d.width) || 0, h = Number(d.height) || 0;
  if ((!w || !h) && d.grid) { try { const e = gridExtent(gridInfo(d.grid)); w = w || e.w; h = h || e.h; } catch { /* sans grille */ } }
  return { w: w || 1e6, h: h || 1e6 };
}
/** Plateau vu par un acteur (écran de table compris : jamais plus que ce que voit le groupe). */
export function boardFor(ctx, actor, row, data = parseJson(row.data)) {
  const full = fullMapView(actor, row);
  return projectBoard(data.board, { full, mapData: data, hiddenCombatants: full ? null : hiddenCombatants(ctx, row.campaign_id), sight: sightOf(ctx, row, data) });
}
/**
 * Cartes dont le plateau est relié au combat `order` (jetons liés à ses combattants) et que l'acteur peut lire :
 * [{ id, title }], la plus récemment modifiée d'abord. Pour qui ne voit pas toute la carte, le lien ne compte que si un
 * jeton relié lui reste visible après projection : un jeton caché ou sous le brouillard ne trahit pas la carte.
 */
export function mapsOfCombat(ctx, actor, order = [], memo = {}) {
  const ids = new Set((order || []).map((c) => c && c.id).filter(Boolean));
  if (!ids.size || !actor?.campaignId) return [];
  // 3.2 (rafales) : memo partagé par les connexions d'une même publication du combat : cartes lues une fois
  if (!memo.cartes) {
    memo.cartes = prep(ctx.db, `SELECT * FROM entries WHERE campaign_id = ? AND type = 'map' AND deleted_at IS NULL AND instr(data, '"combatantId"') > 0
    ORDER BY updated_at DESC LIMIT 50`).all(actor.campaignId).map((row) => ({ row, data: parseJson(row.data) }))
      .filter(({ data }) => (data.board?.tokens || []).some((t) => t && ids.has(t.combatantId)));
  }
  const out = [];
  // boardFor (projectBoard, sightOf) ne retouche pas ce qu'il reçoit : les cartes lues se partagent entre lecteurs
  for (const { row, data } of memo.cartes) {
    if (!canReadEntry(ctx, actor, row)) continue;
    if (!boardFor(ctx, actor, row, data).tokens.some((t) => ids.has(t.combatantId))) continue;
    out.push({ id: row.id, title: row.title || '' });
  }
  return out;
}
function present(ctx, actor, row, extra = {}) {
  const full = fullMapView(actor, row);
  const board = boardFor(ctx, actor, row);
  return { id: row.id, board, canEdit: full && !actor.readOnly, canMove: !actor.readOnly && actor.role !== 'guest' && (full || board.playersMove), ...extra };
}

export function get(ctx, actor, mapId) { return present(ctx, actor, mapRow(ctx, actor, mapId)); }
/** Plateau tel que le groupe le voit (connecteur Claude, « comme les joueurs ») : projection des joueurs, vision comprise. */
export function forPlayers(ctx, actor, mapId) {
  const row = mapRow(ctx, actor, mapId);
  const data = parseJson(row.data);
  return projectBoard(data.board, { full: false, mapData: data, hiddenCombatants: hiddenCombatants(ctx, row.campaign_id), sight: sightOf(ctx, row, data) });
}

/** Une opération sur le plateau (voir applyBoardOp) ; renvoie le plateau vu par l'acteur. */
// 3.0 (lot 4, JO3) : écouteurs des déplacements de jetons (occasions d'attaque d'opportunité, services/combat-direct.js) ;
// appelés après l'enregistrement et la publication du plateau, une erreur d'écouteur ne refuse jamais le déplacement
const deplacements = new Set();
/** @param {(ctx: any, actor: any, ev: { mapRow: any, data: any, avant: any, apres: any, id: string }) => void} fn */
export function onTokenMoved(fn) { deplacements.add(fn); return () => deplacements.delete(fn); }

export function op(ctx, actor, mapId, body = {}) {
  const row = mapRow(ctx, actor, mapId);
  if (actor.readOnly || actor.display || actor.role === 'guest') throw forbidden('Un invité ne touche pas au plateau.');
  if (body?.op === 'settings' && 'tv' in body && !actor.isGm) throw forbidden('Seul le MJ choisit la carte de l’écran de table.');
  const data = parseJson(row.data);
  if (body?.op === 'vision' && body.on && !gridOf(data)) throw bad('Cette carte n’a pas de grille : dessine-la ou cale une grille sur l’image d’abord.');
  const who = { full: fullMapView(actor, row), userId: actor.userId, canWrite: true };
  const ext = extentOf(data);
  ext.ftDefaut = ftDefautCarte(data); // 4.0.2 : un plateau neuf sur un plan de ville compte 10 pieds par case
  // finitions-c : le jeton d'un joueur ne franchit ni mur fin, ni fenêtre, ni porte fermée du plan (état en jeu des portes
  // compris, plan complet : une porte secrète reste un mur) ; le MJ et l'auteur passent outre (shared/board.js, move)
  if (body?.op === 'move' && !who.full && data.plan) {
    const gi = gridOf(data);
    const bl = gi?.plan ? moveBlocking(gi.g, gi.plan, data.board?.doors || null) : null;
    if (bl) ext.passage = bl;
  }
  let next;
  try { next = applyBoardOp(data.board, body, who, ext, now()); } catch (e) {
    if (e instanceof BoardError) {
      if (e.code === 'forbidden') throw forbidden(e.message);
      if (e.code === 'blocked') throw new AppError(409, 'blocked', e.message);
      if (e.code === 'not_found') throw notFound(e.message);
      throw bad('Plateau illisible.', 'bad_board', { reason: e.message });
    }
    throw e;
  }
  // brouillard levé au passage (vision) : les cases que voient les jetons concernés se dégagent pour tout le monde
  const rv = revealAfter(ctx, row, data, next, body);
  const t = now();
  ctx.db.transaction(() => {
    // une seule carte sur l'écran de table : les autres cartes de la campagne la lui cèdent
    if (body.op === 'settings' && body.tv) {
      const others = ctx.db.prepare("SELECT id, data FROM entries WHERE campaign_id = ? AND type = 'map' AND id <> ? AND json_extract(data, '$.board.tv') = 1").all(row.campaign_id, row.id);
      for (const o of others) {
        const d = parseJson(o.data);
        if (d.board) { delete d.board.tv; delete d.board.tvAt; }
        ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(toJson(d), o.id);
      }
    }
    ctx.db.prepare('UPDATE entries SET data = ?, updated_at = ?, version = version + ? WHERE id = ?').run(toJson({ ...data, ...(rv ? { fog: rv.fog } : {}), board: next }), t, rv ? 1 : 0, row.id);
  })();
  const after = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id);
  if (rv) entries.notify(ctx, after, 'updated');
  // temps réel : seuls ceux qui lisent la carte l'apprennent (ils relisent le plateau, projeté pour eux)
  // 2.13 (BK1) : chacun reçoit aussi le plateau tel qu'il le voit (même projection que GET …/board) ; l'écran : l'avis seul
  ctx.hub?.publish(row.campaign_id, { kind: 'board', id: row.id, action: 'updated' }, (a) => canReadEntry(ctx, a, after), {
    project: (a) => { if (a.display) return null; try { assertReadEntry(ctx, a, after); } catch { return null; } return { item: present(ctx, a, after) }; },
  });
  // jetons reliés ou déliés : le retour « carte du combat » de la vue Combat change (relue par chacun, projetée pour lui)
  const linked = (b) => (b?.tokens || []).map((t) => t && t.combatantId).filter(Boolean).sort().join(',');
  if (linked(data.board) !== linked(next)) {
    const fight = ctx.db.prepare("SELECT id FROM combats WHERE campaign_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1").get(row.campaign_id);
    if (fight) ctx.hub?.publish(row.campaign_id, { kind: 'combat', id: fight.id, action: 'linked' });
  }
  if (body?.op === 'move' && deplacements.size) {
    for (const fn of deplacements) { try { fn(ctx, actor, { mapRow: after, data, avant: data.board, apres: next, id: String(body.id ?? '') }); } catch (e) { ctx.log?.warn?.('plateau', e?.message); } }
  }
  return present(ctx, actor, after, rv ? { opened: rv.opened } : {});
}

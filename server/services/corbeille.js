// Corbeille unique de la campagne (3.0, UX6 « Annuler partout », chantier palette-annuler). Aucune migration : tout ce
// qu'on supprime dans le Grimoire (pages du wiki, notes, objets, cartes, rencontres, tables, boutiques, listes, lignes du
// fil…) est une entrée, et la suppression douce existe depuis la 1.0 (`entries.deleted_at`, `deleted_by`, migration 003).
// Ce service réunit ces entrées en une seule corbeille par campagne, avec les droits qui existent déjà :
//   - chacun voit ce qui lui appartient (même masqué par un MJ) et peut le restaurer ou le supprimer pour de bon ;
//   - un MJ voit aussi ce qui était montré au groupe (il pouvait le lire, et il peut déjà masquer une entrée « group ») et
//     peut le remettre tel qu'il était (modération) ; jamais le privé, le « au MJ » ni le « choisis » d'un autre, et il
//     ne supprime pas pour de bon le contenu d'un autre (seul l'auteur, ou le vidage automatique) ;
//   - un joueur ne voit jamais la corbeille d'un autre ; un invité n'a rien dans la sienne.
// Ce qui reste plus de GARDE_JOURS jours est vidé par la tâche durable « corbeille.vider » (server/lib/taches.js), une
// fois par nuit, comme une suppression définitive de l'auteur (ce qui appartient à d'autres et y était rattaché est
// détaché, jamais effacé). Restaurer est noté au fil d'activité (verbe « restored »).
import { now } from '../lib/ids.js';
import { notFound, forbidden, bad } from '../lib/errors.js';
import { int } from '../lib/validate.js';
import { offTypesSql, assertTypeOn } from '../lib/modules.js';
import { definirTache, recurrente } from '../lib/taches.js';
import { excerptOf } from '../../shared/excerpt.js';
import * as entries from './entries.js';
import { logActivity } from './activity.js';

/** Jours pendant lesquels une entrée supprimée reste restaurable. */
export const GARDE_JOURS = 30;
const JOUR_MS = 86400000;

const echeance = (deletedAt) => new Date(Date.parse(deletedAt) + GARDE_JOURS * JOUR_MS).toISOString();
const rowOf = (ctx, cid, id) => ctx.db.prepare('SELECT * FROM entries WHERE id = ? AND campaign_id = ? AND deleted_at IS NOT NULL').get(String(id || ''), cid);
/** L'acteur voit-il cette entrée dans la corbeille ? (la sienne, ou une entrée montrée au groupe pour un MJ) */
const visible = (actor, row) => !!row && (row.owner_id === actor.userId || (!!actor.isGm && row.visibility === 'group'));

/**
 * Corbeille de l'acteur dans sa campagne, la plus récente d'abord : { items, keepDays, next }.
 * Chaque élément : { id, type, title, excerpt, visibility, ownerId, ownerName, mine, deletedAt, deletedBy, deletedByName,
 * hiddenByGm (masqué par un MJ : restauré par l'auteur, il redevient privé), expiresAt, canRestore, canPurge }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ limit?: number|string, before?: string, type?: string }} [f]
 */
export function list(ctx, actor, f = {}) {
  const limit = int(f.limit ?? 100, { min: 1, max: 500, name: 'limite' });
  const p = { cid: actor.campaignId, uid: actor.userId, gm: actor.isGm ? 1 : 0 };
  const where = ['e.campaign_id = @cid', 'e.deleted_at IS NOT NULL', "(e.owner_id = @uid OR (@gm = 1 AND e.visibility = 'group'))"];
  if (f.before) { where.push('(e.deleted_at < @before)'); p.before = String(f.before); }
  if (f.type) {
    if (!/^[a-z_]+(,[a-z_]+)*$/.test(String(f.type))) throw bad('Type inconnu.');
    const types = String(f.type).split(',');
    where.push(`e.type IN (${types.map((_, i) => '@t' + i).join(',')})`);
    types.forEach((t, i) => { p['t' + i] = t; });
  }
  const rows = ctx.db.prepare(`SELECT e.*, u.display_name AS owner_name, d.display_name AS deleter_name
    FROM entries e JOIN users u ON u.id = e.owner_id LEFT JOIN users d ON d.id = e.deleted_by
    WHERE ${where.join(' AND ')}${offTypesSql(ctx, actor.campaignId)} ORDER BY e.deleted_at DESC, e.id LIMIT ${limit + 1}`).all(p);
  const more = rows.length > limit; if (more) rows.pop();
  return { items: rows.map((r) => present(actor, r)), keepDays: GARDE_JOURS, next: more ? rows.at(-1).deleted_at : null };
}

/** Une ligne de la corbeille (rien du corps au-delà d'un extrait ; les données ne sortent pas). */
function present(actor, r) {
  const mine = r.owner_id === actor.userId;
  return {
    id: r.id, type: r.type, title: r.title, excerpt: excerptOf(r.body || '', 160),
    visibility: r.visibility, ownerId: r.owner_id, ownerName: r.owner_name || '', mine,
    deletedAt: r.deleted_at, deletedBy: r.deleted_by || null, deletedByName: r.deleter_name || '',
    hiddenByGm: !!(r.deleted_by && r.deleted_by !== r.owner_id), expiresAt: echeance(r.deleted_at),
    canRestore: mine || (!!actor.isGm && r.visibility === 'group'), canPurge: mine,
  };
}

/**
 * Restaure une entrée de la corbeille. L'auteur : comme `entries.restore` (masquée par un MJ, elle redevient privée).
 * Un MJ, pour une entrée montrée au groupe qui n'est pas la sienne : remise telle qu'elle était (même visibilité).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 */
export function restore(ctx, actor, id) {
  const row = rowOf(ctx, actor.campaignId, id);
  if (!visible(actor, row)) throw notFound('Élément introuvable dans ta corbeille.');
  assertTypeOn(ctx, actor.campaignId, row.type);
  let out;
  if (row.owner_id === actor.userId) out = entries.restore(ctx, actor, row.id);
  else {
    const t = now();
    ctx.db.prepare('UPDATE entries SET deleted_at = NULL, deleted_by = NULL, updated_at = ?, version = version + 1 WHERE id = ?').run(t, row.id);
    const after = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id);
    entries.notify(ctx, after, 'created');
    out = entries.present(ctx, actor, after);
  }
  logActivity(ctx, actor, 'restored', { entryId: row.id });
  return out;
}

/**
 * Supprime pour de bon une entrée de sa corbeille (auteur seulement) ; ce qui appartient à d'autres et y était
 * rattaché est détaché (entries.purge).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 */
export function purge(ctx, actor, id) {
  const row = rowOf(ctx, actor.campaignId, id);
  if (!visible(actor, row)) throw notFound('Élément introuvable dans ta corbeille.');
  if (row.owner_id !== actor.userId) throw forbidden('Seul l’auteur peut supprimer cet élément.');
  return entries.purge(ctx, actor, row.id);
}

/**
 * Vide sa corbeille (ses propres entrées supprimées seulement) : { ok, purged }. Exige `confirm: true`.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ confirm?: boolean }} body
 */
export function empty(ctx, actor, body = {}) {
  if (actor.role === 'guest') throw forbidden('Un invité ne supprime rien.');
  if (body.confirm !== true) throw bad('Confirmation requise.', 'confirm_required');
  const ids = ctx.db.prepare('SELECT id FROM entries WHERE campaign_id = ? AND owner_id = ? AND deleted_at IS NOT NULL').all(actor.campaignId, actor.userId).map((r) => r.id);
  let purged = 0;
  for (const id of ids) {
    // une entrée déjà emportée avec son parent (même auteur, ON DELETE CASCADE) n'est plus là
    if (!ctx.db.prepare('SELECT 1 FROM entries WHERE id = ?').get(id)) continue;
    entries.purge(ctx, actor, id); purged++;
  }
  return { ok: true, purged };
}

/**
 * Vidage automatique : supprime pour de bon toute entrée supprimée depuis plus de GARDE_JOURS jours, dans toutes les
 * campagnes (ce qui appartient à un autre membre et y était rattaché est détaché, jamais effacé). Rend { purged }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {{ at?: number }} [o] instant de référence (millisecondes ; horloge du planificateur par défaut)
 */
export function vider(ctx, { at } = {}) {
  const t = Number.isFinite(at) ? Number(at) : (typeof ctx.horloge === 'function' ? Number(ctx.horloge()) : Date.parse(now()));
  const limite = new Date(t - GARDE_JOURS * JOUR_MS).toISOString();
  const rows = ctx.db.prepare('SELECT id, owner_id FROM entries WHERE deleted_at IS NOT NULL AND deleted_at < ? ORDER BY deleted_at LIMIT 5000').all(limite);
  const detacher = ctx.db.prepare(`WITH RECURSIVE d(id) AS (SELECT id FROM entries WHERE parent_id = @id UNION SELECT e.id FROM entries e JOIN d ON e.parent_id = d.id)
    UPDATE entries SET parent_id = NULL WHERE id IN (SELECT id FROM d) AND owner_id <> @uid`);
  const effacer = ctx.db.prepare('DELETE FROM entries WHERE id = ?');
  let purged = 0;
  ctx.db.transaction(() => {
    for (const r of rows) {
      detacher.run({ id: r.id, uid: r.owner_id });
      purged += effacer.run(r.id).changes;
    }
  })();
  if (purged) ctx.log?.info?.('corbeille', `${purged} entrée(s) supprimée(s) depuis plus de ${GARDE_JOURS} jours, effacée(s)`);
  return { purged };
}

definirTache('corbeille.vider', { run(ctx) { vider(ctx); } });

/**
 * Met en place le vidage de nuit (server/index.js, au démarrage du planificateur) : chaque nuit à 3 h, heure du
 * serveur. Idempotent.
 * @param {import('../lib/types.js').Ctx} ctx
 */
export function planifierCorbeille(ctx) {
  recurrente(ctx, 'corbeille.vider', 24 * 3600, { heure: 3 });
}

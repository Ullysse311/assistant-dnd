// Réactions sur les lignes du fil de la soirée (3.0, lot 4, JO4) : un emoji d'une liste fermée (shared/emojisfil.js),
// compté, avec le nom de qui a réagi (pas de réaction anonyme). Migration 020 (table feed_reactions).
// Droits (vérifiés ici) :
//   - réagir : un joueur ou un MJ qui lit la ligne (jamais un invité ni l'écran de table) ; seulement une ligne du fil
//     d'une soirée (entrée rattachée à une soirée, sauf la soirée et un sondage ; 4.3.1 : plus seulement `event`) ;
//   - lire : qui lit la ligne (droits des entrées, perms.js) ;
//   - temps réel : { kind: 'reaction', id: <ligne> } à ceux qui lisent la ligne, avec les réactions telles qu'ils les
//     voient (`mine` propre à chacun).
import { bad, forbidden, notFound } from '../lib/errors.js';
import { now } from '../lib/ids.js';
import { canReadEntry } from '../lib/perms.js';
import { CODES_FIL, regrouperReactions } from '../../shared/emojisfil.js';

/** Types rattachés à une soirée qui ne sont pas des lignes à réactions (la soirée elle-même, le sondage et ses votes). */
const HORS_REACTIONS = ['session', 'poll'];
/**
 * Ligne du fil d'une soirée, lisible par l'acteur, sinon 404. 4.3.1 : toute entrée rattachée à la soirée que le fil
 * montre (citation, indice, PNJ… écrits depuis le wiki pendant la soirée), pas seulement les lignes `event`.
 */
function lineFor(ctx, actor, id) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
  if (!row || row.deleted_at || HORS_REACTIONS.includes(row.type) || !row.session_id || row.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, row)) throw notFound('Ligne du fil introuvable.');
  return row;
}
const rowsOf = (ctx, ids) => (ids.length ? ctx.db.prepare(`SELECT r.entry_id, r.user_id, r.emoji, u.display_name AS name FROM feed_reactions r LEFT JOIN users u ON u.id = r.user_id
  WHERE r.entry_id IN (SELECT value FROM json_each(?)) ORDER BY r.created_at, r.rowid`).all(JSON.stringify(ids)) : []);
/** Réactions d'une ligne vues par l'acteur. */
const summary = (ctx, actor, entryId) => regrouperReactions(rowsOf(ctx, [entryId]), actor.userId);

/**
 * Ajoute ou retire (bascule) ma réaction `emoji` sur une ligne du fil → { entryId, reactions }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} entryId
 * @param {{ emoji?: string, on?: boolean }} body  on : true ajoute, false retire, absent bascule
 */
export function toggle(ctx, actor, entryId, body = {}) {
  if (actor.role === 'guest' || actor.display) throw forbidden('Un invité ne réagit pas.');
  const row = lineFor(ctx, actor, entryId);
  const emoji = String(body.emoji || '');
  if (!CODES_FIL.includes(emoji)) throw bad('Réaction inconnue.', 'bad_emoji');
  const has = !!ctx.db.prepare('SELECT 1 FROM feed_reactions WHERE entry_id = ? AND user_id = ? AND emoji = ?').get(row.id, actor.userId, emoji);
  const want = body.on === undefined ? !has : body.on === true;
  if (want && !has) ctx.db.prepare('INSERT OR IGNORE INTO feed_reactions (entry_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?)').run(row.id, actor.userId, emoji, now());
  if (!want && has) ctx.db.prepare('DELETE FROM feed_reactions WHERE entry_id = ? AND user_id = ? AND emoji = ?').run(row.id, actor.userId, emoji);
  if (want !== has) {
    ctx.hub?.publish(row.campaign_id, { kind: 'reaction', id: row.id, action: 'updated' }, (a) => !a.display && canReadEntry(ctx, a, row), {
      project: (a) => ({ item: { entryId: row.id, sessionId: row.session_id, reactions: summary(ctx, a, row.id) } }),
    });
  }
  return { entryId: row.id, sessionId: row.session_id, reactions: summary(ctx, actor, row.id) };
}

/**
 * Réactions de toutes les lignes d'une soirée que l'acteur lit → { items: { [entryId]: reactions } }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} sessionId
 */
export function forSession(ctx, actor, sessionId) {
  const s = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(sessionId || ''));
  if (!s || s.type !== 'session' || s.deleted_at || s.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, s)) throw notFound('Session introuvable.');
  const lines = ctx.db.prepare("SELECT * FROM entries WHERE session_id = ? AND type NOT IN ('session', 'poll') AND deleted_at IS NULL AND id IN (SELECT DISTINCT entry_id FROM feed_reactions)").all(s.id)
    .filter((r) => canReadEntry(ctx, actor, r));
  const all = rowsOf(ctx, lines.map((r) => r.id));
  /** @type {Record<string, any[]>} */
  const items = {};
  for (const r of lines) items[r.id] = regrouperReactions(all.filter((x) => x.entry_id === r.id), actor.userId);
  return { items, emojis: CODES_FIL };
}

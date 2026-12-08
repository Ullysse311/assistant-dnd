// Hubs de navigation (3.0, UX2) : résumé des rubriques d'un hub (Compagnie, MJ) en une requête au lieu d'une par
// rubrique. Pour chaque rubrique comptée (shared/hubs.js) : le nombre d'entrées que l'acteur peut lire et, si le client
// donne la date de sa dernière visite de la rubrique, combien ont été créées ou modifiées depuis par quelqu'un d'autre.
// Mêmes droits que les listes : filtre SQL unique des droits de lecture (entryReadableSql), types réservés au MJ comptés
// seulement pour un MJ, types des modules éteints écartés (la rubrique d'un module éteint n'est pas rendue).
import { entryReadableSql, sqlParams, GM_ONLY_TYPES } from '../lib/perms.js';
import { campaignOff, campaignOffTypes } from '../lib/modules.js';
import { moduleOfView } from '../../shared/modules.js';
import { forbidden, notFound } from '../lib/errors.js';
import { now } from '../lib/ids.js';
import { HUB_RUBRICS, isHubSpace, parseSeen } from '../../shared/hubs.js';

/**
 * Résumé d'un hub : { space, at, items: { <rubrique>: { count, fresh? } } }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} space  compagnie ou mj (MJ seulement)
 * @param {string} [seen] paires rubrique:date séparées par des virgules (date ISO de la dernière visite de chaque rubrique)
 */
export function summary(ctx, actor, space, seen = '') {
  if (!isHubSpace(space)) throw notFound('Hub inconnu.');
  if (space === 'mj' && !actor.isGm) throw forbidden('Réservé au MJ.');
  const since = parseSeen(space, seen);
  const off = campaignOffTypes(ctx, actor.campaignId);
  const offMods = campaignOff(ctx, actor.campaignId);
  const isGm = !!actor.isGm || (Array.isArray(actor.expGm) && actor.expGm.length > 0);
  const base = { cid: actor.campaignId, ...sqlParams(actor) };
  /** @type {Record<string, { count: number, fresh?: number }>} */
  const items = {};
  for (const [id, r] of Object.entries(HUB_RUBRICS[space])) {
    // écran de la rubrique éteint (module) : pas de compteur, comme pas de carte
    const mod = moduleOfView(r.view || id);
    if (mod && offMods.has(mod)) continue;
    const types = r.types.filter((t) => !off.has(t) && (isGm || !GM_ONLY_TYPES.includes(t)));
    if (!types.length) continue;
    const where = ['e.campaign_id = @cid', entryReadableSql('e'), `e.type IN (${types.map((t) => `'${t}'`).join(',')})`];
    /** @type {Record<string, any>} */
    const p = { ...base };
    if (r.mine) where.push('e.owner_id = @uid');
    if (r.tag) { where.push("EXISTS (SELECT 1 FROM json_each(e.data, '$.tags') j WHERE j.value = @tag)"); p.tag = r.tag; }
    if (r.open) where.push(`e.data_status IN (${r.open.map((s) => `'${s}'`).join(',')})`);
    if (r.notStatus) where.push(`(e.data_status IS NULL OR e.data_status <> '${r.notStatus}')`);
    let fresh = '';
    if (since[id]) { fresh = ', SUM(CASE WHEN e.updated_at > @since AND e.owner_id <> @uid THEN 1 ELSE 0 END) AS fresh'; p.since = since[id]; }
    const row = ctx.db.prepare(`SELECT COUNT(*) AS n${fresh} FROM entries e WHERE ${where.join(' AND ')}`).get(p);
    items[id] = { count: row?.n || 0, ...(since[id] ? { fresh: row?.fresh || 0 } : {}) };
  }
  return { space, at: now(), items };
}

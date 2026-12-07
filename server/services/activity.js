// Fil d'activité : chaque ligne est filtrée par les mêmes permissions que son entrée ou son personnage
import { now } from '../lib/ids.js';
import { entryReadableSql, sqlParams } from '../lib/perms.js';
import { int } from '../lib/validate.js';
import { offTypesSql } from '../lib/modules.js';

export function logActivity(ctx, actor, verb, { entryId = null, characterId = null, detail = null } = {}) {
  ctx.db.prepare('INSERT INTO activity (campaign_id, actor_id, verb, entry_id, character_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(actor.campaignId, actor.userId, verb, entryId, characterId, detail ? JSON.stringify(detail) : null, now());
}

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ limit?: number|string, before?: number|string }} [options]
 */
export function listActivity(ctx, actor, { limit = 50, before } = {}) {
  const n = int(limit, { min: 1, max: 200, name: 'limite' });
  const p = { cid: actor.campaignId, ...sqlParams(actor), before: before ? Number(before) : 1e15 };
  const rows = ctx.db.prepare(`
    SELECT a.id, a.verb, a.created_at AS createdAt, a.actor_id AS actorId, u.display_name AS actorName,
           e.id AS entryId, e.type AS entryType, e.title AS entryTitle, e.visibility AS entryVisibility,
           c.id AS characterId, c.name AS characterName, c.owner_id AS charOwner, c.share_group AS charShareGroup, c.share_gm AS charShareGm, a.detail
    FROM activity a
    LEFT JOIN users u ON u.id = a.actor_id
    LEFT JOIN entries e ON e.id = a.entry_id
    LEFT JOIN characters c ON c.id = a.character_id
    WHERE a.campaign_id = @cid AND a.id < @before
      AND (
        (a.entry_id IS NOT NULL AND ${entryReadableSql('e')}${offTypesSql(ctx, actor.campaignId)})
        OR (a.entry_id IS NULL AND a.character_id IS NOT NULL AND (c.owner_id = @uid OR @isgm = 1 OR c.share_group <> 'name'))
        OR (a.entry_id IS NULL AND a.character_id IS NULL)
      )
    ORDER BY a.id DESC LIMIT ${n}`).all(p);
  return rows.map(({ charOwner, charShareGroup, charShareGm, ...r }) => {
    let detail = r.detail ? JSON.parse(r.detail) : null;
    // le détail d'une action de personnage (« PV 23 → 18 ») n'est montré qu'à qui voit la fiche complète
    if (r.characterId && !r.entryId && charOwner !== actor.userId) {
      const level = actor.isGm ? charShareGm : charShareGroup;
      if (level !== 'full') detail = r.verb === 'character_action' ? null : detail && detail.status ? { status: detail.status } : null;
    }
    // libellé dans la langue du lecteur quand l'action a été rédigée dans les deux langues
    if (detail?.i18n) { const v = detail.i18n[actor.user?.lang === 'en' ? 'en' : 'fr']; const { i18n: _i, ...rest } = detail; detail = v ? { ...rest, ...v } : rest; }
    return { ...r, detail };
  });
}

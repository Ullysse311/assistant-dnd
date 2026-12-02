// Fil d'activité : chaque ligne est filtrée par les mêmes permissions que son entrée ou son personnage
import { now } from '../lib/ids.js';
import { entryReadableSql, sqlParams } from '../lib/perms.js';
import { int } from '../lib/validate.js';

export function logActivity(ctx, actor, verb, { entryId = null, characterId = null, detail = null } = {}) {
  ctx.db.prepare('INSERT INTO activity (campaign_id, actor_id, verb, entry_id, character_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(actor.campaignId, actor.userId, verb, entryId, characterId, detail ? JSON.stringify(detail) : null, now());
}

export function listActivity(ctx, actor, { limit = 50, before } = {}) {
  const n = int(limit, { min: 1, max: 200, name: 'limite' });
  const p = { cid: actor.campaignId, ...sqlParams(actor), before: before ? Number(before) : 1e15 };
  const rows = ctx.db.prepare(`
    SELECT a.id, a.verb, a.created_at AS createdAt, a.actor_id AS actorId, u.display_name AS actorName,
           e.id AS entryId, e.type AS entryType, e.title AS entryTitle, e.visibility AS entryVisibility,
           c.id AS characterId, c.name AS characterName, a.detail
    FROM activity a
    LEFT JOIN users u ON u.id = a.actor_id
    LEFT JOIN entries e ON e.id = a.entry_id
    LEFT JOIN characters c ON c.id = a.character_id
    WHERE a.campaign_id = @cid AND a.id < @before
      AND (
        (a.entry_id IS NOT NULL AND ${entryReadableSql('e')})
        OR (a.entry_id IS NULL AND a.character_id IS NOT NULL AND (c.owner_id = @uid OR @isgm = 1 OR c.share_group <> 'name'))
        OR (a.entry_id IS NULL AND a.character_id IS NULL)
      )
    ORDER BY a.id DESC LIMIT ${n}`).all(p);
  return rows.map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null }));
}

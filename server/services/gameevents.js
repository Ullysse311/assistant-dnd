// Événements programmés (2.4, lot 3, M7) : un rappel daté dans le temps de jeu (entrée « reminder » avec data.gameAt,
// instant absolu en minutes, voir shared/gametime.js). Quand le MJ fait passer le temps (horloge, calendrier, voyage)
// et que le temps de jeu atteint l'instant d'un événement, il est marqué atteint (firedAt) et les MJ qui le lisent
// sont prévenus (cloche, temps réel ; push hors soirée). Si le temps recule (annulation), l'événement redevient à venir.
import { parseJson, toJson } from '../db/index.js';
import { now } from '../lib/ids.js';
import { notifyUser } from './notifications.js';
import { notify } from './entries.js';
import { canReadEntry } from '../lib/perms.js';
import { gameNow, hasGameTime } from '../../shared/gametime.js';
import { crossed } from '../../shared/clocks.js';

/** Appelé après une mise à jour des réglages de campagne (avant → après). Renvoie { fired, unfired } (identifiants). */
export function onSettingsChange(ctx, campaignId, before, after) {
  if (!hasGameTime(after)) return { fired: [], unfired: [] };
  const t0 = gameNow(before), t1 = gameNow(after);
  if (t0 === t1) return { fired: [], unfired: [] };
  const rows = ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'reminder' AND deleted_at IS NULL AND json_extract(data, '$.gameAt') IS NOT NULL").all(campaignId);
  const events = rows.map((r) => ({ row: r, data: parseJson(r.data, {}) }));
  const { fire, unfire } = crossed(events, t0, t1);
  const gms = ctx.db.prepare("SELECT user_id FROM memberships WHERE campaign_id = ? AND role = 'gm'").all(campaignId).map((m) => m.user_id);
  const write = (e, data) => {
    ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(data), now(), e.row.id);
    notify(ctx, ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(e.row.id), 'updated');
  };
  for (const e of fire) {
    write(e, { ...e.data, firedAt: now() });
    // prévenus : l'auteur, et les MJ qui lisent l'événement (privé : l'auteur seul)
    const to = new Set([e.row.owner_id]);
    for (const uid of gms) if (canReadEntry(ctx, { userId: uid, campaignId, role: 'gm', isGm: true }, e.row)) to.add(uid);
    for (const uid of to) notifyUser(ctx, uid, campaignId, 'game_event', { entryId: e.row.id, title: e.row.title, gameAt: e.data.gameAt }, { push: true });
  }
  for (const e of unfire) write(e, { ...e.data, firedAt: null });
  return { fired: fire.map((e) => e.row.id), unfired: unfire.map((e) => e.row.id) };
}

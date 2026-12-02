// Jets de dés enregistrés (statistiques, jets publics au groupe)
import { newId, now } from '../lib/ids.js';
import { oneOf, str, int } from '../lib/validate.js';
import { bad } from '../lib/errors.js';
import { loadRules } from './characters.js';

export async function roll(ctx, actor, { expr, label = '', visibility = 'private', characterId = null, adv = false, dis = false }) {
  const R = await loadRules();
  const e = str(expr, { name: 'expression', min: 1, max: 80 });
  let result;
  try { result = R.rollDice(e, { adv: !!adv, dis: !!dis, label }); } catch (err) { throw bad(err.message || 'Expression de dés invalide.', 'dice'); }
  const vis = oneOf(visibility, ['private', 'gm', 'group'], { name: 'visibilité' });
  const id = newId();
  ctx.db.prepare('INSERT INTO dice_rolls (id, campaign_id, user_id, character_id, label, expr, result, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, actor.campaignId, actor.userId, characterId, str(label, { max: 120 }), e, JSON.stringify(result), vis, now());
  if (vis !== 'private') ctx.hub?.publish(actor.campaignId, { kind: 'dice', id, action: 'created' }, (a) => vis === 'group' || a.isGm || a.userId === actor.userId);
  return { id, expr: e, label, visibility: vis, result, userId: actor.userId, createdAt: now() };
}
export function recent(ctx, actor, { limit = 30, mine = false } = {}) {
  const n = int(limit, { min: 1, max: 200, name: 'limite' });
  const rows = ctx.db.prepare(`SELECT d.*, u.display_name AS user_name FROM dice_rolls d JOIN users u ON u.id = d.user_id
    WHERE d.campaign_id = @cid AND (d.user_id = @uid OR (@mine = 0 AND (d.visibility = 'group' OR (d.visibility = 'gm' AND @isgm = 1))))
    ORDER BY d.created_at DESC LIMIT ${n}`).all({ cid: actor.campaignId, uid: actor.userId, isgm: actor.isGm ? 1 : 0, mine: mine ? 1 : 0 });
  return rows.map((r) => ({ id: r.id, userId: r.user_id, userName: r.user_name, characterId: r.character_id, label: r.label, expr: r.expr, visibility: r.visibility, result: JSON.parse(r.result), createdAt: r.created_at }));
}

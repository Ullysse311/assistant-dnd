// Jets de dés enregistrés (statistiques, jets publics au groupe)
import { newId, now } from '../lib/ids.js';
import { oneOf, str, int } from '../lib/validate.js';
import { bad } from '../lib/errors.js';
import { loadRules } from './characters.js';
import { assertCanCreate } from '../lib/perms.js';

const KINDS = ['attack', 'check', 'save', 'death', 'init', 'damage', 'd20'];
/** Dés physiques (2.0, chantier F) : valeurs lues sur les vrais dés ; le moteur les vérifie (1 à 20, faces du dé). */
const natList = (v, max) => (Array.isArray(v) ? v.slice(0, max).map((n) => Number(n)) : undefined);

export async function roll(ctx, actor, { expr, label = '', visibility = 'private', characterId = null, adv = false, dis = false, luck = false, crit = false, given, dice, kind, critOn, minDie }) {
  assertCanCreate(actor); // un invité n'écrit jamais, pas même un jet de dés dans l'historique de la table
  const R = await loadRules();
  const e = str(expr, { name: 'expression', min: 1, max: 80 });
  // dés physiques : given = [n] ou [n1, n2] (d20 naturels), dice = autres dés dans l'ordre ; kind : critique d'attaque seulement
  const phys = { given: natList(given, 2), dice: natList(dice, 100), kind: KINDS.includes(kind) && kind !== 'd20' ? kind : undefined, critOn: Number.isInteger(Number(critOn)) && Number(critOn) >= 2 && Number(critOn) <= 20 ? Number(critOn) : undefined,
    // Great Weapon Fighting (p. 88) : un 1 ou un 2 sur un dé de dégâts compte pour 3 (audit 2.0, N12)
    minDie: Number(minDie) === 3 ? 3 : undefined };
  let result;
  try { result = R.rollDice(e, { adv: !!adv, dis: !!dis, luck: !!luck, crit: !!crit, label, lang: actor.user?.lang === 'en' ? 'en' : 'fr', ...phys }); } catch (err) { throw bad(err.message || 'Expression de dés invalide.', 'dice'); }
  if (phys.given || (phys.dice && phys.dice.length)) result.physical = true;
  const vis = oneOf(visibility, ['private', 'gm', 'group'], { name: 'visibilité' });
  if (characterId) {
    const ch = ctx.db.prepare('SELECT owner_id, campaign_id FROM characters WHERE id = ?').get(String(characterId));
    if (!ch || ch.campaign_id !== actor.campaignId || (ch.owner_id !== actor.userId && !actor.isGm)) throw bad('Personnage introuvable.');
  }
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

/**
 * Statistiques de dés (v3) : les miennes toujours ; celles des autres seulement s'ils l'acceptent (prefs.diceStats = true)
 * et seulement sur leurs jets publics. « Dé maudit » : la plus basse moyenne de d20 (au moins 10 jets).
 */
export function stats(ctx, actor, { days = 365 } = {}) {
  const since = new Date(Date.now() - Math.min(3650, Math.max(1, Number(days) || 365)) * 86400000).toISOString();
  const members = ctx.db.prepare('SELECT u.id, u.display_name, u.prefs FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ?').all(actor.campaignId);
  const out = [];
  for (const m of members) {
    const me = m.id === actor.userId;
    let consent = false; try { consent = JSON.parse(m.prefs || '{}').diceStats === true; } catch { /* */ }
    if (!me && !consent) continue;
    const rows = ctx.db.prepare(`SELECT result FROM dice_rolls WHERE campaign_id = ? AND user_id = ? AND created_at >= ? ${me ? '' : "AND visibility = 'group'"}`).all(actor.campaignId, m.id, since);
    let n = 0, sum = 0, n20 = 0, n1 = 0, rolls = 0;
    for (const r of rows) {
      rolls++;
      let x; try { x = JSON.parse(r.result); } catch { continue; }
      if (x.nat == null) continue;
      n++; sum += x.nat; if (x.nat === 20) n20++; if (x.nat === 1) n1++;
    }
    out.push({ userId: m.id, name: m.display_name, me, rolls, d20: n, avg: n ? Math.round((sum / n) * 100) / 100 : null, nat20: n20, nat1: n1 });
  }
  const eligible = out.filter((s) => s.d20 >= 10);
  const cursed = eligible.length > 1 ? eligible.reduce((a, b) => (b.avg < a.avg ? b : a)) : null;
  const blessed = eligible.length > 1 ? eligible.reduce((a, b) => (b.avg > a.avg ? b : a)) : null;
  return { items: out, cursed: cursed && { userId: cursed.userId, name: cursed.name, avg: cursed.avg }, blessed: blessed && { userId: blessed.userId, name: blessed.name, avg: blessed.avg } };
}

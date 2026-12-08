// Jets de dés enregistrés (statistiques, jets publics au groupe)
import { newId, now } from '../lib/ids.js';
import { oneOf, str, int } from '../lib/validate.js';
import { bad } from '../lib/errors.js';
import { loadRules } from './characters.js';
import { assertCanCreate } from '../lib/perms.js';
import { parseJson } from '../db/index.js';
import { NATURES, assignLooks, normalizeLook } from '../../shared/dicelook.js';
import * as rollrequests from './rollrequests.js';
import { randomInt } from '../lib/hasard.js';

const KINDS = ['attack', 'check', 'save', 'death', 'init', 'damage', 'd20'];
/** Dés physiques (2.0, chantier F) : valeurs lues sur les vrais dés ; le moteur les vérifie (1 à 20, faces du dé). */
const natList = (v, max) => (Array.isArray(v) ? v.slice(0, max).map((n) => Number(n)) : undefined);

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ expr: string, label?: string, visibility?: string, characterId?: string|null, adv?: boolean, dis?: boolean, luck?: boolean, crit?: boolean, given?: any, dice?: any, kind?: string, critOn?: number, minDie?: number, nature?: any, requestId?: string, luckReroll?: any }} o
 */
export async function roll(ctx, actor, { expr, label = '', visibility = 'private', characterId = null, adv = false, dis = false, luck = false, crit = false, given, dice, kind, critOn, minDie, nature, requestId, luckReroll }) {
  assertCanCreate(actor); // un invité n'écrit jamais, pas même un jet de dés dans l'historique de la table
  const R = await loadRules();
  // réponse à une demande du MJ (« Demander un jet », 2.3) : demande ouverte, personnage visé et à soi ; le jet est
  // calculé d'après la fiche, sa visibilité imposée (secrète : au MJ ; sinon publique). Rien d'asynchrone d'ici à
  // l'enregistrement de la réponse : deux réponses du même personnage ne peuvent pas se croiser.
  let req = null, spec = null;
  if (requestId) {
    req = rollrequests.forAnswer(ctx, actor, requestId, characterId, { luckReroll: !!luckReroll });
    spec = rollrequests.answerSpec(ctx, R, req, { adv, dis });
    ({ expr, kind, nature, adv, dis, luck } = spec);
    visibility = req.visibility; characterId = req.characterId; crit = false; critOn = undefined; minDie = undefined; dice = undefined;
  }
  const e = str(expr, { name: 'expression', min: 1, max: 80 });
  // dés physiques : given = [n] ou [n1, n2] (d20 naturels), dice = autres dés dans l'ordre ; kind : critique d'attaque seulement
  const phys = { given: natList(given, 2), dice: natList(dice, 100), kind: KINDS.includes(kind) && kind !== 'd20' ? kind : undefined, critOn: Number.isInteger(Number(critOn)) && Number(critOn) >= 2 && Number(critOn) <= 20 ? Number(critOn) : undefined,
    // Great Weapon Fighting (p. 88) : un 1 ou un 2 sur un dé de dégâts compte pour 3 (audit 2.0, N12)
    minDie: Number(minDie) === 3 ? 3 : undefined };
  let result;
  try { result = R.rollDice(e, { adv: !!adv, dis: !!dis, luck: !!luck, crit: !!crit, label, lang: actor.user?.lang === 'en' ? 'en' : 'fr', ...phys }); } catch (err) { throw bad(err.message || 'Expression de dés invalide.', 'dice'); }
  if (phys.given || (phys.dice && phys.dice.length)) result.physical = true;
  // 3.0 (VP4) : graine des dés 3D, tirée par le serveur APRÈS le jet (le hasard de test du moteur reste celui d'avant) ;
  // la trajectoire se recalcule à l'identique chez chacun depuis la graine et les faces (jamais le résultat)
  else result.seed = randomInt(1, 0x7fffffff);
  // nature du jet pour l'affichage (écran de table) : attaque, dégâts, sauvegarde, compétence… ; sans effet sur le calcul
  if (NATURES.includes(nature)) result.nature = nature;
  const vis = oneOf(visibility, ['private', 'gm', 'group'], { name: 'visibilité' });
  if (characterId) {
    const ch = ctx.db.prepare('SELECT owner_id, campaign_id FROM characters WHERE id = ?').get(String(characterId));
    if (!ch || ch.campaign_id !== actor.campaignId || (ch.owner_id !== actor.userId && !actor.isGm)) throw bad('Personnage introuvable.');
  }
  const id = newId();
  // le jet et la réponse à la demande ensemble, ou rien
  const answer = ctx.db.transaction(() => {
    ctx.db.prepare('INSERT INTO dice_rolls (id, campaign_id, user_id, character_id, label, expr, result, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, actor.campaignId, actor.userId, characterId, str(label, { max: 120 }), e, JSON.stringify(result), vis, now());
    return req ? rollrequests.record(ctx, actor, req, id, result, { autoFail: spec.autoFail }) : null;
  })();
  // l'avis ne part qu'aux connexions qui peuvent lire le jet : public → tous (écran de table compris) ; « au MJ » → le
  // lanceur et les MJ (jamais l'écran de table, qui n'est pas MJ) ; privé → personne
  // 2.13 (BK1) : chaque membre qui le reçoit a aussi le jet tel que GET …/dice le donne (même pour tous ; pas l'écran)
  /** @type {any} */
  let item = null;
  if (vis !== 'private') ctx.hub?.publish(actor.campaignId, { kind: 'dice', id, action: 'created' }, (a) => vis === 'group' || a.isGm || a.userId === actor.userId,
    { project: (a) => (a.display ? null : { item: item || (item = rollItem(ctx, actor.campaignId, id)) }) });
  return { id, expr: e, label, visibility: vis, result, userId: actor.userId, look: lookOf(ctx, actor.campaignId, actor.userId), createdAt: now(), ...(answer ? { answer } : {}) };
}

/**
 * Apparence des dés des membres d'une campagne (Map userId → { look, custom, role, name }) : « Mes dés » ou « Ma
 * couleur » si le joueur les a réglés, sinon une couleur de la palette que personne n'a dans la campagne.
 */
export function memberLooks(ctx, campaignId) {
  const rows = ctx.db.prepare('SELECT u.id, u.display_name, u.prefs, m.role FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ? ORDER BY m.joined_at, u.id').all(campaignId);
  const members = rows.map((r) => ({ id: r.id, role: r.role, name: r.display_name, prefs: parseJson(r.prefs) }));
  const looks = assignLooks(members);
  return new Map(members.map((m) => [m.id, { ...looks.get(m.id), role: m.role, name: m.name }]));
}
/** Apparence d'un lanceur (membre, ou ancien membre : ses réglages, sinon une couleur stable). */
export function lookOf(ctx, campaignId, userId, cache = null) {
  const map = cache || memberLooks(ctx, campaignId);
  if (map.has(userId)) return map.get(userId).look;
  const prefs = parseJson(ctx.db.prepare('SELECT prefs FROM users WHERE id = ?').get(userId)?.prefs);
  return normalizeLook(prefs.diceLook, { color: prefs.color, seed: userId });
}
/** GET …/dice/looks : apparence des dés de chaque membre (pour l'historique, l'aperçu de « Mes dés »). */
export function looks(ctx, actor) {
  const map = memberLooks(ctx, actor.campaignId);
  return { items: [...map.entries()].map(([userId, x]) => ({ userId, name: x.name, role: x.role, look: x.look, custom: x.custom })) };
}

export function recent(ctx, actor, { limit = 30, mine = false } = {}) {
  const n = int(limit, { min: 1, max: 200, name: 'limite' });
  const rows = ctx.db.prepare(`SELECT d.*, u.display_name AS user_name FROM dice_rolls d JOIN users u ON u.id = d.user_id
    WHERE d.campaign_id = @cid AND (d.user_id = @uid OR (@mine = 0 AND (d.visibility = 'group' OR (d.visibility = 'gm' AND @isgm = 1))))
    ORDER BY d.created_at DESC LIMIT ${n}`).all({ cid: actor.campaignId, uid: actor.userId, isgm: actor.isGm ? 1 : 0, mine: mine ? 1 : 0 });
  const map = rows.length ? memberLooks(ctx, actor.campaignId) : null;
  return rows.map((r) => rowItem(ctx, actor.campaignId, r, map));
}
/** Un jet tel que recent() le présente. */
const rowItem = (ctx, cid, r, map) => ({ id: r.id, userId: r.user_id, userName: r.user_name, characterId: r.character_id, label: r.label, expr: r.expr, visibility: r.visibility, result: JSON.parse(r.result), look: lookOf(ctx, cid, r.user_id, map), createdAt: r.created_at });
/** Un jet relu dans la base (temps réel, 2.13), ou null. */
function rollItem(ctx, cid, id) {
  const r = ctx.db.prepare('SELECT d.*, u.display_name AS user_name FROM dice_rolls d JOIN users u ON u.id = d.user_id WHERE d.id = ? AND d.campaign_id = ?').get(id, cid);
  return r ? rowItem(ctx, cid, r, null) : null;
}

/**
 * Jets PUBLICS d'une campagne (visibilité « group » seulement : jamais un jet privé ni un jet « au MJ », même du MJ),
 * les plus récents d'abord, depuis `since`. Pour l'écran de table (services/display.js).
 */
export function publicRolls(ctx, campaignId, { since = '', limit = 12 } = {}) {
  return ctx.db.prepare(`SELECT d.id, d.user_id, d.character_id, d.label, d.expr, d.result, d.created_at, u.display_name AS user_name, c.name AS character_name, m.role
      FROM dice_rolls d JOIN users u ON u.id = d.user_id
      LEFT JOIN characters c ON c.id = d.character_id AND c.campaign_id = d.campaign_id
      LEFT JOIN memberships m ON m.campaign_id = d.campaign_id AND m.user_id = d.user_id
    WHERE d.campaign_id = ? AND d.visibility = 'group' AND d.created_at >= ?
    ORDER BY d.created_at DESC, d.rowid DESC LIMIT ?`).all(campaignId, since, Math.max(1, Math.min(50, Number(limit) || 12)));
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

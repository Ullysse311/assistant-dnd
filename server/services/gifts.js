// « Donner à… » (2.4, lot 3, J4) : un joueur donne un objet de son sac (avec ses effets déclarés) ou une somme d'argent
// au personnage d'un autre joueur, en deux gestes, tracés et annulables.
// - Donner : l'objet ou l'argent quitte tout de suite la fiche du donneur (action itemGive ou money du moteur, par lui) ;
//   le don attend la réponse de l'autre joueur (bandeau, cloche, notification push).
// - Accepter : il arrive sur la fiche choisie par celui qui reçoit (itemReceive ou money, par lui). Une somme liée à une
//   dette la règle (soldée, ou réduite d'autant si elle ne couvre pas tout).
// - Refuser (celui qui reçoit) ou Annuler (le donneur, tant que l'autre n'a pas répondu) : il revient au donneur.
// - Rendre (celui qui a reçu, après coup) : il quitte son sac et revient au donneur ; la dette réglée est rouverte.
// Ce qui revient au donneur est écrit sur SA fiche en son nom : il l'a donné, le retour défait son propre geste.
// Entre deux personnages du même joueur, le don est accepté aussitôt. Le MJ et les invités ne donnent ni ne reçoivent par ici.
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str } from '../lib/validate.js';
import { newId, now, addSeconds } from '../lib/ids.js';
import { parseJson, toJson } from '../db/index.js';
import { actorFor } from '../lib/perms.js';
import { notifyUser } from './notifications.js';
import { present, notify } from './entries.js';
import * as characters from './characters.js';
import { GIFT_LIMITS, moneyCp, giftWhat } from '../../shared/gifts.js';
import { assertTypeOn } from '../lib/modules.js';

const L = (actor, fr, en) => (actor?.user?.lang === 'en' ? en : fr);

/** Personnage de la campagne (avec le rôle de son joueur), ou null. */
function charOf(ctx, cid, id) {
  return ctx.db.prepare(`SELECT c.id, c.name, c.owner_id, c.status, m.role FROM characters c LEFT JOIN memberships m ON m.campaign_id = c.campaign_id AND m.user_id = c.owner_id
    WHERE c.id = ? AND c.campaign_id = ?`).get(String(id || ''), cid) || null;
}
const rowOf = (ctx, cid, id) => ctx.db.prepare('SELECT * FROM gifts WHERE id = ? AND campaign_id = ?').get(String(id || ''), cid);

/** Acteur du donneur (pour remettre sur sa fiche ce qu'il avait donné). */
function giverActor(ctx, g) {
  const user = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(g.from_user);
  if (!user) throw notFound('Membre introuvable.');
  return actorFor(ctx, user, g.campaign_id);
}

/** Dons réglés depuis plus de 30 jours : supprimés. */
function prune(ctx, cid) {
  ctx.db.prepare("DELETE FROM gifts WHERE campaign_id = ? AND status <> 'pending' AND answered_at < ?").run(cid, addSeconds(now(), -GIFT_LIMITS.keepDays * 86400));
}

/** Vue d'un don pour l'un des deux joueurs concernés. */
function view(ctx, row) {
  const p = parseJson(row.payload, {});
  const names = (id) => ctx.db.prepare('SELECT name FROM characters WHERE id = ?').get(id)?.name || '?';
  const user = (id) => ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(id)?.display_name || '?';
  const base = {
    id: row.id, kind: row.kind, status: row.status, note: row.note || '', createdAt: row.created_at, answeredAt: row.answered_at || null,
    from: { userId: row.from_user, userName: user(row.from_user), characterId: row.from_character, name: names(row.from_character) },
    to: { userId: row.to_user, userName: user(row.to_user), characterId: row.to_character, name: names(row.to_character) },
    receivedBy: row.received_character ? { characterId: row.received_character, name: names(row.received_character) } : null,
    debtId: row.debt_id || null,
  };
  if (row.kind === 'money') return { ...base, amount: p.amount, unit: p.unit, cp: p.cp };
  return { ...base, qty: p.item?.qty || 1, item: p.item || {}, effects: Array.isArray(p.bonuses) ? p.bonuses.length : 0 };
}
/** Avis temps réel aux deux joueurs concernés. */
function publish(ctx, row, action) {
  const users = new Set([row.from_user, row.to_user]);
  ctx.hub?.publish(row.campaign_id, { kind: 'gift', id: row.id, action }, (a) => users.has(a.userId));
}

/** Mes dons : ceux que j'ai faits et ceux qu'on m'a faits (en attente, puis réglés depuis moins de 30 jours). */
export function list(ctx, actor) {
  prune(ctx, actor.campaignId);
  const rows = ctx.db.prepare(`SELECT * FROM gifts WHERE campaign_id = ? AND (from_user = ? OR to_user = ?)
    ORDER BY CASE status WHEN 'pending' THEN 0 ELSE 1 END, COALESCE(answered_at, created_at) DESC LIMIT 100`).all(actor.campaignId, actor.userId, actor.userId);
  return rows.map((r) => view(ctx, r));
}
export function get(ctx, actor, id) {
  const row = rowOf(ctx, actor.campaignId, id);
  if (!row || (row.from_user !== actor.userId && row.to_user !== actor.userId)) throw notFound('Don introuvable.');
  return view(ctx, row);
}

/** Dette que cette somme peut régler : ouverte, de moi (je dois) vers le joueur qui reçoit. */
function debtFor(ctx, actor, debtId, toUser) {
  const row = ctx.db.prepare("SELECT * FROM entries WHERE id = ? AND campaign_id = ? AND type = 'debt' AND deleted_at IS NULL").get(String(debtId || ''), actor.campaignId);
  if (!row) throw notFound('Dette introuvable.');
  assertTypeOn(ctx, actor.campaignId, 'debt'); // 2.6 (A14) : dettes du butin, module éteint
  const d = parseJson(row.data, {});
  if (d.from !== actor.userId || d.to !== toUser) throw bad('Cette dette n’est pas la tienne envers ce joueur.', 'bad_debt');
  if (d.settled) throw conflict('Cette dette est déjà réglée.');
  return { row, data: d };
}
/** Écrit les données d'une dette (révision, temps réel), comme les autres services qui touchent une entrée. */
function saveDebt(ctx, actor, row, data) {
  const t = now();
  ctx.db.prepare('INSERT INTO entry_revisions (entry_id, editor_id, title, body, data, visibility, acl, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, actor.userId, row.title, row.body, row.data, row.visibility, null, t);
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(data), t, row.id);
  const after = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id);
  notify(ctx, after, 'updated');
  return present(ctx, actor, after);
}

/**
 * Donner : { characterId (mon personnage), to (personnage qui reçoit), itemId, qty? } pour un objet,
 * ou { characterId, to, amount, unit, debtId? } pour une somme ; note facultative. Renvoie { gift, character }.
 */
export async function offer(ctx, actor, body = {}) {
  if (actor.role !== 'player') throw forbidden('Seuls les joueurs donnent à leurs personnages.');
  const cid = actor.campaignId;
  prune(ctx, cid);
  const from = charOf(ctx, cid, body.characterId);
  if (!from || from.owner_id !== actor.userId) throw bad('Choisis un de tes personnages.');
  const to = charOf(ctx, cid, body.to);
  if (!to || to.id === from.id || to.status !== 'active' || to.role !== 'player') throw bad('Choisis le personnage actif d’un joueur.', 'bad_target');
  const pending = ctx.db.prepare("SELECT COUNT(*) AS n FROM gifts WHERE campaign_id = ? AND from_user = ? AND status = 'pending'").get(cid, actor.userId).n;
  if (pending >= GIFT_LIMITS.pending) throw conflict(`Déjà ${GIFT_LIMITS.pending} dons en attente : attends leurs réponses.`);
  const note = str(body.note || '', { name: 'note', max: GIFT_LIMITS.note });
  const money = body.amount !== undefined || body.unit !== undefined;
  let payload, res, debt = null;
  const toLabel = to.name;
  if (money) {
    const amount = Number(body.amount);
    const cp = moneyCp(amount, body.unit);
    if (!cp) throw bad('Somme invalide.', 'bad_amount');
    if (body.debtId) debt = debtFor(ctx, actor, body.debtId, to.owner_id);
    payload = { amount, unit: body.unit, cp };
    res = await characters.applyAction(ctx, actor, from.id, 'money', { amount: -amount, unit: body.unit, reason: L(actor, `donné à ${toLabel}`, `given to ${toLabel}`) });
  } else {
    if (body.debtId) throw bad('Seule une somme règle une dette.', 'bad_debt');
    const qty = body.qty === undefined ? 1 : Number(body.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > GIFT_LIMITS.maxQty) throw bad('Quantité invalide.');
    res = await characters.applyAction(ctx, actor, from.id, 'itemGive', { id: String(body.itemId || ''), n: qty, to: toLabel, ...(note ? { reason: note } : {}) });
    if (!res.data?.item) throw bad('Objet introuvable.', 'bad_item');
    payload = { item: res.data.item, bonuses: res.data.bonuses || [] };
  }
  const row = { id: newId(), campaign_id: cid, from_user: actor.userId, from_character: from.id, to_user: to.owner_id, to_character: to.id, kind: money ? 'money' : 'item', payload: toJson(payload), note: note || null, debt_id: debt ? debt.row.id : null, created_at: now() };
  ctx.db.prepare(`INSERT INTO gifts (id, campaign_id, from_user, from_character, to_user, to_character, kind, payload, note, debt_id, status, created_at)
    VALUES (@id, @campaign_id, @from_user, @from_character, @to_user, @to_character, @kind, @payload, @note, @debt_id, 'pending', @created_at)`).run(row);
  // entre deux personnages du même joueur : accepté aussitôt
  if (to.owner_id === actor.userId) {
    const out = await accept(ctx, actor, row.id, {});
    return { gift: out.gift, character: characters.get(ctx, actor, from.id), received: out.character };
  }
  const stored = rowOf(ctx, cid, row.id);
  const v = view(ctx, stored);
  notifyUser(ctx, to.owner_id, cid, 'gift', { giftId: row.id, action: 'offered', by: from.name, name: to.name, what: { fr: giftWhat(v, 'fr'), en: giftWhat(v, 'en') } }, { push: true });
  publish(ctx, stored, 'offered');
  return { gift: v, character: res.character };
}

/** Remet sur la fiche du donneur ce qu'il avait donné (refus, annulation, objet rendu). */
async function backToGiver(ctx, g, reason) {
  const giver = giverActor(ctx, g);
  const p = parseJson(g.payload, {});
  const ch = charOf(ctx, g.campaign_id, g.from_character);
  if (!ch) return null; // personnage supprimé entre-temps : rien à remettre
  if (g.kind === 'money') return characters.applyAction(ctx, giver, ch.id, 'money', { amount: p.amount, unit: p.unit, reason: L(giver, reason.fr, reason.en) });
  return characters.applyAction(ctx, giver, ch.id, 'itemReceive', { item: p.item, bonuses: p.bonuses || [], reason: L(giver, reason.fr, reason.en) });
}
/** Passe un don en attente à un autre état, sous verrou : deux réponses ne passent pas toutes les deux. */
function settle(ctx, g, status, extra = {}) {
  const r = ctx.db.prepare(`UPDATE gifts SET status = @status, answered_at = @at, received_character = COALESCE(@rc, received_character), received_item = COALESCE(@ri, received_item),
    debt_before = COALESCE(@db, debt_before) WHERE id = @id AND status = @from`).run({ status, at: now(), rc: extra.rc ?? null, ri: extra.ri ?? null, db: extra.db ?? null, id: g.id, from: extra.from || 'pending' });
  if (!r.changes) throw conflict('Ce don a déjà reçu une réponse.');
}
const pendingFor = (ctx, actor, id, who) => {
  const g = rowOf(ctx, actor.campaignId, id);
  if (!g || (g.from_user !== actor.userId && g.to_user !== actor.userId)) throw notFound('Don introuvable.');
  if (who === 'to' && g.to_user !== actor.userId) throw forbidden('Seul celui qui reçoit le don peut répondre.');
  if (who === 'from' && g.from_user !== actor.userId) throw forbidden('Seul le donneur peut annuler son don.');
  if (g.status !== 'pending') throw conflict('Ce don a déjà reçu une réponse.');
  return g;
};

/** Accepter : { characterId? } (un de mes personnages actifs ; par défaut celui que le donneur a choisi). */
export async function accept(ctx, actor, id, body = {}) {
  const g = pendingFor(ctx, actor, id, 'to');
  const target = charOf(ctx, actor.campaignId, body.characterId || g.to_character);
  if (!target || target.owner_id !== actor.userId || target.status === 'dead') throw bad('Choisis un de tes personnages.');
  const p = parseJson(g.payload, {});
  const giverName = charOf(ctx, actor.campaignId, g.from_character)?.name || '';
  // la réponse est réservée d'abord (une seule passe), puis la fiche reçoit ; si la fiche refuse, le don redevient en attente
  settle(ctx, g, 'accepted', { rc: target.id });
  let res;
  try {
    res = g.kind === 'money'
      ? await characters.applyAction(ctx, actor, target.id, 'money', { amount: p.amount, unit: p.unit, reason: L(actor, `de ${giverName}`, `from ${giverName}`) })
      : await characters.applyAction(ctx, actor, target.id, 'itemReceive', { item: p.item, bonuses: p.bonuses || [], from: giverName });
  } catch (e) {
    ctx.db.prepare("UPDATE gifts SET status = 'pending', answered_at = NULL, received_character = NULL WHERE id = ?").run(g.id);
    throw e;
  }
  if (res.data?.id) ctx.db.prepare('UPDATE gifts SET received_item = ? WHERE id = ?').run(res.data.id, g.id);
  // somme liée à une dette : soldée (ou réduite d'autant), état d'avant gardé pour « Rendre »
  if (g.kind === 'money' && g.debt_id) {
    const drow = ctx.db.prepare("SELECT * FROM entries WHERE id = ? AND type = 'debt' AND deleted_at IS NULL").get(g.debt_id);
    const d = parseJson(drow?.data, null);
    if (drow && d && !d.settled) {
      ctx.db.prepare('UPDATE gifts SET debt_before = ? WHERE id = ?').run(toJson({ cp: d.cp, settled: false }), g.id);
      const left = Math.max(0, (Number(d.cp) || 0) - p.cp);
      saveDebt(ctx, actor, drow, left ? { ...d, cp: left } : { ...d, settled: true, settledAt: now() });
    }
  }
  const after = rowOf(ctx, actor.campaignId, g.id);
  const v = view(ctx, after);
  if (g.from_user !== actor.userId) notifyUser(ctx, g.from_user, actor.campaignId, 'gift', { giftId: g.id, action: 'accepted', by: target.name, what: { fr: giftWhat(v, 'fr'), en: giftWhat(v, 'en') } }, { push: false });
  publish(ctx, after, 'accepted');
  return { gift: v, character: res.character };
}

/** Refuser (celui qui reçoit) : le don revient au donneur. */
export async function decline(ctx, actor, id) {
  const g = pendingFor(ctx, actor, id, 'to');
  settle(ctx, g, 'declined');
  const toName = charOf(ctx, actor.campaignId, g.to_character)?.name || '';
  await backToGiver(ctx, g, { fr: `don refusé par ${toName}`, en: `gift declined by ${toName}` });
  const after = rowOf(ctx, actor.campaignId, g.id);
  const v = view(ctx, after);
  notifyUser(ctx, g.from_user, actor.campaignId, 'gift', { giftId: g.id, action: 'declined', by: toName, what: { fr: giftWhat(v, 'fr'), en: giftWhat(v, 'en') } }, { push: false });
  publish(ctx, after, 'declined');
  return { gift: v };
}

/** Annuler (le donneur, tant que l'autre n'a pas répondu) : le don revient sur sa fiche. */
export async function cancel(ctx, actor, id) {
  const g = pendingFor(ctx, actor, id, 'from');
  settle(ctx, g, 'cancelled');
  const res = await backToGiver(ctx, g, { fr: 'don annulé', en: 'gift cancelled' });
  const after = rowOf(ctx, actor.campaignId, g.id);
  publish(ctx, after, 'cancelled');
  return { gift: view(ctx, after), character: res?.character || null };
}

/** Rendre (celui qui a reçu, après coup) : le don quitte sa fiche et revient au donneur ; la dette réglée est rouverte. */
export async function giveBack(ctx, actor, id) {
  const g = rowOf(ctx, actor.campaignId, id);
  if (!g || (g.from_user !== actor.userId && g.to_user !== actor.userId)) throw notFound('Don introuvable.');
  if (g.to_user !== actor.userId) throw forbidden('Seul celui qui a reçu le don peut le rendre.');
  if (g.status !== 'accepted') throw conflict('Ce don n’a pas été accepté.');
  if (g.from_user === actor.userId) throw bad('Entre tes personnages, donne-le simplement dans l’autre sens.');
  const p = parseJson(g.payload, {});
  const giverName = charOf(ctx, actor.campaignId, g.from_character)?.name || '';
  const holder = g.received_character || g.to_character;
  settle(ctx, g, 'returned', { from: 'accepted' });
  let res;
  try {
    res = g.kind === 'money'
      ? await characters.applyAction(ctx, actor, holder, 'money', { amount: -p.amount, unit: p.unit, reason: L(actor, `rendu à ${giverName}`, `returned to ${giverName}`) })
      : await characters.applyAction(ctx, actor, holder, 'itemGive', { ...(g.received_item ? { id: g.received_item } : { query: p.item?.name }), n: p.item?.qty || 1, to: giverName, reason: L(actor, 'rendu', 'returned') });
  } catch (e) {
    ctx.db.prepare("UPDATE gifts SET status = 'accepted' WHERE id = ?").run(g.id);
    if (e?.code === 'rule' && g.kind === 'item') throw conflict(L(actor, 'Cet objet n’est plus dans ton sac (ou plus en entier).', 'This item is no longer (fully) in your bag.'));
    throw e;
  }
  await backToGiver(ctx, g, { fr: `rendu par ${charOf(ctx, actor.campaignId, holder)?.name || ''}`, en: `returned by ${charOf(ctx, actor.campaignId, holder)?.name || ''}` });
  // dette rouverte telle qu'elle était
  if (g.debt_id && g.debt_before) {
    const drow = ctx.db.prepare("SELECT * FROM entries WHERE id = ? AND type = 'debt' AND deleted_at IS NULL").get(g.debt_id);
    const before = parseJson(g.debt_before, null);
    if (drow && before) saveDebt(ctx, actor, drow, { ...parseJson(drow.data, {}), cp: before.cp, settled: false, settledAt: null });
  }
  const after = rowOf(ctx, actor.campaignId, g.id);
  const v = view(ctx, after);
  notifyUser(ctx, g.from_user, actor.campaignId, 'gift', { giftId: g.id, action: 'returned', by: charOf(ctx, actor.campaignId, holder)?.name || '', what: { fr: giftWhat(v, 'fr'), en: giftWhat(v, 'en') } }, { push: false });
  publish(ctx, after, 'returned');
  return { gift: v, character: res.character };
}

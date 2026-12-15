/* « Donner à… » (2.4, lot 3, J4) : donner un objet du sac ou de l'argent au personnage d'un autre joueur.
   Donneur : « Donner à… » sur un objet du sac (rangée et fiche de l'objet) ou dans la bourse, « Rembourser » sur une
   dette ; l'objet ou la somme part tout de suite, et revient si l'autre refuse ou si l'on annule avant sa réponse.
   Celui qui reçoit : bandeau « Tobin te donne : … » partout dans la campagne (Accepter, Refuser), carte « Dons » dans le
   sac, « Rendre » après coup. Entre deux personnages du même joueur, le don passe aussitôt.
   Le serveur décide de tout (services/gifts.js) : qui peut donner à qui, ce qui part et arrive, la dette réglée. */
import { esc } from '../core/util.js';
import { t, th, getLang } from '../core/i18n.js';
import { toast, announce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { registerGlobalActions } from '../core/actions.js';
import { api } from '../core/api.js';
import { store } from '../core/store.js';
import { play } from '../core/sound.js';
import { COINS } from '../../../shared/rules/index.js';
import { giftWhat, giftTargets, splitGifts, cpToMoney, GIFT_LIMITS } from '../../../shared/gifts.js';
import { charsKey, patchChar, choose, act } from './_espace.js';
import { gmIds } from './_mj.js';

/** Clé du cache des dons (GET …/gifts : ceux que j'ai faits et ceux qu'on m'a faits). */
export const giftsKey = (ctx) => ctx.path('/gifts');
const whatOf = (g) => giftWhat(g, getLang());
const allChars = (ctx) => store.get(charsKey(ctx))?.items || [];
const itemName = (it) => (getLang() === 'en' ? it.nameEn || it.name : it.name || it.nameEn);

const NPC_PICK = '__npc';
/**
 * Personnage qui reçoit : ceux des autres joueurs d'abord, puis mes autres personnages. npc (4.3.1, un objet) : dernier
 * choix « Un PNJ… », rendu comme { npc: true } (aussi quand aucun personnage n'est là pour recevoir).
 */
async function pickTarget(ctx, from, { owner, npc = false } = {}) {
  let list = giftTargets(allChars(ctx), from.id, ctx.me?.id, gmIds(ctx));
  if (owner) list = list.filter((c) => c.ownerId === owner);
  if (!list.length && npc) return { npc: true };
  if (!list.length) { toast(t(owner ? 'gift.noTargetFor' : 'gift.noTarget'), { type: 'warn' }); return null; }
  if (owner && list.length === 1) return list[0];
  const label = (c) => (c.ownerId === ctx.me?.id ? t('gift.mine', { name: c.name }) : t('gift.theirs', { name: c.name, player: c.ownerName || '' }));
  const options = list.map((c, i) => [c.id, label(c), i === 0 ? 'primary' : '']);
  if (npc) options.push([NPC_PICK, t('gift.toNpc'), '']);
  const id = await choose(ctx, { title: t('gift.pickTarget'), text: t('gift.pickTargetHint'), options });
  if (id === NPC_PICK) return { npc: true };
  return id ? list.find((c) => c.id === id) : null;
}

/** PNJ du wiki que je lis (nom seul), par ordre alphabétique ; vide si la liste ne se lit pas. */
async function npcList(ctx) {
  try {
    const r = await store.fetch(ctx.path('/entries?type=npc&limit=200&sort=title'));
    return (r?.items || []).filter((e) => e && !e.deletedAt).map((e) => ({ id: e.id, name: String(e.title || '').trim() })).filter((e) => e.name);
  } catch (e) { return []; }
}
const OTHER_NPC = '__autre';
/**
 * 4.3.1 (retour de la table) : donner un objet du sac à un PNJ. Pas de réponse à attendre : l'objet quitte le sac tout
 * de suite (action itemGive du moteur, « Donné à … » dans l'historique de la fiche, annulable comme tout geste).
 */
async function giveToNpcFlow(ctx, c, it) {
  const npcs = await npcList(ctx);
  const fields = [
    npcs.length ? { id: 'npc', label: t('gift.npc'), type: 'select', value: npcs[0].id, options: [...npcs.map((n) => [n.id, n.name]), [OTHER_NPC, t('gift.npcOther')]], full: true } : null,
    { id: 'name', label: t(npcs.length ? 'gift.npcName' : 'gift.npc'), maxlength: 80, placeholder: t('gift.npcNamePh'), hint: npcs.length ? t('gift.npcNameHint') : '' },
    it.qty > 1 ? { id: 'qty', label: t('espace.inv.qty'), type: 'number', min: 1, max: it.qty, value: 1, required: true } : null,
    { id: 'note', label: t('gift.note'), maxlength: GIFT_LIMITS.note, placeholder: t('gift.notePh') },
  ].filter(Boolean);
  const nameOf = (x) => (npcs.length && x.npc !== OTHER_NPC ? npcs.find((n) => n.id === x.npc)?.name || '' : String(x.name || '').trim());
  const v = await ctx.form({
    title: t('gift.npcTitle', { name: itemName(it) }),
    intro: `<p class="hint">${th('gift.npcIntro')}</p>`,
    fields, ok: t('gift.give'),
    validate: (x) => (!nameOf(x) ? t('gift.npcErr') : it.qty > 1 && !(Number.isInteger(x.qty) && x.qty >= 1 && x.qty <= it.qty) ? t('g1.err.qty') : ''),
  });
  if (!v) return null;
  const to = nameOf(v).slice(0, 80);
  const res = await act(ctx, c, 'itemGive', { id: it.id, n: it.qty > 1 ? v.qty : 1, to, ...(v.note ? { reason: String(v.note) } : {}) }, { sound: 'ok' });
  if (res) toast(t('gift.npcToast', { what: itemName(it), name: to }), { type: 'ok', ms: 6000 });
  return res;
}
/** Mon personnage qui donne (rembourser une dette) : le personnage actif, sinon un choix. */
async function pickMine(ctx) {
  const mine = allChars(ctx).filter((c) => c.mine && c.sheet && c.access === 'owner' && c.status === 'active');
  if (!mine.length) { toast(t('g1.take.noChar'), { type: 'warn' }); return null; }
  if (mine.length === 1) return mine[0];
  const active = mine.find((c) => c.id === ctx.character?.id);
  if (active) return active;
  const id = await choose(ctx, { title: t('gift.pickMine'), options: mine.map((c, i) => [c.id, c.name, i === 0 ? 'primary' : '']) });
  return id ? mine.find((c) => c.id === id) : null;
}

/** Envoie un don ; met à jour la fiche du donneur et la liste des dons. */
async function send(ctx, from, body) {
  let res;
  try { res = await api.post(giftsKey(ctx), body, { queue: false }); } catch (e) {
    toast(e.status === 0 || e.offline ? t('gift.offline') : e.message, { type: 'warn' }); play('error'); return null;
  }
  if (res.character) patchChar(ctx, from.id, res.character);
  store.invalidate(giftsKey(ctx), { exact: true });
  if (res.received) store.invalidate(charsKey(ctx));
  play('ok');
  const g = res.gift;
  toast(t(g.status === 'accepted' ? 'gift.movedToast' : 'gift.sentToast', { what: whatOf(g), name: g.to.name }), { type: 'ok', ms: 6000 });
  return res;
}

/** « Donner à… » un objet du sac de c. */
export async function giveItemFlow(ctx, c, it) {
  if (!c || !it) return null;
  const to = await pickTarget(ctx, c, { npc: true });
  if (!to) return null;
  if (to.npc) return giveToNpcFlow(ctx, c, it);
  const fields = [
    it.qty > 1 ? { id: 'qty', label: t('espace.inv.qty'), type: 'number', min: 1, max: it.qty, value: 1, required: true } : null,
    { id: 'note', label: t('gift.note'), maxlength: GIFT_LIMITS.note, placeholder: t('gift.notePh') },
  ].filter(Boolean);
  const v = await ctx.form({
    title: t('gift.itemTitle', { name: itemName(it), to: to.name }),
    intro: `<p class="hint">${th(to.ownerId === ctx.me?.id ? 'gift.introMine' : 'gift.intro', { name: to.name })}</p>`,
    fields, ok: t('gift.give'),
    validate: (x) => (it.qty > 1 && !(Number.isInteger(x.qty) && x.qty >= 1 && x.qty <= it.qty) ? t('g1.err.qty') : ''),
  });
  if (!v) return null;
  return send(ctx, c, { characterId: c.id, to: to.id, itemId: it.id, qty: it.qty > 1 ? v.qty : 1, note: v.note || '' });
}
/** Donner de l'argent (bourse) ou rembourser une dette (debt : entrée « debt » où je dois). */
export async function giveMoneyFlow(ctx, c, { debt = null } = {}) {
  const from = c || await pickMine(ctx);
  if (!from) return null;
  const to = await pickTarget(ctx, from, debt ? { owner: debt.data?.to } : {});
  if (!to) return null;
  const pre = debt ? cpToMoney(debt.data?.cp) : { amount: '', unit: 'gp' };
  const units = COINS.map((x) => [x.id, x[getLang() === 'en' ? 'en' : 'fr']]);
  const v = await ctx.form({
    title: t(debt ? 'gift.debtTitle' : 'gift.moneyTitle', { to: to.name }),
    intro: `<p class="hint">${th(debt ? 'gift.debtIntro' : to.ownerId === ctx.me?.id ? 'gift.introMine' : 'gift.intro', { name: to.name })}</p>`,
    fields: [
      { id: 'amount', label: t('espace.money.amount'), type: 'number', min: 1, value: pre.amount, required: true, autofocus: true },
      { id: 'unit', label: t('espace.money.unit'), type: 'seg', value: pre.unit, options: units },
      { id: 'note', label: t('gift.note'), maxlength: GIFT_LIMITS.note, value: debt ? String(debt.data?.reason || '') : '', placeholder: t('gift.notePh') },
    ],
    ok: t(debt ? 'gift.repay' : 'gift.give'),
    validate: (x) => (Number.isInteger(x.amount) && x.amount >= 1 ? '' : t('gift.errAmount')),
  });
  if (!v) return null;
  return send(ctx, from, { characterId: from.id, to: to.id, amount: v.amount, unit: v.unit || 'gp', note: v.note || '', ...(debt ? { debtId: debt.id } : {}) });
}

// ------------------------------------------------------------ recevoir
const later = new Set();
/** Bandeau « Tobin te donne : … » (joueur), sous l'en-tête, partout dans la campagne. */
export function giftBanner(ctx) {
  if (ctx.role !== 'player') return '';
  const q = ctx.use(giftsKey(ctx));
  const list = splitGifts(q.data?.items, ctx.me?.id).incoming.filter((g) => !later.has(g.id));
  if (!list.length) return '';
  return list.slice(0, 2).map((g) => `<section class="tb-turn gift-bar" data-key="gift-bar-${esc(g.id)}" aria-labelledby="gift-bar-${esc(g.id)}-t">
    <div class="tb-txt">${icon('gift')}<b id="gift-bar-${esc(g.id)}-t">${th('gift.banner', { by: g.from.name, what: whatOf(g) })}</b><span>${[th('gift.forChar', { name: g.to.name }), g.note ? esc(g.note) : ''].filter(Boolean).join(' — ')}</span></div>
    <div class="tb-acts"><button type="button" class="btn tb-btn tb-main" data-a="gift-accept" data-id="${esc(g.id)}">${icon('check')}<span>${th('gift.accept')}</span></button><button type="button" class="btn tb-btn" data-a="gift-decline" data-id="${esc(g.id)}">${th('gift.decline')}</button><button type="button" class="btn tb-btn" data-a="gift-later" data-id="${esc(g.id)}">${th('soir.init.later')}</button></div></section>`).join('');
}

/**
 * 3.2 (lot 10, UX8) : dons à accepter, en lignes du centre de notifications (« À faire ») : mêmes actions (gift-accept,
 * gift-decline), même route et mêmes droits que le bandeau et le sac. Lit le cache des dons (sans s'y abonner).
 */
export function giftTodoItems(ctx) {
  if (ctx.role !== 'player') return [];
  return splitGifts(store.get(giftsKey(ctx))?.items, ctx.me?.id).incoming.map((g) => `<li class="nc-todo-li" data-key="nc-gift-${esc(g.id)}"><span class="grow">${icon('gift')} <b>${th('gift.banner', { by: g.from.name, what: whatOf(g) })}</b><br><small class="muted">${[th('gift.forChar', { name: g.to.name }), g.note ? esc(g.note) : ''].filter(Boolean).join(' — ')}</small></span>
    <span class="row nowrap"><button type="button" class="btn sm primary" data-a="gift-accept" data-id="${esc(g.id)}">${icon('check')}<span>${th('gift.accept')}</span></button><button type="button" class="btn sm ghost" data-a="gift-decline" data-id="${esc(g.id)}">${th('gift.decline')}</button></span></li>`);
}

const STATUS_PILL = { accepted: 'ok', declined: 'warn', cancelled: 'line', returned: 'line' };
/** Carte « Dons » du sac : à accepter, mes dons en attente (Annuler), reçus (Rendre), réglés récemment. */
export function giftsCard(ctx) {
  if (ctx.role !== 'player') return '';
  const q = ctx.use(giftsKey(ctx));
  const me = ctx.me?.id;
  const { incoming, outgoing, done } = splitGifts(q.data?.items, me);
  if (!incoming.length && !outgoing.length && !done.length) return '';
  const line = (g, acts, sub) => `<li class="gift-li" data-key="gift-${esc(g.id)}"><span class="grow">${icon(g.kind === 'money' ? 'coin' : 'gift')} <b>${esc(whatOf(g))}</b><br><small class="muted">${sub}${g.note ? ` — ${esc(g.note)}` : ''}</small></span><span class="row nowrap">${acts}</span></li>`;
  const inc = incoming.map((g) => line(g, `<button type="button" class="btn sm primary" data-a="gift-accept" data-id="${esc(g.id)}">${icon('check')}<span>${th('gift.accept')}</span></button><button type="button" class="btn sm ghost" data-a="gift-decline" data-id="${esc(g.id)}">${th('gift.decline')}</button>`, th('gift.fromTo', { from: g.from.name, to: g.to.name })));
  const out = outgoing.map((g) => line(g, `<button type="button" class="btn sm ghost" data-a="gift-cancel" data-id="${esc(g.id)}">${icon('undo')}<span>${th('gift.cancel')}</span></button>`, th('gift.waiting', { from: g.from.name, to: g.to.name })));
  const fin = done.slice(0, 6).map((g) => {
    const canReturn = g.status === 'accepted' && g.to.userId === me && g.from.userId !== me;
    const pill = `<span class="pill ${STATUS_PILL[g.status] || 'line'}">${th('gift.status.' + g.status)}</span>`;
    return line(g, `${pill}${canReturn ? `<button type="button" class="btn sm ghost" data-a="gift-return" data-id="${esc(g.id)}">${icon('undo')}<span>${th('gift.return')}</span></button>` : ''}`, th('gift.fromTo', { from: g.from.name, to: g.receivedBy?.name || g.to.name }));
  });
  const block = (key, items) => (items.length ? `<h3 class="g1-h3">${th(key)}</h3><ul class="list gift-list">${items.join('')}</ul>` : '');
  return `<section class="card gift-card" data-key="gifts" aria-labelledby="gift-h"><div class="card-h"><h2 id="gift-h">${icon('gift')}${th('gift.card')}</h2></div>
    ${block('gift.incoming', inc)}${block('gift.outgoing', out)}${block('gift.recent', fin)}</section>`;
}

async function answer(el, ctx, path, okKey) {
  el.disabled = true;
  try {
    const res = await api.post(ctx.path(`/gifts/${encodeURIComponent(el.dataset.id)}/${path}`), {}, { queue: false });
    const g = res.gift;
    if (res.character) patchChar(ctx, res.character.id, res.character);
    play(path === 'accept' ? 'ok' : 'tap');
    toast(t(okKey, { what: whatOf(g), name: g.from.name, to: g.receivedBy?.name || g.to.name }), { type: 'ok', ms: 6000 });
  } catch (e) {
    toast(e.message || t('gift.gone'), { type: 'warn' });
  } finally {
    el.disabled = false;
    store.invalidate(giftsKey(ctx), { exact: true });
    store.invalidate(charsKey(ctx));
  }
}

registerGlobalActions({
  'gift-item': (el, ctx) => {
    const c = allChars(ctx).find((x) => x.id === el.dataset.char && x.mine);
    const it = (c?.sheet?.inventory || []).find((x) => x.id === el.dataset.id);
    return giveItemFlow(ctx, c, it);
  },
  'gift-money': (el, ctx) => giveMoneyFlow(ctx, allChars(ctx).find((x) => x.id === el.dataset.char && x.mine) || null),
  'gift-accept': (el, ctx) => answer(el, ctx, 'accept', 'gift.acceptedToast'),
  'gift-decline': (el, ctx) => answer(el, ctx, 'decline', 'gift.declinedToast'),
  'gift-cancel': (el, ctx) => answer(el, ctx, 'cancel', 'gift.cancelledToast'),
  'gift-return': (el, ctx) => answer(el, ctx, 'return', 'gift.returnedToast'),
  'gift-later': (el, ctx) => { later.add(el.dataset.id); ctx.set({}); },
});

// ------------------------------------------------------------ temps réel
api.events.on((evt) => {
  if (!evt || !evt.cid) return;
  if (evt.kind === 'gift') {
    store.invalidate(`/api/campaigns/${evt.cid}/gifts`, { exact: true });
    store.invalidate(`/api/campaigns/${evt.cid}/characters`);
  }
  const n = evt.kind === 'notification' ? evt.notification : null;
  if (n?.kind === 'gift' && n.payload?.action === 'offered') {
    play('ok');
    announce(t('gift.banner', { by: n.payload.by || '', what: n.payload.what?.[getLang() === 'en' ? 'en' : 'fr'] || '' }));
  }
});

/* Marchand : tirage d'une boutique (Générateurs du MJ, onglet « Marchand ») et boutiques ouvertes (Butin → Marchands).
   Le MJ choisit la taille du lieu, le genre de boutique et le niveau des prix, tire, retire ce qu'il ne veut pas, puis
   enregistre la boutique (entrée « shop », privée) ; il l'ouvre à la table par sa pastille de visibilité et corrige un
   prix ou retire un article. Un joueur achète pour un de ses personnages : POST …/shops/:id/buy (le serveur débite la
   bourse au prix de la boutique, met l'objet dans le sac et baisse le stock) ; « Annuler » rend l'objet et l'argent.
   Logique pure dans _marchand-logic.js. */
import { SIZES, SHOPS, MARKUPS, SIZE_INFO, generateShop, remaining, stockValue } from './_marchand-logic.js';
import { cpStr, moneyStr } from '../../../shared/rules/index.js';
import { useRefData, loadJson } from './_outils.js';
import { homebrewOnly, hiddenRefs, refKey, refUrl } from '../core/ruleset.js';
import { withoutHidden } from './_masquer-logic.js';
import { refreshEntries } from './_mj.js';
import * as W from './_wiki.js';
import { myChars, patchChar } from './_espace.js';
import { personName, seeded } from './_mj-tables.js';
import { esc } from '../core/util.js';
import { srdRef } from './_peek.js';

const last = new Map(); // cid → { size, kind, markup, shop, savedId }
const pools = new Map(); // cid → { equipment, items, spells } lus au dernier rendu
const stateOf = (ctx) => last.get(ctx.cid) || { size: 'town', kind: 'general', markup: 'fair', shop: null, savedId: null };
const save = (ctx, patch) => last.set(ctx.cid, { ...stateOf(ctx), ...patch });
export const SHOPS_KEY = (ctx) => ctx.path('/entries?type=shop&limit=100');
const price = (ctx, cp) => cpStr(Number(cp) || 0, ctx.lang);
const lineName = (ctx, l) => ctx.srdTerm({ n: l.n, fr: l.fr }, { bold: false });
/** Nom de l'article, lié à sa règle (aperçu au survol) quand il en a une. */
function lineLink(ctx, l) {
  if (l.k === 'scroll' && l.ref) return `${esc(ctx.lang === 'fr' ? 'Parchemin de sort' : 'Spell Scroll')} (${srdRef(ctx, 'sort', l.ref.id, ctx.srdTerm({ n: l.n.replace(/^Spell Scroll \((.*)\)$/, '$1'), fr: String(l.fr).replace(/^Parchemin de sort \((.*)\)$/, '$1') }, { bold: false }))})`;
  if (l.k === 'objet' || l.k === 'equipement') return srdRef(ctx, l.k, l.ref?.id || l.id, lineName(ctx, l));
  return lineName(ctx, l);
}

/** Données du tirage : équipement, objets magiques (contenu maison publié d'abord) et sorts de la version de règles. */
function usePools(ctx) {
  const eq = homebrewOnly().includes('equipement') ? { data: [] } : useRefData(ctx, 'srd-equipement.json');
  const it = homebrewOnly().includes('objet') ? { data: [] } : useRefData(ctx, 'srd-objets.json');
  const sp = homebrewOnly().includes('sort') ? { data: [] } : useRefData(ctx, 'srd-sorts.json');
  const hb = ctx.use(ctx.path('/homebrew'));
  if (!eq.data || !it.data || !sp.data || hb.loading) return null;
  return assemblePools(eq.data, it.data, sp.data, hb.data?.items);
}
function assemblePools(eq, it, sp, hb) {
  const mine = (kind) => (hb || []).filter((x) => x.kind === kind && x.published).map((x) => ({ ...x.data, hb: true }));
  // fiches masquées par le MJ (settings.hiddenRefs) : jamais en boutique
  const h = hiddenRefs();
  return { equipment: [...mine('equipement'), ...withoutHidden(eq, h, 'equipement')], items: [...mine('objet'), ...withoutHidden(it, h, 'objet')], spells: [...mine('sort'), ...withoutHidden(sp, h, 'sort')] };
}
/** 4.0 (lieux-batiments) : les mêmes données lues hors rendu (stock de la boutique d'un lieu généré, écran Carte). */
export async function loadPools(ctx) {
  const lire = (kind, file) => (homebrewOnly().includes(kind) ? [] : ctx.store.fetch(refKey(file), { loader: () => loadJson(refUrl(file)) }));
  const [eq, it, sp, hb] = await Promise.all([lire('equipement', 'srd-equipement.json'), lire('objet', 'srd-objets.json'), lire('sort', 'srd-sorts.json'),
    ctx.store.fetch(ctx.path('/homebrew')).catch(() => null)]);
  return assemblePools(eq || [], it || [], sp || [], hb?.items);
}

// ------------------------------------------------------------ Générateurs → Marchand
function previewHtml(ctx, s) {
  const { th, icon } = ctx;
  const shop = s.shop;
  const rows = shop.lines.map((l, i) => `<li data-key="sl-${i}-${esc(l.id)}"><span class="grow">${lineLink(ctx, l)}${l.rar ? ` <span class="pill line small">${th('shop.rar.' + l.rar)}</span>` : ''}</span>
      <span class="shop-price">${esc(price(ctx, l.cp))}</span><span class="muted small shop-stock">${th('shop.stockN', { n: l.qty })}</span>
      <span class="shop-acts">${s.savedId ? '' : `<button type="button" class="iconbtn sm" data-a="shop-drop" data-i="${i}" aria-label="${th('shop.drop', { name: ctx.lang === 'fr' && l.fr ? l.fr : l.n })}">${icon('x')}</button>`}</span></li>`).join('');
  return `<div class="card inner shop-preview" data-key="shop-preview" aria-live="polite">
    <div class="row between wrap"><b data-key="shop-title">${esc(titleOf(ctx, shop))}</b><span class="pill line">${th('shop.value', { v: price(ctx, stockValue(shop.lines)) })}</span></div>
    <p class="small muted">${th('shop.keeper', { name: shop.keeper })} · ${th('shop.size.' + shop.size)} · ${th('shop.markup.' + shop.markup)}</p>
    ${rows ? `<ul class="list tight shop-lines" data-key="shop-lines">${rows}</ul>` : `<p class="muted">${th('shop.emptyShop')}</p>`}
    <div class="row wrap">${s.savedId ? `<a class="btn" href="${esc(W.viewHref(ctx, 'butin', { shop: s.savedId }))}" data-key="shop-open">${icon('bag')}<span>${th('shop.openSaved')}</span></a>`
      : `<button type="button" class="btn primary" data-a="shop-save"${shop.lines.length ? '' : ' disabled'}>${icon('bag')}<span>${th('shop.save')}</span></button>`}</div></div>`;
}
const titleOf = (ctx, shop) => ctx.t('shop.title.' + shop.kind, { name: shop.keeper });

export function marchandPanel(ctx) {
  const { th, icon } = ctx;
  const s = stateOf(ctx);
  const p = usePools(ctx);
  if (p) pools.set(ctx.cid, p);
  const info = SIZE_INFO[s.size];
  const sel = (id, a, opts, cur) => `<select id="${id}" data-a="${a}">${opts.map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  return `<section class="card" data-key="panel-shop" role="tabpanel" aria-label="${th('shop.tab')}">
    <div class="card-h"><h2>${icon('bag')}${th('shop.tab')}</h2></div>
    <p class="hint">${th('shop.hint')}</p>
    <div class="row wrap tr-opts shop-opts" data-key="shop-opts">
      <div class="field"><label for="shop-size">${th('shop.sizeL')}</label>${sel('shop-size', 'shop-size', SIZES.map((x) => [x, ctx.t('shop.size.' + x)]), s.size)}</div>
      <div class="field"><label for="shop-kind">${th('shop.kindL')}</label>${sel('shop-kind', 'shop-kind', SHOPS.map((x) => [x, ctx.t('shop.kind.' + x)]), s.kind)}</div>
      <fieldset class="field"><legend>${th('shop.markupL')}</legend><span class="seg" role="radiogroup" aria-label="${th('shop.markupL')}">${Object.keys(MARKUPS).map((k) => `<label><input type="radio" name="shop-markup" value="${k}" data-a="shop-markup"${k === s.markup ? ' checked' : ''}><span>${th('shop.markup.' + k)}</span></label>`).join('')}</span></fieldset>
      <button type="button" class="btn primary" data-a="shop-roll"${p ? '' : ' disabled'}>${icon('dice')}<span>${th(s.shop ? 'shop.reroll' : 'shop.roll')}</span></button>
    </div>
    <p class="small muted" data-key="shop-info">${th('shop.sizeInfo', { cap: Number.isFinite(info.cap) ? price(ctx, info.cap * 100) : ctx.t('shop.noCap'), rar: ctx.t('shop.rar.' + info.maxRarity) })}</p>
    ${s.shop ? previewHtml(ctx, s) : `<p class="muted">${th('shop.empty')}</p>`}
    <p class="small muted">${th('shop.method')}</p>
  </section>`;
}

export const marchandActions = {
  'shop-size': (el, ctx) => { save(ctx, { size: SIZES.includes(el.value) ? el.value : 'town' }); ctx.render(); },
  'shop-kind': (el, ctx) => { save(ctx, { kind: SHOPS.includes(el.value) ? el.value : 'general' }); ctx.render(); },
  'shop-markup': (el, ctx) => { save(ctx, { markup: MARKUPS[el.value] ? el.value : 'fair' }); ctx.render(); },
  'shop-roll': (el, ctx) => {
    const p = pools.get(ctx.cid);
    if (!p) return;
    const s = stateOf(ctx);
    const rng = seeded((Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0);
    save(ctx, { shop: generateShop({ ...p, size: s.size, kind: s.kind, markup: s.markup, keeper: personName(ctx.lang, rng), lang: ctx.lang, rng }), savedId: null });
    ctx.render();
    ctx.play('dice');
    ctx.announce(ctx.t('shop.rolled'));
  },
  'shop-drop': (el, ctx) => {
    const s = stateOf(ctx);
    if (!s.shop) return;
    save(ctx, { shop: { ...s.shop, lines: s.shop.lines.filter((_, i) => i !== Number(el.dataset.i)) } });
    ctx.render();
  },
  'shop-save': async (el, ctx) => {
    const s = stateOf(ctx);
    if (!s.shop || s.savedId) return;
    el.disabled = true;
    const { lines, ...meta } = s.shop;
    const res = await ctx.api.post(ctx.path('/entries'), { type: 'shop', title: titleOf(ctx, s.shop), body: '', visibility: 'private', data: { ...meta, lines } }, { label: 'loot', queue: false });
    save(ctx, { savedId: res.id });
    ctx.store.invalidate(SHOPS_KEY(ctx));
    refreshEntries(ctx);
    ctx.render();
    ctx.toast(ctx.t('shop.saved'), { type: 'ok' });
  },
};

// ------------------------------------------------------------ Butin → Marchands
function useShops(ctx) {
  const q = ctx.use(SHOPS_KEY(ctx));
  return { loading: q.loading && !q.data, error: q.error, items: (q.data?.items || []).filter((x) => !x.deletedAt) };
}
const findShop = (ctx, id) => useShops(ctx).items.find((x) => x.id === id);
/** Personnage acheteur : choisi dans la vue, sinon l'actif, sinon le premier des miens. */
function buyer(ctx) {
  const list = myChars(ctx).list.filter((c) => c.sheet && c.status !== 'dead');
  return { list, c: list.find((c) => c.id === ctx.ui.shopChar) || list.find((c) => c.id === ctx.character?.id) || list[0] || null };
}

function shopCard(ctx, sh, b) {
  const { th, icon } = ctx;
  const d = sh.data || {};
  const lines = Array.isArray(d.lines) ? d.lines : [];
  const gm = W.isGm(ctx) && sh.mine;
  const rows = lines.map((l, i) => {
    const left = remaining(l);
    const sold = (l.sold || []).map((x) => `${esc(x.name)} ×${x.qty}`).join(', ');
    const canBuy = !gm && b.c && ctx.role !== 'guest' && left !== 0;
    return `<li data-key="si-${i}-${esc(l.id)}" class="shop-line${left === 0 ? ' out' : ''}"><span class="grow">${lineLink(ctx, l)}${l.rar ? ` <span class="pill line small">${th('shop.rar.' + l.rar)}</span>` : ''}${gm && sold ? `<span class="small muted shop-sold">${th('shop.soldTo', { list: sold })}</span>` : ''}</span>
      <span class="shop-price" data-key="sp-${i}">${esc(price(ctx, l.cp))}</span>
      <span class="small muted shop-stock">${left === null ? th('shop.unlimited') : left === 0 ? th('shop.out') : th('shop.stockN', { n: left })}</span>
      <span class="shop-acts">${canBuy ? `<button type="button" class="btn sm" data-a="shop-buy" data-id="${esc(sh.id)}" data-i="${i}">${icon('coin')}<span>${th('shop.buy')}</span></button>` : ''}${gm ? `<button type="button" class="iconbtn sm" data-a="shop-price" data-id="${esc(sh.id)}" data-i="${i}" aria-label="${th('shop.priceOf', { name: ctx.lang === 'fr' && l.fr ? l.fr : l.n })}">${icon('edit')}</button><button type="button" class="iconbtn sm" data-a="shop-rm" data-id="${esc(sh.id)}" data-i="${i}" aria-label="${th('shop.drop', { name: ctx.lang === 'fr' && l.fr ? l.fr : l.n })}">${icon('x')}</button>` : ''}</span></li>`;
  }).join('');
  const meta = [d.keeper ? th('shop.keeper', { name: d.keeper }) : '', d.size ? th('shop.size.' + d.size) : ''].filter(Boolean).join(' · ');
  return `<section class="card shop-card" id="shop-${esc(sh.id)}" data-key="shop-${esc(sh.id)}" aria-labelledby="shop-h-${esc(sh.id)}">
    <div class="row between wrap"><h3 id="shop-h-${esc(sh.id)}">${icon('bag')} ${esc(sh.title)}</h3>${W.visChip(ctx, sh)}</div>
    ${meta ? `<p class="small muted">${meta}</p>` : ''}
    ${gm && sh.visibility === 'private' ? `<p class="hint small" data-key="shop-closed">${th('shop.closedHint')}</p>` : ''}
    ${rows ? `<ul class="list shop-lines">${rows}</ul>` : `<p class="muted">${th('shop.emptyShop')}</p>`}
    ${gm ? `<div class="row wrap"><button type="button" class="btn sm ghost danger" data-a="shop-del" data-id="${esc(sh.id)}">${icon('trash')}<span>${th('shop.delete')}</span></button></div>` : ''}</section>`;
}

export function shopsTab(ctx) {
  const { th, icon } = ctx;
  const S = useShops(ctx);
  if (S.loading) return `<div class="card">${ctx.icon('hourglass')}</div>`;
  if (S.error) return `<div class="card"><p class="bad">${th('outils.loadError')}</p></div>`;
  const b = buyer(ctx);
  const gm = W.isGm(ctx);
  let who = '';
  if (!gm && ctx.role !== 'guest') {
    if (!b.c) who = `<p class="hint" data-key="shop-nochar">${th('shop.noChar')}</p>`;
    else {
      const pick = b.list.length > 1 ? `<label class="sr" for="shop-char">${th('shop.buyer')}</label><select id="shop-char" data-a="shop-char">${b.list.map((c) => `<option value="${esc(c.id)}"${c.id === b.c.id ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : '';
      who = `<div class="card inner shop-buyer row wrap" data-key="shop-buyer">${pick}<span>${th('shop.purse', { name: b.c.name, money: moneyStr(b.c.sheet?.money || {}, ctx.lang) })}</span></div>`;
    }
  }
  const empty = !S.items.length ? `<div class="card empty" data-key="shop-none"><p>${th(gm ? 'shop.noneGm' : 'shop.none')}</p>${gm ? `<a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'generateurs', params: { kind: 'shop' } }))}">${icon('dice')}<span>${th('shop.toGen')}</span></a>` : ''}</div>` : '';
  return `${who}${empty}${S.items.map((sh) => shopCard(ctx, sh, b)).join('')}`;
}

async function afterShop(ctx, res) {
  if (res?.character) patchChar(ctx, res.character.id, res.character, true);
  ctx.store.invalidate(SHOPS_KEY(ctx));
  W.afterWrite(ctx);
}
/** « Annuler » l'achat : l'objet quitte le sac (refus s'il a été utilisé entre-temps), l'argent revient. */
async function refund(ctx, shopId, i, saleId) {
  try {
    await afterShop(ctx, await ctx.api.post(ctx.path(`/shops/${shopId}/refund`), { i, saleId }, { queue: false }));
    ctx.toast(ctx.t('shop.refunded'));
  } catch (e) {
    ctx.toast(e.message || ctx.t('shop.buyFailed'), { type: 'warn' });
    ctx.store.invalidate(SHOPS_KEY(ctx));
  }
}
export const shopActions = {
  'shop-char': (el, ctx) => ctx.set({ shopChar: el.value }),
  'shop-buy': async (el, ctx) => {
    const sh = findShop(ctx, el.dataset.id);
    const i = Number(el.dataset.i);
    const l = sh?.data?.lines?.[i];
    const { c } = buyer(ctx);
    if (!l || !c) return;
    const left = remaining(l);
    const name = ctx.lang === 'fr' && l.fr ? l.fr : l.n;
    let qty = 1;
    if (left === null || left > 1) {
      const v = await ctx.form({ title: ctx.t('shop.buyTitle', { name }), ok: ctx.t('shop.buy'), intro: esc(ctx.t('shop.buyIntro', { price: price(ctx, l.cp), name: c.name, money: moneyStr(c.sheet?.money || {}, ctx.lang) })),
        fields: [{ id: 'qty', label: ctx.t('shop.qty'), type: 'number', value: 1, min: 1, max: left ?? 99, required: true, autofocus: true }],
        validate: (x) => (!Number.isInteger(x.qty) || x.qty < 1 || x.qty > (left ?? 99) ? ctx.t('shop.qtyBad', { n: left ?? 99 }) : '') });
      if (!v) return;
      qty = v.qty;
    } else if (!(await ctx.confirm(ctx.t('shop.buyConfirm', { name, price: price(ctx, l.cp), char: c.name }), { ok: ctx.t('shop.buy') }))) return;
    el.disabled = true;
    try {
      const res = await ctx.api.post(ctx.path(`/shops/${sh.id}/buy`), { i, qty, characterId: c.id }, { queue: false });
      await afterShop(ctx, res);
      ctx.play('ok');
      ctx.toast(ctx.t('shop.bought', { char: c.name, name, n: qty, price: price(ctx, res.sale.cp) }), {
        type: 'ok',
        action: { label: ctx.t('undo.short'), run: () => refund(ctx, sh.id, i, res.sale.id) },
      });
    } catch (e) {
      ctx.toast(e.message || ctx.t('shop.buyFailed'), { type: 'warn' });
      ctx.store.invalidate(SHOPS_KEY(ctx));
    } finally { el.disabled = false; }
  },
  'shop-price': async (el, ctx) => {
    const sh = findShop(ctx, el.dataset.id);
    const i = Number(el.dataset.i);
    const l = sh?.data?.lines?.[i];
    if (!l) return;
    const v = await ctx.form({ title: ctx.t('shop.priceOf', { name: ctx.lang === 'fr' && l.fr ? l.fr : l.n }), fields: [
      { id: 'gp', label: ctx.t('shop.priceGp'), type: 'number', value: Math.round(l.cp) / 100, min: 0, step: 0.01, required: true, autofocus: true },
      { id: 'left', label: ctx.t('shop.stockL'), type: 'number', value: remaining(l) ?? '', min: 0, hint: ctx.t('shop.stockHint') }] });
    if (!v) return;
    // le stock saisi est ce qui reste : on y ajoute ce qui est déjà vendu
    const sold = (x) => (x.sold || []).reduce((t, y) => t + (Number(y.qty) || 0), 0);
    await patchShop(ctx, sh, (lines) => lines.map((x, j) => (j === i ? { ...x, cp: Math.max(0, Math.round(Number(v.gp) * 100)), qty: v.left === '' ? null : Math.max(0, Math.round(Number(v.left))) + sold(x) } : x)));
  },
  'shop-rm': async (el, ctx) => {
    const sh = findShop(ctx, el.dataset.id);
    const i = Number(el.dataset.i);
    if (!sh) return;
    await patchShop(ctx, sh, (lines) => lines.filter((_, j) => j !== i));
  },
  'shop-del': async (el, ctx) => {
    const sh = findShop(ctx, el.dataset.id);
    if (!sh || !(await ctx.confirm(ctx.t('shop.deleteQ', { title: sh.title }), { danger: true, ok: ctx.t('shop.delete') }))) return;
    await ctx.api.del(ctx.path(`/entries/${sh.id}`), { queue: false });
    ctx.store.invalidate(SHOPS_KEY(ctx));
    W.afterWrite(ctx);
    ctx.toast(ctx.t('shop.deleted', { title: sh.title }), { action: { label: ctx.t('undo.short'), run: async () => { await ctx.api.post(ctx.path(`/entries/${sh.id}/restore`), {}, { queue: false }); ctx.store.invalidate(SHOPS_KEY(ctx)); W.afterWrite(ctx); } } });
  },
};
async function patchShop(ctx, sh, mutate) {
  let cur = sh;
  for (let k = 0; k < 3; k++) {
    try {
      await ctx.api.patch(ctx.path(`/entries/${cur.id}`), { data: { ...cur.data, lines: mutate(cur.data?.lines || []) }, ifVersion: cur.version }, { queue: false });
      break;
    } catch (e) {
      if (e.status === 409 && e.current) { cur = e.current; continue; }
      throw e;
    }
  }
  ctx.store.invalidate(SHOPS_KEY(ctx));
  W.afterWrite(ctx);
}

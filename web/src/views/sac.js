/* Vue « Sac » (id sac) : inventaire par catégories (quantités, objets suivis et consommables avec gros boutons
   −1/+1, objets magiques et harmonisation) et bourse (pp, po, pe, pa, pc : gain, paiement avec rendu de monnaie,
   change). Tout passe par les actions du moteur (itemAdd, itemUse, itemSet, itemUpdate, itemRemove, attune,
   money, convert), avec annulation. */
import { derive, COINS, ITEM_CATEGORIES, totalCp, cpStr } from '../../../shared/rules/index.js';
import { myChars, shownChar, act, espNav, commandBar, skel } from './_espace.js';
import { moneyFlow, itemEditFlow } from './_espace-flows.js';
import { normTitle } from './_espace-logic.js';

const nameOf = (ctx, it) => (ctx.lang === 'en' ? it.nameEn || it.name : it.name || it.nameEn);
const itemTerm = (ctx, it) => (it.nameEn && it.name && normTitle(it.nameEn) !== normTitle(it.name) ? ctx.term(it.nameEn, it.name) : ctx.esc(nameOf(ctx, it)));

function purse(ctx, c) {
  const { th, esc, icon } = ctx;
  const m = c.sheet.money || {};
  const lang = ctx.lang === 'en' ? 'en' : 'fr';
  const own = c.access === 'owner';
  return `<section class="card esp-purse" data-key="purse" aria-labelledby="pu-h"><div class="card-h"><h2 id="pu-h">${icon('coins')}${th('espace.money.title')}</h2><span class="pill" title="${th('espace.money.total')}">≈ ${esc(cpStr(totalCp(m), lang))}</span></div>
    <div class="esp-coins">${COINS.map((x) => `<div class="esp-coin esp-coin-${x.id}" data-key="co-${x.id}"><b class="num">${ctx.fmtNum(m[x.id] || 0)}</b><span>${esc(x[lang])}</span></div>`).join('')}</div>
    ${own ? `<div class="row"><button type="button" class="btn primary" data-a="sac-money" data-m="gain">${icon('plus')}<span>${th('espace.money.gain')}</span></button><button type="button" class="btn" data-a="sac-money" data-m="pay">${icon('minus')}<span>${th('espace.money.pay')}</span></button><button type="button" class="btn ghost" data-a="sac-money" data-m="convert">${icon('refresh')}<span>${th('espace.money.convert')}</span></button></div>` : ''}</section>`;
}

function tracked(ctx, c, inv) {
  const { th, esc, icon } = ctx;
  const list = inv.filter((it) => it.tracked || it.cat === 'consumable' || it.cat === 'ammo').filter((it) => it.tracked || it.qty > 1);
  if (!list.length) return '';
  return `<section class="card" data-key="tracked" aria-labelledby="tr-h"><div class="card-h"><h2 id="tr-h">${icon('tally')}${th('espace.inv.trackedTitle')}</h2></div>
    <div class="esp-trackgrid">${list.map((it) => `<div class="esp-track${it.qty <= 3 ? ' low' : ''}" data-key="tk-${esc(it.id)}"><span class="esp-track-n">${itemTerm(ctx, it)}</span>
      <div class="esp-track-c"><button type="button" class="btn lg chipbtn" data-a="sac-use" data-id="${esc(it.id)}"${it.qty > 0 ? '' : ' disabled'} aria-label="${th('espace.inv.useOne', { name: nameOf(ctx, it) })}">−1</button><b class="num esp-track-q" aria-live="polite">${it.qty}</b><button type="button" class="btn lg primary" data-a="sac-plus" data-id="${esc(it.id)}" aria-label="${th('espace.inv.addOne', { name: nameOf(ctx, it) })}">+1</button></div></div>`).join('')}</div></section>`;
}

function inventory(ctx, c, inv, d) {
  const { th, esc, icon } = ctx;
  const own = c.access === 'owner';
  const qn = normTitle(ctx.ui.q || '');
  const shown = qn ? inv.filter((it) => normTitle(`${it.name} ${it.nameEn} ${it.note}`).includes(qn)) : inv;
  const attuned = new Set(c.sheet.attuned || []);
  const cats = ITEM_CATEGORIES.map((cat) => [cat, shown.filter((it) => (it.cat || 'misc') === cat.id)]).filter(([, l]) => l.length);
  const row = (it) => `<li class="esp-item" data-key="it-${esc(it.id)}"><div class="grow"><span class="t">${itemTerm(ctx, it)}</span>${attuned.has(it.id) ? ` <span class="pill ok">${icon('spark')}${ctx.term('Attuned', 'Harmonisé')}</span>` : ''}${it.tracked ? ` <span class="pill line">${th('espace.inv.trackedShort')}</span>` : ''}
      ${it.note ? `<br><span class="s">${esc(it.note)}</span>` : ''}${it.value ? `<br><span class="s">${th('espace.inv.valueEach', { v: ctx.fmtNum(it.value) })}</span>` : ''}</div>
    <div class="row nowrap esp-item-c">${own ? `<button type="button" class="iconbtn bordered" data-a="sac-use" data-id="${esc(it.id)}"${it.qty > 0 ? '' : ' disabled'} aria-label="${th('espace.inv.useOne', { name: nameOf(ctx, it) })}">${icon('minus')}</button>` : ''}<b class="num esp-qty">×${it.qty}</b>${own ? `<button type="button" class="iconbtn bordered" data-a="sac-plus" data-id="${esc(it.id)}" aria-label="${th('espace.inv.addOne', { name: nameOf(ctx, it) })}">${icon('plus')}</button>
      ${it.cat === 'magic' ? `<button type="button" class="iconbtn" data-a="sac-attune" data-id="${esc(it.id)}" aria-pressed="${attuned.has(it.id)}" aria-label="${th(attuned.has(it.id) ? 'espace.inv.unattune' : 'espace.inv.attune', { name: nameOf(ctx, it) })}" title="${th(attuned.has(it.id) ? 'espace.inv.unattune' : 'espace.inv.attune', { name: nameOf(ctx, it) })}">${icon('spark')}</button>` : ''}
      <button type="button" class="iconbtn" data-a="sac-edit" data-id="${esc(it.id)}" aria-label="${th('espace.inv.editOne', { name: nameOf(ctx, it) })}">${icon('edit')}</button>
      <button type="button" class="iconbtn" data-a="sac-rm" data-id="${esc(it.id)}" aria-label="${th('espace.inv.removeOne', { name: nameOf(ctx, it) })}">${icon('trash')}</button>` : ''}</div></li>`;
  const magicCount = cats.some(([cat]) => cat.id === 'magic') ? `<span class="pill">${ctx.term('Attunement', 'Harmonisation')} ${attuned.size}/${d.attunementMax}</span>` : '';
  return `<section class="card" data-key="inv" aria-labelledby="iv-h"><div class="card-h"><h2 id="iv-h">${icon('bag')}${th('espace.inv.title')}</h2><span class="row nowrap">${magicCount}<span class="pill line">${th('espace.moi.items', { n: inv.length })}</span></span></div>
    ${own ? `<form class="esp-additem" data-form="sac-add" data-key="addform"><label class="sr" for="sac-name">${th('espace.inv.name')}</label><input id="sac-name" name="name" type="text" maxlength="80" placeholder="${th('espace.inv.addPh')}" autocomplete="off" data-keep="1" enterkeyhint="done">
      <label class="sr" for="sac-qty">${th('espace.inv.qty')}</label><input id="sac-qty" name="qty" type="number" inputmode="numeric" min="1" max="9999" value="1" class="esp-num">
      <label class="sr" for="sac-cat">${th('espace.inv.cat')}</label><select id="sac-cat" name="cat">${ITEM_CATEGORIES.map((x) => `<option value="${x.id}"${x.id === (ctx.ui.lastCat || 'gear') ? ' selected' : ''}>${esc(ctx.termText(x.en, x.fr))}</option>`).join('')}</select>
      <button type="submit" class="btn primary">${icon('plus')}<span>${th('dash.add')}</span></button></form>` : ''}
    ${inv.length > 6 ? `<label class="sr" for="sac-q">${th('espace.inv.search')}</label><input id="sac-q" type="search" data-bind="q" value="${esc(ctx.ui.q || '')}" placeholder="${th('espace.inv.search')}" autocomplete="off" class="esp-search">` : ''}
    ${cats.length ? cats.map(([cat, l]) => `<h3 class="esp-cat" data-key="cat-${cat.id}">${esc(ctx.termText(cat.en, cat.fr))} <small class="muted">${l.length}</small></h3><ul class="list esp-items" data-key="cl-${cat.id}">${l.map(row).join('')}</ul>`).join('')
    : `<div class="empty"><p>${th(inv.length ? 'espace.inv.noMatch' : 'espace.inv.empty')}</p></div>`}</section>`;
}

export default {
  id: 'sac', scope: 'campaign', title: 'espace.nav.sac', navTitle: 'espace.nav.sac', icon: 'bag', nav: false, order: 13, roles: ['gm', 'player'],
  render(ctx) {
    const { th, esc, icon } = ctx;
    const { q } = myChars(ctx);
    const c = shownChar(ctx);
    const head = `<header class="view-h" data-key="head"><div><h1>${th('espace.nav.sac')}</h1><p>${c ? esc(c.name) : th('espace.sac.intro')}</p></div></header>`;
    if (q.loading) return `${head}<div class="card">${skel(4)}</div>`;
    if (q.error) return `${head}<div class="card"><p class="bad">${esc(q.error.message)}</p></div>`;
    if (!c?.sheet) {
      return `${head}${espNav(ctx, 'sac')}<section class="card empty" data-key="none"><p>${icon('bag')}</p><p>${th('espace.sac.none')}</p>${ctx.role === 'guest' ? '' : `<button type="button" class="btn primary" data-a="esp-new-char">${icon('plus')}<span>${th('espace.char.new')}</span></button>`}</section>`;
    }
    const inv = (c.sheet.inventory || []).filter(Boolean);
    const d = derive(c.sheet);
    return `${head}${espNav(ctx, 'sac')}${c.access === 'owner' ? commandBar(ctx, { id: 'sac', hint: false }) : ''}<div class="esp-sac">${purse(ctx, c)}${tracked(ctx, c, inv)}${inventory(ctx, c, inv, d)}</div>`;
  },
  actions: {
    'sac-money': (el, ctx) => moneyFlow(ctx, shownChar(ctx), el.dataset.m),
    'sac-use': (el, ctx) => act(ctx, shownChar(ctx), 'itemUse', { id: el.dataset.id, n: 1 }),
    'sac-plus': (el, ctx) => {
      const c = shownChar(ctx);
      const it = (c.sheet.inventory || []).find((x) => x.id === el.dataset.id);
      if (it) return act(ctx, c, 'itemSet', { id: it.id, qty: (it.qty || 0) + 1 });
      return null;
    },
    'sac-attune': (el, ctx) => act(ctx, shownChar(ctx), 'attune', { id: el.dataset.id }),
    'sac-edit': (el, ctx) => { const c = shownChar(ctx); const it = (c.sheet.inventory || []).find((x) => x.id === el.dataset.id); if (it) itemEditFlow(ctx, c, it); },
    'sac-rm': async (el, ctx) => {
      const c = shownChar(ctx); const it = (c.sheet.inventory || []).find((x) => x.id === el.dataset.id); if (!it) return;
      if (!(await ctx.confirm(ctx.t('espace.inv.removeQ', { name: nameOf(ctx, it), n: it.qty }), { danger: true, ok: ctx.t('espace.inv.remove') }))) return;
      await act(ctx, c, 'itemRemove', { id: it.id });
    },
  },
  forms: {
    'sac-add': async (form, ctx, v) => {
      const name = String(v.name || '').trim();
      if (!name) { form.querySelector('[name="name"]')?.focus(); return; }
      ctx.ui.lastCat = v.cat;
      const res = await act(ctx, shownChar(ctx), 'itemAdd', { name, qty: Math.max(1, Number(v.qty) || 1), cat: v.cat || 'gear' });
      if (res) { const n = form.querySelector('[name="name"]'); n.value = ''; form.querySelector('[name="qty"]').value = '1'; n.focus(); }
    },
  },
};

/* Module « Inventaire » (id inventaire) : objets suivis et consommables avec gros boutons −1 / +1, ajout rapide
   d'un objet (Entrée) ; en grand, tout le sac en liste compacte. */
import { act } from '../views/_espace.js';
import { wChar, noChar, loading } from '../views/_espace-widgets.js';
import { itemPeek } from '../views/_sac-apercu.js'; // 3.1 : la vue « sac » se charge à la demande

const nameOf = (ctx, it) => (ctx.lang === 'en' ? it.nameEn || it.name : it.name || it.nameEn);

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'inventaire', title: 'espace.w.inventaire.title', desc: 'espace.w.inventaire.desc', icon: 'bag', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const l = loading(ctx); if (l) return l;
    const c = wChar(ctx);
    if (!c) return noChar(ctx);
    const inv = (c.sheet.inventory || []).filter(Boolean);
    const tracked = inv.filter((it) => it.tracked || it.cat === 'consumable' || it.cat === 'ammo').slice(0, ctx.size === 's' ? 3 : 8);
    const rows = (ctx.size === 'l' ? inv : tracked).map((it) => `<li class="esp-witem${it.tracked && it.qty <= 3 ? ' low' : ''}" data-key="wi-${esc(it.id)}"><span class="grow"${itemPeek(ctx, it)}>${esc(nameOf(ctx, it))}</span>
      <span class="row nowrap"><button type="button" class="btn sm chipbtn" data-a="wi-use" data-id="${esc(it.id)}"${it.qty > 0 ? '' : ' disabled'} aria-label="${th('espace.inv.useOne', { name: nameOf(ctx, it) })}">−1</button><b class="num esp-qty">${it.qty}</b><button type="button" class="btn sm primary" data-a="wi-plus" data-id="${esc(it.id)}" aria-label="${th('espace.inv.addOne', { name: nameOf(ctx, it) })}">+1</button></span></li>`).join('');
    const form = ctx.size === 's' ? '' : `<form class="esp-qadd" data-form="wi-add"><label class="sr" for="wi-${esc(ctx.wid)}">${th('espace.inv.name')}</label><input id="wi-${esc(ctx.wid)}" name="name" type="text" maxlength="80" placeholder="${th('espace.inv.addPh')}" autocomplete="off" data-keep="1"><button type="submit" class="btn sm primary">${icon('plus')}<span class="sr">${th('dash.add')}</span></button></form>`;
    return {
      tools: `<a class="iconbtn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'sac' }))}" aria-label="${th('espace.nav.sac')}" title="${th('espace.nav.sac')}">${icon('chev')}</a>`,
      body: `${rows ? `<ul class="list esp-witems">${rows}</ul>` : `<p class="muted small">${th('espace.inv.noTracked')}</p>`}${form}`,
    };
  },
  actions: {
    'wi-use': (el, ctx) => act(ctx, wChar(ctx), 'itemUse', { id: el.dataset.id, n: 1 }),
    'wi-plus': (el, ctx) => { const c = wChar(ctx); const it = (c.sheet.inventory || []).find((x) => x.id === el.dataset.id); return it ? act(ctx, c, 'itemSet', { id: it.id, qty: (it.qty || 0) + 1 }) : null; },
  },
  forms: {
    'wi-add': async (form, ctx, v) => {
      const name = String(v.name || '').trim();
      if (!name) return;
      const res = await act(ctx, wChar(ctx), 'itemAdd', { name, qty: 1, tracked: true, cat: 'consumable' });
      if (res) form.reset();
    },
  },
};

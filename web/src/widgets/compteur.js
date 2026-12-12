/* Module « Compteur » (id compteur) : un compteur personnel (gobelins vaincus, chaussures volées, jours de
   voyage…) en gros boutons − / + ; le compteur affiché est choisi par module. */
import { wcfg, setWcfg, createEntry, remember } from '../views/_espace.js';
import { counterCard } from '../views/objectifs.js';

const listKey = (ctx) => ctx.path('/entries?type=counter&owner=me&limit=100');

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'compteur', title: 'espace.w.compteur.title', desc: 'espace.w.compteur.desc', icon: 'tally', sizes: ['s', 'm'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const q = ctx.use(listKey(ctx));
    if (q.loading) return '<span class="skel"></span>';
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const list = q.data?.items || [];
    const cfg = wcfg(ctx);
    const e = list.find((x) => x.id === cfg.id) || (!cfg.id ? list[0] : null);
    if (!e || ctx.ui[`wkpick:${ctx.wid}`]) {
      return `${list.length ? `<label class="sr" for="wk-${esc(ctx.wid)}">${th('espace.w.compteur.pick')}</label><select id="wk-${esc(ctx.wid)}" data-a="wk-pick"><option value="">${th('espace.w.compteur.pick')}</option>${list.map((x) => `<option value="${esc(x.id)}"${x.id === e?.id ? ' selected' : ''}>${esc(x.title)}</option>`).join('')}</select>` : `<p class="muted small">${th('espace.counter.none')}</p>`}
        ${ctx.role === 'guest' ? '' : `<form class="esp-qadd" data-form="wk-new"><label class="sr" for="wkn-${esc(ctx.wid)}">${th('espace.counter.name')}</label><input id="wkn-${esc(ctx.wid)}" name="title" type="text" maxlength="120" placeholder="${th('espace.counter.namePh')}" autocomplete="off"><button type="submit" class="btn sm primary">${icon('plus')}<span class="sr">${th('dash.add')}</span></button></form>`}`;
    }
    return { title: e.title, tools: list.length > 1 ? `<button type="button" class="iconbtn sm" data-a="wk-change" aria-label="${th('espace.w.compteur.pick')}" title="${th('espace.w.compteur.pick')}">${icon('sliders')}</button>` : '', body: counterCard(ctx, remember(e), { big: ctx.size !== 's' }) };
  },
  actions: {
    'wk-pick': (el, ctx) => { if (el.value) { setWcfg(ctx, { id: el.value }); ctx.ui[`wkpick:${ctx.wid}`] = false; ctx.render(); } },
    'wk-change': (el, ctx) => { ctx.ui[`wkpick:${ctx.wid}`] = true; ctx.render(); },
  },
  forms: {
    'wk-new': async (form, ctx, v) => {
      const title = String(v.title || '').trim();
      if (!title) return;
      const res = await createEntry(ctx, { type: 'counter', title, body: '', data: { value: 0, step: 1 } }, { visibility: 'private' });
      if (res?.id) { setWcfg(ctx, { id: res.id }); ctx.ui[`wkpick:${ctx.wid}`] = false; }
    },
  },
};

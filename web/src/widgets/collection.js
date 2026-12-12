/* Module « Collection » (id collection) : une collection choisie (le Registre de Lefty, des trophées…) : compteur,
   dernières pièces, ajout en 5 secondes (Entrée). Le choix est gardé par module (cprefs.espaceWidgets). */
import { wcfg, setWcfg, addCollectionItem, remember, createEntry } from '../views/_espace.js';
import { templateData, fieldDefs, mainField } from '../views/_espace-logic.js';
import { summaryConfig, summarize, stars, moneyText } from '../views/_registres-logic.js';

const listKey = (ctx) => ctx.path('/entries?type=collection&limit=100');
/** Synthèse courte du registre (moyenne en étoiles, total) : registres v2 (chantier E). */
function summaryLine(ctx, col, items) {
  if (!items.length) return '';
  const defs = fieldDefs(col);
  const cfg = summaryConfig(col, defs);
  const s = summarize(items, defs, { ...cfg, groupBy: null, best: null });
  const out = [];
  if (s.avg) out.push(`<span class="esp-rating" role="img" aria-label="${ctx.th('espace.col.ratingOf', { label: ctx.t('reg.summary'), n: ctx.fmtNum(Math.round(s.avg.value * 10) / 10), max: 5 })}">${stars(s.avg.value).map((c) => `<i class="${c}"></i>`).join('')}</span>`);
  if (s.sum) { const f = defs.find((x) => x.key === s.sum.key); out.push(`<span class="muted">· ${ctx.esc(f?.type === 'money' ? moneyText(s.sum.value, ctx.lang) : ctx.fmtNum(s.sum.value))} ${ctx.esc(f?.label || ctx.t('espace.col.f.' + f?.key))}</span>`); }
  return out.length ? ` ${out.join(' ')}` : '';
}

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'collection', title: 'espace.w.collection.title', desc: 'espace.w.collection.desc', icon: 'boot', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const q = ctx.use(listKey(ctx));
    if (q.loading) return '<span class="skel"></span><span class="skel" style="width:60%"></span>';
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const cols = q.data?.items || [];
    const cfg = wcfg(ctx);
    const col = cols.find((x) => x.id === cfg.id) || (!cfg.id ? cols.find((x) => x.mine) : null);
    if (!col) {
      return `<div class="empty esp-wempty"><p>${th(cols.length ? 'espace.w.collection.pick' : 'espace.col.none')}</p>
        ${cols.length ? `<label class="sr" for="wc-${esc(ctx.wid)}">${th('espace.w.collection.pick')}</label><select id="wc-${esc(ctx.wid)}" data-a="wc-pick"><option value="">—</option>${cols.map((c) => `<option value="${esc(c.id)}">${esc(c.title)}${c.mine ? '' : ` · ${esc(c.ownerName || '')}`}</option>`).join('')}</select>` : ''}
        ${ctx.role === 'guest' ? '' : `<button type="button" class="btn sm primary" data-a="wc-lefty">${icon('boot')}<span>${th('espace.col.startLefty')}</span></button>`}</div>`;
    }
    remember(col);
    const d = ctx.use(ctx.path(`/entries/${col.id}`));
    const items = (d.data?.children || []).filter((x) => x.type === 'collection_item' && !x.deletedAt).sort((a, b) => (Number(b.data?.n) || 0) - (Number(a.data?.n) || 0));
    const max = ctx.size === 's' ? 2 : ctx.size === 'l' ? 8 : 4;
    const main = mainField(fieldDefs(col));
    const tools = `${cols.length > 1 ? `<button type="button" class="iconbtn sm" data-a="wc-change" aria-label="${th('espace.w.collection.change')}" title="${th('espace.w.collection.change')}">${icon('sliders')}</button>` : ''}<a class="iconbtn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'collections', id: col.id }))}" aria-label="${th('espace.col.open', { title: col.title })}" title="${th('espace.col.open', { title: col.title })}">${icon('chev')}</a>`;
    const picking = ctx.ui[`wcpick:${ctx.wid}`];
    return {
      title: col.title,
      tools,
      body: `${picking ? `<select data-a="wc-pick" aria-label="${th('espace.w.collection.pick')}">${cols.map((c) => `<option value="${esc(c.id)}"${c.id === col.id ? ' selected' : ''}>${esc(c.title)}</option>`).join('')}</select>` : ''}
        <p class="esp-wcount"><b class="num">${d.data ? items.length : '…'}</b> <span class="muted">${th('espace.col.countWord', { n: items.length })}</span>${summaryLine(ctx, col, items)}</p>
        ${items.length ? `<ul class="list small">${items.slice(0, max).map((it) => `<li data-key="wc-${esc(it.id)}"><span>${it.data?.n ? `<span class="muted">${th('espace.col.num', { n: it.data.n })}</span> ` : ''}${esc(it.title)}</span></li>`).join('')}</ul>` : ''}
        ${col.mine && ctx.role !== 'guest' ? `<form class="esp-qadd" data-form="wc-add"><label class="sr" for="wci-${esc(ctx.wid)}">${th('espace.col.addPh', { label: main.label || ctx.t('espace.col.f.' + main.key) })}</label><input id="wci-${esc(ctx.wid)}" name="title" type="text" maxlength="200" placeholder="${th('espace.w.collection.addPh')}" autocomplete="off" data-keep="1"><button type="submit" class="btn sm primary">${icon('plus')}<span class="sr">${th('dash.add')}</span></button></form>` : ''}`,
    };
  },
  actions: {
    'wc-pick': (el, ctx) => { if (el.value) { setWcfg(ctx, { id: el.value }); ctx.ui[`wcpick:${ctx.wid}`] = false; } },
    'wc-change': (el, ctx) => { ctx.ui[`wcpick:${ctx.wid}`] = !ctx.ui[`wcpick:${ctx.wid}`]; ctx.render(); },
    'wc-lefty': async (el, ctx) => {
      const res = await createEntry(ctx, { type: 'collection', title: ctx.t('espace.col.tpl.lefty'), body: '', data: templateData('lefty') }, { visibility: 'private' });
      if (res?.id) setWcfg(ctx, { id: res.id });
    },
  },
  forms: {
    'wc-add': async (form, ctx, v) => {
      const title = String(v.title || '').trim();
      if (!title) return;
      const cols = ctx.store.get(listKey(ctx))?.items || [];
      const cfg = wcfg(ctx);
      const col = cols.find((x) => x.id === cfg.id) || cols.find((x) => x.mine);
      if (!col) return;
      form.reset();
      const main = mainField(fieldDefs(col));
      await addCollectionItem(ctx, col, { [main.key]: title }, { items: ctx.store.get(ctx.path(`/entries/${col.id}`))?.children });
    },
  },
};

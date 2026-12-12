/* Module « Liste » (id liste) : une liste libre à cocher (courses à la taverne, choses à demander au MJ…),
   gardée dans une note privée (data.kind = 'list', data.items = [{ id, text, done }]). */
import { wcfg, setWcfg, createEntry, savePatch, remember } from '../views/_espace.js';
import { uid } from '../core/util.js';

const itemKey = (ctx, id) => ctx.path(`/entries/${id}`);

async function update(ctx, e, fn) {
  const items = fn((e.data?.items || []).map((x) => ({ ...x })));
  return savePatch(ctx, e, { data: { ...(e.data || {}), kind: 'list', items }, body: items.map((x) => `- [${x.done ? 'x' : ' '}] ${x.text}`).join('\n') });
}

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'liste', title: 'espace.w.liste.title', desc: 'espace.w.liste.desc', icon: 'checklist', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const cfg = wcfg(ctx);
    if (!cfg.id) {
      return `<div class="empty esp-wempty"><p>${th('espace.w.liste.empty')}</p>${ctx.role === 'guest' ? '' : `<form class="esp-qadd" data-form="wl-new"><label class="sr" for="wln-${esc(ctx.wid)}">${th('espace.w.liste.name')}</label><input id="wln-${esc(ctx.wid)}" name="title" type="text" maxlength="120" placeholder="${th('espace.w.liste.namePh')}" autocomplete="off"><button type="submit" class="btn sm primary">${icon('plus')}<span>${th('espace.w.liste.create')}</span></button></form>`}</div>`;
    }
    const q = ctx.use(itemKey(ctx, cfg.id));
    if (q.loading) return '<span class="skel"></span><span class="skel" style="width:60%"></span>';
    if (q.error) return `<p class="wd-err">${esc(q.error.status === 404 ? ctx.t('espace.w.liste.gone') : q.error.message)}</p><button type="button" class="btn sm" data-a="wl-reset">${th('espace.w.liste.create')}</button>`;
    const e = remember(q.data);
    const items = e.data?.items || [];
    const own = e.mine && ctx.role !== 'guest';
    return {
      title: e.title,
      tools: own && items.some((x) => x.done) ? `<button type="button" class="iconbtn sm" data-a="wl-clear" aria-label="${th('espace.w.liste.clear')}" title="${th('espace.w.liste.clear')}">${icon('trash')}</button>` : '',
      body: `${items.length ? `<ul class="esp-check">${items.map((x) => `<li data-key="wl-${esc(x.id)}" class="${x.done ? 'done' : ''}"><label class="check"><input type="checkbox" data-a="wl-toggle" data-i="${esc(x.id)}"${x.done ? ' checked' : ''}${own ? '' : ' disabled'}><span>${esc(x.text)}</span></label></li>`).join('')}</ul>` : `<p class="muted small">${th('espace.w.liste.none')}</p>`}
        ${own ? `<form class="esp-qadd" data-form="wl-add"><label class="sr" for="wla-${esc(ctx.wid)}">${th('espace.w.liste.add')}</label><input id="wla-${esc(ctx.wid)}" name="text" type="text" maxlength="200" placeholder="${th('espace.w.liste.add')}" autocomplete="off" data-keep="1"><button type="submit" class="btn sm primary">${icon('plus')}<span class="sr">${th('dash.add')}</span></button></form>` : ''}`,
    };
  },
  actions: {
    'wl-toggle': async (el, ctx) => {
      const e = ctx.store.get(itemKey(ctx, wcfg(ctx).id));
      if (e) await update(ctx, e, (items) => items.map((x) => (x.id === el.dataset.i ? { ...x, done: el.checked } : x)));
    },
    'wl-clear': async (el, ctx) => {
      const e = ctx.store.get(itemKey(ctx, wcfg(ctx).id));
      if (e) await update(ctx, e, (items) => items.filter((x) => !x.done));
    },
    'wl-reset': (el, ctx) => setWcfg(ctx, { id: null }),
  },
  forms: {
    'wl-new': async (form, ctx, v) => {
      const title = String(v.title || '').trim() || ctx.t('espace.w.liste.title');
      const res = await createEntry(ctx, { type: 'note', title, body: '', data: { kind: 'list', items: [] } }, { visibility: 'private' });
      if (res?.id) setWcfg(ctx, { id: res.id });
    },
    'wl-add': async (form, ctx, v) => {
      const text = String(v.text || '').trim();
      if (!text) return;
      const e = ctx.store.get(itemKey(ctx, wcfg(ctx).id));
      if (!e) return;
      form.reset();
      await update(ctx, e, (items) => [...items, { id: uid('i'), text, done: false }]);
      form.querySelector('input')?.focus();
    },
  },
};

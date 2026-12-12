/* Module « Rappels » (id rappels) : mes rappels à venir (en retard, aujourd'hui, bientôt), coche « fait »,
   ajout rapide avec une date facultative. */
import { createEntry, savePatch, entryById, remember } from '../views/_espace.js';
import { dueState } from '../views/_espace-logic.js';

const listKey = (ctx) => ctx.path('/entries?type=reminder&owner=me&limit=100');

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'rappels', title: 'espace.w.rappels.title', desc: 'espace.w.rappels.desc', icon: 'bell', sizes: ['s', 'm', 'l'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const q = ctx.use(listKey(ctx));
    if (q.loading) return '<span class="skel"></span><span class="skel" style="width:60%"></span>';
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const list = (q.data?.items || []).filter((e) => !e.data?.done).sort((a, b) => String(a.data?.due || '9999').localeCompare(String(b.data?.due || '9999'))).slice(0, ctx.size === 's' ? 3 : ctx.size === 'l' ? 10 : 5).map(remember);
    const rows = list.map((e) => { const s = dueState(e.data); return `<li data-key="wr-${esc(e.id)}"><label class="check grow"><input type="checkbox" data-a="wr-done" data-id="${esc(e.id)}"><span>${esc(e.title)}${e.data?.due ? `<small class="${s === 'late' ? 'bad' : ''}">${esc(ctx.fmtDate(e.data.due, String(e.data.due).length > 10 ? 'datetime' : 'short'))}</small>` : ''}</span></label>${s === 'late' || s === 'today' ? `<span class="pill ${s === 'late' ? 'bad' : 'warn'}">${th('espace.due.' + s)}</span>` : ''}</li>`; }).join('');
    const form = ctx.role === 'guest' ? '' : `<form class="esp-qadd" data-form="wr-add"><label class="sr" for="wr-${esc(ctx.wid)}">${th('espace.goal.remNew')}</label><input id="wr-${esc(ctx.wid)}" name="title" type="text" maxlength="200" placeholder="${th('espace.goal.remPh')}" autocomplete="off" data-keep="1">${ctx.size !== 's' ? `<input name="due" type="date" class="esp-date" aria-label="${th('espace.goal.due')}">` : ''}<button type="submit" class="btn sm primary">${icon('plus')}<span class="sr">${th('dash.add')}</span></button></form>`;
    return { tools: `<a class="iconbtn sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'objectifs', params: { tab: 'rappels' } }))}" aria-label="${th('espace.goal.reminders')}" title="${th('espace.goal.reminders')}">${icon('chev')}</a>`, body: `${rows ? `<ul class="list esp-rems">${rows}</ul>` : `<p class="muted small">${th('espace.goal.remNone')}</p>`}${form}` };
  },
  actions: {
    'wr-done': async (el, ctx) => {
      const e = await entryById(ctx, el.dataset.id);
      const res = await savePatch(ctx, e, { data: { ...(e.data || {}), done: el.checked } });
      if (res) { ctx.toast(ctx.t('espace.goal.remDone', { title: e.title }), { type: 'ok' }); ctx.play('ok'); }
    },
  },
  forms: {
    'wr-add': async (form, ctx, v) => {
      const title = String(v.title || '').trim();
      if (!title) return;
      const res = await createEntry(ctx, { type: 'reminder', title, body: '', data: { due: v.due || null, done: false } }, { visibility: 'private' });
      if (res?.id) { form.reset(); ctx.toast(ctx.t('espace.goal.remAdded', { title }), { type: 'ok' }); }
    },
  },
};

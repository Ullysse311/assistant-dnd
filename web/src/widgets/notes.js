/* Module « Notes rapides » : écrire une note en deux secondes (visibilité par défaut des réglages),
   et retrouver mes dernières notes ; les notes privées ont la bordure « privé » du thème. */
import { has } from '../core/i18n.js';

const VIS = ['private', 'gm', 'group'];
const listKey = (ctx) => ctx.path('/entries?type=note&owner=me&limit=6&full=1');
const titleOf = (body) => { const l = body.split('\n').find((x) => x.trim()) || ''; return l.length > 60 ? l.slice(0, 57).trim() + '…' : l.trim(); };

export default {
  id: 'notes',
  title: 'w.notes.title',
  desc: 'w.notes.desc',
  icon: 'feather',
  sizes: ['m', 'l'],
  size: 'm',
  render(ctx) {
    const { th, esc, icon } = ctx;
    const flavor = `theme.${ctx.theme}.notes`;
    const title = has(flavor) ? ctx.t(flavor) : ctx.t('w.notes.title');
    const q = ctx.use(listKey(ctx));
    const vis = ctx.ui[`notevis:${ctx.wid}`] || ctx.prefs.defaultVisibility || 'private';
    const guest = ctx.role === 'guest';
    const form = guest ? '' : `<form class="stack tight" data-form="note-add" data-key="form">
        <label class="sr" for="note-${esc(ctx.wid)}">${th('w.notes.new')}</label>
        <textarea id="note-${esc(ctx.wid)}" name="body" rows="2" maxlength="4000" placeholder="${th('w.notes.placeholder')}" data-keep="1" required></textarea>
        <div class="row between"><span class="seg sm" role="radiogroup" aria-label="${th('w.notes.visibility')}">${VIS.map((v) => `<label><input type="radio" name="visibility" value="${v}" data-a="note-vis"${v === vis ? ' checked' : ''}><span>${icon(v === 'private' ? 'lock' : v === 'gm' ? 'eye' : 'users')}${th('vis.' + v)}</span></label>`).join('')}</span>
        <button type="submit" class="btn primary sm">${icon('plus')}<span>${th('w.notes.add')}</span></button></div>
      </form>`;
    let list;
    if (q.loading) list = '<span class="skel"></span><span class="skel" style="width:70%"></span>';
    else if (q.error) list = `<p class="wd-err">${esc(q.error.message)}</p>`;
    else {
      const items = (q.data?.items || []).slice(0, ctx.size === 'l' ? 6 : 3);
      list = items.length ? `<div class="stack tight">${items.map((e) => `<div class="note-i${e.visibility === 'private' ? ' priv' : ''}" data-key="${esc(e.id)}">${icon(e.visibility === 'private' ? 'lock' : e.visibility === 'gm' ? 'eye' : 'users')}
          <div><div class="prose">${ctx.md(e.body || e.excerpt || e.title)}</div><small>${th('vis.long.' + (VIS.includes(e.visibility) ? e.visibility : 'private'))}${e.pending ? ' · ' + th('sync.pendingOne') : e.updatedAt ? ' · ' + esc(ctx.fmtRel(e.updatedAt)) : ''}</small></div></div>`).join('')}</div>`
        : `<p class="muted small">${th('w.notes.none')}</p>`;
    }
    return { title, body: form + list };
  },
  actions: {
    'note-vis': (el, ctx) => { ctx.ui[`notevis:${ctx.wid}`] = el.value; },
  },
  forms: {
    'note-add': async (form, ctx, values) => {
      const body = String(values.body || '').trim();
      if (!body) { form.querySelector('textarea')?.focus(); return; }
      const visibility = VIS.includes(values.visibility) ? values.visibility : 'private';
      const key = listKey(ctx);
      const temp = { id: 'tmp-' + Date.now(), type: 'note', title: titleOf(body), body, visibility, mine: true, pending: true, updatedAt: new Date().toISOString() };
      ctx.store.patch(key, (d) => ({ ...(d || {}), items: [temp, ...(d?.items || [])] }));
      form.reset();
      const res = await ctx.api.post(ctx.path('/entries'), { type: 'note', title: titleOf(body), body, visibility }, { label: 'note' });
      if (res.queued) { ctx.toast(ctx.t('sync.queuedToast'), { type: 'warn' }); return; }
      ctx.store.patch(key, (d) => ({ ...(d || {}), items: (d?.items || []).map((x) => (x.id === temp.id ? res : x)) }));
      ctx.toast(ctx.t('w.notes.saved', { vis: ctx.t('vis.' + visibility) }), { type: 'ok' });
      ctx.play('ok');
    },
  },
};

/* Théories et rumeurs (types « rumor », « theory ») : votes, commentaires, statut ouvert / confirmé / démenti
   que seul le MJ tranche (boutons visibles du MJ seulement), tri par votes. */
import * as W from './_wiki.js';
import { sortByVotes } from './_wikilib.js';
import { commeMj } from './_table-joueurs.js'; // 4.0 (table-joueurs)
// 4.0 (table-joueurs) : dans une campagne entre joueurs, tout joueur tranche une rumeur
const peutTrancher = (ctx) => W.isGm(ctx) || commeMj(ctx, 'rumeur');

export const rumorKey = (ctx) => ctx.path('/entries?type=rumor,theory&limit=200&full=1');
const STATUS = ['open', 'confirmed', 'debunked'];
const ST_ICON = { open: 'question', confirmed: 'check', debunked: 'x' };
const ST_TONE = { open: 'line', confirmed: 'ok', debunked: 'bad' };
const MAX_DETAILS = 60; // votes et commentaires viennent de la fiche détaillée (voir le rapport : besoin serveur)
export const rumorStatus = (e) => (STATUS.includes(e?.data?.status) ? e.data.status : 'open');

function card(ctx, e, det, open) {
  const { th, esc, icon } = ctx;
  const st = rumorStatus(e);
  const d = e.data || {};
  const comments = det?.comments || [];
  const gm = peutTrancher(ctx) && e.canWrite;
  return `<article class="card wk-rumor wk-st-${st}" data-key="r-${esc(e.id)}" aria-labelledby="rh-${esc(e.id)}">
    <div class="chips wk-rpills"><span class="pill">${icon(W.typeIcon(e.type))}<span>${th('wiki.type.' + e.type)}</span></span><span class="pill ${ST_TONE[st]}">${icon(ST_ICON[st])}<span>${th('wiki.rumor.status.' + st)}</span></span>${e.visibility !== 'group' ? W.visChip(ctx, e) : ''}</div>
    <h2 class="wk-h2" id="rh-${esc(e.id)}"><a href="${esc(W.entryHref(ctx, e.id))}">${esc(e.title)}</a></h2>
    ${e.body && e.body.trim() !== e.title.trim() ? `<div class="prose">${ctx.md(e.body)}</div>` : ''}
    <p class="small muted">${d.source ? `${th('wiki.rumor.source', { source: d.source })} · ` : ''}${th('wiki.by', { name: e.ownerName || '?' })} · ${esc(ctx.fmtRel(e.createdAt))}</p>
    <div class="wk-rfoot">${e.visibility === 'group' ? (det ? W.voteHtml(ctx, e, det.votes) : `<span class="skel" style="width:90px"></span>`) : ''}
      <button type="button" class="btn ghost sm" data-a="wk-r-comments" data-id="${esc(e.id)}" aria-expanded="${open}">${icon('chat')}<span>${th('wiki.comment.title')}</span> <span class="pill line">${det ? comments.length : '…'}</span></button>
      ${gm ? `<span class="wk-gm" role="group" aria-label="${th('wiki.rumor.gmVerdict')}">${STATUS.filter((s) => s !== st).map((s) => `<button type="button" class="btn sm${s === 'confirmed' ? ' okb' : s === 'debunked' ? ' danger' : ''}" data-a="wk-r-status" data-id="${esc(e.id)}" data-v="${s}">${icon(ST_ICON[s])}<span>${th('wiki.rumor.set.' + s)}</span></button>`).join('')}</span>` : ''}</div>
    ${open ? `<div class="wk-rcomments">${comments.length ? `<ul class="wk-clist">${comments.map((c) => `<li data-key="c-${esc(c.id)}"><span class="small"><b>${esc(c.authorName || '?')}</b> <span class="muted">· ${esc(ctx.fmtRel(c.createdAt))}</span></span><div class="prose">${ctx.md(c.body)}</div></li>`).join('')}</ul>` : `<p class="small muted">${th('wiki.comment.none')}</p>`}
      ${W.canCreate(ctx) ? `<form class="row nowrap wk-inlineform" data-form="wk-r-comment" data-id="${esc(e.id)}"><label class="sr" for="rc-${esc(e.id)}">${th('wiki.comment.new')}</label><input id="rc-${esc(e.id)}" name="body" type="text" maxlength="2000" placeholder="${th('wiki.comment.placeholder')}" data-keep="1" required><button type="submit" class="btn sm">${th('wiki.comment.add')}</button></form>` : ''}</div>` : ''}
  </article>`;
}

export const lazy = { id: 'rumeurs', title: 'nav.rumeurs', icon: 'chat', nav: true, order: 40 };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon, t } = ctx;
    const q = ctx.use(rumorKey(ctx));
    const head = `<header class="view-h" data-key="head"><div><h1>${th('nav.rumeurs')}</h1><p>${th(ctx.campaign?.settings?.tenue === 'joueurs' ? 'rv.rumor.intro' : 'wiki.rumor.intro')}</p></div></header>`;
    const can = W.canCreate(ctx);
    const kind = ctx.ui.kind || 'rumor';
    const form = can ? `<form class="card wk-qadd" data-form="wk-r-add" data-key="add" aria-labelledby="wk-radd-h"><h2 class="wk-h2" id="wk-radd-h">${icon('plus')}${th('wiki.rumor.new')}</h2>
        <span class="seg sm" role="radiogroup" aria-label="${th('wiki.f.type')}">${['rumor', 'theory'].map((k) => `<label><input type="radio" name="type" value="${k}" data-a="wk-r-kind"${k === kind ? ' checked' : ''}><span>${icon(W.typeIcon(k))}${th('wiki.type.' + k)}</span></label>`).join('')}</span>
        <label class="sr" for="wk-r-t">${th('wiki.rumor.what')}</label><input id="wk-r-t" name="title" type="text" maxlength="300" placeholder="${th(kind === 'theory' ? 'wiki.rumor.theoryPh' : 'wiki.rumor.rumorPh')}" required data-keep="1" class="wk-big">
        <div class="wk-raddrow"><label class="grow"><span class="sr">${th('wiki.f.source')}</span><input name="source" type="text" maxlength="200" placeholder="${th('wiki.rumor.sourcePh')}" data-keep="1"></label>
        <span class="seg sm" role="radiogroup" aria-label="${th('wiki.vis.who')}">${['group', 'private'].map((v) => `<label><input type="radio" name="visibility" value="${v}"${v === 'group' ? ' checked' : ''}><span>${icon(v === 'group' ? 'users' : 'lock')}${esc(W.visLabel(v))}</span></label>`).join('')}</span>
        <button type="submit" class="btn primary">${icon('plus')}<span>${th('wiki.rumor.add')}</span></button></div></form>` : '';
    if (q.loading) return head + W.subnav(ctx, 'rumeurs') + form + W.skelCards(3);
    if (q.error) return head + W.subnav(ctx, 'rumeurs') + form + W.errHtml(ctx, q.error, rumorKey(ctx));
    const all = (q.data?.items || []).filter((e) => e.visibility === 'group' || e.mine);
    const st = ctx.ui.st || 'all';
    const sort = ctx.ui.sort || 'votes';
    let list = all.filter((e) => (st === 'all' || rumorStatus(e) === st) && (!ctx.ui.only || e.type === ctx.ui.only));
    const shown = list.slice(0, MAX_DETAILS);
    const det = new Map(shown.map((e) => [e.id, ctx.use(ctx.path(`/entries/${e.id}`)).data]));
    if (sort === 'votes') list = sortByVotes(shown, (e) => det.get(e.id)?.votes);
    else list = shown.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const counts = Object.fromEntries(STATUS.map((s) => [s, all.filter((e) => rumorStatus(e) === s).length]));
    const tools = `<div class="wk-filters" data-key="tools">
        <span class="seg sm" role="radiogroup" aria-label="${th('wiki.f.status')}">${['all', ...STATUS].map((s) => `<label><input type="radio" name="wkst" value="${s}" data-a="wk-r-st"${s === st ? ' checked' : ''}><span>${th(s === 'all' ? 'wiki.all' : 'wiki.rumor.statusPl.' + s)}${s !== 'all' ? ` <b class="num">${counts[s]}</b>` : ''}</span></label>`).join('')}</span>
        <label class="wk-sel"><span>${th('wiki.f.type')}</span><select data-a="wk-r-only"><option value="">${th('wiki.all')}</option>${['rumor', 'theory'].map((k) => `<option value="${k}"${ctx.ui.only === k ? ' selected' : ''}>${th('wiki.types.' + k)}</option>`).join('')}</select></label>
        <label class="wk-sel"><span>${th('wiki.sort')}</span><select data-a="wk-r-sort"><option value="votes"${sort === 'votes' ? ' selected' : ''}>${th('wiki.sort.votes')}</option><option value="recent"${sort === 'recent' ? ' selected' : ''}>${th('wiki.sort.created')}</option></select></label></div>`;
    const open = ctx.ui.open || {};
    const body = !all.length ? W.emptyHtml(ctx, t('wiki.rumor.empty'), '', t('wiki.rumor.empty.ex'))
      : !list.length ? `<p class="muted center" data-key="none">${th('wiki.empty.filtered')}</p>`
        : `<div class="wk-rumors" data-key="list">${list.map((e) => card(ctx, e, det.get(e.id), !!open[e.id])).join('')}</div>`;
    return `${head}${W.subnav(ctx, 'rumeurs')}${form}${tools}${body}`;
  },
  actions: {
    ...W.SHARED_ACTIONS,
    'wk-r-kind': (el, ctx) => ctx.set({ kind: el.value }),
    'wk-r-st': (el, ctx) => ctx.set({ st: el.value }),
    'wk-r-only': (el, ctx) => ctx.set({ only: el.value }),
    'wk-r-sort': (el, ctx) => ctx.set({ sort: el.value }),
    'wk-r-comments': (el, ctx) => { const open = { ...(ctx.ui.open || {}) }; open[el.dataset.id] = !open[el.dataset.id]; ctx.set({ open }); },
    'wk-r-status': async (el, ctx) => {
      if (!peutTrancher(ctx)) return;
      const e = (ctx.store.get(rumorKey(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (!e) return;
      const prev = rumorStatus(e), next = el.dataset.v;
      const res = await W.mutateData(ctx, e, (d) => ({ ...d, status: next, decidedAt: new Date().toISOString() }));
      ctx.toast(ctx.t('wiki.rumor.decided', { title: e.title, status: ctx.t('wiki.rumor.status.' + next) }), { type: 'ok' });
      ctx.pushUndo(ctx.t('wiki.rumor.undo'), () => W.mutateData(ctx, res, (d) => ({ ...d, status: prev })));
    },
  },
  forms: {
    'wk-r-add': async (form, ctx, values) => {
      const title = String(values.title || '').trim();
      if (!title) { form.querySelector('[name="title"]')?.focus(); return; }
      const type = values.type === 'theory' ? 'theory' : 'rumor';
      const visibility = values.visibility === 'private' ? 'private' : 'group';
      if (visibility === 'group' && !(await W.confirmGroup(ctx))) return;
      const data = { status: 'open' };
      if (String(values.source || '').trim()) data.source = String(values.source).trim();
      form.querySelector('[name="title"]').value = '';
      form.querySelector('[name="source"]').value = '';
      await W.createEntry(ctx, { type, title, body: '', data, visibility });
      ctx.toast(ctx.t('wiki.rumor.added'), { type: 'ok' });
      ctx.play('ok');
      form.querySelector('[name="title"]')?.focus();
    },
    'wk-r-comment': async (form, ctx, values) => {
      const body = String(values.body || '').trim();
      if (!body) return;
      form.reset();
      await ctx.api.post(ctx.path(`/entries/${form.dataset.id}/comments`), { body }, { label: 'wiki' });
      W.afterWrite(ctx);
    },
  },
};

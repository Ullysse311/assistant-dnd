/* Mur des citations (type « quote » : texte, auteur, session) : ajout en cinq secondes (Entrée valide),
   votes, tri par votes ou par date, une citation au hasard mise en avant, mise en page « mur ». */
import { rand } from '../core/util.js';
import * as W from './_wiki.js';
import { sortByVotes, titleFrom } from './_wikilib.js';

export const quoteKey = (ctx) => ctx.path('/entries?type=quote&limit=200&full=1');
const sessKey = (ctx) => ctx.path('/entries?type=session&limit=100');
const MAX_DETAILS = 80;
export const quoteText = (e) => String(e?.body || e?.title || '').trim();

function quoteCard(ctx, e, det, { featured = false } = {}) {
  const { th, esc, icon } = ctx;
  const d = e.data || {};
  const sid = e.sessionId || d.sessionId;
  return `<figure class="wk-quote${featured ? ' featured' : ''}" data-key="${featured ? 'feat-' : 'q-'}${esc(e.id)}">
    <span class="wk-qmark" aria-hidden="true">${icon('wkQuote')}</span>
    <blockquote><p>${esc(quoteText(e))}</p></blockquote>
    <figcaption><span class="wk-qauthor">— ${esc(d.author || th('wiki.quote.anon'))}</span>${sid ? ` <a class="small" href="${esc(W.entryHref(ctx, sid))}">${th('wiki.quote.session')}</a>` : ''}</figcaption>
    <div class="wk-qfoot"><span class="small muted">${th('wiki.quote.addedBy', { name: e.ownerName || '?' })}</span>${e.visibility === 'group' ? (det ? W.voteHtml(ctx, e, det.votes, { down: false }) : '') : W.visChip(ctx, e)}
      <a class="iconbtn sm" href="${esc(W.entryHref(ctx, e.id))}" aria-label="${th('wiki.quote.open')}">${icon('chev')}</a></div>
  </figure>`;
}

export const lazy = { id: 'citations', title: 'nav.citations', icon: 'wkQuote', nav: true, order: 42 };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon, t } = ctx;
    const q = ctx.use(quoteKey(ctx));
    const sessions = ctx.use(sessKey(ctx)).data?.items || [];
    const chars = W.useChars(ctx);
    const can = W.canCreate(ctx);
    const head = `<header class="view-h" data-key="head"><div><h1>${th('nav.citations')}</h1><p>${th('wiki.quote.intro')}</p></div></header>`;
    const live = sessions.find((s) => s.data?.status === 'live');
    const authors = [...new Set([...chars.map((c) => c.name), ...W.players(ctx).map((m) => m.displayName || m.username), ...(q.data?.items || []).map((x) => x.data?.author).filter(Boolean)])];
    const form = can ? `<form class="card wk-qadd" data-form="wk-quote-add" data-key="add" aria-labelledby="wk-qa-h"><h2 class="wk-h2" id="wk-qa-h">${icon('plus')}${th('wiki.quote.new')}</h2>
        <label class="sr" for="wk-qa-t">${th('wiki.quote.text')}</label><textarea id="wk-qa-t" name="text" rows="2" maxlength="1000" placeholder="${th('wiki.quote.placeholder')}" required data-keep="1" data-keys="wk-quote" class="wk-big"></textarea>
        <div class="wk-raddrow"><label class="grow"><span class="sr">${th('wiki.quote.author')}</span><input name="author" type="text" list="wk-authors" maxlength="120" placeholder="${th('wiki.quote.authorPh')}" data-keep="1" autocomplete="off"></label>
          <datalist id="wk-authors">${authors.map((a) => `<option value="${esc(a)}"></option>`).join('')}</datalist>
          <label class="wk-sel"><span class="sr">${th('wiki.quote.session')}</span><select name="session"><option value="">${th('wiki.quote.noSession')}</option>${sessions.slice(0, 30).map((s) => `<option value="${esc(s.id)}"${live?.id === s.id ? ' selected' : ''}>${esc(s.title)}</option>`).join('')}</select></label>
          <span class="seg sm" role="radiogroup" aria-label="${th('wiki.vis.who')}">${['group', 'private'].map((v) => `<label><input type="radio" name="visibility" value="${v}"${v === 'group' ? ' checked' : ''}><span>${icon(v === 'group' ? 'users' : 'lock')}${esc(W.visLabel(v))}</span></label>`).join('')}</span>
          <button type="submit" class="btn primary">${icon('plus')}<span>${th('wiki.quote.add')}</span></button></div></form>` : '';
    if (q.loading) return head + W.subnav(ctx, 'citations') + form + W.skelCards(3);
    if (q.error) return head + W.subnav(ctx, 'citations') + form + W.errHtml(ctx, q.error, quoteKey(ctx));
    const all = (q.data?.items || []).filter((e) => e.visibility === 'group' || e.mine);
    if (!all.length) return head + W.subnav(ctx, 'citations') + form + W.emptyHtml(ctx, t('wiki.quote.empty'), '', t('wiki.quote.empty.ex'));
    const sort = ctx.ui.sort || 'votes';
    const shown = all.slice(0, MAX_DETAILS);
    const det = new Map(shown.map((e) => [e.id, ctx.use(ctx.path(`/entries/${e.id}`)).data]));
    const list = sort === 'votes' ? sortByVotes(shown, (e) => det.get(e.id)?.votes) : shown.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const feat = all.find((e) => e.id === ctx.ui.featured);
    const tools = `<div class="row between wk-filters" data-key="tools"><span class="seg sm" role="radiogroup" aria-label="${th('wiki.sort')}">${[['votes', 'wiki.sort.votes'], ['recent', 'wiki.sort.created']].map(([v, k]) => `<label><input type="radio" name="wkqs" value="${v}" data-a="wk-quote-sort"${v === sort ? ' checked' : ''}><span>${th(k)}</span></label>`).join('')}</span>
      <button type="button" class="btn sm" data-a="wk-quote-random">${icon('dice')}<span>${th('wiki.quote.random')}</span></button></div>`;
    return `${head}${W.subnav(ctx, 'citations')}${form}${tools}${feat ? `<div class="wk-featured" data-key="featured" aria-live="polite">${quoteCard(ctx, feat, det.get(feat.id), { featured: true })}</div>` : ''}<div class="wk-wall" data-key="wall">${list.map((e) => quoteCard(ctx, e, det.get(e.id))).join('')}</div>`;
  },
  keys: {
    /** Dans le texte de la citation : Entrée ajoute (Maj+Entrée : nouvelle ligne). */
    'wk-quote': (ev, el) => {
      if (ev.key === 'Enter' && !ev.shiftKey) { el.form?.requestSubmit(); return true; }
      return false;
    },
  },
  actions: {
    ...W.SHARED_ACTIONS,
    'wk-quote-sort': (el, ctx) => ctx.set({ sort: el.value }),
    'wk-quote-random': (el, ctx) => {
      const all = (ctx.store.get(quoteKey(ctx))?.items || []).filter((e) => e.visibility === 'group' || e.mine);
      if (!all.length) return;
      let pick = all[rand(all.length) - 1];
      if (all.length > 1 && pick.id === ctx.ui.featured) pick = all[(all.indexOf(pick) + 1) % all.length];
      ctx.set({ featured: pick.id });
      ctx.play('dice');
    },
  },
  forms: {
    'wk-quote-add': async (form, ctx, values) => {
      const text = String(values.text || '').trim();
      if (!text) { form.querySelector('[name="text"]')?.focus(); return; }
      const visibility = values.visibility === 'private' ? 'private' : 'group';
      if (visibility === 'group' && !(await W.confirmGroup(ctx))) return;
      const data = {};
      if (String(values.author || '').trim()) data.author = String(values.author).trim().slice(0, 120);
      if (values.session) data.sessionId = values.session;
      form.querySelector('[name="text"]').value = '';
      form.querySelector('[name="author"]').value = '';
      await W.createEntry(ctx, { type: 'quote', title: titleFrom(text, 280), body: text, data, sessionId: values.session || null, visibility });
      ctx.toast(ctx.t('wiki.quote.added'), { type: 'ok' });
      ctx.play('ok');
      form.querySelector('[name="text"]')?.focus();
    },
  },
};

/* Module « Citation » : une citation du mur au hasard (la même toute la journée), et « Une autre ». */
import { hash, rand } from '../core/util.js';
import * as W from '../views/_wiki.js';
import { quoteKey, quoteText } from '../views/citations.js';
import { dayKey } from '../views/_wikilib.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'citations', title: 'wiki.w.quote.title', desc: 'wiki.w.quote.desc', icon: 'wkQuote', sizes: ['s', 'm', 'l'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const tools = W.hasView('citations') ? `<a class="btn ghost sm" href="${esc(W.viewHref(ctx, 'citations'))}">${th('wiki.w.seeAll')}${icon('chev')}</a>` : '';
    const q = ctx.use(quoteKey(ctx));
    if (q.loading) return { tools, body: W.skel(2) };
    if (q.error) return { tools, body: `<p class="wd-err">${esc(q.error.message)}</p>` };
    const all = (q.data?.items || []).filter((e) => e.visibility === 'group');
    if (!all.length) return { tools, body: `<div class="empty"><p>${th('wiki.quote.empty')}</p></div>` };
    const k = `cit:${ctx.wid}`;
    const picked = all.find((e) => e.id === ctx.ui[k]) || all[hash(dayKey(new Date().toISOString()) + ctx.wid) % all.length];
    return {
      tools,
      body: `<figure class="wk-quote wk-wquote${ctx.size === 'l' ? ' featured' : ''}"><span class="wk-qmark" aria-hidden="true">${icon('wkQuote')}</span><blockquote><p>${esc(quoteText(picked))}</p></blockquote>
        <figcaption><span class="wk-qauthor">— ${esc(picked.data?.author || ctx.t('wiki.quote.anon'))}</span></figcaption></figure>
        ${all.length > 1 ? `<div class="row end"><button type="button" class="btn ghost sm" data-a="wk-wquote-next">${icon('dice')}<span>${th('wiki.quote.another')}</span></button></div>` : ''}`,
    };
  },
  actions: {
    'wk-wquote-next': (el, ctx) => {
      const all = (ctx.store.get(quoteKey(ctx))?.items || []).filter((e) => e.visibility === 'group');
      if (all.length < 2) return;
      const k = `cit:${ctx.wid}`;
      let pick = all[rand(all.length) - 1];
      if (pick.id === ctx.ui[k]) pick = all[(all.indexOf(pick) + 1) % all.length];
      ctx.ui[k] = pick.id;
      ctx.play('dice');
      ctx.render();
    },
  },
};

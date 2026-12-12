/* Module « PNJ récents » : les personnages non joueurs publiés ou complétés dernièrement dans la base commune. */
import * as W from '../views/_wiki.js';
const { attitudeLabel } = W;

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'pnj', title: 'wiki.w.pnj.title', desc: 'wiki.w.pnj.desc', icon: 'user', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const tools = W.hasView('wiki') ? `<a class="btn ghost sm" href="${esc(W.viewHref(ctx, 'wiki', { type: 'npc' }))}">${th('wiki.w.seeAll')}${icon('chev')}</a>` : '';
    const q = ctx.use(ctx.path('/entries?type=npc&visibility=group&limit=12'));
    if (q.loading) return { tools, body: W.skel(3) };
    if (q.error) return { tools, body: `<p class="wd-err">${esc(q.error.message)}</p>` };
    const max = ctx.size === 's' ? 3 : ctx.size === 'l' ? 10 : 5;
    const list = (q.data?.items || []).slice(0, max);
    if (!list.length) return { tools, body: `<div class="empty"><p>${th('wiki.w.pnj.none')}</p></div>` };
    return {
      tools,
      body: `<ul class="list wk-wlist">${list.map((e) => {
        const d = e.data || {};
        const sub = [d.role, d.alive === false ? ctx.t('wiki.f.dead') : d.attitude ? attitudeLabel(ctx, d.attitude) : ''].filter(Boolean).join(' · ') || e.excerpt || '';
        return `<li data-key="${esc(e.id)}"><a class="li-link wk-wl" href="${esc(W.entryHref(ctx, e.id))}">${W.portraitHtml(ctx, e, 'sm')}<span class="grow"><span class="t">${esc(e.title)}</span><span class="s">${esc(sub)}</span></span></a><span class="small muted wk-wtime">${esc(ctx.fmtRel(e.updatedAt))}</span></li>`;
      }).join('')}</ul>`,
    };
  },
};

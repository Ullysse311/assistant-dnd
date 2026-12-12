/* Module « Quoi de neuf » : les dernières lignes du fil d'activité et le nombre de nouveautés depuis ma dernière visite. */
import * as W from '../views/_wiki.js';
import { actItem, lastVisit } from '../views/activite.js';
import { groupRepeats } from '../views/_wikilib.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'activite', title: 'wiki.w.act.title', desc: 'wiki.w.act.desc', icon: 'wkPulse', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const tools = W.hasView('activite') ? `<a class="btn ghost sm" href="${esc(W.viewHref(ctx, 'activite'))}">${th('wiki.w.seeAll')}${icon('chev')}</a>` : '';
    const q = ctx.use(ctx.path('/activity?limit=20'));
    if (q.loading) return { tools, body: W.skel(3) };
    if (q.error) return { tools, body: `<p class="small muted">${th('wiki.w.act.unavailable')}</p>` };
    const items = q.data?.items || [];
    const since = lastVisit(ctx);
    const n = since ? items.filter((a) => Date.parse(a.createdAt) > Date.parse(since)).length : 0;
    const badge = n ? `<p class="wk-wnew">${icon('star')} ${th('wiki.act.newSince', { n, when: ctx.fmtRel(since) })}</p>` : '';
    if (!items.length) return { tools, body: `<div class="empty"><p>${th('wiki.act.empty')}</p></div>` };
    const max = ctx.size === 's' ? 3 : ctx.size === 'l' ? 10 : 5;
    return { tools, body: `${badge}<ul class="wk-actlist compact">${groupRepeats(items).slice(0, max).map((a) => actItem(ctx, a, { compact: true })).join('')}</ul>` };
  },
};

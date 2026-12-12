/* Module « Rumeurs » : les rumeurs et théories encore ouvertes (et les derniers verdicts du MJ). */
import * as W from '../views/_wiki.js';
import { rumorKey, rumorStatus } from '../views/rumeurs.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'rumeurs', title: 'wiki.w.rumor.title', desc: 'wiki.w.rumor.desc', icon: 'chat', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const tools = W.hasView('rumeurs') ? `<a class="btn ghost sm" href="${esc(W.viewHref(ctx, 'rumeurs'))}">${th('wiki.w.seeAll')}${icon('chev')}</a>` : '';
    const q = ctx.use(rumorKey(ctx));
    if (q.loading) return { tools, body: W.skel(3) };
    if (q.error) return { tools, body: `<p class="wd-err">${esc(q.error.message)}</p>` };
    const all = (q.data?.items || []).filter((e) => e.visibility === 'group' || e.mine);
    const open = all.filter((e) => rumorStatus(e) === 'open');
    const decided = all.filter((e) => rumorStatus(e) !== 'open').sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    if (!all.length) return { tools, body: `<div class="empty"><p>${th('wiki.rumor.empty')}</p></div>` };
    const max = ctx.size === 's' ? 3 : ctx.size === 'l' ? 8 : 5;
    const li = (e) => { const st = rumorStatus(e); return `<li data-key="${esc(e.id)}"><a class="li-link" href="${esc(W.entryHref(ctx, e.id))}"><span class="t">${esc(e.title)}</span><span class="s">${th('wiki.type.' + e.type)} · ${th('wiki.by', { name: e.ownerName || '?' })}</span></a><span class="pill${st === 'confirmed' ? ' ok' : st === 'debunked' ? ' bad' : ''}">${th('wiki.rumor.status.' + st)}</span></li>`; };
    const list = [...open.slice(0, max), ...(ctx.size !== 's' ? decided.slice(0, 2) : [])];
    return { tools, body: `<ul class="list">${list.map(li).join('')}</ul>` };
  },
};

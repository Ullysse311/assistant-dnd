/* Module « Chronologie » : « Précédemment… » (résumé de la dernière session) et les dernières sessions. */
import * as W from '../views/_wiki.js';
import { sessKey, sessionsOf, lastRecap, recapLu, gameDateText } from '../views/chronologie.js';
import { titreLu, attrLangue } from '../views/_trad.js'; // 4.2 (contenu-bilingue) : résumés traduits
import { sessionDate } from '../views/_wikilib.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'chronologie', title: 'wiki.w.chrono.title', desc: 'wiki.w.chrono.desc', icon: 'calendar', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const tools = W.hasView('chronologie') ? `<a class="btn ghost sm" href="${esc(W.viewHref(ctx, 'chronologie'))}">${th('wiki.w.seeAll')}${icon('chev')}</a>` : '';
    const q = ctx.use(sessKey(ctx));
    if (q.loading) return { tools, body: W.skel(3) };
    if (q.error) return { tools, body: `<p class="wd-err">${esc(q.error.message)}</p>` };
    const sessions = sessionsOf(q.data?.items);
    if (!sessions.length) return { tools, body: `<div class="empty"><p>${th('wiki.chrono.empty')}</p></div>` };
    const prev = lastRecap(sessions);
    const recap = prev ? `<div class="wk-wprev"><p class="small"><b>${th('wiki.chrono.previously')}</b> <a href="${esc(W.entryHref(ctx, prev.id))}"${attrLangue(ctx, prev)}>${esc(titreLu(ctx, prev))}</a></p><div class="prose wk-clamp${ctx.size === 'l' ? ' long' : ''}"${attrLangue(ctx, prev)}>${ctx.md(recapLu(ctx, prev))}</div></div>` : '';
    if (ctx.size === 's') return { tools, body: recap || `<p class="small muted">${th('wiki.chrono.noRecap')}</p>` };
    const recent = [...sessions].reverse().slice(0, ctx.size === 'l' ? 6 : 3);
    const list = `<ul class="list">${recent.map((s) => {
      const d = sessionDate(s);
      const gd = gameDateText(ctx, s.data?.gameDate);
      return `<li data-key="${esc(s.id)}"><a class="li-link" href="${esc(W.entryHref(ctx, s.id))}"><span class="t"${attrLangue(ctx, s)}>${esc(titreLu(ctx, s))}</span><span class="s">${d ? esc(ctx.fmtDate(d, 'medium')) : ''}${gd ? ` · ${esc(gd)}` : ''}</span></a>${s.data?.status === 'live' ? `<span class="pill ok">${th('wiki.chrono.live')}</span>` : ''}</li>`;
    }).join('')}</ul>`;
    return { tools, body: recap + list };
  },
};

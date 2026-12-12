/* Module « Journal de campagne » : les dernières publications du groupe et le fil de la dernière session. */
import * as W from '../views/_wiki.js';

const SKIP = new Set(['event', 'relation', 'debt', 'stash', 'collection_item', 'pin', 'reminder', 'counter', 'table', 'list', 'shop', 'clock', 'downtime', 'trap', 'poll', 'follower']);

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'journal', title: 'wiki.w.journal.title', desc: 'wiki.w.journal.desc', icon: 'scroll', sizes: ['m', 'l'], size: 'l' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const tools = W.hasView('wiki') ? `<a class="btn ghost sm" href="${esc(W.viewHref(ctx, W.hasView('activite') ? 'activite' : 'wiki'))}">${th('wiki.w.seeAll')}${icon('chev')}</a>` : '';
    const pubs = ctx.use(ctx.path('/entries?visibility=group&limit=30&sort=updated'));
    const sess = ctx.use(ctx.path('/entries?type=session&limit=5&full=1'));
    if (pubs.loading) return { tools, body: W.skel(4) };
    if (pubs.error) return { tools, body: `<p class="wd-err">${esc(pubs.error.message)}</p>` };
    const max = ctx.size === 'l' ? 8 : 5;
    const list = (pubs.data?.items || []).filter((e) => !SKIP.has(e.type)).slice(0, max);
    const pubsHtml = list.length ? `<ul class="list wk-wlist">${list.map((e) => `<li data-key="p-${esc(e.id)}"><a class="li-link wk-wl" href="${esc(W.entryHref(ctx, e.id))}"><span class="wk-portrait wk-noimg sm" aria-hidden="true">${icon(W.typeIcon(e.type))}</span><span class="grow"><span class="t">${esc(e.title)}</span><span class="s">${esc(W.typeLabel(e.type))} · ${th('wiki.by', { name: e.ownerName || '?' })}</span></span></a><span class="small muted wk-wtime">${esc(ctx.fmtRel(e.updatedAt))}</span></li>`).join('')}</ul>`
      : `<p class="small muted">${th('wiki.w.journal.none')}</p>`;
    // fil de la dernière session (la session en cours d'abord)
    const sessions = (sess.data?.items || []).filter((s) => s.type === 'session');
    const last = sessions.find((s) => s.data?.status === 'live') || sessions[0];
    let feedHtml = '';
    if (last) {
      const f = ctx.use(ctx.path(`/sessions/${last.id}/feed`));
      const items = (f.data?.items || []).filter((x) => x.id !== last.id).slice(-(ctx.size === 'l' ? 6 : 3));
      if (f.loading) feedHtml = W.skel(2);
      else if (!f.error) {
        feedHtml = `<h3 class="wk-h3">${icon('clock')} ${th('wiki.w.journal.feed', { title: last.title })}${last.data?.status === 'live' ? ` <span class="pill ok">${th('wiki.chrono.live')}</span>` : ''}</h3>
          ${items.length ? `<ol class="wk-wfeed">${items.map((x) => `<li data-key="f-${esc(x.id)}"><span class="prose">${ctx.md(x.body || x.title)}</span><small class="muted"> — ${esc(x.ownerName || '?')}</small></li>`).join('')}</ol>` : `<p class="small muted">${th('wiki.chrono.feedEmpty')}</p>`}`;
      }
    }
    return { tools, body: `<h3 class="wk-h3">${icon('users')} ${th('wiki.w.journal.pubs')}</h3>${pubsHtml}${feedHtml}` };
  },
};

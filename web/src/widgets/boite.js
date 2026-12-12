/* Module « Au MJ » : côté MJ, les questions non lues ; côté joueur, mes dernières questions et un bouton pour écrire. */
import { isGm, canCreate, skelLines } from '../views/_mj.js';
import { boxState, qOpen, qUnread } from '../views/_mj-flows.js';
import { esc } from '../core/util.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'boite', title: 'mj.w.boite.title', desc: 'mj.w.boite.desc', icon: 'mjInbox', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    const gm = isGm(ctx);
    const q = ctx.use(ctx.path(gm ? '/entries?type=question&limit=100&full=1' : '/entries?type=question&owner=me&limit=50&full=1'));
    const to = (params) => esc(ctx.href({ cid: ctx.cid, view: 'boite', params }));
    if (q.loading) return skelLines(3);
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const max = ctx.size === 's' ? 2 : ctx.size === 'l' ? 6 : 4;
    if (gm) {
      const st = boxState(ctx);
      const open = (q.data?.items || []).filter((e) => !e.mine && qOpen(ctx, e, st));
      const unread = open.filter((e) => qUnread(ctx, e, st));
      return { tools: `<span class="row nowrap">${unread.length ? `<span class="pill brand">${th('mj.box.unreadN', { n: unread.length })}</span>` : ''}<a class="btn sm ghost" href="${to({})}">${th('mj.open')}${icon('chev')}</a></span>`,
        body: open.length ? `<ul class="list">${open.slice(0, max).map((e) => `<li data-key="${esc(e.id)}"><a class="li-link" href="${to({ q: e.id })}"><span class="t">${qUnread(ctx, e, st) ? '<span class="mj-dot" aria-hidden="true"></span>' : ''}${esc(e.title)}</span><span class="s">${esc(e.ownerName)} · ${esc(ctx.fmtRel(e.createdAt))}</span></a></li>`).join('')}</ul>`
          : `<p class="muted small">${th('mj.box.gmEmpty')}</p>` };
    }
    const items = (q.data?.items || []).slice(0, max);
    return `${canCreate(ctx) ? `<a class="btn primary block" href="${to({ new: '1' })}">${icon('send')}<span>${th('mj.box.write')}</span></a>` : ''}
      ${items.length ? `<ul class="list">${items.map((e) => `<li data-key="${esc(e.id)}"><a class="li-link" href="${to({ q: e.id })}"><span class="t">${esc(e.title)}</span><span class="s">${esc(ctx.fmtRel(e.createdAt))}</span></a><span class="pill${e.data?.resolved ? '' : ' line'}">${th(e.data?.resolved ? 'mj.box.status.resolved' : e.visibility === 'private' ? 'mj.box.status.draft' : 'mj.box.status.pending')}</span></li>`).join('')}</ul>` : `<p class="muted small">${th('mj.box.mineEmpty')}</p>`}`;
  },
};

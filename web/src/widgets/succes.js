/* Module « Succès » : obtenus sur le total, et les prochains en vue. */
import { skelLines } from '../views/_mj.js';
import { achKey, achCard } from '../views/succes.js';
import { esc } from '../core/util.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'succes', title: 'mj.w.succes.title', desc: 'mj.w.succes.desc', icon: 'mjTrophy', sizes: ['s', 'm', 'l'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    const q = ctx.use(achKey(ctx));
    if (q.loading) return skelLines(2);
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const items = q.data?.items || [];
    const earned = items.filter((a) => a.earned);
    const next = items.filter((a) => !a.earned && a.progress).sort((a, b) => (b.progress.value / b.progress.max) - (a.progress.value / a.progress.max)).slice(0, ctx.size === 'l' ? 4 : ctx.size === 's' ? 1 : 2);
    const link = `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'succes' }))}">${th('mj.open')}${icon('chev')}</a>`;
    return { tools: link, body: `<p><span class="pill brand">${th('mj.ach.summary', { n: earned.length, total: items.length })}</span></p><ul class="mj-achs">${next.map((a) => achCard(ctx, a, { small: true })).join('')}</ul>` };
  },
};

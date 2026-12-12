/* Module « Panthéon » : les héros tombés ou retirés, et la dernière épitaphe. */
import { skelLines } from '../views/_mj.js';
import { esc } from '../core/util.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'pantheon', title: 'mj.w.pantheon.title', desc: 'mj.w.pantheon.desc', icon: 'mjTomb', sizes: ['s', 'm'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    const q = ctx.use(ctx.path('/pantheon'));
    if (q.loading) return skelLines(2);
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const items = q.data?.items || [];
    const link = `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'pantheon' }))}">${th('mj.open')}${icon('chev')}</a>`;
    if (!items.length) return { tools: link, body: `<p class="muted small">${th('mj.pan.empty')}</p>` };
    const last = items[0];
    return { tools: link, body: `<p class="small">${th('mj.pan.count', { n: items.length })}</p><p><b>${esc(last.name)}</b> <span class="small muted">${th(last.status === 'dead' ? 'mj.pan.fell' : 'mj.pan.retired')}</span></p>${last.epitaph ? `<blockquote class="mj-epitaph small">${esc(last.epitaph)}</blockquote>` : ''}` };
  },
};

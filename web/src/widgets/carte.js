/* Module « Carte » : aperçu de la carte (repères visibles) et lien vers la carte collaborative. */
import { skelLines, assetUrl } from '../views/_mj.js';
import { esc } from '../core/util.js';

export default {
  id: 'carte', title: 'mj.w.carte.title', desc: 'mj.w.carte.desc', icon: 'map', sizes: ['s', 'm', 'l'], size: 'm',
  render(ctx) {
    const { th, icon } = ctx;
    const q = ctx.use(ctx.path('/entries?type=map&limit=50&full=1'));
    if (q.loading) return skelLines(3);
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const map = (q.data?.items || []).find((m) => m.visibility === 'group') || (q.data?.items || [])[0];
    const link = `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'carte' }))}">${th('mj.open')}${icon('chev')}</a>`;
    if (!map) return { tools: link, body: `<p class="muted small">${th('mj.map.empty')}</p>` };
    const pins = ctx.use(ctx.path(`/entries?type=pin&parent=${encodeURIComponent(map.id)}&limit=500&full=1`)).data?.items || [];
    const shown = pins.filter((p) => p.visibility === 'group' && !(Array.isArray(p.data?.path) && p.data.path.length > 1));
    const W = Number(map.data?.width) || 4, H = Number(map.data?.height) || 3;
    return { tools: link, body: `<a class="mj-wmap" href="${esc(ctx.href({ cid: ctx.cid, view: 'carte', id: map.id }))}" style="aspect-ratio:${W} / ${H}" aria-label="${th('mj.map.stageLabel', { title: map.title })}">
      ${map.data?.image ? `<img src="${esc(assetUrl(ctx, map.data.image))}" alt="" loading="lazy">` : ''}${shown.map((p) => `<i class="mj-wpin" style="left:${(p.data.x * 100).toFixed(2)}%;top:${(p.data.y * 100).toFixed(2)}%" aria-hidden="true"></i>`).join('')}</a>
      <p class="small"><b>${esc(map.title)}</b> · ${th('mj.map.pinsShown', { n: shown.length })}</p>` };
  },
};

/* Module « Documents révélés » : les derniers documents du MJ (vignettes) ; le MJ voit aussi ce qui est prêt. */
import { isGm, skelLines, assetUrl, viewer, byline } from '../views/_mj.js';
import { esc } from '../core/util.js';

const pubKey = (ctx) => ctx.path('/entries?type=handout&visibility=group&limit=100&full=1');
// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'documents', title: 'mj.w.documents.title', desc: 'mj.w.documents.desc', icon: 'mjLetter', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    const q = ctx.use(pubKey(ctx));
    const ready = isGm(ctx) ? (ctx.use(ctx.path('/entries?type=handout&owner=me&visibility=gm&limit=100&full=1')).data?.items || []).length : 0;
    if (q.loading) return skelLines(2);
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const max = ctx.size === 's' ? 2 : ctx.size === 'l' ? 8 : 4;
    const items = (q.data?.items || []).slice(0, max);
    const link = `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'documents' }))}">${th('mj.open')}${icon('chev')}</a>`;
    return { tools: link, body: `${ready ? `<p class="small"><span class="pill warn">${th('mj.doc.readyN', { n: ready })}</span></p>` : ''}
      ${items.length ? `<ul class="mj-wdocs">${items.map((e) => `<li data-key="${esc(e.id)}"><button type="button" class="mj-wdoc" data-a="wdoc-open" data-id="${esc(e.id)}">${e.data?.assetId && /^image\//.test(e.data?.mime || '') ? `<img src="${esc(assetUrl(ctx, e.data.assetId))}" alt="" loading="lazy" decoding="async">` : `<span class="mj-thumb-ic">${icon(e.data?.mime === 'application/pdf' ? 'mjFile' : 'mjLetter')}</span>`}<span><b>${esc(e.title)}</b><small>${esc(ctx.fmtRel(e.revealedAt || e.createdAt))}</small></span></button></li>`).join('')}</ul>` : `<p class="muted small">${th(isGm(ctx) ? 'mj.doc.noneRevealedGm' : 'mj.doc.noneRevealed')}</p>`}` };
  },
  actions: {
    'wdoc-open': (el, ctx) => {
      const e = (ctx.store.get(pubKey(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (e) viewer(ctx, { title: e.title, body: e.body, url: e.data?.assetId ? assetUrl(ctx, e.data.assetId) : '', mime: e.data?.mime || '', by: byline(ctx, e, { verb: 'revealed' }) });
    },
  },
};

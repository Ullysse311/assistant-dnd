/* Module « Préparation » (MJ) : la liste de la prochaine session (cocher d'un geste), documents prêts, rencontres prêtes. */
import { isGm, skelLines } from '../views/_mj.js';
import { checklistKey, checklistHtml, checklistToggle, checklistAdd } from '../views/_mj-flows.js';
import { esc } from '../core/util.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'prep', title: 'mj.w.prep.title', desc: 'mj.w.prep.desc', icon: 'scroll', sizes: ['s', 'm', 'l'], size: 'm', roles: ['gm'] };
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    if (!isGm(ctx)) return `<p class="muted small">${th('mj.gmOnly')}</p>`;
    const ck = ctx.use(checklistKey(ctx));
    const docs = (ctx.use(ctx.path('/entries?type=handout&owner=me&visibility=gm&limit=50')).data?.items || []).length;
    const encs = (ctx.use(ctx.path('/entries?type=encounter&owner=me&limit=50&full=1')).data?.items || []).filter((e) => e.data?.status !== 'used').length;
    const link = `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'preparation' }))}">${th('mj.open')}${icon('chev')}</a>`;
    if (ck.loading) return { tools: link, body: skelLines(3) };
    return { tools: link, body: `<div class="row"><a class="pill line mj-pill-link" href="${esc(ctx.href({ cid: ctx.cid, view: 'documents' }))}">${icon('mjLetter')}${th('mj.doc.readyN', { n: docs })}</a><a class="pill line mj-pill-link" href="${esc(ctx.href({ cid: ctx.cid, view: 'rencontres' }))}">${icon('mjSwords')}${th('mj.enc.readyN', { n: encs })}</a></div>
      ${checklistHtml(ctx, ck.data?.items?.[0] || null, { compact: true })}
      <form class="row nowrap mj-add" data-form="wprep-add"><label class="sr" for="wprep-${esc(ctx.wid)}">${th('mj.prep.checkAdd')}</label><input id="wprep-${esc(ctx.wid)}" name="text" maxlength="300" placeholder="${th('mj.prep.checkPh')}" data-keep="1" required><button type="submit" class="iconbtn bordered" aria-label="${th('mj.prep.checkAdd')}">${icon('plus')}</button></form>` };
  },
  actions: {
    'mj-check': async (el, ctx) => { const entry = ctx.store.get(checklistKey(ctx))?.items?.[0]; if (entry) await checklistToggle(ctx, entry, el.dataset.id); },
  },
  forms: {
    'wprep-add': async (form, ctx, v) => {
      const text = String(v.text || '').trim();
      if (!text) return;
      await checklistAdd(ctx, ctx.store.get(checklistKey(ctx))?.items?.[0] || null, text);
      form.reset();
    },
  },
};

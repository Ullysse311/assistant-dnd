/* Module « Expéditions » : les prochaines expéditions et l'inscription en un geste. */
import { canCreate, isGm, skelLines, fmtSlot } from '../views/_mj.js';
import { signUp, signOff, isSigned, isFull, signupsOf } from '../views/expeditions.js';
import { esc } from '../core/util.js';

const key = (ctx) => ctx.path('/entries?type=expedition&limit=100&full=1');
// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'expeditions', title: 'mj.w.expeditions.title', desc: 'mj.w.expeditions.desc', icon: 'mjCompass', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    const q = ctx.use(key(ctx));
    ctx.use(ctx.path('/characters'));
    if (q.loading) return skelLines(3);
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const max = ctx.size === 's' ? 2 : ctx.size === 'l' ? 6 : 3;
    const items = (q.data?.items || []).filter((e) => ['proposed', 'scheduled'].includes(e.data?.status || 'proposed') && e.visibility === 'group')
      .sort((a, b) => String(a.data?.date || '9999').localeCompare(String(b.data?.date || '9999'))).slice(0, max);
    const link = `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'expeditions' }))}">${th('mj.open')}${icon('chev')}</a>`;
    const can = canCreate(ctx) && !isGm(ctx);
    return { tools: link, body: items.length ? `<ul class="list">${items.map((e) => `<li data-key="${esc(e.id)}"><span class="grow"><span class="t">${esc(e.title)}</span><br><span class="s">${e.data?.date ? esc(fmtSlot(ctx, e.data.date, e.data.time)) + ' · ' : ''}${th('mj.exp.places', { n: signupsOf(e).length, max: e.data?.max || '∞' })}${e.data?.status === 'scheduled' ? ` · <b class="ok">${th('mj.exp.confirmed')}</b>` : ''}</span></span>
        ${can ? (isSigned(ctx, e) ? `<button type="button" class="btn sm ghost" data-a="wexp-off" data-id="${esc(e.id)}" aria-label="${th('mj.exp.signoffOf', { title: e.title })}">${icon('x')}<span>${th('mj.exp.signoff')}</span></button>` : `<button type="button" class="btn sm primary" data-a="wexp-on" data-id="${esc(e.id)}"${isFull(e) ? ' disabled' : ''} aria-label="${th('mj.exp.signupOf', { title: e.title })}">${icon('mjHand')}<span>${th(isFull(e) ? 'mj.exp.full' : 'mj.exp.signup')}</span></button>`) : ''}</li>`).join('')}</ul>`
      : `<p class="muted small">${th('mj.exp.none.proposed')}</p>` };
  },
  actions: {
    'wexp-on': async (el, ctx) => { const e = (ctx.store.get(key(ctx))?.items || []).find((x) => x.id === el.dataset.id); if (e) await signUp(ctx, e); },
    'wexp-off': async (el, ctx) => { const e = (ctx.store.get(key(ctx))?.items || []).find((x) => x.id === el.dataset.id); if (e) await signOff(ctx, e); },
  },
};

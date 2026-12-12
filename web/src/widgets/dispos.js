/* Module « Disponibilités » : le sondage ouvert le plus récent, réponse oui / peut-être / non d'un geste. */
import { canCreate, skelLines, fmtSlot } from '../views/_mj.js';
import { answer, slotsOf, tally, bestSlot } from '../views/dispos.js';
import { esc } from '../core/util.js';

const key = (ctx) => ctx.path('/entries?type=calendar&limit=50&full=1');
const ANS = ['yes', 'maybe', 'no'];
const ICON = { yes: 'check', maybe: 'question', no: 'x' };
// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'dispos', title: 'mj.w.dispos.title', desc: 'mj.w.dispos.desc', icon: 'calendar', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    const q = ctx.use(key(ctx));
    if (q.loading) return skelLines(3);
    if (q.error) return `<p class="wd-err">${esc(q.error.message)}</p>`;
    const link = `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'dispos' }))}">${th('mj.open')}${icon('chev')}</a>`;
    const polls = (q.data?.items || []).filter((e) => !Number.isInteger(e.data?.chosen) && e.visibility === 'group');
    const p = polls[0];
    if (!p) return { tools: link, body: `<p class="muted small">${th('mj.dispo.empty')}</p>` };
    const best = bestSlot(p);
    const mine = p.data?.answers?.[ctx.me?.id] || {};
    return { tools: link, body: `<p><b>${esc(p.title)}</b>${polls.length > 1 ? ` <span class="small muted">${th('mj.more', { n: polls.length - 1 })}</span>` : ''}</p>
      <ul class="mj-wslots">${slotsOf(p).map((s, i) => { const t = tally(p, i); return `<li data-key="s-${i}"${i === best ? ' class="best"' : ''}><span class="grow"><b>${esc(fmtSlot(ctx, s.date, s.time))}</b><br><span class="xsmall muted">${icon('check')} ${t.yes} · ${icon('question')} ${t.maybe}</span></span>
        ${canCreate(ctx) ? `<span class="mj-ans compact" role="group" aria-label="${th('mj.dispo.myAnswer', { when: fmtSlot(ctx, s.date, s.time) })}">${ANS.map((v) => `<button type="button" class="iconbtn sm bordered mj-ans-${v}${mine[i] === v ? ' on' : ''}" aria-pressed="${mine[i] === v}" data-a="wdispo-ans" data-id="${esc(p.id)}" data-i="${i}" data-v="${v}" aria-label="${th('mj.dispo.ans.' + v)}" title="${th('mj.dispo.ans.' + v)}">${icon(ICON[v])}</button>`).join('')}</span>` : ''}</li>`; }).join('')}</ul>` };
  },
  actions: {
    'wdispo-ans': async (el, ctx) => {
      const e = (ctx.store.get(key(ctx))?.items || []).find((x) => x.id === el.dataset.id);
      if (!e) return;
      el.parentElement?.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b === el); b.setAttribute('aria-pressed', String(b === el)); });
      await answer(ctx, e, Number(el.dataset.i), el.dataset.v);
    },
  },
};

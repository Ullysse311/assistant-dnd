/* Module « Voyage » (id voyage) : distance + rythme → jours de route et rations ; manger une ration en un geste. */
import { PACES } from '../../../shared/travel.js';
import { travelInput, travelPlan, eatRations } from '../views/voyage.js';
import { findRations } from '../views/_soiree-logic.js';
import * as S from '../views/_soiree.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'voyage', title: 'soiree.w.voyage.title', desc: 'soiree.w.voyage.desc', icon: 'map', sizes: ['s', 'm', 'l'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const inp = travelInput(ctx, { miles: ctx.ui[`wtr:miles:${ctx.wid}`], pace: ctx.ui[`wtr:pace:${ctx.wid}`] });
    const p = travelPlan(inp);
    const c = ctx.character;
    const rations = findRations(c?.sheet);
    const open = `<a class="btn ghost sm" href="${esc(ctx.href({ cid: ctx.cid, view: 'voyage' }))}">${icon('right')}<span>${th('soiree.w.open')}</span></a>`;
    const form = `<div class="row nowrap so-wtr"><label class="sr" for="wtr-${esc(ctx.wid)}">${th('soiree.travel.miles')}</label><input id="wtr-${esc(ctx.wid)}" type="number" inputmode="decimal" min="0" max="100000" step="0.5" value="${esc(inp.miles)}" data-bind="wtr:miles:${esc(ctx.wid)}"><span class="muted">mi</span></div>
      <span class="seg sm" role="radiogroup" aria-label="${th('soiree.travel.pace')}">${Object.keys(PACES).map((k) => `<label><input type="radio" name="wtrp-${esc(ctx.wid)}" value="${k}" data-a="wtr-pace"${k === inp.pace ? ' checked' : ''}><span>${esc(ctx.termText(PACES[k].en, PACES[k].fr))}</span></label>`).join('')}</span>`;
    const res = `<p class="so-wtres" aria-live="polite">${th('soiree.w.voyage.result', { days: p.days, rations: p.rations, n: inp.travelers })}</p>`;
    const eat = c && rations && !S.isGuest(ctx) ? `<button type="button" class="btn sm" data-a="wtr-eat"${Number(rations.qty) < 1 ? ' disabled' : ''}>${icon('bag')}<span>${th('soiree.travel.eatOne')}</span></button><span class="small muted">${th('soiree.travel.left', { n: rations.qty })}</span>` : '';
    return { body: `${form}${res}<div class="row">${eat}</div>`, tools: open };
  },
  actions: {
    'wtr-pace': (el, ctx) => { ctx.ui[`wtr:pace:${ctx.wid}`] = el.value; ctx.render(); },
    'wtr-eat': (el, ctx) => eatRations(ctx, 1),
  },
};

/* Module « Ressources » (id ressources) : ressources de classe et d'espèce en pastilles, réserves en jauge (R8 : pain,
   rations…), dés de vie, repos court et long guidés. */
import { wChar, noChar, loading, resPips, charActions, derive } from '../views/_espace-widgets.js';
import { stockRowHtml } from '../views/_fiche-rendus.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'ressources', title: 'espace.w.ressources.title', desc: 'espace.w.ressources.desc', icon: 'flame', sizes: ['s', 'm', 'l'], size: 'm' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const l = loading(ctx); if (l) return l;
    const c = wChar(ctx);
    if (!c) return noChar(ctx);
    const d = derive(c.sheet);
    const stocks = d.resources.filter((r) => r.kind === 'stock');
    const res = resPips(ctx, { ...d, resources: d.resources.filter((r) => r.kind !== 'stock') }, { max: ctx.size === 's' ? 3 : 99 });
    const st = stocks.slice(0, ctx.size === 's' ? 1 : 99).map((r) => stockRowHtml(ctx, c, r, { compact: true, key: `wst-${r.id}` })).join('');
    const hd = d.hitDice.map((h) => `${h.available}/${h.max} ${h.die}`).join(' · ');
    return `${res || st ? res + st : `<p class="muted small">${th('espace.res.none')}</p>`}
      ${hd ? `<p class="small"><b>${th('w.perso.hitDice')}</b> ${esc(hd)}</p>` : ''}
      ${ctx.size === 's' ? '' : `<div class="row"><button type="button" class="btn sm" data-a="ew-short">${icon('campfire')}<span>${esc(ctx.termText('Short Rest', 'Repos court'))}</span></button><button type="button" class="btn sm" data-a="ew-long">${icon('bed')}<span>${esc(ctx.termText('Long Rest', 'Repos long'))}</span></button></div>`}`;
  },
  actions: { ...charActions },
};

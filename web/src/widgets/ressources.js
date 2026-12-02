/* Module « Ressources » (id ressources) : ressources de classe et d'espèce en pastilles, dés de vie, repos court
   et long guidés. */
import { wChar, noChar, loading, resPips, charActions, derive } from '../views/_espace-widgets.js';

export default {
  id: 'ressources',
  title: 'espace.w.ressources.title',
  desc: 'espace.w.ressources.desc',
  icon: 'flame',
  sizes: ['s', 'm', 'l'],
  size: 'm',
  render(ctx) {
    const { th, esc, icon } = ctx;
    const l = loading(ctx); if (l) return l;
    const c = wChar(ctx);
    if (!c) return noChar(ctx);
    const d = derive(c.sheet);
    const res = resPips(ctx, d, { max: ctx.size === 's' ? 3 : 99 });
    const hd = d.hitDice.map((h) => `${h.available}/${h.max} ${h.die}`).join(' · ');
    return `${res || `<p class="muted small">${th('espace.res.none')}</p>`}
      ${hd ? `<p class="small"><b>${th('w.perso.hitDice')}</b> ${esc(hd)}</p>` : ''}
      ${ctx.size === 's' ? '' : `<div class="row"><button type="button" class="btn sm" data-a="ew-short">${icon('campfire')}<span>${esc(ctx.termText('Short Rest', 'Repos court'))}</span></button><button type="button" class="btn sm" data-a="ew-long">${icon('bed')}<span>${esc(ctx.termText('Long Rest', 'Repos long'))}</span></button></div>`}`;
  },
  actions: { ...charActions },
};

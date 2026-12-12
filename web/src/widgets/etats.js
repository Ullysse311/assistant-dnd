/* Module « États » (id etats) : états du SRD en boutons à cocher, concentration, inspiration, épuisement,
   emplacements de sorts et ressources de classe en pastilles (un toucher : dépenser ; encore : récupérer). */
import { wChar, noChar, loading, slotPips, resPips, condChips, concChip, charActions, derive } from '../views/_espace-widgets.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'etats', title: 'espace.w.etats.title', desc: 'espace.w.etats.desc', icon: 'bolt', sizes: ['s', 'm', 'l'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, icon } = ctx;
    const l = loading(ctx); if (l) return l;
    const c = wChar(ctx);
    if (!c) return noChar(ctx);
    const d = derive(c.sheet);
    const small = ctx.size === 's';
    const exh = d.exhaustion;
    const top = `<div class="row esp-wetats-top">${concChip(ctx, d)}<button type="button" class="chip esp-sm${c.sheet.inspiration ? ' on' : ''}" aria-pressed="${!!c.sheet.inspiration}" data-a="ew-insp">${icon('star')}<span>${ctx.term('Heroic Inspiration', 'Inspiration héroïque')}</span></button></div>`;
    const exhRow = `<div class="row between esp-exh"><span class="small"><b>${ctx.esc(ctx.termText('Exhaustion', 'Épuisement'))}</b> ${exh}/6</span><span class="esp-stepper"><button type="button" class="iconbtn bordered sm" data-a="ew-exh" data-d="-1"${exh > 0 ? '' : ' disabled'} aria-label="${th('espace.cond.exhLess')}">${icon('minus')}</button><button type="button" class="iconbtn bordered sm" data-a="ew-exh" data-d="1"${exh < 6 ? '' : ' disabled'} aria-label="${th('espace.cond.exhMore')}">${icon('plus')}</button></span></div>`;
    const slots = slotPips(ctx, d);
    const res = resPips(ctx, d, { max: small ? 3 : 99 });
    return `${top}${condChips(ctx, c, { all: !small })}${small ? '' : exhRow}${slots ? `<div class="esp-wsec">${slots}</div>` : ''}${res ? `<div class="esp-wsec">${res}</div>` : ''}`;
  },
  actions: { ...charActions },
};

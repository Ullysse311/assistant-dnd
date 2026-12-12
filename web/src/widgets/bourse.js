/* Module « Bourse » (id bourse) : pièces du personnage actif (pp, po, pe, pa, pc), total, gain, paiement avec
   rendu de monnaie et change, par le moteur de règles (annulable). */
import { COINS, totalCp, cpStr } from '../../../shared/rules/index.js';
import { wChar, noChar, loading, charActions } from '../views/_espace-widgets.js';

// 4.0 (poids-2) : module chargé à la demande ; ce qui suit suffit au catalogue et au cadre avant son chargement
export const lazy = { id: 'bourse', title: 'espace.w.bourse.title', desc: 'espace.w.bourse.desc', icon: 'coins', sizes: ['s', 'm'], size: 's' };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc, icon } = ctx;
    const l = loading(ctx); if (l) return l;
    const c = wChar(ctx);
    if (!c) return noChar(ctx);
    const m = c.sheet.money || {};
    const lang = ctx.lang === 'en' ? 'en' : 'fr';
    const coins = COINS.filter((x) => ctx.size !== 's' || m[x.id] || x.id === 'gp');
    return `<div class="esp-coins sm">${coins.map((x) => `<div class="esp-coin esp-coin-${x.id}"><b class="num">${ctx.fmtNum(m[x.id] || 0)}</b><span>${esc(x[lang])}</span></div>`).join('')}</div>
      <p class="small muted">≈ ${esc(cpStr(totalCp(m), lang))}</p>
      <div class="row"><button type="button" class="btn sm primary" data-a="ew-money" data-m="gain">${icon('plus')}<span>${th('espace.money.gain')}</span></button><button type="button" class="btn sm" data-a="ew-money" data-m="pay">${icon('minus')}<span>${th('espace.money.pay')}</span></button>${ctx.size === 's' ? '' : `<button type="button" class="btn sm ghost" data-a="ew-money" data-m="convert">${icon('refresh')}<span>${th('espace.money.convert')}</span></button>`}</div>`;
  },
  actions: { ...charActions },
};

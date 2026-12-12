/* « Revoir au ralenti » (3.0, VP36) : action globale des boutons de la carte « Ralenti du soir » (écran Dés) et des
   lignes du fil de la soirée (views/_session-fil.js). Le jet est cherché dans les jets déjà chargés, sinon dans les
   moments du soir puis l'historique. 4.0 (poids-3) : sorti de views/des.js (chargé à la demande) pour que le bouton du
   fil marche sur Ce soir avant toute visite de l'écran Dés. */
import { registerGlobalActions } from '../core/actions.js';
import { revoir } from './_des-fx.js';

/** Moments du soir choisis par le MJ (GET …/dice/moments). */
export const momentsKey = (ctx) => ctx.path('/dice/moments');

registerGlobalActions({
  'd3-ralenti': async (el, ctx) => {
    const id = el.dataset.id;
    const find = (d) => [...(d?.chosen || []), ...(d?.proposed || []), ...(d?.items || [])].find((x) => x && x.id === id);
    const base = ctx.path('/dice');
    let it = null;
    for (const k of ctx.store.keys()) if (!it && String(k).startsWith(base)) it = find(ctx.store.get(k));
    if (!it) { try { it = find(await ctx.api.get(momentsKey(ctx))) || find(await ctx.api.get(ctx.path('/dice?limit=100'))); } catch (e) { it = null; } }
    if (!it) { ctx.toast(ctx.t('d3.replay.missing'), { type: 'warn' }); return; }
    if (!(await revoir(it, { ralenti: true }))) ctx.toast(ctx.t('d3.replay.none'));
  },
});

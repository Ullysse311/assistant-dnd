/* « Scène en cours » proposée dans les vues personnalisées de l'écran du MJ (3.0, UX3). Le panneau de la scène du plan
   de séance (2.9, M10) est arrivé après bien des vues réglées à la main : elles ne le montrent pas. Une vue enregistrée
   qui ne l'a pas propose de l'ajouter, en tête (une fois : « Plus tard » ne la repropose plus, préférence de campagne
   `layoutOffers`). La vue par défaut, jamais réglée, a déjà tous les panneaux. */
import { activePage, addWidget, moveWidget } from '../core/dashboard.js';
import { panelOn } from '../core/modules.js';
import { settle } from '../../../shared/grille-libre.js';
import { MJ, layoutOf, saveLayout, replaceFree } from './_vues.js';

const ID = 'scene';
const dismissed = (ctx) => (Array.isArray(ctx.cprefs?.layoutOffers) ? ctx.cprefs.layoutOffers : []).includes(ID);

/** Bandeau de la proposition, ou '' (vue jamais réglée, panneau déjà là, module des scènes éteint, déjà refusée). */
export function sceneOffer(ctx, d) {
  if (!ctx.cprefs?.[MJ.key] || !panelOn(ID) || dismissed(ctx)) return '';
  const page = activePage(d);
  if (!page || page.widgets.some((w) => w.type === ID)) return '';
  const { th, icon } = ctx;
  return `<section class="banner lay-offer" data-key="lay-offer" aria-labelledby="lay-offer-h">${icon('mjChecklist')}<div class="grow"><p id="lay-offer-h"><b>${th('lay.offer.scene')}</b></p><p class="small">${th('lay.offer.sceneHint')}</p></div>
    <div class="row lay-offer-acts"><button type="button" class="btn primary sm" data-a="lay-offer-add">${icon('plus')}<span>${th('lay.offer.add')}</span></button><button type="button" class="btn ghost sm" data-a="lay-offer-no">${th('lay.offer.later')}</button></div></section>`;
}

export const sceneOfferActions = {
  /** Ajoute « Scène en cours » en tête de la vue (grille libre : en haut à gauche, les autres descendent). */
  'lay-offer-add': (el, ctx) => {
    const d = layoutOf(ctx, MJ);
    if (!d) return;
    let next = addWidget(d, ID, 's');
    const page = activePage(next);
    const w = page.widgets.find((x) => x.type === ID);
    if (!w) return;
    if (page.layout === 'free') next = replaceFree(next, settle(page.widgets.map((x) => (x.id === w.id ? { ...x, x: 0, y: 0, w: 4, h: 4 } : x)), w.id));
    else next = moveWidget(next, w.id, 0);
    saveLayout(ctx, MJ, next, ctx.t('lay.offer.undo'));
    ctx.announce(ctx.t('lay.offer.added'));
    requestAnimationFrame(() => document.querySelector(`#mj-screen [data-w="${w.id}"] h2`)?.scrollIntoView?.({ block: 'nearest' }));
  },
  'lay-offer-no': (el, ctx) => {
    const prev = ctx.cprefs?.layoutOffers ?? null;
    ctx.setCampaignPrefs({ layoutOffers: [...(Array.isArray(prev) ? prev : []), ID] });
    ctx.pushUndo(ctx.t('lay.offer.undoNo'), () => ctx.setCampaignPrefs({ layoutOffers: prev }));
  },
};

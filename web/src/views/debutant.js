/* Mode débutant (3.1, JO6, chantier heros-prestige) : la page du mode (#/c/<cid>/debutant) et la porte d'entrée de son
   code. Écran chargé à la demande : noyau.js le charge (loadView) seulement quand la préférence du compte beginner est
   active, puis appelle sync() (core/debutant.js : bouton « Aide » flottant, « Explique-moi la fiche », glossaire au
   toucher). Ainsi rien du mode débutant (code, styles, textes) n'est dans le noyau tant qu'elle est coupée.
   La page reprend les gestes du bouton et rallume le mode d'un geste quand il est coupé ; liée depuis « Mon espace »
   (tuile, mode actif). */
import { head } from './_mj.js';
import { userPrefs, setUserPrefs } from '../core/prefs.js';
import { syncDebutant, quoiFaire, lancerExplique, couper } from '../core/debutant.js';

export const lazy = { id: 'debutant', scope: 'campaign', title: 'hp.db.title', icon: 'question', nav: false, roles: ['gm', 'player'] };
export default {
  ...lazy,
  sync: syncDebutant,
  render(ctx) {
    const { th, icon, esc } = ctx;
    const moi = `<a class="btn sm ghost" href="${esc(ctx.href({ cid: ctx.cid, view: 'moi' }))}">${icon('user')}<span>${th('espace.nav.moi')}</span></a>`;
    const intro = head(ctx, 'hp.db.title', 'hp.db.hint', moi, 'question');
    if (!userPrefs().beginner) {
      return `${intro}<section class="card hr-db-page" data-key="db-off"><p>${th('hp.db.pageOff')}</p>
        <p><button type="button" class="btn primary" data-a="hr-db-on">${icon('check')}<span>${th('hp.db.on')}</span></button></p></section>`;
    }
    return `${intro}<section class="card hr-db-page" data-key="db-actions" aria-label="${esc(ctx.t('hp.db.title'))}">
      <div class="hr-db-menu">
        <button type="button" class="btn primary hr-db-act" data-a="hr-db-quoi">${icon('spCompass')}<span>${th('hp.db.what')}</span></button>
        <button type="button" class="btn hr-db-act" data-a="hr-db-explique" aria-describedby="hr-db-need">${icon('eye')}<span>${th('hp.db.explain')}</span></button>
        <p class="hint" id="hr-db-need">${th('hp.db.explainNeed')}</p>
        <p class="hint">${th('hp.db.tapTerm')}</p>
        <p class="hint">${th('hp.db.fabHint')}</p>
        <button type="button" class="btn ghost hr-db-act hr-db-off" data-a="hr-db-off">${icon('x')}<span>${th('hp.db.off')}</span></button>
      </div></section>`;
  },
  actions: {
    'hr-db-on': () => { setUserPrefs({ beginner: true }); },
    'hr-db-quoi': () => quoiFaire(),
    'hr-db-explique': () => lancerExplique(),
    'hr-db-off': () => couper(),
  },
};

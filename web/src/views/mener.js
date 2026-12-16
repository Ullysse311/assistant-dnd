/* 4.3 (table-joueurs-complete) : « Mener la table » (#/c/<cid>/mener), l'écran des organisateurs d'une campagne tenue
   par les joueurs : ce que mène d'habitude le MJ, sans rien de réservé au MJ.
   - Jets annoncés (_jets.js) : annoncer un jet à toute la table (DD connu de tous, jamais secret), suivre les réponses,
     clore ; chaque joueur visé lance depuis sa fiche et l'écran de table compte les réussites ;
   - Écran de table (_mj-tv.js) : créer, lister et révoquer ses liens, son des écrans, dés à l'écran ;
   - Régie (_regie.js) : fiche publiée au groupe montrée en grand, écran noir, minuteur, PNJ qui parle, file, musique ;
   - Son de la table : vers l'écran Ambiance sonore (ambiances et fichiers audio publiés au groupe) ;
   - Télécommande du conteur (_telecommande.js, après la 4.3.1) : lien d'un soir, sans compte, pour le MJ hors de l'appli.
   Le serveur décide de chaque geste (shared/tenue.js, gestes ecran, jets, regie, son, telecommande ; perms.assertTientTable) : un
   joueur qui n'organise pas, un invité ou une campagne avec un MJ ne trouvent ici qu'une explication. */
import { head, skel } from './_mj.js';
import { commeMj, modeJoueurs } from './_table-joueurs.js';
import { tvPanelBody, tvActions, tvForms } from './_mj-tv.js';
import { regiePanelBody, regieActions, regieForms } from './_regie.js';
import { gmRequestsHtml } from './_jets.js';
import { tlcPanelBody, tlcActions, tlcForms } from './_telecommande.js';
import './_telecommande-icones.js';
import { moduleOn } from '../core/modules.js';

const GESTES = ['jets', 'ecran', 'regie', 'son', 'telecommande'];

function bloc(ctx, id, iconName, titleKey, hintKey, body) {
  return `<section class="card tjc-bloc tjc-b-${id}" data-key="tjc-${id}" aria-labelledby="tjc-h-${id}"><h2 id="tjc-h-${id}" class="tjc-h">${ctx.icon(iconName)}<span>${ctx.th(titleKey)}</span></h2>
    <p class="hint">${ctx.th(hintKey)}</p>${body}</section>`;
}

function sonBloc(ctx) {
  const { th, icon, esc } = ctx;
  const body = moduleOn('ambiance')
    ? `<div class="row wrap"><a class="btn" data-key="tjc-amb" href="${esc(ctx.href({ cid: ctx.cid, view: 'ambiance' }))}">${icon('volume')}<span>${th('tjc.sonOpen')}</span></a></div>`
    : `<p class="small" data-key="tjc-sonoff">${th('tjc.sonOff')}</p><div class="row wrap"><a class="btn" href="${esc(ctx.href({ cid: ctx.cid, view: 'settings', id: 'modules' }))}">${icon('sliders')}<span>${th('tjc.modules')}</span></a></div>`;
  return bloc(ctx, 'son', 'volume', 'tjc.son', 'tjc.sonHint', body);
}

/** Carte d'explication (MJ, ou membre qui n'organise pas) : une icône, le texte, un lien. */
function explication(ctx, key, iconName, texte, lien, lienKey) {
  const { th, icon, esc } = ctx;
  return `<div class="card empty" data-key="${key}"><p>${icon(iconName)}</p>${texte}
    <a class="btn primary" href="${esc(lien)}">${icon(key === 'tjc-gm' ? 'mjScreen' : 'home')}<span>${th(lienKey)}</span></a></div>`;
}

// écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'mener', scope: 'campaign', title: 'tjc.title', icon: 'mjScreen', nav: false };
export default {
  ...lazy,
  render(ctx) {
    if (!ctx.campaign) return skel(3);
    const { th } = ctx;
    const top = head(ctx, 'tjc.title', 'tjc.intro', '', 'mjScreen');
    if (ctx.role === 'gm') return `${top}${explication(ctx, 'tjc-gm', 'mjScreen', `<p>${th('tjc.gm')}</p>`, ctx.href({ cid: ctx.cid, view: 'ecran-mj' }), 'tjc.toGm')}`;
    const peut = (g) => modeJoueurs(ctx) && commeMj(ctx, g);
    if (!GESTES.some(peut)) return `${top}${explication(ctx, 'tjc-only', 'lock', `<p><b>${th('tjc.only')}</b></p><p class="muted">${th('tjc.onlyHint')}</p>`, ctx.href({ cid: ctx.cid }), 'nav.dashboard')}`;
    return `${top}<div class="tjc-page" data-key="tjc-page">
      ${peut('jets') ? bloc(ctx, 'jets', 'd20', 'tjc.jets', 'tjc.jetsHint', gmRequestsHtml(ctx)) : ''}
      ${peut('ecran') ? bloc(ctx, 'ecran', 'mjScreen', 'marches.tv.title', 'tjc.ecranHint', tvPanelBody(ctx)) : ''}
      ${peut('regie') ? bloc(ctx, 'regie', 'mjScreen', 'cin.rg.title', 'tjc.regieHint', regiePanelBody(ctx)) : ''}
      ${peut('son') ? sonBloc(ctx) : ''}
      ${peut('telecommande') ? bloc(ctx, 'tlc', 'tlcRemote', 'tlc.title', 'tlc.hint', tlcPanelBody(ctx)) : ''}</div>`;
  },
  actions: { ...tvActions, ...regieActions, ...tlcActions },
  forms: { ...tvForms, ...regieForms, ...tlcForms },
};

// Page « Atelier » (3.0, VP1 ; docs/DIRECTION_ARTISTIQUE.md) : chaque composant du système de design dans chacune des
// apparences, côte à côte, de jour ou de nuit. Pour vérifier un rendu, comparer deux apparences ou choisir la sienne.
// Page cachée (#/atelier), ouverte à tout membre connecté ; liens dans l'Aide et dans Réglages.
// Rien n'y est enregistré ni envoyé : les échantillons sont du HTML fixe (textes de atelier.s.*).
// 4.0 (finitions-c) : les huit familles de thèmes de la 3.x ont laissé la place aux apparences actives (shared/apparences.js) ;
// chaque panneau porte son apparence (data-apparence, data-mode…) comme l'aperçu des Réglages, ses feuilles chargées à part.
import { ambient, prechargerApparences } from '../core/theme.js';
import { apparencesActives } from '../../../shared/apparences.js';
import { videHtml, erreurHtml } from './_vide.js';

/** Composants montrés, dans l'ordre de la charte (§ Composants). */
export const COMPOSANTS = ['type', 'prof', 'bouton', 'carte', 'feuille', 'jauge', 'puce', 'onglet', 'ruban', 'champ', 'liste', 'bandeau', 'ornement', 'vide'];

/** Échantillon d'un composant pour une famille (f sert aux identifiants uniques). */
function sample(ctx, c, f) {
  const { th, icon } = ctx;
  switch (c) {
    case 'type': return `<p class="at-h1">${th('atelier.s.titre')}</p><p class="at-h2">${th('atelier.s.sous')}</p>
      <p>${th('atelier.s.texte')}</p><p class="muted small">${th('atelier.s.discret')}</p>`;
    case 'prof': return `<div class="at-profs">${[0, 1, 2, 3, 4].map((n) => `<span class="at-prof" style="box-shadow:var(--prof-${n})">${n}</span>`).join('')}</div>`;
    case 'bouton': return `<div class="row wrap"><button type="button" class="btn primary">${icon('dice')}<span>${th('atelier.s.lancer')}</span></button>
      <button type="button" class="btn">${th('ui.cancel')}</button><button type="button" class="btn ghost">${th('atelier.s.plusTard')}</button>
      <button type="button" class="btn" disabled>${th('atelier.s.inactif')}</button></div>`;
    case 'carte': return `<div class="card"><div class="card-h"><h3>${icon('user')}${th('atelier.s.pnj')}</h3><span class="pill">${th('atelier.s.pnjType')}</span></div><p>${th('atelier.s.pnjTexte')}</p></div>`;
    case 'feuille': return `<div class="at-sheet" role="group" aria-label="${th('atelier.comp.feuille')}"><div class="at-sheet-h"><b>${th('atelier.s.feuilleT')}</b></div><p>${th('atelier.s.feuilleTexte')}</p>
      <div class="row"><button type="button" class="btn primary">${th('ui.save')}</button><button type="button" class="btn ghost">${th('ui.cancel')}</button></div></div>`;
    case 'jauge': return `<p class="small"><b>${th('atelier.s.pv')}</b> <span class="num">23 / 31</span></p><div class="bar" role="img" aria-label="23 / 31"><i style="width:74%"></i></div>
      <div class="bar warn" role="img" aria-label="12 / 31"><i style="width:39%"></i></div><div class="bar bad" role="img" aria-label="4 / 31"><i style="width:13%"></i></div>`;
    case 'puce': return `<div class="chips"><button type="button" class="chip on" aria-pressed="true">${th('atelier.s.avantage')}</button><button type="button" class="chip" aria-pressed="false">${th('atelier.s.desavantage')}</button></div>
      <p class="chips"><span class="pill">${th('atelier.s.etat')}</span><span class="pill brand">${th('atelier.s.nouveau')}</span><span class="pill ok">${th('atelier.s.ok')}</span><span class="pill bad">${th('atelier.s.blesse')}</span></p>`;
    case 'onglet': return `<div class="ptabs" role="tablist" aria-label="${th('atelier.comp.onglet')}"><button type="button" class="ptab" role="tab" aria-selected="true">${th('atelier.s.fiche')}</button><button type="button" class="ptab" role="tab" aria-selected="false">${th('atelier.s.sorts')}</button></div>
      <div class="seg sm" role="radiogroup" aria-label="${th('atelier.s.mode')}"><label><input type="radio" name="at-seg-${f}" checked><span>${th('atelier.jour')}</span></label><label><input type="radio" name="at-seg-${f}"><span>${th('atelier.nuit')}</span></label></div>`;
    case 'ruban': return `<p class="row wrap"><span class="c-ruban">${th('atelier.s.nouveau')}</span><span class="c-ruban or">${th('atelier.s.aToi')}</span><span class="c-ruban fin">${th('atelier.s.brouillon')}</span></p>`;
    case 'champ': return `<div class="field"><label for="at-nom-${f}">${th('atelier.s.nom')}</label><input id="at-nom-${f}" type="text" value="${th('atelier.s.nomVal')}"></div>
      <label class="check"><input type="checkbox" checked><span>${th('atelier.s.cocher')}</span></label>`;
    case 'liste': return `<div class="kv"><div><span>${th('atelier.s.ca')}</span><b class="num">17</b></div><div><span>${th('atelier.s.dd')}</span><b class="num">14</b></div><div><span>${th('atelier.s.vit')}</span><b class="num">9 m</b></div></div>`;
    case 'bandeau': return `<div class="banner warn">${icon('clock')}<div>${th('atelier.s.bandeauWarn')}</div></div><div class="banner ok">${icon('check')}<div>${th('atelier.s.bandeauOk')}</div></div>`;
    case 'ornement': return `<div class="row wrap at-orn"><span class="c-cachet" aria-hidden="true">G</span><span class="c-sc">${th('app.name')}</span><span class="c-grave at-grave">31</span></div>
      <div class="card inner c-dore c-use"><p>${th('atelier.s.dore')}</p></div>`;
    case 'vide': return `${videHtml({ texte: ctx.t('wiki.empty'), exemple: ctx.t('wiki.empty.ex'), action: `<button type="button" class="btn primary">${icon('plus')}<span>${th('wiki.new')}</span></button>`, sujet: 'wiki', key: '' })}
      ${erreurHtml({ status: 0, code: 'offline' }, { retry: { a: 'at-noop' }, key: '' })}`;
    default: return '';
  }
}

function section(ctx, c, nuit) {
  const { th, esc } = ctx;
  const mode = nuit ? 'nuit' : 'jour';
  const fams = apparencesActives().map((a) => {
    const name = esc(a.noms[ctx.lang === 'en' ? 'en' : 'fr']);
    // l'apparence posée sur le panneau, avec son premier accent et la matière par défaut (comme l'aperçu des Réglages)
    return `<section class="at-fam" data-apparence="${esc(a.id)}" data-mode="${mode}" data-accent="${esc(a.accents[0].id)}" data-matiere="2" aria-label="${name}" data-key="f-${esc(a.id)}">
      <div class="at-in"><p class="at-fam-h c-sc">${name}</p>${sample(ctx, c, `${c}-${a.id}`)}</div></section>`;
  }).join('');
  return `<section class="at-comp" aria-labelledby="at-h-${c}" data-key="c-${c}" id="at-${c}">
    <h2 id="at-h-${c}">${th(`atelier.comp.${c}`)}</h2><p class="at-desc">${th(`atelier.comp.${c}.desc`)}</p>
    <div class="at-grid">${fams}</div></section>`;
}

export const lazy = { id: 'atelier', scope: 'any', title: 'atelier.title', icon: 'brush', nav: false };
export default {
  ...lazy,
  render(ctx) {
    const { th, esc } = ctx;
    // chaque apparence a ses feuilles (jetons, personnalité) et ses polices, chargées à part ; la page les montre toutes
    if (typeof document !== 'undefined' && document.documentElement.dataset.apparencesPretes !== 'oui') {
      prechargerApparences().then(() => { document.documentElement.dataset.apparencesPretes = 'oui'; }, () => {});
    }
    const nuit = ctx.ui.nuit ?? ambient();
    const only = COMPOSANTS.includes(ctx.ui.comp) ? ctx.ui.comp : '';
    const list = only ? [only] : COMPOSANTS;
    return `<header class="view-h" data-key="head"><div><h1>${th('atelier.title')}</h1><p>${th('atelier.intro')}</p></div></header>
      <div class="card at-tools" data-key="tools">
        <div class="chips" role="group" aria-label="${th('atelier.mode')}">
          <button type="button" class="chip" data-a="at-mode" data-v="jour" aria-pressed="${!nuit}">${ctx.icon('sun')}<span>${th('atelier.jour')}</span></button>
          <button type="button" class="chip" data-a="at-mode" data-v="nuit" aria-pressed="${nuit}">${ctx.icon('night')}<span>${th('atelier.nuit')}</span></button></div>
        <label class="field at-pick"><span class="sr">${th('atelier.voir')}</span><select data-bind="comp" aria-label="${th('atelier.voir')}">
          <option value="">${th('atelier.tous')}</option>${COMPOSANTS.map((c) => `<option value="${esc(c)}"${c === only ? ' selected' : ''}>${th(`atelier.comp.${c}`)}</option>`).join('')}</select></label>
        <p class="hint">${th('atelier.hint')}</p>
      </div>
      ${list.map((c) => section(ctx, c, nuit)).join('')}`;
  },
  actions: {
    'at-mode': (el, ctx) => ctx.set({ nuit: el.dataset.v === 'nuit' }),
    'at-noop': () => {},
  },
};

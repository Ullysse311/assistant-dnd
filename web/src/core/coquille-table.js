/* 4.0 premium (premium-coquille) : « À la table » et portrait de la carte « moi » de la barre latérale du PC.
   Chargé avec le noyau de campagne (src/noyau.js) : la coquille (socle) l'appelle par ses points d'extension
   (hooks.table, hooks.portrait) ; le portrait (core/portrait.js) et les mots de santé (views/_soiree.js) restent ainsi
   hors du socle. Aucune requête en plus : la liste des personnages et la session en cours sont déjà lues par l'écran
   de campagne (makeCtx) et la cloche. */
import { esc } from './util.js';
import { t, th, termText } from './i18n.js';
import { href } from './router.js';
import { hooks } from './shell.js';
import { portraitHtml } from './portrait.js';
import { aLaTable, pvDe, classesDe } from './coquille-table-regles.js';
import { getClass } from '../../../shared/rules/classes.js';
import { pickLive } from '../views/_soiree-logic.js';
import { hpWord } from '../views/_soiree.js';

/** Classes et niveaux, dans les termes choisis par le joueur : « Moine 4 », « Rogue (Roublard) 3 / Fighter (Guerrier) 1 ». */
const classeNiveau = (c) => classesDe(c).map((x) => {
  const k = getClass(x.id);
  const nom = k ? termText(k.en, k.fr) : x.en || x.fr ? termText(x.en || x.fr, x.fr || x.en) : '';
  return [nom, x.level || ''].filter(Boolean).join(' ');
}).filter(Boolean).join(' / ');

/** @param {any} ctx @param {any} c */
function ligne(ctx, c) {
  const pv = pvDe(c);
  const mot = pv.etat ? hpWord(pv.etat) : '';
  const chiffres = pv.cur != null ? t('coq.table.hp', { cur: pv.cur, max: pv.max }) : '';
  // 4.0 (premium-finitions) : sous le nom, la classe et le niveau, comme le prototype ; les PV (chiffres ou état) passent
  // dans l'infobulle et le texte lu de la mini-barre
  const pvHtml = chiffres ? esc(chiffres) : mot;
  const motTexte = pv.etat ? (pv.etat === 'bloodied' ? termText('Bloodied', 'En péril') : t('soiree.hp.' + pv.etat)) : '';
  const pvTexte = chiffres || motTexte;
  const classes = classeNiveau(c);
  const ton = pv.etat === 'down' || pv.etat === 'dead' ? ' bas' : pv.etat === 'bloodied' ? ' moyen' : '';
  const pvLong = pvTexte ? t('pf.table.pv', { name: c.name || '', pv: pvTexte }) : '';
  const barre = pv.pct != null ? `<span class="mini-pv${ton}"${pvLong ? ` title="${esc(pvLong)}"` : ''} aria-hidden="true"><i style="width:${pv.pct}%"></i></span>` : '';
  const sous = classes ? `<small class="num">${esc(classes)}</small>${pvHtml ? `<span class="sr">, ${pvHtml}</span>` : ''}` : pvHtml ? `<small class="num">${pvHtml}</small>` : '';
  return `<a class="rail-perso" data-key="tp-${esc(c.id)}" href="${esc(href({ cid: ctx.cid, view: 'fiche', id: c.id }))}">${portraitHtml(c, { taille: 'xs', cadre: false, cid: ctx.cid })}<span class="rail-perso-t"><b>${esc(c.name || '')}</b>${sous}</span>${barre}</a>`;
}

hooks.table = (ctx) => {
  if (!ctx?.cid) return '';
  const q = ctx.use(ctx.path('/characters'));
  const live = pickLive(ctx.use(ctx.path('/sessions/live'))?.data?.items);
  const { persos, reste, autres } = aLaTable(q?.data?.items, live);
  if (!persos.length) return '';
  // 4.2.2 : « et N de plus » déplie la suite de la liste (bouton natif <summary>, au clavier comme à la souris) ; la
  // coquille garde l'état ouvert d'un rendu à l'autre (core/dom.js, morph)
  const suite = reste ? `<details class="rail-reste" data-key="rail-reste"><summary><span class="rail-reste-plus">${th('coq.table.more', { n: reste })}</span><span class="rail-reste-moins">${th('coq.table.less')}</span></summary>
    <div class="rail-table-l">${autres.map((c) => ligne(ctx, c)).join('')}</div></details>` : '';
  return `<section class="rail-table" data-key="rail-table" aria-labelledby="rail-table-h"><h2 class="rail-h" id="rail-table-h">${th('coq.table')}</h2>
    <div class="rail-table-l">${persos.map((c) => ligne(ctx, c)).join('')}</div>${suite}</section>`;
};

hooks.enJeu = (ctx) => !!(ctx?.cid && pickLive(ctx.use(ctx.path('/sessions/live'))?.data?.items));
hooks.portrait = (ctx, c) => portraitHtml(c, { taille: 's', cadre: false, cid: ctx.cid });

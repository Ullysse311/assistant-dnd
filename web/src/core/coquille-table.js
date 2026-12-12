/* 4.0 premium (premium-coquille) : « À la table » et portrait de la carte « moi » de la barre latérale du PC.
   Chargé avec le noyau de campagne (src/noyau.js) : la coquille (socle) l'appelle par ses points d'extension
   (hooks.table, hooks.portrait) ; le portrait (core/portrait.js) et les mots de santé (views/_soiree.js) restent ainsi
   hors du socle. Aucune requête en plus : la liste des personnages et la session en cours sont déjà lues par l'écran
   de campagne (makeCtx) et la cloche. */
import { esc } from './util.js';
import { t, th } from './i18n.js';
import { href } from './router.js';
import { hooks } from './shell.js';
import { portraitHtml } from './portrait.js';
import { aLaTable, pvDe } from './coquille-table-regles.js';
import { pickLive } from '../views/_soiree-logic.js';
import { hpWord } from '../views/_soiree.js';

/** @param {any} ctx @param {any} c */
function ligne(ctx, c) {
  const pv = pvDe(c);
  const mot = pv.etat ? hpWord(pv.etat) : '';
  const chiffres = pv.cur != null ? t('coq.table.hp', { cur: pv.cur, max: pv.max }) : '';
  const sous = chiffres || mot;
  const ton = pv.etat === 'down' || pv.etat === 'dead' ? ' bas' : pv.etat === 'bloodied' ? ' moyen' : '';
  const barre = pv.pct != null ? `<span class="mini-pv${ton}" aria-hidden="true"><i style="width:${pv.pct}%"></i></span>` : '';
  return `<a class="rail-perso" data-key="tp-${esc(c.id)}" href="${esc(href({ cid: ctx.cid, view: 'fiche', id: c.id }))}">${portraitHtml(c, { taille: 'xs', cadre: false, cid: ctx.cid })}<span class="rail-perso-t"><b>${esc(c.name || '')}</b>${sous ? `<small class="num">${sous}</small>` : ''}</span>${barre}</a>`;
}

hooks.table = (ctx) => {
  if (!ctx?.cid) return '';
  const q = ctx.use(ctx.path('/characters'));
  const live = pickLive(ctx.use(ctx.path('/sessions/live'))?.data?.items);
  const { persos, reste } = aLaTable(q?.data?.items, live);
  if (!persos.length) return '';
  return `<section class="rail-table" data-key="rail-table" aria-labelledby="rail-table-h"><h2 class="rail-h" id="rail-table-h">${th('coq.table')}</h2>
    <div class="rail-table-l">${persos.map((c) => ligne(ctx, c)).join('')}</div>${reste ? `<p class="rail-reste">${th('coq.table.more', { n: reste })}</p>` : ''}</section>`;
};

hooks.enJeu = (ctx) => !!(ctx?.cid && pickLive(ctx.use(ctx.path('/sessions/live'))?.data?.items));
hooks.portrait = (ctx, c) => portraitHtml(c, { taille: 's', cadre: false, cid: ctx.cid });

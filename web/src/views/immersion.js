/* Mode immersion du joueur (4.0, lot E, chantier immersion-scenes) : un écran de téléphone sans menus, pour jouer sans
   lâcher la table des yeux. De haut en bas : les demandes de jet du MJ, mon tour quand c'est à moi (ce qu'il me reste :
   déplacement, action, action bonus, réaction ; fin du tour), la scène en cours (image montrée par le MJ, sinon une carte
   de la soirée), la fiche réduite (PV et leurs gestes, états, concentration, emplacements de sorts, ressources du jour).
   Rien que le joueur ne voie déjà ailleurs : mêmes routes, mêmes droits, mêmes gestes (sv-box, tb-end, rq-answer, ew-*).
   On y entre d'un toucher (« Immersion » du mode Soirée, plein écran si le navigateur le permet) ; on en sort par
   « Sortir », Échap ou en glissant la poignée vers le bas. L'écran reste allumé (verrou d'écran, repli silencieux) ;
   la page passe en mode nuit (lisible dans le noir), « Jour » la remet (réglage de l'appareil). */
import * as S from './_soiree.js';
import { holdWake } from './_soiree-mode.js';
import { myCombatant, currentTurn, turnFlags } from './_soiree-logic.js';
import { requestBanner } from './_jets.js';
import { wChar, slotPips, resPips, condChips, concChip, charActions } from './_espace-widgets.js';
import { useScene, sceneImageHtml, quitterPleinEcran } from './_scene-joueur.js';
import { derive } from '../../../shared/rules/index.js';
import { setPreview } from '../core/theme.js';
import { ls, esc } from '../core/util.js';
import { t, th } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { app } from '../core/app.js';

const JOUR_KEY = 'gdg.imm.jour';
const jour = () => ls.get(JOUR_KEY, false) === true;
const safeDerive = (s) => { try { return derive(s); } catch (e) { return null; } };
const sortir = (ctx) => ctx.go(ctx.href({ cid: ctx.cid, view: 'dashboard' }));

// ------------------------------------------------------------ morceaux
function barreHtml(ctx, ses) {
  const nuit = !jour();
  return `<header class="imm-barre" data-key="imm-barre">
    <div class="imm-poignee" data-imm-poignee title="${th('imm.exitHint')}"><span aria-hidden="true"></span></div>
    <div class="imm-barre-l"><h1 class="imm-h1">${th('imm.title')}</h1>${ses ? `<p class="imm-ses">${esc(ses.title)}</p>` : ''}</div>
    <div class="imm-barre-b"><button type="button" class="btn sm ghost" data-a="imm-jour" aria-pressed="${nuit}">${icon(nuit ? 'sun' : 'night')}<span>${th(nuit ? 'imm.day' : 'imm.night')}</span></button>
      <button type="button" class="btn sm" data-a="imm-exit">${icon('immSortir')}<span>${th('imm.exit')}</span></button></div></header>`;
}

function sceneHtml(ctx, ses) {
  const sc = useScene(ctx);
  if (sc) {
    return `<section class="imm-scene" data-key="imm-scene-${esc(sc.key)}" aria-labelledby="imm-scene-h">
      <div class="imm-scene-cadre">${sceneImageHtml(ctx, sc, { cls: 'imm-scene-img', alt: t('imm.card.imgAlt', { title: sc.title || '' }) })}</div>
      <div class="imm-scene-txt"><p class="imm-kicker">${icon('immImage')}<span>${th('imm.card.title')}</span>${sc.tv ? `<span class="pill line">${th('imm.card.onTv')}</span>` : ''}</p>
        <h2 id="imm-scene-h" class="imm-scene-t">${sc.title ? esc(sc.title) : th('imm.card.title')}</h2></div></section>`;
  }
  return `<section class="imm-scene imm-scene-vide" data-key="imm-scene-vide" aria-labelledby="imm-scene-h">
    <p class="imm-kicker">${icon('immImage')}<span>${th('imm.card.title')}</span></p>
    <h2 id="imm-scene-h" class="imm-scene-t">${ses ? esc(ses.title) : th('imm.noSession')}</h2><p class="imm-muted">${th('imm.noScene')}</p></section>`;
}

/** Mon tour : en combat seulement. Pendant mon tour, en tête ; sinon, qui joue et ma réaction. */
function tourHtml(ctx, char, combat) {
  if (!combat || !char) return { html: '', mine: false };
  const me = myCombatant(combat, ctx.me?.id, char.id);
  if (!me) return { html: '', mine: false };
  const mine = combat.turnId === me.id;
  const cur = currentTurn(combat);
  const f = turnFlags(char.sheet);
  const d = safeDerive(char.sheet);
  const pos = combat.order.findIndex((c) => c.id === me.id) + 1;
  const NOMS = { move: ['Movement', 'Déplacement'], action: ['Action', 'Action'], bonus: ['Bonus Action', 'Action bonus'], reaction: ['Reaction', 'Réaction'] };
  const pastille = (k) => {
    const pris = !!f[k] && (mine || k === 'reaction');
    const actif = mine || k === 'reaction';
    const nom = ctx.termText(NOMS[k][0], NOMS[k][1]);
    const detail = k === 'move' && d ? ctx.dist(Number(d.speed) || 0) : '';
    return `<button type="button" class="imm-pastille${pris ? ' pris' : ''}" data-key="imm-p-${k}" data-a="sv-box" data-char="${esc(char.id)}" data-k="${k}" aria-pressed="${pris}"${actif ? '' : ' disabled'} aria-label="${esc(nom)}">
      <span class="imm-p-nom">${esc(nom)}</span>${detail ? `<span class="imm-p-detail num">${esc(detail)}</span>` : ''}<span class="imm-p-etat">${icon(pris ? 'check' : 'right')}${th(pris ? 'imm.turn.done' : 'imm.turn.ready')}</span></button>`;
  };
  const tete = mine
    ? `<p class="imm-tour-h" role="status"><b>${th('imm.turn.yours')}</b><span class="pill">${th('soiree.combat.round', { n: combat.round })}</span></p>`
    : `<p class="imm-tour-h" role="status"><b>${cur ? th('imm.turn.of', { name: cur.name }) : th('soiree.combat.waiting')}</b><span class="imm-muted">${th('soir.mode.myPos', { n: pos, of: combat.order.length })}</span></p>`;
  const liste = (mine ? ['move', 'action', 'bonus', 'reaction'] : ['reaction']).map(pastille).join('');
  const fin = mine ? `<button type="button" class="btn primary lg imm-fin" data-a="tb-end">${icon('check')}<span>${th('soiree.turn.end')}</span></button>` : '';
  return {
    mine,
    html: `<section class="imm-tour${mine ? ' imm-mien bloc-heros' : ''}" data-key="imm-tour" aria-labelledby="imm-tour-h"><h2 id="imm-tour-h" class="sr">${th('soir.turn.title')}</h2>${tete}
      ${mine ? `<p class="imm-muted imm-reste">${th('imm.turn.left')}</p>` : ''}<div class="imm-pastilles${mine ? '' : ' seule'}">${liste}</div>${fin}</section>`,
  };
}

function ficheHtml(ctx, char) {
  if (!char) return ctx.role === 'player' ? `<p class="imm-muted imm-sans" data-key="imm-sans">${th('imm.sheet.none')}</p>` : '';
  const d = safeDerive(char.sheet);
  if (!d) return '';
  const hp = d.hp || { current: 0, max: 0, temp: 0 };
  const pct = hp.max ? Math.max(0, Math.min(100, Math.round((100 * hp.current) / hp.max))) : 0;
  const ton = pct <= 25 ? 'bad' : pct <= 50 ? 'warn' : '';
  const pv = `<div class="imm-pv" data-key="imm-pv"><div class="imm-pv-l"><b class="imm-pv-n num">${hp.current}</b><span class="imm-pv-m">/ ${hp.max} ${th('w.perso.hp')}${hp.temp ? ` · <b>+${hp.temp}</b> ${th('w.perso.temp')}` : ''}</span></div>
    <div class="bar ${ton}" role="meter" aria-label="${th('w.perso.hp')}" aria-valuemin="0" aria-valuemax="${hp.max}" aria-valuenow="${hp.current}"><i style="width:${pct}%"></i></div>
    <div class="imm-pv-b"><button type="button" class="btn" data-a="ew-hp" data-k="damage">${icon('minus')}<span>${th('w.perso.damage')}</span></button><button type="button" class="btn primary" data-a="ew-hp" data-k="heal">${icon('plus')}<span>${th('w.perso.heal')}</span></button><button type="button" class="btn" data-a="ew-hp" data-k="temp">${icon('shield')}<span>${th('espace.hp.temp')}</span></button></div></div>`;
  const etats = `<div class="imm-bloc" data-key="imm-etats"><h3 class="imm-h3">${ctx.term('Conditions', 'États')}</h3>${condChips(ctx, char, { all: false })}<div class="chips">${concChip(ctx, d)}</div></div>`;
  const slots = (d.slots || []).length || d.pact?.max ? `<div class="imm-bloc" data-key="imm-slots"><h3 class="imm-h3">${th('imm.sheet.slots')}</h3>${slotPips(ctx, d)}</div>` : '';
  const res = (d.resources || []).length ? `<div class="imm-bloc" data-key="imm-res"><h3 class="imm-h3">${th('imm.sheet.res')}</h3>${resPips(ctx, d, { max: 8 })}</div>` : '';
  return `<section class="imm-fiche" data-key="imm-fiche" aria-labelledby="imm-fiche-h"><h2 id="imm-fiche-h" class="imm-h2">${esc(char.name)}</h2>${pv}${etats}${slots}${res}</section>`;
}

// ------------------------------------------------------------ sortie d'un geste (poignée glissée vers le bas, Échap)
let ecoute = null;
function brancher(ctx) {
  if (ecoute) return;
  let y0 = null;
  const down = (e) => { y0 = e.target instanceof Element && e.target.closest('[data-imm-poignee]') ? e.clientY : null; };
  const up = (e) => { if (y0 != null && e.clientY - y0 > 70) sortir(app.ctx?.() || ctx); y0 = null; };
  const key = (e) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) { e.preventDefault(); sortir(app.ctx?.() || ctx); } };
  document.addEventListener('pointerdown', down);
  document.addEventListener('pointerup', up);
  document.addEventListener('keydown', key);
  ecoute = () => { document.removeEventListener('pointerdown', down); document.removeEventListener('pointerup', up); document.removeEventListener('keydown', key); };
}
const appliquerNuit = () => setPreview(jour() ? null : { mode: 'nuit' });

// 2.7 (T2) : écran chargé à la demande ; ce qui suit suffit à la navigation avant son chargement (scripts/paquets.mjs)
export const lazy = { id: 'immersion', scope: 'campaign', layout: 'bare', title: 'imm.title', icon: 'eye', nav: false };
export default {
  ...lazy,
  render(ctx) {
    setTimeout(() => holdWake(true), 0);
    const ses = S.useLive(ctx).session;
    const combat = S.useCombat(ctx).combat;
    const char = ctx.role === 'player' ? wChar(ctx) : null;
    const tour = tourHtml(ctx, char, combat);
    const demandes = requestBanner(ctx);
    return `<div class="imm" data-key="imm">${barreHtml(ctx, ses)}
      ${demandes ? `<div class="imm-demandes" data-key="imm-rq">${demandes}</div>` : ''}
      ${tour.mine ? tour.html : ''}${sceneHtml(ctx, ses)}${tour.mine ? '' : tour.html}${ficheHtml(ctx, char)}
      <p class="imm-pied imm-muted">${th('imm.exitHint')}</p></div>`;
  },
  onEnter(ctx) { appliquerNuit(); brancher(ctx); holdWake(true); },
  onLeave() { setPreview(null); ecoute?.(); ecoute = null; holdWake(false); quitterPleinEcran(); },
  actions: {
    ...charActions,
    'imm-exit': (el, ctx) => sortir(ctx),
    'imm-jour': (el, ctx) => { ls.set(JOUR_KEY, !jour()); appliquerNuit(); ctx.render(); },
  },
};

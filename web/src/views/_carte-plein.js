/* 4.0 (cartes-v4-2) : carte plein cadre. La carte prend tout l'écran (au-dessus de l'en-tête et des onglets) ; ses outils
   flottent par-dessus, repliables d'un bouton ; le panneau d'à côté (plateau, salles, légende, repères) devient un tiroir
   à droite (ordinateur) ou en bas (téléphone). Au téléphone, l'écran de carte s'ouvre en plein cadre et la carte remplit
   l'écran (outils repliés) ; « Quitter le plein cadre » ramène la page ordinaire, et ce choix est gardé sur l'appareil.
   À l'ordinateur, hors plein cadre, le panneau de droite se replie aussi (la carte prend la largeur). Les tests de bout
   en bout (?e2e=1, ?mock=1) gardent la page ordinaire au départ, comme la visite guidée (core/tour.js). */
import { P } from '../core/icons.js';
import { app } from '../core/app.js';
import { stCover, stReset } from './_carte-stage.js';

Object.assign(P, {
  c42Plein: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5M9 9 5 5M15 9l4-4M9 15l-4 4M15 15l4 4',
  c42Sortir: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  c42Panneau: 'M4 4h16v16H4zM14 4v16M16.5 8h1.5M16.5 11h1.5',
  c42Outils: 'M4 7h10M18 7h2M4 17h4M12 17h8M14 5v4M8 15v4',
});

const PLEIN_CLE = 'grimoire.carte.plein';
const PANNEAU_CLE = 'grimoire.carte.panneau';
const lire = (k) => { try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } };
const ecrire = (k, v) => { try { globalThis.localStorage?.setItem(k, v); } catch { /* stockage refusé */ } };
/** Écran étroit (téléphone en portrait) : plein cadre au départ, outils et panneau repliés. */
export const telephone = () => !!globalThis.matchMedia?.('(max-width: 699.98px)').matches;
const essai = () => { try { const p = new URLSearchParams(globalThis.location?.search || ''); return p.has('e2e') || p.has('mock'); } catch { return false; } };

/** Plein cadre en cours : choix gardé sur l'appareil, sinon téléphone (hors tests). */
export function pleinActif() {
  const v = lire(PLEIN_CLE);
  return v === '1' ? true : v === '0' ? false : telephone() && !essai();
}
/** Outils flottants dépliés (plein cadre) : repliés au départ au téléphone. */
export const outilsOuverts = (ctx) => (typeof ctx.ui.c42outils === 'boolean' ? ctx.ui.c42outils : !telephone());
/** Panneau d'à côté : en plein cadre, ouvert au départ à l'ordinateur et dans l'éditeur ; sinon, choix gardé. */
export function panneauOuvert(ctx, plein, editing) {
  if (plein) return typeof ctx.ui.c42pan === 'boolean' ? ctx.ui.c42pan : editing || !telephone();
  return lire(PANNEAU_CLE) !== '0';
}
/** Classes de .mj-map. */
export function classesCarte(ctx, plein, editing) {
  const c = [];
  if (plein) c.push('ct-plein', 'c42-plein');
  if (plein && !outilsOuverts(ctx)) c.push('c42-outils-replies');
  if (!panneauOuvert(ctx, plein, editing)) c.push('c42-sans-panneau');
  return c.length ? ' ' + c.join(' ') : '';
}

/** Bouton « Plein cadre » (avec le zoom) et, hors plein cadre, « Replier le panneau ». */
export function boutonsZoom(ctx, plein, editing) {
  if (plein) return ''; // en plein cadre, la sortie est dans les commandes flottantes
  const { th, icon } = ctx;
  const k = 'c42.plein.entrer';
  const pan = panneauOuvert(ctx, plein, editing);
  const kp = pan ? 'c42.panneau.replier' : 'c42.panneau.montrer';
  return `<button type="button" class="iconbtn bordered c42-plein-btn" data-a="c42-plein" aria-pressed="false" aria-label="${th(k)}" title="${th(k)}">${icon('c42Plein')}</button>${`<button type="button" class="iconbtn bordered c42-pan-btn" data-a="c42-panneau" aria-expanded="${pan}" aria-controls="c42-col" aria-label="${th(kp)}" title="${th(kp)}">${icon('c42Panneau')}</button>`}`;
}

/** Commandes flottantes du plein cadre : outils (déplier, replier), panneau, sortie. */
export function flotHtml(ctx, plein, editing) {
  if (!plein) return '';
  const { th, icon } = ctx;
  const o = outilsOuverts(ctx), pan = panneauOuvert(ctx, plein, editing);
  const b = (a, ic, key, attrs, cls = '') => `<button type="button" class="btn sm c42-flot-btn${cls}" data-a="${a}" ${attrs} title="${th(key)}">${icon(ic)}<span>${th(key)}</span></button>`;
  return `<div class="c42-flot" role="group" aria-label="${th('c42.plein.commandes')}" data-key="c42-flot">
    ${b('c42-outils', 'c42Outils', o ? 'c42.outils.replier' : 'c42.outils.montrer', `aria-expanded="${o}"`)}
    ${b('c42-panneau', 'c42Panneau', pan ? 'c42.panneau.replier' : 'c42.panneau.montrer', `aria-expanded="${pan}" aria-controls="c42-col"`)}
    ${b('c42-plein', 'c42Sortir', 'c42.plein.sortir', 'aria-pressed="true"', ' c42-sortie')}</div>`;
}

/** Plein cadre : le fil de l'atlas (monde › région › ville › donjon, cartes plus près) flotte en bas de la carte. */
export const filHtml = (bar) => (bar ? `<div class="c42-fil" data-key="c42-fil">${bar}</div>` : '');
/** Plein cadre : le détail du repère choisi, dans le panneau, est amené à la vue (au téléphone, le tiroir s'ouvre dessus). */
export function montrerDetail() {
  requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector('#c42-col .mj-pin-detail')?.scrollIntoView({ block: 'nearest' })));
}

// cadrage au passage en plein cadre : la carte entière (ordinateur) ; au téléphone, elle remplit l'écran (après le cadrage
// sur les jetons ou la zone révélée, qui garde son centre)
const CADRE = new Set();
export function apresRendu(mapId, plein) {
  const id = `map-${mapId}`;
  const cle = `${id}:${plein ? 1 : 0}`;
  if (CADRE.has(cle)) return;
  CADRE.clear();
  CADRE.add(cle);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (plein && telephone()) stCover(id);
  }));
}
function bascule(mapId) { if (mapId) { stReset(`map-${mapId}`); CADRE.clear(); } }

/** Actions (curMap : carte affichée). */
export function pleinActions({ curMap }) {
  return {
    'c42-plein': (el, ctx) => {
      const on = !pleinActif();
      ecrire(PLEIN_CLE, on ? '1' : '0');
      bascule(curMap(ctx)?.id);
      app.render();
      ctx.announce?.(ctx.t(on ? 'c42.plein.entre' : 'c42.plein.sorti'));
      if (on) setTimeout(() => document.querySelector('.mj-map.ct-plein .ct-pz')?.focus({ preventScroll: true }), 0);
      else setTimeout(() => document.querySelector('.c42-plein-btn')?.focus({ preventScroll: true }), 0);
    },
    'c42-outils': (el, ctx) => { ctx.set({ c42outils: !outilsOuverts(ctx) }); },
    'c42-panneau': (el, ctx) => {
      const plein = pleinActif();
      const open = !panneauOuvert(ctx, plein, !!ctx.ui.ct);
      if (plein) ctx.set({ c42pan: open });
      else { ecrire(PANNEAU_CLE, open ? '' : '0'); app.render(); }
      // le cadre change de taille : le zoom se recale au prochain rendu
      setTimeout(() => globalThis.dispatchEvent?.(new Event('resize')), 0);
    },
  };
}

/** Échap quitte le plein cadre quand rien d'autre ne le prend (outil, repère, jeton choisi, fenêtre ouverte). */
let echap = false;
export function installEchap(curMap) {
  if (echap || typeof document === 'undefined') return;
  echap = true;
  globalThis.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || ev.defaultPrevented) return;
    const ctx = app.ctx();
    if (ctx?.view?.id !== 'carte' || !pleinActif()) return;
    if (ctx.ui.mode || ctx.ui.ct || ctx.ui.bt || ctx.ui.tok || ctx.ui.sel || document.querySelector('dialog[open]')) return;
    ev.preventDefault();
    ecrire(PLEIN_CLE, '0');
    bascule(curMap(ctx)?.id);
    app.render();
    ctx.announce?.(ctx.t('c42.plein.sorti'));
  });
}

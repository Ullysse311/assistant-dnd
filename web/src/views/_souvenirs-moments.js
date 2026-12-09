/* Quête accomplie (VP26) et butin qui s'ouvre (VP27) — 3.2, lot 9, chantier souvenirs-saison. Chargé à la demande
   (import()) par quetes.js et butin.js, au geste qui termine une quête ou ouvre un butin (et, pour une quête, chez ses
   participants quand le MJ la termine). Ordre et durées : _souvenirs-moments-logic.js.
   - Grand moment (3 à 6 s, passable d'un toucher, Échap ou « Passer ») par le compteur commun de l'appareil
     (_fss-moment.js sorteMoment : un au plus par minute, sinon un simple éclat ; réglage « Grands moments : un simple
     éclat » respecté) ; animations réduites ou coupées : version fixe (rien ne bouge, tout est posé, « Continuer »).
   - Quête : le parchemin se déroule, la cire tombe et le scelle, la récompense vole vers le sac (espace Perso), le
     compteur d'or s'égrène pièce par pièce ; « Carte souvenir » (VP15) pour une quête publiée au groupe.
   - Butin : le coffre s'ouvre, les objets sortent un à un avec la lueur de leur rareté (celle de la révélation du sac,
     _sac-revelation.js lueurRarete), l'or tombe et se compte. Un objet non identifié sort sans lueur ni rareté, sous le
     nom que le MJ lui a donné : son secret est gardé. Aucun hasard : c'est le butin du MJ.
   Une phrase pour les lecteurs d'écran à chaque moment. Rien n'est envoyé au serveur. */
import { t, th } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { icon } from '../core/icons.js';
import { announce, toast } from '../core/dom.js';
import { motionLevel } from '../core/theme.js';
import { play } from '../core/sound.js';
import { sorteMoment } from './_fss-moment.js';
import { lueurRarete } from './_sac-revelation.js';
import { modeMoment, planQuete, planButin, etapesCompteur, orDeRecompense, orDuButin, rareteDe, MAX_OBJETS } from './_souvenirs-moments-logic.js';

let cur = null; // { el, timers, onKey, retour }

function fermer() {
  if (!cur) return;
  const { el, timers, onKey, onDown, retour } = cur;
  cur = null;
  for (const x of timers) clearTimeout(x);
  document.removeEventListener('keydown', onKey, true);
  if (onDown) document.removeEventListener('pointerdown', onDown, true);
  el.classList.add('ssm-out');
  setTimeout(() => el.remove(), el.classList.contains('ssm-fixed') ? 0 : 320);
  try { retour?.focus?.({ preventScroll: true }); } catch (e) { /* élément parti */ }
}
/** Ferme le moment en cours (changement d'écran, test). */
export function fermerMoment() { fermer(); }

/** Mode du moment pour cet appareil, compté au compteur commun s'il est grand. */
function mode() {
  const motion = motionLevel();
  return modeMoment({ motion, gate: motion === 'normal' ? sorteMoment() : 'flash' });
}

/** Calque du moment (vide : l'appelant y écrit son gabarit aussitôt, avant tout affichage). */
function calque(cls, m, { labelId }) {
  fermer();
  const el = document.createElement('div');
  el.className = `ssm ${cls} ssm-${m}`;
  el.setAttribute('role', 'dialog');
  // version fixe : posée sans bloquer l'écran (un toucher ailleurs la ferme ET atteint ce qu'il visait, « Annuler » compris)
  el.setAttribute('aria-modal', m === 'fixed' ? 'false' : 'true');
  el.setAttribute('aria-labelledby', labelId);
  const retour = document.activeElement;
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(); } };
  document.addEventListener('keydown', onKey, true);
  el.addEventListener('click', (e) => {
    const x = e.target instanceof Element ? e.target : null;
    if (!x || x.closest('[data-ssm-souvenir]')) return;
    if (x.closest('[data-ssm-close]') || !x.closest('.ssm-in') || m === 'big') fermer();
  });
  const onDown = m === 'fixed' ? (e) => { const x = e.target instanceof Element ? e.target : null; if (!x || !x.closest('.ssm-in')) fermer(); } : null;
  if (onDown) document.addEventListener('pointerdown', onDown, true);
  document.body.appendChild(el);
  cur = { el, timers: [], onKey, onDown, retour };
  setTimeout(() => el.querySelector('[data-ssm-close]')?.focus({ preventScroll: true }), 40);
  return el;
}
const plus = (fn, ms) => { if (cur) cur.timers.push(setTimeout(fn, ms)); };

/** Compteur d'or qui s'égrène (texte exact à la fin) ; immédiat si la durée est nulle. */
function compter(el, total, duree, fmt) {
  if (!el) return;
  const pas = etapesCompteur(total);
  if (!duree || !pas.length) { el.textContent = fmt(total); return; }
  const dt = duree / pas.length;
  pas.forEach((v, i) => plus(() => { el.textContent = fmt(i === pas.length - 1 ? total : v); }, Math.round(i * dt)));
}

/** Point d'arrivée de l'envol : l'espace Perso (rail au PC, barre au téléphone), sinon le bas de l'écran. */
function cibleSac() {
  for (const a of document.querySelectorAll('[data-space="perso"]')) { const r = a.getBoundingClientRect(); if (r.width && r.height) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  return { x: innerWidth / 2, y: innerHeight - 30 };
}
function envol(el) {
  if (!el?.animate) return;
  const r = el.getBoundingClientRect();
  const c = cibleSac();
  el.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${c.x - (r.left + r.width / 2)}px, ${c.y - (r.top + r.height / 2)}px) scale(.3)`, opacity: 0 }], { duration: 800, easing: 'cubic-bezier(.5,0,.75,0)', fill: 'forwards' });
}

const fmtOr = (n) => t('ssm.gold', { n: new Intl.NumberFormat(t('ssm.locale'), { maximumFractionDigits: 2 }).format(n) });

// ------------------------------------------------------------ VP26 : quête accomplie
/**
 * Joue la quête accomplie. quest : entrée « quest » (titre, data.reward, data.participants, visibility).
 * o.names(ids) → noms des participants (carte souvenir) ; o.campaign : nom de la campagne. Rend le mode joué.
 */
export function jouerQuete(quest, { names = () => [], campaign = '' } = {}) {
  if (typeof document === 'undefined' || !quest) return 'none';
  const m = mode();
  const reward = String(quest.data?.reward || '').trim();
  const or = orDeRecompense(reward);
  const phrase = t('ssm.quest.sr', { title: quest.title || '' }) + (reward ? ` ${t('ssm.quest.srReward', { reward })}` : '');
  announce(phrase);
  if (m === 'flash') {
    const card = document.querySelector(`[data-qid="${CSS.escape(quest.id)}"]`);
    card?.animate?.([{ boxShadow: '0 0 0 0 transparent' }, { boxShadow: '0 0 0 4px var(--cire, var(--brand)), 0 0 22px 6px var(--or)' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 520, easing: 'ease-out' });
    toast(phrase, { type: 'ok' });
    play('ok');
    return 'flash';
  }
  const souv = quest.visibility === 'group';
  const el = calque('ssm-quete', m, { labelId: 'ssm-h' });
  el.innerHTML = `<div class="ssm-in">
      <div class="ssm-parch"><p class="ssm-k c-sc">${th('ssm.quest.kicker')}</p><h2 class="ssm-t" id="ssm-h">${esc(quest.title || '')}</h2>
        ${reward ? `<p class="ssm-reward"><span class="ssm-chip" data-ssm-fly>${icon('bag')}<span>${esc(reward)}</span></span></p>` : ''}
        ${or ? `<p class="ssm-or" aria-hidden="true">${icon('coin')}<b class="ssm-count">${esc(fmtOr(m === 'fixed' ? or : 0))}</b></p>` : ''}
        <span class="ssm-cachet" aria-hidden="true">${icon('check')}</span></div>
      <div class="ssm-acts">${souv ? `<button type="button" class="btn" data-ssm-souvenir>${icon('spark')}<span>${th('ss.card.make')}</span></button>` : ''}<button type="button" class="btn primary" data-ssm-close>${th(m === 'fixed' ? 'ssm.continue' : 'ssm.skip')}</button></div>
    </div>`;
  el.querySelector('[data-ssm-souvenir]')?.addEventListener('click', async () => {
    try {
      const s = await import('../core/souvenirs/index.js');
      fermer();
      await s.ouvrirSouvenir('quest', { title: quest.title, reward, participants: names(quest.data?.participants || []), visibility: quest.visibility, campaign, date: new Date().toLocaleDateString(t('ssm.locale')), key: quest.id });
    } catch (e) { toast(t('ss.card.fail'), { type: 'error' }); }
  });
  if (m === 'fixed') return 'fixed';
  play('ok');
  const plan = planQuete({ mode: 'big', recompense: !!reward, or });
  for (const p of plan) {
    if (p.temps === 'sceau') plus(() => { el.classList.add('ssm-scelle'); play('seal'); }, p.debut);
    else if (p.temps === 'envol') plus(() => envol(el.querySelector('[data-ssm-fly]')), p.debut);
    else if (p.temps === 'or') plus(() => compter(el.querySelector('.ssm-count'), or, p.duree, fmtOr), p.debut);
    else if (p.temps === 'fin') plus(fermer, p.debut + 1800);
  }
  return 'big';
}

// ------------------------------------------------------------ VP27 : butin qui s'ouvre
/**
 * Ouvre le butin. loot : entrée « loot » (titre, data.coins, data.items). nom(it) : nom affiché d'un objet (celui du MJ).
 * Rend le mode joué.
 */
export function jouerButin(loot, { nom = (it) => it.name } = {}) {
  if (typeof document === 'undefined' || !loot) return 'none';
  const m = mode();
  const items = (loot.data?.items || []).filter((it) => it && it.name);
  const or = orDuButin(loot.data?.coins || {});
  const montres = items.slice(0, MAX_OBJETS);
  const phrase = t('ssm.loot.sr', { title: loot.title || '', n: items.length }) + (or ? ` ${fmtOr(or)}.` : '');
  announce(phrase);
  if (m === 'flash') {
    document.querySelector(`[data-key="l-${CSS.escape(loot.id)}"]`)?.animate?.([{ boxShadow: '0 0 0 0 transparent' }, { boxShadow: '0 0 0 4px var(--or), 0 0 20px 6px var(--or)' }, { boxShadow: '0 0 0 0 transparent' }], { duration: 480, easing: 'ease-out' });
    toast(phrase, { type: 'ok' });
    return 'flash';
  }
  const li = (it, i) => {
    const r = rareteDe(it);
    const inconnu = !!it.unknown;
    return `<li class="ssm-obj${inconnu ? ' ssm-inconnu' : ''}" data-i="${i}"${r && r !== 'magic' ? ` data-rarity="${esc(r)}"` : ''}${r === 'magic' ? ' data-magic="1"' : ''}><b>${Number(it.qty) > 1 ? `${esc(it.qty)} × ` : ''}${esc(nom(it))}</b>${inconnu ? `<span class="ssm-tag">${th('ssm.loot.unknown')}</span>` : r && r !== 'magic' ? `<span class="ssm-tag">${th('g1.rarity.' + r)}</span>` : r === 'magic' ? `<span class="ssm-tag">${th('wiki.loot.magicShort')}</span>` : ''}</li>`;
  };
  const el = calque('ssm-butin', m, { labelId: 'ssm-h' });
  el.innerHTML = `<div class="ssm-in">
      <div class="ssm-coffre" aria-hidden="true"><span class="ssm-couvercle"></span><span class="ssm-caisse"></span><span class="ssm-lueur"></span></div>
      <p class="ssm-k c-sc">${th('ssm.loot.kicker')}</p><h2 class="ssm-t" id="ssm-h">${esc(loot.title || '')}</h2>
      ${montres.length ? `<ul class="ssm-objs">${montres.map(li).join('')}</ul>` : ''}${items.length > montres.length ? `<p class="small muted">${th('ssm.loot.more', { n: items.length - montres.length })}</p>` : ''}
      ${or ? `<p class="ssm-or">${icon('coin')}<b class="ssm-count">${esc(fmtOr(m === 'fixed' ? or : 0))}</b></p>` : ''}
      <div class="ssm-acts"><button type="button" class="btn primary" data-ssm-close>${th(m === 'fixed' ? 'ssm.continue' : 'ssm.skip')}</button></div>
    </div>`;
  if (m === 'fixed') { el.classList.add('ssm-ouvert'); for (const x of el.querySelectorAll('.ssm-obj')) x.classList.add('on'); return 'fixed'; }
  const plan = planButin({ mode: 'big', objets: montres, or });
  for (const p of plan) {
    if (p.temps === 'ouverture') plus(() => { el.classList.add('ssm-ouvert'); play('paper'); }, p.debut + 200);
    else if (p.temps === 'objet') plus(() => { const x = el.querySelector(`.ssm-obj[data-i="${p.i}"]`); if (!x) return; x.classList.add('on'); if (p.rarete) lueurRarete(x, p.rarete); }, p.debut);
    else if (p.temps === 'or') plus(() => { el.classList.add('ssm-pluie'); compter(el.querySelector('.ssm-count'), or, p.duree, fmtOr); }, p.debut);
    else if (p.temps === 'fin') plus(fermer, p.debut + 1500);
  }
  return 'big';
}

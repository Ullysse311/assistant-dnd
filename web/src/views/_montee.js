/* Montée de niveau cinématique (3.1, VP22, chantier heros-prestige) : chargé à la demande par core/cinema.js sur le
   « niveau gagné » d'un de mes personnages (une fois par niveau et par appareil, shared/montee.js).
   Cinq secondes plein écran : le portrait s'illumine, son cadre passe au métal du nouveau niveau (bronze, argent, or,
   enluminé : celui de VP3), les nouvelles aptitudes arrivent en cartes qui se retournent, « Niveau N » se grave. Un
   toucher, Échap ou « Passer » le ferment. Un grand moment au plus par minute (compteur commun, décidé par
   core/cinema.js) : au-delà, un simple éclat ; animations réduites ou coupées : version fixe (carte immobile, bouton
   « Continuer »). Une phrase pour les lecteurs d'écran dans tous les cas. Rien n'est envoyé au serveur. */
import { t, th, term, termText } from '../core/i18n.js';
import { esc } from '../core/util.js';
import { announce } from '../core/dom.js';
import { MONTEE_MS, MONTEE_ECLAT_MS, MONTEE_FIXE_MS, cartesMontee } from '../../../shared/montee.js';
import { portraitVitrine, cadreDuNiveau, chargerPortrait, titreTexte } from './_heros-portrait.js';
import { route } from '../core/router.js';

let cur = null; // { el, timer, onKey }

function fermer() {
  if (!cur) return;
  const { el, timer, onKey, onToast, retour } = cur;
  cur = null;
  clearTimeout(timer);
  document.removeEventListener('keydown', onKey, true);
  document.removeEventListener('click', onToast, true);
  el.classList.add('hr-lv-out');
  setTimeout(() => el.remove(), el.classList.contains('hr-lv-fixed') ? 0 : 380);
  try { retour?.focus?.({ preventScroll: true }); } catch (e) { /* élément parti */ }
}

/**
 * Joue la montée de niveau. mode : 'big' (grand moment), 'flash' (simple éclat), 'fixed' (version fixe).
 * @param {{ perso: any, from: number, to: number, features?: any[], mode?: 'big'|'flash'|'fixed' }} o
 */
export function jouerMontee({ perso, from, to, features = [], mode = 'big' }) {
  if (typeof document === 'undefined' || !perso) return null;
  fermer();
  const ctx = { cid: route().cid, t, th };
  const { cartes, plus } = cartesMontee(features);
  const liste = cartes.map((f) => termText(f.en, f.fr)).join(', ');
  announce(t('hp.lv.sr', { name: perso.name || '', n: to, list: liste ? t('hp.lv.srList', { list: liste }) : '' }));
  const metalAvant = cadreDuNiveau(from), metalApres = cadreDuNiveau(to);
  const vit = (lvl, metal) => portraitVitrine(ctx, { ...perso, level: lvl }, { taille: 'xl', cadre: metal });
  const titre = titreTexte(ctx, perso.vitrine);
  const el = document.createElement('div');
  el.className = `hr-lv hr-lv-${mode === 'fixed' ? 'fixed' : mode === 'flash' ? 'flash' : 'big'}`;
  el.dataset.metal = metalApres;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-labelledby', 'hr-lv-h');
  const cartesHtml = mode === 'flash' ? '' : `<ul class="hr-lv-cards" aria-label="${th('hp.lv.newFeatures')}">${cartes.map((f, i) => `<li class="hr-lv-card" style="--i:${i}"><span class="hr-lv-card-in"><span class="hr-lv-card-back" aria-hidden="true"></span><span class="hr-lv-card-face">${term(f.en, f.fr)}</span></span></li>`).join('')}${plus ? `<li class="hr-lv-more">${th('hp.lv.more', { n: plus })}</li>` : ''}</ul>`;
  el.innerHTML = `<div class="hr-lv-in">
      <div class="hr-lv-pt" data-from="${esc(metalAvant)}" data-to="${esc(metalApres)}">${vit(mode === 'big' ? from : to, mode === 'big' ? metalAvant : metalApres)}</div>
      <p class="hr-lv-name">${esc(perso.name || '')}${titre ? `<span class="hr-lv-title">${esc(titre)}</span>` : ''}</p>
      <h2 id="hr-lv-h" class="hr-lv-n" data-n="${Number(to) || ''}"><span class="hr-lv-k">${th('hp.lv.level')}</span> <span class="hr-lv-num">${Number(to) || ''}</span></h2>
      ${metalAvant !== metalApres ? `<p class="hr-lv-metal">${th('hp.lv.metal', { metal: t('hp.lv.m.' + metalApres) })}</p>` : ''}
      ${cartesHtml}
    </div>
    <div class="hr-lv-acts"><button type="button" class="btn hr-lv-souv" data-hr-lv-souvenir>${th('ss.card.make')}</button><button type="button" class="btn hr-lv-skip" data-hr-lv-skip>${th(mode === 'fixed' ? 'hp.lv.continue' : 'hp.lv.skip')}</button></div>`;
  const retour = document.activeElement;
  el.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    // 3.2 (VP15) : carte souvenir du niveau gagné (core/souvenirs/, chargée au geste), dessinée dans la famille du thème
    if (e.target.closest('[data-hr-lv-souvenir]')) {
      fermer();
      import('../core/souvenirs/index.js').then((m) => m.ouvrirSouvenir('level', { name: perso.name, level: to, classes: (perso.classes || []).map((c) => ({ name: c.name, level: c.level })), date: new Date().toLocaleDateString(t('ssm.locale')), key: `${perso.id}|${to}` })).catch(() => {});
      return;
    }
    fermer();
  });
  const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fermer(); } };
  document.addEventListener('keydown', onKey, true);
  // 4.0.2 (niveau-5) : le message de la montée reste au-dessus du moment (heros-montee.css) ; toucher son bouton
  // (« Annuler ») ferme le moment : on ne fête plus un niveau qu'on vient de défaire
  const onToast = (e) => { if (e.target instanceof Element && e.target.closest('#toasts button')) fermer(); };
  document.addEventListener('click', onToast, true);
  document.body.appendChild(el);
  const ms = mode === 'big' ? MONTEE_MS : mode === 'flash' ? MONTEE_ECLAT_MS : MONTEE_FIXE_MS;
  cur = { el, onKey, onToast, retour, timer: setTimeout(fermer, ms) };
  // le cadre passe au nouveau métal pendant l'illumination
  if (mode === 'big') {
    setTimeout(() => {
      const pt = el.querySelector('.hr-lv-pt');
      if (!pt || !el.isConnected) return;
      pt.innerHTML = vit(to, metalApres);
      pt.classList.add('hr-lv-metal-on');
    }, 1300);
  }
  // le vrai portrait de VP3, s'il arrive pendant le moment, remplace le remplaçant
  chargerPortrait(() => { const pt = el.querySelector('.hr-lv-pt'); if (pt && el.isConnected) pt.innerHTML = vit(to, metalApres); });
  setTimeout(() => el.querySelector('[data-hr-lv-skip]')?.focus({ preventScroll: true }), 40);
  return el;
}
/** Ferme le moment en cours (changement d'écran, test). */
export function fermerMontee() { fermer(); }

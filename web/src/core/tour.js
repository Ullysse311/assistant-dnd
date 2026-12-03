/* Visite des nouveautés de la 2.0 : trois écrans (navigation, bandeau du personnage, le reste), FR/EN, au premier
   lancement de la 2.0 sur un compte (préférence tour20), rejouable depuis le menu de l'en-tête et depuis Aide
   (action globale « tour-open »). Pas d'ouverture automatique en mode démo ni pendant les tests (?mock, ?e2e),
   sauf avec ?tour=1. */
import { th, termText } from './i18n.js';
import { esc } from './util.js';
import { icon } from './icons.js';
import { sheet, topSheet } from './dom.js';
import { setUserPrefs, userPrefs } from './prefs.js';

const N = 3;
let shownThisSession = false;
let open = null;

const auto = () => {
  if (typeof location === 'undefined') return false;
  const p = new URLSearchParams(location.search);
  if (p.has('tour')) return true;
  return !p.has('mock') && !p.has('e2e');
};

/** Petites maquettes (HTML + variables du thème) : pas d'image, pas de texte dans une image. */
function figure(i) {
  if (i === 0) {
    const sp = [['spCandle', 'soir'], ['spQuill', 'perso'], ['spBook', 'compagnie'], ['spCompass', 'marches'], ['spMore', 'plus']];
    return `<div class="tour-fig tour-fig-nav" aria-hidden="true"><div class="tour-subtabs"><span class="on">${th('nav.wiki')}</span><span>${th('nav.quetes')}</span><span>${th('nav.chronologie')}</span></div>
      <div class="tour-page"><i></i><i></i><i></i></div>
      <div class="tour-bar">${sp.map(([ic, id], k) => `<span class="${k === 2 ? 'on' : ''}">${icon(ic)}<small>${th('fd.space.' + id + '.short')}</small></span>`).join('')}</div></div>`;
  }
  if (i === 1) {
    return `<div class="tour-fig tour-fig-hud" aria-hidden="true"><div class="hud hud-demo"><div class="hud-main"><span class="hud-hp tone-ok"><span class="hud-name">Tobin</span><span class="hud-hpn"><b class="num">23</b><small class="num">/31</small><em class="num">+5</em></span><span class="hud-bar"><i class="hud-bar-hp" style="width:74%"></i></span></span>
      <span class="hud-stats"><span class="hud-stat hud-ac">${icon('shield')}<span><small>${th('fd.hud.ac')}</small><b class="num">16</b></span></span><span class="hud-stat hud-insp on">${icon('star')}</span></span></div>
      <div class="hud-states"><span class="hud-chip">${icon('condPoisoned')}<span>${esc(termText('Poisoned', 'Empoisonné'))}</span></span></div></div></div>`;
  }
  return `<ul class="tour-list">${['a', 'b', 'c', 'd'].map((k, j) => `<li>${icon(['search', 'undo', 'night', 'brush'][j])}<span>${th('fd.tour.3.' + k)}</span></li>`).join('')}</ul>`;
}

function body(i) {
  const n = i + 1;
  return `<div class="tour" data-step="${n}">
    <p class="tour-step" aria-live="polite">${th('fd.tour.step', { i: n, n: N })}</p>
    <h3 class="tour-t" id="tour-t-${n}" tabindex="-1">${th(`fd.tour.${n}.t`)}</h3>
    ${figure(i)}
    ${i < 2 ? `<p>${th(`fd.tour.${n}.b`)}</p><p class="hint">${th(`fd.tour.${n}.c`)}</p>` : ''}
    <ol class="tour-dots" aria-hidden="true">${Array.from({ length: N }, (_, k) => `<li class="${k === i ? 'on' : ''}"></li>`).join('')}</ol></div>`;
}
function foot(i) {
  return `${i === 0 ? `<button type="button" class="btn ghost" data-tour="skip">${th('fd.tour.skip')}</button>` : `<button type="button" class="btn ghost" data-tour="prev">${icon('chevl')}<span>${th('fd.tour.prev')}</span></button>`}
    <button type="button" class="btn primary" data-tour="${i < N - 1 ? 'next' : 'done'}">${i < N - 1 ? `<span>${th('fd.tour.next')}</span>${icon('chev')}` : `${icon('check')}<span>${th('fd.tour.done')}</span>`}</button>`;
}

/** Ouvre la visite (premier écran). */
export function openTour() {
  if (open) return open;
  let i = 0;
  const s = sheet({
    title: `${icon('tour')} ${th('fd.tour.title')}`, cls: 'tour-sheet', body: body(0), foot: foot(0),
    onClose: () => { open = null; if (!userPrefs().tour20) setUserPrefs({ tour20: true }); },
  });
  open = s;
  const f = s.el.querySelector('.sheet-f');
  const show = (k) => {
    i = Math.max(0, Math.min(N - 1, k));
    s.setBody(body(i));
    f.innerHTML = foot(i);
    requestAnimationFrame(() => s.el.querySelector('.tour-t')?.focus({ preventScroll: true }));
  };
  f.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tour]');
    if (!b) return;
    const a = b.dataset.tour;
    if (a === 'next') show(i + 1);
    else if (a === 'prev') show(i - 1);
    else s.close(true);
  });
  // flèches gauche/droite pour passer d'un écran à l'autre
  s.el.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowRight' && i < N - 1) { e.preventDefault(); show(i + 1); }
    if (e.key === 'ArrowLeft' && i > 0) { e.preventDefault(); show(i - 1); }
  });
  return s;
}

/** Après un rendu : ouvre la visite une fois si le compte ne l'a jamais vue (jamais pendant l'accueil d'un nouveau joueur). */
export function maybeTour(ctx) {
  if (shownThisSession || !auto() || ctx.prefs?.tour20 || ctx.view?.id === 'accueil') return;
  shownThisSession = true;
  setTimeout(() => {
    if (topSheet() || document.querySelector('dialog[open]')) { shownThisSession = false; return; }
    openTour();
  }, 700);
}

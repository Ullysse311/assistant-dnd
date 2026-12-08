/* Sorts en cartes (3.1, lot 5, chantier fiche-sac-sorts, JO2 et VP9 « sorts en cartes avec un motif par école »).
   - Chaque sort est une carte : motif original de son école (dessiné ici, rien d'un éditeur), niveau en gemme, nom,
     temps et portée, concentration et rituel ; « Lancer » et « Préparé » sont les mêmes boutons que la liste (mêmes
     actions, mêmes règles) ; le nom ouvre la carte entière (texte du SRD).
   - « Prêts » : le jeu des sorts préparés ; « Mes sorts » : le jeu et la réserve côte à côte ; à la souris ou au stylet,
     glisser une carte de la réserve vers le jeu la prépare (et inversement) ; au doigt et au clavier, son bouton
     « Préparé » ; le moteur vérifie le nombre préparable (sur l'appareil, puis sur le serveur : spellPrepare).
   - Lancer : la carte passe en plein écran (grand moment compté, _fss-moment.js), la gemme de l'emplacement dépensé
     s'éteint ; « un simple éclat » si un grand moment vient d'avoir lieu ou si le joueur l'a réglé ; rien ne bouge
     avec « Animations : Aucune ».
   La logique (école, portée, gemmes, geste de préparation) est dans _sorts-cartes-logic.js. */
import { esc } from '../core/util.js';
import { t, th, termText } from '../core/i18n.js';
import { icon } from '../core/icons.js';
import { sheet as openSheet } from '../core/dom.js';
import { peekKnown } from './_peek.js';
import { spellName, spellBrief, spellCardHtml, spellLevelText } from './_perso-ui.js';
import { ecoleDe, preparable, gestePreparation, gemmeEteinte, motifEcole } from './_sorts-cartes-logic.js';
import { sorteMoment, dire } from './_fss-moment.js';

/**
 * Une carte de sort. opts : { classId, own, mode ('ready' | 'all'), full, drag (glisser pour préparer) }.
 * Les boutons « Lancer » et « Préparé » portent les mêmes data-a que la liste (g2-cast, g2-prep).
 */
export function carteHtml(ctx, v, { classId = '', own = false, mode = 'ready', full = false, drag = false } = {}) {
  const key = `${classId || 'x'}-${v.id}`;
  const k = ecoleDe(v);
  const nom = termText(v.en, v.fr);
  const acts = [];
  if (own) {
    const can = v.cast?.ok;
    const why = v.cast?.reason === 'not-prepared' ? t('g2.sp.whyNotPrepared') : v.cast?.reason === 'no-slot' ? t('g2.sp.whyNoSlot') : '';
    acts.push(`<button type="button" class="btn sm${can ? ' primary' : ''} fsc-lancer" data-a="g2-cast" data-id="${esc(v.id)}" data-cls="${esc(classId)}"${v.ghost ? ' data-ghost="1"' : ''}${can ? '' : ` aria-disabled="true" title="${esc(why)}"`} aria-label="${esc(t('fss.sp.castLong', { name: nom }))}">${icon('wand')}<span>${th('g2.sp.cast')}</span></button>`);
    if (mode === 'all' && preparable(v, classId)) {
      const on = !!v.entry?.prepared;
      acts.push(`<button type="button" class="chip fsc-prep${on ? ' on' : ''}" aria-pressed="${on}" data-a="g2-prep" data-id="${esc(v.id)}" data-cls="${esc(classId)}"${!on && full ? ` aria-disabled="true" title="${esc(t('g2.sp.fullHint'))}"` : ''} aria-label="${esc(t('fss.sp.prepLong', { name: nom }))}">${icon('check')}<span>${th('g2.sp.prepared')}</span></button>`);
    }
  }
  const marques = [v.conc ? `<span class="fsc-m" title="${esc(termText('Concentration', 'Concentration'))}">${icon('focus')}<span class="sr">${esc(termText('Concentration', 'Concentration'))}</span></span>` : '',
    v.ritual ? `<span class="fsc-m" title="${esc(termText('Ritual', 'Rituel'))}">${icon('clock')}<span class="sr">${esc(termText('Ritual', 'Rituel'))}</span></span>` : '',
    v.ghost || v.entry?.always ? `<span class="pill ok">${th('g2.sp.always')}</span>` : ''].join('');
  const ecole = v.school ? termText(v.school, v.schoolFr) : '';
  return `<li class="fsc-carte${v.entry?.prepared || v.ghost || v.entry?.always ? ' prep' : ''}" data-key="sc-${esc(key)}" data-ecole="${k || 'autre'}" data-niveau="${v.level}"${drag && own && preparable(v, classId) ? ` data-fsc-drag="${esc(v.id)}" data-cls="${esc(classId)}"` : ''}>
    <span class="fsc-motif" aria-hidden="true">${motifEcole(k)}</span>
    <div class="fsc-tete"><span class="fsc-niv" aria-hidden="true">${v.level || '✦'}</span>
      <button type="button" class="fsc-nom" data-a="fsc-ouvrir" data-id="${esc(v.id)}" data-cls="${esc(classId)}" aria-haspopup="dialog"${peekKnown(ctx, 'sort', v.id, [v.en])}>${spellName(v)}</button></div>
    <span class="fsc-ecole small">${esc([spellLevelText(v.level), ecole].filter(Boolean).join(' · '))}</span>
    <span class="fsc-bref small">${esc(spellBrief(v))}</span>
    ${marques ? `<span class="fsc-marques">${marques}</span>` : ''}
    ${acts.length ? `<span class="fsc-acts">${acts.join('')}</span>` : ''}</li>`;
}

/** Jeu de cartes groupé par niveau (sorts mineurs d'abord). */
export function jeuHtml(ctx, items, opts, emptyKey) {
  if (!items.length) return `<p class="muted g2-empty">${th(emptyKey)}</p>`;
  const by = new Map();
  for (const v of items) { if (!by.has(v.level)) by.set(v.level, []); by.get(v.level).push(v); }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([lv, list]) => `<h3 class="g2-lvh fsc-lvh" data-key="clvh-${lv}">${esc(spellLevelText(lv))} <small class="muted">${list.length}</small></h3><ul class="fsc-jeu" data-key="clv-${lv}">${list.map((v) => carteHtml(ctx, v, opts)).join('')}</ul>`).join('');
}

/**
 * « Mes sorts » en cartes : le jeu préparé (zone « on ») et la réserve (zone « off ») ; glisser d'une zone à l'autre.
 * st : spellStatus de la classe (compte et maximum préparables).
 */
export function preparerHtml(ctx, jeu, reserve, st, opts) {
  const max = st.prepared.max;
  const n = st.prepared.count;
  const plein = max !== null && n >= max;
  const compte = max !== null ? `<span class="pill${n > max ? ' warn' : n === max ? ' ok' : ' line'}">${th('fss.sp.count', { n, max })}</span>` : '';
  const o = { ...opts, mode: 'all', drag: true, full: plein };
  const zone = (z, titre, items, vide) => `<section class="fsc-zone fsc-z-${z}${z === 'on' && plein ? ' plein' : ''}" data-fsc-drop="${z}" data-key="fz-${z}" aria-labelledby="fsc-z-${z}-h">
      <div class="fsc-zone-h"><h3 id="fsc-z-${z}-h">${th(titre)}</h3>${z === 'on' ? compte : ''}</div>
      ${items.length ? `<ul class="fsc-jeu">${items.map((v) => carteHtml(ctx, v, o)).join('')}</ul>` : `<p class="muted small fsc-vide">${th(vide)}</p>`}</section>`;
  return `<div class="fsc-prepa" data-key="fsc-prepa">${zone('on', 'fss.sp.deck', jeu, 'fss.sp.deckEmpty')}${zone('off', 'fss.sp.pool', reserve, 'fss.sp.poolEmpty')}</div>
    ${opts.own ? `<p class="hint fsc-aide">${th('fss.sp.dragHint')}</p>` : ''}`;
}

/** Carte entière (texte du SRD) dans une feuille : le nom d'une carte l'ouvre. */
export function ouvrirCarte(ctx, v) {
  const k = ecoleDe(v);
  const body = `<div class="fsc-pleine" data-ecole="${k || 'autre'}"><span class="fsc-motif fsc-motif-l" aria-hidden="true">${motifEcole(k)}</span>
    <p class="fsc-ecole">${esc([spellLevelText(v.level), v.school ? termText(v.school, v.schoolFr) : ''].filter(Boolean).join(' · '))}</p>${spellCardHtml(v)}</div>`;
  return openSheet({ title: `${icon('wand')} ${spellName(v)}`, body, foot: `<button type="button" class="btn ghost" data-close>${th('ui.close')}</button>`, cls: 'fsc-feuille', label: termText(v.en, v.fr) });
}

// ------------------------------------------------------------ lancer : plein écran et gemme qui s'éteint
/**
 * Gemme de l'emplacement dépensé, dans la carte des emplacements de l'écran : elle brille puis s'éteint (animation
 * du navigateur sur son ::before, qui survit aux rendus de la page ; sans mouvement si les animations sont réduites).
 */
function eteindreGemme(g, doux) {
  if (!g) return;
  setTimeout(() => {
    const row = document.querySelector(g.kind === 'pact' ? '.g2-slots [data-key="sl-pact"]' : `.g2-slots [data-key="sl-${g.level}"]`);
    const gem = /** @type {HTMLElement|undefined} */ (row?.querySelectorAll('.esp-pip-b')[g.index]);
    if (!gem?.animate) return;
    const tour = (x) => (doux ? 'rotate(45deg) scale(.82)' : `rotate(45deg) scale(${x})`);
    gem.animate([
      { background: 'color-mix(in oklch, var(--brand) 40%, #fff)', boxShadow: '0 0 16px 4px var(--brand)', transform: tour(1.15) },
      { boxShadow: '0 0 4px 1px color-mix(in oklch, var(--brand) 40%, transparent)', offset: 0.6 },
      { background: 'transparent', boxShadow: 'none', transform: tour(0.82) },
    ], { duration: 1200, easing: 'ease-out', pseudoElement: '::before' });
  }, 150); // après le rendu de la fiche mise à jour
}

/**
 * Après un « Lancer » réussi : carte en plein écran (grand moment) ou éclat, gemme qui s'éteint.
 * avant / apres : derive() de la fiche avant et après. Rend ce qui a été joué ('big' | 'flash' | 'none').
 */
export function lancerEnGrand(v, avant, apres) {
  if (typeof document === 'undefined') return 'none';
  const g = gemmeEteinte(avant, apres);
  const nom = termText(v.en, v.fr);
  const reste = g ? (g.kind === 'pact' ? apres.pact.max - apres.pact.used : (() => { const s = apres.slots.find((x) => x.level === g.level); return s ? s.max + s.extra - s.used : 0; })()) : null;
  const phrase = g ? t(g.kind === 'pact' ? 'fss.sp.castPact' : 'fss.sp.castSlot', { name: nom, n: g.level, left: reste }) : t('fss.sp.cast', { name: nom });
  dire(phrase);
  const sorte = sorteMoment();
  if (sorte === 'none') return 'none';
  if (sorte === 'flash') { eteindreGemme(g, true); return 'flash'; }
  const k = ecoleDe(v);
  const gemmes = g ? `<span class="fsc-l-gemmes" aria-hidden="true">${Array.from({ length: Math.min(9, g.max) }, (_, i) => `<i class="${i < g.index ? 'on' : i === g.index ? 'part' : ''}"></i>`).join('')}</span>` : '';
  const layer = document.createElement('div');
  layer.className = 'fsc-lance';
  layer.setAttribute('role', 'presentation');
  layer.innerHTML = `<div class="fsc-l-carte" data-ecole="${k || 'autre'}"><span class="fsc-l-motif" aria-hidden="true">${motifEcole(k)}</span>
    <span class="fsc-l-k">${esc(t('fss.sp.castKicker'))}</span><b class="fsc-l-n">${esc(nom)}</b>
    <span class="fsc-l-e">${esc([spellLevelText(v.level), v.school ? termText(v.school, v.schoolFr) : ''].filter(Boolean).join(' · '))}</span>
    ${g ? `<span class="fsc-l-s">${esc(t(g.kind === 'pact' ? 'fss.sp.slotPact' : 'fss.sp.slotLevel', { n: g.level, left: reste }))}</span>${gemmes}` : ''}</div>`;
  document.body.appendChild(layer);
  let fini = false;
  const fin = () => {
    if (fini) return;
    fini = true;
    document.removeEventListener('keydown', touche, true);
    layer.classList.add('out');
    setTimeout(() => layer.remove(), 360);
    eteindreGemme(g, false);
  };
  const touche = (e) => { if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fin(); } };
  layer.addEventListener('click', fin);
  document.addEventListener('keydown', touche, true);
  setTimeout(fin, 2800);
  return 'big';
}

// ------------------------------------------------------------ glisser pour préparer (souris, stylet)
let installe = false;
let courant = null; // { ctx, trouver(id, classId) → modèle du sort, preparer(v, classId, on) }
/** À appeler à chaque rendu de « Mes sorts » en cartes. */
export function brancherGlisserSorts(o) {
  courant = o;
  if (installe || typeof document === 'undefined') return;
  installe = true;
  let g = null;
  const fin = () => {
    if (!g) return;
    g.ghost?.remove();
    document.querySelectorAll('.fsc-zone.fsc-ok, .fsc-zone.fsc-over').forEach((el) => el.classList.remove('fsc-ok', 'fsc-over'));
    document.documentElement.classList.remove('fsc-glisse');
    g = null;
  };
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || (e.pointerType !== 'mouse' && e.pointerType !== 'pen') || !courant) return;
    const src = /** @type {Element} */ (e.target).closest?.('[data-fsc-drag]');
    if (!src || /** @type {Element} */ (e.target).closest('button:not(.fsc-nom), a, input, select')) return;
    g = { id: src.getAttribute('data-fsc-drag'), cls: src.getAttribute('data-cls') || '', x: e.clientX, y: e.clientY, ghost: null, over: null, from: src.closest('[data-fsc-drop]')?.getAttribute('data-fsc-drop') };
  });
  document.addEventListener('pointermove', (e) => {
    if (!g) return;
    if (!g.ghost) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 8) return;
      const v = courant.trouver(g.id, g.cls);
      if (!v) { g = null; return; }
      g.ghost = document.createElement('div');
      g.ghost.className = 'fsc-ghost';
      g.ghost.textContent = termText(v.en, v.fr);
      g.ghost.setAttribute('aria-hidden', 'true');
      document.body.appendChild(g.ghost);
      document.documentElement.classList.add('fsc-glisse');
      document.querySelector(`.fsc-zone[data-fsc-drop="${g.from === 'on' ? 'off' : 'on'}"]`)?.classList.add('fsc-ok');
    }
    g.ghost.style.transform = `translate(${e.clientX + 12}px, ${e.clientY + 12}px)`;
    if (e.clientY < 56) window.scrollBy(0, -16); else if (e.clientY > window.innerHeight - 56) window.scrollBy(0, 16);
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-fsc-drop]') || null;
    if (over !== g.over) { g.over?.classList.remove('fsc-over'); g.over = over; }
    over?.classList.add('fsc-over');
  });
  document.addEventListener('pointerup', (e) => {
    if (!g) return;
    const moved = !!g.ghost;
    const zone = moved ? document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-fsc-drop]')?.getAttribute('data-fsc-drop') : null;
    const { id, cls } = g;
    fin();
    if (!moved) return;
    const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    document.addEventListener('click', stop, { capture: true, once: true });
    setTimeout(() => document.removeEventListener('click', stop, { capture: true }), 0);
    const v = zone && courant ? courant.trouver(id, cls) : null;
    const geste = v ? gestePreparation(v, cls, zone) : null;
    if (geste) courant.preparer(v, cls, geste.on);
  });
  document.addEventListener('pointercancel', fin);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fin(); });
}

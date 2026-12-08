/* Moteur des écrans disposables (tableau de bord, écran du MJ) : modèles de départ, cadre d'un panneau en mode
   « Personnaliser » (poignée, monter, descendre, taille, masquer, retirer), glisser-déposer au pointeur (souris, doigt,
   stylet ; aucune bibliothèque) et déplacement au clavier.
   Le modèle des vues (une disposition = plusieurs vues, dont « Par défaut ») est dans shared/layouts.js, commun au
   serveur qui le valide : préférence de campagne `dashboard` (et `ecranMj` pour l'écran du MJ). */
import { esc } from './util.js';
import { t, th } from './i18n.js';
import { icon } from './icons.js';
import { SIZES, normalizeLayout, activePage, addPage, replaceWidgets, newLayout, mkWidgets } from '../../../shared/layouts.js';

export { SIZES, activePage, addPage };
export {
  addWidget, removeWidget, resizeWidget, moveWidget, toggleWidget, collapseWidget, renamePage, removePage, setActive, duplicatePage,
  setPageLayout, replaceWidgets, exportView, parseView, defaultPage, canAddPage, setStart, startPageId, LIMITS,
} from '../../../shared/layouts.js';
/** Copie normalisée (v2) d'une disposition, ou null : tolère les données anciennes (v1) ou partielles. */
export const normalize = (d) => normalizeLayout(d);

/** Modèles de départ. Un type de module encore absent du registre est gardé mais n'apparaît qu'en mode « Personnaliser ». */
export const TEMPLATES = [
  { id: 'papier', icon: 'feather', widgets: [['notes', 'l'], ['quetes', 'm'], ['des', 's'], ['session', 's']] },
  { id: 'combat', icon: 'sword', widgets: [['perso', 'l'], ['des', 'm'], ['initiative', 'm'], ['etats', 's']] },
  { id: 'complet', icon: 'grid', widgets: [['perso', 'm'], ['des', 's'], ['session', 's'], ['quetes', 'm'], ['notes', 'm'], ['journal', 'l'], ['groupe', 'm']] },
  { id: 'chroniqueur', icon: 'scroll', widgets: [['journal', 'l'], ['notes', 'm'], ['quetes', 'm'], ['pnj', 'm'], ['chronologie', 'm']] },
  { id: 'mj', icon: 'castle', roles: ['gm'], widgets: [['initiative', 'l'], ['groupe', 'm'], ['pnj', 'm'], ['notes', 'm'], ['butin', 's'], ['des', 's']] },
];
/** Modèle de la vue « Par défaut » quand on ne sait pas d'où elle vient (dispositions de la 2.1) : selon le rôle. */
export const roleTemplate = (role) => (role === 'gm' ? 'mj' : 'complet');
/** Panneaux d'origine d'une vue (Réinitialiser) : son modèle, la vue proposée par le MJ copiée, sinon le modèle du rôle. */
export function originWidgets(page, { role, gmTemplates = [] } = {}) {
  const m = /^(tpl|gm):(.+)$/.exec(page?.from || '');
  if (m?.[1] === 'gm') { const g = gmTemplates.find((x) => x.id === m[2]); if (g) return g.view.widgets; }
  const tpl = TEMPLATES.find((x) => x.id === (m?.[1] === 'tpl' ? m[2] : null)) || (page?.def ? TEMPLATES.find((x) => x.id === roleTemplate(role)) : null);
  return tpl ? tpl.widgets : null;
}
/** Nom affiché d'une vue : « Par défaut » pour la première (traduit, jamais renommée), sinon son nom. */
export const pageLabel = (p) => (p?.def ? t('lay.default') : p?.name || t('dash.untitled'));

/** Tableau neuf à partir d'un modèle (mode 'new' : ajoute une vue ; 'replace' : remplace la vue active). */
export function applyTemplate(d, tplId, mode = 'new') {
  const tpl = TEMPLATES.find((x) => x.id === tplId);
  if (!tpl) return d;
  if (!d) return newLayout(mkWidgets(tpl.widgets), { from: `tpl:${tpl.id}` });
  if (mode === 'replace') return replaceWidgets(d, d.active, tpl.widgets, { from: `tpl:${tpl.id}` });
  return addPage(d, t(`dash.tpl.${tpl.id}`), tpl.widgets, { from: `tpl:${tpl.id}` });
}

/** Mini-aperçu d'un modèle (pavés aux tailles des modules). */
export const templatePreview = (tpl) => `<span class="tpl-mini" aria-hidden="true">${(tpl.widgets || []).map((x) => `<i class="${Array.isArray(x) ? x[1] : x.size || 'm'}"></i>`).join('')}</span>`;

// ------------------------------------------------------------ panneaux repliés
/** Panneaux repliés ouverts pour un coup d'œil (le temps de la visite, sans toucher à la vue enregistrée). */
const peeks = new Set();
export const togglePeek = (wid) => { if (peeks.has(wid)) peeks.delete(wid); else peeks.add(wid); return peeks.has(wid); };
/** Panneau montré replié : réglé replié, pas masqué, et pas ouvert pour un coup d'œil (toujours replié en mode « Personnaliser »). */
export const isFolded = (w, editing) => !!w?.collapsed && !w.hidden && (editing || !peeks.has(w.id));
/** Panneau replié ouvert pour un coup d'œil : bouton « Replier » à glisser dans son en-tête. */
export const peekButton = (w, title) => (w?.collapsed && peeks.has(w.id) ? `<button type="button" class="iconbtn sm wd-peek" data-a="w-peek" aria-expanded="true" aria-label="${th('lay.foldOf', { title })}" title="${th('lay.fold')}">${icon('chevu')}</button>` : '');
/** En-tête d'un panneau replié : son titre, et un bouton pour l'ouvrir (hors mode « Personnaliser »). */
function foldedHead({ title, iconName, editing, hid }) {
  const inner = `${icon(iconName || 'grid')}<span>${esc(title)}</span>`;
  return editing
    ? `<h2 id="${hid}" class="wd-fold-h">${inner}</h2>`
    : `<h2 id="${hid}" class="wd-fold-h"><button type="button" class="wd-fold" data-a="w-peek" aria-expanded="false">${inner}<span class="sr"> · ${th('lay.foldedSay')}</span>${icon('chevd', 'wd-fold-chev')}</button></h2>`;
}
const foldedNote = (title) => `<p class="lay-hidden-note">${icon('chevd')}<span>${th('lay.foldedNote', { title })}</span></p>`;

/**
 * Outils d'un panneau en mode « Personnaliser » : poignée (glisser, ou flèches au clavier), monter, descendre, tailles,
 * replier, masquer ou afficher, retirer (removable). w : { id, size, hidden, collapsed }.
 */
export function toolsHtml({ w, title, index, count, sizes = SIZES, removable = true, free = null }) {
  // 3.0 (UX3) grille libre : la poignée déplace (flèches) ou agrandit (Maj + flèches) ; la poignée d'angle agrandit
  if (free === 'grid' && !w.hidden) {
    return `<div class="wd-tools" role="group" aria-label="${th('dash.toolsFor', { title })}">
      <span class="row nowrap"><button type="button" class="iconbtn sm wd-grip" data-a="w-noop" data-keys="grip" aria-label="${th('lay.free.grip', { title, x: w.x + 1, y: w.y + 1, w: w.w, h: w.h })}" aria-describedby="free-help">${icon('grip')}</button>
        <span class="small lay-pos" aria-hidden="true">${th('lay.free.pos', { x: w.x + 1, y: w.y + 1, w: w.w, h: w.h })}</span></span>
      <span class="row nowrap">${foldHide(w, title)}</span>
    </div>`;
  }
  // grille libre à la tablette ou au téléphone : les panneaux suivent l'ordre de leurs places (réglées sur un écran large)
  if (free === 'flow' || free === 'grid') return `<div class="wd-tools" role="group" aria-label="${th('dash.toolsFor', { title })}"><span class="row nowrap">${foldHide(w, title)}</span></div>`;
  return `<div class="wd-tools" role="group" aria-label="${th('dash.toolsFor', { title })}">
      <span class="row nowrap">
        <button type="button" class="iconbtn sm wd-grip" data-a="w-noop" data-keys="grip" aria-label="${th('dash.grip', { title, pos: index + 1, n: count })}" aria-describedby="dash-help">${icon('grip')}</button>
        <button type="button" class="iconbtn sm" data-a="w-move" data-d="-1" aria-label="${th('dash.moveUp', { title })}"${index === 0 ? ' disabled' : ''}>${icon('up')}</button>
        <button type="button" class="iconbtn sm" data-a="w-move" data-d="1" aria-label="${th('dash.moveDown', { title })}"${index === count - 1 ? ' disabled' : ''}>${icon('down')}</button>
      </span>
      <span class="seg sm" role="radiogroup" aria-label="${th('dash.size', { title })}">${sizes.map((s) => `<label><input type="radio" name="sz-${esc(w.id)}" value="${s}" data-a="w-size"${w.size === s ? ' checked' : ''}><span title="${th('dash.size.' + s)}">${th('dash.sizeShort.' + s)}<span class="sr"> ${th('dash.size.' + s)}</span></span></label>`).join('')}</span>
      <span class="row nowrap">
        <button type="button" class="iconbtn sm${w.collapsed ? ' on' : ''}" data-a="w-fold" aria-pressed="${!!w.collapsed}" aria-label="${th('lay.foldOf', { title })}" title="${th(w.collapsed ? 'lay.folded' : 'lay.fold')}"${w.hidden ? ' disabled' : ''}>${icon(w.collapsed ? 'chevd' : 'chevu')}</button>
        <button type="button" class="iconbtn sm${w.hidden ? ' on' : ''}" data-a="w-hide" aria-pressed="${!!w.hidden}" aria-label="${th('lay.hideOf', { title })}" title="${th(w.hidden ? 'lay.hidden' : 'lay.hide')}">${icon(w.hidden ? 'eyeoff' : 'eye')}</button>
        ${removable ? `<button type="button" class="iconbtn sm" data-a="w-remove" aria-label="${th('dash.remove', { title })}">${icon('trash')}</button>` : ''}
      </span>
    </div>`;
}
/** Replier et masquer (outils communs à toutes les dispositions). */
function foldHide(w, title) {
  return `<button type="button" class="iconbtn sm${w.collapsed ? ' on' : ''}" data-a="w-fold" aria-pressed="${!!w.collapsed}" aria-label="${th('lay.foldOf', { title })}" title="${th(w.collapsed ? 'lay.folded' : 'lay.fold')}"${w.hidden ? ' disabled' : ''}>${icon(w.collapsed ? 'chevd' : 'chevu')}</button>
        <button type="button" class="iconbtn sm${w.hidden ? ' on' : ''}" data-a="w-hide" aria-pressed="${!!w.hidden}" aria-label="${th('lay.hideOf', { title })}" title="${th(w.hidden ? 'lay.hidden' : 'lay.hide')}">${icon(w.hidden ? 'eyeoff' : 'eye')}</button>`;
}
/** Panneau masqué, montré seulement en mode « Personnaliser » (sans son contenu : rien n'est chargé pour lui). */
const hiddenBody = (title) => `<p class="lay-hidden-note">${icon('eyeoff')}<span>${th('lay.hiddenNote', { title })}</span></p>`;

/**
 * HTML d'un module dans la grille du tableau de bord.
 * w : { id, type, size, hidden }, def : module du registre (ou undefined), out : { title, tools, body } déjà calculé
 * editing : affiche la barre d'outils, index / count : position.
 */
export function widgetFrame({ w, def, out, editing, index, count, note = '' }) {
  const title = out?.title || (def ? t(def.title) : t('dash.unknown', { id: w.id }));
  const tools = editing ? toolsHtml({ w, title, index, count, sizes: def?.sizes || SIZES }) : '';
  const hid = w.hidden ? ' wd-hidden' : '';
  if (!def) {
    return `<section class="wd wd-${w.size} wd-ghost wd-placeholder${hid}" data-key="w-${esc(w.id)}" data-w="${esc(w.id)}" data-w-type="${esc(w.type)}" data-size="${w.size}" aria-label="${esc(title)}">${tools}<p>${icon(note ? 'eyeoff' : 'hourglass')}</p><p>${note ? esc(note) : th('dash.comingSoon', { id: w.type })}</p></section>`;
  }
  if (isFolded(w, editing)) {
    return `<section class="wd wd-${w.size} wd-folded" data-key="w-${esc(w.id)}" data-w="${esc(w.id)}" data-w-type="${esc(w.type)}" data-size="${w.size}" aria-labelledby="wt-${esc(w.id)}">${tools}
    <div class="wd-h">${foldedHead({ w, title, iconName: def.icon, editing, hid: `wt-${esc(w.id)}` })}</div>${editing ? `<div class="wd-b">${foldedNote(title)}</div>` : ''}</section>`;
  }
  return `<section class="wd wd-${w.size}${hid}" data-key="w-${esc(w.id)}" data-w="${esc(w.id)}" data-w-type="${esc(w.type)}" data-size="${w.size}" aria-labelledby="wt-${esc(w.id)}">${tools}
    <div class="wd-h"><h2 id="wt-${esc(w.id)}">${icon(def.icon || 'grid')}<span>${esc(title)}</span></h2>${w.hidden ? '' : out?.tools || ''}${w.hidden || editing ? '' : peekButton(w, title)}</div>
    <div class="wd-b">${w.hidden ? hiddenBody(title) : out?.body ?? ''}</div></section>`;
}
/**
 * Emplacement d'un panneau d'écran (écran du MJ) : le panneau garde son propre HTML (carte), l'emplacement porte la
 * taille, la position et, en mode « Personnaliser », la barre d'outils.
 */
export function slotFrame({ w, title, iconName, inner, editing, index, count, sizes = SIZES, free = null }) {
  const tools = editing ? toolsHtml({ w, title, index, count, sizes, removable: false, free }) : '';
  // 3.0 (UX3) grille libre : place du panneau (cases), poignée d'angle pour l'agrandir en mode « Personnaliser »
  const place = free === 'grid' && Number.isInteger(w.x) ? ` style="grid-column:${w.x + 1} / span ${w.w};grid-row:${w.y + 1} / span ${w.h}" data-x="${w.x}" data-y="${w.y}" data-wc="${w.w}" data-hr="${w.h}"` : '';
  const corner = free === 'grid' && editing && !w.hidden ? `<button type="button" class="lay-rs" data-a="w-noop" data-keys="rs" aria-label="${th('lay.free.resize', { title, w: w.w, h: w.h })}" aria-describedby="free-help">${icon('grip')}</button>` : '';
  let body = inner;
  if (w.hidden) body = `<section class="card lay-hidden-card" aria-label="${esc(title)}"><h2 class="lay-hidden-h">${esc(title)}</h2>${hiddenBody(title)}</section>`;
  else if (isFolded(w, editing)) body = `<section class="card lay-folded" aria-labelledby="lf-${esc(w.id)}">${foldedHead({ w, title, iconName, editing, hid: `lf-${esc(w.id)}` })}${editing ? foldedNote(title) : ''}</section>`;
  else if (!editing && w.collapsed) body = inner.replace('</h2>', `</h2>${peekButton(w, title)}`);
  return `<div class="lay-slot wd-${w.size}${w.hidden ? ' wd-hidden' : ''}${editing ? ' lay-slot-edit' : ''}" data-key="w-${esc(w.id)}" data-w="${esc(w.id)}" data-lay-type="${esc(w.type)}" data-size="${w.size}"${place}>${tools}${body}${corner}</div>`;
}
/** Classes et attributs du conteneur d'une vue : grille de six colonnes, ou 1 à 3 colonnes remplies de haut en bas. */
export const gridAttrs = (page) => (page?.layout === 'columns' ? ` lay-cols lay-c${page.cols || 2}" data-flow="col` : ' lay-grid" data-flow="grid');

// ------------------------------------------------------------ glisser-déposer au pointeur
let drag = null;
let scrollTimer = null;
const drops = [];
/** Défilement automatique quand on glisse près du haut ou du bas de l'écran. */
function autoScroll() {
  cancelAnimationFrame(scrollTimer);
  if (!drag?.started) return;
  const y = drag.y, h = innerHeight, edge = 70;
  const dy = y < edge ? -Math.ceil((edge - y) / 5) : y > h - edge ? Math.ceil((y - (h - edge)) / 5) : 0;
  if (dy) { window.scrollBy(0, dy); drag.y0 -= dy; drag.card.style.transform = `translate(${drag.x - drag.x0}px, ${drag.y - drag.y0}px) rotate(.6deg)`; }
  scrollTimer = requestAnimationFrame(autoScroll);
}
const clearMarks = (grid) => { for (const el of grid.querySelectorAll('.drop-before, .drop-after')) el.classList.remove('drop-before', 'drop-after', 'drop-y'); };
/**
 * Glisser-déposer sur les poignées .wd-grip d'une liste en mode « Personnaliser » ([data-lay-edit]) : les éléments
 * déplaçables sont les enfants [data-w] du même parent. onDrop(wid, toIndex, grid) est appelé à la fin d'un
 * déplacement ; plusieurs écrans peuvent s'inscrire (chacun reconnaît sa liste : test(grid)).
 */
export function installDrag(onDrop, test = (grid) => !!grid.closest('.dash')) {
  drops.push({ onDrop, test });
  if (drops.length > 1) return;
  document.addEventListener('pointerdown', (ev) => {
    const grip = ev.target.closest('[data-lay-edit] .wd-grip');
    // 3.0 (UX3) : la grille libre a son propre glisser (views/_grille-libre-ui.js)
    if (!grip || ev.button > 0 || grip.closest('.lay-free')) return;
    const card = grip.closest('[data-w]');
    if (!card) return;
    const grid = card.parentElement;
    drag = { card, grid, wid: card.dataset.w, x0: ev.clientX, y0: ev.clientY, started: false, target: null, before: false, pid: ev.pointerId };
    try { grip.setPointerCapture(ev.pointerId); } catch (e) { /* pointeur déjà relâché */ }
  });
  document.addEventListener('pointermove', (ev) => {
    if (!drag || ev.pointerId !== drag.pid) return;
    const dx = ev.clientX - drag.x0, dy = ev.clientY - drag.y0;
    drag.x = ev.clientX; drag.y = ev.clientY;
    if (!drag.started) {
      if (Math.hypot(dx, dy) < 5) return;
      drag.started = true;
      drag.card.classList.add('dragging');
      autoScroll();
    }
    ev.preventDefault();
    drag.card.style.transform = `translate(${dx}px, ${dy}px) rotate(.6deg)`;
    const under = document.elementsFromPoint(ev.clientX, ev.clientY).find((el) => el.dataset?.w && el !== drag.card && el.parentElement === drag.grid);
    clearMarks(drag.grid);
    drag.target = under || null;
    if (under) {
      const r = under.getBoundingClientRect();
      const g = drag.grid.getBoundingClientRect();
      // colonnes, ou panneau sur toute la largeur (téléphone) : avant / après selon la hauteur ; sinon selon le côté
      const vertical = drag.grid.dataset.flow === 'col' || r.width >= g.width * 0.9;
      const sameRow = !vertical && ev.clientY > r.top + r.height * 0.2 && ev.clientY < r.bottom - r.height * 0.2;
      drag.before = sameRow ? ev.clientX < r.left + r.width / 2 : ev.clientY < r.top + r.height / 2;
      under.classList.add(drag.before ? 'drop-before' : 'drop-after');
      if (!sameRow) under.classList.add('drop-y');
    }
  }, { passive: false });
  const end = (ev, cancel) => {
    if (!drag || (ev && ev.pointerId !== drag.pid)) return;
    const d = drag; drag = null;
    cancelAnimationFrame(scrollTimer);
    d.card.classList.remove('dragging');
    d.card.style.transform = '';
    clearMarks(d.grid);
    if (cancel || !d.started || !d.target) return;
    const cards = Array.from(d.grid.querySelectorAll(':scope > [data-w]'));
    const from = cards.indexOf(d.card);
    let to = cards.indexOf(d.target) + (d.before ? 0 : 1);
    if (from < to) to -= 1;
    if (to === from) return;
    const h = drops.find((x) => x.test(d.grid));
    h?.onDrop(d.wid, to, d.grid);
  };
  document.addEventListener('pointerup', (ev) => end(ev, false));
  document.addEventListener('pointercancel', (ev) => end(ev, true));
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && drag) end(null, true); });
}

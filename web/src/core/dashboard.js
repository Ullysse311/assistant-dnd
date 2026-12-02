/* Moteur du tableau de bord : modèle (pages de modules), modèles de départ, rendu de la grille,
   glisser-déposer (pointeur : souris, doigt, stylet) et déplacement au clavier.
   Disposition enregistrée dans les préférences de campagne (cprefs.dashboard) :
   { v: 1, active: '<idPage>', pages: [{ id, name, widgets: [{ id, type, size: 's'|'m'|'l' }] }] } */
import { uid, clone, esc } from './util.js';
import { t, th } from './i18n.js';
import { icon } from './icons.js';

export const SIZES = ['s', 'm', 'l'];

/** Modèles de départ. Un type de module encore absent du registre est gardé mais n'apparaît qu'en mode édition. */
export const TEMPLATES = [
  { id: 'papier', icon: 'feather', widgets: [['notes', 'l'], ['quetes', 'm'], ['des', 's'], ['session', 's']] },
  { id: 'combat', icon: 'sword', widgets: [['perso', 'l'], ['des', 'm'], ['initiative', 'm'], ['etats', 's']] },
  { id: 'complet', icon: 'grid', widgets: [['perso', 'm'], ['des', 's'], ['session', 's'], ['quetes', 'm'], ['notes', 'm'], ['journal', 'l'], ['groupe', 'm']] },
  { id: 'chroniqueur', icon: 'scroll', widgets: [['journal', 'l'], ['notes', 'm'], ['quetes', 'm'], ['pnj', 'm'], ['chronologie', 'm']] },
  { id: 'mj', icon: 'castle', roles: ['gm'], widgets: [['initiative', 'l'], ['groupe', 'm'], ['pnj', 'm'], ['notes', 'm'], ['butin', 's'], ['des', 's']] },
];

const mkWidget = (type, size = 'm') => ({ id: uid('w'), type, size: SIZES.includes(size) ? size : 'm' });
const mkPage = (name, widgets = []) => ({ id: uid('p'), name, widgets });

/** Copie normalisée (tolère les données anciennes ou partielles). */
export function normalize(d) {
  if (!d || !Array.isArray(d.pages) || !d.pages.length) return null;
  const pages = d.pages.filter((p) => p && p.id).map((p) => ({ id: String(p.id), name: String(p.name || ''), widgets: (Array.isArray(p.widgets) ? p.widgets : []).filter((w) => w && w.id && w.type).map((w) => ({ id: String(w.id), type: String(w.type), size: SIZES.includes(w.size) ? w.size : 'm' })) }));
  if (!pages.length) return null;
  return { v: 1, active: pages.some((p) => p.id === d.active) ? d.active : pages[0].id, pages };
}
export const activePage = (d) => d?.pages.find((p) => p.id === d.active) || d?.pages[0] || null;

/** Tableau neuf à partir d'un modèle (mode 'new' : ajoute une page ; 'replace' : remplace la page active). */
export function applyTemplate(d, tplId, mode = 'new') {
  const tpl = TEMPLATES.find((x) => x.id === tplId);
  if (!tpl) return d;
  const page = mkPage(t(`dash.tpl.${tpl.id}`), tpl.widgets.map(([type, size]) => mkWidget(type, size)));
  if (!d) return { v: 1, active: page.id, pages: [page] };
  const n = clone(d);
  if (mode === 'replace') {
    const i = n.pages.findIndex((p) => p.id === n.active);
    page.id = n.pages[i].id;
    n.pages[i] = page;
  } else { n.pages.push(page); n.active = page.id; }
  return n;
}
function onPage(d, fn) { const n = clone(d); const p = activePage(n); fn(p, n); return n; }
export const addWidget = (d, type, size) => onPage(d, (p) => p.widgets.push(mkWidget(type, size)));
export const removeWidget = (d, wid) => onPage(d, (p) => { p.widgets = p.widgets.filter((w) => w.id !== wid); });
export const resizeWidget = (d, wid, size) => onPage(d, (p) => { const w = p.widgets.find((x) => x.id === wid); if (w && SIZES.includes(size)) w.size = size; });
/** Déplace un module à l'index to (borné). */
export const moveWidget = (d, wid, to) => onPage(d, (p) => {
  const i = p.widgets.findIndex((w) => w.id === wid);
  if (i < 0) return;
  const [w] = p.widgets.splice(i, 1);
  p.widgets.splice(Math.max(0, Math.min(p.widgets.length, to)), 0, w);
});
export const addPage = (d, name) => { const n = clone(d) || { v: 1, pages: [] }; const p = mkPage(name); n.pages.push(p); n.active = p.id; return n; };
export const renamePage = (d, pid, name) => { const n = clone(d); const p = n.pages.find((x) => x.id === pid); if (p) p.name = name; return n; };
export const removePage = (d, pid) => { const n = clone(d); n.pages = n.pages.filter((p) => p.id !== pid); if (!n.pages.length) return null; if (n.active === pid) n.active = n.pages[0].id; return n; };
export const setActive = (d, pid) => ({ ...clone(d), active: pid });

/** Mini-aperçu d'un modèle (pavés aux tailles des modules). */
export const templatePreview = (tpl) => `<span class="tpl-mini" aria-hidden="true">${tpl.widgets.map(([, s]) => `<i class="${s}"></i>`).join('')}</span>`;

/**
 * HTML d'un module dans la grille.
 * w : { id, type, size }, def : module du registre (ou undefined), body : { title, tools, body } déjà calculé
 * editing : affiche la barre d'outils (poignée, ↑ ↓, tailles, retirer), index / count : position.
 */
export function widgetFrame({ w, def, out, editing, index, count }) {
  const title = out?.title || (def ? t(def.title) : t('dash.unknown', { id: w.id }));
  const tools = editing ? `<div class="wd-tools" role="group" aria-label="${th('dash.toolsFor', { title })}">
      <span class="row nowrap">
        <button type="button" class="iconbtn sm wd-grip" data-a="w-noop" data-keys="grip" aria-label="${th('dash.grip', { title, pos: index + 1, n: count })}" aria-describedby="dash-help">${icon('grip')}</button>
        <button type="button" class="iconbtn sm" data-a="w-move" data-d="-1" aria-label="${th('dash.moveUp', { title })}"${index === 0 ? ' disabled' : ''}>${icon('up')}</button>
        <button type="button" class="iconbtn sm" data-a="w-move" data-d="1" aria-label="${th('dash.moveDown', { title })}"${index === count - 1 ? ' disabled' : ''}>${icon('down')}</button>
      </span>
      <span class="seg sm" role="radiogroup" aria-label="${th('dash.size', { title })}">${(def?.sizes || SIZES).map((s) => `<label><input type="radio" name="sz-${esc(w.id)}" value="${s}" data-a="w-size"${w.size === s ? ' checked' : ''}><span title="${th('dash.size.' + s)}">${th('dash.sizeShort.' + s)}<span class="sr"> ${th('dash.size.' + s)}</span></span></label>`).join('')}</span>
      <button type="button" class="iconbtn sm" data-a="w-remove" aria-label="${th('dash.remove', { title })}">${icon('trash')}</button>
    </div>` : '';
  if (!def) {
    return `<section class="wd wd-${w.size} wd-ghost wd-placeholder" data-key="w-${esc(w.id)}" data-w="${esc(w.id)}" data-w-type="${esc(w.type)}" data-size="${w.size}" aria-label="${esc(title)}">${tools}<p>${icon('hourglass')}</p><p>${th('dash.comingSoon', { id: w.type })}</p></section>`;
  }
  return `<section class="wd wd-${w.size}" data-key="w-${esc(w.id)}" data-w="${esc(w.id)}" data-w-type="${esc(w.type)}" data-size="${w.size}" aria-labelledby="wt-${esc(w.id)}">${tools}
    <div class="wd-h"><h2 id="wt-${esc(w.id)}">${icon(def.icon || 'grid')}<span>${esc(title)}</span></h2>${out?.tools || ''}</div>
    <div class="wd-b">${out?.body ?? ''}</div></section>`;
}

// ------------------------------------------------------------ glisser-déposer au pointeur
let drag = null;
let scrollTimer = null;
/** Défilement automatique quand on glisse près du haut ou du bas de l'écran. */
function autoScroll() {
  cancelAnimationFrame(scrollTimer);
  if (!drag?.started) return;
  const y = drag.y, h = innerHeight, edge = 70;
  const dy = y < edge ? -Math.ceil((edge - y) / 5) : y > h - edge ? Math.ceil((y - (h - edge)) / 5) : 0;
  if (dy) { window.scrollBy(0, dy); drag.y0 -= dy; drag.card.style.transform = `translate(${drag.x - drag.x0}px, ${drag.y - drag.y0}px) rotate(.6deg)`; }
  scrollTimer = requestAnimationFrame(autoScroll);
}
/**
 * Installe le glisser-déposer sur les poignées .wd-grip d'une grille .dash.editing.
 * onDrop(wid, toIndex) est appelé à la fin d'un déplacement.
 */
export function installDrag(onDrop) {
  document.addEventListener('pointerdown', (ev) => {
    const grip = ev.target.closest('.dash.editing .wd-grip');
    if (!grip || ev.button > 0) return;
    const card = grip.closest('.wd');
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
    const under = document.elementsFromPoint(ev.clientX, ev.clientY).find((el) => el.classList?.contains('wd') && el !== drag.card && el.parentElement === drag.grid);
    for (const el of drag.grid.querySelectorAll('.drop-before, .drop-after')) el.classList.remove('drop-before', 'drop-after');
    drag.target = under || null;
    if (under) {
      const r = under.getBoundingClientRect();
      const sameRow = ev.clientY > r.top + r.height * 0.2 && ev.clientY < r.bottom - r.height * 0.2;
      drag.before = sameRow ? ev.clientX < r.left + r.width / 2 : ev.clientY < r.top + r.height / 2;
      under.classList.add(drag.before ? 'drop-before' : 'drop-after');
    }
  }, { passive: false });
  const end = (ev, cancel) => {
    if (!drag || (ev && ev.pointerId !== drag.pid)) return;
    const d = drag; drag = null;
    cancelAnimationFrame(scrollTimer);
    d.card.classList.remove('dragging');
    d.card.style.transform = '';
    for (const el of d.grid.querySelectorAll('.drop-before, .drop-after')) el.classList.remove('drop-before', 'drop-after');
    if (cancel || !d.started || !d.target) return;
    const cards = Array.from(d.grid.querySelectorAll(':scope > .wd'));
    const from = cards.indexOf(d.card);
    let to = cards.indexOf(d.target) + (d.before ? 0 : 1);
    if (from < to) to -= 1;
    if (to !== from) onDrop(d.wid, to);
  };
  document.addEventListener('pointerup', (ev) => end(ev, false));
  document.addEventListener('pointercancel', (ev) => end(ev, true));
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && drag) end(null, true); });
}

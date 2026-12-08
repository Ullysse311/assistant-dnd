/* Grille libre de l'écran du MJ (3.0, UX3) : chaque panneau a une place { x, y, w, h } dans une grille de douze
   colonnes (x : colonne de départ 0 à 11, w : largeur en colonnes, y : ligne de départ, h : hauteur en lignes). Les
   lignes grandissent avec leur contenu (rien n'est jamais coupé) ; les places sont des cases, pas des pixels, pour rester
   les mêmes d'un écran large à l'autre. Module pur (aucun DOM) partagé par le client et le serveur (bornes) :
   - toFree : conversion d'une vue « grille » ou « colonnes » (2.2) en places, dans l'ordre et aux tailles qu'elle avait ;
   - settle : places résolues sans chevauchement (un panneau sans place va au premier trou qui l'accueille, un panneau qui
     en chevauche un autre descend juste en dessous ; le panneau qu'on vient de bouger garde sa place) ;
   - moveBy / resizeBy : déplacement et redimensionnement d'une case (clavier), bornés à la grille ;
   - flowOrder : ordre de lecture (de haut en bas, puis de gauche à droite) pour le téléphone et la tablette. */

import { FREE_COLS, FREE_LIMITS, cleanPos } from './layouts.js';

export { FREE_COLS, FREE_LIMITS, cleanPos };
/** Largeur et hauteur d'une taille de la vue en grille (petit = un tiers, moyen = la moitié, large = toute la largeur). */
const SIZE_W = { s: 4, m: 6, l: 12 };
const SIZE_H = { s: 4, m: 5, l: 6 };
export const hasPos = (w) => !!cleanPos(w);
/** Deux places se chevauchent-elles ? */
export const collide = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const sizeOf = (w) => ({ w: SIZE_W[w.size] || SIZE_W.m, h: SIZE_H[w.size] || SIZE_H.m });

/** Premier trou (de haut en bas, de gauche à droite) qui accueille un panneau de w × h parmi les places prises. */
function firstFit(placed, w, h) {
  for (let y = 0; y <= FREE_LIMITS.y; y++) {
    for (let x = 0; x + w <= FREE_COLS; x++) {
      const p = { x, y, w, h };
      if (!placed.some((q) => collide(p, q))) return p;
    }
  }
  return { x: 0, y: FREE_LIMITS.y, w, h };
}

/**
 * Places résolues, sans chevauchement, dans le même ordre de panneaux. Les panneaux masqués ne prennent pas de place
 * (ils gardent la leur pour quand ils reviennent). fixedId : le panneau qu'on vient de bouger ou d'agrandir, qui garde
 * sa place ; les autres, dans l'ordre de lecture, descendent juste sous ce qu'ils chevauchent.
 */
export function settle(widgets, fixedId = null) {
  const out = (widgets || []).map((w) => ({ ...w }));
  const placed = [];
  const fixed = out.find((w) => w.id === fixedId && !w.hidden);
  const rest = out.filter((w) => w !== fixed && !w.hidden);
  const withPos = rest.filter((w) => hasPos(w)).sort((a, b) => a.y - b.y || a.x - b.x);
  const noPos = rest.filter((w) => !hasPos(w));
  const put = (w, p) => { Object.assign(w, p); placed.push(w); };
  if (fixed) put(fixed, cleanPos(fixed) || firstFit(placed, sizeOf(fixed).w, sizeOf(fixed).h));
  for (const w of withPos) {
    const p = cleanPos(w);
    // descend sous le plus bas des panneaux qu'il chevauche, jusqu'à trouver sa place
    for (let guard = 0; guard < 200; guard++) {
      const hit = placed.filter((q) => collide(p, q));
      if (!hit.length) break;
      p.y = Math.max(...hit.map((q) => q.y + q.h));
    }
    put(w, p);
  }
  for (const w of noPos) { const s = sizeOf(w); put(w, firstFit(placed, s.w, s.h)); }
  for (const w of out) if (w.hidden && hasPos(w)) Object.assign(w, cleanPos(w));
  return out;
}

/**
 * Conversion d'une vue de la 2.2 en grille libre : « grille » (six colonnes : petit = un tiers, moyen = la moitié,
 * large = toute la largeur, rangés de gauche à droite) ou « colonnes » (1 à 3 colonnes remplies de haut en bas, un
 * panneau large sur toute la largeur). Les panneaux qui ont déjà une place la gardent.
 */
export function toFree(page) {
  const widgets = (page?.widgets || []).map((w) => ({ ...w }));
  if (widgets.every((w) => w.hidden || hasPos(w))) return settle(widgets);
  if (page?.layout === 'columns') {
    const n = [1, 2, 3].includes(page.cols) ? page.cols : 2;
    const cw = FREE_COLS / n;
    const tops = Array(n).fill(0);
    for (const w of widgets) {
      if (w.hidden || hasPos(w)) continue;
      const { h } = sizeOf(w);
      if (w.size === 'l' || n === 1) {
        const y = Math.max(...tops);
        Object.assign(w, { x: 0, y, w: FREE_COLS, h });
        tops.fill(y + h);
      } else {
        const c = tops.indexOf(Math.min(...tops));
        Object.assign(w, { x: c * cw, y: tops[c], w: cw, h });
        tops[c] += h;
      }
    }
    return settle(widgets);
  }
  // grille : rangées de gauche à droite, à la ligne quand la rangée est pleine (hauteur de la rangée : son plus haut)
  let x = 0, y = 0, rowH = 0;
  for (const w of widgets) {
    if (w.hidden || hasPos(w)) continue;
    const s = sizeOf(w);
    if (x + s.w > FREE_COLS) { x = 0; y += rowH; rowH = 0; }
    Object.assign(w, { x, y, w: s.w, h: s.h });
    x += s.w;
    rowH = Math.max(rowH, s.h);
  }
  return settle(widgets);
}

/** Déplace un panneau de dx colonnes et dy lignes (borné à la grille), puis résout les chevauchements. */
export function moveBy(widgets, id, dx, dy) {
  const all = settle(widgets);
  const w = all.find((x) => x.id === id);
  if (!w || w.hidden) return all;
  const p = cleanPos({ ...w, x: w.x + (dx || 0), y: w.y + (dy || 0) });
  Object.assign(w, p);
  return settle(all, id);
}
/** Place un panneau à la case (x, y) (glisser-déposer), puis résout les chevauchements. */
export function moveTo(widgets, id, x, y) {
  const all = settle(widgets);
  const w = all.find((v) => v.id === id);
  if (!w || w.hidden) return all;
  Object.assign(w, cleanPos({ ...w, x, y }));
  return settle(all, id);
}
/** Change la largeur (dw colonnes) et la hauteur (dh lignes) d'un panneau, bornées, puis résout les chevauchements. */
export function resizeBy(widgets, id, dw, dh) {
  const all = settle(widgets);
  const w = all.find((x) => x.id === id);
  if (!w || w.hidden) return all;
  const nw = Math.max(FREE_LIMITS.wMin, Math.min(FREE_COLS - w.x, w.w + (dw || 0)));
  const nh = Math.max(FREE_LIMITS.hMin, Math.min(FREE_LIMITS.h, w.h + (dh || 0)));
  Object.assign(w, { w: nw, h: nh });
  return settle(all, id);
}
/** Donne une taille précise (w × h) à un panneau (glisser la poignée d'angle). */
export function resizeTo(widgets, id, wCols, hRows) {
  const all = settle(widgets);
  const w = all.find((x) => x.id === id);
  if (!w || w.hidden) return all;
  return resizeBy(all, id, wCols - w.w, hRows - w.h);
}
/** Ordre de lecture des panneaux (de haut en bas, puis de gauche à droite) : téléphone, tablette, lecteur d'écran. */
export function flowOrder(widgets) {
  const all = settle(widgets);
  return all.map((w, i) => ({ w, i })).sort((a, b) => (Number(!!a.w.hidden) - Number(!!b.w.hidden)) || (a.w.hidden ? 0 : a.w.y - b.w.y || a.w.x - b.w.x) || a.i - b.i).map((x) => x.w);
}
/** Ligne après le dernier panneau (hauteur de la grille, en lignes). */
export const freeRows = (widgets) => Math.max(0, ...(widgets || []).filter((w) => !w.hidden && hasPos(w)).map((w) => w.y + w.h));

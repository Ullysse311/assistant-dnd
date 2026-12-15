/* Cartes (chantier D) : scène de la carte — zoom et déplacement (un doigt, pincer, souris, molette, clavier) et
   PEINTURE avec un outil : un doigt (ou le bouton gauche) dessine, deux doigts (ou le bouton du milieu, ou Espace
   enfoncé) déplacent et zooment. Un appui sans mouvement est un « toucher ». Écouteurs délégués, posés une fois. */
import { app } from '../core/app.js';
// 3.1 (VP33) : plateau en relief (vue inclinée, rotation), calculs purs
import { RELIEF, decalageMur, borneRelief } from '../core/carte-fx/logique.js';

const PZ = new Map(); // id de scène → { x, y, s, t (inclinaison en degrés : 0 = vue de dessus), r (rotation) }
const MIN_S = 1, MAX_S = 12;
const RELIEF_KEY = 'gdg.carte.relief';
/** Relief retenu sur cet appareil (facultatif au PC ; au téléphone, toujours coupé au départ). */
function reliefAuDepart() {
  try { return typeof window !== 'undefined' && window.innerWidth >= 600 && localStorage.getItem(RELIEF_KEY) === '1'; } catch (e) { return false; }
}
export const stState = (id) => { if (!PZ.has(id)) PZ.set(id, { x: 0, y: 0, s: 1, t: reliefAuDepart() ? RELIEF.inclinaison : 0, r: 0 }); return PZ.get(id); };
export const stGet = (id) => ({ ...stState(id) });
const rad = (d) => (d * Math.PI) / 180;
/** Vue en relief en cours sur cette scène ? */
export const stRelief = (id) => stState(id).t > 0;
/** Transformation du calque : déplacement et zoom ; en relief, écrasement et rotation autour du centre (affine : les
 *  outils de la carte restent exacts, stPoint inverse la même matrice). */
function tf(p) {
  const base = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) scale(${p.s.toFixed(3)})`;
  return p.t > 0 ? `${base} translate(50%,50%) scale(1,${Math.cos(rad(p.t)).toFixed(4)}) rotate(${p.r.toFixed(1)}deg) translate(-50%,-50%)` : base;
}
/** Variables du relief : décalage du haut des murs (--cv-dx, --cv-dy) et redressement des jetons (--cv-r, --cv-k). */
function reliefVars(p) {
  if (!(p.t > 0)) return null;
  const { dx, dy } = decalageMur(p.t, p.r);
  return { '--cv-dx': String(dx), '--cv-dy': String(dy), '--cv-r': `${(-p.r).toFixed(1)}deg`, '--cv-k': (1 / Math.cos(rad(p.t))).toFixed(4) };
}
// calque « vivant » (geste en cours) : will-change seulement pendant le geste (fluide) ; au repos, le navigateur redessine
// la carte et les jetons à l'échelle du zoom (net au lieu d'une image agrandie floue, 2.2)
const LIVE = new Set();
export const stStyle = (id) => { const p = stState(id); const v = reliefVars(p); return `transform:${tf(p)};--pz-s:${p.s.toFixed(3)};${v ? Object.entries(v).map(([k, x]) => `${k}:${x};`).join('') : ''}will-change:${LIVE.has(id) ? 'transform' : 'auto'}`; };
/**
 * Bascule la vue en relief (un geste : le bouton « Relief » ; le même bouton ramène la vue de dessus, rotation remise à
 * zéro). Retenu sur l'appareil. Rend vrai si le relief est maintenant actif.
 */
export function stSetRelief(id, on) {
  const p = stState(id);
  p.t = on ? RELIEF.inclinaison : 0;
  p.r = 0;
  try { localStorage.setItem(RELIEF_KEY, on ? '1' : '0'); } catch (e) { /* stockage indisponible */ }
  const el = stEl(id);
  if (el) apply(el, id);
  return p.t > 0;
}
function setLive(el, id, on) {
  if (on) LIVE.add(id); else LIVE.delete(id);
  const layer = el?.querySelector(':scope > .mj-pz-layer');
  if (layer) layer.style.willChange = on ? 'transform' : 'auto';
}
const stEl = (id) => document.querySelector(`.ct-pz[data-ct="${CSS.escape(id)}"]`);
/**
 * 4.0 (cartes-v4-2) : boîte du calque dans le cadre. D'ordinaire le calque couvre le cadre (même proportion que la carte) ;
 * en plein cadre, le cadre prend tout l'écran et le calque, à la proportion de la carte, s'y centre (lx, ly : son coin).
 */
export function boite(el) {
  const layer = el.querySelector(':scope > .mj-pz-layer');
  const fw = el.clientWidth, fh = el.clientHeight;
  if (!layer || !el.classList.contains('c42-libre')) return { fw, fh, lx: 0, ly: 0, lw: fw, lh: fh };
  return { fw, fh, lx: layer.offsetLeft, ly: layer.offsetTop, lw: layer.offsetWidth || fw, lh: layer.offsetHeight || fh };
}
function clampP(el, p) {
  p.s = Math.min(MAX_S, Math.max(MIN_S, p.s));
  const { fw, fh, lx, ly, lw, lh } = boite(el);
  // en relief, la carte tournée dépasse du cadre : une demi-largeur de jeu en plus de chaque côté
  const mx = p.t > 0 ? lw * 0.5 : 0, my = p.t > 0 ? lh * 0.5 : 0;
  // calque plus grand que le cadre : il le couvre ; plus petit : il reste dedans
  const bx = [fw - lw * p.s - lx, -lx], by = [fh - lh * p.s - ly, -ly];
  p.x = Math.min(Math.max(...bx) + mx, Math.max(Math.min(...bx) - mx, p.x));
  p.y = Math.min(Math.max(...by) + my, Math.max(Math.min(...by) - my, p.y));
}
function apply(el, id) {
  const layer = el.querySelector(':scope > .mj-pz-layer');
  if (!layer) return;
  const p = stState(id);
  clampP(el, p);
  layer.style.transform = tf(p);
  layer.style.setProperty('--pz-s', p.s.toFixed(3));
  const v = reliefVars(p);
  for (const k of ['--cv-dx', '--cv-dy', '--cv-r', '--cv-k']) { if (v) layer.style.setProperty(k, v[k]); else layer.style.removeProperty(k); }
  el.dataset.zoomed = p.s > 1.01 ? '1' : '0';
}
/** Zoom d'un facteur autour d'un point du cadre (centre par défaut). */
export function stZoom(id, factor, cx, cy) {
  const el = stEl(id);
  if (!el) return;
  const p = stState(id);
  const b = boite(el);
  const px = (cx ?? b.fw / 2) - b.lx, py = (cy ?? b.fh / 2) - b.ly;
  const s2 = Math.min(MAX_S, Math.max(MIN_S, p.s * factor));
  p.x = px - (px - p.x) * (s2 / p.s); p.y = py - (py - p.y) * (s2 / p.s); p.s = s2;
  apply(el, id);
}
export function stReset(id) { PZ.set(id, { x: 0, y: 0, s: 1 }); const el = stEl(id); if (el) apply(el, id); }
/** Déplace la vue (pixels). */
export function stPan(id, dx, dy) { const el = stEl(id); if (!el) return; const p = stState(id); p.x += dx; p.y += dy; apply(el, id); }
/** Centre la vue sur un point relatif (0..1) avec un zoom minimal. */
export function stFocus(id, rx, ry, minScale = 2.5) {
  const el = stEl(id);
  if (!el) return;
  const p = stState(id);
  const b = boite(el);
  p.s = Math.max(p.s, minScale);
  p.x = b.fw / 2 - b.lx - rx * b.lw * p.s;
  p.y = b.fh / 2 - b.ly - ry * b.lh * p.s;
  apply(el, id);
}
/** Cadre la vue sur un rectangle relatif (0..1) : zoom juste assez pour le montrer en entier (au plus ×6). */
export function stFit(id, x0, y0, x1, y1) {
  const el = stEl(id);
  if (!el || !el.clientWidth) return false;
  const p = stState(id);
  const w = Math.max(0.02, x1 - x0), h = Math.max(0.02, y1 - y0);
  const b = boite(el);
  p.s = Math.max(MIN_S, Math.min(6, (0.85 * b.fw) / (w * b.lw), (0.85 * b.fh) / (h * b.lh)));
  p.x = b.fw / 2 - b.lx - ((x0 + x1) / 2) * b.lw * p.s;
  p.y = b.fh / 2 - b.ly - ((y0 + y1) / 2) * b.lh * p.s;
  apply(el, id);
  return true;
}
/**
 * 4.0 (cartes-v4-2) : en plein cadre, la carte remplit l'écran : zoom porté au moins à « couvrir », autour du centre de
 * ce qui est montré (un cadrage sur les jetons reste centré). Rend faux si le cadre n'est pas encore mesuré.
 */
export function stCover(id) {
  const el = stEl(id);
  if (!el || !el.clientWidth) return false;
  const b = boite(el);
  const p = stState(id);
  const k = Math.min(MAX_S, Math.max(b.fw / b.lw, b.fh / b.lh));
  if (p.s < k - 0.001) stZoom(id, k / p.s);
  return true;
}
/** Garde un point relatif visible (curseur clavier) sans changer le zoom. */
export function stKeepVisible(id, rx, ry) {
  const el = stEl(id);
  if (!el) return;
  const p = stState(id), b = boite(el), w = b.fw, h = b.fh, m = 24;
  const x = b.lx + rx * b.lw * p.s + p.x, y = b.ly + ry * b.lh * p.s + p.y;
  if (x < m) p.x += m - x; else if (x > w - m) p.x -= x - (w - m);
  if (y < m) p.y += m - y; else if (y > h - m) p.y -= y - (h - m);
  apply(el, id);
}
/** Point relatif (0..1) d'un événement de pointeur sur le calque transformé. */
export function stPoint(el, ev) {
  const fr = el.closest('.ct-pz');
  const layer = fr?.querySelector(':scope > .mj-pz-layer') || el;
  if (fr && stRelief(fr.dataset.ct) && typeof DOMMatrix === 'function') {
    // relief : la boîte du calque n'est plus un rectangle droit ; on inverse la matrice même que le navigateur applique
    const fb = fr.getBoundingClientRect();
    const M = new DOMMatrix(getComputedStyle(layer).transform);
    const q = M.inverse().transformPoint(new DOMPoint(ev.clientX - fb.left - fr.clientLeft - layer.offsetLeft, ev.clientY - fb.top - fr.clientTop - layer.offsetTop));
    const W = layer.offsetWidth || 1, H = layer.offsetHeight || 1;
    return { x: Math.min(1, Math.max(0, q.x / W)), y: Math.min(1, Math.max(0, q.y / H)) };
  }
  const r = layer.getBoundingClientRect();
  return { x: Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height)) };
}
let lastGesture = 0;
/** Le dernier geste (déplacement, trait, toucher d'outil) vient-il de finir ? (pour ignorer le « clic » qui suit) */
export const stJustHandled = () => Date.now() - lastGesture < 320;

// 4.3 (cartographes) : un gestionnaire par écran ; le cadre dit lequel (data-cth, absent : celui de la carte), choisi à
// chaque premier appui (la carte des joueurs pose le sien sans débrancher celui de la carte du MJ)
const HS = new Map();
let H = null;
let ready = false;
let wheelT = null;
let space = false;
/**
 * Branche les écouteurs (une fois). h : { kind(ctx, el, ev) → 'paint'|'drag'|'tap'|'select'|null (ev : appui en cours), start(ctx, el, pt),
 * move(ctx, el, pt), end(ctx, el, pt), cancel(ctx, el), tap(ctx, el, pt), grab(ctx, el, pt, pinEl) → vrai si un élément
 * est saisi (outil « select » : il suit alors move/end/cancel, sinon le geste déplace la carte) } ; pt : point relatif.
 * nom : gestionnaire des cadres `.ct-pz[data-cth="nom"]` (vide : les autres cadres).
 */
export function installStage(h, nom = '') {
  HS.set(nom, h);
  if (ready) return;
  ready = true;
  const ptrs = new Map();
  let g = null; // { el, id, mode: 'pan'|'paint'|'drag'|'tap'|'pinch', x0, y0, px, py, moved, pinch }
  const ctx = () => app.ctx();
  document.addEventListener('keydown', (ev) => { if (ev.key === ' ' && ev.target.closest?.('.ct-pz')) space = true; });
  document.addEventListener('keyup', (ev) => { if (ev.key === ' ') space = false; });
  document.addEventListener('pointerdown', (ev) => {
    const el = ev.target.closest?.('.ct-pz');
    if (!el || ev.button === 2) return;
    if (ptrs.size === 0) H = HS.get(el.dataset.cth || '') || null;
    // un repère (bouton) se saisit avec l'outil « Sélectionner » ; sinon il garde son clic
    const pin = ev.target.closest('.mj-pin, [data-grab]');
    // genre du geste au point visé (2.2 : un jeton saisissable, la règle ou un gabarit partent aussi d'un jeton)
    const kind0 = ptrs.size === 0 ? H?.kind(ctx(), el, ev) || null : null;
    const tok = ev.target.closest('[data-tok]');
    if (ev.target.closest('button, a, input, select, textarea, label') && !((pin && kind0 === 'select') || (tok && (kind0 === 'select' || kind0 === 'drag')))) return;
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const id = el.dataset.ct;
    const p = stState(id);
    setLive(el, id, true);
    if (ptrs.size === 1) {
      const kind = kind0;
      const navOnly = ev.pointerType === 'mouse' && (ev.button === 1 || space);
      // 3.1 (VP33) : en relief, Maj + glisser (souris) fait tourner (gauche-droite) et incliner (haut-bas) la vue
      const orbit = p.t > 0 && ev.shiftKey && ev.pointerType === 'mouse';
      g = { el, id, mode: orbit ? 'orbit' : kind && !navOnly ? kind : 'pan', x0: ev.clientX, y0: ev.clientY, px: p.x, py: p.y, pt: p.t, pr: p.r, moved: false, pinch: null };
      if (g.mode === 'select') {
        // « Sélectionner » : un élément saisi se déplace ; ailleurs, le doigt déplace la carte (un toucher choisit)
        const grabbed = H.grab?.(ctx(), el, stPoint(el, ev), pin) || false;
        g.mode = grabbed ? 'drag' : 'tap';
        g.grab = grabbed;
        if (grabbed) { try { el.setPointerCapture(ev.pointerId); } catch (e) { /* relâché */ } ev.preventDefault(); }
      } else if (g.mode === 'paint' || g.mode === 'drag') {
        try { el.setPointerCapture(ev.pointerId); } catch (e) { /* relâché */ }
        H.start(ctx(), el, stPoint(el, ev));
        ev.preventDefault();
      }
    } else if (ptrs.size === 2 && g) {
      if (g.mode === 'paint' || g.mode === 'drag') H.cancel(ctx(), g.el);
      const [a, b] = Array.from(ptrs.values());
      g.mode = 'pinch';
      g.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: p.s, ang: Math.atan2(b.y - a.y, b.x - a.x), r: p.r };
    }
  });
  document.addEventListener('pointermove', (ev) => {
    if (!g || !ptrs.has(ev.pointerId)) return;
    ptrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    const p = stState(g.id);
    const r = g.el.getBoundingClientRect();
    if (g.mode === 'pinch' && ptrs.size >= 2) {
      const [a, b] = Array.from(ptrs.values());
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const bt = boite(g.el);
      const cx = (a.x + b.x) / 2 - r.left - bt.lx, cy = (a.y + b.y) / 2 - r.top - bt.ly;
      const s2 = Math.min(MAX_S, Math.max(MIN_S, g.pinch.s * (dist / g.pinch.dist)));
      p.x = cx - (cx - p.x) * (s2 / p.s); p.y = cy - (cy - p.y) * (s2 / p.s); p.s = s2;
      // 3.1 (VP33) : en relief, deux doigts qui tournent font tourner la carte
      if (p.t > 0) p.r = borneRelief(p.t, g.pinch.r + ((Math.atan2(b.y - a.y, b.x - a.x) - g.pinch.ang) * 180) / Math.PI).r;
      g.moved = true;
      apply(g.el, g.id);
      return;
    }
    const dx = ev.clientX - g.x0, dy = ev.clientY - g.y0;
    if (g.mode === 'paint' || g.mode === 'drag') { g.moved = true; H.move(ctx(), g.el, stPoint(g.el, ev)); return; }
    if (g.mode === 'orbit') { const b = borneRelief(g.pt - dy * 0.25, g.pr + dx * 0.4); p.t = b.t; p.r = b.r; g.moved = true; apply(g.el, g.id); return; }
    if (!g.moved && Math.hypot(dx, dy) < 7) return;
    if (g.mode === 'tap') g.mode = 'pan';
    if (!g.moved) { g.moved = true; try { g.el.setPointerCapture(ev.pointerId); } catch (e) { /* relâché */ } }
    p.x = g.px + dx; p.y = g.py + dy;
    apply(g.el, g.id);
  });
  const end = (ev, cancelled) => {
    if (!ptrs.has(ev.pointerId)) return;
    ptrs.delete(ev.pointerId);
    if (g) {
      if (g.mode === 'paint' || g.mode === 'drag') { if (cancelled) H.cancel(ctx(), g.el); else H.end(ctx(), g.el, stPoint(g.el, ev)); lastGesture = Date.now(); } else if (g.mode === 'tap' && !g.moved && !cancelled) { H.tap(ctx(), g.el, stPoint(g.el, ev)); lastGesture = Date.now(); } else if (g.moved) lastGesture = Date.now();
    }
    if (!ptrs.size) { const el = g?.el || ev.target.closest?.('.ct-pz'); if (el) setLive(el, el.dataset.ct, false); g = null; }
    else if (g) { const [a] = Array.from(ptrs.values()); const p = stState(g.id); g = { ...g, mode: 'pan', x0: a.x, y0: a.y, px: p.x, py: p.y, pinch: null }; }
  };
  document.addEventListener('pointerup', (ev) => end(ev, false));
  document.addEventListener('pointercancel', (ev) => end(ev, true));
  document.addEventListener('wheel', (ev) => {
    const el = ev.target.closest?.('.ct-pz');
    if (!el) return;
    ev.preventDefault();
    const r = el.getBoundingClientRect();
    setLive(el, el.dataset.ct, true);
    clearTimeout(wheelT);
    wheelT = setTimeout(() => setLive(el, el.dataset.ct, false), 250);
    stZoom(el.dataset.ct, ev.deltaY < 0 ? 1.15 : 1 / 1.15, ev.clientX - r.left, ev.clientY - r.top);
  }, { passive: false });
  window.addEventListener('resize', () => { for (const id of PZ.keys()) { const el = stEl(id); if (el) apply(el, id); } });
}

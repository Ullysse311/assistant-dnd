/* Grille libre de l'écran du MJ (3.0, UX3) : déplacer et agrandir un panneau à la souris, au doigt ou au stylet (aucune
   bibliothèque). La poignée (.wd-grip) déplace le panneau, la poignée d'angle (.lay-rs) l'agrandit ; une ombre montre la
   case d'arrivée ; Échap annule. Au clavier, les mêmes poignées répondent aux flèches (views/_vues.js, freeKey). Le
   calcul des places est dans shared/grille-libre.js. */
import { app } from '../core/app.js';
import { activePage } from '../core/dashboard.js';
import { moveTo, resizeTo, settle } from '../../../shared/grille-libre.js';
import { layoutOf, saveLayout, replaceFree } from './_vues.js';

const ROW_MIN = 56; // hauteur minimale d'une ligne (styles/mise-en-page-mj.css : --free-row)
/** Pistes de la grille (px) et espacements, lus du navigateur (les lignes ont grandi avec leur contenu). */
function metrics(grid) {
  const cs = getComputedStyle(grid);
  const list = (v) => String(v || '').split(/\s+/).map(parseFloat).filter((n) => Number.isFinite(n));
  return { r: grid.getBoundingClientRect(), cols: list(cs.gridTemplateColumns), rows: list(cs.gridTemplateRows), gx: parseFloat(cs.columnGap) || 0, gy: parseFloat(cs.rowGap) || 0 };
}
/** Indice de la piste sous une distance (px depuis le bord de la grille) ; au-delà de la dernière, pistes de taille step. */
function trackAt(tracks, gap, d, step) {
  let acc = 0;
  for (let i = 0; i < tracks.length; i++) {
    if (d < acc + tracks[i] + gap / 2) return i;
    acc += tracks[i] + gap;
  }
  return tracks.length + Math.max(0, Math.floor((d - acc) / (step + gap)));
}
const cellAt = (m, cx, cy) => ({ x: Math.max(0, Math.min(11, trackAt(m.cols, m.gx, cx - m.r.left, m.cols[0] || 40))), y: Math.max(0, trackAt(m.rows, m.gy, cy - m.r.top, ROW_MIN)) });

let st = null;
const ready = new Set();
function ghost(grid, p) {
  let g = grid.querySelector(':scope > .lay-ghost');
  if (!g) { g = document.createElement('div'); g.className = 'lay-ghost'; g.setAttribute('aria-hidden', 'true'); grid.appendChild(g); }
  g.style.gridColumn = `${p.x + 1} / span ${p.w}`;
  g.style.gridRow = `${p.y + 1} / span ${p.h}`;
}
function stop(cancel) {
  const s = st; st = null;
  if (!s) return;
  s.card.classList.remove('dragging', 'resizing');
  s.card.style.transform = '';
  s.grid.querySelector(':scope > .lay-ghost')?.remove();
  if (cancel || !s.started || !s.target) return;
  const ctx = app.ctx();
  const d = layoutOf(ctx, s.S);
  if (!d) return;
  const page = activePage(d);
  const t = s.target;
  const widgets = s.mode === 'resize' ? resizeTo(page.widgets, s.wid, t.w, t.h) : moveTo(page.widgets, s.wid, t.x, t.y);
  const after = widgets.find((w) => w.id === s.wid);
  saveLayout(ctx, s.S, replaceFree(d, widgets), ctx.t(s.mode === 'resize' ? 'dash.undo.size' : 'dash.undo.move'));
  app.renderNow();
  document.querySelector(`${s.S.root} [data-w="${s.wid}"] ${s.mode === 'resize' ? '.lay-rs' : '.wd-grip'}`)?.focus({ preventScroll: true });
  const title = s.S.item(ctx, after?.type)?.title || after?.type || '';
  if (after) ctx.announce(ctx.t(s.mode === 'resize' ? 'lay.free.resized' : 'lay.free.moved', { title, x: after.x + 1, y: after.y + 1, w: after.w, h: after.h }));
}

/** Glisser et agrandir à la souris dans la grille libre d'une surface (une fois par surface). */
export function installFreeDrag(S) {
  if (ready.has(S.key) || typeof document === 'undefined') return;
  ready.add(S.key);
  document.addEventListener('pointerdown', (ev) => {
    if (ev.button > 0) return;
    const handle = ev.target.closest?.('[data-lay-edit] .lay-free .wd-grip, [data-lay-edit] .lay-free .lay-rs');
    const grid = handle?.closest('.lay-free');
    if (!handle || !grid?.matches(S.root)) return;
    const card = handle.closest('[data-w]');
    if (!card) return;
    const ctx = app.ctx();
    const d = layoutOf(ctx, S);
    const w = d && settle(activePage(d).widgets).find((x) => x.id === card.dataset.w);
    if (!w) return;
    const r = card.getBoundingClientRect();
    st = { S, grid, card, wid: w.id, w, mode: handle.classList.contains('lay-rs') ? 'resize' : 'move', x0: ev.clientX, y0: ev.clientY, dx: ev.clientX - r.left, dy: ev.clientY - r.top, started: false, target: null, pid: ev.pointerId };
    try { handle.setPointerCapture(ev.pointerId); } catch (e) { /* pointeur déjà relâché */ }
  });
  document.addEventListener('pointermove', (ev) => {
    if (!st || st.S !== S || ev.pointerId !== st.pid) return;
    const mx = ev.clientX - st.x0, my = ev.clientY - st.y0;
    if (!st.started) {
      if (Math.hypot(mx, my) < 5) return;
      st.started = true;
      st.card.classList.add(st.mode === 'resize' ? 'resizing' : 'dragging');
    }
    ev.preventDefault();
    const m = metrics(st.grid);
    if (st.mode === 'move') {
      st.card.style.transform = `translate(${mx}px, ${my}px)`;
      // case du coin haut-gauche du panneau (un peu de marge : la case la plus proche)
      const c = cellAt(m, ev.clientX - st.dx + 12, ev.clientY - st.dy + 12);
      st.target = { x: Math.min(c.x, 12 - st.w.w), y: c.y, w: st.w.w, h: st.w.h };
    } else {
      const c = cellAt(m, ev.clientX, ev.clientY);
      st.target = { x: st.w.x, y: st.w.y, w: Math.max(2, Math.min(12 - st.w.x, c.x - st.w.x + 1)), h: Math.max(1, Math.min(30, c.y - st.w.y + 1)) };
    }
    ghost(st.grid, st.target);
  }, { passive: false });
  document.addEventListener('pointerup', (ev) => { if (st && st.S === S && ev.pointerId === st.pid) stop(false); });
  document.addEventListener('pointercancel', (ev) => { if (st && st.S === S && ev.pointerId === st.pid) stop(true); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && st) stop(true); });
}

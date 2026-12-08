/* Aperçu 3D de l'atelier de dés (3.1, VP38) : un d20 (et un d6) dans l'apparence choisie, qui tourne quelques secondes
   après chaque changement puis s'arrête face 20 vers soi (WCAG 2.2.2 : rien ne bouge plus de 5 s sans qu'on le
   demande) ; on le fait tourner du doigt ou à la souris, et aux flèches du clavier. Même rendu que les vrais jets
   (core/des3d/rendu.js, sur son propre petit canvas) ; chargé à la demande avec l'atelier, jamais dans le socle.
   Sans WebGL 2, ou animations réduites : null, et l'atelier garde son aperçu dessiné (SVG). */
import { creerRendu, perspective, lookAt, mul4, modelMatrix } from './rendu.js';
import { solide } from './geometrie.js';
import { qMul } from './physique.js';

const IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const TOUR_MS = 4200;
const norm = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Quaternion [x, y, z, w] qui amène le vecteur unitaire a sur b. */
export function versVecteur(a, b) {
  const d = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  if (d > 0.99999) return [0, 0, 0, 1];
  let ax = cross(a, b);
  if (Math.hypot(...ax) < 1e-6) ax = Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]);
  ax = norm(ax);
  const t = Math.acos(d) / 2;
  return [ax[0] * Math.sin(t), ax[1] * Math.sin(t), ax[2] * Math.sin(t), Math.cos(t)];
}
/** Rotation d'angle a autour d'un axe unitaire. */
const autour = (ax, a) => [ax[0] * Math.sin(a / 2), ax[1] * Math.sin(a / 2), ax[2] * Math.sin(a / 2), Math.cos(a / 2)];
/** Position de la face portant l'étiquette n (normale dans le repère du dé). */
function normaleDe(type, n) {
  const s = solide(type);
  const i = s.faces.findIndex((f, fi) => s.labels[fi] === n);
  return i >= 0 ? s.faces[i].n : [0, 1, 0];
}

/**
 * Lance l'aperçu sur un canvas (taille CSS fixée par la feuille de style). Renvoie { maj(look), arreter() } ou null.
 * @param {HTMLCanvasElement} canvas @param {any} look apparence normalisée @param {{ font?: string }} [o]
 */
export function apercu(canvas, look, { font } = {}) {
  let R = null;
  try { R = creerRendu(canvas, { font }); } catch (e) { R = null; }
  if (!R) return null;
  let L = look, raf = 0, depart = performance.now(), drag = null, angleMain = 0, inclinaison = 0;
  const eye = [0, 2.6, 4.4];
  const dirOeil = norm([eye[0], eye[1] - 1.05, eye[2]]);
  // d20 face 20 vers l'œil ; d6 face 6 vers l'œil
  const q20 = versVecteur(normaleDe(20, 20), dirOeil);
  const q6 = versVecteur(normaleDe(6, 6), dirOeil);
  const ease = (x) => 1 - (1 - x) ** 3;
  function frame(now) {
    raf = 0;
    if (!canvas.isConnected) { arreter(); return; }
    const k = Math.min(1, (now - depart) / TOUR_MS);
    const spin = (1 - ease(k)) * Math.PI * 4 + angleMain;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) { if (k < 1) raf = requestAnimationFrame(frame); return; }
    R.resize();
    const vp = mul4(perspective(0.62, w / h, 0.1, 40), lookAt(eye, [0, 0.95, 0]));
    const tourne = qMul(autour([1, 0, 0], inclinaison), autour([0, 1, 0], spin));
    const s20 = solide(20), s6 = solide(6);
    const dice = [
      { type: 20, kind: 'd20', model: modelMatrix([-0.75, s20.r, 0], qMul(tourne, q20), IDENT), look: L, dim: 0, glow: 0, alpha: 1, shadow: 0.28 },
      { type: 6, kind: 'd6', model: modelMatrix([1.25, s6.r, 0.35], qMul(autour([0, 1, 0], -spin * 0.7 + 0.5), q6), IDENT), look: L, dim: 0, glow: 0, alpha: 1, shadow: 0.28 },
    ];
    try { R.draw([{ rect: { x: 0, y: 0, w, h }, viewProj: vp, eye, dice }]); } catch (e) { arreter(); return; }
    canvas.dataset.tour = k < 1 || drag ? 'on' : 'off';
    if (k < 1 && !document.hidden) raf = requestAnimationFrame(frame);
  }
  const relancer = () => { if (!raf) raf = requestAnimationFrame(frame); };
  // tourner à la main (pointeur) et au clavier
  const down = (e) => { drag = { x: e.clientX, y: e.clientY, a: angleMain, i: inclinaison }; depart = 0; canvas.setPointerCapture?.(e.pointerId); };
  const move = (e) => {
    if (!drag) return;
    angleMain = drag.a + (e.clientX - drag.x) / 60;
    inclinaison = Math.max(-1.2, Math.min(1.2, drag.i + (e.clientY - drag.y) / 80));
    relancer();
  };
  const up = () => { drag = null; relancer(); };
  const key = (e) => {
    const d = { ArrowLeft: [-0.3, 0], ArrowRight: [0.3, 0], ArrowUp: [0, -0.2], ArrowDown: [0, 0.2] }[e.key];
    if (!d) return;
    e.preventDefault();
    depart = 0; angleMain += d[0]; inclinaison = Math.max(-1.2, Math.min(1.2, inclinaison + d[1]));
    relancer();
  };
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('keydown', key);
  relancer();
  function arreter() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', up);
    canvas.removeEventListener('keydown', key);
    try { R.destroy(); } catch (e) { /* */ }
  }
  return {
    /** Nouvelle apparence : le dé refait un tour puis se pose face 20 vers soi. */
    maj(look2) { L = look2; depart = performance.now(); angleMain = 0; inclinaison = 0; relancer(); },
    arreter,
    get canvas() { return canvas; },
  };
}

/* Lumière qui suit le geste (3.0, VP17). Une lumière virtuelle éclaire l'interface : sa position (--mvt-lx, --mvt-ly,
   de 0 à 1, sur <html>) suit la souris, ou l'inclinaison du téléphone (deviceorientation) quand la personne l'a voulu
   (Réglages → Apparence ; sur iPhone, la permission n'est demandée que sur ce geste-là). Les feuilles de style s'en
   servent pour les reflets des bords dorés, des sceaux, des lettrines et des objets rares, et le reflet holographique
   des objets légendaires (styles/mouvement.css, « VP17 ») ; les cartes cliquables penchent légèrement sous la souris.
   Coût : une seule écoute par source, au plus une écriture par image (requestAnimationFrame), rien quand l'onglet est
   caché, rien quand les animations sont coupées ou réduites. Logique pure : lightFromPointer, lightFromTilt, tiltOf. */
import { motionLevel } from './theme.js';

const clamp = (n, a = 0, b = 1) => Math.min(b, Math.max(a, n));
const r3 = (n) => Math.round(n * 1000) / 1000;
/** Position de la lumière d'après le pointeur (coordonnées de la fenêtre). */
export const lightFromPointer = (x, y, w, h) => ({ x: r3(clamp(w ? x / w : 0.5)), y: r3(clamp(h ? y / h : 0.5)) });
/**
 * Position de la lumière d'après l'inclinaison : gamma (gauche-droite, −90..90) et beta (avant-arrière, −180..180). Le
 * téléphone tenu en main penche d'environ 45° vers soi : c'est la position de repos (lumière au centre, un peu haute).
 */
export const lightFromTilt = (beta, gamma) => ({ x: r3(clamp(0.5 + (Number(gamma) || 0) / 60)), y: r3(clamp(0.35 + ((Number(beta) || 45) - 45) / 70)) });
/** Inclinaison d'une carte sous la souris : position dans la carte (−1..1 sur chaque axe). */
export const tiltOf = (x, y, rect) => ({ x: r3(clamp(rect.width ? ((x - rect.left) / rect.width) * 2 - 1 : 0, -1, 1)), y: r3(clamp(rect.height ? ((y - rect.top) / rect.height) * 2 - 1 : 0, -1, 1)) });

/** Cartes qui penchent sous la souris (parallaxe 3D légère) : cartes cliquables seulement. */
export const TILT_SEL = '.wk-card, .esp-tile, .lv-card, a.card';

let pending = null;
let frame = 0;
let last = { x: -1, y: -1 };
let tiltEl = null;
let tiltVal = null;
let gyro = false;
/** Éléments qui prennent la lumière (styles/mouvement.css « VP17 »). La position n'est écrite que sur eux : une variable
 * posée sur <html> ferait recalculer les styles de toute la page à chaque image (mesuré : 30 i/s au lieu de 60 sur un
 * téléphone moyen simulé). */
export const LIGHT_SEL = '#top, li[data-rarity], .mvt-lettrine';
const on = () => motionLevel() === 'normal' && document.visibilityState === 'visible';
function paint(v) {
  for (const el of document.querySelectorAll(LIGHT_SEL)) {
    el.style.setProperty('--mvt-lx', String(v.x));
    el.style.setProperty('--mvt-ly', String(v.y));
  }
}
/** Après un rendu (core/motion.js) : le morph a pu retirer la position posée sur un élément redessiné. */
export function relight() { if (last.x >= 0 && on()) paint(last); }
function flush() {
  frame = 0;
  if (!on()) return;
  if (pending && (Math.abs(pending.x - last.x) > 0.01 || Math.abs(pending.y - last.y) > 0.01)) {
    last = pending;
    paint(last);
  }
  pending = null;
  if (tiltEl) {
    if (tiltVal) { tiltEl.style.setProperty('--mvt-tx', String(tiltVal.x)); tiltEl.style.setProperty('--mvt-ty', String(tiltVal.y)); tiltEl.dataset.mvtTilt = '1'; }
    else { tiltEl.style.removeProperty('--mvt-tx'); tiltEl.style.removeProperty('--mvt-ty'); delete tiltEl.dataset.mvtTilt; tiltEl = null; }
  }
}
const schedule = () => { if (!frame) frame = requestAnimationFrame(flush); };
function onPointer(e) {
  if (e.pointerType === 'touch' || !on()) return;
  if (!gyro) pending = lightFromPointer(e.clientX, e.clientY, innerWidth, innerHeight);
  const card = e.target?.closest?.(TILT_SEL);
  if (card !== tiltEl && tiltEl) { const old = tiltEl; old.style.removeProperty('--mvt-tx'); old.style.removeProperty('--mvt-ty'); delete old.dataset.mvtTilt; }
  tiltEl = card || null;
  tiltVal = card ? tiltOf(e.clientX, e.clientY, card.getBoundingClientRect()) : null;
  schedule();
}
function onLeave() { if (tiltEl) { tiltVal = null; schedule(); } }
function onTilt(e) {
  if (!on() || e.beta == null) return;
  pending = lightFromTilt(e.beta, e.gamma);
  schedule();
}

/** Gyroscope : demande la permission (iPhone) seulement si appelé depuis un geste ; renvoie true si l'écoute est posée. */
export async function enableTilt(want) {
  if (typeof window === 'undefined') return false;
  if (!want) { window.removeEventListener('deviceorientation', onTilt); gyro = false; return true; }
  const DOE = window.DeviceOrientationEvent;
  if (!DOE) return false;
  if (typeof DOE.requestPermission === 'function') {
    try { if ((await DOE.requestPermission()) !== 'granted') return false; } catch (e) { return false; }
  }
  if (!gyro) window.addEventListener('deviceorientation', onTilt, { passive: true });
  gyro = true;
  return true;
}
/** Sans permission à demander (Android, PC), l'inclinaison peut être rebranchée au démarrage si la personne l'avait voulue. */
export const tiltNeedsPermission = () => typeof window !== 'undefined' && typeof window.DeviceOrientationEvent?.requestPermission === 'function';
/**
 * Préférence tiltLight appliquée (4.3 : src/noyau.js, à son arrivée et à chaque changement). Sur iPhone, la permission ne peut être
 * demandée que sur un geste : elle l'est au premier toucher de la personne (Safari ne la redemande pas une fois donnée).
 */
export function syncTilt(want) {
  if (typeof window === 'undefined') return;
  if (!want) { if (gyro) enableTilt(false); return; }
  if (gyro) return;
  if (!tiltNeedsPermission()) { enableTilt(true); return; }
  if (waiting) return;
  waiting = true;
  window.addEventListener('pointerup', () => { waiting = false; enableTilt(true); }, { once: true, capture: true });
}
let waiting = false;

let installed = false;
/** Écoutes uniques (4.3 : posées par le noyau de campagne, src/noyau.js, à son arrivée). */
export function installLight() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  if (typeof matchMedia === 'function' && matchMedia('(hover: hover)').matches) {
    document.addEventListener('pointermove', onPointer, { passive: true });
    document.addEventListener('pointerleave', onLeave, { passive: true });
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible' && frame) { cancelAnimationFrame(frame); frame = 0; } });
}

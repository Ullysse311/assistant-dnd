/* Effets visuels des gestes (3.0, VP6), sortis de core/motion.js en 4.3 (cure du socle) : ils ne servent que sur les
   écrans de campagne (PV, repos long, sceau), donc arrivent avec le noyau de campagne (src/noyau.js : installRetours).
   - effet(kind, o) : secousse et lueur rouge (dégâts), halo vert (soins), chandelle (repos long), rebond (sceau) ;
     core/motion.js feedback() l'appelle après la vibration et le son ;
   - hpChanges(root) : PV affichés qui changent d'un rendu à l'autre (attributs data-mvt-hp, core/motion.js hpAttrs),
     passe après chaque rendu (onAfterRender).
   Mêmes règles que core/motion.js : version réduite (fondu, sans déplacement), aucune (rien) ; calques décoratifs sans
   clic pris. */
import { motionLevel } from './theme.js';
import { motionOn, curve, anim, onAfterRender, setEffets } from './motion.js';

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function hurt(el) {
  const lvl = motionLevel();
  if (lvl === 'none' || !el) return;
  const glow = 'color-mix(in srgb, var(--bad) 55%, transparent)';
  if (lvl === 'normal') anim(el, [{ transform: 'translateX(0)' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(3px)' }, { transform: 'translateX(-2px)' }, { transform: 'translateX(1px)' }, { transform: 'translateX(0)' }], { duration: 360, easing: 'ease-out' });
  anim(el, [{ boxShadow: `0 0 0 0 ${glow}`, filter: 'none' }, { boxShadow: `0 0 18px 4px ${glow}`, offset: 0.25 }, { boxShadow: '0 0 0 0 transparent' }], { duration: lvl === 'normal' ? 560 : 300, easing: 'ease-out' });
}
function heal(el) {
  const lvl = motionLevel();
  if (lvl === 'none' || !el) return;
  if (lvl === 'reduced') { anim(el, [{ boxShadow: '0 0 0 0 transparent' }, { boxShadow: '0 0 14px 3px color-mix(in srgb, var(--ok) 45%, transparent)', offset: 0.3 }, { boxShadow: '0 0 0 0 transparent' }], { duration: 300 }); return; }
  // halo vert qui monte : un calque décoratif posé sur la page, à la place de l'élément, le temps de l'effet (aucun clic
  // pris ; hors de l'élément pour qu'un nouveau rendu de l'écran ne l'efface pas en route)
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const halo = document.createElement('span');
  halo.className = 'mvt-halo';
  halo.setAttribute('aria-hidden', 'true');
  halo.style.cssText = `left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;border-radius:${getComputedStyle(el).borderRadius}`;
  document.body.appendChild(halo);
  const a = anim(halo, [{ opacity: 0, transform: 'translateY(40%) scaleY(.6)' }, { opacity: 1, offset: 0.35 }, { opacity: 0, transform: 'translateY(-55%) scaleY(1.1)' }], { duration: 580, easing: 'cubic-bezier(.2, .7, .2, 1)' });
  const drop = () => halo.remove();
  if (a) { a.onfinish = drop; a.oncancel = drop; } else drop();
  setTimeout(drop, 800);
}
let candleAt = 0;
/** Repos long : la chandelle s'éteint puis se rallume (calque décoratif, au plus une fois par seconde). */
function candle() {
  const lvl = motionLevel();
  if (lvl === 'none' || typeof document === 'undefined' || now() - candleAt < 1000) return;
  candleAt = now();
  const el = document.createElement('div');
  el.className = 'mvt-candle';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<svg viewBox="0 0 40 64" width="40" height="64"><defs><radialGradient id="mvt-flame" cx="50%" cy="70%" r="60%"><stop offset="0" style="stop-color:color-mix(in srgb, var(--warn) 20%, var(--surface))"/><stop offset=".45" style="stop-color:var(--warn)"/><stop offset="1" style="stop-color:var(--bad);stop-opacity:0"/></radialGradient></defs>'
    + '<path class="mvt-candle-flame" d="M20 6c6 9 9 14 9 19a9 9 0 0 1-18 0c0-5 3-10 9-19z" fill="url(#mvt-flame)"/><path class="mvt-candle-smoke" d="M20 22c-3-5 3-8 0-13s3-7 1-10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0"/>'
    + '<rect x="13" y="34" width="14" height="28" rx="3" fill="currentColor" opacity=".85"/><path d="M20 28v7" stroke="currentColor" stroke-width="1.6"/></svg>';
  document.body.appendChild(el);
  const flame = el.querySelector('.mvt-candle-flame');
  const smoke = el.querySelector('.mvt-candle-smoke');
  const d = lvl === 'normal' ? 580 : 320;
  anim(el, [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], { duration: d, fill: 'forwards' });
  if (lvl === 'normal') {
    anim(flame, [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(.2, .1)', opacity: 0, offset: 0.35 }, { transform: 'scale(.2, .1)', opacity: 0, offset: 0.5 }, { transform: 'scale(1.15)', opacity: 1, offset: 0.8 }, { transform: 'scale(1)', opacity: 1 }], { duration: d, easing: 'ease-in-out' });
    anim(smoke, [{ opacity: 0, transform: 'translateY(0)' }, { opacity: 0.6, offset: 0.4 }, { opacity: 0, transform: 'translateY(-10px)', offset: 0.75 }, { opacity: 0 }], { duration: d });
    const veil = document.createElement('div');
    veil.className = 'mvt-voile';
    veil.setAttribute('aria-hidden', 'true');
    document.body.appendChild(veil);
    anim(veil, [{ opacity: 0 }, { opacity: 1, offset: 0.4 }, { opacity: 0, offset: 0.8 }, { opacity: 0 }], { duration: d, easing: 'ease-in-out' });
    setTimeout(() => veil.remove(), d + 80);
  }
  setTimeout(() => el.remove(), d + 80);
}
/** Sceau posé (publication, validation) : un petit rebond de l'élément. */
function seal(el) { if (motionOn() && el) anim(el, [{ transform: 'scale(1)' }, { transform: 'scale(.94)', offset: 0.3 }, { transform: 'scale(1)' }], { duration: 420, easing: curve('ressort') }); }

/** Effet visuel d'un geste (core/motion.js feedback) : kind damage | heal | rest | seal ; o : { el }. */
export function effet(kind, o = {}) {
  if (kind === 'rest') candle();
  else if (kind === 'seal') seal(o.el);
  else if (kind === 'damage' && o.el) hurt(o.el);
  else if (kind === 'heal' && o.el) heal(o.el);
}

/** PV affichés qui changent d'un rendu à l'autre : secousse et lueur rouge (baisse), halo vert (hausse). */
const hpSeen = new Map();
export function hpChanges(root) {
  const els = root.querySelectorAll('[data-mvt-hp]');
  if (!els.length) return;
  const byKey = new Map();
  for (const el of els) { const k = el.dataset.mvtHp; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(el); }
  for (const [k, list] of byKey) {
    const v = Number(list[0].dataset.mvtV);
    if (!Number.isFinite(v)) continue;
    const prev = hpSeen.get(k);
    hpSeen.set(k, v);
    if (prev === undefined || prev === v) continue;
    for (const el of list) (v < prev ? hurt : heal)(el);
  }
  if (hpSeen.size > 200) hpSeen.clear();
}

let installed = false;
/** Branche les effets des gestes et la passe des PV (une fois, par le noyau de campagne). */
export function installRetours() {
  if (installed) return;
  installed = true;
  setEffets(effet);
  onAfterRender(() => { if (typeof document !== 'undefined') hpChanges(document); });
}

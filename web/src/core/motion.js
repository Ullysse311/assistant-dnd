/* Moteur de mouvement (3.0, VP5) et retour des gestes (VP6). Aucune bibliothèque : Web Animations, transitions de vue,
   requestAnimationFrame. Logique pure en tête de fichier (ressort, FLIP, échelonnement, compteur) : testée sous Node
   (test/web/mouvement.test.js) ; rien ne touche au DOM à l'import.

   Règles (docs/DIRECTION_ARTISTIQUE.md, « Mouvement ») :
   - un geste dure moins de 0,6 s et ne bloque jamais la saisie (aucun calque qui prend les clics, aucune attente) ;
   - chaque effet a sa version fixe : réglage « Animations » (normal | reduced | none, core/theme.js motionLevel()) et
     préférence de l'appareil (prefers-reduced-motion) ; réduites = fondus courts sans déplacement, aucune = rien ;
   - son et vibrations coupés par défaut, activés par personne (Réglages → Apparence : « Sons », « Vibrations ») ;
   - les crochets du DOM ne changent pas : les effets se posent par attributs data-mvt-* ajoutés au HTML des vues, ou par
     des animations Web (element.animate) qui survivent au morph (core/dom.js réécrit les attributs, pas les animations).

   API :
   - SPRINGS, springStep, springSamples, springEasing, animateSpring : ressorts (physique simple, interruptibles) ;
   - flipDelta, flipKeyframes, flip : technique FLIP ; stagger : échelonnement ;
   - odometerHtml : PV qui défilent comme un compteur mécanique (CSS seul, styles/mouvement.css) ;
   - bleedHtml : barre de PV qui « saigne » (la part perdue s'efface en retard) ;
   - feedback(kind, o) : dégâts, soins, repos long, sceau… (effet visuel + vibration + son) ;
   - vtBefore, vtAfter, vtDone : transitions nommées entre écrans (data-vt sur la source et la destination) ;
   - afterRender(root) : passe après chaque rendu (core/app.js) : PV qui changent, indicateur d'onglet, plans d'en-tête. */
import { motionLevel } from './theme.js';
import { play } from './sound.js';
import { inkPass } from './motion-encre.js';
import { installLight, relight } from './motion-lumiere.js';
import { installTableau } from './motion-tableau.js';

// ------------------------------------------------------------ ressorts
/** Réglages de ressort nommés (raideur k, amortissement c, masse m). « doux » : sans dépassement visible ; « vif » : léger
    dépassement ; « rebond » : interrupteurs, sceaux. */
export const SPRINGS = Object.freeze({
  doux: Object.freeze({ stiffness: 170, damping: 26, mass: 1 }),
  vif: Object.freeze({ stiffness: 320, damping: 24, mass: 1 }),
  rebond: Object.freeze({ stiffness: 420, damping: 18, mass: 1 }),
});
const cfgOf = (c) => (typeof c === 'string' ? SPRINGS[c] || SPRINGS.doux : { ...SPRINGS.doux, ...(c || {}) });

/**
 * Un pas du ressort vers target (Euler semi-implicite, sous-pas de 1/240 s : stable même à 30 images par seconde).
 * s : { x, v } (position, vitesse par seconde) ; dt en secondes. Renvoie le nouvel état (s n'est pas modifié).
 */
export function springStep(s, target, cfg, dt) {
  const { stiffness: k, damping: c, mass: m } = cfgOf(cfg);
  let x = Number(s.x) || 0, v = Number(s.v) || 0;
  const n = Math.max(1, Math.ceil(Math.max(0, dt) * 240));
  const h = Math.max(0, dt) / n;
  for (let i = 0; i < n; i++) {
    const a = (-k * (x - target) - c * v) / m;
    v += a * h;
    x += v * h;
  }
  return { x, v };
}
/** Au repos ? (écart et vitesse sous le seuil, relatifs à l'amplitude du mouvement). */
export const springSettled = (s, target, span = 1, eps = 0.001) => Math.abs(s.x - target) <= eps * Math.max(1, Math.abs(span)) && Math.abs(s.v) <= eps * 10 * Math.max(1, Math.abs(span));

/**
 * Échantillons d'un ressort de 0 à 1 (progression), une valeur par image à fps ; s'arrête au repos (maxMs au plus).
 * o.velocity : vitesse de départ en unités de progression par seconde. Renvoie { values, duration } (ms).
 */
export function springSamples(cfg, { fps = 60, maxMs = 1500, velocity = 0 } = {}) {
  const dt = 1 / fps;
  let s = { x: 0, v: velocity };
  const values = [0];
  const max = Math.ceil((maxMs / 1000) * fps);
  for (let i = 0; i < max; i++) {
    s = springStep(s, 1, cfg, dt);
    values.push(s.x);
    if (springSettled(s, 1)) break;
  }
  values[values.length - 1] = 1;
  return { values, duration: Math.round(((values.length - 1) / fps) * 1000) };
}
/** Courbe CSS linear(…) d'un ressort (pour transition-timing-function ou les animations Web) et sa durée. */
export function springEasing(cfg, o = {}) {
  const { values, duration } = springSamples(cfg, { fps: 30, ...o });
  const pts = values.map((v) => String(Math.round(v * 1000) / 1000));
  return { easing: `linear(${pts.join(', ')})`, duration };
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const raf = (fn) => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(() => fn(now()), 16));
const caf = (id) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id));

/**
 * Ressort animé par requestAnimationFrame, interruptible : retarget(to) change de cible en gardant la vitesse (un geste
 * repris en cours de route ne saute pas). o : { from, to, velocity, spring, onUpdate(x, v), onDone(x), still }.
 * still (ou animations coupées) : saute à la cible tout de suite. Renvoie { stop(), retarget(to, v?), value, velocity }.
 */
export function animateSpring({ from = 0, to = 1, velocity = 0, spring = 'doux', onUpdate = () => {}, onDone = () => {}, still } = {}) {
  let s = { x: from, v: velocity };
  let target = to;
  let span = to - from;
  let id = null;
  let last = 0;
  let done = false;
  const finish = () => { if (done) return; done = true; s = { x: target, v: 0 }; onUpdate(target, 0); onDone(target); };
  const handle = {
    get value() { return s.x; },
    get velocity() { return s.v; },
    stop() { if (id !== null) caf(id); id = null; done = true; },
    retarget(next, v) {
      target = next; span = next - s.x || span; if (typeof v === 'number') s = { ...s, v };
      if (done) { done = false; last = 0; id = raf(tick); }
    },
  };
  const tick = (t) => {
    if (done) return;
    const dt = last ? Math.min(0.064, Math.max(0, (t - last) / 1000)) : 1 / 60;
    last = t;
    s = springStep(s, target, spring, dt);
    if (springSettled(s, target, span)) { id = null; finish(); return; }
    onUpdate(s.x, s.v);
    id = raf(tick);
  };
  if (still ?? !motionOn()) finish(); else id = raf(tick);
  return handle;
}

// ------------------------------------------------------------ FLIP et échelonnement
/** Écart entre deux rectangles (avant, après) : translation et échelle qui ramènent « après » sur « avant ». */
export function flipDelta(first, last) {
  const sx = last.width ? first.width / last.width : 1;
  const sy = last.height ? first.height / last.height : 1;
  return { dx: first.left - last.left, dy: first.top - last.top, sx: Number.isFinite(sx) && sx > 0 ? sx : 1, sy: Number.isFinite(sy) && sy > 0 ? sy : 1 };
}
export const flipIdle = (d) => Math.abs(d.dx) < 0.5 && Math.abs(d.dy) < 0.5 && Math.abs(d.sx - 1) < 0.005 && Math.abs(d.sy - 1) < 0.005;
/** Images clés d'un FLIP (de l'ancienne place à la nouvelle) ; scale : false pour un simple déplacement. */
export function flipKeyframes(d, { scale = true } = {}) {
  const from = `translate(${round(d.dx)}px, ${round(d.dy)}px)${scale && (d.sx !== 1 || d.sy !== 1) ? ` scale(${round(d.sx, 4)}, ${round(d.sy, 4)})` : ''}`;
  return [{ transform: from, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }];
}
const round = (n, p = 2) => Math.round(n * 10 ** p) / 10 ** p;

/**
 * Délai de l'élément i sur n (ms) : o.each entre deux, o.max au total (une longue liste ne traîne pas), o.from :
 * start | end | center.
 */
export function stagger(i, n, { each = 30, max = 240, from = 'start' } = {}) {
  const count = Math.max(1, n | 0);
  const pos = from === 'end' ? count - 1 - i : from === 'center' ? Math.abs(i - (count - 1) / 2) : i;
  const span = Math.max(1, from === 'center' ? (count - 1) / 2 : count - 1);
  const step = Math.min(each, max / span);
  return Math.round(Math.max(0, pos) * step);
}

/**
 * FLIP sur des éléments : mesure, mutate() (le changement du DOM), mesure, puis chaque élément part de son ancienne place.
 * Rien d'animé quand les animations sont coupées ou réduites (mutate() est toujours appelé). Renvoie les animations.
 */
export function flip(els, mutate, { duration = 300, easing = '', each = 0, scale = true } = {}) {
  const list = Array.from(els || []).filter(Boolean);
  if (!motionOn() || typeof Element === 'undefined' || !Element.prototype.animate) { mutate?.(); return []; }
  const first = list.map((el) => el.getBoundingClientRect());
  mutate?.();
  const out = [];
  list.forEach((el, i) => {
    if (!el.isConnected) return;
    const d = flipDelta(first[i], el.getBoundingClientRect());
    if (flipIdle(d)) return;
    out.push(el.animate(flipKeyframes(d, { scale }), { duration, easing: easing || curve('ressort'), delay: each ? stagger(i, list.length, { each }) : 0 }));
  });
  return out;
}

/**
 * FLIP automatique d'une liste rendue par morph : un conteneur [data-mvt-flip] voit ses enfants à clé (data-key) glisser
 * de leur ancienne place à la nouvelle quand leur ordre change (initiative triée, liste réordonnée). Positions relatives
 * au conteneur (le défilement n'y fait rien), mesurées seulement quand l'ordre change ; au plus 60 enfants.
 */
const flipMemory = new WeakMap();
const posOf = (k) => ({ left: k.offsetLeft, top: k.offsetTop, width: k.offsetWidth, height: k.offsetHeight });
function flipLists(root) {
  for (const box of root.querySelectorAll('[data-mvt-flip]')) {
    const kids = Array.from(box.children).filter((k) => k.dataset.key).slice(0, 60);
    const order = kids.map((k) => k.dataset.key).join('|');
    const mem = flipMemory.get(box);
    if (mem && mem.order === order) continue;
    const pos = new Map(kids.map((k) => [k.dataset.key, posOf(k)]));
    flipMemory.set(box, { order, pos });
    if (!mem || !motionOn()) continue;
    let i = 0;
    for (const k of kids) {
      const a = mem.pos.get(k.dataset.key);
      const b = pos.get(k.dataset.key);
      if (!a || !b) continue;
      const d = { dx: a.left - b.left, dy: a.top - b.top, sx: 1, sy: 1 };
      if (flipIdle(d)) continue;
      anim(k, flipKeyframes(d, { scale: false }), { duration: 320, easing: curve('ressort'), delay: stagger(i++, kids.length, { each: 18, max: 120 }) });
    }
  }
}

// ------------------------------------------------------------ compteur mécanique et barre qui saigne
/** Nombre de chiffres d'un entier (0 → 1). */
export const digitsOf = (n) => String(Math.abs(Math.trunc(Number(n) || 0))).length;
/**
 * Compteur mécanique : un rouleau par chiffre (places : nombre de rouleaux, ceux de gauche vides si le nombre est plus
 * court). Le texte reste le nombre exact (lecteurs d'écran, copier, tests) ; les rouleaux sont dessinés en CSS
 * (::before, texte de remplacement vide) et glissent quand le morph change --d. Sans CSS : le nombre, simplement.
 */
export function odometerHtml(n, { places = 0 } = {}) {
  const v = Math.trunc(Number(n) || 0);
  const neg = v < 0;
  const s = String(Math.abs(v));
  const p = Math.max(s.length, Math.min(6, places | 0));
  const pad = p - s.length;
  let out = '';
  for (let i = 0; i < p; i++) {
    const ch = i < pad ? '' : s[i - pad];
    out += `<span class="mvt-w" style="--d:${ch === '' ? -1 : ch};--i:${p - 1 - i}">${ch}</span>`;
  }
  return `<span class="mvt-odo">${neg ? '-' : ''}${out}</span>`;
}
/** Part perdue d'une barre de PV, posée sous la barre : elle rattrape la vraie valeur en retard (CSS). */
export const bleedHtml = (pct) => `<span class="mvt-bleed" aria-hidden="true" style="width:${Math.max(0, Math.min(100, Math.round(Number(pct) || 0)))}%"></span>`;
/** Attributs d'un bloc de PV suivi (afterRender compare les valeurs d'un rendu à l'autre : dégâts, soins). */
export const hpAttrs = (id, cur) => ` data-mvt-hp="${String(id).replace(/[^\w-]/g, '')}" data-mvt-v="${Math.trunc(Number(cur) || 0)}"`;

// ------------------------------------------------------------ niveaux, courbes, vibrations
/** Mouvement complet permis ? (réglage « Animations » normal, et pas de préférence de l'appareil). */
export const motionOn = () => typeof document !== 'undefined' && motionLevel() === 'normal';
/** Au moins des fondus permis ? (normal ou réduites). */
export const fadesOn = () => typeof document !== 'undefined' && motionLevel() !== 'none';
const CURVES = { sortie: 'cubic-bezier(.2, .7, .2, 1)', entree: 'cubic-bezier(.5, 0, .75, 0)', rebond: 'cubic-bezier(.34, 1.56, .64, 1)', liquide: 'cubic-bezier(.65, -0.2, .25, 1.25)' };
let springCurve = null;
/** Courbe pour element.animate : ressort en linear() si le navigateur le sait, sinon une cubique proche. */
export function curve(name) {
  if (name === 'ressort') {
    if (springCurve === null) {
      springCurve = CURVES.rebond;
      try { if (typeof CSS !== 'undefined' && CSS.supports('transition-timing-function', 'linear(0, 1)')) springCurve = springEasing('vif').easing; } catch (e) { /* */ }
    }
    return springCurve;
  }
  return CURVES[name] || CURVES.sortie;
}

let vibrateOn = false;
/** Réglage « Vibrations » des gestes (préférence gestureVibrate, coupée par défaut ; la préférence vibrate, elle, garde
   les alertes « à toi » et les demandes de jet) : posé par core/app.js comme le son. */
export const setVibrate = (v) => { vibrateOn = !!v; };
/** Motifs de vibration courts (ms) : Android ; ailleurs, rien. */
export const BUZZ = Object.freeze({ damage: [18, 40, 18], heal: [10], rest: [12, 60, 12], seal: [24], tap: [8], crit: [10, 30, 10, 30, 40] });
/** Vibre (si la personne l'a voulu et si l'appareil sait le faire). Renvoie true si une vibration est partie. */
export function buzz(kind) {
  if (!vibrateOn || !BUZZ[kind] || typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
  try { return navigator.vibrate(BUZZ[kind]) !== false; } catch (e) { return false; }
}

// ------------------------------------------------------------ retour des gestes (VP6)
/* Effets visuels par Web Animations : ils survivent au morph et n'interceptent rien (pointer-events inchangés).
   Version réduite : un fondu de couleur, sans déplacement ; aucune : rien. */
const anim = (el, frames, o) => { try { return el?.animate ? el.animate(frames, o) : null; } catch (e) { return null; } };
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

/**
 * Retour d'un geste. kind : damage | heal | rest | seal | save | crit. o : { el (élément visé), sound (nom du son, false
 * pour aucun), buzz (false pour aucune vibration) }. Les effets visuels des PV passent aussi par afterRender (toute
 * baisse ou hausse affichée, même faite par le MJ) ; ici, la vibration et le son du geste de la personne.
 */
export function feedback(kind, o = {}) {
  if (o.buzz !== false) buzz(kind);
  if (o.sound) play(o.sound);
  if (kind === 'rest') candle();
  else if (kind === 'seal') seal(o.el);
  else if (kind === 'damage' && o.el) hurt(o.el);
  else if (kind === 'heal' && o.el) heal(o.el);
}

/** PV affichés qui changent d'un rendu à l'autre : secousse et lueur rouge (baisse), halo vert (hausse). */
const hpSeen = new Map();
function hpChanges(root) {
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

// ------------------------------------------------------------ indicateur d'onglet « liquide » (VP41)
/* Quand l'onglet courant change, une goutte part de l'ancien onglet et s'étire jusqu'au nouveau, puis se résorbe :
   calque posé sur <body> (le morph de la barre ne l'efface pas), aucun clic pris, 420 ms. Mesure seulement au changement. */
const TABSETS = [
  { sel: '#subnav .subnav-tabs .stab', edge: 'bottom' },
  { sel: '#tabs .tab', edge: 'top', fixed: true },
  { sel: '#rail .rail-i[data-space]', edge: 'left', fixed: true },
];
const tabSeen = new Map();
function liquidTabs() {
  if (!motionOn()) { tabSeen.clear(); return; }
  for (const set of TABSETS) {
    const on = document.querySelector(`${set.sel}.on`);
    const key = on?.dataset.key || null;
    const prev = tabSeen.get(set.sel);
    tabSeen.set(set.sel, key);
    if (!key || !prev || prev === key || !on.offsetParent) continue;
    let old = null;
    try { old = document.querySelector(`${set.sel}[data-key="${CSS.escape(prev)}"]`); } catch (e) { old = null; }
    if (!old || !old.offsetParent) continue;
    liquidBlob(old.getBoundingClientRect(), on.getBoundingClientRect(), set);
  }
}
function liquidBlob(a, r, { edge, fixed }) {
  const vertical = edge === 'left';
  const lo = vertical ? Math.min(a.top, r.top) : Math.min(a.left, r.left);
  const hi = vertical ? Math.max(a.bottom, r.bottom) : Math.max(a.right, r.right);
  const span = Math.max(1, hi - lo);
  const blob = document.createElement('span');
  blob.className = 'mvt-liquid';
  blob.setAttribute('aria-hidden', 'true');
  blob.dataset.edge = edge;
  const ox = fixed ? 0 : scrollX, oy = fixed ? 0 : scrollY;
  blob.style.position = fixed ? 'fixed' : 'absolute';
  if (vertical) Object.assign(blob.style, { left: `${r.left + 2 + ox}px`, top: `${lo + oy}px`, width: '4px', height: `${span}px` });
  else Object.assign(blob.style, { left: `${lo + ox}px`, top: `${(edge === 'top' ? r.top : r.bottom - 4) + oy}px`, width: `${span}px`, height: '4px' });
  document.body.appendChild(blob);
  const axis = vertical ? 'Y' : 'X';
  const at = (o, s) => ({ transform: `translate${axis}(${Math.round(o)}px) scale${axis}(${Math.max(0.01, s / span).toFixed(4)})` });
  const a0 = (vertical ? a.top : a.left) - lo, s0 = vertical ? a.height : a.width;
  const r0 = (vertical ? r.top : r.left) - lo, s1 = vertical ? r.height : r.width;
  const a1 = anim(blob, [
    { ...at(a0, s0), opacity: 0.9 },
    { ...at(0, span), opacity: 1, offset: 0.45 },
    { ...at(r0, s1), opacity: 0.85, offset: 0.8 },
    { ...at(r0, s1), opacity: 0 },
  ], { duration: 420, easing: 'cubic-bezier(.45, 0, .2, 1)', fill: 'forwards' });
  const drop = () => blob.remove();
  if (a1) { a1.onfinish = drop; a1.oncancel = drop; } else drop();
  setTimeout(drop, 700);
}

// ------------------------------------------------------------ transitions nommées entre écrans
/* La source (élément [data-vt] sous le doigt quand on suit un lien) et la destination (même data-vt dans le nouvel écran)
   reçoivent le même view-transition-name le temps de la transition : la carte d'un PNJ s'agrandit en fiche, le portrait
   vole du bandeau du personnage à sa fiche. Un seul nom à la fois (jamais deux éléments du même nom : la transition
   serait abandonnée). Seulement en mouvement complet ; sinon la transition sobre de base (fondu). */
const HERO = 'mvt-hero', HERO_IMG = 'mvt-hero-img';
const IMG_SEL = '.wk-portrait, .portrait';
let hero = null; // { key, el, at }
let heroDest = null;
const setName = (el, name) => { if (el?.style) el.style.viewTransitionName = name || ''; };
function pickHero(ev) {
  const src = ev.target?.closest?.('[data-vt]');
  if (!src || !ev.target.closest('a[href]')) { hero = null; return; }
  hero = { key: src.dataset.vt, el: src, at: now() };
}
/** Un lien marqué data-vt vient d'être suivi (core/app.js : transition même sans changer d'écran, liste → entrée). */
export const heroPending = () => !!hero && now() - hero.at <= 1500 && hero.el.isConnected && motionOn();
/** Juste avant document.startViewTransition (core/app.js) : nomme la source si un lien vient d'être suivi. */
export function vtBefore() {
  const h = hero;
  hero = null;
  heroDest = null;
  if (!h || !h.el.isConnected || now() - h.at > 1500 || !motionOn()) return false;
  setName(h.el, HERO);
  setName(h.el.querySelector(IMG_SEL), HERO_IMG);
  heroDest = { key: h.key, src: h.el };
  return true;
}
/** Dans la mise à jour de la transition, après le rendu : la destination prend le nom, la source le perd. Si la destination
 * n'est pas encore là (entrée du wiki pas encore chargée), rerender() est rappelé quelques fois (40 ms) pendant 300 ms au
 * plus : renvoie alors une promesse que la transition attend (l'ancien écran reste affiché), puis fondu simple. */
export function vtAfter(rerender = null) {
  if (!heroDest) return undefined;
  const { key, src } = heroDest;
  setName(src, ''); setName(src.querySelector?.(IMG_SEL), '');
  const find = () => { try { return document.querySelector(`#view [data-vt="${CSS.escape(key)}"]`); } catch (e) { return null; } };
  const apply = (dest) => {
    if (!heroDest || !dest) return;
    heroDest.dest = dest;
    setName(dest, HERO);
    const img = dest.querySelector(IMG_SEL);
    if (img && src.querySelector?.(IMG_SEL)) setName(img, HERO_IMG);
  };
  const dest = find();
  if (dest || !rerender) { apply(dest); return undefined; }
  return new Promise((resolve) => {
    let n = 0;
    const tick = () => {
      try { rerender(); } catch (e) { console.error(e); }
      const d = find();
      if (d || ++n >= 8) { apply(d); resolve(); } else setTimeout(tick, 40);
    };
    setTimeout(tick, 40);
  });
}
/** Fin (ou abandon) de la transition : plus aucun nom posé. */
export function vtDone() {
  const d = heroDest?.dest;
  if (d) { setName(d, ''); setName(d.querySelector(IMG_SEL), ''); }
  heroDest = null;
}

// ------------------------------------------------------------ passe après chaque rendu
let hooks = [];
/** Ajoute une passe après rendu (plans d'en-tête, encre…) : fn(root). */
export const onAfterRender = (fn) => { hooks.push(fn); return () => { hooks = hooks.filter((x) => x !== fn); }; };
/** Appelé par core/app.js après chaque rendu de la vue (et de la coquille). Bon marché : quelques querySelector. */
export function afterRender(root) {
  if (typeof document === 'undefined') return;
  const r = root || document;
  try { hpChanges(document); } catch (e) { console.error(e); }
  try { flipLists(r); } catch (e) { console.error(e); }
  try { relight(); } catch (e) { console.error(e); }
  try { liquidTabs(); } catch (e) { console.error(e); }
  try { inkPass(r); } catch (e) { console.error(e); }
  for (const fn of hooks) { try { fn(r); } catch (e) { console.error(e); } }
}

let installed = false;
/** Écoutes uniques (appelé au démarrage par core/app.js) : lien suivi (transitions nommées), bascules (VP41), lumière
    (VP17), repli du défilement des en-têtes (VP18). */
export function installMotion() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  document.addEventListener('click', pickHero, { capture: true, passive: true });
  document.addEventListener('change', onToggle, { passive: true });
  document.addEventListener('click', onPress, { passive: true });
  installLight();
  installTableau();
}

// ------------------------------------------------------------ bascules (VP41) : interrupteur qui bascule avec un léger rebond
/* Choix segmenté (radios .seg) et case à cocher : la pastille choisie arrive avec un petit rebond ; puce ou bouton à
   bascule (aria-pressed) : rebond au toucher. Animation Web (le morph ne l'interrompt pas), jamais plus de 0,4 s. */
function onToggle(e) {
  const el = e.target;
  if (!motionOn() || !el?.matches) return;
  if (el.matches('.seg input[type="radio"]') && el.checked) {
    anim(el.nextElementSibling, [{ transform: 'scale(.9)' }, { transform: 'scale(1)' }], { duration: 360, easing: curve('ressort') });
  }
}
function onPress(e) {
  if (!motionOn()) return;
  const b = e.target?.closest?.('[aria-pressed]');
  if (!b || b.disabled || b.matches('.seg *')) return;
  anim(b, [{ transform: 'scale(.92)' }, { transform: 'scale(1)' }], { duration: 380, easing: curve('ressort') });
}

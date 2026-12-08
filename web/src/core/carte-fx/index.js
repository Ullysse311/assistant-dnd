/* Carte vivante (3.1 : VP8, VP29, VP31, VP32, VP33) : le lecteur, branché après chaque rendu de la carte et de l'écran de
   table (léger : il compare, puis anime ce qui a changé ; les particules sont chargées à la demande, core/carte-fx/
   particules.js). Le serveur décide (gabarits, positions, vision, PV projetés), le client montre :
   - gabarit nouveau : il se déploie depuis son origine ; un gabarit de sort (type de dégâts ou rayon) joue son effet,
     découpé aux cases que CE lecteur voit (aucune case visible : rien du tout, pas même la secousse) ;
   - jeton déplacé par quelqu'un d'autre : il avance case par case (moins de 0,6 s) ;
   - jeton touché (chiffres flottants du lot 4, événement « grimoire:touche ») : éclair et recul ;
   - secousse légère de la carte quand une explosion éclate (seulement en Animations « Normales ») ;
   - teinte du moment du monde (lumiereDuMonde du chantier monde-atlas, lue avec tolérance : absente = neutre).
   « Animations : Réduites » ou « Aucune », économie d'énergie : version fixe lisible, rien qui bouge. */
import { motionLevel } from '../theme.js';
import { templateCells, tokenDiameter, stepOf, ftOf } from '../../../../shared/board.js';
import { cellCorners, cellAt } from '../../../../shared/mapdata.js';
import { effetDuGabarit, cheminCases, dureePas, masqueVisible, cellulesVisibles, lumiereNormalisee } from './logique.js';

// ------------------------------------------------------------ styles (injectés une fois : aucune feuille par écran)
const ANIME = ':root:not([data-motion="reduced"]):not([data-motion="none"]):not([data-cv-eco])';
export const STYLES = `
.cv-teinte{position:absolute;inset:0;pointer-events:none;mix-blend-mode:multiply;z-index:0}
.ct-pz[data-relief="1"] .ct-tok{transform:translate(-50%,-100%) rotate(var(--cv-r,0deg)) scale(1,var(--cv-k,1));transform-origin:50% 100%}
.ct-pz[data-relief="1"] .ct-tok>svg{filter:drop-shadow(0 6px 4px rgb(0 0 0/.4))}
.ct-tok:has(.cv-et-invisible)>svg{opacity:.62}
@media (prefers-reduced-motion:no-preference){
${ANIME} .ct-svg .cv-houle{animation:cv-houle 5.2s ease-in-out infinite alternate}
${ANIME} .ct-svg .cv-volute{animation:cv-volute 16s linear infinite}
${ANIME} .cv-lux.cv-feu{animation:cv-vacille 4.6s ease-in-out infinite}
${ANIME} .ct-vis-lamp.cv-vacille{animation:cv-vacille 4.2s ease-in-out infinite}
${ANIME} .cv-souffle{animation:cv-souffle 5s ease-in-out infinite;transform-box:view-box;transform-origin:50px 50px}
${ANIME} .cv-tour{animation:cv-tourne 9s linear infinite;transform-box:view-box;transform-origin:50px 50px}
${ANIME} .cv-bulle{animation:cv-bulle 4.8s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
${ANIME} .cv-bulle.b2{animation-delay:-1.6s}
${ANIME} .cv-bulle.b3{animation-delay:-3.2s}
${ANIME} .cv-flamme{animation:cv-flamme 4.2s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 100%}
${ANIME} .cv-flamme.b2{animation-delay:-2.1s}
${ANIME} .cv-miroir{animation:cv-tourne 7s linear infinite;transform-box:view-box;transform-origin:50px 50px}
${ANIME} .cv-orbite{animation:cv-tourne 7s linear infinite;transform-box:view-box;transform-origin:50px 50px}
}
@keyframes cv-houle{from{transform:translateX(calc(var(--cv-houle,2px) * -1))}to{transform:translateX(var(--cv-houle,2px))}}
@keyframes cv-volute{to{stroke-dashoffset:calc(var(--cv-vol,40px) * -1)}}
@keyframes cv-vacille{0%,100%{opacity:1}23%{opacity:.86}41%{opacity:.97}63%{opacity:.9}82%{opacity:.98}}
@keyframes cv-souffle{50%{transform:scale(1.05);opacity:.42}}
@keyframes cv-tourne{to{transform:rotate(360deg)}}
@keyframes cv-bulle{0%{transform:translateY(6px);opacity:0}25%{opacity:1}100%{transform:translateY(-14px);opacity:0}}
@keyframes cv-flamme{0%,100%{transform:scale(1,1)}30%{transform:scale(.94,1.08)}60%{transform:scale(1.05,.95)}}
`;
let styled = false;
export function injecterStyles() {
  if (styled || typeof document === 'undefined') return;
  styled = true;
  const st = document.createElement('style');
  st.dataset.cv = '1';
  st.textContent = STYLES;
  document.head.appendChild(st);
}

// ------------------------------------------------------------ économie d'énergie, niveau d'animation
let batterieFaible = false;
try {
  if (typeof navigator !== 'undefined') navigator.getBattery?.().then((b) => { const v = () => { batterieFaible = !b.charging && b.level < 0.2; marquerEco(); }; v(); b.addEventListener('levelchange', v); b.addEventListener('chargingchange', v); }).catch(() => {});
} catch (e) { /* pas de batterie lisible */ }
/** Économie d'énergie : données réduites demandées par le navigateur, ou batterie faible hors charge. */
export const economie = () => !!(typeof navigator !== 'undefined' && navigator.connection?.saveData) || batterieFaible;
function marquerEco() { if (typeof document !== 'undefined') { if (economie()) document.documentElement.dataset.cvEco = '1'; else delete document.documentElement.dataset.cvEco; } }
/** 'normal' (particules, mouvements) | 'reduit' (version fixe, fondus doux) | 'aucun' (version fixe, rien qui bouge). */
export function niveau() {
  const m = motionLevel();
  if (m === 'none') return 'aucun';
  return m === 'reduced' || economie() ? 'reduit' : 'normal';
}

// ------------------------------------------------------------ teinte du moment du monde (monde-atlas)
let lumiere = null; // valeur brute la plus récente
let chargee = false;
/** Lecture tolérante : core/lumiere.js (lumiereCourante) s'il existe dans l'assemblage, sinon un crochet global ; neutre sinon. */
function chargerLumiere() {
  if (chargee || typeof window === 'undefined') return;
  chargee = true;
  window.addEventListener('gdg:lumiere', (ev) => { lumiere = ev?.detail ?? null; });
  import('../lumiere.js?optionnel').then((m) => {
    try { if (typeof m?.lumiereCourante === 'function') lumiere = m.lumiereCourante() ?? lumiere; else if (typeof m?.lumiereDuMonde === 'function' && lumiere == null) lumiere = null; } catch (e) { /* neutre */ }
  }).catch(() => {});
}
/** Teinte de la carte (normalisée) ; v : valeur fournie (écran de table : état.monde), sinon la lumière courante. */
export function teinteMonde(v) {
  chargerLumiere();
  const g = typeof globalThis !== 'undefined' ? /** @type {any} */ (globalThis).grimoireMonde : null;
  let brut = v ?? lumiere;
  if (brut == null && typeof g?.lumiereDuMonde === 'function') { try { brut = g.lumiereDuMonde(); } catch (e) { brut = null; } }
  return lumiereNormalisee(brut).teinte;
}
/** Calque de teinte à poser dans la scène de la carte (au-dessus de la carte, sous les jetons) ; '' si neutre. */
export function teinteHtml(v) {
  const t = teinteMonde(v);
  return t ? `<div class="cv-teinte" data-key="cv-teinte" aria-hidden="true" style="background:${t.couleur.replace(/[^\w#(). ,%-]/g, '')};opacity:${t.opacite}"></div>` : '';
}

// ------------------------------------------------------------ suivi entre deux rendus
const SUIVI = new Map(); // clé de l'hôte → { tpls: Set, toks: Map, vu }
const LOCAL = new Map(); // jeton déplacé ici (glisser, flèches) → instant
const DIRECT = new Map(); // jeton glissé en direct par un autre → instant
/** Le jeton vient d'être déplacé sur cet appareil : pas d'animation à la relecture. */
export const noterDeplacementLocal = (id) => LOCAL.set(id, Date.now());
/** Le jeton bouge en direct (geste d'un autre, lot 4) : il suit déjà le doigt, pas d'animation en plus. */
export const noterDirect = (id) => DIRECT.set(id, Date.now());

const f = (v) => String(Math.round(v * 10) / 10);
const cellsD = (m, cells) => cells.map((i) => `M${cellCorners(m, i).map(([x, y]) => `${f(x)} ${f(y)}`).join('L')}Z`).join('');

/**
 * À appeler après chaque rendu. h : { cle (carte ou écran de table), racine (cadre de la carte), ref() (élément SVG en
 * unités de carte), m (modèle affiché : celui du lecteur), board (plateau affiché, projeté pour lui), gm (vue complète),
 * sight (niveaux de vue décodés ou null), vu (chemin des cases visibles ; '' = toutes), jeton(id) (élément d'un jeton),
 * unite() (pixels du jeton par unité de carte) }.
 */
export function apresRendu(h) {
  if (!h?.racine || !h.m || !h.board || typeof document === 'undefined') return;
  injecterStyles();
  marquerEco();
  prechargerParticules();
  let st = SUIVI.get(h.cle);
  // première vue, retour sur l'écran (l'ancien cadre a quitté la page) ou onglet caché : on retient l'état sans rien
  // rejouer ; une carte restée ouverte sans bouger joue bien le sort lancé dix minutes plus tard
  const neuf = !st || !st.el?.isConnected || document.hidden;
  if (!st) { st = { tpls: new Set(), toks: new Map(), el: null }; SUIVI.set(h.cle, st); }
  if (SUIVI.size > 8) SUIVI.delete(SUIVI.keys().next().value);
  st.el = h.racine;
  const tpls = h.board.templates || [];
  if (!neuf) for (const tpl of tpls) if (!st.tpls.has(tpl.id)) nouveauGabarit(h, tpl);
  st.tpls = new Set(tpls.map((t) => t.id));
  const vus = new Map();
  for (const t of h.board.tokens || []) {
    const old = st.toks.get(t.id);
    if (!neuf && old && (Math.abs(old.x - t.x) > 0.5 || Math.abs(old.y - t.y) > 0.5)) deplacer(h, t, old);
    vus.set(t.id, { x: t.x, y: t.y });
  }
  st.toks = vus;
}

let prechargees = false;
/** Une carte est ouverte (animations normales) : les particules (≈ 3,5 Ko compressés) se chargent au calme, pour que le
 *  premier sort ne paie pas leur chargement au moment où il joue. */
function prechargerParticules() {
  if (prechargees || niveau() !== 'normal') return;
  prechargees = true;
  const charger = () => { import('./particules.js').catch(() => { prechargees = false; }); };
  if (typeof requestIdleCallback === 'function') requestIdleCallback(charger, { timeout: 4000 }); else setTimeout(charger, 1500);
}

function nouveauGabarit(h, tpl) {
  const lvl = niveau();
  const el = h.racine.querySelector(`[data-tpl="${cssEsc(tpl.id)}"]`);
  // le gabarit se déploie depuis son origine (Normales) ou apparaît en fondu (Réduites)
  if (el && lvl !== 'aucun' && el.animate) {
    try {
      el.style.transformOrigin = `${tpl.x}px ${tpl.y}px`;
      el.animate(lvl === 'normal' ? [{ transform: 'scale(.15)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }] : [{ opacity: 0 }, { opacity: 1 }], { duration: lvl === 'normal' ? 460 : 300, easing: 'cubic-bezier(.2,.8,.2,1)' });
    } catch (e) { /* sans Web Animations */ }
  }
  if (!tpl.fx && !tpl.ray) return;
  const effet = effetDuGabarit(tpl);
  if (!effet) return;
  const m = h.m;
  const S = m.kind === 'square' ? m.cell : m.cell * 1.5;
  const k = stepOf(m) / ftOf(h.board);
  const L = Math.max(1, Number(tpl.size) || 0) * k;
  const dir = ((Number(tpl.dir) || 0) * Math.PI) / 180;
  const tx = tpl.x + Math.cos(dir) * L, ty = tpl.y + Math.sin(dir) * L;
  let cells;
  if (tpl.ray) {
    cells = [];
    const n = Math.max(2, Math.ceil(L / (m.cell * 0.3)));
    for (let i = 0; i <= n; i++) { const c = cellAt(m, tpl.x + (tx - tpl.x) * (i / n), tpl.y + (ty - tpl.y) * (i / n)); if (c >= 0 && !cells.includes(c)) cells.push(c); }
  } else cells = templateCells(m, tpl, h.board);
  const masque = masqueVisible(m, { gm: !!h.gm, sight: h.sight || null });
  const vis = cellulesVisibles(cells, masque);
  // rien de la zone n'est visible pour ce lecteur : aucun effet (ni lueur, ni secousse) — rien ne se trahit
  if (!vis.length) { journalHote({ id: tpl.id, type: effet.type, forme: effet.forme, mode: 'invisible' }); return; }
  const ref = h.ref?.();
  if (!ref) return;
  let cx = 0, cy = 0;
  for (const i of vis) { const [x0, y0] = cellCorners(m, i)[0]; cx += x0 + m.cell / 2; cy += y0 + m.cell / 2; }
  cx /= vis.length; cy /= vis.length;
  if (effet.forme === 'sphere') { cx = tpl.x; cy = tpl.y; }
  const o = {
    id: `${h.cle}|${tpl.id}`, effet, mode: lvl, ref, cadre: h.racine,
    vu: h.vu || '', zone: cellsD(m, vis), S, ox: tpl.x, oy: tpl.y, tx, ty, dir, rayon: L, longueur: L, largeur: 5 * k, cx, cy,
  };
  const secoue = !!(effet.secousse && lvl === 'normal' && h.racine.animate);
  journalHote({ id: tpl.id, type: effet.type, forme: effet.forme, mode: lvl === 'normal' ? 'particules' : 'fixe', visibles: vis.length, cases: cells.length, secousse: secoue });
  import('./particules.js').then((P) => P.jouer(o)).catch(() => {});
  if (secoue) {
    try { h.racine.animate([{ translate: '0 0' }, { translate: '3px -2px' }, { translate: '-3px 2px' }, { translate: '2px 1px' }, { translate: '0 0' }], { duration: 320, delay: effet.forme === 'sphere' ? 120 : 60, easing: 'ease-out' }); } catch (e) { /* */ }
  }
}

function deplacer(h, t, old) {
  if (niveau() !== 'normal') return;
  const now = Date.now();
  if (now - (LOCAL.get(t.id) || 0) < 2500 || now - (DIRECT.get(t.id) || 0) < 1200) return;
  const el = h.jeton?.(t.id);
  if (!el || el.classList?.contains('dragging') || !el.animate) return;
  const m = h.m;
  // un pas d'une demi-case ou moins : rien à montrer
  if (Math.hypot(t.x - old.x, t.y - old.y) < m.cell * 0.6) return;
  const u = h.unite ? h.unite() : 1;
  const pts = cheminCases(m, old, t);
  const pas = dureePas(pts.length);
  const at = (p) => `${f((p.x - t.x) * u)}px ${f((p.y - t.y) * u)}px`;
  const frames = [{ translate: at(old) }, ...pts.map((p) => ({ translate: at(p) }))];
  try {
    el.style.transition = 'none';
    el.animate(frames, { duration: pas * pts.length, easing: 'linear' });
  } catch (e) { /* */ }
}

// ------------------------------------------------------------ jeton touché (chiffres flottants du lot 4)
if (typeof document !== 'undefined') {
  document.addEventListener('grimoire:touche', (ev) => {
    const d = ev?.detail;
    if (!d?.id || !(Number(d.valeur) < 0)) return;
    const lvl = niveau();
    if (lvl === 'aucun') return;
    for (const el of document.querySelectorAll(`.ct-pz [data-sel="combattant:${cssEsc(d.id)}"], .tv-map [data-sel="combattant:${cssEsc(d.id)}"]`)) {
      if (!el.animate) continue;
      const w = el.getBoundingClientRect?.().width || 40;
      const r = Math.max(3, Math.min(10, w * 0.12)) * (d.critique ? 1.5 : 1);
      try {
        if (lvl === 'normal') {
          el.animate([{ filter: 'none', translate: '0 0' }, { filter: 'brightness(2.1) saturate(.35)', translate: `${f(r * 0.6)}px ${f(-r)}px`, offset: 0.18 }, { filter: 'brightness(1.2)', translate: `${f(-r * 0.2)}px ${f(r * 0.3)}px`, offset: 0.55 }, { filter: 'none', translate: '0 0' }], { duration: 440, easing: 'ease-out', composite: 'add' });
        } else el.animate([{ filter: 'none' }, { filter: 'drop-shadow(0 0 6px #e0342c)', offset: 0.3 }, { filter: 'none' }], { duration: 600 });
      } catch (e) { /* */ }
      journalHote({ id: d.id, type: 'touche', mode: lvl });
    }
  });
}

// ------------------------------------------------------------ outils
const cssEsc = (s) => (typeof CSS !== 'undefined' && typeof globalThis.CSS?.escape === 'function' ? globalThis.CSS.escape(String(s)) : String(s).replace(/["\\]/g, '\\$&'));
const JOURNAL = [];
function journalHote(x) { JOURNAL.push({ ...x, a: Date.now() }); if (JOURNAL.length > 40) JOURNAL.shift(); }
/** Ce que le lecteur a fait (tests de bout en bout) : effets joués, invisibles, touches. */
export const journal = () => JOURNAL.slice();
if (typeof window !== 'undefined') Object.defineProperty(window, '__carteVivante', { configurable: true, get: () => ({ journal: journal(), niveau: niveau() }) });
/** Pixels du calque par unité de carte (jetons en boutons de la carte). */
export const uniteCalque = (racine, m) => { const l = racine?.querySelector(':scope > .mj-pz-layer'); return l && m?.width ? l.offsetWidth / m.width : 1; };
export { tokenDiameter };

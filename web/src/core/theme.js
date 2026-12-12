/* Apparences (4.0, chantier socle-v4 ; contrat design/systeme-v4.md § 3, docs/DIRECTION_ARTISTIQUE.md) :
   <html data-apparence data-mode data-accent data-matiere data-densite data-contraste>, calculés par shared/apparences.js
   (resoudre) depuis les préférences (user.prefs.look, ou l'ancien `theme` traduit), le personnage dont on suit le thème,
   le mode de l'appareil et l'heure. Les feuilles d'une apparence (jetons d'une autre apparence que celle par défaut,
   personnalité <id>-perso.css) et ses polices sont chargées à la demande (core/paquets.js, manifeste « apparences »).
   Les anciens thèmes (3.x) restent des identifiants valides : préférence `theme`, thème d'un personnage (colonne
   characters.theme) ; chacun se traduit en (apparence, mode, accent, emblème) sans rien réécrire en base. La classe
   theme-<ancien id> reste posée sur <html> (repère des écrans qui la lisent encore : lumière, fond vivant). */
import { chargerApparence, apparencePrete } from './paquets.js';
import { resoudre, APPARENCE_DEFAUT, depuisAncienTheme, apparencesActives } from '../../../shared/apparences.js';

/** Les 21 anciens thèmes (identifiants gardés : préférences et personnages). motif : emblème (icons.js) ; dark : sombre. */
export const THEMES = [
  { id: 'registre', group: 'neutre', motif: 'sceau', dark: false, famille: 'registre' },
  { id: 'registre-nuit', group: 'neutre', motif: 'sceau', dark: true, famille: 'registre-nuit' },
  { id: 'clair', group: 'neutre', motif: 'blason', dark: false, famille: 'registre' },
  { id: 'sombre', group: 'neutre', motif: 'blason', dark: true, famille: 'registre-nuit' },
  { id: 'grimoire', group: 'serieux', motif: 'livre', dark: false, famille: 'grimoire' },
  { id: 'atlas', group: 'serieux', motif: 'boussole', dark: false, famille: 'atlas' },
  { id: 'forge', group: 'serieux', motif: 'enclume', dark: true, famille: 'forge' },
  { id: 'feerique', group: 'serieux', motif: 'lune', dark: true, famille: 'feerique' },
  { id: 'antre-mj', group: 'serieux', motif: 'bougie', dark: false, famille: 'antre-mj' },
  { id: 'taverne', group: 'decale', motif: 'chope', dark: true, famille: 'taverne' },
  { id: 'atelier-lefty', group: 'decale', motif: 'botte', dark: true, famille: 'taverne' },
  { id: 'mimique', group: 'decale', motif: 'coffre', dark: true, famille: 'taverne' },
  { id: 'tobin', group: 'perso', motif: 'crochets', dark: true, famille: 'forge' },
  { id: 'mass-baf', group: 'perso', motif: 'baguette', dark: false, famille: 'grimoire' },
  { id: 'aldwyn', group: 'perso', motif: 'lampe', dark: false, famille: 'atlas' },
  { id: 'saz', group: 'perso', motif: 'totem', dark: false, famille: 'atlas' },
  { id: 'alyiosha', group: 'perso', motif: 'oeil', dark: true, famille: 'registre-nuit' },
  { id: 'joe', group: 'perso', motif: 'spirale', dark: true, famille: 'feerique' },
  { id: 'buttercup', group: 'perso', motif: 'fleur', dark: false, famille: 'grimoire' },
  { id: 'john', group: 'perso', motif: 'feuille', dark: false, famille: 'antre-mj' },
  { id: 'ren', group: 'perso', motif: 'epi', dark: true, famille: 'forge' },
];
/** Familles de la 3.x (gardées pour la lecture des anciens réglages). */
export const FAMILLES = ['registre', 'grimoire', 'atlas', 'antre-mj', 'registre-nuit', 'feerique', 'forge', 'taverne'];
export const GROUPS = ['neutre', 'serieux', 'decale', 'perso'];
const BY_ID = new Map(THEMES.map((x) => [x.id, x]));
export const themeInfo = (id) => BY_ID.get(id) || BY_ID.get('registre');
/** Thèmes du mode « Automatique » de la 3.x (lus par l'assemblage) : le jour et la nuit de l'apparence par défaut. */
export const AUTO = { light: 'registre', dark: 'registre-nuit' };
export const isTheme = (id) => BY_ID.has(id);
export const familleOf = (id) => themeInfo(id).famille;

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
let current = null;
let currentLook = null;
let preview = null; // apparence imposée temporairement (aperçu)
let lastWanted = { prefs: { theme: 'auto' }, character: null };
const listeners = new Set();
const heure = () => new Date().getHours();
/** Apparence effective (shared/apparences.js resoudre) d'après des préférences et un personnage. */
// 4.0 (socle-v4) : l'ambiance de nuit de l'appareil (bouton lune) passe l'apparence en mode nuit
export const lookDe = (prefs = {}, character = null) => {
  const l = resoudre(prefs, character, { sombre: !!mq?.matches, heure: heure() });
  return ambient() ? { ...l, mode: 'nuit' } : l;
};
/** Promesse tenue quand l'apparence voulue est appliquée (ses feuilles chargées). */
export function themeReady() {
  const l = lookDe(lastWanted.prefs, lastWanted.character);
  return apparencePrete(l.apparence) ? Promise.resolve(true) : chargerApparence(l.apparence).then(() => true);
}
/** 3.x : aperçus de tous les thèmes ; 4.0 : rien à précharger (les aperçus sont des jetons). */
export const preloadThemes = () => Promise.resolve();

/** Ancien identifiant de thème effectif (préférence, ou thème du personnage suivi) : repère des écrans (emblème). */
export function resolve(prefs = {}, character = null) {
  if (prefs.themeFollowsCharacter && character?.theme && isTheme(character.theme)) return character.theme;
  const t = prefs.theme || 'auto';
  if (t === 'auto' || !isTheme(t)) return mq?.matches ? AUTO.dark : AUTO.light;
  return t;
}
const polices = new Set();
/** Polices d'une apparence autre que celle par défaut (web/fonts/fonts-<id>.css, scripts/fonts.mjs). */
function chargerPolices(id) {
  if (id === APPARENCE_DEFAUT || polices.has(id) || typeof document === 'undefined') return;
  polices.add(id);
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = `/fonts/fonts-${id}.css`;
  document.head.appendChild(l);
}
/** Réglages → Apparence (4.0, apparences-a) : charge les feuilles et les polices de chaque apparence active, pour que les
 *  vignettes de choix montrent leurs vraies couleurs et l'aperçu sa vraie typographie avant même qu'on choisisse. */
export function prechargerApparences() {
  if (typeof document === 'undefined') return Promise.resolve(true);
  const attentes = [];
  for (const a of apparencesActives()) { if (!apparencePrete(a.id)) attentes.push(chargerApparence(a.id)); chargerPolices(a.id); }
  // tenue quand toutes les feuilles sont appliquées (l'Atelier, finitions-c) ; jamais rejetée
  return Promise.all(attentes).then(() => true);
}
/** Pose une apparence sur un élément (la page, ou un aperçu) : attributs data-*. */
export function poserLook(el, l) {
  el.dataset.apparence = l.apparence; el.dataset.mode = l.mode; el.dataset.accent = l.accent;
  el.dataset.matiere = String(l.matiere); el.dataset.densite = l.densite; el.dataset.contraste = l.contraste;
  if (l.ecritures === false) el.dataset.ecritures = 'sobres'; else delete el.dataset.ecritures;
}

/* 4.0 (apparences-a) : motifs SVG communs, posés une fois dans la page (définitions invisibles) pour les apparences qui
   remplissent un dessin d'un motif (styles/apparences/traitements.css § motifs) : fill: url(#gdg-hachure) (hachure à 45°,
   au trait de --texte), url(#gdg-hachure-croisee). Les couleurs suivent les jetons (style, pas d'attribut en dur). */
/** Motifs SVG de hachure (Taille-douce) : remplissent pictogrammes et horloges par `fill: url(#gdg-hachure)`. Dessinés en
 *  `objectBoundingBox`, peints par les jetons (`--surface`, `--texte`) ; posés une fois en tête de page, construits par le
 *  DOM (aucun HTML inséré). [id, [[largeur, hauteur, jeton], …]] par motif. */
export const MOTIFS = [
  ['gdg-hachure', [['.11', '.11', '--surface'], ['.035', '.11', '--texte']]],
  ['gdg-hachure-croisee', [['.11', '.11', '--surface'], ['.03', '.11', '--texte'], ['.11', '.03', '--texte']]],
];
function poserMotifs() {
  if (typeof document === 'undefined' || !document.body || document.getElementById('gdg-motifs')) return;
  const NS = 'http://www.w3.org/2000/svg';
  const el = (nom, attrs) => { const e = document.createElementNS(NS, nom); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const svg = el('svg', { id: 'gdg-motifs', width: '0', height: '0', 'aria-hidden': 'true', focusable: 'false', class: 'gdg-motifs' });
  const defs = el('defs', {});
  for (const [id, rects] of MOTIFS) {
    const pat = el('pattern', { id, patternUnits: 'objectBoundingBox', patternContentUnits: 'objectBoundingBox', width: '.11', height: '.11', patternTransform: 'rotate(45)' });
    for (const [w, h, jeton] of rects) { const r = el('rect', { width: w, height: h }); r.style.setProperty('fill', `var(${jeton})`); pat.appendChild(r); }
    defs.appendChild(pat);
  }
  svg.appendChild(defs);
  document.body.prepend(svg);
}

/** Applique l'apparence (préférences + personnage, ou ancien id exact). Renvoie l'ancien id de thème retenu. */
export function apply(prefsOrId, character = null) {
  if (typeof prefsOrId === 'object' && prefsOrId) lastWanted = { prefs: prefsOrId, character };
  const prefs = typeof prefsOrId === 'string' ? { theme: prefsOrId } : (prefsOrId || lastWanted.prefs || {});
  const ch = typeof prefsOrId === 'string' ? null : character;
  const id = resolve(prefs, ch);
  const l = preview ? { ...lookDe(prefs, ch), ...preview } : lookDe(prefs, ch);
  const cle = JSON.stringify(l) + id;
  if (cle === currentLook && id === current) return id;
  // feuilles de l'apparence pas encore là : chargées, puis l'apparence se pose (la précédente reste d'ici là)
  if (!apparencePrete(l.apparence)) {
    chargerApparence(l.apparence).then(() => { currentLook = null; apply(lastWanted.prefs, lastWanted.character); });
    if (l.apparence !== APPARENCE_DEFAUT) return current || id;
  }
  chargerPolices(l.apparence);
  poserMotifs();
  if (typeof window !== 'undefined') window.__gdgTheme = id;
  const root = document.documentElement;
  for (const c of Array.from(root.classList)) if (c.startsWith('theme-')) root.classList.remove(c);
  root.classList.add('theme-' + id);
  poserLook(root, l);
  root.dataset.dark = l.mode === 'nuit' ? '1' : '0';
  root.dataset.famille = l.apparence;
  current = id; currentLook = cle; lookCourant = l;
  syncChrome();
  for (const fn of listeners) fn(id);
  return id;
}
let lookCourant = null;
/** Apparence posée sur la page ({ apparence, mode, accent, embleme, matiere, densite, contraste }). */
export const currentLookDe = () => lookCourant;
/** Ancien identifiant (préférence, personnage) → apparence, mode, accent, emblème (shared/apparences.js). */
export { depuisAncienTheme };
/** Couleur de la barre du navigateur (meta theme-color) : celle de l'apparence, assombrie par l'ambiance de nuit. */
function syncChrome() {
  const root = document.documentElement;
  const night = root.dataset.ambient === 'night';
  const chrome = resolveColor(night ? '--n-chrome' : '--chrome') || getComputedStyle(root).getPropertyValue('--chrome').trim();
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.appendChild(meta); }
  if (chrome) meta.content = chrome;
}
/** Couleur calculée d'une variable (color-mix et OKLCH compris) en « rgb(r, g, b) », ou '' si le navigateur ne sait pas. */
function resolveColor(name) {
  try {
    const probe = document.createElement('i');
    probe.style.cssText = `position:absolute;visibility:hidden;color:var(${name})`;
    document.documentElement.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    if (/^rgb/.test(c)) return c;
    const cv = document.createElement('canvas'); cv.width = cv.height = 1;
    const g = cv.getContext('2d', { willReadFrequently: true });
    if (!g) return '';
    g.fillStyle = c; g.fillRect(0, 0, 1, 1);
    const [r, gg, b] = g.getImageData(0, 0, 1, 1).data;
    return `rgb(${r}, ${gg}, ${b})`;
  } catch (e) { return ''; }
}
export const currentTheme = () => current;
/** Aperçu : impose une apparence ({ apparence, mode, accent… } ou un ancien id) tant qu'elle est définie (null : préférences). */
export function setPreview(p) {
  preview = !p ? null : typeof p === 'string' ? (depuisAncienTheme(p) ? lookDe({ theme: p }) : null) : p;
  currentLook = null;
  apply(lastWanted.prefs || { theme: 'auto' }, lastWanted.character);
}
export const onTheme = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/** Taille du texte (s|m|l|xl), densité (comfy|compact) et animations (normal|reduced|none) sur <html>. */
export function applyDisplay({ textSize = 'm', density = 'comfy', motion = 'normal', bigTargets = false, colorblind = false } = {}) {
  const root = document.documentElement;
  if (textSize === 'm') delete root.dataset.text; else root.dataset.text = textSize;
  if (density === 'compact') root.dataset.density = 'compact'; else delete root.dataset.density;
  root.dataset.motion = MOTIONS.includes(motion) ? motion : 'normal';
  // 3.2 (lot 10, UX9) : cibles de 56 px partout ; jauges et dés lisibles sans les couleurs (motifs et formes en plus)
  if (bigTargets === true) root.dataset.cibles = '56'; else delete root.dataset.cibles;
  if (colorblind === true) root.dataset.daltonien = '1'; else delete root.dataset.daltonien;
}
/** Réglage « Animations » ; la préférence « réduire les animations » de l'appareil l'emporte toujours (CSS). */
export const MOTIONS = ['normal', 'reduced', 'none'];
/** Animations permises maintenant (réglage de l'appli et de l'appareil) : 'normal' | 'reduced' | 'none'. */
export function motionLevel() {
  const m = document.documentElement.dataset.motion || 'normal';
  const os = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  return m === 'none' ? 'none' : os || m === 'reduced' ? 'reduced' : 'normal';
}

// ------------------------------------------------------------ ambiance de nuit (par appareil : c'est la salle qui est sombre)
const AMBIENT_KEY = 'gdg.ambient';
/** Ambiance de nuit active sur cet appareil ? */
export function ambient() { try { return localStorage.getItem(AMBIENT_KEY) === 'night'; } catch (e) { return false; } }
/** Active ou coupe l'ambiance de nuit ([data-ambient="night"] sur <html>, valable avec tous les thèmes). */
export function setAmbient(on) {
  try { if (on) localStorage.setItem(AMBIENT_KEY, 'night'); else localStorage.removeItem(AMBIENT_KEY); } catch (e) { /* stockage indisponible */ }
  applyAmbient();
  for (const fn of listeners) fn(current);
}
export function applyAmbient() {
  const root = document.documentElement;
  if (ambient()) root.dataset.ambient = 'night'; else delete root.dataset.ambient;
  // 4.0 : l'ambiance de nuit est le mode nuit de l'apparence (lookDe) : l'apparence est reposée
  if (typeof document !== 'undefined' && lastWanted.prefs) { currentLook = null; apply(lastWanted.prefs, lastWanted.character); }
  syncChrome();
}

mq?.addEventListener?.('change', () => {
  if (lastWanted.prefs) { currentLook = null; apply(lastWanted.prefs, lastWanted.character); }
});
// mode « horaire » : revu toutes les dix minutes
if (typeof setInterval === 'function' && typeof document !== 'undefined') setInterval(() => { if (lastWanted.prefs?.look?.mode === 'horaire') { currentLook = null; apply(lastWanted.prefs, lastWanted.character); } }, 600000)?.unref?.();

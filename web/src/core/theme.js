/* Thèmes : classe theme-<id> sur <html>, mode « auto » (clair/sombre selon l'appareil),
   thème qui suit le personnage actif (option). Les couleurs vivent dans src/themes/<id>.css ;
   ici seulement les métadonnées (groupe, emblème) et l'application. 3.0 (UX13) : chaque thème (ou famille) a sa feuille,
   chargée à la demande (core/paquets.js) ; le changement de classe attend qu'elle soit appliquée : jamais d'écran aux
   couleurs d'aucun thème. */
import { chargerTheme, themePret, chargerTousLesThemes } from './paquets.js';

/** Les thèmes : Registre et Registre de nuit (2.0, par défaut), puis les 18 de la 1.x (14 de la planche Claude Design,
    John, l'antre du MJ, clair et sombre). group : neutre | serieux | decale | perso (2.x, gardé). motif : emblème (icons.js).
    famille (3.0, docs/DIRECTION_ARTISTIQUE.md) : chaque thème est une famille + une couleur d'accent ; la famille porte le
    nom de son thème chef de file, qui est aussi le nom de son fichier de styles (src/themes/<famille>.css). */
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
/** Les huit familles (3.0), dans l'ordre du choix du thème : claires puis sombres. */
export const FAMILLES = ['registre', 'grimoire', 'atlas', 'antre-mj', 'registre-nuit', 'feerique', 'forge', 'taverne'];
export const GROUPS = ['neutre', 'serieux', 'decale', 'perso'];
const BY_ID = new Map(THEMES.map((x) => [x.id, x]));
export const themeInfo = (id) => BY_ID.get(id) || BY_ID.get('registre');
/** Thèmes du mode « Automatique » (2.0) : Registre le jour, Registre de nuit quand l'appareil est en mode sombre. */
export const AUTO = { light: 'registre', dark: 'registre-nuit' };
export const isTheme = (id) => BY_ID.has(id);
/** Famille d'un thème (3.0) ; thème inconnu : Registre. */
export const familleOf = (id) => themeInfo(id).famille;

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
let current = null;
let preview = null; // thème imposé temporairement (aperçu à l'inscription)
let lastWanted = { theme: 'auto' };
const listeners = new Set();
let pendingTheme = null;
/** Thème voulu d'après les dernières préférences (pour appliquer celui qui arrive après le chargement de sa feuille). */
const wanted = () => resolve(lastWanted.prefs || { theme: 'auto' }, lastWanted.character);
/** Promesse tenue quand le thème voulu est appliqué (démarrage : attendu avec le dictionnaire, au plus quelques secondes). */
export function themeReady() {
  const id = preview || wanted();
  return themePret(id) ? Promise.resolve(true) : chargerTheme(id).then(() => { apply(id); return true; });
}
/** Aperçus de tous les thèmes (grille des thèmes) : leurs feuilles, en arrière-plan. */
export const preloadThemes = () => chargerTousLesThemes();

/**
 * Thème effectif. prefs : { theme: 'auto'|<id>, themeFollowsCharacter: bool } ; character : { theme } actif.
 */
export function resolve(prefs = {}, character = null) {
  if (prefs.themeFollowsCharacter && character?.theme && isTheme(character.theme)) return character.theme;
  const t = prefs.theme || 'auto';
  if (t === 'auto' || !isTheme(t)) return mq?.matches ? AUTO.dark : AUTO.light;
  return t;
}

/** Applique un thème (id exact, ou préférences + personnage). Renvoie l'id appliqué. */
export function apply(prefsOrId, character = null) {
  if (typeof prefsOrId === 'object' && prefsOrId) lastWanted = { prefs: prefsOrId, character };
  const id = preview ? preview : typeof prefsOrId === 'string' ? (prefsOrId === 'auto' ? resolve({ theme: 'auto' }) : (isTheme(prefsOrId) ? prefsOrId : AUTO.light)) : resolve(prefsOrId || {}, character);
  if (id === current) return id;
  // feuille du thème pas encore là : on la charge, et le thème s'applique quand elle l'est (le précédent reste d'ici là)
  if (!themePret(id)) {
    pendingTheme = id;
    chargerTheme(id).then(() => { if (pendingTheme === id) { pendingTheme = null; apply(id); } });
    return current || id;
  }
  pendingTheme = null;
  // l'amorce (scripts/decoupage.mjs) ne pose plus le thème de l'appareil une fois que l'appli a choisi le sien
  if (typeof window !== 'undefined') window.__gdgTheme = id;
  const root = document.documentElement;
  for (const c of Array.from(root.classList)) if (c.startsWith('theme-')) root.classList.remove(c);
  root.classList.add('theme-' + id);
  root.dataset.dark = themeInfo(id).dark ? '1' : '0';
  root.dataset.famille = themeInfo(id).famille;
  current = id;
  syncChrome();
  syncIcon(themeInfo(id).famille);
  for (const fn of listeners) fn(id);
  return id;
}
/** Icône de l'onglet aux couleurs de la famille (3.0, VP16 : web/icons/famille-<id>.svg). L'appli installée garde l'icône
    commune du manifeste (le manifeste est le même pour tous). */
function syncIcon(f) {
  const link = document.querySelector('link[rel="icon"][type="image/svg+xml"]');
  if (link && FAMILLES.includes(f)) link.setAttribute('href', `icons/famille-${f}.svg`);
}
/** Couleur de la barre du navigateur (meta theme-color) : celle du thème, assombrie par l'ambiance de nuit. */
function syncChrome() {
  const root = document.documentElement;
  const night = root.dataset.ambient === 'night';
  const chrome = resolveColor(night ? '--n-chrome' : '--chrome') || getComputedStyle(root).getPropertyValue('--chrome').trim();
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.appendChild(meta); }
  if (chrome) meta.content = chrome;
}
/** Couleur calculée d'une variable (color-mix et OKLCH compris) en « rgb(r, g, b) », ou '' si le navigateur ne sait pas :
    le navigateur la résout sur une sonde, puis la dessine sur un canevas d'un pixel pour la ramener en sRGB (3.0 : les
    thèmes sont en OKLCH et la barre du navigateur veut une couleur simple). */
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
/** Aperçu : impose un thème tant qu'il est défini (null pour revenir aux préférences). */
export function setPreview(id) { preview = id && isTheme(id) ? id : null; if (!preview) current = null; apply(preview || lastWanted.prefs || { theme: 'auto' }, lastWanted.character); }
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
  syncChrome();
}

mq?.addEventListener?.('change', () => {
  if (lastWanted.prefs) { current = null; apply(lastWanted.prefs, lastWanted.character); }
});

/* Thèmes : classe theme-<id> sur <html>, mode « auto » (clair/sombre selon l'appareil),
   thème qui suit le personnage actif (option). Les couleurs vivent dans src/themes/<id>.css ;
   ici seulement les métadonnées (groupe, emblème) et l'application. 3.0 (UX13) : chaque thème (ou famille) a sa feuille,
   chargée à la demande (core/paquets.js) ; le changement de classe attend qu'elle soit appliquée : jamais d'écran aux
   couleurs d'aucun thème. */
import { chargerTheme, themePret, chargerTousLesThemes } from './paquets.js';

/** Les thèmes : Registre et Registre de nuit (2.0, par défaut), puis les 18 de la 1.x (14 de la planche Claude Design,
    John, l'antre du MJ, clair et sombre). group : neutre | serieux | decale | perso. motif : emblème (icons.js). */
export const THEMES = [
  { id: 'registre', group: 'neutre', motif: 'sceau', dark: false },
  { id: 'registre-nuit', group: 'neutre', motif: 'sceau', dark: true },
  { id: 'clair', group: 'neutre', motif: 'blason', dark: false },
  { id: 'sombre', group: 'neutre', motif: 'blason', dark: true },
  { id: 'grimoire', group: 'serieux', motif: 'livre', dark: false },
  { id: 'atlas', group: 'serieux', motif: 'boussole', dark: false },
  { id: 'forge', group: 'serieux', motif: 'enclume', dark: true },
  { id: 'feerique', group: 'serieux', motif: 'lune', dark: true },
  { id: 'antre-mj', group: 'serieux', motif: 'bougie', dark: false },
  { id: 'taverne', group: 'decale', motif: 'chope', dark: true },
  { id: 'atelier-lefty', group: 'decale', motif: 'botte', dark: false },
  { id: 'mimique', group: 'decale', motif: 'coffre', dark: false },
  { id: 'tobin', group: 'perso', motif: 'crochets', dark: true },
  { id: 'mass-baf', group: 'perso', motif: 'baguette', dark: false },
  { id: 'aldwyn', group: 'perso', motif: 'lampe', dark: false },
  { id: 'saz', group: 'perso', motif: 'totem', dark: false },
  { id: 'alyiosha', group: 'perso', motif: 'oeil', dark: true },
  { id: 'joe', group: 'perso', motif: 'spirale', dark: true },
  { id: 'buttercup', group: 'perso', motif: 'fleur', dark: false },
  { id: 'john', group: 'perso', motif: 'feuille', dark: false },
];
export const GROUPS = ['neutre', 'serieux', 'decale', 'perso'];
const BY_ID = new Map(THEMES.map((x) => [x.id, x]));
export const themeInfo = (id) => BY_ID.get(id) || BY_ID.get('registre');
/** Thèmes du mode « Automatique » (2.0) : Registre le jour, Registre de nuit quand l'appareil est en mode sombre. */
export const AUTO = { light: 'registre', dark: 'registre-nuit' };
export const isTheme = (id) => BY_ID.has(id);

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
  current = id;
  syncChrome();
  for (const fn of listeners) fn(id);
  return id;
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
/** Couleur calculée d'une variable (color-mix compris) en « rgb(r, g, b) », ou '' si le navigateur ne sait pas. */
function resolveColor(name) {
  try {
    const probe = document.createElement('i');
    probe.style.cssText = `position:absolute;visibility:hidden;color:var(${name})`;
    document.documentElement.appendChild(probe);
    const c = getComputedStyle(probe).color;
    probe.remove();
    const m = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(c);
    if (m) return `rgb(${m.slice(1, 4).map((x) => Math.round(Number(x) * 255)).join(', ')})`;
    return /^rgb/.test(c) ? c : '';
  } catch (e) { return ''; }
}
export const currentTheme = () => current;
/** Aperçu : impose un thème tant qu'il est défini (null pour revenir aux préférences). */
export function setPreview(id) { preview = id && isTheme(id) ? id : null; if (!preview) current = null; apply(preview || lastWanted.prefs || { theme: 'auto' }, lastWanted.character); }
export const onTheme = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/** Taille du texte (s|m|l|xl), densité (comfy|compact) et animations (normal|reduced|none) sur <html>. */
export function applyDisplay({ textSize = 'm', density = 'comfy', motion = 'normal' } = {}) {
  const root = document.documentElement;
  if (textSize === 'm') delete root.dataset.text; else root.dataset.text = textSize;
  if (density === 'compact') root.dataset.density = 'compact'; else delete root.dataset.density;
  root.dataset.motion = MOTIONS.includes(motion) ? motion : 'normal';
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

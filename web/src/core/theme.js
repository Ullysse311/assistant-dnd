/* Thèmes : classe theme-<id> sur <html>, mode « auto » (clair/sombre selon l'appareil),
   thème qui suit le personnage actif (option). Les couleurs vivent dans src/themes/<id>.css ;
   ici seulement les métadonnées (groupe, emblème) et l'application. */

/** Les 18 thèmes (14 de la planche Claude Design, John, l'antre du MJ, clair et sombre). group : neutre | serieux | decale | perso. motif : emblème (icons.js). */
export const THEMES = [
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
export const themeInfo = (id) => BY_ID.get(id) || BY_ID.get('clair');
export const isTheme = (id) => BY_ID.has(id);

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
let current = null;
let preview = null; // thème imposé temporairement (aperçu à l'inscription)
let lastWanted = { theme: 'auto' };
const listeners = new Set();

/**
 * Thème effectif. prefs : { theme: 'auto'|<id>, themeFollowsCharacter: bool } ; character : { theme } actif.
 */
export function resolve(prefs = {}, character = null) {
  if (prefs.themeFollowsCharacter && character?.theme && isTheme(character.theme)) return character.theme;
  const t = prefs.theme || 'auto';
  if (t === 'auto' || !isTheme(t)) return mq?.matches ? 'sombre' : 'clair';
  return t;
}

/** Applique un thème (id exact, ou préférences + personnage). Renvoie l'id appliqué. */
export function apply(prefsOrId, character = null) {
  if (typeof prefsOrId === 'object' && prefsOrId) lastWanted = { prefs: prefsOrId, character };
  const id = preview ? preview : typeof prefsOrId === 'string' ? (prefsOrId === 'auto' ? resolve({ theme: 'auto' }) : (isTheme(prefsOrId) ? prefsOrId : 'clair')) : resolve(prefsOrId || {}, character);
  if (id === current) return id;
  const root = document.documentElement;
  for (const c of Array.from(root.classList)) if (c.startsWith('theme-')) root.classList.remove(c);
  root.classList.add('theme-' + id);
  root.dataset.dark = themeInfo(id).dark ? '1' : '0';
  current = id;
  const chrome = getComputedStyle(root).getPropertyValue('--chrome').trim();
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) { meta = document.createElement('meta'); meta.name = 'theme-color'; document.head.appendChild(meta); }
  if (chrome) meta.content = chrome;
  for (const fn of listeners) fn(id);
  return id;
}
export const currentTheme = () => current;
/** Aperçu : impose un thème tant qu'il est défini (null pour revenir aux préférences). */
export function setPreview(id) { preview = id && isTheme(id) ? id : null; if (!preview) current = null; apply(preview || lastWanted.prefs || { theme: 'auto' }, lastWanted.character); }
export const onTheme = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

/** Taille du texte (s|m|l|xl) et densité (comfy|compact) sur <html>. */
export function applyDisplay({ textSize = 'm', density = 'comfy' } = {}) {
  const root = document.documentElement;
  if (textSize === 'm') delete root.dataset.text; else root.dataset.text = textSize;
  if (density === 'compact') root.dataset.density = 'compact'; else delete root.dataset.density;
}

mq?.addEventListener?.('change', () => {
  if (lastWanted.prefs) { current = null; apply(lastWanted.prefs, lastWanted.character); }
});

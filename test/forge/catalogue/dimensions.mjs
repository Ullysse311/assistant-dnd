// La Forge (QA1) : dimensions de la matrice des cas d'usage. Les valeurs tirées du code (modules, versions de règles,
// thèmes) sont lues à chaque chargement : un module ou un thème ajouté entre dans la matrice sans rien toucher ici.
// Combinaisons : test/forge/lib/paires.mjs (par paires ; droits = acteurs × états croisés en entier).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODULE_IDS } from '../../../shared/modules.js';
import { RULESET_IDS } from '../../../shared/rulesets.js';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export const ACTEURS = [
  { id: 'anonyme', fr: 'Anonyme (sans session)' },
  { id: 'invite', fr: 'Invité de la campagne' },
  { id: 'joueur', fr: 'Joueur' },
  { id: 'autre-joueur', fr: 'Autre joueur de la même campagne' },
  { id: 'mj', fr: 'MJ' },
  { id: 'second-mj', fr: 'Second MJ' },
  { id: 'mj-sortie', fr: "MJ invité d'une sortie" },
  { id: 'admin', fr: 'Administrateur' },
  { id: 'ecran-table', fr: 'Écran de table (jeton d’affichage)' },
  { id: 'connecteur', fr: 'Connecteur Claude (jeton OAuth du joueur)' },
  { id: 'bloque', fr: 'Compte bloqué' },
  { id: 'ancien', fr: 'Ancien membre (compte supprimé)' },
];
export const ACTEUR_IDS = ACTEURS.map((a) => a.id);

/** États de la campagne : statut, module éteint (aucun ou chacun des modules du catalogue), soirée, combat. */
export const ETATS_CAMPAGNE = {
  statut: ['active', 'archivee'],
  moduleEteint: ['aucun', ...MODULE_IDS],
  soiree: ['sans-soiree', 'soiree-en-cours'],
  combat: ['sans-combat', 'combat-en-cours'],
};

/** Versions de règles du registre, plus le contenu maison. */
export const VERSIONS_REGLES = [...RULESET_IDS, 'maison'];
export const LANGUES = ['fr', 'en'];
export const APPAREILS = [
  { id: 'telephone', largeur: 390, tactile: true },
  { id: 'tablette', largeur: 820, tactile: true },
  { id: 'pc', largeur: 1366, tactile: false },
  { id: 'television', largeur: 1920, tactile: false },
];
export const NAVIGATEURS = ['chromium', 'firefox', 'webkit'];
export const RESEAUX = ['normal', '4g-lente', 'hors-ligne-puis-retour'];

// ---------------------------------------------------------------- thèmes et contraste
const lum = (hex) => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
};
/** « oklch(L C H) » littéral (3.0 : couleurs des familles de thèmes) en « #rrggbb » ; null si ce n'est pas un littéral. */
export function oklchHex(v) {
  const m = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)\s*(?:\/[^)]*)?\)$/.exec(String(v).trim());
  if (!m) return null;
  const L = Number(m[1]) / (m[2] ? 100 : 1), C = Number(m[3]), H = Number(m[4]) * Math.PI / 180;
  const a = C * Math.cos(H), b = C * Math.sin(H);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  const lin = [4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * mm + 1.7076147010 * s];
  return '#' + lin.map((x) => Math.min(1, Math.max(0, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055))).map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}
/** Rapport de contraste WCAG entre deux couleurs « #rrggbb ». */
export function contraste(a, b) { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); }

/** Thèmes du client (web/src/themes/*.css, sauf base.css) et leur plus faible contraste texte/fond. 3.0 : un fichier par
    famille de thèmes, nommé d'après son thème chef de file (donc un identifiant de thème valable). */
export function themes(racine = RACINE) {
  const dir = path.join(racine, 'web', 'src', 'themes');
  const out = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.css') && x !== 'base.css').sort()) {
    const css = fs.readFileSync(path.join(dir, f), 'utf8');
    // valeur littérale (hexadécimal, ou OKLCH des familles 3.0) ; une valeur dérivée (var(), teinte du thème) est ignorée
    const brut = (n) => { const m = new RegExp(`--${n}:\\s*(#[0-9a-fA-F]{3,6}\\b|oklch\\([^)]*\\))`).exec(css)?.[1] || null; return m && m.startsWith('oklch') ? oklchHex(m) : m; };
    // texte posé sur le fond : --bg-ink / --bg-muted quand le thème les donne (sinon --ink / --muted, comme base.css)
    const v = (n) => brut(n) || (n === 'bg-ink' ? brut('ink') : n === 'bg-muted' ? brut('muted') : null);
    const couples = [['bg-ink', 'bg'], ['bg-muted', 'bg'], ['ink', 'surface'], ['muted', 'surface'], ['brand', 'surface'], ['bad', 'surface'], ['warn', 'surface'], ['tab-ink', 'tab-bg'], ['nav-ink', 'nav-bg']];
    const mesures = couples.filter(([a, b]) => v(a) && v(b)).map(([a, b]) => ({ couple: `${a}/${b}`, rapport: contraste(v(a), v(b)) }));
    const pire = mesures.sort((x, y) => x.rapport - y.rapport)[0] || null;
    out.push({ id: f.replace(/\.css$/, ''), pire: pire ? { couple: pire.couple, rapport: Math.round(pire.rapport * 100) / 100 } : null });
  }
  return out;
}
/** Les n thèmes les plus difficiles en contraste (niveau chantier : 2 ; niveau version : tous). */
export function themesDifficiles(n = 2, racine = RACINE) {
  return themes(racine).filter((t) => t.pire).sort((a, b) => a.pire.rapport - b.pire.rapport || a.id.localeCompare(b.id)).slice(0, n).map((t) => t.id);
}

/** Dimensions de la matrice pour un niveau de la Forge : { nom: [valeurs] } (identifiants simples, pour paires()). */
export function dimensions(niveau = 'chantier', racine = RACINE) {
  const tous = themes(racine).map((t) => t.id);
  return {
    acteur: ACTEUR_IDS,
    statut: ETATS_CAMPAGNE.statut,
    moduleEteint: ETATS_CAMPAGNE.moduleEteint,
    soiree: ETATS_CAMPAGNE.soiree,
    combat: ETATS_CAMPAGNE.combat,
    regles: VERSIONS_REGLES,
    langue: LANGUES,
    appareil: APPAREILS.map((a) => a.id),
    theme: niveau === 'version' || niveau === 'nuit' ? tous : themesDifficiles(2, racine),
    navigateur: niveau === 'version' || niveau === 'nuit' ? NAVIGATEURS : ['chromium'],
    reseau: RESEAUX,
  };
}

/** Contraintes de bon sens : pas de combat sans soirée en cours pour l'écran de table, pas d'écriture rêvée sur une campagne archivée. */
export function admis(l) {
  if (l.statut === 'archivee' && (l.soiree === 'soiree-en-cours' || l.combat === 'combat-en-cours')) return false; // archiver arrête la soirée
  if (l.acteur === 'anonyme' && l.moduleEteint && l.moduleEteint !== 'aucun') return false; // un anonyme ne voit aucune campagne
  return true;
}

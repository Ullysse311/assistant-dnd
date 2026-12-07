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
/** Rapport de contraste WCAG entre deux couleurs « #rrggbb ». */
export function contraste(a, b) { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); }

/** Thèmes du client (web/src/themes/*.css, sauf base.css) et leur plus faible contraste texte/fond. */
export function themes(racine = RACINE) {
  const dir = path.join(racine, 'web', 'src', 'themes');
  const out = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.css') && x !== 'base.css').sort()) {
    const css = fs.readFileSync(path.join(dir, f), 'utf8');
    const brut = (n) => new RegExp(`--${n}:\\s*(#[0-9a-fA-F]{3,6})\\b`).exec(css)?.[1] || null;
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

// Registre des apparences (4.0 premium, chantier premium-socle ; contrat design/premium/contrat.md § 2-3, valeurs du
// prototype design/premium/prototype/css/tokens.css). Logique pure, partagée par le client (core/theme.js, Réglages →
// Apparence), le serveur (nettoyage des préférences) et le script des jetons (scripts/apparences.mjs).
//
// TOUTES les valeurs de la charte vivent ici, et seulement ici : échelles communes (JETONS), neutres, accents, marque,
// états, ombres et serif de chaque apparence, jour et nuit. Un retour sur une couleur ou une police se corrige dans ce
// fichier, puis `node scripts/apparences.mjs` réécrit les feuilles (web/src/styles/apparences/<id>.css, socle.css,
// correspondance.css) ; test/shared/apparences.test.js vérifie les contrastes et que les feuilles sont à jour.
// Une apparence = une fiche ici + son fichier de jetons généré + sa serif (scripts/fonts.mjs) + son encre de carte
// (shared/encres.js). Les cinq identifiants restent ceux de la 4.0 (préférences enregistrées, encres, fond vivant).
import { ajuster, aplatPour, aplatir, mesurer, oklchVersHex, hexVersOklch, ratioWcag, apca } from './couleurs.js';

/**
 * Une couleur s'écrit comme dans la feuille, sans « oklch() » : 'L C H', 'L C H / A' ; avec deux nombres seulement
 * ('L C', 'L C / A'), la teinte est celle des neutres du mode (nh).
 * @typedef {string} Couleur
 * @typedef {{ accent: Couleur, 'accent-hover': Couleur, 'accent-text': Couleur, 'accent-soft': Couleur,
 *   'accent-line': Couleur, 'on-accent': Couleur }} RolesAccent
 * @typedef {{ id: string, noms: { fr: string, en: string }, jour: Couleur | RolesAccent, nuit: Couleur | RolesAccent }} Accent
 * @typedef {{ nh: number, bg: Couleur, 'bg-sunk': Couleur, surface: Couleur, 'surface-2': Couleur, 'surface-3': Couleur,
 *   line: Couleur, 'line-strong': Couleur, text: Couleur, 'text-2': Couleur, 'text-3': Couleur, marque: Couleur,
 *   ombre: Couleur, ok?: Couleur, 'ok-soft'?: Couleur, mid?: Couleur, 'mid-soft'?: Couleur, low?: Couleur,
 *   'low-soft'?: Couleur, lisere?: Couleur, anneaux?: number[], ombres?: number[], halo?: Couleur, verre?: Couleur }} Mode
 * @typedef {{ id: string, etat: 'active'|'a-venir', noms: { fr: string, en: string }, parle: { fr: string, en: string },
 *   serif: string, chasse: number, encre: string, modes: { jour: Mode, nuit: Mode }, accents: Accent[] }} Apparence
 * @typedef {[string, string, 'texte'|'courant'|'secondaire'|'graphique'|'lecture'|'trait']} Couple
 */

// ------------------------------------------------------------------ jetons communs (contrat § 2)
/** Échelles communes à toutes les apparences : écrites dans socle.css par scripts/apparences.mjs. */
export const JETONS = {
  /** --s-1 … --s-10 (px) : pas de 4 */
  espaces: [4, 8, 12, 16, 20, 24, 32, 40, 48, 64],
  /** --r-1 … --r-5 (px), puis --r-plein : rayons concentriques (un parent = enfant + marge) */
  rayons: [6, 8, 12, 16, 22],
  /** --t-<px> : tailles de texte, écrites en rem (suivent la taille choisie dans le navigateur) */
  tailles: [12, 13, 14, 15, 17, 20, 24, 32, 40, 56],
  /** --dur-1 … --dur-3 (ms) */
  durees: [120, 200, 320],
  courbes: { '--ease': 'cubic-bezier(0.2, 0.7, 0.2, 1)', '--ease-out': 'cubic-bezier(0.16, 1, 0.3, 1)' },
  largeurs: { '--side': '256px', '--lecture': '66ch' },
  /** la police de l'outil (une seule, toutes apparences) ; la serif de lecture est celle de l'apparence */
  sans: 'Instrument Sans',
  /** texte courant : 15 px à l'ordinateur, 16 px au téléphone (sous 600 px) */
  corps: { ordinateur: 15, telephone: 16 },
};
export const POLICE_OUTIL = JETONS.sans;
const PILE_SANS = `'${JETONS.sans}', ui-sans-serif, system-ui, sans-serif`;
const pileSerif = (nom) => `'${nom}', Georgia, serif`;

// ------------------------------------------------------------------ états (communs le jour, propres la nuit)
/** États du jour, communs aux cinq apparences. Écarts au prototype (critique.md, seuils WCAG) : --ok 0,56 → 0,49 et --low
 *  0,55 → 0,52 (ils servent aussi de texte : 4,5:1 sur tous les fonds et sur leur fond doux posé sur la page, une carte ou
 *  une carte en retrait), --mid 0,68 → 0,62 (3:1 comme élément graphique). */
const ETATS_JOUR = {
  ok: '0.49 0.12 152', 'ok-soft': '0.56 0.12 152 / 0.12',
  mid: '0.62 0.13 75', 'mid-soft': '0.68 0.13 75 / 0.14',
  low: '0.52 0.18 27', 'low-soft': '0.55 0.18 27 / 0.1',
  halo: '1 0 0 / 0.6', verre: '1 0 0 / 0.78',
};
/** Ombres portées : de jour un anneau et deux ombres de la couleur --ombre ; de nuit un liseré clair et une ombre. */
const ELEVATION_JOUR = [
  [[0.06], [1, 2, 0.05], [2, 6, 0.04]],
  [[0.06], [2, 4, 0.05], [8, 20, 0.07]],
  [[0.07], [4, 8, 0.06], [18, 44, 0.14]],
];
const ELEVATION_NUIT = [[1, 2], [4, 12], [18, 48]];

/** Seconds états (anciens écrans : information, magie), graines jour et nuit ; leur texte est ajusté au contraste. */
const ETATS_ANCIENS = { info: ['0.5 0.12 250', '0.78 0.09 245'], magie: ['0.5 0.14 300', '0.78 0.11 300'] };

// ------------------------------------------------------------------ apparences
/** @type {Apparence[]} */
export const APPARENCES = [
  {
    id: 'topo', etat: 'active', encre: 'topo',
    noms: { fr: 'Atlas', en: 'Atlas' },
    parle: { fr: 'Pierre claire et bleu de Prusse. L’apparence par défaut.', en: 'Pale stone and Prussian blue. The default look.' },
    serif: 'Literata', chasse: 7.7,
    modes: {
      jour: {
        nh: 75, bg: '0.982 0.0025', 'bg-sunk': '0.962 0.0035', surface: '1 0 0', 'surface-2': '0.973 0.003', 'surface-3': '0.948 0.004',
        line: '0.3 0.01 / 0.1', 'line-strong': '0.3 0.01 / 0.18', text: '0.22 0.008', 'text-2': '0.43 0.008', 'text-3': '0.53 0.008',
        marque: '0.55 0.17 27', ombre: '0.3 0.02',
      },
      nuit: {
        nh: 255, bg: '0.172 0.006', 'bg-sunk': '0.152 0.006', surface: '0.212 0.007', 'surface-2': '0.243 0.008', 'surface-3': '0.278 0.009',
        line: '1 0 0 / 0.075', 'line-strong': '1 0 0 / 0.14', text: '0.945 0.004', 'text-2': '0.77 0.008', 'text-3': '0.66 0.01',
        marque: '0.7 0.16 27', ok: '0.74 0.13 152', 'ok-soft': '0.74 0.13 152 / 0.14', mid: '0.8 0.13 80', 'mid-soft': '0.8 0.13 80 / 0.14',
        low: '0.7 0.17 27', 'low-soft': '0.7 0.17 27 / 0.14', ombre: '0.05 0.01',
        lisere: '1 0 0', anneaux: [0.06, 0.07, 0.08], ombres: [0.4, 0.45, 0.6], halo: '1 0 0 / 0.05', verre: '0.22 0.008 / 0.72',
      },
    },
    accents: [
      {
        id: 'prusse', noms: { fr: 'Bleu de Prusse', en: 'Prussian blue' },
        jour: { accent: '0.47 0.105 248', 'accent-hover': '0.42 0.105 248', 'accent-text': '0.45 0.11 248', 'accent-soft': '0.47 0.105 248 / 0.09', 'accent-line': '0.47 0.105 248 / 0.35', 'on-accent': '0.99 0.005 248' },
        nuit: { accent: '0.75 0.1 240', 'accent-hover': '0.8 0.09 240', 'accent-text': '0.79 0.09 240', 'accent-soft': '0.75 0.1 240 / 0.13', 'accent-line': '0.75 0.1 240 / 0.4', 'on-accent': '0.2 0.03 250' },
      },
      { id: 'lac', noms: { fr: 'Lac d’altitude', en: 'Tarn' }, jour: '0.49 0.085 200', nuit: '0.79 0.09 195' },
      { id: 'alpage', noms: { fr: 'Alpage', en: 'Meadow' }, jour: '0.49 0.11 148', nuit: '0.79 0.12 148' },
      { id: 'gentiane', noms: { fr: 'Gentiane', en: 'Gentian' }, jour: '0.47 0.14 280', nuit: '0.77 0.11 280' },
      { id: 'lichen', noms: { fr: 'Lichen', en: 'Lichen' }, jour: '0.5 0.1 80', nuit: '0.82 0.11 85' },
      { id: 'cuivre', noms: { fr: 'Cuivre', en: 'Copper' }, jour: '0.5 0.13 45', nuit: '0.78 0.11 50' },
    ],
  },
  {
    id: 'enseigne', etat: 'active', encre: 'enseigne',
    noms: { fr: 'Veillée', en: 'Vigil' },
    parle: { fr: 'Charbon chaud et lueur de chandelle, pour les soirs de jeu.', en: 'Warm charcoal and candlelight, for game nights.' },
    serif: 'Piazzolla', chasse: 7,
    modes: {
      // écart au prototype : --text-3 0,53 → 0,52 (4,5:1 sur --surface-3)
      jour: {
        nh: 60, bg: '0.978 0.004', 'bg-sunk': '0.955 0.006', surface: '0.995 0.002', 'surface-2': '0.966 0.005', 'surface-3': '0.94 0.007',
        line: '0.3 0.02 / 0.11', 'line-strong': '0.3 0.02 / 0.19', text: '0.23 0.015', 'text-2': '0.44 0.015', 'text-3': '0.52 0.014',
        marque: '0.62 0.14 70', ombre: '0.3 0.03',
      },
      nuit: {
        nh: 55, bg: '0.168 0.011', 'bg-sunk': '0.145 0.01', surface: '0.21 0.013', 'surface-2': '0.243 0.015', 'surface-3': '0.28 0.017',
        line: '0.95 0.03 75 / 0.075', 'line-strong': '0.95 0.03 75 / 0.14', text: '0.94 0.012 80', 'text-2': '0.78 0.018 75', 'text-3': '0.67 0.02 70',
        marque: '0.72 0.15 45', ok: '0.76 0.12 145', 'ok-soft': '0.76 0.12 145 / 0.14', mid: '0.82 0.13 80', 'mid-soft': '0.82 0.13 80 / 0.14',
        low: '0.7 0.16 30', 'low-soft': '0.7 0.16 30 / 0.14', ombre: '0.06 0.02',
        lisere: '1 0.02 75', anneaux: [0.06, 0.07, 0.08], ombres: [0.45, 0.5, 0.65], halo: '1 0.03 75 / 0.05', verre: '0.21 0.013 / 0.74',
      },
    },
    accents: [
      {
        id: 'cuivre', noms: { fr: 'Cuivre et chandelle', en: 'Copper and candle' },
        jour: { accent: '0.52 0.13 52', 'accent-hover': '0.47 0.13 52', 'accent-text': '0.49 0.13 52', 'accent-soft': '0.6 0.13 60 / 0.12', 'accent-line': '0.52 0.13 52 / 0.35', 'on-accent': '0.99 0.01 60' },
        nuit: { accent: '0.8 0.125 72', 'accent-hover': '0.85 0.11 75', 'accent-text': '0.83 0.12 75', 'accent-soft': '0.8 0.125 72 / 0.13', 'accent-line': '0.8 0.125 72 / 0.4', 'on-accent': '0.22 0.04 55' },
      },
      { id: 'etain', noms: { fr: 'Étain', en: 'Pewter' }, jour: '0.47 0.035 240', nuit: '0.8 0.035 240' },
      { id: 'vert-de-gris', noms: { fr: 'Vert-de-gris', en: 'Verdigris' }, jour: '0.48 0.075 185', nuit: '0.79 0.08 180' },
      { id: 'bouteille', noms: { fr: 'Verre de bouteille', en: 'Bottle glass' }, jour: '0.47 0.09 150', nuit: '0.79 0.1 150' },
      { id: 'olive', noms: { fr: 'Olive', en: 'Olive' }, jour: '0.49 0.09 110', nuit: '0.82 0.09 110' },
      { id: 'prunelle', noms: { fr: 'Prunelle', en: 'Sloe' }, jour: '0.46 0.12 295', nuit: '0.78 0.1 295' },
    ],
  },
  {
    id: 'carnet', etat: 'active', encre: 'carnet',
    noms: { fr: 'Sylve', en: 'Sylvan' },
    parle: { fr: 'Sauge et mousse, l’encre d’un carnet de rôdeur.', en: 'Sage and moss, the ink of a ranger’s notebook.' },
    serif: 'Alegreya', chasse: 6.5,
    modes: {
      jour: {
        nh: 145, bg: '0.979 0.005', 'bg-sunk': '0.956 0.008', surface: '0.997 0.002', 'surface-2': '0.967 0.007', 'surface-3': '0.94 0.009',
        line: '0.3 0.03 / 0.11', 'line-strong': '0.3 0.03 / 0.19', text: '0.23 0.018', 'text-2': '0.43 0.018', 'text-3': '0.52 0.016',
        marque: '0.6 0.12 60', ombre: '0.3 0.03',
      },
      nuit: {
        nh: 165, bg: '0.17 0.012', 'bg-sunk': '0.148 0.011', surface: '0.212 0.014', 'surface-2': '0.245 0.016', 'surface-3': '0.28 0.018',
        line: '0.95 0.03 150 / 0.075', 'line-strong': '0.95 0.03 150 / 0.14', text: '0.94 0.012 140', 'text-2': '0.78 0.02 145', 'text-3': '0.67 0.022 150',
        marque: '0.78 0.12 75', ok: '0.78 0.12 145', 'ok-soft': '0.78 0.12 145 / 0.14', mid: '0.82 0.13 85', 'mid-soft': '0.82 0.13 85 / 0.14',
        low: '0.7 0.16 30', 'low-soft': '0.7 0.16 30 / 0.14', ombre: '0.06 0.02',
        lisere: '1 0.02 150', anneaux: [0.06, 0.07, 0.08], ombres: [0.45, 0.5, 0.65], halo: '1 0.03 150 / 0.05', verre: '0.21 0.014 / 0.74',
      },
    },
    accents: [
      {
        id: 'mousse', noms: { fr: 'Mousse', en: 'Moss' },
        jour: { accent: '0.48 0.09 155', 'accent-hover': '0.43 0.09 155', 'accent-text': '0.46 0.09 155', 'accent-soft': '0.55 0.09 150 / 0.12', 'accent-line': '0.48 0.09 155 / 0.35', 'on-accent': '0.99 0.01 150' },
        nuit: { accent: '0.79 0.1 145', 'accent-hover': '0.84 0.09 145', 'accent-text': '0.82 0.1 145', 'accent-soft': '0.79 0.1 145 / 0.13', 'accent-line': '0.79 0.1 145 / 0.4', 'on-accent': '0.2 0.04 155' },
      },
      { id: 'riviere', noms: { fr: 'Rivière', en: 'River' }, jour: '0.49 0.085 235', nuit: '0.79 0.08 230' },
      { id: 'lichen', noms: { fr: 'Lichen', en: 'Lichen' }, jour: '0.49 0.075 190', nuit: '0.8 0.08 185' },
      { id: 'myrtille', noms: { fr: 'Myrtille', en: 'Bilberry' }, jour: '0.47 0.12 285', nuit: '0.78 0.1 285' },
      { id: 'ecorce', noms: { fr: 'Écorce', en: 'Bark' }, jour: '0.5 0.08 60', nuit: '0.8 0.08 65' },
      { id: 'bruyere', noms: { fr: 'Bruyère', en: 'Heather' }, jour: '0.48 0.12 330', nuit: '0.78 0.1 330' },
    ],
  },
  {
    id: 'codex', etat: 'active', encre: 'codex',
    noms: { fr: 'Arcanes', en: 'Arcana' },
    parle: { fr: 'Ardoise lavande le jour, nuit d’indigo et d’or.', en: 'Lavender slate by day, indigo and gold by night.' },
    serif: 'Brygada 1918', chasse: 7.4,
    modes: {
      // écarts au prototype : --text-3 0,53 → 0,52 (4,5:1 sur --surface-3) ; --marque 0,66 → 0,64 (3:1 comme repère)
      jour: {
        nh: 290, bg: '0.978 0.005', 'bg-sunk': '0.955 0.008', surface: '0.998 0.002', 'surface-2': '0.966 0.007', 'surface-3': '0.94 0.01',
        line: '0.3 0.04 / 0.11', 'line-strong': '0.3 0.04 / 0.19', text: '0.22 0.02', 'text-2': '0.43 0.02', 'text-3': '0.52 0.018',
        marque: '0.64 0.12 80', ombre: '0.3 0.04',
      },
      nuit: {
        nh: 282, bg: '0.165 0.02', 'bg-sunk': '0.143 0.019', surface: '0.207 0.024', 'surface-2': '0.24 0.027', 'surface-3': '0.275 0.03',
        line: '0.95 0.03 290 / 0.08', 'line-strong': '0.95 0.03 290 / 0.15', text: '0.945 0.012 290', 'text-2': '0.79 0.025 290', 'text-3': '0.68 0.03 290',
        marque: '0.72 0.13 300', ok: '0.77 0.12 155', 'ok-soft': '0.77 0.12 155 / 0.14', mid: '0.82 0.13 85', 'mid-soft': '0.82 0.13 85 / 0.14',
        low: '0.7 0.16 20', 'low-soft': '0.7 0.16 20 / 0.14', ombre: '0.06 0.04',
        lisere: '1 0.03 290', anneaux: [0.07, 0.08, 0.09], ombres: [0.45, 0.5, 0.65], halo: '1 0.03 290 / 0.06', verre: '0.207 0.024 / 0.74',
      },
    },
    accents: [
      {
        id: 'amethyste', noms: { fr: 'Améthyste et or', en: 'Amethyst and gold' },
        jour: { accent: '0.46 0.15 288', 'accent-hover': '0.41 0.15 288', 'accent-text': '0.45 0.15 288', 'accent-soft': '0.5 0.15 288 / 0.1', 'accent-line': '0.46 0.15 288 / 0.35', 'on-accent': '0.99 0.01 290' },
        nuit: { accent: '0.82 0.11 85', 'accent-hover': '0.86 0.1 88', 'accent-text': '0.85 0.11 85', 'accent-soft': '0.82 0.11 85 / 0.13', 'accent-line': '0.82 0.11 85 / 0.4', 'on-accent': '0.2 0.04 285' },
      },
      { id: 'azurite', noms: { fr: 'Azurite', en: 'Azurite' }, jour: '0.48 0.12 255', nuit: '0.79 0.09 250' },
      { id: 'vert-de-gris', noms: { fr: 'Vert-de-gris', en: 'Verdigris' }, jour: '0.49 0.075 185', nuit: '0.8 0.08 180' },
      { id: 'pourpre', noms: { fr: 'Pourpre', en: 'Tyrian purple' }, jour: '0.47 0.13 345', nuit: '0.78 0.1 345' },
      { id: 'sinople', noms: { fr: 'Sinople', en: 'Vert' }, jour: '0.49 0.1 150', nuit: '0.8 0.1 150' },
      { id: 'bistre', noms: { fr: 'Bistre', en: 'Bistre' }, jour: '0.5 0.08 65', nuit: '0.82 0.09 75' },
    ],
  },
  {
    id: 'taille-douce', etat: 'active', encre: 'taille-douce',
    noms: { fr: 'Estampe', en: 'Print' },
    parle: { fr: 'Papier blanc, encre noire, sceau carmin. La plus contrastée.', en: 'White paper, black ink, a crimson seal. The highest contrast.' },
    serif: 'Libre Caslon Text', chasse: 7.3,
    modes: {
      jour: {
        nh: 90, bg: '0.985 0.001', 'bg-sunk': '0.96 0.001', surface: '1 0 0', 'surface-2': '0.972 0.001', 'surface-3': '0.945 0.001',
        line: '0.2 0 0 / 0.12', 'line-strong': '0.2 0 0 / 0.22', text: '0.17 0 0', 'text-2': '0.4 0 0', 'text-3': '0.51 0 0',
        marque: '0.5 0.19 25', ombre: '0.2 0 0',
      },
      nuit: {
        nh: 90, bg: '0.155 0 0', 'bg-sunk': '0.13 0 0', surface: '0.2 0 0', 'surface-2': '0.235 0 0', 'surface-3': '0.27 0 0',
        line: '1 0 0 / 0.08', 'line-strong': '1 0 0 / 0.15', text: '0.95 0 0', 'text-2': '0.77 0 0', 'text-3': '0.66 0 0',
        marque: '0.66 0.17 25', ok: '0.76 0.12 152', 'ok-soft': '0.76 0.12 152 / 0.14', mid: '0.82 0.13 80', 'mid-soft': '0.82 0.13 80 / 0.14',
        low: '0.7 0.16 25', 'low-soft': '0.7 0.16 25 / 0.14', ombre: '0 0 0',
        lisere: '1 0 0', anneaux: [0.07, 0.08, 0.09], ombres: [0.45, 0.5, 0.65], halo: '1 0 0 / 0.05', verre: '0.2 0 0 / 0.75',
      },
    },
    accents: [
      {
        id: 'encre', noms: { fr: 'Encre', en: 'Ink' },
        jour: { accent: '0.24 0.008 265', 'accent-hover': '0.33 0.008 265', 'accent-text': '0.24 0.008 265', 'accent-soft': '0.24 0.008 265 / 0.07', 'accent-line': '0.24 0.008 265 / 0.3', 'on-accent': '0.99 0 0' },
        nuit: { accent: '0.94 0 0', 'accent-hover': '1 0 0', 'accent-text': '0.95 0 0', 'accent-soft': '1 0 0 / 0.1', 'accent-line': '1 0 0 / 0.35', 'on-accent': '0.16 0 0' },
      },
      { id: 'prusse', noms: { fr: 'Bleu de Prusse', en: 'Prussian blue' }, jour: '0.42 0.12 262', nuit: '0.8 0.08 260' },
      { id: 'vert-de-gris', noms: { fr: 'Vert-de-gris', en: 'Verdigris' }, jour: '0.44 0.075 185', nuit: '0.8 0.07 180' },
      { id: 'sepia', noms: { fr: 'Sépia', en: 'Sepia' }, jour: '0.45 0.07 60', nuit: '0.82 0.06 65' },
      { id: 'eveque', noms: { fr: 'Violet d’évêque', en: 'Bishop’s violet' }, jour: '0.42 0.12 310', nuit: '0.8 0.09 310' },
      { id: 'bistre', noms: { fr: 'Bistre', en: 'Bistre' }, jour: '0.44 0.06 85', nuit: '0.82 0.07 88' },
    ],
  },
];

/**
 * Report des accents de la 4.0 (avant la charte premium) : l'ancien accent par défaut d'une apparence devient le nouveau
 * (préférences enregistrées, thèmes de personnage). Les autres identifiants sont gardés tels quels.
 */
export const REPORT_ACCENTS = {
  topo: { glace: 'prusse' },
  enseigne: { laiton: 'cuivre' },
  codex: { lapis: 'amethyste' },
  carnet: {},
  'taille-douce': {},
};

const PAR_ID = new Map(APPARENCES.map((a) => [a.id, a]));
export const APPARENCE_DEFAUT = 'topo';
/** Apparences proposées au joueur (les « à venir » ne le sont pas). */
export const apparencesActives = () => APPARENCES.filter((a) => a.etat === 'active');
export const apparence = (id) => { const a = PAR_ID.get(id); return a && a.etat === 'active' ? a : PAR_ID.get(APPARENCE_DEFAUT); };
export const estActive = (id) => PAR_ID.get(id)?.etat === 'active';
export const accentsDe = (id) => apparence(id).accents;
/** Accent d'une apparence : l'identifiant (ou son report, REPORT_ACCENTS), sinon l'accent par défaut (le premier). */
export const accentDe = (id, accent) => {
  const a = apparence(id);
  const x = REPORT_ACCENTS[a.id]?.[accent] ?? accent;
  return a.accents.find((y) => y.id === x) || a.accents[0];
};

// ------------------------------------------------------------------ lecture des couleurs
/** 'L C H / A' (ou 'L C / A', teinte nh) → { l, c, h, a }. */
export function lire(s, nh = 0) {
  const [col, al] = String(s).split('/');
  const n = col.trim().split(/\s+/).map(Number);
  return { l: n[0], c: n[1], h: n.length > 2 ? n[2] : nh, a: al === undefined ? 1 : Number(al) };
}
const nb = (x) => String(+(+x).toFixed(4));
/** { l, c, h, a } → 'oklch(L C H)' ou 'oklch(L C H / A)'. */
export const oklch = (o) => `oklch(${nb(o.l)} ${nb(o.c)} ${nb(o.h)}${o.a < 1 ? ` / ${nb(o.a)}` : ''})`;
const ecrire = (o) => `${nb(o.l)} ${nb(o.c)} ${nb(o.h)}${o.a < 1 ? ` / ${nb(o.a)}` : ''}`;

/** Les six rôles de l'accent dans un mode : ceux du prototype pour l'accent par défaut, dérivés de la graine sinon. */
function rolesAccent(ac, mode) {
  const v = ac[mode];
  if (typeof v !== 'string') return v;
  const { l, c, h } = lire(v);
  const nuit = mode === 'nuit';
  const f = (L, C) => ecrire({ l: Math.min(1, L), c: Math.max(0, C), h, a: 1 });
  return {
    accent: v,
    'accent-hover': nuit ? f(l + 0.05, c - 0.01) : f(l - 0.05, c),
    'accent-text': nuit ? f(l + 0.04, c - 0.01) : f(l - 0.02, c),
    'accent-soft': `${v} / ${nuit ? 0.13 : 0.1}`,
    'accent-line': `${v} / ${nuit ? 0.4 : 0.35}`,
    'on-accent': nuit ? `0.21 0.035 ${h}` : `0.99 0.01 ${h}`,
  };
}

/** Rôles de couleur du contrat (§ 3) qui sont des couleurs, dans l'ordre d'écriture. */
export const ROLES = ['bg', 'bg-sunk', 'surface', 'surface-2', 'surface-3', 'line', 'line-strong', 'text', 'text-2', 'text-3',
  'accent', 'accent-hover', 'accent-text', 'accent-soft', 'accent-line', 'on-accent', 'marque',
  'ok', 'ok-soft', 'mid', 'mid-soft', 'low', 'low-soft', 'verre'];

/** Couleurs du contrat d'une apparence, dans un mode, avec un accent : { role: { l, c, h, a } }. */
function couleursDe(id, mode, accent) {
  const app = apparence(id);
  const m = mode === 'nuit' ? 'nuit' : 'jour';
  const d = app.modes[m];
  const src = { ...(m === 'jour' ? ETATS_JOUR : {}), ...d, ...rolesAccent(accentDe(app.id, accent), m) };
  /** @type {Record<string, {l:number,c:number,h:number,a:number}>} */
  const out = {};
  for (const r of ROLES) out[r] = lire(src[r], d.nh);
  return out;
}

const hexDe = (o) => oklchVersHex(o);

// ------------------------------------------------------------------ couleurs des anciens écrans (calculées)
const TEINTES_JOUEURS = [28, 62, 100, 148, 192, 236, 282, 328];
const choisirSur = (plein, clair, sombre) => {
  const a = mesurer(clair, plein, 'lecture'), b = mesurer(sombre, plein, 'lecture');
  return (a.ok && (!b.ok || a.wcag >= b.wcag - 2)) ? clair : b.ok ? sombre : (a.wcag >= b.wcag ? clair : sombre);
};
/** Encre (claire ou sombre) lisible sur chacun des fonds donnés : celle qui passe partout, sinon la plus lisible au pire. */
const choisirSurTous = (fonds, clair, sombre) => {
  const pire = (enc) => Math.min(...fonds.map((f) => ratioWcag(enc, f)));
  const passe = (enc) => fonds.every((f) => mesurer(enc, f, 'lecture').ok);
  const a = passe(clair), b = passe(sombre);
  return (a && (!b || pire(clair) >= pire(sombre) - 2)) ? clair : b ? sombre : (pire(clair) >= pire(sombre) ? clair : sombre);
};

const memo = new Map();
/**
 * Couleurs que les écrans de la 3.x et de la 4.0 lisent encore sous leur ancien nom et qui ne sont pas un rôle du contrat
 * (états en texte, aplats et leur encre, marque en texte, bordure de commande, couleurs des joueurs) : calculées depuis
 * les rôles, en hex, une fois par apparence et par mode (elles ne dépendent pas de l'accent).
 */
function calculees(id, mode) {
  const cle = `${id}|${mode}`;
  if (memo.has(cle)) return memo.get(cle);
  const m = mode === 'nuit' ? 'nuit' : 'jour', sombre = m === 'nuit';
  const c = couleursDe(id, m);
  const surface = hexDe(c.surface), bg = hexDe(c.bg);
  const fonds = ['bg', 'bg-sunk', 'surface', 'surface-2', 'surface-3'].map((k) => hexDe(c[k]));
  const texte = hexDe(c.text);
  const encreSombre = sombre ? bg : texte;
  // un fond doux (translucide) se pose sur n'importe quel fond : le texte d'état doit passer sur chacun de ces mélanges
  const doux = (o) => fonds.map((f) => aplatir(hexDe({ ...o, a: 1 }), f, o.a));
  /** @type {Record<string, string>} */
  const r = {};
  const graines = { danger: c.low, succes: c.ok, avert: c.mid, info: lire(ETATS_ANCIENS.info[sombre ? 1 : 0]), magie: lire(ETATS_ANCIENS.magie[sombre ? 1 : 0]) };
  const douxDe = { danger: c['low-soft'], succes: c['ok-soft'], avert: c['mid-soft'], info: { ...graines.info, a: 0.12 }, magie: { ...graines.magie, a: 0.12 } };
  for (const [nom, g] of Object.entries(graines)) {
    const plein = hexDe({ ...g, a: 1 });
    r[`--${nom}`] = ajuster(plein, [...fonds, ...doux(douxDe[nom])], 'lecture');
    const sur = choisirSur(plein, '#ffffff', encreSombre);
    r[`--${nom}-plein`] = aplatPour(plein, sur, 'lecture');
    r[`--sur-${nom}`] = sur;
  }
  r['--info-doux'] = oklch({ ...graines.info, a: 0.12 });
  r['--magie-doux'] = oklch({ ...graines.magie, a: 0.12 });
  // encre posée sur les états pleins des écrans 3.x (--bad, --ok, --warn du pont : les couleurs de texte des états)
  r['--sur-etat'] = choisirSurTous([r['--danger'], r['--succes'], r['--avert']], '#ffffff', encreSombre);
  const marque = hexDe({ ...c.marque, a: 1 });
  r['--marque-texte'] = ajuster(marque, fonds, 'lecture');
  r['--sur-marque'] = choisirSur(marque, '#ffffff', encreSombre);
  r['--marque-plein'] = aplatPour(marque, r['--sur-marque'], 'lecture');
  // bordure des commandes (champs, cases) : la plus discrète qui garde 3:1 (WCAG 1.4.11)
  r['--bord-fort'] = ajuster(oklchVersHex({ l: sombre ? 0.42 : 0.72, c: 0.01, h: c.text.h }), [surface, bg, hexDe(c['surface-2'])], 'trait');
  // huit couleurs de joueurs, toujours distinctes (teintes réparties), lisibles comme icônes sur les fonds
  TEINTES_JOUEURS.forEach((h, i) => { r[`--joueur-${i + 1}`] = ajuster(oklchVersHex({ l: sombre ? 0.74 : 0.55, c: 0.13, h }), [surface, bg], 'trait'); });
  memo.set(cle, r);
  return r;
}

// ------------------------------------------------------------------ couche de correspondance (anciens noms → rôles)
/**
 * Chaque variable que lisent encore les feuilles des écrans (noms de la 3.x et de la 4.0) pointe vers un rôle du contrat.
 * Écrite dans web/src/styles/apparences/correspondance.css (à la fin d'app.css) par scripts/apparences.mjs. Les noms
 * communs à la 3.x et au contrat (--bg, --surface, --line, --accent, --ok, --ease, --r-1 … --r-3, --dur-*) prennent
 * directement la valeur du contrat.
 */
export const CORRESPONDANCE = {
  // fonds et surfaces
  '--fond': 'var(--bg)', '--fond-2': 'var(--bg-sunk)', '--surface-4': 'var(--surface-3)', '--texture': 'var(--bg)',
  '--surface2': 'var(--surface-2)', '--chip': 'var(--surface-2)', '--chrome': 'var(--bg)',
  '--header-bg': 'var(--bg)', '--nav-bg': 'var(--bg-sunk)', '--tab-bg': 'var(--surface)', '--hud-bg': 'var(--surface)',
  '--focus-halo': 'var(--surface)', '--pv-piste': 'var(--surface-3)', '--priv-bg': 'var(--surface-2)',
  // filets
  '--bord': 'var(--line)', '--bord-2': 'var(--line-strong)', '--control-line': 'var(--bord-fort)', '--hud-line': 'var(--line)',
  '--ornament': 'var(--line-strong)', '--priv-border': '1px dashed var(--line-strong)',
  // textes
  '--texte': 'var(--text)', '--texte-2': 'var(--text-2)', '--texte-3': 'var(--text-3)',
  '--ink': 'var(--text)', '--bg-ink': 'var(--text)', '--on-ink': 'var(--text)', '--chip-ink': 'var(--text)', '--header-ink': 'var(--text)',
  '--hud-ink': 'var(--text)', '--nav-ink': 'var(--text)',
  '--muted': 'var(--text-2)', '--bg-muted': 'var(--text-2)', '--on-muted': 'var(--text-2)', '--tab-ink': 'var(--text-2)', '--hud-muted': 'var(--text-2)',
  // action (l'accent)
  '--action': 'var(--accent)', '--action-survol': 'var(--accent-hover)', '--action-texte': 'var(--accent-text)',
  '--action-doux': 'var(--accent-soft)', '--action-doux-2': 'color-mix(in oklch, var(--accent) 18%, transparent)',
  '--action-bord': 'var(--accent-line)', '--sur-action': 'var(--on-accent)', '--focus': 'var(--accent)',
  '--brand': 'var(--accent)', '--brand-ink': 'var(--on-accent)', '--brand-soft': 'var(--accent-soft)',
  '--bg-brand': 'var(--accent-text)', '--on-brand': 'var(--accent-text)', '--tab-on': 'var(--accent)', '--hud-temp': 'var(--accent)',
  // marque (repères, emblème, sceau : jamais un bouton)
  '--emblem-bg': 'var(--marque-plein)', '--seal': 'var(--marque-plein)', '--cire': 'var(--marque-plein)', '--motif-color': 'var(--sur-marque)',
  // états
  '--danger-doux': 'var(--low-soft)', '--succes-doux': 'var(--ok-soft)', '--avert-doux': 'var(--mid-soft)',
  '--bad': 'var(--danger)', '--on-solid': 'var(--sur-etat)', '--bg-bad': 'var(--danger)', '--on-bad': 'var(--danger)',
  '--good': 'var(--ok)', '--warn': 'var(--avert)', '--warn-soft': 'var(--mid-soft)', '--bad-soft': 'var(--low-soft)',
  '--pv': 'var(--ok)', '--hud-hp': 'var(--ok)', '--or': 'var(--mid)',
  // matières de L'Enseigne et costumes retirés : leurs noms restent lus par les feuilles de personnalité (--balise « initial » :
  // la vignette de choix d'apparence retombe sur la marque de chaque apparence)
  '--cadre': 'var(--bg-sunk)', '--cadre-2': 'var(--surface-3)', '--ardoise': 'var(--surface)', '--ardoise-2': 'var(--surface-2)',
  '--craie': 'var(--text)', '--craie-2': 'var(--text-2)', '--laiton': 'var(--accent)', '--laiton-clair': 'var(--accent-text)', '--sur-laiton': 'var(--on-accent)',
  '--matiere': 'none', '--matiere-carte': 'none', '--balise': 'initial', '--reflet': '0 0 #0000',
  // élévation
  '--elev-0': '0 0 #0000', '--elev-1': 'var(--e-1)', '--elev-2': 'var(--e-2)', '--elev-3': 'var(--e-3)',
  '--shadow': 'var(--e-1)', '--prof-0': '0 0 #0000', '--prof-1': 'var(--e-1)', '--prof-2': 'var(--e-1)', '--prof-3': 'var(--e-2)', '--prof-4': 'var(--e-3)',
  '--border': '1px solid transparent', '--header-edge': 'none', '--edge-h': '0px',
  // formes et mouvement
  '--radius': 'var(--r-3)', '--pill': 'var(--r-plein)', '--r-pilule': 'var(--r-plein)', '--r-feuille': 'var(--r-5)', '--sheet-radius': 'var(--r-5)',
  '--portrait-radius': 'var(--r-plein)', '--courbe': 'var(--ease)', '--courbe-sortie': 'var(--ease-out)',
  // polices : la sans de l'outil partout, la serif de l'apparence pour le monde (titres de page, citations)
  '--police-titre': 'var(--sans)', '--police-texte': 'var(--sans)', '--police-chiffres': 'var(--sans)',
  '--police-sobre': 'var(--serif)', '--titre-graisse': '600', '--titre-approche': '-0.015em',
  '--font-title': 'var(--sans)', '--title-weight': '600', '--font-body': 'var(--sans)', '--font-num': 'var(--sans)', '--font-sc': 'var(--sans)', '--sc-case': 'none',
  '--font-titre-petit': 'var(--sans)', '--titre-petit-graisse': '600', '--body-size': '16px',
  // espacements (px de la 4.0, sur l'échelle du contrat) et tailles de texte
  '--esp-1': 'var(--s-1)', '--esp-2': 'var(--s-2)', '--esp-3': 'var(--s-3)', '--esp-4': 'var(--s-4)', '--esp-5': 'var(--s-6)',
  '--esp-6': 'var(--s-7)', '--esp-7': 'var(--s-9)', '--esp-8': 'var(--s-10)',
  '--t-xs': 'var(--t-12)', '--t-s': 'var(--t-14)', '--t-l': 'var(--t-17)', '--t-xl': 'var(--t-20)', '--t-2xl': 'var(--t-24)',
  '--t-3xl': 'var(--t-32)', '--t-4xl': 'var(--t-40)',
};

// ------------------------------------------------------------------ jetons d'une apparence (pour la feuille et les tests)
const ombreCss = (o, a) => oklch({ ...o, a });
/** Élévations --e-1 … --e-3 d'un mode, en CSS. */
function elevations(d) {
  const ombre = lire(d.ombre, d.nh);
  if (!d.lisere) return ELEVATION_JOUR.map(([[anneau], ...couches]) => [`0 0 0 1px ${ombreCss(ombre, anneau)}`, ...couches.map(([y, flou, a]) => `0 ${y}px ${flou}px ${ombreCss(ombre, a)}`)].join(', '));
  const lis = lire(d.lisere, d.nh);
  return ELEVATION_NUIT.map(([y, flou], i) => `0 0 0 1px ${ombreCss(lis, d.anneaux[i])}, 0 ${y}px ${flou}px ${ombreCss(ombre, d.ombres[i])}`);
}

/**
 * Jetons CSS d'une apparence dans un mode, avec un accent : { '--bg': 'oklch(…)', …, '--e-1': '…', '--serif': '…' }, puis
 * les couleurs calculées des anciens écrans (hex). Écrits par scripts/apparences.mjs.
 * @param {string} id @param {'jour'|'nuit'} mode @param {string} [accent]
 */
export function jetonsCss(id, mode, accent) {
  const app = apparence(id);
  const m = mode === 'nuit' ? 'nuit' : 'jour';
  const d = app.modes[m];
  const c = couleursDe(id, m, accent);
  const src = { ...ETATS_JOUR, ...d };
  /** @type {Record<string, string>} */
  const r = { '--nh': String(d.nh) };
  for (const k of ROLES) r[`--${k}`] = oklch(c[k]);
  r['--ombre'] = oklch({ ...lire(d.ombre, d.nh), a: 1 });
  elevations(d).forEach((e, i) => { r[`--e-${i + 1}`] = e; });
  r['--halo'] = `inset 0 1px 0 ${oklch(lire(src.halo, d.nh))}`;
  r['--serif'] = pileSerif(app.serif);
  // coupes « wght » seules (scripts/fonts.mjs) : pas d'axe de taille optique à régler
  r['--serif-reglage'] = 'normal';
  // largeur en em d'un mot de douze lettres dans la serif (graisse 500, mesurée) : taille fluide du titre de page au
  // téléphone sans couper un mot (styles/apparences/traitements.css, --t-titre-page)
  r['--titre-chasse'] = String(app.chasse);
  Object.assign(r, calculees(app.id, m));
  return r;
}
/** Les six rôles de l'accent, en CSS (blocs [data-accent] de la feuille). */
export function accentCss(id, mode, accent) {
  const c = couleursDe(id, mode, accent);
  return Object.fromEntries(['accent', 'accent-hover', 'accent-text', 'accent-soft', 'accent-line', 'on-accent'].map((k) => [`--${k}`, oklch(c[k])]));
}

/**
 * Couleurs d'une apparence, dans un mode et avec un accent, en hex (sRGB) : rôles du contrat, couleurs calculées et
 * anciens noms de la couche de correspondance. Les couleurs translucides sont aplaties sur --surface. Sert aux contrôles
 * de contraste (tests, Forge).
 * @param {string} id @param {'jour'|'nuit'} mode @param {string} [accent]
 */
export function rolesDe(id, mode, accent) {
  const m = mode === 'nuit' ? 'nuit' : 'jour';
  const c = couleursDe(id, m, accent);
  const surface = hexDe(c.surface);
  /** @type {Record<string, string>} */
  const r = {};
  for (const k of ROLES) { const o = c[k]; r[`--${k}`] = o.a < 1 ? aplatir(hexDe({ ...o, a: 1 }), surface, o.a) : hexDe(o); }
  Object.assign(r, calculees(apparence(id).id, m));
  r['--action-doux-2'] = aplatir(r['--accent'], surface, 0.18);
  for (let tour = 0; tour < 3; tour++) {
    for (const [k, v] of Object.entries(CORRESPONDANCE)) {
      const x = /^var\((--[\w-]+)\)$/.exec(v);
      if (x && r[x[1]] && !r[k]) r[k] = r[x[1]];
    }
  }
  return r;
}

// ------------------------------------------------------------------ contrôle des contrastes (critique.md, WCAG 2)
const FONDS = ['--bg', '--bg-sunk', '--surface', '--surface-2', '--surface-3'];
/** Fonds sur lesquels se pose un fond doux (pastille, bandeau) : la page, la carte, la carte en retrait. */
const FONDS_DOUX = ['--bg', '--surface', '--surface-2'];
/**
 * Couples contrôlés dans chaque apparence, chaque mode et chaque accent : [texte, fond, niveau]. Seuils du contrat premium
 * (design/premium/critique.md) : texte ≥ 4,5:1 sur tous les fonds (--text-3 compris), texte principal ≥ 7:1, éléments
 * graphiques ≥ 3:1, texte sur bouton plein ≥ 4,5:1.
 * @type {Couple[]}
 */
export const COUPLES = [
  ...FONDS.flatMap((f) => /** @type {Couple[]} */ ([
    ['--text', f, 'texte'], ['--text-2', f, 'lecture'], ['--text-3', f, 'lecture'], ['--accent-text', f, 'lecture'],
    ['--ok', f, 'lecture'], ['--low', f, 'lecture'],
    ['--accent', f, 'trait'], ['--mid', f, 'trait'],
    // couleurs calculées des anciens écrans
    ['--danger', f, 'lecture'], ['--succes', f, 'lecture'], ['--avert', f, 'lecture'], ['--info', f, 'lecture'], ['--magie', f, 'lecture'],
    ['--marque-texte', f, 'lecture'],
  ])),
  ['--marque', '--bg', 'trait'], ['--marque', '--surface', 'trait'],
  ['--on-accent', '--accent', 'lecture'], ['--on-accent', '--accent-hover', 'lecture'],
  ['--accent-text', '--accent-soft', 'lecture'], ['--text', '--accent-soft', 'texte'],
  ['--ok', '--ok-soft', 'lecture'], ['--low', '--low-soft', 'lecture'],
  ['--text', '--ok-soft', 'texte'], ['--text', '--low-soft', 'texte'], ['--text', '--mid-soft', 'texte'],
  ['--sur-etat', '--danger', 'lecture'], ['--sur-etat', '--succes', 'lecture'], ['--sur-etat', '--avert', 'lecture'],
  ...['danger', 'succes', 'avert', 'info', 'magie'].flatMap((e) => /** @type {Couple[]} */ ([[`--sur-${e}`, `--${e}-plein`, 'lecture']])),
  ['--sur-marque', '--marque-plein', 'lecture'],
  ['--bord-fort', '--surface', 'trait'], ['--bord-fort', '--bg', 'trait'], ['--bord-fort', '--surface-2', 'trait'],
  ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((i) => /** @type {Couple[]} */ ([[`--joueur-${i}`, '--surface', 'trait'], [`--joueur-${i}`, '--bg', 'trait']])),
];

/** Contrôle complet d'une apparence : liste des couples qui échouent (vide = conforme), pour chaque mode et accent. */
export function controler(id) {
  const app = apparence(id);
  const echecs = [];
  for (const mode of /** @type {const} */ (['jour', 'nuit'])) {
    for (const ac of app.accents) {
      const r = rolesDe(id, mode, ac.id);
      const c = couleursDe(id, mode, ac.id);
      for (const [t, f, niveau] of COUPLES) {
        // un fond doux (translucide) se pose sur la page, une carte ou une carte en retrait : mesuré sur chacun (rolesDe le
        // compose sur --surface seulement)
        const doux = /-soft$/.test(f) ? c[f.slice(2)] : null;
        const fonds = doux && doux.a < 1 ? FONDS_DOUX.map((x) => aplatir(hexDe({ ...doux, a: 1 }), r[x], doux.a)) : [r[f]];
        for (const fond of fonds) {
          const x = mesurer(r[t], fond, niveau);
          if (!x.ok) { echecs.push({ apparence: id, mode, accent: ac.id, texte: t, fond: f, niveau, wcag: x.wcag, lc: x.lc }); break; }
        }
      }
    }
  }
  return echecs;
}
/** Les 8 couleurs de joueurs se distinguent-elles (écart de teinte ≥ 30° entre voisines) ? */
export function joueursDistincts(r) {
  const hs = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => hexVersOklch(r[`--joueur-${i}`]).h);
  return hs.every((h, i) => { const d = Math.abs(h - hs[(i + 1) % 8]); return Math.min(d, 360 - d) >= 30; });
}
export { ratioWcag, apca };

/** Feuille des échelles communes (socle.css, bloc généré). */
export function echellesCss() {
  /** @type {Record<string, string>} */
  const r = {};
  JETONS.espaces.forEach((v, i) => { r[`--s-${i + 1}`] = `${v}px`; });
  JETONS.rayons.forEach((v, i) => { r[`--r-${i + 1}`] = `${v}px`; });
  r['--r-plein'] = '999px';
  for (const t of JETONS.tailles) r[`--t-${t}`] = `${+(t / 16).toFixed(4)}rem`;
  r['--t-m'] = `var(--t-${JETONS.corps.ordinateur})`;
  JETONS.durees.forEach((v, i) => { r[`--dur-${i + 1}`] = `${v}ms`; });
  Object.assign(r, JETONS.courbes, JETONS.largeurs);
  r['--sans'] = PILE_SANS;
  return r;
}

// ------------------------------------------------------------------ anciens thèmes (3.x) → (apparence, mode, accent, emblème)
/** Les 21 thèmes de la 3.x, avec ce qu'il faut pour les traduire sans perte : sombre ou clair, teinte de l'accent, emblème. */
export const ANCIENS_THEMES = {
  registre: { sombre: false, teinte: 258, embleme: 'sceau' }, 'registre-nuit': { sombre: true, teinte: 260, embleme: 'sceau' },
  clair: { sombre: false, teinte: 190, embleme: 'blason' }, sombre: { sombre: true, teinte: 186, embleme: 'blason' },
  grimoire: { sombre: false, teinte: 29, embleme: 'livre' }, atlas: { sombre: false, teinte: 249, embleme: 'boussole' },
  forge: { sombre: true, teinte: 51, embleme: 'enclume' }, feerique: { sombre: true, teinte: 296, embleme: 'lune' },
  'antre-mj': { sombre: false, teinte: 27, embleme: 'bougie' }, taverne: { sombre: true, teinte: 85, embleme: 'chope' },
  'atelier-lefty': { sombre: true, teinte: 60, embleme: 'botte' }, mimique: { sombre: true, teinte: 10, embleme: 'coffre' },
  tobin: { sombre: true, teinte: 85, embleme: 'crochets' }, 'mass-baf': { sombre: false, teinte: 39, embleme: 'baguette' },
  aldwyn: { sombre: false, teinte: 83, embleme: 'lampe' }, saz: { sombre: false, teinte: 139, embleme: 'totem' },
  alyiosha: { sombre: true, teinte: 152, embleme: 'oeil' }, joe: { sombre: true, teinte: 300, embleme: 'spirale' },
  buttercup: { sombre: false, teinte: 5, embleme: 'fleur' }, john: { sombre: false, teinte: 157, embleme: 'feuille' },
  ren: { sombre: true, teinte: 36, embleme: 'epi' },
};
/** Accent d'Atlas le plus proche d'une teinte (les rouges deviennent cuivre : l'action n'est jamais la couleur du danger). */
export function accentPourTeinte(h) {
  const x = ((h % 360) + 360) % 360;
  if (x < 60 || x >= 330) return 'cuivre';
  if (x < 120) return 'lichen';
  if (x < 150) return 'alpage';
  if (x < 215) return 'lac';
  if (x < 280) return 'prusse';
  return 'gentiane';
}
/**
 * Traduit un ancien identifiant de thème (préférence `theme`, thème d'un personnage) : { apparence, mode, accent, embleme }.
 * 'auto' (ou rien) → mode « systeme ». Identifiant inconnu : null.
 * @returns {{ apparence: string, mode: 'jour'|'nuit'|'systeme', accent: string, embleme: string } | null}
 */
export function depuisAncienTheme(id) {
  if (!id || id === 'auto') return { apparence: APPARENCE_DEFAUT, mode: 'systeme', accent: accentsDe(APPARENCE_DEFAUT)[0].id, embleme: 'sceau' };
  if (PAR_ID.has(id)) return { apparence: apparence(id).id, mode: 'systeme', accent: accentsDe(id)[0].id, embleme: 'sceau' };
  const t = Object.prototype.hasOwnProperty.call(ANCIENS_THEMES, id) ? ANCIENS_THEMES[id] : null;
  if (!t) return null;
  return { apparence: APPARENCE_DEFAUT, mode: t.sombre ? 'nuit' : 'jour', accent: accentPourTeinte(t.teinte), embleme: t.embleme };
}

// ------------------------------------------------------------------ préférences « Apparence » (user.prefs.look)
export const MODES = ['systeme', 'jour', 'nuit', 'horaire'];
export const DENSITES = ['compacte', 'normale', 'aeree'];
export const CONTRASTES = ['normal', 'fort'];
/** La matière (0 à 3) et les écritures décoratives de la 4.0 ne sont plus proposées (charte premium : plus de costume) ;
 *  les valeurs enregistrées restent lues et nettoyées, puis ignorées (resoudre rend toujours 0 et « sobres »). */
export const MATIERE_DEFAUT = 0;
/**
 * Nettoie la préférence d'apparence (écrite par le client, relue par le serveur) : forme fixe, valeurs connues.
 * { jour, nuit, mode, accent, matiere, densite, contraste, ecritures, heures: [début nuit, fin nuit] }
 * L'accent passe par le report (REPORT_ACCENTS) : l'ancien accent par défaut devient le nouveau.
 */
export function nettoyerLook(v) {
  const o = v && typeof v === 'object' ? v : {};
  const id = (x) => (typeof x === 'string' && estActive(x) ? x : APPARENCE_DEFAUT);
  const jour = id(o.jour);
  const heure = (x, d) => (Number.isInteger(x) && x >= 0 && x <= 23 ? x : d);
  const h = Array.isArray(o.heures) ? o.heures : [];
  const accent = typeof o.accent === 'string' ? (REPORT_ACCENTS[jour]?.[o.accent] ?? o.accent) : '';
  return {
    jour, nuit: id(o.nuit ?? o.jour),
    mode: MODES.includes(o.mode) ? o.mode : 'systeme',
    accent: accentsDe(jour).some((a) => a.id === accent) ? accent : accentsDe(jour)[0].id,
    matiere: Number.isInteger(o.matiere) && o.matiere >= 0 && o.matiere <= 3 ? o.matiere : MATIERE_DEFAUT,
    densite: DENSITES.includes(o.densite) ? o.densite : 'normale',
    contraste: CONTRASTES.includes(o.contraste) ? o.contraste : 'normal',
    ecritures: o.ecritures !== false,
    heures: [heure(h[0], 20), heure(h[1], 7)],
  };
}

/**
 * Préférence d'apparence du joueur, nettoyée : `prefs.look`, ou à défaut l'ancien `prefs.theme` traduit (et l'ancienne
 * densité). Sert aux réglages (valeurs cochées) et à resoudre().
 * @param {{ look?: any, theme?: string, density?: string }} [prefs]
 */
export function lookDesPrefs(prefs = {}) {
  if (prefs.look) return nettoyerLook(prefs.look);
  const ancien = depuisAncienTheme(prefs.theme) || depuisAncienTheme('auto');
  return nettoyerLook({ jour: ancien.apparence, mode: ancien.mode, accent: ancien.accent, densite: prefs.density === 'compact' ? 'compacte' : 'normale' });
}

// ------------------------------------------------------------------ remise à l'apparence par défaut (4.0.1)
/** Numéro de la remise à l'apparence par défaut : chaque compte (prefs.remiseApparence) et chaque appareil la reçoivent
 *  une fois. Une valeur plus grande dans une version future referait la remise. */
export const REMISE_APPARENCE = 1;
/**
 * 4.0.1 (demande du 13 déc. 2026 : tout le monde sur Atlas, l'apparence par défaut). Préférences remises : Atlas de jour
 * et de nuit, mode du système, accent par défaut, thème du personnage plus suivi, ancien `theme` remis à 'auto' ; la
 * densité, le contraste et les heures de nuit sont gardés, l'ancien réglage est noté dans `avantRemise` (pour revenir en
 * arrière). `_at` (copie la plus récente) passe à `quand` : la copie du serveur gagne sur les copies locales. Rend null
 * si la remise est déjà faite pour ce compte.
 * @param {any} prefs
 * @param {number} [quand]
 */
export function remiseApparence(prefs, quand = Date.now()) {
  const p = prefs && typeof prefs === 'object' && !Array.isArray(prefs) ? prefs : {};
  if (Number(p.remiseApparence) >= REMISE_APPARENCE) return null;
  const avant = lookDesPrefs(p);
  const look = nettoyerLook({ jour: APPARENCE_DEFAUT, nuit: APPARENCE_DEFAUT, mode: 'systeme', densite: avant.densite, contraste: avant.contraste, heures: avant.heures });
  return {
    ...p, look, theme: 'auto', themeFollowsCharacter: false, remiseApparence: REMISE_APPARENCE,
    avantRemise: { look: p.look ?? null, theme: p.theme ?? null, themeFollowsCharacter: p.themeFollowsCharacter ?? null },
    _at: Math.max(Number(quand) || 0, (Number(p._at) || 0) + 1),
  };
}

/**
 * Apparence effective : préférences du joueur (look, ou à défaut l'ancien `theme` traduit), personnage actif dont le
 * joueur suit le thème, mode de l'appareil et heure. Rend ce que core/theme.js pose sur <html>. La matière est toujours
 * 0 et les écritures toujours sobres (charte premium), quelle que soit la valeur enregistrée.
 * @param {{ look?: any, theme?: string, themeFollowsCharacter?: boolean, density?: string }} prefs
 * @param {{ theme?: string } | null} [personnage]
 * @param {{ sombre?: boolean, heure?: number }} [env]
 */
export function resoudre(prefs = {}, personnage = null, env = {}) {
  const ancien = depuisAncienTheme(prefs.theme) || depuisAncienTheme('auto');
  const look = lookDesPrefs(prefs);
  let { mode, accent } = look;
  let embleme = prefs.look ? 'sceau' : ancien.embleme;
  const perso = prefs.themeFollowsCharacter && personnage?.theme ? depuisAncienTheme(personnage.theme) : null;
  if (perso) { accent = perso.accent; embleme = perso.embleme; if (perso.mode !== 'systeme') mode = perso.mode; }
  const h = env.heure ?? 12;
  const [debut, fin] = look.heures;
  const nuitHoraire = debut > fin ? (h >= debut || h < fin) : (h >= debut && h < fin);
  const effectif = mode === 'jour' || mode === 'nuit' ? mode : mode === 'horaire' ? (nuitHoraire ? 'nuit' : 'jour') : (env.sombre ? 'nuit' : 'jour');
  const id = effectif === 'nuit' ? look.nuit : look.jour;
  return {
    apparence: id, mode: /** @type {'jour'|'nuit'} */ (effectif), accent: accentDe(id, accent).id, embleme,
    matiere: 0, densite: look.densite, contraste: look.contraste, ecritures: false, choix: mode,
  };
}

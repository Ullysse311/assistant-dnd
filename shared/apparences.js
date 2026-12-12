// Registre des apparences (4.0, chantier socle-v4 ; contrat design/systeme-v4.md § 3-4, docs/DIRECTION_ARTISTIQUE.md).
// Logique pure, partagée par le client (core/theme.js, Réglages → Apparence), le serveur (nettoyage des préférences) et
// le script des jetons (scripts/apparences.mjs). Une apparence = une fiche ici + un fichier de jetons
// web/src/styles/apparences/<id>.css + une feuille de personnalité <id>-perso.css (chargée à la demande) + une encre de
// carte (shared/encres.js). Ajouter une apparence : sa fiche (etat 'active'), ses graines de couleur, ses deux feuilles ;
// `node scripts/apparences.mjs` écrit ses couleurs, test/shared/apparences.test.js vérifie ses contrastes.
import { echelle, ajuster, aplatPour, mesurer, hexVersOklch, oklchVersHex, ratioWcag, apca } from './couleurs.js';

/**
 * @typedef {{ jour: string, nuit: string }} Paire
 * @typedef {{ id: string, noms: { fr: string, en: string }, graines: Paire }} Accent
 * @typedef {{ fond: string, surface: string, texte: string, texte2: string, neutre: string, marque: string,
 *   marqueTexte?: string, danger: string, succes: string, avert: string, info: string, magie: string, pv: string }} Graines
 * @typedef {[string, string, 'texte'|'courant'|'secondaire'|'graphique', ('jour'|'nuit')?]} Couple
 * @typedef {{ id: string, etat: 'active'|'a-venir', noms: { fr: string, en: string }, parle: { fr: string, en: string },
 *   polices: { titre: string, texte: string }, modeParDefaut: 'jour'|'nuit', modes: { jour: Graines, nuit: Graines },
 *   accents: Accent[], encre: string, propres?: { jour: Record<string, string>, nuit: Record<string, string> },
 *   couplesPropres?: Couple[], scopesNuit?: string[], reglages?: Reglages }} Apparence
 * @typedef {{ matiere?: { fr: string[], en: string[] }, aideMatiere?: { fr: string, en: string },
 *   aideAccent?: { fr: string, en: string }, aideEcritures?: { fr: string, en: string } }} Reglages
 * reglages : textes propres à l'apparence dans Réglages → Apparence (les quatre crans de matière et leur aide, l'aide de
 *   la couleur des actions, l'aide des repères décoratifs), quand ceux du socle (écrits pour Topo : balisage, courbes de niveau) ne lui vont pas.
 * propres : couleurs propres à l'apparence (matières qui portent du texte : cadre de bois, ardoise…), ajoutées aux rôles
 * et contrôlées par couplesPropres (un couple peut ne valoir que dans un mode) ; scopesNuit : sélecteurs qui gardent les
 * couleurs de nuit en mode jour (le cadre de bois de L'Enseigne, ses ardoises), écrits par scripts/apparences.mjs.
 */

/** Les six accents de Topo : couleurs de l'action (boutons pleins, liens, sélection), jamais celle du danger. */
const ACCENTS_TOPO = [
  { id: 'glace', noms: { fr: 'Glace', en: 'Ice' }, graines: { jour: '#2a6f90', nuit: '#7cc3e0' } },
  { id: 'lac', noms: { fr: 'Lac d’altitude', en: 'Tarn' }, graines: { jour: '#1d6f66', nuit: '#6fcfc0' } },
  { id: 'alpage', noms: { fr: 'Alpage', en: 'Meadow' }, graines: { jour: '#3b6e2c', nuit: '#94d27e' } },
  { id: 'gentiane', noms: { fr: 'Gentiane', en: 'Gentian' }, graines: { jour: '#4a4fae', nuit: '#aeb2f6' } },
  { id: 'lichen', noms: { fr: 'Lichen', en: 'Lichen' }, graines: { jour: '#7a5a00', nuit: '#e8b740' } },
  { id: 'cuivre', noms: { fr: 'Cuivre', en: 'Copper' }, graines: { jour: '#9a4a1c', nuit: '#f0a070' } },
];

/** Taille-douce (4.0, chantier apparences-a) : l'action est d'encre (bouton plein d'encre, liens au trait), ou d'une
    encre de couleur ; jamais le rouge, réservé à l'urgence et au critique (la marque). */
const ACCENTS_TAILLE_DOUCE = [
  { id: 'encre', noms: { fr: 'Encre', en: 'Ink' }, graines: { jour: '#1d1d1b', nuit: '#e6e1d6' } },
  { id: 'prusse', noms: { fr: 'Bleu de Prusse', en: 'Prussian blue' }, graines: { jour: '#22408c', nuit: '#a9bef8' } },
  { id: 'vert-de-gris', noms: { fr: 'Vert-de-gris', en: 'Verdigris' }, graines: { jour: '#1e5c53', nuit: '#8fd0c2' } },
  { id: 'sepia', noms: { fr: 'Sépia', en: 'Sepia' }, graines: { jour: '#6e4a26', nuit: '#e0b58a' } },
  { id: 'eveque', noms: { fr: 'Violet d’évêque', en: 'Bishop’s violet' }, graines: { jour: '#57306e', nuit: '#d1b0ec' } },
  { id: 'bistre', noms: { fr: 'Bistre', en: 'Bistre' }, graines: { jour: '#5c4a22', nuit: '#d6c48e' } },
];
/** Codex (4.0, chantier apparences-a) : pigments d'enlumineur pour l'action ; le vermillon des rubriques est la marque,
    l'or est réservé à la lettrine (jamais un accent). */
const ACCENTS_CODEX = [
  { id: 'lapis', noms: { fr: 'Lapis', en: 'Lapis' }, graines: { jour: '#24479a', nuit: '#a9bcf6' } },
  { id: 'vert-de-gris', noms: { fr: 'Vert-de-gris', en: 'Verdigris' }, graines: { jour: '#2c6f61', nuit: '#8fcfbd' } },
  { id: 'pourpre', noms: { fr: 'Pourpre', en: 'Tyrian purple' }, graines: { jour: '#6b2d5c', nuit: '#e2a6d4' } },
  { id: 'sinople', noms: { fr: 'Sinople', en: 'Vert' }, graines: { jour: '#3d6b2a', nuit: '#a8d38c' } },
  { id: 'azurite', noms: { fr: 'Azurite', en: 'Azurite' }, graines: { jour: '#1f5f8b', nuit: '#8cc6ee' } },
  { id: 'bistre', noms: { fr: 'Bistre', en: 'Bistre' }, graines: { jour: '#6a4b25', nuit: '#e0b986' } },
];
/** L'Enseigne (apparences-b) : la couleur des actions est un métal de plaque (laiton par défaut) ; de jour, un métal foncé
 *  (bronze) pour que le texte clair passe dessus ; de nuit, le laiton clair et le texte de bois dessus. */
const ACCENTS_ENSEIGNE = [
  { id: 'laiton', noms: { fr: 'Laiton', en: 'Brass' }, graines: { jour: '#7a5a14', nuit: '#d9b055' } },
  { id: 'cuivre', noms: { fr: 'Cuivre', en: 'Copper' }, graines: { jour: '#8f4520', nuit: '#ecab86' } },
  { id: 'etain', noms: { fr: 'Étain', en: 'Pewter' }, graines: { jour: '#4a5866', nuit: '#b9c4cf' } },
  { id: 'vert-de-gris', noms: { fr: 'Vert-de-gris', en: 'Verdigris' }, graines: { jour: '#2b6b5c', nuit: '#7fc8b4' } },
  { id: 'bouteille', noms: { fr: 'Verre de bouteille', en: 'Bottle glass' }, graines: { jour: '#2f6a3a', nuit: '#8fcf9a' } },
  { id: 'prunelle', noms: { fr: 'Prunelle', en: 'Sloe' }, graines: { jour: '#5a4396', nuit: '#b9a8f0' } },
];
/** Carnet de rôdeur (apparences-b) : couleurs de la forêt pour l'action (mousse par défaut). */
const ACCENTS_CARNET = [
  { id: 'mousse', noms: { fr: 'Mousse', en: 'Moss' }, graines: { jour: '#3f6b2e', nuit: '#93c26f' } },
  { id: 'riviere', noms: { fr: 'Rivière', en: 'River' }, graines: { jour: '#2f6585', nuit: '#8cc3e3' } },
  { id: 'lichen', noms: { fr: 'Lichen', en: 'Lichen' }, graines: { jour: '#2c6b63', nuit: '#7fcbbd' } },
  { id: 'myrtille', noms: { fr: 'Myrtille', en: 'Bilberry' }, graines: { jour: '#4b4a9a', nuit: '#b0b0f0' } },
  { id: 'ecorce', noms: { fr: 'Écorce', en: 'Bark' }, graines: { jour: '#6b4a2b', nuit: '#d9b28a' } },
  { id: 'bruyere', noms: { fr: 'Bruyère', en: 'Heather' }, graines: { jour: '#73407f', nuit: '#d3a8e6' } },
];
/** Sélecteurs des ardoises de L'Enseigne (listes de jeu) : couleurs de nuit sur l'ardoise, de jour comme de nuit. */
export const ARDOISES = ['.so-ordercard', '.wk-col', '.so-live', '.couv-next', '.tv-order', '.ardoise'];

/** @type {Apparence[]} */
export const APPARENCES = [
  {
    id: 'topo', etat: 'active', encre: 'topo',
    noms: { fr: 'Topo d’altitude', en: 'Alpine Survey' },
    parle: { fr: 'Courbes de niveau, balisage rouge et blanc, précision de refuge. Neige le jour, bivouac la nuit.', en: 'Contour lines, red-and-white trail marks, mountain-hut precision. Snow by day, bivouac by night.' },
    polices: { titre: 'Pathway Extreme', texte: 'Source Sans 3' },
    modeParDefaut: 'jour',
    modes: {
      jour: { fond: '#f3f6f8', surface: '#ffffff', texte: '#1c2731', texte2: '#4d5a66', neutre: '#5b6b78', marque: '#c8102e', danger: '#a4161a', succes: '#3f7a31', avert: '#e8b740', info: '#2b6cb0', magie: '#6b3fa0', pv: '#2f7d4f' },
      nuit: { fond: '#0e1620', surface: '#16222e', texte: '#e4ecf1', texte2: '#abbac5', neutre: '#6b7f90', marque: '#d2233a', marqueTexte: '#ffa3a5', danger: '#ff8a8c', succes: '#8fd27a', avert: '#e8b740', info: '#8ab8f0', magie: '#c9a6f5', pv: '#5ccf8a' },
    },
    accents: ACCENTS_TOPO,
  },
  // Vague 1, à venir (agent suivant) : fiches réservées, jamais proposées tant que leur état n'est pas « active ».
  // 4.0 (chantier apparences-a) : Taille-douce et Codex, actives
  {
    id: 'taille-douce', etat: 'active', encre: 'taille-douce',
    noms: { fr: 'Taille-douce', en: 'Copperplate' },
    parle: { fr: 'Gravure sur cuivre : l’encre et la hachure, un seul rouge pour l’urgence. Papier le jour, épreuve inversée la nuit.', en: 'Copperplate engraving: ink and hatching, one red for what is urgent. Paper by day, reversed proof by night.' },
    polices: { titre: 'Commissioner', texte: 'Spectral' },
    modeParDefaut: 'jour',
    // 4.0 (finitions-c) : textes propres des réglages (ceux du socle parlent du balisage de Topo)
    reglages: {
      matiere: { fr: ['Aucune', 'Hachures', 'Ombres gravées', 'Partout'], en: ['None', 'Hatching', 'Engraved shadows', 'Everywhere'] },
      aideMatiere: {
        fr: 'Hachures : les pictogrammes remplis de hachures. Ombres gravées : aussi l’ombre hachurée décalée sous les blocs principaux et le médaillon hachuré des portraits. Partout : aussi une bande hachurée dans l’en-tête de chaque écran.',
        en: 'Hatching: pictograms filled with hatching. Engraved shadows: also the offset hatched shadow under the main blocks and the hatched portrait medallion. Everywhere: also a hatched band in every screen header.',
      },
      aideAccent: {
        fr: 'La couleur des boutons, des liens et des sélections : une encre d’imprimeur. Le rouge reste réservé à l’urgence et au coup critique.',
        en: 'The colour of buttons, links and selections: a printer’s ink. Red stays reserved for urgency and critical hits.',
      },
      aideEcritures: {
        fr: 'Les capitales gravées des titres, évasées et en relief. Décoché : des capitales droites, sobres.',
        en: 'Engraved capitals for titles, flared and embossed. Unticked: plain upright capitals.',
      },
    },
    modes: {
      jour: { fond: '#f6f6f1', surface: '#fdfdfa', texte: '#151515', texte2: '#55554f', neutre: '#6b6b64', marque: '#a3161f', danger: '#a3161f', succes: '#2e5e34', avert: '#c99a2e', info: '#22408c', magie: '#5a3d8a', pv: '#2b2b27' },
      nuit: { fond: '#161412', surface: '#201d1a', texte: '#eae6dd', texte2: '#bfb9ae', neutre: '#7a746a', marque: '#d8323c', marqueTexte: '#ffa3a3', danger: '#ffa3a3', succes: '#9fd39a', avert: '#e8c060', info: '#a9bef8', magie: '#cdb2f2', pv: '#e6e1d6' },
    },
    accents: ACCENTS_TAILLE_DOUCE,
  },
  {
    id: 'codex', etat: 'active', encre: 'codex',
    noms: { fr: 'Codex', en: 'Illuminated Codex' },
    parle: { fr: 'Manuscrit enluminé : vélin, rubriques au vermillon, signets de ruban, une lettrine d’or. Scriptorium à la chandelle la nuit.', en: 'Illuminated manuscript: vellum, vermilion rubrics, ribbon bookmarks, one gilded initial. A candlelit scriptorium by night.' },
    polices: { titre: 'Texturina', texte: 'Alegreya' },
    modeParDefaut: 'jour',
    // 4.0 (finitions-c) : textes propres des réglages (ceux du socle parlent du balisage de Topo)
    reglages: {
      matiere: { fr: ['Aucune', 'Rubriques', 'Lettrines', 'Enluminé'], en: ['None', 'Rubrics', 'Initials', 'Illuminated'] },
      aideMatiere: {
        fr: 'Rubriques : le pied de mouche vermillon devant les titres de section et, la nuit, la lueur de la chandelle. Lettrines : aussi la lettrine d’or en tête des longues entrées. Enluminé : aussi la réglure du manuscrit dans l’en-tête de chaque écran.',
        en: 'Rubrics: the vermilion pilcrow before section titles and, at night, the candlelight. Initials: also the gilded initial at the head of long entries. Illuminated: also the manuscript ruling in every screen header.',
      },
      aideAccent: {
        fr: 'La couleur des boutons, des liens et des sélections : un pigment de manuscrit. Le vermillon des rubriques reste la marque, l’or reste à la lettrine.',
        en: 'The colour of buttons, links and selections: a manuscript pigment. The vermilion of the rubrics stays the brand, gold stays with the initial.',
      },
      aideEcritures: {
        fr: 'Le pied de mouche vermillon devant les titres de section. Décoché : des titres sobres, avec leur icône.',
        en: 'The vermilion pilcrow before section titles. Unticked: plain titles with their icon.',
      },
    },
    modes: {
      jour: { fond: '#eceae2', surface: '#f6f5f0', texte: '#231c17', texte2: '#544940', neutre: '#6e6458', marque: '#b0261c', danger: '#9e1b12', succes: '#2c6f61', avert: '#c08a1e', info: '#24479a', magie: '#6a3d8f', pv: '#2c6f61' },
      nuit: { fond: '#1b1510', surface: '#251e17', texte: '#f0e6d2', texte2: '#c8b9a0', neutre: '#7c6e5c', marque: '#c23b28', marqueTexte: '#ffb2a3', danger: '#ff8f80', succes: '#8fcfbd', avert: '#e4bd62', info: '#a9bcf6', magie: '#d0b0ee', pv: '#8fcfbd' },
    },
    accents: ACCENTS_CODEX,
  },
  // 4.0 (apparences-b) : la taverne. Nuit d'auberge par défaut, jour de marché ; bois au cadre seulement, ardoises pour
  // les listes de jeu, plaques de laiton (fiche : design/recherche/apparences-candidates.md § 1).
  {
    id: 'enseigne', etat: 'active', encre: 'enseigne',
    noms: { fr: 'L’Enseigne', en: 'The Signboard' },
    parle: { fr: 'Taverne : cadre de bois ciré, ardoises à la craie, plaques de laiton. Nuit d’auberge, jour de marché.', en: 'Tavern: waxed-wood frame, chalk slates, brass plates. Inn by night, market day by day.' },
    polices: { titre: 'Holtwood One SC', texte: 'Bitter' },
    modeParDefaut: 'nuit',
    reglages: {
      matiere: { fr: ['Aucune', 'Cadre', 'Clous et chandelles', 'Bois veiné'], en: ['None', 'Frame', 'Nails and candles', 'Grained wood'] },
      aideMatiere: {
        fr: 'Cadre : le bois autour de l’écran, les ardoises et les plaques. Clous et chandelles : les clous de laiton des ardoises et la lueur venue d’en haut. Bois veiné : aussi le veinage du cadre des ardoises.',
        en: 'Frame: the wood around the screen, the slates and the plates. Nails and candles: brass nails on the slates and light from above. Grained wood: wood grain on the slate frames too.',
      },
      aideAccent: {
        fr: 'La couleur des boutons, des liens et des sélections : un métal ou un verre d’auberge. Le laiton des plaques reste la marque.',
        en: 'The colour of buttons, links and selections: a tavern metal or glass. The brass of the plates stays the brand.',
      },
      aideEcritures: {
        fr: 'La craie des ardoises et les lettres d’affiche des médaillons. Décoché : des lettres sobres.',
        en: 'Chalk on the slates and poster lettering in the medallions. Unticked: plain lettering.',
      },
    },
    modes: {
      jour: { fond: '#e6e3dc', surface: '#f4f2ee', texte: '#1a120c', texte2: '#514336', neutre: '#7a6a58', marque: '#8a6518', danger: '#a3261b', succes: '#4b6b1f', avert: '#b0700a', info: '#2f5f86', magie: '#6a3d9a', pv: '#3f7a2a' },
      nuit: { fond: '#241a13', surface: '#33251b', texte: '#f1e7d3', texte2: '#cdbda2', neutre: '#8a735c', marque: '#d9b055', danger: '#f27d6b', succes: '#a9c478', avert: '#eba245', info: '#93b9d6', magie: '#c4a5f0', pv: '#9ccc6a' },
    },
    accents: ACCENTS_ENSEIGNE,
    // le cadre (poutres de chêne) et les ardoises gardent les couleurs de nuit en plein jour : leurs textes sont ceux de la nuit
    propres: {
      jour: { '--cadre': '#3a2a1f', '--cadre-2': '#4a3628', '--ardoise': '#222b31', '--ardoise-2': '#273137', '--craie': '#eeece6', '--craie-2': '#c4ccd1', '--laiton': '#9a7424', '--laiton-clair': '#d9b055', '--sur-laiton': '#1a120c' },
      nuit: { '--cadre': '#1c130d', '--cadre-2': '#2a1c13', '--ardoise': '#222b31', '--ardoise-2': '#273137', '--craie': '#eeece6', '--craie-2': '#c4ccd1', '--laiton': '#d9b055', '--laiton-clair': '#e8c878', '--sur-laiton': '#1a120c' },
    },
    couplesPropres: [
      ['--craie', '--ardoise', 'texte'], ['--craie-2', '--ardoise', 'secondaire'], ['--craie', '--ardoise-2', 'texte'],
      ['--laiton-clair', '--ardoise', 'graphique'], ['--laiton-clair', '--cadre', 'graphique'], ['--sur-laiton', '--laiton-clair', 'secondaire'],
      ['--laiton', '--surface', 'graphique'], ['--laiton', '--fond', 'graphique'],
      // en plein jour, les textes de nuit sur le bois du cadre et sur l'ardoise (scopesNuit)
      ...['--texte', '--texte-2', '--texte-3', '--action-texte', '--danger', '--succes', '--avert', '--info', '--magie', '--marque-texte'].flatMap((t) => /** @type {Couple[]} */ ([
        [t, '--cadre', t === '--texte' ? 'texte' : 'secondaire', 'nuit'], [t, '--cadre-2', t === '--texte' ? 'texte' : 'secondaire', 'nuit'],
        [t, '--ardoise', t === '--texte' ? 'texte' : 'secondaire', 'nuit'], [t, '--ardoise-2', t === '--texte' ? 'texte' : 'secondaire', 'nuit'],
      ])),
      ['--marque', '--cadre', 'graphique', 'nuit'], ['--action', '--cadre', 'graphique', 'nuit'], ['--pv', '--ardoise', 'graphique', 'nuit'],
    ],
    scopesNuit: ['.top', '.tabs', '.rail', ...ARDOISES],
  },
  // 4.0 (apparences-b) : la forêt. Papier aquarelle gris-vert le jour, sous-bois la nuit ; fiches de spécimen, lavis derrière
  // les images seulement, ruban adhésif (fiche : design/recherche/apparences-candidates.md § 2).
  {
    id: 'carnet', etat: 'active', encre: 'carnet',
    noms: { fr: 'Carnet de rôdeur', en: 'Ranger’s Field Notes' },
    parle: { fr: 'Forêt : papier aquarelle, fiches de spécimen scotchées, lavis. Grand air le jour, sous-bois la nuit.', en: 'Forest: watercolour paper, taped specimen cards, washes. Open air by day, undergrowth by night.' },
    polices: { titre: 'Shantell Sans', texte: 'Ysabeau Office' },
    modeParDefaut: 'jour',
    reglages: {
      matiere: { fr: ['Aucune', 'Encre', 'Lavis et ruban', 'Quadrillé partout'], en: ['None', 'Ink', 'Wash and tape', 'Grid everywhere'] },
      aideMatiere: {
        fr: 'Encre : les traits repassés, les marque-pages, le papier quadrillé du carnet. Lavis et ruban : le lavis derrière les portraits et les pictogrammes, le ruban adhésif, le grain du papier, les fougères de l’accueil. Quadrillé partout : aussi sous les blocs principaux.',
        en: 'Ink: retraced lines, bookmarks, grid paper in the notebook. Wash and tape: the wash behind portraits and pictograms, the tape, the paper grain, the ferns on the home screen. Grid everywhere: under the main blocks too.',
      },
      aideAccent: {
        fr: 'La couleur des boutons, des liens et des sélections, prise à la forêt. L’ocre reste la marque.',
        en: 'The colour of buttons, links and selections, taken from the forest. Ochre stays the brand.',
      },
      aideEcritures: {
        fr: 'Les titres écrits à la main. Décoché : des titres sobres.',
        en: 'Handwritten titles. Unticked: plain titles.',
      },
    },
    modes: {
      jour: { fond: '#eef1e8', surface: '#fbfcf8', texte: '#26301f', texte2: '#4f5a46', neutre: '#6b7562', marque: '#94620f', danger: '#9c2f57', succes: '#2f6e34', avert: '#a85a12', info: '#3d6f8e', magie: '#6a4c93', pv: '#3f7f3a' },
      nuit: { fond: '#172019', surface: '#1f2a22', texte: '#e2e8da', texte2: '#b8c3ad', neutre: '#6f7d68', marque: '#e0b25a', danger: '#f0a0c0', succes: '#9fd18a', avert: '#eba066', info: '#8ec1e0', magie: '#c7a9ee', pv: '#8fd27a' },
    },
    accents: ACCENTS_CARNET,
  },
];
const PAR_ID = new Map(APPARENCES.map((a) => [a.id, a]));
export const APPARENCE_DEFAUT = 'topo';
/** Apparences proposées au joueur (les « à venir » ne le sont pas). */
export const apparencesActives = () => APPARENCES.filter((a) => a.etat === 'active');
export const apparence = (id) => { const a = PAR_ID.get(id); return a && a.etat === 'active' ? a : PAR_ID.get(APPARENCE_DEFAUT); };
export const estActive = (id) => PAR_ID.get(id)?.etat === 'active';
export const accentsDe = (id) => apparence(id).accents;
export const accentDe = (id, accent) => accentsDe(id).find((x) => x.id === accent) || accentsDe(id)[0];

// ------------------------------------------------------------------ couleurs par rôles
const TEINTES_JOUEURS = [28, 62, 100, 148, 192, 236, 282, 328];
const choisirSur = (plein, clair, sombre) => {
  const a = mesurer(clair, plein, 'secondaire'), b = mesurer(sombre, plein, 'secondaire');
  return (a.ok && (!b.ok || a.lc >= b.lc - 8)) ? clair : b.ok ? sombre : (a.lc >= b.lc ? clair : sombre);
};

/** Encre (claire ou sombre) lisible sur chacun des fonds donnés : celle qui passe partout, sinon la plus lisible au pire. */
const choisirSurTous = (fonds, clair, sombre) => {
  const pire = (enc) => Math.min(...fonds.map((f) => mesurer(enc, f, 'secondaire').lc));
  const passe = (enc) => fonds.every((f) => mesurer(enc, f, 'secondaire').ok);
  const a = passe(clair), b = passe(sombre);
  return (a && (!b || pire(clair) >= pire(sombre) - 8)) ? clair : b ? sombre : (pire(clair) >= pire(sombre) ? clair : sombre);
};

/**
 * Rôles de couleur d'une apparence, dans un mode et avec un accent : { '--fond': '#…', … } (couleurs sRGB écrites en hex,
 * calculées en OKLCH). Les rôles sont les mêmes dans toutes les apparences (contrat § 2).
 * @param {string} id @param {'jour'|'nuit'} mode @param {string} [accent]
 */
export function rolesDe(id, mode, accent) {
  const app = apparence(id);
  const m = mode === 'nuit' ? 'nuit' : 'jour';
  const g = app.modes[m];
  const sombre = m === 'nuit';
  const n = echelle({ graine: g.neutre, mode: m, ancres: { 1: g.fond, 11: g.texte2, 12: g.texte }, chroma: hexVersOklch(sombre ? g.surface : g.neutre).c * (sombre ? 1 : 0.35), plat: true });
  const surface = g.surface;
  const fonds = [g.fond, surface, n[1], n[2], n[3]];
  /** @type {Record<string, string>} */
  const r = {};
  r['--fond'] = g.fond; r['--fond-2'] = n[1];
  r['--surface'] = surface; r['--surface-2'] = n[2]; r['--surface-3'] = n[3]; r['--surface-4'] = n[4];
  r['--bord'] = n[5]; r['--bord-2'] = n[6];
  r['--bord-fort'] = ajuster(n[7], [surface, g.fond, n[2]], 'graphique');
  r['--texte'] = ajuster(g.texte, fonds, 'texte');
  // la nuit, le texte secondaire de 16 px (états vides, sommaires, unités) passe aussi Lc 75 : APCA y est plus sévère que WCAG
  r['--texte-2'] = ajuster(g.texte2, fonds, sombre ? 'courant' : 'secondaire');
  r['--texte-3'] = ajuster(oklchVersHex({ ...hexVersOklch(g.texte2), l: sombre ? 0.74 : 0.56 }), fonds, 'secondaire');
  // action (accent choisi)
  const ac = accentDe(app.id, accent);
  const a = echelle({ graine: ac.graines[m], mode: m });
  r['--action'] = ac.graines[m];
  r['--action-survol'] = sombre ? oklchVersHex({ ...hexVersOklch(ac.graines[m]), l: Math.min(0.95, hexVersOklch(ac.graines[m]).l + 0.06) }) : oklchVersHex({ ...hexVersOklch(ac.graines[m]), l: hexVersOklch(ac.graines[m]).l - 0.06 });
  r['--action-doux'] = a[2]; r['--action-doux-2'] = a[3]; r['--action-bord'] = a[6];
  // liens et boutons en contour : de nuit, Lc 75 aussi (texte de 16 px)
  r['--action-texte'] = ajuster(ac.graines[m], [...fonds, a[2]], sombre ? 'courant' : 'secondaire');
  r['--sur-action'] = choisirSur(ac.graines[m], '#ffffff', sombre ? g.fond : g.texte);
  // marque (balise) : filets, repères, onglet actif ; jamais les boutons
  r['--marque'] = ajuster(g.marque, [surface, g.fond, n[1], n[2]], 'graphique');
  r['--marque-plein'] = g.marque;
  r['--marque-texte'] = ajuster(g.marqueTexte || g.marque, fonds, 'secondaire');
  r['--sur-marque'] = choisirSur(g.marque, '#ffffff', sombre ? g.fond : g.texte);
  // états : texte (toujours avec icône et mot), fond doux, aplat
  for (const [nom, graine] of [['danger', g.danger], ['succes', g.succes], ['avert', g.avert], ['info', g.info], ['magie', g.magie]]) {
    const e = echelle({ graine, mode: m });
    r[`--${nom}-doux`] = e[2];
    r[`--${nom}`] = ajuster(graine, [...fonds, e[2]], 'secondaire');
    const sur = choisirSur(graine, '#ffffff', sombre ? g.fond : g.texte);
    r[`--${nom}-plein`] = aplatPour(graine, sur);
    r[`--sur-${nom}`] = sur;
  }
  // 4.0 (finitions-c) : encre posée sur les états pleins des écrans 3.x (pastilles, toasts, bouton « danger » : fond --bad,
  // --ok ou --warn du pont de socle.css, c'est-à-dire --danger, --succes, --avert, les couleurs de texte des états et non
  // leurs aplats --*-plein) : l'encre se choisit pour ces trois fonds-là (le pont la pose sur --on-solid)
  r['--sur-etat'] = choisirSurTous([r['--danger'], r['--succes'], r['--avert']], '#ffffff', sombre ? g.fond : g.texte);
  // jauge de vie : aplat lisible sur la piste (surface-2), sans texte dessus
  r['--pv'] = ajuster(g.pv, [surface, n[2]], 'graphique');
  r['--pv-piste'] = n[3];
  // huit couleurs de joueurs, toujours distinctes (teintes réparties), lisibles comme icônes sur les fonds
  TEINTES_JOUEURS.forEach((h, i) => { r[`--joueur-${i + 1}`] = ajuster(oklchVersHex({ l: sombre ? 0.74 : 0.55, c: 0.13, h }), [surface, g.fond], 'graphique'); });
  r['--focus'] = sombre ? ajuster(ac.graines[m], [g.fond, surface], 'graphique') : ajuster(ac.graines[m], [g.fond, surface], 'graphique');
  // couleurs propres à l'apparence (matières qui portent du texte), contrôlées par ses couplesPropres
  Object.assign(r, app.propres?.[m] || {});
  return r;
}

/**
 * Couples à contrôler dans chaque apparence (contrat § 2) : [texte, fond, niveau]. Le test échoue si l'un ne passe pas.
 * texte courant ≥ 7:1 et Lc 75 ; texte secondaire ≥ 4,5:1 et Lc 60 ; icônes, jauges et bordures utiles ≥ 3:1 et Lc 45.
 */
export const COUPLES = [
  ...['--fond', '--surface', '--surface-2', '--fond-2'].flatMap((f) => [
    ['--texte', f, 'texte'], ['--texte-2', f, 'secondaire'], ['--texte-3', f, 'secondaire'], ['--action-texte', f, 'secondaire'],
    ['--marque-texte', f, 'secondaire'], ['--danger', f, 'secondaire'], ['--succes', f, 'secondaire'], ['--avert', f, 'secondaire'],
    ['--info', f, 'secondaire'], ['--magie', f, 'secondaire'],
  ]),
  ['--texte', '--surface-3', 'texte'], ['--texte-2', '--surface-3', 'secondaire'],
  ['--action-texte', '--action-doux', 'secondaire'], ['--texte', '--action-doux', 'texte'],
  ['--sur-action', '--action', 'secondaire'], ['--sur-marque', '--marque-plein', 'secondaire'],
  // 4.0 (finitions-c) : --on-solid (= --sur-etat) sur les états pleins des écrans 3.x (--bad, --ok, --warn du pont)
  ['--sur-etat', '--danger', 'secondaire'], ['--sur-etat', '--succes', 'secondaire'], ['--sur-etat', '--avert', 'secondaire'],
  ...['danger', 'succes', 'avert', 'info', 'magie'].flatMap((e) => [[`--${e}`, `--${e}-doux`, 'secondaire'], [`--sur-${e}`, `--${e}-plein`, 'secondaire'], ['--texte', `--${e}-doux`, 'texte']]),
  ['--bord-fort', '--surface', 'graphique'], ['--bord-fort', '--fond', 'graphique'],
  ['--pv', '--surface', 'graphique'], ['--pv', '--surface-2', 'graphique'], ['--focus', '--fond', 'graphique'], ['--focus', '--surface', 'graphique'],
  ['--marque', '--surface', 'graphique'], ['--marque', '--fond', 'graphique'], ['--action', '--surface', 'graphique'],
  ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap((i) => [[`--joueur-${i}`, '--surface', 'graphique'], [`--joueur-${i}`, '--fond', 'graphique']]),
];

/** Contrôle complet d'une apparence : liste des couples qui échouent (vide = conforme), pour chaque mode et accent. */
export function controler(id) {
  const app = apparence(id);
  const echecs = [];
  for (const mode of /** @type {const} */ (['jour', 'nuit'])) {
    for (const ac of app.accents) {
      const r = rolesDe(id, mode, ac.id);
      for (const [t, f, niveau, seul] of [...COUPLES, ...(app.couplesPropres || [])]) {
        if (seul && seul !== mode) continue;
        const x = mesurer(r[t], r[f], niveau);
        if (!x.ok) echecs.push({ apparence: id, mode, accent: ac.id, texte: t, fond: f, niveau, wcag: x.wcag, lc: x.lc });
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
/** Accent de Topo le plus proche d'une teinte (les rouges deviennent cuivre : l'action n'est jamais la couleur du danger). */
export function accentPourTeinte(h) {
  const x = ((h % 360) + 360) % 360;
  if (x < 60 || x >= 330) return 'cuivre';
  if (x < 120) return 'lichen';
  if (x < 150) return 'alpage';
  if (x < 215) return 'lac';
  if (x < 280) return 'glace';
  return 'gentiane';
}
/**
 * Traduit un ancien identifiant de thème (préférence `theme`, thème d'un personnage) : { apparence, mode, accent, embleme }.
 * 'auto' (ou rien) → mode « systeme ». Identifiant inconnu : null.
 * @returns {{ apparence: string, mode: 'jour'|'nuit'|'systeme', accent: string, embleme: string } | null}
 */
export function depuisAncienTheme(id) {
  if (!id || id === 'auto') return { apparence: APPARENCE_DEFAUT, mode: 'systeme', accent: 'glace', embleme: 'sceau' };
  if (PAR_ID.has(id)) return { apparence: apparence(id).id, mode: 'systeme', accent: accentsDe(id)[0].id, embleme: 'sceau' };
  const t = Object.prototype.hasOwnProperty.call(ANCIENS_THEMES, id) ? ANCIENS_THEMES[id] : null;
  if (!t) return null;
  return { apparence: APPARENCE_DEFAUT, mode: t.sombre ? 'nuit' : 'jour', accent: accentPourTeinte(t.teinte), embleme: t.embleme };
}

// ------------------------------------------------------------------ préférences « Apparence » (user.prefs.look)
export const MODES = ['systeme', 'jour', 'nuit', 'horaire'];
export const DENSITES = ['compacte', 'normale', 'aeree'];
export const CONTRASTES = ['normal', 'fort'];
export const MATIERE_DEFAUT = 2;
/**
 * Nettoie la préférence d'apparence (écrite par le client, relue par le serveur) : forme fixe, valeurs connues.
 * { jour, nuit, mode, accent, matiere, densite, contraste, ecritures, heures: [début nuit, fin nuit] }
 */
export function nettoyerLook(v) {
  const o = v && typeof v === 'object' ? v : {};
  const id = (x) => (typeof x === 'string' && estActive(x) ? x : APPARENCE_DEFAUT);
  const jour = id(o.jour);
  const heure = (x, d) => (Number.isInteger(x) && x >= 0 && x <= 23 ? x : d);
  const h = Array.isArray(o.heures) ? o.heures : [];
  return {
    jour, nuit: id(o.nuit ?? o.jour),
    mode: MODES.includes(o.mode) ? o.mode : 'systeme',
    accent: accentsDe(jour).some((a) => a.id === o.accent) ? o.accent : accentsDe(jour)[0].id,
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

/**
 * Apparence effective : préférences du joueur (look, ou à défaut l'ancien `theme` traduit), personnage actif dont le
 * joueur suit le thème, mode de l'appareil et heure. Rend ce que core/theme.js pose sur <html>.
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
    matiere: look.matiere, densite: look.densite, contraste: look.contraste, ecritures: look.ecritures, choix: mode,
  };
}

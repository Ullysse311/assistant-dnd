/* 4.0 (chantier cartes-v4) : les ENCRES des cartes. Un moteur de rendu commun (views/_carte-render.js) ; une encre par
   apparence et par mode (systeme-v4 § 5) : papier, trait, hachures, sols, symboles, biomes, relief, étiquettes,
   brouillard, cartouche. Le mode nuit est une encre pensée pour la nuit (papier sombre, traits clairs, couleurs
   choisies pour l'obscurité), jamais une inversion des valeurs. Une encre inconnue donne celle de « topo ».
   Logique pure, sans DOM : testée par test/shared/encres.test.js (encres complètes, contrastes). */

/** Apparences qui ont une encre (vague 1) ; la première est celle par défaut. */
export const APPARENCES_ENCRE = Object.freeze(['topo', 'taille-douce', 'enseigne', 'carnet', 'codex']);
export const MODES_ENCRE = Object.freeze(['jour', 'nuit']);
export const ENCRE_DEFAUT = Object.freeze({ apparence: 'topo', mode: 'jour' });

/** Styles reconnus par le rendu (une valeur hors de ces listes est une erreur de l'encre, vue par les tests). */
export const STYLES = Object.freeze({
  grain: ['neige', 'fibres', 'ardoise', 'bois', 'aquarelle', 'velin', 'quadrille'],
  hachures: ['courbes', 'dyson', 'craie', 'lavis', 'plume', 'peigne'],
  relief: ['imhof', 'lehmann', 'craie', 'lavis', 'enluminure'],
  brouillard: ['non-leve', 'hachures', 'ardoise', 'papier', 'parchemin'],
  cartouche: ['balise', 'grave', 'ardoise', 'etiquette', 'enlumine'],
  rose: ['boussole', 'gravee', 'craie', 'plume', 'enluminee'],
  arbre: ['points', 'gravure', 'craie', 'lavis', 'boule'],
  // 4.0 (cartes-montagnes) : manière du relief dessiné (web/src/views/_carte-relief.js) ; le codex enlumine ses montagnes
  montagne: ['ombree', 'hachures', 'craie', 'lavis', 'enluminure'],
  route: ['balisage', 'double', 'craie', 'pointilles', 'trait'],
  // 4.0 (cartes-v4-2) : ce qui distingue vraiment les encres dans un souterrain (dessin.*)
  mur: ['net', 'grave', 'craie', 'fusain', 'crayon', 'plume'],
  sol: ['blanc', 'frotte', 'lavis', 'velin'],
  grille: ['lignes', 'points', 'croix', 'papier'],
  numero: ['cadre', 'craie', 'cercle', 'rubrique'],
  bordure: ['graduee', 'double', 'ardoise', 'aucune', 'ornee'],
});

// Polices des étiquettes : celles des apparences (chargées par le socle), puis des replis sûrs.
const SANS = '"Source Sans 3", "Source Sans Pro", "Segoe UI", system-ui, sans-serif';
const P = {
  topo: { texte: SANS, titre: `"Pathway Extreme", ${SANS}` },
  tailleDouce: { texte: '"Spectral", Georgia, "Times New Roman", serif', titre: '"Commissioner", "Spectral", Georgia, serif' },
  enseigne: { texte: '"Shantell Sans", "Comic Neue", "Bitter", system-ui, sans-serif', titre: '"Holtwood One SC", "Bitter", Georgia, serif' },
  carnet: { texte: '"Ysabeau Office", "Ysabeau", "Segoe UI", system-ui, sans-serif', titre: '"Shantell Sans", "Ysabeau Office", system-ui, sans-serif' },
  codex: { texte: '"Alegreya", Georgia, serif', titre: '"Texturina", "Alegreya", Georgia, serif' },
};

/**
 * Les encres. Unités des épaisseurs : fraction d'une case (une case vaut 5 pieds, 1,5 m). Couleurs en hexadécimal
 * (contrastes vérifiés par les tests : trait sur sol ≥ 4,5:1, trait sur papier ≥ 3:1, étiquette sur halo ≥ 7:1).
 */
const E = {
  topo: {
    // Carte suisse (Imhof, Swisstopo) et relevé spéléologique : précis, froid, balise rouge.
    jour: {
      nom: { fr: 'Carte suisse', en: 'Swiss survey' },
      papier: { fond: '#F3F6F8', grain: 'neige', grainCouleur: '#9AA8B4', grainForce: 0.05 },
      trait: { couleur: '#111A22', mur: 0.13, fin: 0.03, tremble: 0, ombre: true },
      hachures: { style: 'courbes', couleur: '#9A6634', densite: 0.7, bande: 0.95 },
      sols: { salle: '#FFFFFF', couloir: '#FFFFFF', grotte: '#FBFAF6', grain: '#B9B2A2', rocher: '#F3EEE6', eau: '#CFE5F0', eauTrait: '#2A6F90', grille: '#D3E4EE', grilleForte: '#A9C7D8' },
      symboles: { couleur: '#1C2731', fond: '#FFFFFF', accent: '#C8102E', porte: '#1C2731', verrou: '#C8102E', secret: '#C8102E', mj: '#C8102E' },
      biomes: { p: '#E6EBD3', f: '#C9DDB4', h: '#ECE2C6', m: '#E1DCD3', w: '#B9DCEC', s: '#D3E3D5', _: '#F3F6F8',
        arbre: '#3F7A31', arbreFond: '#B5D29C', montagne: '#5B5148', montagneOmbre: '#9C9287', colline: '#8A7550', herbe: '#8AA25A', marais: '#2A6F90',
        route: '#C8102E', riviere: '#2A6F90', cote: '#2A6F90', village: '#1C2731' },
      relief: 'imhof',
      etiquettes: { texte: P.topo.texte, titre: P.topo.titre, couleur: '#1C2731', halo: '#F3F6F8', eau: '#1F5A78', numero: '#C8102E', numeroFond: '#FFFFFF' },
      brouillard: { style: 'non-leve', couleur: '#F3F6F8', trait: '#AFBCC7', texte: '#52606C' },
      cartouche: { style: 'balise', fond: '#FFFFFF', trait: '#1C2731', accent: '#C8102E' },
      rose: 'boussole', arbre: 'points', montagne: 'ombree', route: 'balisage',
      dessin: { mur: 'net', sol: 'blanc', grille: 'lignes', numero: 'cadre', bordure: 'graduee', cotes: 'oui', marge: 'non', lavis: '#FFFFFF', tresor: '#111A22', dore: '#C8102E' },
      sel: '#2A6F90',
    },
    nuit: {
      nom: { fr: 'Bivouac', en: 'Bivouac' },
      papier: { fond: '#0E1620', grain: 'neige', grainCouleur: '#3A5266', grainForce: 0.08 },
      trait: { couleur: '#E4ECF1', mur: 0.13, fin: 0.03, tremble: 0, ombre: true },
      hachures: { style: 'courbes', couleur: '#C08A55', densite: 0.7, bande: 0.95 },
      sols: { salle: '#18263A', couloir: '#18263A', grotte: '#1A2532', grain: '#4C6070', rocher: '#111B27', eau: '#173E55', eauTrait: '#7CC3E0', grille: '#24384D', grilleForte: '#36506A' },
      symboles: { couleur: '#E4ECF1', fond: '#1B2937', accent: '#FF8A95', porte: '#E4ECF1', verrou: '#FF8A95', secret: '#FFA3A5', mj: '#FFA3A5' },
      biomes: { p: '#1D2B28', f: '#18301F', h: '#2B2A22', m: '#2C3036', w: '#123349', s: '#1A2E2C', _: '#0E1620',
        arbre: '#93C68A', arbreFond: '#22402B', montagne: '#D9DEE2', montagneOmbre: '#5F6B75', colline: '#C7B48E', herbe: '#7F9C6A', marais: '#7CC3E0',
        route: '#FF8A95', riviere: '#7CC3E0', cote: '#7CC3E0', village: '#E4ECF1' },
      relief: 'imhof',
      etiquettes: { texte: P.topo.texte, titre: P.topo.titre, couleur: '#E4ECF1', halo: '#0E1620', eau: '#9ED3EA', numero: '#FFA3A5', numeroFond: '#1B2937' },
      brouillard: { style: 'non-leve', couleur: '#0E1620', trait: '#33495C', texte: '#ABBAC5' },
      cartouche: { style: 'balise', fond: '#16222E', trait: '#E4ECF1', accent: '#FF6B7A' },
      rose: 'boussole', arbre: 'points', montagne: 'ombree', route: 'balisage',
      dessin: { mur: 'net', sol: 'blanc', grille: 'lignes', numero: 'cadre', bordure: 'graduee', cotes: 'oui', marge: 'non', lavis: '#18263A', tresor: '#E4ECF1', dore: '#FF8A95' },
      sel: '#7CC3E0',
    },
  },
  'taille-douce': {
    // Gravure : Dyson Logos pour les donjons, Cassini pour les régions ; la hachure est la seule matière.
    jour: {
      nom: { fr: 'Dyson et Cassini', en: 'Dyson & Cassini' },
      papier: { fond: '#FAFAF7', grain: 'fibres', grainCouleur: '#55554F', grainForce: 0.035 },
      trait: { couleur: '#151515', mur: 0.22, fin: 0.04, tremble: 0.35, ombre: false },
      hachures: { style: 'dyson', couleur: '#151515', densite: 1, bande: 0.95 },
      sols: { salle: '#FFFFFF', couloir: '#FFFFFF', grotte: '#FFFFFF', grain: '#55554F', rocher: '#FAFAF7', eau: '#FFFFFF', eauTrait: '#22408C', grille: '#D4D4CD', grilleForte: '#A3A39B' },
      symboles: { couleur: '#151515', fond: '#FFFFFF', accent: '#A3161F', porte: '#151515', verrou: '#151515', secret: '#A3161F', mj: '#A3161F' },
      biomes: { p: '#FAFAF7', f: '#F1F1EC', h: '#F6F6F2', m: '#F3F3EE', w: '#EEF1F8', s: '#F3F5F2', _: '#FAFAF7',
        arbre: '#151515', arbreFond: '#FAFAF7', montagne: '#151515', montagneOmbre: '#55554F', colline: '#151515', herbe: '#55554F', marais: '#22408C',
        route: '#151515', riviere: '#22408C', cote: '#22408C', village: '#151515' },
      relief: 'lehmann',
      etiquettes: { texte: P.tailleDouce.texte, titre: P.tailleDouce.titre, couleur: '#151515', halo: '#FAFAF7', eau: '#22408C', numero: '#151515', numeroFond: '#FFFFFF' },
      brouillard: { style: 'hachures', couleur: '#FAFAF7', trait: '#55554F', texte: '#55554F' },
      cartouche: { style: 'grave', fond: '#FAFAF7', trait: '#151515', accent: '#A3161F' },
      rose: 'gravee', arbre: 'gravure', montagne: 'hachures', route: 'double',
      dessin: { mur: 'grave', sol: 'blanc', grille: 'lignes', numero: 'cadre', bordure: 'double', cotes: 'non', marge: 'non', lavis: '#FFFFFF', tresor: '#151515', dore: '#A3161F' },
      sel: '#22408C',
    },
    nuit: {
      nom: { fr: 'Épreuve inversée', en: 'Reverse proof' },
      papier: { fond: '#161412', grain: 'fibres', grainCouleur: '#BFB9AE', grainForce: 0.04 },
      trait: { couleur: '#EAE6DD', mur: 0.2, fin: 0.04, tremble: 0.35, ombre: false },
      hachures: { style: 'dyson', couleur: '#A8A296', densite: 0.85, bande: 0.95 },
      sols: { salle: '#211E1B', couloir: '#211E1B', grotte: '#221F1B', grain: '#8F897E', rocher: '#161412', eau: '#1C2130', eauTrait: '#A9BEF8', grille: '#38332E', grilleForte: '#57514A' },
      symboles: { couleur: '#EAE6DD', fond: '#211E1B', accent: '#FFA3A3', porte: '#EAE6DD', verrou: '#EAE6DD', secret: '#FFA3A3', mj: '#FFA3A3' },
      biomes: { p: '#161412', f: '#1B1916', h: '#1A1815', m: '#1D1B18', w: '#171B26', s: '#181A17', _: '#161412',
        arbre: '#EAE6DD', arbreFond: '#161412', montagne: '#EAE6DD', montagneOmbre: '#8F897E', colline: '#D8D2C6', herbe: '#8F897E', marais: '#A9BEF8',
        route: '#EAE6DD', riviere: '#A9BEF8', cote: '#A9BEF8', village: '#EAE6DD' },
      relief: 'lehmann',
      etiquettes: { texte: P.tailleDouce.texte, titre: P.tailleDouce.titre, couleur: '#EAE6DD', halo: '#161412', eau: '#A9BEF8', numero: '#EAE6DD', numeroFond: '#211E1B' },
      brouillard: { style: 'hachures', couleur: '#161412', trait: '#6E685F', texte: '#BFB9AE' },
      cartouche: { style: 'grave', fond: '#161412', trait: '#EAE6DD', accent: '#FFA3A3' },
      rose: 'gravee', arbre: 'gravure', montagne: 'hachures', route: 'double',
      dessin: { mur: 'grave', sol: 'blanc', grille: 'lignes', numero: 'cadre', bordure: 'double', cotes: 'non', marge: 'non', lavis: '#211E1B', tresor: '#EAE6DD', dore: '#FFA3A3' },
      sel: '#A9BEF8',
    },
  },
  enseigne: {
    // Taverne : craie sur ardoise (nuit d'auberge) ; de jour, fusain sur planche de chêne blond.
    jour: {
      nom: { fr: 'Fusain sur chêne', en: 'Charcoal on oak' },
      papier: { fond: '#DDBE8E', grain: 'bois', grainCouleur: '#6E4A26', grainForce: 0.08 },
      trait: { couleur: '#1F1915', mur: 0.2, fin: 0.04, tremble: 1, ombre: false },
      hachures: { style: 'craie', couleur: '#2E2620', densite: 0.75, bande: 0.85 },
      sols: { salle: '#EBD3AA', couloir: '#E6CDA2', grotte: '#E6CDA2', grain: '#8C6A44', rocher: '#DDBE8E', eau: '#BFD3D2', eauTrait: '#2D5D74', grille: '#B9976A', grilleForte: '#8E6E46' },
      symboles: { couleur: '#2A211A', fond: '#F1E6CC', accent: '#A63A16', porte: '#2A211A', verrou: '#7E5C12', secret: '#A63A16', mj: '#A63A16' },
      biomes: { p: '#E7D9AE', f: '#C7CC98', h: '#E3C895', m: '#D4C3A6', w: '#B9D0D2', s: '#CCD2A8', _: '#E4D3AE',
        arbre: '#33402A', arbreFond: '#A9B37C', montagne: '#3A2E24', montagneOmbre: '#8D7656', colline: '#6B5030', herbe: '#6F7A3E', marais: '#2D5D74',
        route: '#6B4A28', riviere: '#2D5D74', cote: '#2D5D74', village: '#2A211A' },
      relief: 'craie',
      etiquettes: { texte: P.enseigne.texte, titre: P.enseigne.titre, couleur: '#1F1915', halo: '#EBD3AA', eau: '#1F4B60', numero: '#1F1915', numeroFond: '#EBD3AA' },
      brouillard: { style: 'ardoise', couleur: '#CFAF7E', trait: '#A9875A', texte: '#3E2E1E' },
      cartouche: { style: 'ardoise', fond: '#3A2A1F', trait: '#F1E7D3', accent: '#D9B055' },
      rose: 'craie', arbre: 'craie', montagne: 'craie', route: 'craie',
      dessin: { mur: 'fusain', sol: 'frotte', grille: 'croix', numero: 'craie', bordure: 'aucune', cotes: 'non', marge: 'non', lavis: '#EBD3AA', tresor: '#1F1915', dore: '#A63A16' },
      sel: '#7E5C12',
    },
    nuit: {
      nom: { fr: 'Craie sur ardoise', en: 'Chalk on slate' },
      papier: { fond: '#262F2D', grain: 'ardoise', grainCouleur: '#E9EEEC', grainForce: 0.09 },
      trait: { couleur: '#F3F1EA', mur: 0.16, fin: 0.04, tremble: 1.3, ombre: false },
      hachures: { style: 'craie', couleur: '#C8CFCC', densite: 0.7, bande: 0.8 },
      sols: { salle: '#2E3836', couloir: '#2C3634', grotte: '#2D3735', grain: '#8E9A97', rocher: '#262F2D', eau: '#29424C', eauTrait: '#9CCBF0', grille: '#56625F', grilleForte: '#6E7B78' },
      symboles: { couleur: '#F3F1EA', fond: '#2E3836', accent: '#F4A6B8', porte: '#F2D16B', verrou: '#F2D16B', secret: '#F4A6B8', mj: '#F4A6B8' },
      biomes: { p: '#2C383A', f: '#28393A', h: '#343737', m: '#363B3F', w: '#26404D', s: '#2A3A3D', _: '#263036',
        arbre: '#B8DBA8', arbreFond: '#2D4040', montagne: '#F1EEE6', montagneOmbre: '#8C979C', colline: '#E8D6A8', herbe: '#A9C478', marais: '#9CC9E8',
        route: '#F2D16B', riviere: '#9CC9E8', cote: '#9CC9E8', village: '#F1EEE6' },
      relief: 'craie',
      etiquettes: { texte: P.enseigne.texte, titre: P.enseigne.titre, couleur: '#F3F1EA', halo: '#262F2D', eau: '#A8D2EE', numero: '#F2D16B', numeroFond: '#262F2D' },
      brouillard: { style: 'ardoise', couleur: '#2A3331', trait: '#4A5653', texte: '#CDBDA2' },
      cartouche: { style: 'ardoise', fond: '#33251B', trait: '#F1E7D3', accent: '#D9B055' },
      rose: 'craie', arbre: 'craie', montagne: 'craie', route: 'craie',
      dessin: { mur: 'craie', sol: 'frotte', grille: 'croix', numero: 'craie', bordure: 'ardoise', cotes: 'non', marge: 'non', lavis: '#2E3836', tresor: '#9CCBF0', dore: '#F2D16B' },
      sel: '#F2D16B',
    },
  },
  carnet: {
    // Carnet de rôdeur : encre et lavis d'aquarelle ; donjons relevés au crayon sur papier quadrillé.
    jour: {
      nom: { fr: 'Crayon et lavis', en: 'Pencil & wash' },
      papier: { fond: '#F8F7F1', grain: 'quadrille', grainCouleur: '#8FB3CF', grainForce: 0.06 },
      trait: { couleur: '#383C42', mur: 0.12, fin: 0.03, tremble: 0.7, ombre: false },
      hachures: { style: 'peigne', couleur: '#5D636B', densite: 0.6, bande: 0.6 },
      sols: { salle: '#F8F7F1', couloir: '#F8F7F1', grotte: '#F8F7F1', grain: '#A3A58C', rocher: '#F8F7F1', eau: '#BCD6E6', eauTrait: '#3D6F8E', grille: '#C5D8E6', grilleForte: '#9DBCD3' },
      symboles: { couleur: '#383C42', fond: '#F8F7F1', accent: '#9C2F57', porte: '#383C42', verrou: '#A9741B', secret: '#9C2F57', mj: '#9C2F57' },
      // 4.0 (cartes-v4-2) : une région au carnet est un relevé de terrain — papier presque nu, arbres et sommets au
      // crayon graphite, lavis pâles ; seule l'eau garde son aquarelle (distincte de la topographique, colorée et ombrée)
      biomes: { p: '#F5F4EC', f: '#E0E9D2', h: '#F1E9D6', m: '#ECE8E0', w: '#C6DDEA', s: '#E3EADB', _: '#F4F5F0',
        arbre: '#45494C', arbreFond: '#CFDDBC', montagne: '#45494C', montagneOmbre: '#BDB6A8', colline: '#6E6656', herbe: '#7F876A', marais: '#3D6F8E',
        route: '#7A5530', riviere: '#3D6F8E', cote: '#3D6F8E', village: '#26301F' },
      relief: 'lavis',
      etiquettes: { texte: P.carnet.texte, titre: P.carnet.titre, couleur: '#26301F', halo: '#F8F7F1', eau: '#2E5A75', numero: '#383C42', numeroFond: '#F8F7F1' },
      brouillard: { style: 'papier', couleur: '#F8F7F1', trait: '#B4BCA8', texte: '#56604D' },
      cartouche: { style: 'etiquette', fond: '#FBFCF8', trait: '#26301F', accent: '#A9741B' },
      rose: 'plume', arbre: 'lavis', montagne: 'lavis', route: 'pointilles',
      dessin: { mur: 'crayon', sol: 'lavis', grille: 'papier', numero: 'cercle', bordure: 'aucune', cotes: 'non', marge: 'oui', lavis: '#C9A15F', tresor: '#383C42', dore: '#A9741B' },
      sel: '#3D6F8E',
    },
    nuit: {
      nom: { fr: 'Sous-bois', en: 'Undergrowth' },
      papier: { fond: '#141B16', grain: 'quadrille', grainCouleur: '#3B5A47', grainForce: 0.08 },
      trait: { couleur: '#E2E8DA', mur: 0.12, fin: 0.03, tremble: 0.7, ombre: false },
      hachures: { style: 'peigne', couleur: '#8A9A86', densite: 0.6, bande: 0.6 },
      sols: { salle: '#141B16', couloir: '#141B16', grotte: '#141B16', grain: '#5E6E5A', rocher: '#141B16', eau: '#1A3340', eauTrait: '#8FBCD6', grille: '#26372D', grilleForte: '#36503F' },
      symboles: { couleur: '#E2E8DA', fond: '#141B16', accent: '#F0A0C0', porte: '#E2E8DA', verrou: '#E2BC6A', secret: '#F0A0C0', mj: '#F0A0C0' },
      biomes: { p: '#18201A', f: '#1B251D', h: '#211F19', m: '#202220', w: '#142C38', s: '#18241E', _: '#141B16',
        arbre: '#B9C6AE', arbreFond: '#1F2B22', montagne: '#E2E8DA', montagneOmbre: '#59614F', colline: '#CDBB92', herbe: '#9DAE8A', marais: '#8FBCD6',
        route: '#D9B27A', riviere: '#8FBCD6', cote: '#8FBCD6', village: '#E2E8DA' },
      relief: 'lavis',
      etiquettes: { texte: P.carnet.texte, titre: P.carnet.titre, couleur: '#E2E8DA', halo: '#141B16', eau: '#A6CDE3', numero: '#E2E8DA', numeroFond: '#141B16' },
      brouillard: { style: 'papier', couleur: '#171F19', trait: '#2F3C33', texte: '#B8C3AD' },
      cartouche: { style: 'etiquette', fond: '#1D2720', trait: '#E2E8DA', accent: '#93C26F' },
      rose: 'plume', arbre: 'lavis', montagne: 'lavis', route: 'pointilles',
      dessin: { mur: 'crayon', sol: 'lavis', grille: 'papier', numero: 'cercle', bordure: 'aucune', cotes: 'non', marge: 'oui', lavis: '#5F8A66', tresor: '#E2E8DA', dore: '#E2BC6A' },
      sel: '#93C26F',
    },
  },
  codex: {
    // Manuscrit : mappa mundi et itinéraire ; numéros et noms rubriqués au vermillon, double filet d'or.
    jour: {
      nom: { fr: 'Mappa mundi', en: 'Mappa mundi' },
      papier: { fond: '#EEDFBF', grain: 'velin', grainCouleur: '#7A5A30', grainForce: 0.06 },
      trait: { couleur: '#3A2414', mur: 0.16, fin: 0.035, tremble: 0.5, ombre: false },
      hachures: { style: 'plume', couleur: '#6E4C2C', densite: 0.75, bande: 0.8 },
      sols: { salle: '#F7EDD6', couloir: '#F4E9CF', grotte: '#F2E6CB', grain: '#A0855E', rocher: '#E6D3AE', eau: '#D3DCE8', eauTrait: '#24479A', grille: '#B89A70', grilleForte: '#9C7E55' },
      symboles: { couleur: '#3A2414', fond: '#F7EDD6', accent: '#B0261C', porte: '#3A2414', verrou: '#A87F22', secret: '#B0261C', mj: '#B0261C' },
      biomes: { p: '#E8E4D2', f: '#CFD6B8', h: '#E6D9BC', m: '#DDD5C7', w: '#C9D4EA', s: '#D5DCC9', _: '#ECEAE2',
        arbre: '#2C4A2A', arbreFond: '#A8B98E', montagne: '#231C17', montagneOmbre: '#9C8B70', colline: '#6B5236', herbe: '#6F7B4A', marais: '#24479A',
        route: '#B0261C', riviere: '#24479A', cote: '#24479A', village: '#231C17' },
      relief: 'enluminure',
      etiquettes: { texte: P.codex.texte, titre: P.codex.titre, couleur: '#3A2414', halo: '#EEDFBF', eau: '#24479A', numero: '#B0261C', numeroFond: '#F7EDD6' },
      brouillard: { style: 'parchemin', couleur: '#E9DBBB', trait: '#CDB78E', texte: '#5B4027' },
      cartouche: { style: 'enlumine', fond: '#F7EDD6', trait: '#3A2414', accent: '#A87F22' },
      rose: 'enluminee', arbre: 'boule', montagne: 'enluminure', route: 'trait',
      dessin: { mur: 'plume', sol: 'velin', grille: 'points', numero: 'rubrique', bordure: 'ornee', cotes: 'non', marge: 'non', lavis: '#F7EDD6', tresor: '#3A2414', dore: '#B8862B' },
      sel: '#24479A',
    },
    nuit: {
      nom: { fr: 'Codex pourpre', en: 'Purple codex' },
      papier: { fond: '#211726', grain: 'velin', grainCouleur: '#7A6585', grainForce: 0.07 },
      trait: { couleur: '#EEEAF3', mur: 0.16, fin: 0.035, tremble: 0.5, ombre: false },
      hachures: { style: 'plume', couleur: '#8E7F98', densite: 0.7, bande: 0.8 },
      sols: { salle: '#2D2033', couloir: '#2A1E30', grotte: '#2B2031', grain: '#6C5A76', rocher: '#241A29', eau: '#232B4A', eauTrait: '#A9BCF6', grille: '#6A5675', grilleForte: '#7E6A8A' },
      symboles: { couleur: '#EEEAF3', fond: '#2D2033', accent: '#FF9E90', porte: '#EEEAF3', verrou: '#D8B45C', secret: '#FF9E90', mj: '#FF9E90' },
      biomes: { p: '#271D2B', f: '#21262A', h: '#2C2229', m: '#2B2530', w: '#1F2440', s: '#222630', _: '#211726',
        arbre: '#B5CFA0', arbreFond: '#2F3A33', montagne: '#EEEAF3', montagneOmbre: '#7B6D86', colline: '#D8B45C', herbe: '#A3B486', marais: '#A9BCF6',
        route: '#FF9E90', riviere: '#A9BCF6', cote: '#A9BCF6', village: '#EEEAF3' },
      relief: 'enluminure',
      etiquettes: { texte: P.codex.texte, titre: P.codex.titre, couleur: '#EEEAF3', halo: '#211726', eau: '#B9C8F8', numero: '#FF9E90', numeroFond: '#2D2033' },
      brouillard: { style: 'parchemin', couleur: '#261B2B', trait: '#3C2E43', texte: '#BCB2C6' },
      cartouche: { style: 'enlumine', fond: '#2D2033', trait: '#EEEAF3', accent: '#D8B45C' },
      rose: 'enluminee', arbre: 'boule', montagne: 'enluminure', route: 'trait',
      dessin: { mur: 'plume', sol: 'velin', grille: 'points', numero: 'rubrique', bordure: 'ornee', cotes: 'non', marge: 'non', lavis: '#2D2033', tresor: '#EEEAF3', dore: '#D8B45C' },
      sel: '#D8B45C',
    },
  },
};

const geler = (o) => { if (o && typeof o === 'object') { for (const v of Object.values(o)) geler(v); Object.freeze(o); } return o; };
for (const [id, modes] of Object.entries(E)) for (const [mode, e] of Object.entries(modes)) { e.id = id; e.mode = mode; e.cle = `${id}-${mode}`; }
export const ENCRES = geler(E);

/** Encre d'une apparence et d'un mode ; inconnue → topo ; mode inconnu → jour. */
export function encreDe(apparence, mode) {
  const a = ENCRES[apparence] ? apparence : ENCRE_DEFAUT.apparence;
  const m = mode === 'nuit' ? 'nuit' : 'jour';
  return ENCRES[a][m];
}

/** Lit une valeur d'encre écrite « apparence », « apparence:mode » ou « apparence-mode » (sélecteur provisoire). */
export function lireEncre(txt) {
  const s = String(txt || '').trim().toLowerCase();
  if (!s) return null;
  const m = /^([a-z-]+?)(?:[:/ ]|-(?=(?:jour|nuit)$))(jour|nuit)$/.exec(s);
  const a = m ? m[1] : s, mode = m ? m[2] : null;
  return ENCRES[a] ? { apparence: a, mode } : null;
}

// ------------------------------------------------------------ couleurs : contraste (WCAG 2) et mélange
const hexRgb = (h) => { const s = String(h).replace('#', ''); const v = s.length === 3 ? s.split('').map((c) => c + c).join('') : s; return [0, 2, 4].map((k) => parseInt(v.slice(k, k + 2), 16)); };
const lin = (c) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
/** Luminance relative WCAG d'une couleur hexadécimale. */
export const luminance = (h) => { const [r, g, b] = hexRgb(h); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
/** Rapport de contraste WCAG 2 entre deux couleurs (1 à 21). */
export function contraste(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** Mélange de deux couleurs hexadécimales (t : part de b, 0..1) → hexadécimal. */
export function melange(a, b, t) {
  const A = hexRgb(a), B = hexRgb(b);
  return '#' + A.map((v, k) => Math.round(v + (B[k] - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/**
 * Variables CSS d'une encre pour le SVG de la carte (posées en style sur l'élément <svg> : elles l'emportent sur les
 * couleurs dérivées du thème de styles/cartes.css). Mêmes noms que les règles du rendu (--ct-*), plus ceux de la 4.0.
 */
export function varsEncre(e) {
  const b = e.biomes, s = e.sols, y = e.symboles, l = e.etiquettes;
  const v = {
    paper: e.papier.fond, ink: e.trait.couleur, floor: s.salle, rock: s.rocher, hatch: e.hachures.couleur,
    grid: s.grille, water: s.eau, wave: s.eauTrait, fog: e.brouillard.couleur, fogline: e.brouillard.trait,
    road: b.route, gm: y.mj, sel: e.sel,
    't-p': b.p, 't-f': b.f, 't-h': b.h, 't-m': b.m, 't-w': b.w, 't-s': b.s,
    'g-p': b.herbe, 'g-f': b.arbre, 'g-h': b.colline, 'g-m': b.montagne, 'g-w': b.riviere, 'g-s': b.marais,
    // 4.0 (cartes-v4)
    corridor: s.couloir, cave: s.grotte, grain: s.grain, gridb: s.grilleForte, paperg: e.papier.grainCouleur,
    sym: y.couleur, symbg: y.fond, accent: y.accent, door: y.porte, lock: y.verrou, secret: y.secret,
    label: l.couleur, halo: l.halo, wlabel: l.eau, num: l.numero, numbg: l.numeroFond,
    tree: b.arbre, treebg: b.arbreFond, mount: b.montagne, mountsh: b.montagneOmbre, river: b.riviere, coast: b.cote, village: b.village,
    fogtx: e.brouillard.texte, cart: e.cartouche.fond, cartline: e.cartouche.trait, cartacc: e.cartouche.accent,
    // 4.0 (cartes-v4-2) : lavis des salles, craie du trésor, or (une seule chose)
    wash: e.dessin.lavis, treasure: e.dessin.tresor, gold: e.dessin.dore,
  };
  return Object.entries(v).map(([k, c]) => `--ct-${k}:${c}`).join(';') + `;--ct-font:${l.texte.replace(/"/g, "'")};--ct-font-title:${l.titre.replace(/"/g, "'")}`;
}

/** Noms des variables de couleur de varsEncre (pour la vérification des tests et l'export). */
export const VARS_ENCRE = Object.freeze(['paper', 'ink', 'floor', 'rock', 'hatch', 'grid', 'water', 'wave', 'fog', 'fogline', 'road', 'gm', 'sel',
  't-p', 't-f', 't-h', 't-m', 't-w', 't-s', 'g-p', 'g-f', 'g-h', 'g-m', 'g-w', 'g-s', 'corridor', 'cave', 'grain', 'gridb', 'paperg',
  'sym', 'symbg', 'accent', 'door', 'lock', 'secret', 'label', 'halo', 'wlabel', 'num', 'numbg', 'tree', 'treebg', 'mount', 'mountsh',
  'river', 'coast', 'village', 'fogtx', 'cart', 'cartline', 'cartacc', 'wash', 'treasure', 'gold']);

/** Toutes les encres, à plat : [{ apparence, mode, encre }]. */
export const toutesEncres = () => APPARENCES_ENCRE.flatMap((a) => MODES_ENCRE.map((m) => ({ apparence: a, mode: m, encre: ENCRES[a][m] })));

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
  grain: ['neige', 'fibres', 'ardoise', 'bois', 'aquarelle', 'velin'],
  hachures: ['courbes', 'dyson', 'craie', 'lavis', 'plume'],
  relief: ['imhof', 'lehmann', 'craie', 'lavis', 'taupinieres'],
  brouillard: ['non-leve', 'hachures', 'ardoise', 'papier', 'parchemin'],
  cartouche: ['balise', 'grave', 'ardoise', 'etiquette', 'enlumine'],
  rose: ['boussole', 'gravee', 'craie', 'plume', 'enluminee'],
  arbre: ['points', 'gravure', 'craie', 'lavis', 'boule'],
  montagne: ['ombree', 'hachures', 'craie', 'lavis', 'taupiniere'],
  route: ['balisage', 'double', 'craie', 'pointilles', 'trait'],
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
      trait: { couleur: '#1C2731', mur: 0.17, fin: 0.035, tremble: 0, ombre: false },
      hachures: { style: 'courbes', couleur: '#7D8C99', densite: 0.7, bande: 0.9 },
      sols: { salle: '#FFFFFF', couloir: '#FFFFFF', grotte: '#F7F5EF', grain: '#B9B2A2', rocher: '#E4E9ED', eau: '#CFE5F0', eauTrait: '#2A6F90', grille: '#C7D2DA', grilleForte: '#9FB0BD' },
      symboles: { couleur: '#1C2731', fond: '#FFFFFF', accent: '#C8102E', porte: '#1C2731', verrou: '#C8102E', secret: '#C8102E', mj: '#C8102E' },
      biomes: { p: '#E6EBD3', f: '#C9DDB4', h: '#ECE2C6', m: '#E1DCD3', w: '#B9DCEC', s: '#D3E3D5', _: '#F3F6F8',
        arbre: '#3F7A31', arbreFond: '#B5D29C', montagne: '#5B5148', montagneOmbre: '#9C9287', colline: '#8A7550', herbe: '#8AA25A', marais: '#2A6F90',
        route: '#C8102E', riviere: '#2A6F90', cote: '#2A6F90', village: '#1C2731' },
      relief: 'imhof',
      etiquettes: { texte: P.topo.texte, titre: P.topo.titre, couleur: '#1C2731', halo: '#F3F6F8', eau: '#1F5A78', numero: '#C8102E', numeroFond: '#FFFFFF' },
      brouillard: { style: 'non-leve', couleur: '#F3F6F8', trait: '#AFBCC7', texte: '#52606C' },
      cartouche: { style: 'balise', fond: '#FFFFFF', trait: '#1C2731', accent: '#C8102E' },
      rose: 'boussole', arbre: 'points', montagne: 'ombree', route: 'balisage',
      sel: '#2A6F90',
    },
    nuit: {
      nom: { fr: 'Bivouac', en: 'Bivouac' },
      papier: { fond: '#0E1620', grain: 'neige', grainCouleur: '#3A5266', grainForce: 0.08 },
      trait: { couleur: '#E4ECF1', mur: 0.16, fin: 0.035, tremble: 0, ombre: false },
      hachures: { style: 'courbes', couleur: '#5E7A90', densite: 0.7, bande: 0.9 },
      sols: { salle: '#1B2937', couloir: '#1B2937', grotte: '#1E2A33', grain: '#4C6070', rocher: '#121D28', eau: '#173E55', eauTrait: '#7CC3E0', grille: '#2C3F51', grilleForte: '#3E566B' },
      symboles: { couleur: '#E4ECF1', fond: '#1B2937', accent: '#FF8A95', porte: '#E4ECF1', verrou: '#FF8A95', secret: '#FFA3A5', mj: '#FFA3A5' },
      biomes: { p: '#1D2B28', f: '#18301F', h: '#2B2A22', m: '#2C3036', w: '#123349', s: '#1A2E2C', _: '#0E1620',
        arbre: '#93C68A', arbreFond: '#22402B', montagne: '#D9DEE2', montagneOmbre: '#5F6B75', colline: '#C7B48E', herbe: '#7F9C6A', marais: '#7CC3E0',
        route: '#FF8A95', riviere: '#7CC3E0', cote: '#7CC3E0', village: '#E4ECF1' },
      relief: 'imhof',
      etiquettes: { texte: P.topo.texte, titre: P.topo.titre, couleur: '#E4ECF1', halo: '#0E1620', eau: '#9ED3EA', numero: '#FFA3A5', numeroFond: '#1B2937' },
      brouillard: { style: 'non-leve', couleur: '#0E1620', trait: '#33495C', texte: '#ABBAC5' },
      cartouche: { style: 'balise', fond: '#16222E', trait: '#E4ECF1', accent: '#FF6B7A' },
      rose: 'boussole', arbre: 'points', montagne: 'ombree', route: 'balisage',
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
      sols: { salle: '#FFFFFF', couloir: '#FFFFFF', grotte: '#FFFFFF', grain: '#55554F', rocher: '#FAFAF7', eau: '#FFFFFF', eauTrait: '#22408C', grille: '#C9C9C2', grilleForte: '#8E8E86' },
      symboles: { couleur: '#151515', fond: '#FFFFFF', accent: '#A3161F', porte: '#151515', verrou: '#151515', secret: '#A3161F', mj: '#A3161F' },
      biomes: { p: '#FAFAF7', f: '#F1F1EC', h: '#F6F6F2', m: '#F3F3EE', w: '#EEF1F8', s: '#F3F5F2', _: '#FAFAF7',
        arbre: '#151515', arbreFond: '#FAFAF7', montagne: '#151515', montagneOmbre: '#55554F', colline: '#151515', herbe: '#55554F', marais: '#22408C',
        route: '#151515', riviere: '#22408C', cote: '#22408C', village: '#151515' },
      relief: 'lehmann',
      etiquettes: { texte: P.tailleDouce.texte, titre: P.tailleDouce.titre, couleur: '#151515', halo: '#FAFAF7', eau: '#22408C', numero: '#151515', numeroFond: '#FFFFFF' },
      brouillard: { style: 'hachures', couleur: '#FAFAF7', trait: '#55554F', texte: '#55554F' },
      cartouche: { style: 'grave', fond: '#FAFAF7', trait: '#151515', accent: '#A3161F' },
      rose: 'gravee', arbre: 'gravure', montagne: 'hachures', route: 'double',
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
      sel: '#A9BEF8',
    },
  },
  enseigne: {
    // Taverne : craie sur ardoise (nuit d'auberge) ; de jour, fusain sur planche de chêne blond.
    jour: {
      nom: { fr: 'Fusain sur chêne', en: 'Charcoal on oak' },
      papier: { fond: '#E4D3AE', grain: 'bois', grainCouleur: '#8A6A3C', grainForce: 0.08 },
      trait: { couleur: '#2A211A', mur: 0.19, fin: 0.04, tremble: 1, ombre: false },
      hachures: { style: 'craie', couleur: '#5A4632', densite: 0.75, bande: 0.85 },
      sols: { salle: '#F1E6CC', couloir: '#ECDFC1', grotte: '#EADCBC', grain: '#9C8562', rocher: '#E4D3AE', eau: '#C9DCE0', eauTrait: '#2D5D74', grille: '#CDB98F', grilleForte: '#A89066' },
      symboles: { couleur: '#2A211A', fond: '#F1E6CC', accent: '#A63A16', porte: '#2A211A', verrou: '#7E5C12', secret: '#A63A16', mj: '#A63A16' },
      biomes: { p: '#E7D9AE', f: '#C7CC98', h: '#E3C895', m: '#D4C3A6', w: '#B9D0D2', s: '#CCD2A8', _: '#E4D3AE',
        arbre: '#33402A', arbreFond: '#A9B37C', montagne: '#3A2E24', montagneOmbre: '#8D7656', colline: '#6B5030', herbe: '#6F7A3E', marais: '#2D5D74',
        route: '#6B4A28', riviere: '#2D5D74', cote: '#2D5D74', village: '#2A211A' },
      relief: 'craie',
      etiquettes: { texte: P.enseigne.texte, titre: P.enseigne.titre, couleur: '#2A211A', halo: '#F1E6CC', eau: '#1F4B60', numero: '#2A211A', numeroFond: '#F1E6CC' },
      brouillard: { style: 'ardoise', couleur: '#D6C399', trait: '#B39A6A', texte: '#4A3A2A' },
      cartouche: { style: 'ardoise', fond: '#3A2A1F', trait: '#F1E7D3', accent: '#D9B055' },
      rose: 'craie', arbre: 'craie', montagne: 'craie', route: 'craie',
      sel: '#7E5C12',
    },
    nuit: {
      nom: { fr: 'Craie sur ardoise', en: 'Chalk on slate' },
      papier: { fond: '#263036', grain: 'ardoise', grainCouleur: '#9AA6AC', grainForce: 0.09 },
      trait: { couleur: '#F1EEE6', mur: 0.15, fin: 0.04, tremble: 1.2, ombre: false },
      hachures: { style: 'craie', couleur: '#AEB8BC', densite: 0.7, bande: 0.8 },
      sols: { salle: '#2F3B42', couloir: '#2C383F', grotte: '#2E3940', grain: '#7D8A90', rocher: '#263036', eau: '#2D4655', eauTrait: '#9CC9E8', grille: '#3E4C54', grilleForte: '#56656D' },
      symboles: { couleur: '#F1EEE6', fond: '#2F3B42', accent: '#F4A6B8', porte: '#F2D16B', verrou: '#F2D16B', secret: '#F4A6B8', mj: '#F4A6B8' },
      biomes: { p: '#2C383A', f: '#28393A', h: '#343737', m: '#363B3F', w: '#26404D', s: '#2A3A3D', _: '#263036',
        arbre: '#B8DBA8', arbreFond: '#2D4040', montagne: '#F1EEE6', montagneOmbre: '#8C979C', colline: '#E8D6A8', herbe: '#A9C478', marais: '#9CC9E8',
        route: '#F2D16B', riviere: '#9CC9E8', cote: '#9CC9E8', village: '#F1EEE6' },
      relief: 'craie',
      etiquettes: { texte: P.enseigne.texte, titre: P.enseigne.titre, couleur: '#F1EEE6', halo: '#263036', eau: '#A8D2EE', numero: '#F2D16B', numeroFond: '#263036' },
      brouillard: { style: 'ardoise', couleur: '#2A3439', trait: '#46545B', texte: '#CDBDA2' },
      cartouche: { style: 'ardoise', fond: '#33251B', trait: '#F1E7D3', accent: '#D9B055' },
      rose: 'craie', arbre: 'craie', montagne: 'craie', route: 'craie',
      sel: '#F2D16B',
    },
  },
  carnet: {
    // Carnet de rôdeur : encre et lavis d'aquarelle ; donjons relevés au crayon sur papier quadrillé.
    jour: {
      nom: { fr: 'Encre et lavis', en: 'Ink & wash' },
      papier: { fond: '#F1F3EC', grain: 'aquarelle', grainCouleur: '#8E9A80', grainForce: 0.06 },
      trait: { couleur: '#26301F', mur: 0.15, fin: 0.035, tremble: 0.7, ombre: false },
      hachures: { style: 'lavis', couleur: '#6F7D63', densite: 0.6, bande: 0.75 },
      sols: { salle: '#FBFCF8', couloir: '#F7F9F1', grotte: '#EEF0E4', grain: '#A3A58C', rocher: '#E2E7DA', eau: '#CFE0E8', eauTrait: '#3D6F8E', grille: '#CCDCE0', grilleForte: '#9DB8C0' },
      symboles: { couleur: '#26301F', fond: '#FBFCF8', accent: '#9C2F57', porte: '#26301F', verrou: '#A9741B', secret: '#9C2F57', mj: '#9C2F57' },
      biomes: { p: '#E6EACB', f: '#BFD3A8', h: '#E8DCBC', m: '#DCD6CB', w: '#C3D9E4', s: '#CFDCC6', _: '#F1F3EC',
        arbre: '#2F4A26', arbreFond: '#9FBF86', montagne: '#3A3A2E', montagneOmbre: '#A79F8E', colline: '#7A6540', herbe: '#7C8C4E', marais: '#3D6F8E',
        route: '#7A5530', riviere: '#3D6F8E', cote: '#3D6F8E', village: '#26301F' },
      relief: 'lavis',
      etiquettes: { texte: P.carnet.texte, titre: P.carnet.titre, couleur: '#26301F', halo: '#F1F3EC', eau: '#2E5A75', numero: '#9C2F57', numeroFond: '#FBFCF8' },
      brouillard: { style: 'papier', couleur: '#F1F3EC', trait: '#B4BCA8', texte: '#56604D' },
      cartouche: { style: 'etiquette', fond: '#FBFCF8', trait: '#26301F', accent: '#A9741B' },
      rose: 'plume', arbre: 'lavis', montagne: 'lavis', route: 'pointilles',
      sel: '#3D6F8E',
    },
    nuit: {
      nom: { fr: 'Sous-bois', en: 'Undergrowth' },
      papier: { fond: '#141B16', grain: 'aquarelle', grainCouleur: '#53624F', grainForce: 0.08 },
      trait: { couleur: '#E2E8DA', mur: 0.14, fin: 0.035, tremble: 0.7, ombre: false },
      hachures: { style: 'lavis', couleur: '#5C6E58', densite: 0.6, bande: 0.75 },
      sols: { salle: '#1F2922', couloir: '#1D2720', grotte: '#202821', grain: '#5E6E5A', rocher: '#18201A', eau: '#1A3340', eauTrait: '#8FBCD6', grille: '#2B3A33', grilleForte: '#3F5247' },
      symboles: { couleur: '#E2E8DA', fond: '#1F2922', accent: '#F0A0C0', porte: '#E2E8DA', verrou: '#E2BC6A', secret: '#F0A0C0', mj: '#F0A0C0' },
      biomes: { p: '#1E2A20', f: '#18301F', h: '#2A2A1F', m: '#2A2C28', w: '#142C38', s: '#1A2C25', _: '#141B16',
        arbre: '#93C26F', arbreFond: '#244A2A', montagne: '#E2E8DA', montagneOmbre: '#6D7766', colline: '#D2BC8A', herbe: '#93C26F', marais: '#8FBCD6',
        route: '#D9B27A', riviere: '#8FBCD6', cote: '#8FBCD6', village: '#E2E8DA' },
      relief: 'lavis',
      etiquettes: { texte: P.carnet.texte, titre: P.carnet.titre, couleur: '#E2E8DA', halo: '#141B16', eau: '#A6CDE3', numero: '#F0A0C0', numeroFond: '#1F2922' },
      brouillard: { style: 'papier', couleur: '#171F19', trait: '#2F3C33', texte: '#B8C3AD' },
      cartouche: { style: 'etiquette', fond: '#1D2720', trait: '#E2E8DA', accent: '#93C26F' },
      rose: 'plume', arbre: 'lavis', montagne: 'lavis', route: 'pointilles',
      sel: '#93C26F',
    },
  },
  codex: {
    // Manuscrit : mappa mundi et itinéraire ; numéros et noms rubriqués au vermillon, double filet d'or.
    jour: {
      nom: { fr: 'Mappa mundi', en: 'Mappa mundi' },
      papier: { fond: '#ECEAE2', grain: 'velin', grainCouleur: '#8C7A5E', grainForce: 0.06 },
      trait: { couleur: '#231C17', mur: 0.18, fin: 0.035, tremble: 0.5, ombre: false },
      hachures: { style: 'plume', couleur: '#5B5047', densite: 0.75, bande: 0.8 },
      sols: { salle: '#F6F5F0', couloir: '#F3F1EA', grotte: '#EFEBE0', grain: '#A0927A', rocher: '#E4E0D4', eau: '#D2DCEE', eauTrait: '#24479A', grille: '#D6D1C4', grilleForte: '#B3AA98' },
      symboles: { couleur: '#231C17', fond: '#F6F5F0', accent: '#B0261C', porte: '#231C17', verrou: '#A87F22', secret: '#B0261C', mj: '#B0261C' },
      biomes: { p: '#E8E4D2', f: '#CFD6B8', h: '#E6D9BC', m: '#DDD5C7', w: '#C9D4EA', s: '#D5DCC9', _: '#ECEAE2',
        arbre: '#2C4A2A', arbreFond: '#A8B98E', montagne: '#231C17', montagneOmbre: '#9C8B70', colline: '#6B5236', herbe: '#6F7B4A', marais: '#24479A',
        route: '#B0261C', riviere: '#24479A', cote: '#24479A', village: '#231C17' },
      relief: 'taupinieres',
      etiquettes: { texte: P.codex.texte, titre: P.codex.titre, couleur: '#231C17', halo: '#ECEAE2', eau: '#24479A', numero: '#B0261C', numeroFond: '#F6F5F0' },
      brouillard: { style: 'parchemin', couleur: '#E6E2D6', trait: '#CFC7B6', texte: '#5B5047' },
      cartouche: { style: 'enlumine', fond: '#F6F5F0', trait: '#231C17', accent: '#A87F22' },
      rose: 'enluminee', arbre: 'boule', montagne: 'taupiniere', route: 'trait',
      sel: '#24479A',
    },
    nuit: {
      nom: { fr: 'Codex pourpre', en: 'Purple codex' },
      papier: { fond: '#211726', grain: 'velin', grainCouleur: '#7A6585', grainForce: 0.07 },
      trait: { couleur: '#EEEAF3', mur: 0.17, fin: 0.035, tremble: 0.5, ombre: false },
      hachures: { style: 'plume', couleur: '#8E7F98', densite: 0.7, bande: 0.8 },
      sols: { salle: '#2D2033', couloir: '#2A1E30', grotte: '#2B2031', grain: '#6C5A76', rocher: '#241A29', eau: '#232B4A', eauTrait: '#A9BCF6', grille: '#3D2F44', grilleForte: '#55445E' },
      symboles: { couleur: '#EEEAF3', fond: '#2D2033', accent: '#FF9E90', porte: '#EEEAF3', verrou: '#D8B45C', secret: '#FF9E90', mj: '#FF9E90' },
      biomes: { p: '#271D2B', f: '#21262A', h: '#2C2229', m: '#2B2530', w: '#1F2440', s: '#222630', _: '#211726',
        arbre: '#B5CFA0', arbreFond: '#2F3A33', montagne: '#EEEAF3', montagneOmbre: '#7B6D86', colline: '#D8B45C', herbe: '#A3B486', marais: '#A9BCF6',
        route: '#FF9E90', riviere: '#A9BCF6', cote: '#A9BCF6', village: '#EEEAF3' },
      relief: 'taupinieres',
      etiquettes: { texte: P.codex.texte, titre: P.codex.titre, couleur: '#EEEAF3', halo: '#211726', eau: '#B9C8F8', numero: '#FF9E90', numeroFond: '#2D2033' },
      brouillard: { style: 'parchemin', couleur: '#261B2B', trait: '#3C2E43', texte: '#BCB2C6' },
      cartouche: { style: 'enlumine', fond: '#2D2033', trait: '#EEEAF3', accent: '#D8B45C' },
      rose: 'enluminee', arbre: 'boule', montagne: 'taupiniere', route: 'trait',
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
  };
  return Object.entries(v).map(([k, c]) => `--ct-${k}:${c}`).join(';') + `;--ct-font:${l.texte.replace(/"/g, "'")};--ct-font-title:${l.titre.replace(/"/g, "'")}`;
}

/** Noms des variables de couleur de varsEncre (pour la vérification des tests et l'export). */
export const VARS_ENCRE = Object.freeze(['paper', 'ink', 'floor', 'rock', 'hatch', 'grid', 'water', 'wave', 'fog', 'fogline', 'road', 'gm', 'sel',
  't-p', 't-f', 't-h', 't-m', 't-w', 't-s', 'g-p', 'g-f', 'g-h', 'g-m', 'g-w', 'g-s', 'corridor', 'cave', 'grain', 'gridb', 'paperg',
  'sym', 'symbg', 'accent', 'door', 'lock', 'secret', 'label', 'halo', 'wlabel', 'num', 'numbg', 'tree', 'treebg', 'mount', 'mountsh',
  'river', 'coast', 'village', 'fogtx', 'cart', 'cartline', 'cartacc']);

/** Toutes les encres, à plat : [{ apparence, mode, encre }]. */
export const toutesEncres = () => APPARENCES_ENCRE.flatMap((a) => MODES_ENCRE.map((m) => ({ apparence: a, mode: m, encre: ENCRES[a][m] })));

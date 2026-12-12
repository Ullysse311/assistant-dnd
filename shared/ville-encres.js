/* 4.0 (chantier lieux-ville) : couleurs et manières des CARTES DE VILLE pour chaque encre (shared/encres.js : une par
   apparence et par mode). Ce qui manque à l'encre commune pour une ville vue d'en haut : toits (clair, ombré, faîtage),
   toits nobles (temple, château), pavé des rues et des places, enceinte, champs (blé, pré, vigne, verger, potager),
   ombre portée. Chaque encre a sa manière (toit) : aplats et ombres (topo), hachures gravées (taille-douce), bois et
   cuivre (enseigne), lavis d'aquarelle (carnet), enluminure discrète (codex). La nuit est pensée pour la nuit (toits
   clairs sur papier sombre, jamais une inversion). Logique pure : testée par test/shared/ville.test.js (complètes,
   contrastes). Le reste (trait, papier, eau, arbres, étiquettes) vient de l'encre commune. */
import { ENCRES } from './encres.js';

/** Manières de toit reconnues par le dessin (web/src/views/_carte-ville-dessin.js). */
export const MANIERES_TOIT = Object.freeze(['aplat', 'hachure', 'bois', 'lavis', 'enlumine']);

const V = {
  topo: {
    // relevé suisse : toits en aplat de tuile grise, ombre portée nette au sud-est, rues blanches cernées, grandes rues jaunes
    jour: { toit: 'aplat', toitClair: '#D9C7B5', toitOmbre: '#B59C86', faitage: '#6E5646', toitTrait: '#4A3A30', noble: '#C9A27E', nobleTrait: '#4A3A30',
      rue: '#FFFFFF', rueGrande: '#F7E3A3', rueBord: '#8A96A1', route: '#FFFFFF', routeBord: '#C8102E', place: '#FFFFFF', sol: '#EEF1EF',
      mur: '#A79E93', murTrait: '#2B2622', ombre: '#111A22', ombreForce: 0.26,
      ble: '#EADBA0', pre: '#D3E2B4', vigne: '#D9D7B0', verger: '#C9DDB4', potager: '#DCE3C0', champTrait: '#8AA25A', sillon: '#B9A35E' },
    nuit: { toit: 'aplat', toitClair: '#7C8FA3', toitOmbre: '#5A6C80', faitage: '#C5D3DF', toitTrait: '#C5D3DF', noble: '#A08A6A', nobleTrait: '#E4ECF1',
      rue: '#22344A', rueGrande: '#4A4330', rueBord: '#56708A', route: '#22344A', routeBord: '#FF8A95', place: '#22344A', sol: '#121D29',
      mur: '#6E7B88', murTrait: '#E4ECF1', ombre: '#000000', ombreForce: 0.45,
      ble: '#3A3A26', pre: '#1F3328', vigne: '#33322A', verger: '#1C3424', potager: '#26332A', champTrait: '#7F9C6A', sillon: '#7E7A52' },
  },
  'taille-douce': {
    // gravure : toits blancs cernés au burin, versants à l'ombre hachurés sur un gris de plomb (lisible en vignette), aucune couleur
    jour: { toit: 'hachure', toitClair: '#FFFFFF', toitOmbre: '#E0DFD8', faitage: '#151515', toitTrait: '#151515', noble: '#FFFFFF', nobleTrait: '#151515',
      rue: '#FAFAF7', rueGrande: '#FAFAF7', rueBord: '#55554F', route: '#FAFAF7', routeBord: '#151515', place: '#FAFAF7', sol: '#FAFAF7',
      mur: '#FFFFFF', murTrait: '#151515', ombre: '#151515', ombreForce: 0,
      ble: '#FAFAF7', pre: '#FAFAF7', vigne: '#FAFAF7', verger: '#FAFAF7', potager: '#FAFAF7', champTrait: '#55554F', sillon: '#55554F' },
    nuit: { toit: 'hachure', toitClair: '#2E2A25', toitOmbre: '#211E1A', faitage: '#EAE6DD', toitTrait: '#EAE6DD', noble: '#2A2622', nobleTrait: '#EAE6DD',
      rue: '#161412', rueGrande: '#161412', rueBord: '#8F897E', route: '#161412', routeBord: '#EAE6DD', place: '#161412', sol: '#161412',
      mur: '#2A2622', murTrait: '#EAE6DD', ombre: '#000000', ombreForce: 0,
      ble: '#161412', pre: '#161412', vigne: '#161412', verger: '#161412', potager: '#161412', champTrait: '#8F897E', sillon: '#8F897E' },
  },
  enseigne: {
    // enseigne de taverne : toits de bois brûlé et de cuivre sur la planche de chêne ; de nuit, craie et cuivre sur l'ardoise
    jour: { toit: 'bois', toitClair: '#A8683A', toitOmbre: '#7E4A27', faitage: '#2A1C12', toitTrait: '#1F1915', noble: '#B87333', nobleTrait: '#1F1915',
      rue: '#EBD3AA', rueGrande: '#F2DDB4', rueBord: '#6E4A26', route: '#E6CDA2', routeBord: '#6B4A28', place: '#F0DAB0', sol: '#E2C695',
      mur: '#8C7356', murTrait: '#1F1915', ombre: '#3A2414', ombreForce: 0.22,
      ble: '#E4C77E', pre: '#C7CC98', vigne: '#C9B98A', verger: '#B7C28C', potager: '#CFC79A', champTrait: '#6F7A3E', sillon: '#8C6A44' },
    nuit: { toit: 'bois', toitClair: '#4A5654', toitOmbre: '#38423F', faitage: '#F3F1EA', toitTrait: '#F3F1EA', noble: '#6E5032', nobleTrait: '#F2D16B',
      rue: '#2E3836', rueGrande: '#3A4240', rueBord: '#8E9A97', route: '#2C3634', routeBord: '#F2D16B', place: '#323C3A', sol: '#29322F',
      mur: '#56625F', murTrait: '#F3F1EA', ombre: '#000000', ombreForce: 0.3,
      ble: '#3E4234', pre: '#2C3B38', vigne: '#3A3B36', verger: '#2D403C', potager: '#333F38', champTrait: '#A9C478', sillon: '#8E9A97' },
  },
  carnet: {
    // carnet de rôdeur : lavis gris-bleu d'ardoise posé au pinceau (le temple en terre cuite), trait de crayon qui
    // déborde, rues laissées au papier
    jour: { toit: 'lavis', toitClair: '#B4C1CE', toitOmbre: '#93A3B4', faitage: '#4C5866', toitTrait: '#383C42', noble: '#DCA27C', nobleTrait: '#383C42',
      rue: '#F8F7F1', rueGrande: '#F8F7F1', rueBord: '#7E848C', route: '#F8F7F1', routeBord: '#7A5530', place: '#F8F7F1', sol: '#F3F1E7',
      mur: '#C9C2B4', murTrait: '#383C42', ombre: '#5D636B', ombreForce: 0.16,
      ble: '#EEDFA9', pre: '#DCE8C7', vigne: '#E3DDBE', verger: '#D3E2C0', potager: '#E2E8CC', champTrait: '#7F876A', sillon: '#B5A774' },
    nuit: { toit: 'lavis', toitClair: '#5E6E7A', toitOmbre: '#4A5864', faitage: '#E2E8DA', toitTrait: '#E2E8DA', noble: '#8A6A52', nobleTrait: '#E2E8DA',
      rue: '#1A231C', rueGrande: '#1E2920', rueBord: '#6F7E6A', route: '#1A231C', routeBord: '#D9B27A', place: '#1A231C', sol: '#161E18',
      mur: '#4E5A4E', murTrait: '#E2E8DA', ombre: '#000000', ombreForce: 0.3,
      ble: '#2E2E1F', pre: '#1E2C21', vigne: '#2A2A22', verger: '#1E3022', potager: '#232E24', champTrait: '#9DAE8A', sillon: '#6E6A4A' },
  },
  codex: {
    // manuscrit : toits d'ocre rouge cernés à la plume brune, temple et château rubriqués, filet d'or discret
    jour: { toit: 'enlumine', toitClair: '#CF9468', toitOmbre: '#AE714A', faitage: '#3A2414', toitTrait: '#3A2414', noble: '#B0261C', nobleTrait: '#B8862B',
      rue: '#F4E9CF', rueGrande: '#F7EDD6', rueBord: '#9C7E55', route: '#F2E6CB', routeBord: '#B0261C', place: '#F7EDD6', sol: '#EADAB6',
      mur: '#C7B48E', murTrait: '#3A2414', ombre: '#6E4C2C', ombreForce: 0.18,
      ble: '#E9D48F', pre: '#CFD6B8', vigne: '#D9C9A0', verger: '#C5D1A8', potager: '#D8DAB5', champTrait: '#6F7B4A', sillon: '#A0855E' },
    nuit: { toit: 'enlumine', toitClair: '#7E5A6A', toitOmbre: '#624553', faitage: '#EEEAF3', toitTrait: '#EEEAF3', noble: '#9A3B36', nobleTrait: '#D8B45C',
      rue: '#2D2033', rueGrande: '#33253A', rueBord: '#7E6A8A', route: '#2A1E30', routeBord: '#FF9E90', place: '#2F2235', sol: '#251A2A',
      mur: '#5E4E68', murTrait: '#EEEAF3', ombre: '#000000', ombreForce: 0.35,
      ble: '#3A3024', pre: '#26302A', vigne: '#352B2E', verger: '#24302A', potager: '#2C2E2C', champTrait: '#A3B486', sillon: '#7B6D86' },
  },
};

const geler = (o) => { if (o && typeof o === 'object') { for (const x of Object.values(o)) geler(x); Object.freeze(o); } return o; };
export const ENCRES_VILLE = geler(V);

/** Encre de ville d'une encre commune (objet de shared/encres.js) ; inconnue → topo de jour. */
export function encreVille(e) {
  const a = V[e?.id] ? e.id : 'topo';
  return V[a][e?.mode === 'nuit' ? 'nuit' : 'jour'];
}

/** Noms des variables CSS (--vl-*) posées sur le SVG d'une ville. */
export const VARS_VILLE = Object.freeze(['toit', 'toit-o', 'faite', 'toit-t', 'noble', 'noble-t', 'rue', 'rue-g', 'rue-b', 'route', 'route-b', 'place', 'sol', 'mur', 'mur-t', 'ombre',
  'ble', 'pre', 'vigne', 'verger', 'potager', 'champ-t', 'sillon']);

/** Variables CSS d'une ville pour une encre commune (ajoutées à celles de varsEncre sur l'élément <svg>). */
export function varsVille(e) {
  const v = encreVille(e);
  const c = [v.toitClair, v.toitOmbre, v.faitage, v.toitTrait, v.noble, v.nobleTrait, v.rue, v.rueGrande, v.rueBord, v.route, v.routeBord, v.place, v.sol, v.mur, v.murTrait, v.ombre,
    v.ble, v.pre, v.vigne, v.verger, v.potager, v.champTrait, v.sillon];
  return VARS_VILLE.map((k, i) => `--vl-${k}:${c[i]}`).join(';') + `;--vl-ombre-f:${v.ombreForce}`;
}

/** Toutes les encres de ville, à plat (tests). */
export const toutesEncresVille = () => Object.entries(V).flatMap(([a, ms]) => Object.entries(ms).map(([m, v]) => ({ apparence: a, mode: m, v, e: ENCRES[a][m] })));

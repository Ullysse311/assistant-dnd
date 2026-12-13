// 4.0.2 : échelle d'une carte, une seule source pour l'échelle dessinée dans la carte (views/_carte-habillage.js) et
// pour la règle de mesure du plateau (views/_carte-board.js). Région : milles par case (réglage de la carte de région,
// sinon 6 ; une carte du monde, dix fois plus) et jours de marche au rythme normal. Ailleurs : pieds par case (réglage
// du plateau ; sans plateau, 10 pieds sur une ville et 5 ailleurs). Avant la 4.0.2, la règle d'une région comptait
// 5 pieds par case (« 2 hex. · 3 m ») sous une échelle de « 5 cases (45 km) ».
import { palOf } from './mapdata.js';
import { REGION_DEFAULTS } from './region.js';
import { ftOf, ftDefautCarte } from './board.js';
import { PACES } from './travel.js';

/** Kilomètres par mille (conversion des textes français du SRD). */
export const KM_PAR_MILLE = 1.5;
/** Milles parcourus en une journée au rythme normal (SRD 5.2.1, Travel Pace). */
export const MILLES_PAR_JOUR = PACES.normal.milesPerDay;

/** Carte de région (palette des terrains) : l'échelle se compte en milles et en jours de marche. */
export const estRegion = (m) => palOf(m) === 'terrain';
/** Plan de ville (4.0, lieux-ville) : une case vaut 10 pieds (3 m). */
export const estVille = (m) => !!(m && m.ville && m.kind === 'square');
export { ftDefautCarte };

/** Milles par case d'une région : réglage de la carte de région (sur une carte du monde, seulement si elle est activée). */
export function millesParCase(m, region = null) {
  const monde = m?.gen?.type === 'world';
  const reg = Number(region?.miles);
  if (reg > 0 && (!monde || region.on)) return reg;
  return REGION_DEFAULTS.miles * (monde ? 10 : 1);
}

/** Pieds par case d'une carte de jeu : réglage du plateau, sinon celui du genre de la carte. */
export const piedsParCase = (m, board = null) => ftOf(board, estVille(m) ? 10 : 5);

/** Échelle d'une case : { milles } sur une région, { ft } ailleurs. */
export function echelleCase(m, { region = null, board = null } = {}) {
  return estRegion(m) ? { milles: millesParCase(m, region) } : { ft: piedsParCase(m, board) };
}

const r1 = (v) => Math.round(v * 10) / 10;
/**
 * Distance de n cases à l'échelle e : { n, mi, km, jours } sur une région, { n, ft, m } ailleurs (mètres : 1,5 par
 * tranche de 5 pieds, arrondis au dixième).
 */
export function distanceCases(n, e) {
  if (e && e.milles) {
    const mi = n * e.milles;
    return { n, mi: r1(mi), km: r1(mi * KM_PAR_MILLE), jours: r1(mi / MILLES_PAR_JOUR) };
  }
  const ft = n * (e?.ft || 5);
  return { n, ft, m: r1(ft * 0.3) };
}

/** Singulier de « jour » : jusqu’à 1 en français (« 0,5 jour »), seulement 1 en anglais (« 0.5 days », « 1 day »). */
export const joursAuSingulier = (j, lang) => (lang === 'en' ? j === 1 : j <= 1);

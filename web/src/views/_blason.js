/* Blasons procéduraux des PNJ, lieux et factions (3.1, lot 5, chantier fiche-sac-sorts, VP3). Une page du wiki sans
   image reçoit des armoiries tirées de son identifiant : toujours les mêmes pour la même page, différentes d'une page à
   l'autre, et qui respectent la règle des émaux (jamais de métal sur métal ni de couleur sur couleur : tinctureClash).
   Une image posée sur la page les remplace. Dessin : les formes d'écu, partitions et meubles originaux de _mj-arms.js
   (aucune image sous droits). Logique pure (chaîne SVG, sans DOM) : testée par test/web/portrait.test.js. */
import { armsSvg, normalize, tinctureClash, TINCTURES } from './_mj-arms.js';
import { graineDe } from '../../../shared/portrait.js';

/** Types de page qui reçoivent un blason quand elles n'ont pas d'image. */
export const TYPES_BLASON = Object.freeze(['npc', 'place', 'faction']);

// formes et meubles par type (un PNJ porte un écu ou une rondache, un lieu une bannière, une faction un écu en amande)
const PAR_TYPE = {
  npc: { shapes: ['heater', 'french', 'round'], charges: ['crown', 'sword', 'feather', 'key', 'mullet', 'crescent', 'tankard', 'flame', 'bezant'] },
  place: { shapes: ['banner', 'heater', 'french'], charges: ['tower', 'tree', 'key', 'crescent', 'mullet', 'tankard', 'annulet'] },
  faction: { shapes: ['kite', 'heater', 'french'], charges: ['sword', 'crown', 'flame', 'mullet', 'tower', 'key', 'annulet'] },
};
const DIVISIONS = ['plain', 'perPale', 'perFess', 'perBend', 'perBendSinister', 'quarterly', 'perChevron', 'chief', 'pale', 'fess', 'bordure'];
const METAUX = Object.keys(TINCTURES).filter((k) => TINCTURES[k].metal);
const COULEURS = Object.keys(TINCTURES).filter((k) => !TINCTURES[k].metal);
// meuble posé sur la pièce (t2) plutôt que sur le champ (t1) : comme tinctureClash
const SUR_PIECE = ['pale', 'fess', 'cross', 'saltire', 'bend'];

/**
 * Armoiries d'une page (description normalisée de _mj-arms.js) tirées de son identifiant et de son type.
 * @param {string} id identifiant de la page
 * @param {string} type npc | place | faction (autre : comme un PNJ)
 */
export function blasonDe(id, type = 'npc') {
  const g = graineDe(`${type}:${id}`);
  const p = PAR_TYPE[type] || PAR_TYPE.npc;
  const pick = (list, k) => list[Math.floor(g / k) % list.length];
  const shape = pick(p.shapes, 1);
  const charge = pick(p.charges, 3);
  const division = pick(DIVISIONS, 29);
  // champ : une fois sur trois un métal, sinon une couleur ; la seconde teinte est de l'autre famille
  const champMetal = Math.floor(g / 337) % 3 === 0;
  const t1 = champMetal ? pick(METAUX, 1013) : pick(COULEURS, 1013);
  const t2 = champMetal ? pick(COULEURS, 4999) : pick(METAUX, 4999);
  // meuble : de l'autre famille que ce qui est dessous
  const dessous = SUR_PIECE.includes(division) ? t2 : t1;
  const t3 = TINCTURES[dessous].metal ? pick(COULEURS, 12007) : pick(METAUX, 12007);
  const a = normalize({ v: 1, shape, division, t1, t2, charge, t3, motto: '' });
  return tinctureClash(a) ? normalize({ ...a, division: 'plain' }) : a;
}

/**
 * SVG du blason d'une page (décoratif dans les listes ; titre lu quand il est donné). `cle` distingue les identifiants
 * internes du SVG (découpe, reflet) quand la même page est dessinée deux fois sur un écran (liste et fiche du wiki
 * maître-détail) : jamais deux fois le même id dans le document.
 */
export function blasonSvg(e, { titre = '', cle = '' } = {}) {
  return armsSvg(blasonDe(e?.id || e?.title || '', e?.type), { id: `bl-${cle ? `${cle}-` : ''}${e?.id || 'x'}`, title: titre });
}

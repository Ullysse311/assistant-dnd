/* Occasions de réaction lues sur le plateau (3.0, lot 4, JO3 ; chantier combat-direct) : logique pure partagée.
   Attaque d'opportunité (SRD 5.2.1 p. 15, « Opportunity Attacks ») : une créature hostile que tu vois et qui sort de ton
   allonge te permet une attaque de corps à corps avec ta réaction. Le serveur la PROPOSE seulement (il ne sait pas si la
   créature s'est désengagée ou téléportée) : le joueur décide.
   Distance en cases entre les empreintes des jetons (tokenCells, une créature Grande en couvre quatre) : diagonale = une
   case (règles 2024), hexagones : distance hexagonale. Allonge en pieds convertie en cases avec l'échelle du plateau. */
import { tokenCells, ftOf } from './board.js';
import { cellDistance } from './mapdata.js';

/** Écart en cases entre deux jetons (plus courte distance entre leurs empreintes ; null hors de la grille). */
export function ecartCases(g, a, b) {
  const ca = tokenCells(g, a), cb = tokenCells(g, b);
  if (!ca.length || !cb.length) return null;
  let best = Infinity;
  for (const i of ca) for (const j of cb) { const d = cellDistance(g, i, j); if (d < best) best = d; if (best === 0) return 0; }
  return best;
}
/** Allonge en cases (5 pieds : une case ; 10 pieds, arme à allonge : deux cases sur un plateau à 5 pieds). */
export const allongeCases = (pieds, board) => Math.max(1, Math.round((Number(pieds) || 5) / ftOf(board)));

/**
 * Gardiens dont la créature déplacée sort de l'allonge : [{ id, avant, apres }] (écarts en cases). Elle était à portée
 * avant le déplacement (écart ≤ allonge, et pas sur la même case qu'un jeton absent) et ne l'est plus après.
 * @param {any} g grille (gridInfo)
 * @param {any} avant jeton avant le déplacement
 * @param {any} apres jeton après le déplacement
 * @param {Array<{ id: string, jeton: any, allonge: number }>} gardiens jetons qui pourraient réagir (allonge en cases)
 */
export function sortiesAllonge(g, avant, apres, gardiens) {
  const out = [];
  for (const x of gardiens || []) {
    if (!x?.jeton) continue;
    const a = ecartCases(g, avant, x.jeton), b = ecartCases(g, apres, x.jeton);
    if (a === null || b === null) continue;
    if (a <= x.allonge && b > x.allonge) out.push({ id: x.id, avant: a, apres: b });
  }
  return out;
}

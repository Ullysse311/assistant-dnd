/* Carte vivante (3.1, VP8) : relief ombré des hexagones d'une région. À part de logique.js parce que le dessin des cartes
   (views/_carte-render.js) vit dans le noyau de campagne (carte de l'accueil) : ce petit module y suffit, et le reste de
   la logique des effets ne part qu'avec les écrans Carte et Écran de table. Logique pure (testée sous Node). */
import { cellAt, cellCenter } from '../../../../shared/mapdata.js';

// altitude de chaque terrain : eau < marais < plaine < forêt < collines < montagnes
const ALT = { w: 0, s: 0.3, p: 1, f: 1.3, h: 2.3, m: 3.8 };
/**
 * Relief ombré d'une région : chaque terrain a une altitude ; une case plus haute que sa voisine du côté de la lumière
 * (en haut à gauche) est éclairée, plus basse : dans l'ombre. → { clair: [i], ombre: [i] } (cases connues seulement).
 * @param {any} m modèle de carte décodé (shared/mapdata.js decodeMap)
 */
export function reliefOmbre(m) {
  const clair = [], ombre = [];
  for (let i = 0; i < m.n; i++) {
    const h = ALT[m.cells[i]];
    if (h == null) continue;
    const [x, y] = cellCenter(m, i);
    const j = cellAt(m, x - m.cell * 0.75, y - m.cell * 0.75);
    const hj = j >= 0 ? ALT[m.cells[j]] : null;
    if (hj == null) continue;
    if (h - hj >= 0.8) clair.push(i); else if (hj - h >= 0.8) ombre.push(i);
  }
  return { clair, ombre };
}

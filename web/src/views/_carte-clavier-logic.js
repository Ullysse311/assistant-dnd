/* Carte au clavier (3.2, lot 10, UX9) — logique pure. Le plateau savait déjà déplacer le jeton choisi aux flèches (Tab
   jusqu'au jeton, Entrée pour le choisir, flèches, Maj : cinq cases) ; il manquait la règle et le gabarit, faits jusqu'ici
   au doigt ou à la souris. Ces fonctions calculent le nouvel état (le même que celui des gestes : ctx.ui.ruler,
   ctx.ui.tplDraft) : le rendu de la carte vivante ne change pas, il dessine ce qu'il dessinait déjà.
   - règle : les flèches déplacent le bout (une case ; Maj : cinq) depuis le jeton choisi (ou son propre jeton, ou le
     centre de la vue) ; Entrée repart du bout atteint (mesure en plusieurs étapes) ;
   - gabarit : les flèches déplacent l'origine ; R tourne de 15° (Maj+R : dans l'autre sens) ; la taille et la forme
     restent dans le panneau (champs ordinaires). */
import { cellAt, cellCenter, stepCell } from '../../../shared/mapdata.js';

export const DIRS = Object.freeze({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] });
const r1 = (v) => Math.round(v * 10) / 10;

/**
 * Règle au clavier. ruler : { a, z } ou null ; depart : case de départ si la règle n'existe pas encore.
 * @returns {{ a: number, z: number } | null} nouvel état, ou null si la touche ne concerne pas la règle
 */
export function regleClavier(m, ruler, depart, key, shift = false) {
  if (!m || !(depart >= 0 || ruler)) return null;
  const a0 = ruler && ruler.a >= 0 ? ruler.a : depart;
  const z0 = ruler && ruler.z >= 0 ? ruler.z : a0;
  if (key === 'Enter' || key === ' ') return { a: z0, z: z0 };
  const d = DIRS[key];
  if (!d) return null;
  const z = stepCell(m, z0, d[0], d[1], shift ? 5 : 1);
  return { a: a0, z: z >= 0 ? z : z0 };
}

/**
 * Gabarit au clavier. draft : brouillon { shape, x, y, dir, size } (null : il naît sur l'origine donnée, [x, y]).
 * @returns {{ shape: string, x: number, y: number, dir: number, size: number } | null}
 */
export function gabaritClavier(m, draft, origine, key, shift = false, defaut = { shape: 'sphere', size: 20 }) {
  if (!m) return null;
  const base = draft || (origine ? { shape: defaut.shape, size: defaut.size, dir: 0, x: r1(origine[0]), y: r1(origine[1]) } : null);
  if (!base) return null;
  if (key === 'r' || key === 'R') {
    if (base.shape === 'sphere') return { ...base };
    const pas = key === 'R' || shift ? -15 : 15;
    return { ...base, dir: (((Number(base.dir) || 0) + pas) % 360 + 360) % 360 };
  }
  const d = DIRS[key];
  if (!d) return null;
  const n = shift ? 5 : 1;
  if (m.kind === 'square') {
    return { ...base, x: r1(Math.max(0, Math.min(m.width, base.x + d[0] * m.cell * n))), y: r1(Math.max(0, Math.min(m.height, base.y + d[1] * m.cell * n))) };
  }
  const i = cellAt(m, base.x, base.y);
  const j = i >= 0 ? stepCell(m, i, d[0], d[1], n) : -1;
  if (j < 0) return { ...base };
  const [x, y] = cellCenter(m, j);
  return { ...base, x: r1(x), y: r1(y) };
}

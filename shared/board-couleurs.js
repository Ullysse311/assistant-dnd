/* Couleurs et initiales des jetons et des joueurs (extraites de shared/board.js en 3.0, chantier combat-direct) : sans
   aucune dépendance, pour que la présence vivante (portraits et curseurs à la couleur du joueur, socle du client)
   n'emporte pas tout le plateau (board.js, mapdata.js, vision.js). shared/board.js les réexporte : rien ne change pour
   ceux qui les y prenaient. */

/** Couleurs des jetons (lisibles sur la carte claire comme sombre). */
export const COLORS = { red: '#b3261e', orange: '#c2560c', gold: '#b8860b', green: '#2e7d32', teal: '#00796b', blue: '#1f5fbf', purple: '#6a3fb5', pink: '#b0306a', brown: '#6d4c41', slate: '#455a64' };
export const KIND_COLOR = { pc: 'blue', npc: 'purple', monster: 'red', treasure: 'gold', trap: 'orange', object: 'brown', marker: 'teal' };
export const PLAYER_COLORS = ['blue', 'green', 'purple', 'teal', 'pink', 'orange', 'gold', 'slate'];

/** Couleur stable d'un joueur (même couleur sur toutes les cartes) : d'après son identifiant. */
export function playerColor(userId) {
  let h = 0;
  for (const ch of String(userId || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PLAYER_COLORS[h % PLAYER_COLORS.length];
}
/** Initiales d'un jeton (2 lettres au plus) ; un numéro final reste lisible (« Gobelin 3 » → « G3 »). */
export function initials(name) {
  const s = String(name || '').trim();
  if (!s) return '?';
  const num2 = s.match(/(\d+)\s*$/);
  // mots qui contiennent une lettre (« Tobin « Lefty » Sinistrel » → T et L), sans ponctuation autour
  const words = s.replace(/\d+\s*$/, '').trim().split(/[\s'’-]+/).map((w) => w.replace(/^[^\p{L}\p{N}]+/u, '')).filter((w) => /\p{L}/u.test(w));
  const first = (words[0] || s)[0] || '?';
  if (num2) return (first + num2[1]).slice(0, 3).toUpperCase();
  return (words.length > 1 ? first + words[1][0] : (words[0] || s).slice(0, 2)).toUpperCase();
}

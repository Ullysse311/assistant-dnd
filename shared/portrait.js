/* Portraits des personnages (3.1, lot 5, VP3) : ce que le serveur et le client calculent de la même façon, sans aucune
   dépendance. Le dessin lui-même est dans web/src/core/portrait.js ; l'écran de table (server/services/display.js)
   n'y reçoit ni l'identifiant du personnage ni celui du compte de son joueur, seulement la graine et la couleur
   calculées ici, pour un portrait identique à celui que voient les joueurs. */
import { COLORS, playerColor } from './board-couleurs.js';

/** Graine entière stable d'un texte (FNV-1a, 32 bits). */
export function graineDe(s) {
  let h = 2166136261;
  for (const ch of String(s ?? '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
/** Couleur (#rrggbb) d'un joueur : celle de son jeton, de son curseur et de sa place dans la barre de présence. */
export const couleurJoueur = (ownerId) => COLORS[playerColor(ownerId)] || COLORS.slate;

/**
 * Réglage d'affichage d'une photo, borné : { x, y (point visé, 0 à 100 %), z (zoom, 1 à 4), style (sepia | encre | '') }.
 * Le même pour le serveur (ce qui est enregistré) et le navigateur (ce qui est montré).
 * @param {any} look
 */
export function lookDe(look) {
  const l = look && typeof look === 'object' && !Array.isArray(look) ? look : {};
  const n = (v, a, b, d) => { const k = Number(v); return Number.isFinite(k) ? Math.min(b, Math.max(a, k)) : d; };
  return { x: Math.round(n(l.x, 0, 100, 50) * 10) / 10, y: Math.round(n(l.y, 0, 100, 50) * 10) / 10, z: Math.round(n(l.z, 1, 4, 1) * 100) / 100, style: l.style === 'sepia' || l.style === 'encre' ? l.style : '' };
}
/** Réglage à enregistrer : borné, ou null s'il ne change rien à la photo d'origine. */
export function lookAGarder(look) {
  if (!look || typeof look !== 'object') return null;
  const l = lookDe(look);
  return l.x === 50 && l.y === 50 && l.z === 1 && !l.style ? null : l;
}

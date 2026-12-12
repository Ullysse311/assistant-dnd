/* 4.0 (poids-2) : socle des générateurs de cartes (shared/mapgen.js, qui les réexporte) : hasard reproductible, coins de
   la feuille laissés à l'habillage, version des générateurs. Petit et sans dépendance : le dessin des cartes
   (_carte-region-dessin, _carte-ville-dessin), le nommage (cartographie.js), les lieux et les villes s'en servent sans
   emporter les générateurs eux-mêmes (le moteur de dessin se charge ainsi sans lieux, ville ni château). */

/** Empreinte 32 bits d'une chaîne (xmur3). */
export function hashSeed(str) {
  let h = 1779033703 ^ String(str).length;
  for (let i = 0; i < String(str).length; i++) { h = Math.imul(h ^ String(str).charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}
/** Générateur pseudo-aléatoire (mulberry32) : nombres dans [0, 1). */
export function rng(seed) {
  let a = typeof seed === 'number' ? seed >>> 0 : hashSeed(seed);
  const next = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.int = (n) => Math.floor(next() * n);
  next.pick = (arr) => arr[Math.floor(next() * arr.length)];
  return next;
}
/**
 * 4.0 (cartes-v4-2, génération 3) : coins de la feuille laissés à l'habillage (cartouche en haut à gauche, rose en haut
 * à droite, légende en bas à droite, échelle en bas à gauche) : aucune salle n'y est posée, leurs numéros restent visibles.
 * En fractions de la carte : [x0, y0, x1, y1].
 */
export const COINS_HABILLAGE = Object.freeze([[0, 0, 0.34, 0.14], [0.88, 0, 1, 0.17], [0.78, 0.64, 1, 1], [0, 0.92, 0.3, 1]]);
/** Version courante des générateurs (gen.algo) ; une carte sans gen.algo vient de la génération 1 (avant la 4.0). */
export const GEN_ALGO = 3;

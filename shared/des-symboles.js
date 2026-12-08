/* Symboles personnels de la face 20 (3.1, VP38 « atelier de dés ») : dessins originaux du dépôt, tracés ici à la main
   (aucun pictogramme repris d'ailleurs, rien de la marque de l'éditeur). Module pur, sans DOM ni Node : le même tracé
   sert au dé dessiné en SVG (views/_des-fx.js), à l'atlas des dés 3D (core/des3d/rendu.js, Path2D) et à l'aperçu de
   l'atelier. Chaque symbole est un chemin SVG dans une boîte 0..100, rempli avec la règle « evenodd » (un trou = un
   sous-chemin intérieur). */

/** Étoile à n branches centrée en (cx, cy) : rayons extérieur R et intérieur r. */
function etoile(cx, cy, R, r, n) {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const k = i % 2 ? r : R;
    pts.push(`${(cx + Math.cos(a) * k).toFixed(1)} ${(cy + Math.sin(a) * k).toFixed(1)}`);
  }
  return `M${pts.join(' L')} Z`;
}
/** Cercle plein (sous-chemin) de centre (cx, cy) et de rayon r. */
const rond = (cx, cy, r) => `M${cx - r} ${cy} A${r} ${r} 0 1 0 ${cx + r} ${cy} A${r} ${r} 0 1 0 ${cx - r} ${cy} Z`;
/** Soleil : un disque et huit rayons en pointe, séparés du disque. */
function soleil() {
  let d = rond(50, 50, 17);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, w = 0.2;
    const p = (ang, k) => `${(50 + Math.cos(ang) * k).toFixed(1)} ${(50 + Math.sin(ang) * k).toFixed(1)}`;
    d += ` M${p(a - w, 23)} L${p(a, 41)} L${p(a + w, 23)} Z`;
  }
  return d;
}

/** Identifiant → tracé (boîte 0..100, règle evenodd). L'ordre est celui de l'atelier. */
export const SYMBOLES = Object.freeze({
  star: etoile(50, 53, 40, 17, 5),
  moon: 'M62 16 A35 35 0 1 0 62 84 A42 42 0 0 1 62 16 Z',
  sun: soleil(),
  heart: 'M50 84 C20 62 11 46 18 31 C25 17 44 18 50 33 C56 18 75 17 82 31 C89 46 80 62 50 84 Z',
  flame: 'M50 10 C59 29 77 38 75 60 C73 78 61 89 50 89 C39 89 27 78 26 62 C25 48 35 41 40 31 C43 42 46 46 50 49 C51 36 45 24 50 10 Z',
  leaf: 'M18 82 C18 40 46 17 84 17 C84 56 58 82 18 82 Z M25 76 L75 26 L72 23 L22 73 Z',
  eye: `M8 50 C26 24 74 24 92 50 C74 76 26 76 8 50 Z ${rond(50, 50, 15)} ${rond(50, 50, 7)}`,
  crown: 'M14 70 L19 28 L36 49 L50 20 L64 49 L81 28 L86 70 Z M16 76 H84 V86 H16 Z',
  key: `${rond(36, 50, 17)} ${rond(36, 50, 8)} M53 45 H90 V55 H53 Z M73 55 H80 V68 H73 Z M84 55 H90 V64 H84 Z`,
  anvil: 'M12 28 H76 C76 38 84 42 92 42 V49 C80 49 72 52 66 58 V66 H75 V79 H25 V66 H34 V58 C29 51 21 45 12 39 Z',
  paw: `M28 71 C28 53 72 53 72 71 C72 84 28 84 28 71 Z ${rond(22, 45, 8.5)} ${rond(39, 30, 8.5)} ${rond(61, 30, 8.5)} ${rond(78, 45, 8.5)}`,
  skull: `M50 13 C28 13 15 29 17 50 C18 60 25 64 30 66 V81 H70 V66 C75 64 82 60 83 50 C85 29 72 13 50 13 Z ${rond(38, 47, 9)} ${rond(62, 47, 9)} M50 57 L44 66 H56 Z M41 72 H45 V81 H41 Z M48 72 H52 V81 H48 Z M55 72 H59 V81 H55 Z`,
  rune: 'M44 12 H56 V88 H44 Z M56 30 L79 13 L86 22 L56 43 Z M44 53 L21 38 L14 47 L44 66 Z',
});
/** Liste des symboles proposés (sans « aucun »). */
export const SYMBOLE_IDS = Object.freeze(Object.keys(SYMBOLES));
/** Tracé d'un symbole, ou '' (inconnu, aucun). */
export const symbolePath = (id) => (Object.prototype.hasOwnProperty.call(SYMBOLES, id) ? SYMBOLES[id] : '');

// 3.2 (lot 8, SV8) : images allégées, logique pure (aucune bibliothèque ; le dessin se fait dans le navigateur, Canvas :
// web/src/core/alleger.js). Partagée avec les tests (test/web/images.test.js).
// Une image envoyée comme portrait ou comme carte est réduite (jamais agrandie) et réencodée en WebP avant l'envoi ;
// l'original reste possible pour une carte (choix du MJ). Le serveur ne change rien : les images déjà envoyées sont
// servies comme avant, et une image allégée n'est qu'un fichier image/webp de plus.

/** Profils : plus grand côté (px) et qualité WebP (0 à 1). */
export const PROFILS = Object.freeze({
  portrait: Object.freeze({ max: 768, qualite: 0.82 }),
  carte: Object.freeze({ max: 4096, qualite: 0.85 }),
});

/** Types que le navigateur sait redessiner sans perte de sens (pas un GIF animé, pas un SVG, pas un PDF). */
export const ALLEGEABLES = Object.freeze(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

/** En dessous : déjà léger, on n'y touche pas (octets). */
export const SEUIL_OCTETS = 48 * 1024;

/**
 * Dimensions cibles : le plus grand côté ramené à `max`, proportions gardées, jamais agrandi, au moins 1 px.
 * @param {number} w
 * @param {number} h
 * @param {number} max
 * @returns {{ w: number, h: number, reduit: boolean }}
 */
export function dimensionsCible(w, h, max) {
  const W = Math.max(1, Math.round(Number(w) || 0)), H = Math.max(1, Math.round(Number(h) || 0));
  const m = Math.max(1, Math.round(Number(max) || 1));
  const cote = Math.max(W, H);
  if (cote <= m) return { w: W, h: H, reduit: false };
  const k = m / cote;
  return { w: Math.max(1, Math.round(W * k)), h: Math.max(1, Math.round(H * k)), reduit: true };
}

/**
 * Faut-il alléger ce fichier ? Non pour un type non redessinable, un fichier déjà petit, ou si l'original est demandé.
 * @param {{ type?: string, size?: number } | null | undefined} file
 * @param {{ original?: boolean }} [o]
 */
export function aAlleger(file, { original = false } = {}) {
  if (!file || original) return false;
  if (!ALLEGEABLES.includes(String(file.type || '').toLowerCase())) return false;
  return Number(file.size) > SEUIL_OCTETS;
}

/**
 * Garde-t-on la version allégée ? Seulement si elle est vraiment plus légère (5 % au moins) ; sinon l'original part.
 * @param {number} avant octets de l'original
 * @param {number} apres octets de la version allégée
 */
export const garderAllegee = (avant, apres) => Number(apres) > 0 && Number(apres) < Number(avant) * 0.95;

/** Nom du fichier allégé : extension remplacée par .webp (nom vide : « image.webp »). */
export function nomWebp(nom) {
  const base = String(nom || '').replace(/[\\/]/g, '_').replace(/\.[A-Za-z0-9]{1,5}$/, '').slice(0, 120) || 'image';
  return `${base}.webp`;
}

/** Gain lisible : « 5,2 × plus léger » (fr) ou « 5.2× lighter » (en). */
export function gainTexte(avant, apres, lang = 'fr') {
  const k = Number(apres) > 0 ? Number(avant) / Number(apres) : 1;
  const n = k >= 10 ? Math.round(k).toString() : k.toFixed(1);
  return lang === 'en' ? `${n}× lighter` : `${n.replace('.', ',')} × plus léger`;
}

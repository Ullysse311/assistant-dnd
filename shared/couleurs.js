// Couleurs du système de design 4.0 (docs/DIRECTION_ARTISTIQUE.md § Couleur ; contrat design/systeme-v4.md § 2).
// Logique pure (ni DOM ni Node), partagée par le client, le script qui écrit les jetons (scripts/apparences.mjs) et les
// tests : conversions OKLCH ↔ sRGB, échelles de 12 marches à rôles fixes (façon Radix), contraste WCAG 2 et APCA.
// Une apparence donne quelques graines (fond, texte, action, marque, états…) ; tout le reste se calcule ici, et
// test/shared/apparences.test.js vérifie chaque couple utile dans chaque apparence, de jour et de nuit.

/** @typedef {{ l: number, c: number, h: number }} Oklch */
/** @typedef {[number, number, number]} Rgb  composantes sRGB de 0 à 1 */

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const vLin = (x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
const vGam = (x) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);

/** « #rrggbb » (ou « #rgb ») → sRGB [0..1]. */
export function hexVersRgb(hex) {
  let s = String(hex || '').trim().replace(/^#/, '');
  if (s.length === 3) s = s.split('').map((x) => x + x).join('');
  if (!/^[0-9a-f]{6}$/i.test(s)) throw new Error(`couleur illisible : ${hex}`);
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16) / 255);
}
/** sRGB [0..1] → « #rrggbb » (composantes écrêtées). */
export function rgbVersHex(rgb) {
  return '#' + rgb.map((x) => Math.round(clamp01(x) * 255).toString(16).padStart(2, '0')).join('');
}

/** OKLCH → sRGB [0..1], sans écrêtage (une composante hors de [0, 1] = hors du gamut). */
export function oklchVersRgbBrut({ l, c, h }) {
  const hr = (h * Math.PI) / 180;
  const a = c * Math.cos(hr), b = c * Math.sin(hr);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const L = l_ ** 3, M = m_ ** 3, S = s_ ** 3;
  return [
    vGam(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S),
    vGam(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S),
    vGam(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S),
  ];
}
const dansGamut = (rgb) => rgb.every((x) => x >= -1e-4 && x <= 1 + 1e-4);
/** OKLCH → sRGB dans le gamut : la chroma baisse (luminosité et teinte gardées) jusqu'à entrer dans sRGB. */
export function oklchVersRgb(col) {
  let rgb = oklchVersRgbBrut(col);
  if (dansGamut(rgb)) return rgb.map(clamp01);
  let lo = 0, hi = col.c;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (dansGamut(oklchVersRgbBrut({ ...col, c: mid }))) lo = mid; else hi = mid;
  }
  rgb = oklchVersRgbBrut({ ...col, c: lo });
  return rgb.map(clamp01);
}
export const oklchVersHex = (col) => rgbVersHex(oklchVersRgb(col));

/** sRGB [0..1] → OKLCH (teinte en degrés, 0 pour un gris). */
export function rgbVersOklch(rgb) {
  const [r, g, b] = rgb.map(vLin);
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const A = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const B = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const c = Math.hypot(A, B);
  let h = (Math.atan2(B, A) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: L, c, h: c < 1e-4 ? 0 : h };
}
export const hexVersOklch = (hex) => rgbVersOklch(hexVersRgb(hex));
/** Écriture CSS d'une couleur OKLCH (trois décimales). */
export const oklchCss = ({ l, c, h }) => `oklch(${+l.toFixed(3)} ${+c.toFixed(3)} ${+h.toFixed(1)})`;

// ------------------------------------------------------------------ contraste
/** Luminance relative WCAG 2. */
export function luminance(hex) {
  const [r, g, b] = hexVersRgb(hex).map(vLin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Rapport de contraste WCAG 2 (1 à 21). */
export function ratioWcag(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
/** Contraste APCA (0.0.98G-4g) du texte sur le fond, en Lc (positif : sombre sur clair ; négatif : clair sur sombre). */
export function apca(texte, fond) {
  const Y = (hex) => {
    const [r, g, b] = hexVersRgb(hex);
    return 0.2126729 * r ** 2.4 + 0.7151522 * g ** 2.4 + 0.072175 * b ** 2.4;
  };
  const f = (y) => (y > 0.022 ? y : y + (0.022 - y) ** 1.414);
  const yt = f(Y(texte)), yb = f(Y(fond));
  if (Math.abs(yb - yt) < 0.0005) return 0;
  let out;
  if (yb > yt) { const s = (yb ** 0.56 - yt ** 0.57) * 1.14; out = s < 0.1 ? 0 : s - 0.027; }
  else { const s = (yb ** 0.65 - yt ** 0.62) * 1.14; out = s > -0.1 ? 0 : s + 0.027; }
  return out * 100;
}
/** Couleur posée sur un fond avec une opacité (aplatie avant la mesure, comme Primer). */
export function aplatir(hex, fond, alpha) {
  const a = hexVersRgb(hex), b = hexVersRgb(fond);
  return rgbVersHex(a.map((x, i) => x * alpha + b[i] * (1 - alpha)));
}

/** Seuils du contrat (§ 2) : texte courant, texte secondaire, éléments graphiques (icônes, gros chiffres, bordures utiles). */
export const SEUILS = {
  texte: { wcag: 7, lc: 75 },
  secondaire: { wcag: 4.5, lc: 60 },
  // 4.0 (socle-v4) : texte secondaire à taille de lecture (16 px : états vides, sommaires, unités) ; la nuit, APCA y demande plus que WCAG
  courant: { wcag: 4.5, lc: 75 },
  graphique: { wcag: 3, lc: 45 },
  // 4.0 premium (chantier premium-socle) : seuils du contrat premium (design/premium/critique.md), en WCAG 2 seul :
  // texte ≥ 4,5:1 (texte tertiaire compris), éléments graphiques ≥ 3:1. APCA reste mesuré (rapport), sans bloquer.
  lecture: { wcag: 4.5, lc: 0 },
  trait: { wcag: 3, lc: 0 },
};
/** Mesure d'un couple : { wcag, lc, ok } selon le niveau demandé (« texte », « courant », « secondaire », « graphique »). */
export function mesurer(texte, fond, niveau = 'texte') {
  const s = SEUILS[niveau];
  const wcag = ratioWcag(texte, fond), lc = Math.abs(apca(texte, fond));
  return { wcag: Math.round(wcag * 100) / 100, lc: Math.round(lc * 10) / 10, ok: wcag >= s.wcag && lc >= s.lc };
}

// ------------------------------------------------------------------ échelles de 12 marches
/** Luminosités des 12 marches (rôles fixes : 1-2 fonds, 3-5 surfaces et états, 6-8 bordures, 9-10 aplats, 11-12 texte). */
export const ECHELLE_L = {
  jour: [0.985, 0.968, 0.944, 0.918, 0.888, 0.85, 0.79, 0.7, 0.55, 0.5, 0.45, 0.27],
  nuit: [0.19, 0.215, 0.27, 0.305, 0.34, 0.385, 0.45, 0.54, 0.62, 0.68, 0.84, 0.95],
};
/** Part de la chroma de la graine à chaque marche (les fonds sont à peine teintés, les aplats saturés). */
const ECHELLE_C = [0.06, 0.1, 0.2, 0.28, 0.36, 0.45, 0.6, 0.8, 1, 0.95, 0.85, 0.45];

/**
 * Échelle de 12 marches (hex) d'une teinte. graine : la couleur de l'aplat (marche 9), qui donne teinte et chroma ;
 * ancres : marches imposées par l'apparence ({ 1: '#…', 12: '#…' }), gardées telles quelles.
 * plat : chroma constante (échelle neutre : les fonds sombres gardent leur teinte).
 * @param {{ graine: string, mode: 'jour'|'nuit', ancres?: Record<number, string>, chroma?: number, plat?: boolean }} o
 * @returns {string[]} 12 couleurs, index 0 = marche 1
 */
export function echelle({ graine, mode, ancres = {}, chroma, plat = false }) {
  const g = hexVersOklch(graine);
  const c = chroma ?? g.c;
  const Ls = ECHELLE_L[mode === 'nuit' ? 'nuit' : 'jour'];
  return Ls.map((l, i) => {
    const n = i + 1;
    if (ancres[n]) return ancres[n].toLowerCase();
    if (n === 9) return graine.toLowerCase();
    return oklchVersHex({ l, c: plat ? c : c * ECHELLE_C[i], h: g.h });
  });
}

/** Couleur de même teinte que la graine, à la luminosité donnée (chroma écrêtée au gamut). */
export const memeTeinte = (graine, l, part = 1) => { const g = hexVersOklch(graine); return oklchVersHex({ l, c: g.c * part, h: g.h }); };

/**
 * Cherche, dans la teinte de la graine, la couleur la plus proche de la graine qui passe le niveau demandé sur chacun
 * des fonds : on assombrit (fond clair) ou on éclaircit (fond sombre) par pas de 0,005 en luminosité.
 */
export function ajuster(graine, fonds, niveau = 'secondaire') {
  const g = hexVersOklch(graine);
  const clair = luminance(fonds[0]) > 0.18;
  let l = g.l;
  for (let i = 0; i < 200; i++) {
    const hex = oklchVersHex({ ...g, l });
    if (fonds.every((f) => mesurer(hex, f, niveau).ok)) return hex;
    l += clair ? -0.005 : 0.005;
    if (l <= 0 || l >= 1) break;
  }
  return clair ? '#000000' : '#ffffff';
}

/** Aplat sous un texte donné : la luminosité de l'aplat s'écarte de celle du texte jusqu'à passer le niveau demandé. */
export function aplatPour(plein, sur, niveau = 'secondaire') {
  const g = hexVersOklch(plein);
  const monter = hexVersOklch(sur).l < g.l;
  let l = g.l;
  for (let i = 0; i < 200; i++) {
    const hex = oklchVersHex({ ...g, l });
    if (mesurer(sur, hex, niveau).ok) return hex;
    l += monter ? 0.005 : -0.005;
    if (l <= 0 || l >= 1) break;
  }
  return plein;
}

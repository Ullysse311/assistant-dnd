// Empreinte de flou des images (3.0, chantier qa9-vitesse, VP11 « vitesse perçue ») : logique pure, partagée par le
// client (calcul à l'envoi, web/src/core/flou.js) et le serveur (validation, image de remplacement servie par
// GET /api/campaigns/:cid/assets/:id/flou). Aucune bibliothèque d'images : le navigateur réduit l'image (canvas) au
// moment de l'envoi ; le serveur ne fait que ranger et redessiner quelques couleurs en SVG.
//
// Format : « <colonnes><lignes><couleurs> », colonnes et lignes de 1 à 4, puis colonnes × lignes couleurs en hexadécimal
// (6 caractères, minuscules), ligne par ligne. Exemple : « 21ff00000000ff » (2 colonnes, 1 ligne : rouge, bleu). Une
// seule case (« 11… ») est le repli : la couleur moyenne de l'image.

export const FLOU_MAX = 2 + 16 * 6;
const RE = /^([1-4])([1-4])((?:[0-9a-f]{6}){1,16})$/;

/** Empreinte valide, ou null : { cols, rows, couleurs: ['rrggbb'…], moyenne: 'rrggbb' }. */
export function lireFlou(s) {
  if (typeof s !== 'string' || s.length > FLOU_MAX) return null;
  const m = RE.exec(s);
  if (!m) return null;
  const cols = Number(m[1]), rows = Number(m[2]);
  if (m[3].length !== cols * rows * 6) return null;
  const couleurs = m[3].match(/.{6}/g) || [];
  return { cols, rows, couleurs, moyenne: moyenneDe(couleurs) };
}

/** Couleur moyenne de plusieurs couleurs « rrggbb ». */
export function moyenneDe(couleurs) {
  const t = [0, 0, 0];
  for (const c of couleurs) for (let i = 0; i < 3; i++) t[i] += parseInt(c.slice(i * 2, i * 2 + 2), 16);
  return t.map((v) => Math.round(v / Math.max(1, couleurs.length)).toString(16).padStart(2, '0')).join('');
}

/** Grille d'une image selon ses proportions : paysage 4 × 3, portrait 3 × 4, à peu près carrée 3 × 3. */
export function grilleDe(largeur, hauteur) {
  const r = largeur / Math.max(1, hauteur);
  if (r > 1.2) return { cols: 4, rows: 3 };
  if (r < 0.83) return { cols: 3, rows: 4 };
  return { cols: 3, rows: 3 };
}

/**
 * Empreinte de pixels RGBA (ImageData.data) de largeur × hauteur, découpés en cols × rows cases : moyenne de chaque case
 * (les pixels transparents comptent selon leur opacité, sur fond neutre). Rend la chaîne au format ci-dessus.
 */
export function empreinteDePixels(data, largeur, hauteur, cols, rows) {
  if (!data || largeur < 1 || hauteur < 1 || cols < 1 || rows < 1 || cols > 4 || rows > 4) return null;
  let out = `${cols}${rows}`;
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const x0 = Math.floor((gx * largeur) / cols), x1 = Math.max(x0 + 1, Math.floor(((gx + 1) * largeur) / cols));
      const y0 = Math.floor((gy * hauteur) / rows), y1 = Math.max(y0 + 1, Math.floor(((gy + 1) * hauteur) / rows));
      const t = [0, 0, 0];
      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * largeur + x) * 4;
          const a = data[i + 3] / 255;
          // transparent : mêlé à un gris neutre (l'image de remplacement n'a pas de transparence)
          for (let k = 0; k < 3; k++) t[k] += data[i + k] * a + 128 * (1 - a);
          n++;
        }
      }
      out += t.map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('');
    }
  }
  return out;
}

/**
 * Image de remplacement SVG d'une empreinte : la couleur moyenne en fond, les cases floutées par-dessus (étirée à la
 * taille de l'image : preserveAspectRatio="none"). Empreinte absente ou invalide : un SVG transparent (aucune erreur
 * dans la page pour une image envoyée avant la 3.0). Seuls des chiffres hexadécimaux validés entrent dans le SVG.
 */
export function svgFlou(s) {
  const f = lireFlou(s);
  if (!f) return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>';
  const cases = f.couleurs.map((c, i) => `<rect x="${i % f.cols}" y="${Math.floor(i / f.cols)}" width="1" height="1" fill="#${c}"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f.cols} ${f.rows}" preserveAspectRatio="none">`
    + `<filter id="f" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation=".55"/></filter>`
    + `<rect width="${f.cols}" height="${f.rows}" fill="#${f.moyenne}"/><g filter="url(#f)">${cases}</g></svg>`;
}

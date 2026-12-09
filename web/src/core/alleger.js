/* 3.2 (lot 8, SV8) : images allégées dans le navigateur, sans bibliothèque. Un portrait ou une carte est redessiné dans
   un canvas à la bonne taille (shared/images.js dimensionsCible) et réencodé en WebP ; la version allégée ne part que si
   elle est vraiment plus légère, sinon l'original part tel quel. Navigateur sans canvas, sans WebP ou image illisible :
   l'original part (rien ne casse). L'empreinte de flou (core/flou.js) est ensuite calculée sur le fichier envoyé. */
import { PROFILS, aAlleger, dimensionsCible, garderAllegee, nomWebp } from '../../../shared/images.js';

const enBlob = (c, type, q) => new Promise((ok) => {
  if (typeof c.convertToBlob === 'function') c.convertToBlob({ type, quality: q }).then(ok, () => ok(null));
  else c.toBlob((b) => ok(b), type, q);
});

/**
 * Version allégée d'un fichier image pour un profil (« portrait », « carte ») ; le fichier d'origine si
 * rien n'est à gagner ou si l'original est demandé. Rend { file, allegee, avant, apres, largeur, hauteur }.
 * @param {File} file
 * @param {'portrait'|'carte'} profil
 * @param {{ original?: boolean }} [o]
 */
export async function alleger(file, profil, { original = false } = {}) {
  const p = PROFILS[profil] || PROFILS.portrait;
  const non = { file, allegee: false, avant: file?.size || 0, apres: file?.size || 0, largeur: 0, hauteur: 0 };
  if (!aAlleger(file, { original }) || typeof createImageBitmap !== 'function') return non;
  let bmp = null;
  try {
    bmp = await createImageBitmap(file);
    const d = dimensionsCible(bmp.width, bmp.height, p.max);
    const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(d.w, d.h) : Object.assign(document.createElement('canvas'), { width: d.w, height: d.h });
    const g = c.getContext('2d');
    if (!g) return non;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, d.w, d.h);
    const blob = await enBlob(c, 'image/webp', p.qualite);
    // un navigateur sans encodeur WebP rend du PNG : on garde l'original
    if (!blob || blob.type !== 'image/webp' || !garderAllegee(file.size, blob.size)) return { ...non, largeur: bmp.width, hauteur: bmp.height };
    const out = new File([blob], nomWebp(file.name), { type: 'image/webp', lastModified: Date.now() });
    return { file: out, allegee: true, avant: file.size, apres: out.size, largeur: d.w, hauteur: d.h };
  } catch {
    return non;
  } finally {
    bmp?.close?.();
  }
}

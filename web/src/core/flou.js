/* Images floues puis nettes (3.0, chantier qa9-vitesse, VP11 « vitesse perçue »).
   - À l'envoi d'une image (core/api.js, POST …/assets), le navigateur la réduit dans un canvas et en tire une empreinte de
     quelques couleurs (shared/flou.js), envoyée avec elle et gardée par le serveur à côté du fichier ; aucune bibliothèque
     d'images, ni ici ni sur le serveur.
   - À l'affichage, toute image d'un fichier de campagne (« /api/campaigns/<id>/assets/<id> ») pas encore arrivée reçoit
     en fond l'image de remplacement floue (…/flou : un SVG de quelques centaines d'octets, couleur moyenne en dessous),
     retirée dès que l'image nette est là. Les images hors de l'écran attendent d'en approcher (IntersectionObserver). */
import { empreinteDePixels, grilleDe } from '../../../shared/flou.js';

const CASE = 8; // pixels par case pour la moyenne

/** Empreinte de flou d'un fichier image (Blob), ou null (pas une image, navigateur sans canvas, image illisible). */
export async function empreinte(file) {
  if (!file || typeof file !== 'object' || !/^image\/(png|jpeg|webp|gif|avif)$/.test(file.type || '')) return null;
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  let bmp = null;
  try {
    bmp = await createImageBitmap(file);
    const { cols, rows } = grilleDe(bmp.width, bmp.height);
    const w = cols * CASE, h = rows * CASE;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, w, h);
    return empreinteDePixels(g.getImageData(0, 0, w, h).data, w, h, cols, rows);
  } catch (e) {
    return null;
  } finally {
    bmp?.close?.();
  }
}

/** Le corps est-il l'envoi d'un fichier de campagne sans empreinte ? (FormData avec « file ») */
export const envoiSansFlou = (url, body) => typeof FormData !== 'undefined' && body instanceof FormData
  && /^\/api\/campaigns\/[\w-]+\/assets$/.test(url) && body.has('file') && !body.has('flou');

/** Ajoute l'empreinte de l'image envoyée (au plus 1,5 s de calcul : sinon l'image part sans). */
export async function ajouterFlou(body) {
  const f = body.get('file');
  const e = await Promise.race([empreinte(f), new Promise((ok) => setTimeout(() => ok(null), 1500))]).catch(() => null);
  if (e) body.append('flou', e);
}

/* ------------------------------------------------------------------ affichage */
const RE = /^(?:https?:\/\/[^/]+)?\/api\/campaigns\/[\w-]+\/assets\/[\w-]+$/;
let vues = null;

function poser(img) {
  const src = img.getAttribute('src') || '';
  if (img.dataset.flou === src || (img.complete && img.naturalWidth)) return;
  img.dataset.flou = src;
  const st = img.style;
  st.backgroundImage = `url("${src}/flou")`;
  st.backgroundSize = '100% 100%';
  st.backgroundRepeat = 'no-repeat';
  const fin = () => { if (img.dataset.flou !== src) return; st.backgroundImage = ''; st.backgroundSize = ''; st.backgroundRepeat = ''; };
  img.addEventListener('load', fin, { once: true });
  img.addEventListener('error', fin, { once: true });
  if (img.complete && img.naturalWidth) fin();
}
function viser(img) {
  const src = img.getAttribute('src') || '';
  if (!RE.test(src) || img.dataset.flou === src || (img.complete && img.naturalWidth)) return;
  if (vues) vues.observe(img); else poser(img);
}
function parcourir(n) {
  if (n.nodeType !== 1) return;
  if (n.tagName === 'IMG') viser(n);
  else if (n.firstElementChild) for (const img of n.querySelectorAll('img')) viser(img);
}

let installe = false;
/** Surveille les images ajoutées à la page (une fois). */
export function installFlou() {
  if (installe || typeof document === 'undefined' || typeof MutationObserver !== 'function') return;
  installe = true;
  if (typeof IntersectionObserver === 'function') {
    vues = new IntersectionObserver((list) => {
      for (const e of list) if (e.isIntersecting) { vues.unobserve(e.target); poser(e.target); }
    }, { rootMargin: '50% 0px' });
  }
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'attributes') { if (m.target.tagName === 'IMG') viser(m.target); continue; }
      for (const n of m.addedNodes) parcourir(n);
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  parcourir(document.body);
}

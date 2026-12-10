/* Visuels des fiches (4.0, chantier visuels) : rendu léger d'une icône ou d'une vignette, sans lecture du store ni
   texte d'interface, partagé par les Règles (_visuels.js) et les aperçus (_peek.js, dans le noyau). */
import { esc } from '../core/util.js';

/** Nom de l'icône par défaut d'une fiche (celle du genre tant que la carte n'est pas arrivée). */
export function iconeOf(icones, kind, id) {
  const i = icones?.map?.[kind]?.[id];
  return i != null && icones.icons?.[i] ? icones.icons[i] : icones?.genres?.[kind] || 'scroll-unfurled';
}
/** Auteur affiché d'une icône (dossier game-icons → nom), ou ''. */
export function auteurOf(icones, nom) {
  const i = icones?.icons?.indexOf(nom) ?? -1;
  const k = i >= 0 ? icones.by?.[i] : '';
  return (k && icones.authors?.[k]) || '';
}
/** SVG d'une icône game-icons teintée par le thème (décorative). */
export const iconeSvg = (nom, cls = '') => `<svg class="vis-ico${cls ? ` ${cls}` : ''}" viewBox="0 0 512 512" aria-hidden="true" focusable="false"><use href="/icones/${esc(nom)}.svg#i"></use></svg>`;
/** Visuels de la réponse de GET /visuels, rangés par « genre:id » (mémorisés par réponse). */
const parFiche = new WeakMap();
export function visuelsParFiche(d) {
  if (!d) return new Map();
  if (!parFiche.has(d)) parFiche.set(d, new Map((d.items || []).map((v) => [`${v.kind}:${v.ref}`, v])));
  return parFiche.get(d);
}
/** Vignette décorative : le visuel de la campagne que ce compte voit, sinon l'icône par défaut. */
export function vignetteHtml(icones, byRef, kind, id, cls = '') {
  const v = byRef?.get(`${kind}:${id}`);
  const c = cls ? ` ${cls}` : '';
  if (v) return `<span class="vis-thumb vis-img${c}" aria-hidden="true"><img src="${esc(v.url)}?v=${esc(v.v || '')}" alt="" loading="lazy" decoding="async"></span>`;
  return `<span class="vis-thumb${c}" aria-hidden="true">${iconeSvg(iconeOf(icones, kind, id))}</span>`;
}

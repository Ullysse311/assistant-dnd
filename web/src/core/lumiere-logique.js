/* Lumière du monde (3.1, lot 6, VP12) : logique pure du client (aucun DOM), testée sous Node (test/web/lumiere.test.js).
   - valeursTeintees : valeurs teintées des fonds posées sur <body> par core/lumiere.js ;
   - styleFixe : calque fixe de la météo (animations réduites, appareil lent, fond animé coupé), couleur et opacité
     données par teinteEffet (fond-vivant-logique.js). */
export const TOKENS = ['bg', 'surface', 'surface2'];
/**
 * Valeurs teintées des fonds (mélange en OKLab avec la même couleur à sa propre clarté : la clarté ne bouge pas). get(nom) lit la valeur calculée
 * d'un jeton sur <html> ; t : TEINTES[phase] de shared/lumiere.js. Pur (testé dans test/web/lumiere.test.js).
 * @param {(nom: string) => string} get @param {{ h: number, c: number, force: number }} t @param {boolean} nuit
 */
export function valeursTeintees(get, t, nuit) {
  if (!t || !(t.force > 0)) return null;
  const pc = Math.round(t.force * 100);
  const mix = (c) => `color-mix(in oklab, ${c} ${100 - pc}%, oklch(from ${c} l ${t.c} ${t.h}))`; // en oklab : pas de détour par les teintes voisines
  const out = {};
  for (const k of TOKENS) { const v = get(nuit ? `--n-${k}` : `--${k}`); if (v) out[`--${k}`] = mix(v); }
  const tex = get(nuit ? '--n-texture' : '--texture');
  const bg = get(nuit ? '--n-bg' : '--bg');
  if (tex && bg) out['--texture'] = `linear-gradient(oklch(from ${bg} l ${t.c} ${t.h} / ${pc}%), oklch(from ${bg} l ${t.c} ${t.h} / ${pc}%)), ${tex}`;
  return out;
}

/**
 * Version fixe de la météo : un calque immobile derrière le contenu (#fv-fixe, sous la matière du fond de page, jamais
 * au-dessus d'une carte), dessiné par des dégradés : fines hachures de pluie, points de neige, voile de brume. Couleur et
 * opacité la plus forte viennent de teinteEffet (fond-vivant-logique.js) : le texte posé sur le fond garde son contraste.
 * grand : motif à l'échelle de l'écran de table (vu de loin). Pur.
 * @param {{ genre: string, force: number, vent?: number }} effet @param {number[]} rgb sRGB 0..255 @param {number} a
 * @param {boolean} [grand]
 */
export function styleFixe(effet, rgb, a, grand = false) {
  const f = Math.min(0.9, Math.max(0.2, Number(effet.force) || 0.35));
  const k = Math.max(0, Math.min(1, Number(a) || 0)) * (0.55 + 0.5 * f); // ≤ a
  const c = (m) => `rgb(${rgb.map((x) => Math.round(Math.max(0, Math.min(255, Number(x) || 0)))).join(' ')} / ${Math.round(Math.min(k * m, a) * 1000) / 1000})`;
  const e = grand ? 1.8 : 1;
  if (effet.genre === 'brume') return `background:linear-gradient(to top, ${c(1)}, transparent 70%)`;
  if (effet.genre === 'neige') return `background-image:radial-gradient(circle at 30% 40%, ${c(1)} 0 ${1.6 * e}px, transparent ${2 * e}px),radial-gradient(circle at 70% 80%, ${c(0.75)} 0 ${1.2 * e}px, transparent ${1.6 * e}px);background-size:${46 * e}px ${52 * e}px, ${31 * e}px ${37 * e}px`;
  // pluie, orage, neige fondue : fines hachures inclinées par le vent
  const pente = Math.round(100 + (Number(effet.vent) || 0) * 30);
  return `background-image:repeating-linear-gradient(${pente}deg, ${c(1)} 0 ${e > 1 ? 2 : 1}px, transparent ${e > 1 ? 2 : 1}px ${Math.round(22 * e)}px);background-size:${Math.round(60 * e)}px ${Math.round(140 * e)}px`;
}

/**
 * Économie d'énergie : l'appareil n'est pas en charge et sa batterie est à 20 % ou moins (état de l'API Battery Status).
 * @param {{ charging?: boolean, level?: number } | null | undefined} b
 */
export function economieEnergie(b) {
  return !!b && b.charging === false && Number.isFinite(b.level) && Number(b.level) <= 0.2;
}

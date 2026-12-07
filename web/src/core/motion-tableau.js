/* En-têtes en plans superposés (3.0, VP18). Chaque espace a son tableau en trois plans : le ciel (astre, nuages ou
   étoiles, crêtes lointaines), le relief (silhouette propre à l'espace) et le titre (le h1 de l'écran). Au défilement,
   les plans glissent à des vitesses différentes et le titre se replie en douceur dans la barre du haut.
   - Dessin original, procédural (SVG en ligne, couleurs du thème par les feuilles de style : styles/mouvement.css « VP18 ») ;
     un même espace donne toujours le même dessin (graine fixe), dans les vingt thèmes.
   - Défilement : animations liées au défilement CSS (animation-timeline: scroll()) ; repli JavaScript (une écoute passive,
     une écriture par image) là où le navigateur ne les a pas ; tableau fixe avec « Animations : réduites/aucune ».
   - Décoratif : aria-hidden, aucun clic pris, rien à l'impression. Logique pure : tableauSvg, ridge (testées sous Node). */
import { rng } from './motion-encre.js';
import { motionLevel } from './theme.js';

const W = 1200, H = 200;
const f = (n) => Math.round(n);
/** Crête : chemin fermé de gauche à droite (somme de sinus à graine fixe), du niveau base ± amp jusqu'au bas du cadre. */
export function ridge(seed, base, amp, { steps = 48, freq = [1.3, 3.1, 7.7] } = {}) {
  const r = rng(seed);
  const ph = freq.map(() => r() * Math.PI * 2);
  const w = freq.map((_, i) => 1 / (i + 1.4));
  const tot = w.reduce((a, b) => a + b, 0);
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    let y = 0;
    freq.forEach((fq, k) => { y += Math.sin(u * Math.PI * 2 * fq + ph[k]) * w[k]; });
    pts.push([f(u * W), f(base - (y / tot) * amp)]);
  }
  return `M0 ${H}L${pts.map(([x, y]) => `${x} ${y}`).join('L')}L${W} ${H}Z`;
}
const stars = (seed, n) => { const r = rng(seed); let s = ''; for (let i = 0; i < n; i++) s += `<circle cx="${f(r() * W)}" cy="${f(44 + r() * 70)}" r="${(0.8 + r() * 1.4).toFixed(1)}"/>`; return s; };
// nuage : une base aplatie et trois bosses (cercles), dans la bande visible du cadre (le haut est rogné en largeur)
const clouds = (seed, n) => {
  const r = rng(seed); let s = '';
  for (let i = 0; i < n; i++) {
    const x = f(560 + r() * 560), y = f(78 + r() * 26), w = f(70 + r() * 60), h = f(w / 7);
    s += `<ellipse cx="${x}" cy="${y}" rx="${f(w / 2)}" ry="${f(h * 0.6)}"/><circle cx="${f(x - w * 0.18)}" cy="${f(y - h * 0.5)}" r="${f(w * 0.16)}"/><circle cx="${f(x + w * 0.05)}" cy="${f(y - h * 0.9)}" r="${f(w * 0.2)}"/><circle cx="${f(x + w * 0.25)}" cy="${f(y - h * 0.4)}" r="${f(w * 0.13)}"/>`;
  }
  return s;
};
const pine = (x, base, h) => `<path d="M${x} ${base - h}l${f(h / 4)} ${f(h * 0.45)}h-${f(h / 9)}l${f(h / 5)} ${f(h * 0.4)}h-${f(h * 0.62)}l${f(h / 5)} -${f(h * 0.4)}h-${f(h / 9)}z"/>`;
const tower = (x, base, w, h, roof = true) => `<path d="M${x} ${base}V${base - h}h${w}V${base}z"/>${roof ? `<path d="M${x - 3} ${base - h}l${f(w / 2) + 3} -${f(w * 1.1)}l${f(w / 2) + 3} ${f(w * 1.1)}z"/>` : `<path d="M${x - 2} ${base - h}h${w + 4}v-6h-${f(w / 5)}v4h-${f(w / 5)}v-4h-${f(w / 5)}v4h-${f(w / 5)}v-4h-${f(w / 5)}z"/>`}`;
const windowAt = (x, y, w = 5, h = 7) => `<rect class="mvt-t-feu" x="${x}" y="${y}" width="${w}" height="${h}" rx="1"/>`;

/** Relief et décor de chaque espace (graines fixes : même dessin à chaque fois). */
const SCENES = {
  // Ce soir : collines au crépuscule, l'auberge dont les fenêtres s'allument, la fumée de la cheminée
  soir: { night: true, far: ['soir-l', 128, 26], near: ['soir-p', 166, 16], extra: () => `<path d="M930 168V132l40-28 40 28v36z"/><path d="M986 116v-18h10v26z"/>${windowAt(950, 142)}${windowAt(984, 142)}<path class="mvt-t-fumee" d="M991 96c-6-10 6-14 0-24s6-14 2-22" fill="none" stroke-width="3" stroke-linecap="round"/>` },
  // Personnage : pics et le sentier qui y grimpe
  perso: { far: ['perso-l', 110, 50, [2.2, 4.4, 9]], near: ['perso-p', 170, 14], extra: () => '<path class="mvt-t-trait" d="M920 200c30-20-10-30 30-44s-6-26 40-38" fill="none" stroke-width="4" stroke-linecap="round" stroke-dasharray="2 9"/>' },
  // Compagnie : la ville et ses tours (la base commune)
  compagnie: { far: ['cie-l', 134, 18], near: ['cie-p', 176, 8], extra: () => `${tower(880, 178, 26, 64)}${tower(914, 178, 40, 40, false)}${tower(962, 178, 22, 82)}${tower(992, 178, 34, 46)}${tower(1034, 178, 20, 58)}${windowAt(969, 124, 6, 9)}${windowAt(928, 150)}` },
  // Marches : montagnes lointaines et forêt de sapins
  marches: { far: ['mar-l', 104, 46, [1.7, 3.9, 8.3]], near: ['mar-p', 172, 10], extra: () => { const r = rng('mar-sapins'); let s = ''; for (let i = 0; i < 9; i++) s += pine(f(620 + i * 64 + r() * 26), 182, f(26 + r() * 22)); return s; } },
  // Antre du MJ : nuit, crêtes et la tour isolée
  mj: { night: true, far: ['mj-l', 120, 34], near: ['mj-p', 172, 20, [2.5, 5.2, 11]], extra: () => `${tower(980, 176, 28, 96, false)}${windowAt(990, 104, 6, 10)}` },
  // Plus : collines douces, l'arbre seul et le poteau indicateur
  plus: { far: ['plus-l', 132, 20], near: ['plus-p', 168, 12], extra: () => '<path d="M900 170c0-30 2-52-2-66 14 6 18-10 30-6 10-12 30-2 26 12 16 4 10 26-6 24-8 10-26 6-30-2-6 4-14 4-16-2v40z"/><path d="M1020 170v-42h4v42zM1004 132h34l6 5-6 5h-34z"/>' },
};
export const TABLEAU_SPACES = Object.freeze(Object.keys(SCENES));
const cache = new Map();
/** SVG du tableau d'un espace : ciel (et crêtes lointaines), relief, deux groupes animés séparément. '' si inconnu. */
export function tableauSvg(space) {
  if (!SCENES[space]) return '';
  if (cache.has(space)) return cache.get(space);
  const s = SCENES[space];
  const sky = `<g class="mvt-t-ciel">${s.night ? `<circle class="mvt-t-astre" cx="1120" cy="54" r="16"/><g class="mvt-t-etoiles">${stars(space, 26)}</g>` : `<circle class="mvt-t-astre" cx="1100" cy="64" r="22"/><g class="mvt-t-nuages">${clouds(space, 3)}</g>`}<path class="mvt-t-loin" d="${ridge(s.far[0], s.far[1], s.far[2], s.far[3] ? { freq: s.far[3] } : {})}"/></g>`;
  const near = `<g class="mvt-t-relief"><path d="${ridge(s.near[0], s.near[1], s.near[2], s.near[3] ? { freq: s.near[3] } : {})}"/>${s.extra()}</g>`;
  // ancré à droite : le titre de l'écran est à gauche, le décor (auberge, tours, arbre) à droite, même au téléphone
  const svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMaxYMax slice" focusable="false">${sky}${near}</svg>`;
  cache.set(space, svg);
  return svg;
}
/** Écrans sans tableau (pleine page, impression, écran de table, carte). */
const NO_TABLEAU = new Set(['imprimer', 'tv', 'carte', 'notfound']);
/** HTML du tableau à poser en tête de #view (core/app.js), ou '' (écran nu, hors espace). */
export function tableauHtml(space, viewId) {
  if (!space || NO_TABLEAU.has(viewId)) return '';
  const svg = tableauSvg(space);
  return svg ? `<div class="mvt-tableau" data-key="mvt-t-${space}" data-space="${space}" aria-hidden="true"><div class="mvt-t-in">${svg}</div></div>` : '';
}

// ------------------------------------------------------------ repli JavaScript du défilement
let fallback = null;
const supportsScrollTimeline = () => typeof CSS !== 'undefined' && CSS.supports?.('animation-timeline: scroll()');
/** Repli des animations liées au défilement (navigateurs qui ne les ont pas) : une écoute, une écriture par image. */
export function installTableau() {
  if (fallback !== null || typeof window === 'undefined') return;
  fallback = !supportsScrollTimeline();
  if (!fallback) return;
  let frame = 0;
  const apply = () => {
    frame = 0;
    const y = Math.max(0, Math.min(240, scrollY));
    const on = motionLevel() === 'normal';
    const t = document.querySelector('#view > .mvt-tableau');
    if (t) {
      const sky = t.querySelector('.mvt-t-ciel'), near = t.querySelector('.mvt-t-relief');
      if (sky) sky.style.transform = on && y ? `translateY(${(y * 0.45).toFixed(1)}px)` : '';
      if (near) near.style.transform = on && y ? `translateY(${(y * 0.2).toFixed(1)}px)` : '';
    }
    const h = document.querySelector('#view :is(.view-h, .wk-head) h1');
    if (h) h.style.opacity = on && y > 20 ? String(Math.max(0.2, 1 - (y - 20) / 140).toFixed(2)) : '';
    document.getElementById('top')?.classList.toggle('mvt-plie', on && y > 90);
  };
  window.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(apply); }, { passive: true });
}

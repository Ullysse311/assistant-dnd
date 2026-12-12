/* Fond vivant (3.1, lot 6, VP19, chantier monde-atlas) : la partie pure (testée sous Node) : quel effet pour quelle
   famille de thème ou quelle météo, ses couleurs, et l'opacité la plus forte permise pour que le texte posé sur le fond
   de page (--bg-ink, --bg-muted sur --bg) garde son contraste : jamais sous AA (4,5:1), jamais plus de 20 % de perte. */

/** Modes du shader (l'indice est passé tel quel à uMode). */
export const MODES = ['lumiere', 'etoiles', 'poussiere-or', 'nuages', 'braises', 'aurore', 'brume', 'rayon', 'pluie', 'orage', 'neige', 'neige-fondue'];
/** Effet de chaque famille de thème (8 familles, docs/DIRECTION_ARTISTIQUE.md). */
export const PAR_FAMILLE = Object.freeze({
  registre: 'lumiere', // une lumière douce qui passe
  'registre-nuit': 'etoiles', // ciel étoilé
  grimoire: 'poussiere-or', // poussière dorée qui monte des pages
  atlas: 'nuages', // ombres de nuages qui glissent sur la carte
  forge: 'braises',
  feerique: 'aurore',
  'antre-mj': 'brume',
  taverne: 'rayon', // poussière dans un rayon de lumière
  // apparences 4.0 (famille = apparence, « @nuit » pour la nuit ; sans entrée de nuit, celle du jour sert)
  topo: 'nuages', // ombres de nuages sur la carte d'altitude
  'topo@nuit': 'etoiles',
  'taille-douce': 'lumiere',
  'taille-douce@nuit': 'etoiles',
  enseigne: 'rayon', // la poussière dans le rayon de la fenêtre de la taverne
  carnet: 'lumiere', // taches de soleil du sous-bois
  'carnet@nuit': 'brume',
  codex: 'poussiere-or', // poussière d'or qui monte des pages enluminées
});
const METEO = { pluie: 'pluie', orage: 'orage', neige: 'neige', 'neige-fondue': 'neige-fondue', brume: 'brume' };
/** Opacité la plus forte de chaque mode (avant la limite de contraste). */
const ALPHA = { lumiere: 0.1, etoiles: 0.55, 'poussiere-or': 0.3, nuages: 0.07, braises: 0.5, aurore: 0.16, brume: 0.14, rayon: 0.3, pluie: 0.32, orage: 0.34, neige: 0.5, 'neige-fondue': 0.4 };
// couleurs sRGB (0..255) : [sur fond sombre, sur fond clair] ; deux teintes (la seconde pour l'aurore, le cœur des braises, l'éclair)
const COULEURS = {
  lumiere: [[255, 240, 205], [255, 246, 220]],
  etoiles: [[255, 248, 228], [120, 130, 170]],
  'poussiere-or': [[236, 200, 120], [176, 132, 52]],
  nuages: [[150, 160, 180], [70, 80, 100]],
  braises: [[255, 140, 50], [196, 84, 24]],
  aurore: [[90, 232, 172], [40, 150, 120]],
  brume: [[200, 206, 218], [255, 255, 255]],
  rayon: [[255, 214, 150], [255, 236, 190]],
  pluie: [[170, 192, 220], [72, 92, 124]],
  orage: [[170, 192, 220], [72, 92, 124]],
  neige: [[242, 246, 255], [140, 160, 192]],
  'neige-fondue': [[200, 214, 234], [96, 116, 148]],
};
const COULEURS2 = { aurore: [[176, 120, 255], [120, 80, 200]], braises: [[255, 224, 150], [230, 150, 60]], orage: [[236, 240, 255], [255, 255, 255]] };

/**
 * Ce que le fond montre : { mode, indice, force, vent } d'après la demande ({ meteo: effet } ou { famille }), ou null.
 * @param {null | { meteo?: { genre: string | null, force?: number, vent?: number }, famille?: string }} v
 */
export function modeDe(v) {
  if (!v) return null;
  const g = v.meteo?.genre;
  const f = v.famille || '';
  const mode = g ? METEO[g] : PAR_FAMILLE[f] || PAR_FAMILLE[f.split('@')[0]] || null;
  if (!mode) return null;
  const borne = (x, d) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : d);
  return { mode, indice: MODES.indexOf(mode), force: g ? borne(v.meteo.force, 0.6) : 0.5, vent: g ? borne(v.meteo.vent, 0) : 0.1 };
}

/** Couleurs d'un mode (sRGB 0..1) selon que le fond est sombre. @param {string} mode @param {boolean} sombre */
export function couleursDe(mode, sombre) {
  const i = sombre ? 0 : 1;
  const c = (COULEURS[mode] || COULEURS.lumiere)[i];
  const c2 = (COULEURS2[mode] || COULEURS[mode] || COULEURS.lumiere)[i];
  return { c: c.map((x) => x / 255), c2: c2.map((x) => x / 255), alpha: ALPHA[mode] ?? 0.1 };
}

// ------------------------------------------------------------ contraste (WCAG 2)
const lin = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
/** Luminance relative d'une couleur sRGB [r, g, b] (0..255). */
export const luminance = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
/** Rapport de contraste entre deux couleurs sRGB (0..255). */
export function contraste(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
/** Couleur du fond sous un effet d'opacité a (mélange du navigateur, en sRGB). */
export const melange = (fond, fx, a) => fond.map((x, i) => x * (1 - a) + fx[i] * a);
/** Contraste plancher d'un texte : jamais sous AA (4,5), jamais plus de 20 % de perte ; s'il est déjà sous AA, aucune perte. */
export const plancher = (c0) => (c0 <= 4.5 ? c0 : Math.max(4.5, c0 * 0.8));

/**
 * Opacité la plus forte (≤ max) d'un effet de couleur fx sur le fond, qui garde chaque texte au-dessus de son plancher
 * pour toute opacité de 0 à elle (un pixel du fond peut prendre n'importe quelle opacité jusqu'à la plus forte).
 * Toutes les couleurs en sRGB 0..255. Parcours par paliers de max/64.
 * @param {number[]} fond @param {number[][]} textes @param {number[]} fx @param {number} max
 */
export function alphaSur(fond, textes, fx, max) {
  const planchers = textes.map((t) => plancher(contraste(t, fond)));
  const ok = (a) => textes.every((t, i) => contraste(t, melange(fond, fx, a)) >= planchers[i] - 1e-6);
  let bon = 0;
  for (let k = 1; k <= 64; k++) { const a = (max * k) / 64; if (!ok(a)) break; bon = a; }
  return Math.floor(bon * 1000) / 1000;
}

/**
 * Couleurs et opacité la plus forte d'un effet sur le fond réel : fond et textes en sRGB 0..255 (null : inconnus, alors
 * à peine visible). sombre : repli quand le fond est inconnu. Pur.
 * @param {string} mode @param {number[] | null} fond @param {number[][]} textes @param {boolean} [sombre]
 * @returns {{ c: number[], c2: number[], a: number }} c, c2 en sRGB 0..1
 */
export function teinteEffet(mode, fond, textes, sombre = false) {
  const k = couleursDe(mode, fond ? luminance(fond) < 0.18 : sombre);
  let a = k.alpha;
  if (fond && textes.length) a = Math.min(alphaSur(fond, textes, k.c.map((x) => x * 255), a), alphaSur(fond, textes, k.c2.map((x) => x * 255), a));
  else a = Math.min(a, 0.05);
  return { c: k.c, c2: k.c2, a };
}

/** Qualités : échelle du canvas (part de la taille CSS) et nombre de couches. */
export const QUALITES = [{ echelle: 0.5, couches: 2 }, { echelle: 0.34, couches: 1 }];
export const IPS_MIN = 50;
/**
 * Décision après une mesure d'images par seconde : garder, baisser la qualité, ou s'arrêter (appareil trop lent).
 * @param {number} ips @param {number} qualite indice dans QUALITES
 * @returns {'garder' | 'baisser' | 'arreter'}
 */
export function decision(ips, qualite) {
  if (ips >= IPS_MIN) return 'garder';
  return qualite + 1 < QUALITES.length ? 'baisser' : 'arreter';
}

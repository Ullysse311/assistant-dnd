/* 4.0 (chantier cartes-v4-2) : la MATIÈRE de chaque encre (ce qui fait qu'on la reconnaît sur une vignette de 300 px) et
   le cadre de la feuille. Le papier est un motif SVG (une tuile calculée une fois, répétée par le navigateur) : planches
   de chêne blond veinées (enseigne, jour), ardoise essuyée au chiffon (enseigne, nuit), papier quadrillé aligné sur les
   cases (carnet), vélin taché et bruni sur les bords (codex), fibres d'un papier d'imprimeur (taille-douce), papier lisse
   (topo). Le cadre : cadre gradué noir et blanc d'une carte topographique, double filet gravé, cadre de bois d'une ardoise
   d'auberge, bordure ornée à double filet d'or (codex). Aucun filtre SVG (coûteux sur un téléphone) : des tracés.
   Dessins originaux, déterministes (même carte, même encre → même dessin). */
import { h01, poisson } from '../../../shared/cartographie.js';

const f = (v) => String(Math.round(v * 100) / 100);
/** Unité de dessin d'une carte : une case carrée, ou la largeur utile d'un hexagone. */
export const uniteCarte = (m) => (m.kind === 'square' ? m.cell : m.cell * 1.55);
const R = (k, n) => h01((Math.imul(k + 11, 2654435761) ^ Math.imul(n + 3, 40503)) | 0);
/** Copies d'un tracé décalées d'une tuile (le motif se raccorde sans couture). */
const enrouler = (W, H, dessin) => { let d = ''; for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) d += dessin(dx, dy); return d; };

// ------------------------------------------------------------ tuiles
/** Chêne blond : trois planches par tuile, joints décalés, veines ondulées (périodiques : raccord parfait), nœuds. */
function tuileBois(id, U) {
  const W = U * 18, Hp = U * 2.2, H = Hp * 3, N = 60;
  let joints = '', veines = '', noeuds = '';
  for (let p = 0; p < 3; p++) {
    const y0 = p * Hp;
    joints += `M0 ${f(y0)}H${f(W)}`;
    const jx = (0.18 + 0.29 * p) * W;
    joints += `M${f(jx)} ${f(y0)}V${f(y0 + Hp)}`;
    const nk = 8;
    for (let k = 0; k < nk; k++) {
      const base = y0 + Hp * (0.08 + (0.84 * k) / (nk - 1));
      const a1 = U * (0.03 + 0.06 * R(p * 31 + k, 1)), a2 = U * (0.015 + 0.03 * R(p * 31 + k, 2));
      const n1 = 1 + Math.floor(R(p * 31 + k, 3) * 2), n2 = 3 + Math.floor(R(p * 31 + k, 4) * 3);
      const p1 = R(p * 31 + k, 5) * 6.283, p2 = R(p * 31 + k, 6) * 6.283;
      let d = '';
      for (let t = 0; t <= N; t++) {
        const x = (W * t) / N, u = (6.2832 * x) / W;
        const y = Math.max(y0 + U * 0.04, Math.min(y0 + Hp - U * 0.04, base + a1 * Math.sin(n1 * u + p1) + a2 * Math.sin(n2 * u + p2)));
        d += `${t ? 'L' : 'M'}${f(x)} ${f(y)}`;
      }
      veines += d;
    }
    // un nœud par planche : anneaux d'ellipses
    const kx = (0.55 + 0.3 * R(p, 9)) * W * (p === 1 ? 0.5 : 1), ky = y0 + Hp * (0.35 + 0.3 * R(p, 10));
    for (let a = 1; a <= 3; a++) noeuds += `M${f(kx - U * 0.32 * a)} ${f(ky)}a${f(U * 0.32 * a)} ${f(U * 0.09 * a)} 0 1 0 ${f(U * 0.64 * a)} 0a${f(U * 0.32 * a)} ${f(U * 0.09 * a)} 0 1 0 ${f(-U * 0.64 * a)} 0`;
  }
  return `<pattern id="${id}" width="${f(W)}" height="${f(H)}" patternUnits="userSpaceOnUse"><path class="c42-pv" stroke-width="${f(U * 0.028)}" d="${veines}"/><path class="c42-pv" stroke-width="${f(U * 0.03)}" d="${noeuds}"/><path class="c42-pj" stroke-width="${f(U * 0.06)}" d="${joints}"/></pattern>`;
}
/** Ardoise : traces de chiffon (larges arcs de poussière de craie), points de craie. */
function tuileArdoise(id, U) {
  const W = U * 14, H = U * 14;
  let traces = '';
  const arcs = [];
  for (let k = 0; k < 7; k++) {
    const cx = R(k, 1) * W, cy = R(k, 2) * H, r = U * (1.6 + 4 * R(k, 3)), a0 = R(k, 4) * 6.283, da = 0.7 + 1.3 * R(k, 5);
    arcs.push({ cx, cy, r, a0, da, w: U * (0.4 + 1.2 * R(k, 6)), o: 0.014 + 0.022 * R(k, 7) });
  }
  for (const a of arcs) {
    const d = enrouler(W, H, (dx, dy) => {
      let s = '';
      for (let t = 0; t <= 14; t++) { const g = a.a0 + (a.da * t) / 14, rr = a.r * (1 + 0.08 * Math.sin(t * 0.9)); s += `${t ? 'L' : 'M'}${f(a.cx + dx + Math.cos(g) * rr)} ${f(a.cy + dy + Math.sin(g) * rr)}`; }
      return s;
    });
    traces += `<path class="c42-pa" stroke-opacity="${f(a.o)}" stroke-width="${f(a.w)}" d="${d}"/>`;
  }
  const pts = poisson(W, H, U * 0.55, 0x51a7e);
  let points = '';
  pts.forEach(([x, y], k) => { const r = U * (0.012 + 0.025 * R(k, 8)); points += `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0`; });
  return `<pattern id="${id}" width="${f(W)}" height="${f(H)}" patternUnits="userSpaceOnUse">${traces}<path class="c42-pp" d="${points}"/></pattern>`;
}
/** Papier quadrillé : une ligne par case, une plus marquée toutes les cinq, alignées sur les cases de la carte. */
function tuileQuadrille(id, U, ox, oy) {
  const T = U * 5;
  let fin = '';
  for (let k = 1; k < 5; k++) fin += `M${f(k * U)} 0V${f(T)}M0 ${f(k * U)}H${f(T)}`;
  return `<pattern id="${id}" x="${f(ox)}" y="${f(oy)}" width="${f(T)}" height="${f(T)}" patternUnits="userSpaceOnUse"><path class="c42-qf" stroke-width="${f(U * 0.022)}" d="${fin}"/><path class="c42-qg" stroke-width="${f(U * 0.035)}" d="M0 0V${f(T)}M0 0H${f(T)}"/></pattern>`;
}
/** Vélin : taches (rousseurs), fibres et grain ; le bord bruni est un dégradé sur toute la feuille (velinBords). */
function tuileVelin(id, U) {
  const W = U * 15, H = U * 15;
  let taches = '';
  for (let k = 0; k < 9; k++) {
    const cx = R(k, 21) * W, cy = R(k, 22) * H, rx = U * (0.3 + 1.4 * R(k, 23)), ry = rx * (0.5 + 0.5 * R(k, 24)), o = 0.018 + 0.03 * R(k, 25);
    taches += `<path class="c42-vt" fill-opacity="${f(o)}" d="${enrouler(W, H, (dx, dy) => `M${f(cx + dx - rx)} ${f(cy + dy)}a${f(rx)} ${f(ry)} 0 1 0 ${f(2 * rx)} 0a${f(rx)} ${f(ry)} 0 1 0 ${f(-2 * rx)} 0`)}"/>`;
  }
  let fibres = '';
  for (let k = 0; k < 40; k++) {
    const x = R(k, 31) * W, y = R(k, 32) * H, a = R(k, 33) * 6.283, l = U * (0.2 + 0.5 * R(k, 34));
    fibres += enrouler(W, H, (dx, dy) => `M${f(x + dx)} ${f(y + dy)}q${f(Math.cos(a + 0.6) * l * 0.5)} ${f(Math.sin(a + 0.6) * l * 0.5)} ${f(Math.cos(a) * l)} ${f(Math.sin(a) * l)}`);
  }
  return `<pattern id="${id}" width="${f(W)}" height="${f(H)}" patternUnits="userSpaceOnUse">${taches}<path class="c42-vf" stroke-width="${f(U * 0.02)}" d="${fibres}"/></pattern>`;
}
/** Fibres d'un papier d'imprimeur (taille-douce) : à peine visibles. */
function tuileFibres(id, U) {
  const W = U * 10, H = U * 10;
  let d = '';
  for (let k = 0; k < 34; k++) {
    const x = R(k, 41) * W, y = R(k, 42) * H, a = R(k, 43) * 6.283, l = U * (0.15 + 0.35 * R(k, 44));
    d += enrouler(W, H, (dx, dy) => `M${f(x + dx)} ${f(y + dy)}q${f(Math.cos(a + 0.8) * l * 0.5)} ${f(Math.sin(a + 0.8) * l * 0.5)} ${f(Math.cos(a) * l)} ${f(Math.sin(a) * l)}`);
  }
  return `<pattern id="${id}" width="${f(W)}" height="${f(H)}" patternUnits="userSpaceOnUse"><path class="c42-ff" stroke-width="${f(U * 0.018)}" d="${d}"/></pattern>`;
}

/**
 * Définitions du papier d'une encre (motif, dégradé des bords) : à mettre dans le <defs> de la carte.
 * Renvoie '' pour un papier lisse.
 */
export function papierDefs(key, e, m) {
  const U = uniteCarte(m), id = `${key}-c42-papier`;
  const g = e.papier.grain;
  let out = '';
  if (g === 'bois') out = tuileBois(id, U);
  else if (g === 'ardoise') out = tuileArdoise(id, U);
  else if (g === 'quadrille') out = tuileQuadrille(id, U, m.kind === 'square' ? m.ox || 0 : 0, m.kind === 'square' ? m.oy || 0 : 0);
  else if (g === 'velin') out = tuileVelin(id, U);
  else if (g === 'fibres' || g === 'aquarelle') out = tuileFibres(id, U);
  if (g === 'velin' || g === 'bois' || g === 'ardoise') {
    // bords brunis (vélin), assombris (planche, ardoise) : un dégradé radial sur la feuille
    out += `<radialGradient id="${key}-c42-bords" cx="50%" cy="50%" r="72%"><stop offset="55%" class="c42-b0"/><stop offset="100%" class="c42-b1"/></radialGradient>`;
  }
  return out;
}
/** Couche du papier, sous le dessin (le sol des salles le laisse voir selon l'encre). */
export function papierDessous(key, e, m) {
  if (!['bois', 'ardoise', 'quadrille', 'velin', 'fibres', 'aquarelle'].includes(e.papier.grain)) return '';
  return `<rect class="c42-papier c42-p-${e.papier.grain}" x="0" y="0" width="${f(m.width)}" height="${f(m.height)}" fill="url(#${key}-c42-papier)"/>`;
}
/** Matière par-dessus le dessin (régions : le papier transparaît sous les aplats ; bords brunis de la feuille). */
export function papierDessus(key, e, m, { region = false } = {}) {
  const g = e.papier.grain;
  let out = '';
  if (region && ['bois', 'ardoise', 'velin', 'quadrille'].includes(g)) out += `<rect class="c42-papier c42-pd-${g}" x="0" y="0" width="${f(m.width)}" height="${f(m.height)}" fill="url(#${key}-c42-papier)" pointer-events="none"/>`;
  if (g === 'velin' || g === 'bois' || g === 'ardoise') out += `<rect class="c42-bords" x="0" y="0" width="${f(m.width)}" height="${f(m.height)}" fill="url(#${key}-c42-bords)" pointer-events="none"/>`;
  return out;
}

// ------------------------------------------------------------ cadre de la feuille
/**
 * Cadre de la feuille selon l'encre : gradué (topo), double filet (taille-douce), cadre de bois (ardoise), orné à
 * double filet d'or (codex). Posé au bord de la carte (les cases du bord d'un souterrain sont de la roche).
 */
export function bordureSvg(key, e, m) {
  const st = e.dessin.bordure;
  if (st === 'aucune') return '';
  const U = uniteCarte(m), W = m.width, H = m.height;
  const cadre = (i) => `M${f(i)} ${f(i)}H${f(W - i)}V${f(H - i)}H${f(i)}Z`;
  if (st === 'graduee') {
    // cadre de carte topographique : marge blanche, barre graduée noire et blanche (5 cases par segment), filet fin
    const b = U * 0.26, i0 = U * 0.16, pas = U * 5;
    let noir = '';
    const segs = (x0, y0, x1, y1, horiz) => {
      const L = horiz ? x1 - x0 : y1 - y0;
      for (let k = 0, s = 0; s < L; k++, s += pas) {
        if (k % 2) continue;
        const l = Math.min(pas, L - s);
        noir += horiz ? `M${f(x0 + s)} ${f(y0)}h${f(l)}v${f(b)}h${f(-l)}z` : `M${f(x0)} ${f(y0 + s)}v${f(l)}h${f(b)}v${f(-l)}z`;
      }
    };
    segs(i0, i0, W - i0, 0, true); segs(i0, H - i0 - b, W - i0, 0, true);
    segs(i0, i0, 0, H - i0, false); segs(W - i0 - b, i0, 0, H - i0, false);
    return `<g class="c42-cadre c42-cadre-graduee" pointer-events="none"><path class="c42-marge" fill-rule="evenodd" d="M0 0H${f(W)}V${f(H)}H0Z${cadre(i0)}"/><path class="c42-cb" d="${cadre(i0)}${cadre(i0 + b)}" fill-rule="evenodd"/><path class="c42-cn" d="${noir}"/><path class="c42-cl" stroke-width="${f(U * 0.03)}" d="${cadre(i0)}${cadre(i0 + b)}"/></g>`;
  }
  if (st === 'double') {
    const i1 = U * 0.22, i2 = U * 0.46;
    return `<g class="c42-cadre c42-cadre-double" pointer-events="none"><path class="c42-marge" fill-rule="evenodd" d="M0 0H${f(W)}V${f(H)}H0Z${cadre(i1)}"/><path class="c42-cl" stroke-width="${f(U * 0.13)}" d="${cadre(i1)}"/><path class="c42-cl" stroke-width="${f(U * 0.035)}" d="${cadre(i2)}"/></g>`;
  }
  if (st === 'ardoise') {
    // cadre de bois d'une ardoise d'auberge : planche, veine, ombre portée sur l'ardoise
    const b = U * 0.48;
    let veine = '';
    for (const k of [0.3, 0.62]) veine += cadre(b * k);
    return `<g class="c42-cadre c42-cadre-ardoise" pointer-events="none"><path class="c42-bois" fill-rule="evenodd" d="M0 0H${f(W)}V${f(H)}H0Z${cadre(b)}"/><path class="c42-boisv" stroke-width="${f(U * 0.03)}" d="${veine}"/><path class="c42-boiso" stroke-width="${f(U * 0.12)}" d="${cadre(b + U * 0.06)}"/><path class="c42-boisl" stroke-width="${f(U * 0.03)}" d="${cadre(b)}"/></g>`;
  }
  // codex : filet brun, double filet d'or, filet brun ; losanges vermillon aux coins et au milieu des côtés
  const a = U * 0.14, g1 = U * 0.28, g2 = U * 0.4, c = U * 0.54;
  let los = '';
  const losange = (x, y, r) => `M${f(x)} ${f(y - r)}L${f(x + r)} ${f(y)}L${f(x)} ${f(y + r)}L${f(x - r)} ${f(y)}Z`;
  for (const [x, y] of [[g2 / 2 + g1 / 2, g2 / 2 + g1 / 2], [W - g2 / 2 - g1 / 2, g2 / 2 + g1 / 2], [g2 / 2 + g1 / 2, H - g2 / 2 - g1 / 2], [W - g2 / 2 - g1 / 2, H - g2 / 2 - g1 / 2]]) los += losange(x, y, U * 0.3);
  const mid = (g1 + g2) / 2;
  for (const [x, y] of [[W / 2, mid], [W / 2, H - mid], [mid, H / 2], [W - mid, H / 2]]) los += losange(x, y, U * 0.2);
  return `<g class="c42-cadre c42-cadre-ornee" pointer-events="none"><path class="c42-marge" fill-rule="evenodd" d="M0 0H${f(W)}V${f(H)}H0Z${cadre(a)}"/><path class="c42-cl" stroke-width="${f(U * 0.035)}" d="${cadre(a)}${cadre(c)}"/><path class="c42-or" stroke-width="${f(U * 0.05)}" d="${cadre(g1)}${cadre(g2)}"/><path class="c42-los" stroke-width="${f(U * 0.04)}" d="${los}"/></g>`;
}

/** Règles des classes du papier et du cadre (ajoutées aux règles du SVG : écran et export PNG). */
export const PAPIER_RULES = `
.c42-papier{pointer-events:none}
.c42-pv{fill:none;stroke:var(--ct-paperg);stroke-opacity:.26;stroke-linecap:round}
.c42-pj{fill:none;stroke:var(--ct-paperg);stroke-opacity:.5}
.c42-pa{fill:none;stroke:var(--ct-paperg);stroke-linecap:round}
.c42-pp{fill:var(--ct-paperg);fill-opacity:.22}
.c42-qf{fill:none;stroke:var(--ct-paperg);stroke-opacity:.55}
.c42-qg{fill:none;stroke:var(--ct-paperg);stroke-opacity:.95}
.c42-vt{fill:var(--ct-paperg)}
.c42-vf{fill:none;stroke:var(--ct-paperg);stroke-opacity:.16;stroke-linecap:round}
.c42-ff{fill:none;stroke:var(--ct-paperg);stroke-opacity:.12;stroke-linecap:round}
.c42-pd-bois{opacity:.55}.c42-pd-ardoise{opacity:.8}.c42-pd-velin{opacity:.7}.c42-pd-quadrille{opacity:.35}
.c42-b0{stop-color:var(--ct-paperg);stop-opacity:0}
.c42-b1{stop-color:var(--ct-paperg);stop-opacity:.3}
.c42-marge{fill:var(--ct-paper)}
.c42-cb{fill:var(--ct-paper)}
.c42-cn{fill:var(--ct-ink)}
.c42-cl{fill:none;stroke:var(--ct-ink)}
.c42-or{fill:none;stroke:var(--ct-gold)}
.c42-los{fill:var(--ct-num);stroke:var(--ct-gold);stroke-linejoin:round}
.c42-bois{fill:#7A5232}
.c42-boisv{fill:none;stroke:#4E321C;stroke-opacity:.6}
.c42-boiso{fill:none;stroke:#000;stroke-opacity:.35}
.c42-boisl{fill:none;stroke:#3A2414}
`;

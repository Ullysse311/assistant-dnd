/* 4.0 (chantier cartes-v4-2) : le brouillard de chaque encre (vue des joueurs). Topo : feuille « non levée », blanche,
   marquée à la main ; taille-douce : hachures gravées (le motif d'avant) ; enseigne : ardoise effacée au chiffon (jour :
   planche passée au lavis brun) ; carnet : papier vierge crayonné à grands traits ; codex : vélin pâli, piqué. Le bord
   est doux : trois passes du bord, de plus en plus larges et légères (aucun filtre SVG : un téléphone dessine vite).
   Dessins originaux et déterministes (même carte, même encre → même brouillard). */
import { h01 } from '../../../shared/cartographie.js';
import { uniteCarte } from './_carte-papier.js';

const f = (v) => String(Math.round(v * 100) / 100);
const R = (k, n) => h01((Math.imul(k + 29, 2654435761) ^ Math.imul(n + 7, 40503)) | 0);
const enrouler = (W, H, dessin) => { let d = ''; for (const dx of [-W, 0, W]) for (const dy of [-H, 0, H]) d += dessin(dx, dy); return d; };
const echap = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Style de brouillard de l'encre (« hachures » : le motif gravé d'avant). */
export const styleBrouillard = (e) => e?.brouillard?.style || 'hachures';

/** Motif du brouillard de l'encre (id `${key}-c42-fog`) ; '' pour les hachures (motif commun). */
export function brouillardDefs(key, e, m, o = {}) {
  const st = styleBrouillard(e);
  const U = uniteCarte(m);
  const id = `${key}-c42-fog`;
  if (st === 'non-leve') {
    // feuille non levée : « non levé » en italique, en quinconce, et de rares points de nivellement
    const W = U * 9, H = U * 6, txt = echap(o.t ? o.t('c42.fog.nonleve') : o.lang === 'en' ? 'unsurveyed' : 'non levé');
    // 4.0 premium : sans les mots (o.texte === false : carte héroïque, encart du wiki), qu'un cadrage couperait au bord
    if (o.texte === false) return `<pattern id="${id}" width="${f(W)}" height="${f(H)}" patternUnits="userSpaceOnUse"><path class="c42-fogpt" d="M${f(U * 3.6)} ${f(U * 3.1)}h${f(U * 0.12)}M${f(U * 8.1)} ${f(U * 1.2)}h${f(U * 0.12)}M${f(U * 1.4)} ${f(U * 5.2)}h${f(U * 0.12)}"/></pattern>`;
    return `<pattern id="${id}" width="${f(W)}" height="${f(H)}" patternUnits="userSpaceOnUse"><text class="c42-fogtx" x="${f(U * 0.7)}" y="${f(U * 1.8)}" font-size="${f(U * 0.6)}">${txt}</text><text class="c42-fogtx" x="${f(U * 5.2)}" y="${f(U * 4.8)}" font-size="${f(U * 0.6)}">${txt}</text><path class="c42-fogpt" d="M${f(U * 3.6)} ${f(U * 3.1)}h${f(U * 0.12)}M${f(U * 8.1)} ${f(U * 1.2)}h${f(U * 0.12)}"/></pattern>`;
  }
  if (st === 'ardoise') {
    // ardoise effacée : grands arcs de chiffon, craie restée dans les coins
    const W = U * 11, H = U * 11;
    let s = '';
    for (let k = 0; k < 6; k++) {
      const cx = R(k, 1) * W, cy = R(k, 2) * H, r = U * (2 + 3.5 * R(k, 3)), a0 = R(k, 4) * 6.283, da = 1 + 1.6 * R(k, 5);
      const d = enrouler(W, H, (dx, dy) => { let p = ''; for (let t = 0; t <= 16; t++) { const g = a0 + (da * t) / 16; p += `${t ? 'L' : 'M'}${f(cx + dx + Math.cos(g) * r)} ${f(cy + dy + Math.sin(g) * r * 0.8)}`; } return p; });
      s += `<path class="c42-fogl" stroke-opacity="${f(0.08 + 0.12 * R(k, 6))}" stroke-width="${f(U * (0.7 + 1.1 * R(k, 7)))}" d="${d}"/>`;
    }
    return `<pattern id="${id}" width="${f(W)}" height="${f(H)}" patternUnits="userSpaceOnUse">${s}</pattern>`;
  }
  if (st === 'papier') {
    // papier vierge crayonné : traits de mine lâches, à peu près parallèles, de longueur inégale
    const W = U * 6, H = U * 6;
    let d = '';
    for (let k = 0; k < 14; k++) {
      const x = R(k, 1) * W, y = R(k, 2) * H, l = U * (0.9 + 1.8 * R(k, 3)), a = 0.55 + 0.25 * R(k, 4), c = U * 0.12 * (R(k, 5) - 0.5);
      const ux = Math.cos(a) * l, uy = -Math.sin(a) * l;
      d += enrouler(W, H, (dx, dy) => `M${f(x + dx)} ${f(y + dy)}q${f(ux / 2 - uy * 0.08 + c)} ${f(uy / 2 + ux * 0.08)} ${f(ux)} ${f(uy)}`);
    }
    return `<pattern id="${id}" width="${f(W)}" height="${f(H)}" patternUnits="userSpaceOnUse"><path class="c42-fogl c42-fogc" stroke-width="${f(U * 0.035)}" d="${d}"/></pattern>`;
  }
  if (st === 'parchemin') {
    // vélin pâli : rousseurs et fibres
    const W = U * 10, H = U * 10;
    let s = '';
    for (let k = 0; k < 8; k++) {
      const x = R(k, 1) * W, y = R(k, 2) * H, r = U * (0.3 + 1.2 * R(k, 3));
      s += enrouler(W, H, (dx, dy) => `<ellipse class="c42-fogv" cx="${f(x + dx)}" cy="${f(y + dy)}" rx="${f(r)}" ry="${f(r * (0.6 + 0.4 * R(k, 4)))}" fill-opacity="${f(0.08 + 0.14 * R(k, 5))}"/>`);
    }
    let d = '';
    for (let k = 0; k < 10; k++) { const x = R(k, 6) * W, y = R(k, 7) * H, l = U * (0.6 + 1.4 * R(k, 8)); d += enrouler(W, H, (dx, dy) => `M${f(x + dx)} ${f(y + dy)}l${f(l)} ${f(l * 0.18)}`); }
    return `<pattern id="${id}" width="${f(W)}" height="${f(H)}" patternUnits="userSpaceOnUse">${s}<path class="c42-fogl" stroke-opacity=".3" stroke-width="${f(U * 0.03)}" d="${d}"/></pattern>`;
  }
  return '';
}

/** Bord doux du brouillard : trois passes sur la frontière (du brouillard en plus, jamais en moins). */
export function bordDoux(edge, S) {
  if (!edge) return '';
  return `<path class="ct-fog-edge" fill="none" stroke-opacity=".2" stroke-width="${f(S * 1.15)}" d="${edge}"/><path class="ct-fog-edge" fill="none" stroke-opacity=".38" stroke-width="${f(S * 0.72)}" d="${edge}"/><path class="ct-fog-edge" fill="none" stroke-width="${f(S * 0.34)}" d="${edge}"/>`;
}

/** Règles du brouillard et des jetons à l'encre (ajoutées à SVG_RULES : écran, écran de table, export). */
export const BROUILLARD_RULES = `
.c42-fogtx{fill:var(--ct-fogtx);fill-opacity:.55;font-family:var(--ct-font);font-style:italic;letter-spacing:.04em}
.c42-fogpt{fill:none;stroke:var(--ct-fogtx);stroke-opacity:.5;stroke-linecap:round;stroke-width:.25px}
.c42-fogl{fill:none;stroke:var(--ct-fogline);stroke-linecap:round}
.c42-fogc{stroke-opacity:.55}
.c42-fogv{fill:var(--ct-fogline);stroke:none}
.ct-tokr{stroke:var(--ct-ink,#fff)}
.ct-toki{font-family:var(--ct-font-title,system-ui,sans-serif);font-weight:700;paint-order:stroke;stroke:#000;stroke-opacity:.3;stroke-width:3px}
`;

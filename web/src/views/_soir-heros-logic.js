/* 4.0 premium (chantier premium-ecrans) : logique pure de la carte héroïque de l'accueil (_soir-heros.js) : choix de la
   carte publiée, cadrage sur la compagnie, terre non levée autour d'une petite carte. Sans navigateur (test/web/premium-ecrans.test.js). */
import { hasGrid, cellCenter, UNKNOWN } from '../../../shared/mapdata.js';
import { regionOf, projectRegion } from '../../../shared/region.js';
import { niveauDe } from '../../../shared/atlas.js';
import { varsEncre } from '../../../shared/encres.js';

export const RANG = { region: 0, world: 1 };

/** Carte de région ou du monde publiée, avec une grille de terrains, la plus récente d'abord ; null sinon. */
export function choisirCarte(items) {
  const ok = (Array.isArray(items) ? items : []).filter((e) => e && e.visibility === 'group' && hasGrid(e.data) && !e.data.image
    && RANG[niveauDe(e.data)] !== undefined && /[pfhmws]/.test(String(e.data.grid.cells || '')));
  ok.sort((a, b) => RANG[niveauDe(a.data)] - RANG[niveauDe(b.data)] || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || String(a.id).localeCompare(String(b.id)));
  return ok[0] || null;
}

/**
 * Cadrage : point visé (fractions de la carte). Sur la compagnie si la carte de région est active et sa case révélée ;
 * sinon au milieu des cases révélées ; sinon au centre. (Le zoom se fait en CSS : une colonne de cases prend 1/vis de
 * la largeur du cadre, 56 px au plus et au moins 12 colonnes dans le cadre, premium-finitions ; vis : les colonnes révélées, plus une de chaque côté, 36 au plus : une
 * petite zone révélée remplit le cadre au lieu de flotter dans le brouillard.)
 * @returns {{ px: number, py: number, compagnie: boolean, vis: number }}
 */
export function cadrage(m, region) {
  const W = m.width || 1, H = m.height || 1;
  const vue = (i) => m.cells[i] !== UNKNOWN && (!m.fogOn || m.rev[i] === 'r');
  let r = null;
  if (region) {
    try { r = projectRegion(regionOf({ region }, m.n), { full: false, rev: m.fogOn ? m.rev : null }); } catch { r = null; }
  }
  const borne = (v) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 1000;
  let sx = 0, sy = 0, n = 0, c0 = Infinity, c1 = -Infinity;
  if (m.fogOn) {
    for (let i = 0; i < m.n; i++) {
      if (!vue(i)) continue;
      const [x, y] = cellCenter(m, i); sx += x; sy += y; n++;
      const c = i % (m.cols || 1); if (c < c0) c0 = c; if (c > c1) c1 = c;
    }
  }
  const vis = n ? Math.min(36, Math.max(8, c1 - c0 + 3)) : 36;
  if (r?.on && Number.isInteger(r.party) && vue(r.party)) {
    const [x, y] = cellCenter(m, r.party);
    return { px: borne(x / W), py: borne(y / H), compagnie: true, vis };
  }
  return n ? { px: borne(sx / n / W), py: borne(sy / n / H), compagnie: false, vis } : { px: 0.5, py: 0.5, compagnie: false, vis };
}

const r1 = (v) => String(Math.round(v * 10) / 10);
/**
 * Terre non levée (4.0 premium) : autour d'une petite carte de cases hexagonales, la grille continue, très pâle, jusqu'au
 * bord du cadre ; la carte se pose dans une feuille d'atlas au lieu d'un rectangle de papier vide. Même géométrie que la
 * carte (shared/mapdata.js cellCenter : « odd-q » à plats, « odd-r » à pointes), trois côtés par case (aucun trait doublé).
 * Dessin à part (sous la carte, hors de son masque de bord fondu) : SVG, ou '' (grande carte, quadrillage carré). Il porte
 * son placement par rapport à la carte, suivi en CSS (--ix, --iy : coin ; --iw, --ih : taille ; --icx, --icy : centre).
 */
export function terreNonLevee(m, e) {
  if (!m || m.kind !== 'hex' || !(m.cols <= 30) || !(m.width > 0) || !(m.height > 0)) return '';
  const s = m.cell, S3 = Math.sqrt(3), plat = m.orient === 'flat';
  const ec = Math.max(4, Math.ceil((40 - m.cols) / 2)), er = Math.max(3, Math.ceil((16 - m.rows) / 2));
  const centre = (c, r) => (plat ? [m.ox + s * (1 + 1.5 * c), m.oy + s * S3 * (r + 0.5 + 0.5 * (c & 1))] : [m.ox + s * S3 * (c + 0.5 + 0.5 * (r & 1)), m.oy + s * (1 + 1.5 * r)]);
  const coins = plat ? [3, 4, 5, 0] : [2, 3, 4, 5];
  const dec = plat ? 0 : 30;
  let d = '';
  for (let r = -er; r < m.rows + er; r++) {
    for (let c = -ec; c < m.cols + ec; c++) {
      const [x, y] = centre(c, r);
      coins.forEach((k, j) => { const a = (Math.PI / 180) * (60 * k + dec); d += `${j ? 'L' : 'M'}${r1(x + s * Math.cos(a))} ${r1(y + s * Math.sin(a))}`; });
    }
  }
  const [x0, y0] = centre(-ec, -er), [x1, y1] = centre(m.cols + ec - 1, m.rows + er - 1);
  const minX = x0 - s * 1.2, minY = y0 - s * 1.2, VW = x1 + s * 1.2 - minX, VH = y1 + s * 1.2 - minY;
  const q = (v) => Math.round(v * 10000) / 10000;
  const style = `--ix:${q(minX / m.width)};--iy:${q(minY / m.height)};--iw:${q(VW / m.width)};--ih:${q(VH / m.height)};--icx:${q(((m.width / 2 - minX) / VW) * 100)}%;--icy:${q(((m.height / 2 - minY) / VH) * 100)}%`;
  return `<svg class="couv-inc" style="${varsEncre(e)};${style}" viewBox="${r1(minX)} ${r1(minY)} ${r1(VW)} ${r1(VH)}" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path fill="none" stroke="var(--ct-ink)" stroke-linejoin="round" stroke-width="${r1(s * 0.03)}" d="${d}"/></svg>`;
}

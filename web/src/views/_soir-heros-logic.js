/* 4.0 premium (chantier premium-ecrans) : logique pure de la carte héroïque de l'accueil (_soir-heros.js) : choix de la
   carte publiée et cadrage sur la compagnie. Sans navigateur (test/web/premium-ecrans.test.js). */
import { hasGrid, cellCenter, UNKNOWN } from '../../../shared/mapdata.js';
import { regionOf, projectRegion } from '../../../shared/region.js';
import { niveauDe } from '../../../shared/atlas.js';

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


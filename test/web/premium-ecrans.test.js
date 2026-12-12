// 4.0 premium (chantier premium-ecrans) : carte héroïque de l'accueil (_soir-heros-logic.js), logique pure : seule une
// carte de région ou du monde publiée à toute la table (sans image) est choisie, la région d'abord ; le cadrage vise la
// compagnie seulement si sa case est révélée (sinon le milieu des cases révélées), et le zoom suit les colonnes révélées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, modelToData } from '../../shared/mapgen.js';
import { decodeMap, cellCenter, cellCorners, cellDistance } from '../../shared/mapdata.js';
import { encreDe } from '../../shared/encres.js';
import { choisirCarte, cadrage, terreNonLevee } from '../../web/src/views/_soir-heros-logic.js';

const region = (seed = 'pe', fog = null) => {
  const g = generate({ type: 'hex', cols: 24, rows: 16, seed, density: 0.5 });
  const rev = fog === null ? g.rev : [...g.rev].map((_, i) => (fog(g, i) ? 'r' : 'h')).join('');
  return modelToData({ ...g, rev, fogOn: fog !== null });
};

test('carte héroïque : seulement une carte publiée à toute la table, sans image ; la région avant le monde, la plus récente', () => {
  const d = region();
  const monde = { ...region('monde'), gen: { ...d.gen, type: 'world' } };
  const items = [
    { id: 'mj', visibility: 'gm', data: d, updatedAt: '2026-12-12T10:00:00Z' },
    { id: 'privee', visibility: 'private', data: d, updatedAt: '2026-12-12T11:00:00Z' },
    { id: 'image', visibility: 'group', data: { ...d, image: 'abc' }, updatedAt: '2026-12-12T12:00:00Z' },
    { id: 'r-ancienne', visibility: 'group', data: d, updatedAt: '2026-12-01T09:00:00Z' },
    { id: 'r-recente', visibility: 'group', data: d, updatedAt: '2026-12-10T09:00:00Z' },
    { id: 'monde', visibility: 'group', data: monde, updatedAt: '2026-12-12T13:00:00Z' },
  ];
  assert.equal(choisirCarte(items)?.id, 'r-recente');
  assert.equal(choisirCarte(items.filter((e) => e.id.startsWith('r-') === false))?.id, 'monde');
  assert.equal(choisirCarte(items.slice(0, 3)), null, 'ni carte du MJ, ni carte privée, ni image');
  assert.equal(choisirCarte(null), null);
});

test('carte héroïque : cadrage sur la compagnie seulement si sa case est révélée ; zoom sur les colonnes révélées', () => {
  // une zone révélée de rayon 3 autour d'une case de terre
  const g0 = generate({ type: 'hex', cols: 24, rows: 16, seed: 'pe', density: 0.5 });
  let centre = -1;
  for (let i = 0; i < g0.n && centre < 0; i++) if (/[pfh]/.test(g0.cells[i]) && i % 24 > 6 && i % 24 < 17 && i > 24 * 5) centre = i;
  assert.ok(centre >= 0);
  const d = region('pe', (g, i) => cellDistance(g, i, centre) <= 3);
  const m = decodeMap(d);
  const [x, y] = cellCenter(m, centre);
  const c = cadrage(m, { on: true, party: centre });
  assert.equal(c.compagnie, true);
  assert.ok(Math.abs(c.px - x / m.width) < 0.002 && Math.abs(c.py - y / m.height) < 0.002, JSON.stringify(c));
  assert.ok(c.vis >= 8 && c.vis <= 12, `colonnes révélées (7) plus une de chaque côté, 8 au moins : ${c.vis}`);
  // la compagnie sur une case cachée : jamais visée (le cadrage ne trahit pas sa position)
  let cachee = -1;
  for (let i = 0; i < m.n && cachee < 0; i++) if (m.rev[i] !== 'r' && cellDistance(m, i, centre) > 6) cachee = i;
  const c2 = cadrage(m, { on: true, party: cachee });
  assert.equal(c2.compagnie, false);
  assert.ok(Math.abs(c2.px - x / m.width) < 0.08 && Math.abs(c2.py - y / m.height) < 0.08, 'au milieu des cases révélées');
  // région éteinte : pas de compagnie
  assert.equal(cadrage(m, { on: false, party: centre }).compagnie, false);
  // sans brouillard : le centre, toute la largeur (36 colonnes au plus)
  const libre = decodeMap(region('pe'));
  libre.fogOn = false;
  const c3 = cadrage(libre, null);
  assert.deepEqual([c3.px, c3.py, c3.compagnie, c3.vis], [0.5, 0.5, false, 36]);
});

test('terre non levée : autour d’une petite carte de cases hexagonales seulement, grille alignée sur celle de la carte', () => {
  const e = encreDe('topo', 'jour');
  for (const orient of ['flat', 'pointy']) {
    const g = generate({ type: 'hex', cols: 6, rows: 5, seed: 'pe-inc', density: 0.5 });
    const m = decodeMap({ ...modelToData(g), grid: { ...modelToData(g).grid, orient } });
    assert.equal(m.orient, orient);
    const svg = terreNonLevee(m, e);
    assert.match(svg, /^<svg class="couv-inc" /);
    assert.match(svg, /aria-hidden="true"/);
    assert.match(svg, /--ct-ink:/, 'les variables de l’encre (couleur du trait)');
    // placement relatif à la carte : coin avant elle, taille plus grande qu'elle, centre de la carte dedans
    const v = (k) => parseFloat(svg.match(new RegExp(`--${k}:(-?[\\d.]+)`))[1]);
    assert.ok(v('ix') < 0 && v('iy') < 0, 'la grille commence avant la carte');
    assert.ok(v('iw') > 3 && v('ih') > 1.5, 'et la dépasse largement');
    assert.ok(v('icx') > 0 && v('icx') < 100 && v('icy') > 0 && v('icy') < 100);
    // un sommet de chaque case de la carte est un sommet de la grille (même géométrie)
    const r1 = (x) => String(Math.round(x * 10) / 10);
    for (const i of [0, 7, m.n - 1]) {
      const pts = cellCorners(m, i).map(([x, y]) => `${r1(x)} ${r1(y)}`);
      assert.ok(pts.some((p) => svg.includes(p)), `${orient} : case ${i} alignée`);
    }
  }
  const grande = decodeMap(modelToData(generate({ type: 'hex', cols: 36, rows: 27, seed: 'pe-inc2', density: 0.5 })));
  assert.equal(terreNonLevee(grande, e), '', 'une grande carte couvre le bandeau : rien autour');
  assert.equal(terreNonLevee({ kind: 'square', cols: 6, rows: 5, width: 10, height: 10 }, e), '', 'quadrillage carré : rien');
  assert.equal(terreNonLevee(null, e), '');
});

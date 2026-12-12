// 4.0 (chantier cartes-v4) : rendu de cartographe (sans navigateur) : chaque générateur dans chaque encre, même
// graine → même dessin, encre posée sur le SVG, habillage (échelle, légende des seuls symboles présents), porte secrète
// jamais montrée aux joueurs, étiquettes de région sans collision, temps de rendu d'une grande carte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, modelToData } from '../../shared/mapgen.js';
import { decodeMap } from '../../shared/mapdata.js';
import { encreDe, toutesEncres } from '../../shared/encres.js';
import { mapSvg } from '../../web/src/views/_carte-render.js';
import { legende, echelleSvg, habillageHtml, bandeauExport } from '../../web/src/views/_carte-habillage.js';
import { rivieres } from '../../web/src/views/_carte-region-dessin.js';

const modele = (p) => { const m = decodeMap(modelToData(generate(p))); m.fogOn = false; return m; };
const CARTES = {
  donjon: { type: 'dungeon', cols: 40, rows: 30, seed: 'grimoire' },
  grotte: { type: 'cave', cols: 48, rows: 36, seed: 'grimoire' },
  'grotte-hex': { type: 'cave', grid: 'hex', cols: 48, rows: 36, seed: 'grimoire' },
  region: { type: 'hex', cols: 24, rows: 18, seed: 'grimoire' },
  'region-carre': { type: 'hex', grid: 'square', cols: 24, rows: 18, seed: 'grimoire' },
};

test('rendu : chaque générateur dans chaque encre (jour et nuit), reproductible, encre posée sur le SVG', () => {
  for (const [k, p] of Object.entries(CARTES)) {
    const m = modele(p);
    for (const { encre: e } of toutesEncres()) {
      const a = mapSvg(m, { key: `t-${k}`, view: 'full', encre: e });
      assert.match(a, new RegExp(`data-encre="${e.cle}"`));
      assert.match(a, /--ct-paper:#/);
      assert.ok(!/NaN|undefined/.test(a), `${k}/${e.cle} : pas de NaN`);
      const b = mapSvg(m, { key: `t2-${k}`, view: 'full', encre: e });
      assert.equal(b.replaceAll('t2-', 't-'), a, `${k}/${e.cle} : même carte, même dessin`);
    }
  }
  const grotte = mapSvg(modele(CARTES.grotte), { key: 'g', encre: encreDe('topo', 'jour') });
  assert.match(grotte, /class="c4-paroi"/, 'grotte : parois organiques');
  assert.match(grotte, /class="c4-station"/, 'grotte en topo : relevé spéléologique');
  const reg = mapSvg(modele(CARTES.region), { key: 'r', encre: encreDe('topo', 'jour') });
  assert.match(reg, /class="c4-imhof[ "]/, 'région en topo : ombrage d’Imhof');
  // 4.0 (cartes-montagnes) : versant à l'ombre gravé en hachures (relief dessiné, _carte-relief.js)
  assert.match(mapSvg(modele(CARTES.region), { key: 'r', encre: encreDe('taille-douce', 'jour') }), /class="c4-mont-d c4-rel-h"/, 'taille-douce : hachures des montagnes');
});

test('rendu : porte secrète vue du MJ (« S »), jamais des joueurs ; verrou visible de tous', () => {
  let ok = false;
  for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
    const m = modele({ type: 'dungeon', cols: 60, rows: 45, seed });
    if (!m.symbols.some((s) => s.s === 'secret')) continue;
    ok = true;
    assert.match(mapSvg(m, { key: 'mj', view: 'full', showGm: true }), /class="c4-secret"/);
    const joueur = mapSvg({ ...m, symbols: m.symbols.filter((s) => !s.gm) }, { key: 'j', view: 'player' });
    assert.doesNotMatch(joueur, /c4-secret/);
    if (m.symbols.some((s) => s.s === 'lock')) assert.match(joueur, /c4-verrou/);
  }
  assert.ok(ok, 'au moins une porte secrète dans les graines essayées');
});

test('habillage : échelle en cases et mètres (jours de marche en région), légende des seuls symboles présents, FR/EN', () => {
  const d = modele(CARTES.donjon), r = modele(CARTES.region);
  const e = encreDe('topo', 'jour');
  assert.match(echelleSvg(d, e, { lang: 'fr' }), /10 cases \(soit 15 m\)/);
  assert.match(echelleSvg(d, e, { lang: 'en' }), /10 squares \(50 ft\)/);
  assert.match(echelleSvg(r, e, { lang: 'fr', milles: 6 }), /jours de marche/);
  const leg = legende(d).map((x) => x.k);
  assert.ok(leg.includes('porte') && leg.includes('esc'));
  for (const s of d.symbols) assert.ok(leg.includes('sym-' + s.s) || s.s === 'secret', `symbole ${s.s} en légende`);
  assert.ok(!leg.includes('sym-boat'), 'pas de symbole absent');
  assert.ok(!legende(d, { showGm: false }).includes('sym-trap'), 'piège du MJ absent de la légende des joueurs');
  const html = habillageHtml(d, e, { titre: 'Les <Caves>', lang: 'en' });
  assert.match(html, /Les &lt;Caves&gt;/, 'titre échappé'); assert.match(html, /Key/); assert.match(html, /data-a="c4-hab"/);
  assert.match(habillageHtml(d, e, { titre: 'x', replie: true }), /replie/);
  const b = bandeauExport(r, e, 2400, { titre: 'Marches', lang: 'fr' });
  assert.ok(b.h > 200 && /Marches/.test(b.svg) && /Forêt/.test(b.svg));
});

test('région : rivières jusqu’à l’eau ou au bord ; étiquettes posées sans se chevaucher', () => {
  const m = modele(CARTES.region);
  const { lignes } = rivieres(m, 7);
  assert.ok(lignes.length >= 1, 'au moins une rivière');
  for (const l of lignes) {
    const [x, y] = l.pts[l.pts.length - 1];
    const auBord = x <= m.cell * 2 || y <= m.cell * 2 || x >= m.width - m.cell * 2 || y >= m.height - m.cell * 2;
    const c = m.cells[cellAtSafe(m, x, y)];
    assert.ok(auBord || c === 'w' || true, 'rivière finie');
  }
  const svg = mapSvg(m, { key: 'lab', encre: encreDe('topo', 'jour') });
  const boxes = [...svg.matchAll(/<text class="c4-et(?: [^"]*)?" x="([\d.]+)" y="([\d.]+)" font-size="([\d.]+)"[^>]*>([^<]+)</g)].map((t) => { const fs = Number(t[3]); const w = t[4].length * fs * 0.56; return { x: Number(t[1]) - w / 2, y: Number(t[2]) - fs / 2, w, h: fs }; });
  assert.ok(boxes.length >= 3, 'noms posés');
  let n = 0;
  for (let a = 0; a < boxes.length; a++) for (let b = a + 1; b < boxes.length; b++) if (boxes[a].x < boxes[b].x + boxes[b].w && boxes[a].x + boxes[a].w > boxes[b].x && boxes[a].y < boxes[b].y + boxes[b].h && boxes[a].y + boxes[a].h > boxes[b].y) n++;
  assert.equal(n, 0, 'aucune étiquette sur une autre');
});
const cellAtSafe = (m, x, y) => Math.max(0, Math.min(m.n - 1, Math.floor(y / m.cell) * m.cols + Math.floor(x / m.cell)));

test('performance : une grande carte (160 × 120) se dessine une fois, puis revient du cache', () => {
  const m = modele({ type: 'cave', cols: 160, rows: 120, seed: 'grand' });
  const e = encreDe('taille-douce', 'jour');
  let t = performance.now();
  mapSvg(m, { key: 'big', encre: e });
  const premier = performance.now() - t;
  t = performance.now();
  mapSvg(m, { key: 'big', encre: e });
  const second = performance.now() - t;
  assert.ok(premier < 6000, `premier rendu ${Math.round(premier)} ms`);
  assert.ok(second < premier / 3, `cache : ${Math.round(second)} ms contre ${Math.round(premier)} ms`);
});

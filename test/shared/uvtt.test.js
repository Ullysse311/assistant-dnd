// 4.0 (chantier plans-lieux) : import Universal VTT (shared/uvtt.js) sur un fichier d'exemple fabriqué pour les tests
// (test/fixtures/uvtt/taverne.dd2vtt : deux pièces, une porte, une lumière, petite image PNG faite à la main),
// validation stricte (taille, types, nombre de segments), murs en biais posés en escalier, carte créée valide et vue
// arrêtée par la porte importée.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseUvtt, readUvttText, rasterSegment, UvttError, UVTT_LIMITS } from '../../shared/uvtt.js';
import { gridInfo, cellCenter, validateMapData, decodeMap, rleEncode } from '../../shared/mapdata.js';
import { vIndex, hIndex, encodePlan, decodePlan } from '../../shared/plan.js';
import { computeSight } from '../../shared/vision.js';

const text = fs.readFileSync(new URL('../fixtures/uvtt/taverne.dd2vtt', import.meta.url), 'utf8');
const sample = () => JSON.parse(text);
const code = (fn) => { try { fn(); } catch (e) { return e instanceof UvttError ? e.code : `autre: ${e.message}`; } return null; };

test('exemple : grille, murs, porte, lumière et image lus et posés sur la grille', () => {
  const r = parseUvtt(readUvttText(text));
  assert.deepEqual(r.grid, { kind: 'square', cols: 8, rows: 6, cell: 64, ox: 0, oy: 0 });
  assert.equal(r.width, 512); assert.equal(r.height, 384);
  const g = gridInfo(r.grid);
  // cloison en x = 4 : mur en lignes 0, 1, 3, 4, 5 ; porte fermée en ligne 2
  for (const row of [0, 1, 3, 4, 5]) assert.equal(r.plan.ev[vIndex(g, 4, row)], 'w', `ligne ${row}`);
  assert.equal(r.plan.ev[vIndex(g, 4, 2)], 'd');
  assert.equal(r.stats.doors, 1);
  assert.equal(r.stats.walls, 5, 'le pourtour, au bord de la grille, ne sépare aucune case');
  assert.deepEqual(r.plan.lights, [{ id: 'u1', x: 384, y: 64, bright: 10, dim: 10 }]);
  assert.equal(r.image.mime, 'image/png');
  assert.ok(r.image.bytes > 50 && r.image.bytes < 400);
  // la carte créée passe la validation du serveur et la vue s'arrête à la porte
  const data = { grid: { ...r.grid, cells: rleEncode('_'.repeat(g.n)) }, width: r.width, height: r.height, plan: encodePlan({ ...decodePlan(null, g), eh: r.plan.eh, ev: r.plan.ev, lights: r.plan.lights }) };
  assert.doesNotThrow(() => validateMapData(data));
  const m = decodeMap(data);
  const [x, y] = cellCenter(g, 2 * 8 + 1);
  const lv = computeSight({ g, cells: '.'.repeat(g.n), vision: { on: true, ambient: 'bright', lights: [] }, tokens: [{ id: 'a', k: 'pc', x, y, size: 'M' }], ft: 5, plan: m.plan }).level;
  assert.ok(lv[2 * 8 + 3] > 0);
  assert.equal(lv[2 * 8 + 5], 0, 'derrière la porte fermée');
});

test('porte ouverte dans le fichier, origine décalée, mur en biais posé en escalier d’arêtes', () => {
  const f = sample();
  f.portals[0].closed = false;
  f.resolution.map_origin = { x: 10, y: 20 };
  const shift = (p) => ({ x: p.x + 10, y: p.y + 20 });
  f.line_of_sight = f.line_of_sight.map((l) => l.map(shift));
  f.portals[0].bounds = f.portals[0].bounds.map(shift);
  f.lights[0].position = shift(f.lights[0].position);
  const r = parseUvtt(f);
  const g = gridInfo(r.grid);
  assert.equal(r.plan.ev[vIndex(g, 4, 2)], 'o');
  assert.equal(r.plan.lights[0].x, 384);
  // diagonale de (1, 1) à (3, 3) : chaque case traversée est fermée d'un côté (vue impossible en travers)
  const put = [];
  rasterSegment(g, 1, 1, 3, 3, (o, k) => put.push(o + k));
  assert.ok(put.length >= 2);
  const lv = (() => {
    const eh = '_'.repeat((g.rows + 1) * g.cols).split(''), ev = '_'.repeat(g.rows * (g.cols + 1)).split('');
    rasterSegment(g, 0, 0, 6, 6, (o, k) => { (o === 'h' ? eh : ev)[k] = 'w'; });
    const [x, y] = cellCenter(g, 4 * 8 + 1);
    return computeSight({ g, cells: '.'.repeat(g.n), vision: { on: true, ambient: 'bright', lights: [] }, tokens: [{ id: 'a', k: 'pc', x, y, size: 'M' }], ft: 5, plan: { eh: eh.join(''), ev: ev.join(''), sol: '_'.repeat(g.n), items: [], lights: [] } }).level;
  })();
  assert.equal(lv[1 * 8 + 4], 0, 'de l’autre côté de la diagonale');
  assert.ok(lv[5 * 8 + 2] > 0);
  assert.ok(hIndex(g, 0, 1) >= 0);
});

test('validation stricte : types, taille, nombre de segments, image', () => {
  assert.equal(code(() => readUvttText('pas du json')), 'json');
  assert.equal(code(() => parseUvtt([])), 'format');
  assert.equal(code(() => parseUvtt({ ...sample(), resolution: { map_size: { x: 0, y: 4 }, pixels_per_grid: 64 } })), 'size');
  assert.equal(code(() => parseUvtt({ ...sample(), resolution: { map_size: { x: 300, y: 4 }, pixels_per_grid: 64 } })), 'size');
  assert.equal(code(() => parseUvtt({ ...sample(), resolution: { map_size: { x: 150, y: 150 }, pixels_per_grid: 64 } })), 'size');
  assert.equal(code(() => parseUvtt({ ...sample(), resolution: { map_size: { x: 8, y: 6 }, pixels_per_grid: 2 } })), 'ppg');
  assert.equal(code(() => parseUvtt({ ...sample(), resolution: { map_size: { x: 8, y: 6 }, pixels_per_grid: '64' } })), 'ppg');
  assert.equal(code(() => parseUvtt({ ...sample(), line_of_sight: [[{ x: 1, y: 1 }]] })), 'walls');
  assert.equal(code(() => parseUvtt({ ...sample(), line_of_sight: [[{ x: 1, y: 1 }, { x: '2', y: 1 }]] })), 'point');
  assert.equal(code(() => parseUvtt({ ...sample(), line_of_sight: [[{ x: 1, y: 1 }, { x: 50, y: 1 }]] })), 'point');
  assert.equal(code(() => parseUvtt({ ...sample(), line_of_sight: 'mur' })), 'walls');
  assert.equal(code(() => parseUvtt({ ...sample(), portals: [{ bounds: [{ x: 1, y: 1 }] }] })), 'portals');
  assert.equal(code(() => parseUvtt({ ...sample(), portals: [{ bounds: [{ x: 1, y: 1 }, { x: 1, y: 2 }], closed: 'oui' }] })), 'portals');
  assert.equal(code(() => parseUvtt({ ...sample(), lights: [{ position: { x: 1, y: 1 }, range: -2 }] })), 'lights');
  assert.equal(code(() => parseUvtt({ ...sample(), lights: Array.from({ length: 61 }, () => ({ position: { x: 1, y: 1 }, range: 2 })) })), 'tooMany');
  // trop de segments
  const many = Array.from({ length: UVTT_LIMITS.segments + 1 }, (_, k) => [{ x: (k % 8), y: 1 }, { x: (k % 8), y: 2 }]);
  assert.equal(code(() => parseUvtt({ ...sample(), line_of_sight: many.slice(0, UVTT_LIMITS.lines) })), null);
  assert.equal(code(() => parseUvtt({ ...sample(), line_of_sight: many })), 'tooMany');
  // image : absente, pas du base64, format inconnu
  assert.equal(code(() => parseUvtt({ ...sample(), image: undefined })), 'image');
  assert.equal(code(() => parseUvtt({ ...sample(), image: '<svg>' })), 'image');
  assert.equal(code(() => parseUvtt({ ...sample(), image: Buffer.from('GIF89a........').toString('base64') })), 'image');
  // préfixe data: accepté ; essai sans image possible
  const s = sample();
  assert.equal(parseUvtt({ ...s, image: `data:image/png;base64,${s.image}` }).image.mime, 'image/png');
  assert.equal(parseUvtt({ ...s, image: undefined }, { image: false }).image, null);
});

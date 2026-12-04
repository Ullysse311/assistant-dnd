// Chantier Q2 : projection des cartes (QA MJ-21 : une carte déjà projetée se projette à l'identique, au lieu de perdre
// sa grille ; MJ-14 : la dernière annonce du MJ, fog.ann, n'est jamais transmise aux joueurs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectMapData, validateMapData, rleEncode, rleDecode, hasGrid } from '../../shared/mapdata.js';

const base = () => ({
  width: 128, height: 96,
  grid: { kind: 'square', cols: 4, rows: 3, cell: 32, ox: 0, oy: 0, cells: rleEncode('#..#' + '#.~#' + '####') },
  fog: { on: true, rev: rleEncode('hrrhhrhhhhhh'), ann: rleEncode('hrhhhhhhhhhh') },
  notes: { 5: 'Trésor' }, gen: { type: 'dungeon', seed: 'graine' },
});

test('projection idempotente : une carte déjà projetée garde sa grille', () => {
  const once = projectMapData(base());
  assert.ok(hasGrid(once));
  const twice = projectMapData(once);
  assert.ok(hasGrid(twice), 'grille conservée à la deuxième projection');
  assert.deepEqual(twice, once);
  // seules les cases révélées (1, 2 et 5) gardent leur terrain
  const cells = '#..#' + '#.~#' + '####', rev = 'hrrhhrhhhhhh';
  const want = [...cells].map((c, i) => (rev[i] === 'r' ? c : '?')).join('');
  assert.equal(rleDecode(twice.grid.cells, 12, '#.+~%>_?'), want);
});

test('fog.ann (dernière annonce du MJ) : validée, jamais transmise aux joueurs', () => {
  assert.doesNotThrow(() => validateMapData(base()));
  assert.throws(() => validateMapData({ ...base(), fog: { on: true, rev: rleEncode('h'.repeat(12)), ann: rleEncode('x'.repeat(12)) } }));
  assert.throws(() => validateMapData({ fog: { on: false, ann: 'r12' } }), /sans grille/);
  const p = projectMapData(base());
  assert.equal(p.fog.ann, undefined);
  assert.equal(p.notes, undefined);
  // sans brouillard non plus
  const noFog = projectMapData({ ...base(), fog: { on: false, ann: rleEncode('r'.repeat(12)) } });
  assert.equal(noFog.fog.ann, undefined);
  assert.equal(noFog.fog.on, false);
});

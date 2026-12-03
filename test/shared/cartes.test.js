// Cartes (chantier D) : codec RLE, géométrie, générateurs déterministes, validation et projection du brouillard
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rleEncode, rleDecode, gridInfo, cellCenter, cellAt, neighbors, cellDistance, gridExtent, gridCover, cellName, decodeMap, encodeMap,
  projectMapData, validateMapData, isWalk, featMask, FEAT, UNKNOWN, SQ, HEX, publicImageOf } from '../../shared/mapdata.js';
import { generate, modelToData, hashSeed, rng, randomSeed, GEN_SIZES } from '../../shared/mapgen.js';

test('RLE : aller-retour exact, compression, erreurs détectées', () => {
  const r = rng('rle');
  for (let k = 0; k < 200; k++) {
    const n = 1 + r.int(400);
    let s = '';
    while (s.length < n) s += '#.+~%>_'[r.int(7)].repeat(1 + r.int(30));
    s = s.slice(0, n);
    assert.equal(rleDecode(rleEncode(s), n, '#.+~%>_'), s);
  }
  assert.equal(rleEncode('####..+'), '#4.2+');
  assert.equal(rleDecode('#4.2+', 7), '####..+');
  assert.equal(rleEncode('h'.repeat(3072)), 'h3072');
  for (const bad of ['4#', '#0', 'x3', '#9999999']) assert.throws(() => rleDecode(bad, null, '#.'), bad);
  assert.throws(() => rleDecode('#3', 4), /nombre/);
  assert.throws(() => rleDecode('#5', 4), /trop/);
});

test('géométrie : chaque centre retombe dans sa case ; voisins symétriques ; distances', () => {
  for (const g0 of [{ kind: 'square', cols: 13, rows: 9, cell: 32 }, { kind: 'hex', cols: 11, rows: 8, cell: 24, orient: 'flat' }, { kind: 'hex', cols: 9, rows: 12, cell: 40, orient: 'pointy', ox: 17, oy: -5 }]) {
    const g = gridInfo(g0);
    for (let i = 0; i < g.n; i++) {
      const [x, y] = cellCenter(g, i);
      assert.equal(cellAt(g, x, y), i, `${g.kind}/${g.orient} case ${i}`);
      // légèrement décalé vers un coin : toujours dans la case
      assert.equal(cellAt(g, x + g.cell * 0.3, y - g.cell * 0.3), i);
      for (const j of neighbors(g, i)) {
        assert.ok(neighbors(g, j).includes(i), 'voisinage symétrique');
        assert.equal(cellDistance(g, i, j), 1);
      }
      if (g.kind === 'hex') assert.ok(neighbors(g, i).length <= 6);
    }
    const ext = gridExtent(g);
    assert.equal(cellAt(g, ext.w + g.cell * 3, ext.h + g.cell * 3), -1, 'hors grille');
  }
  assert.equal(cellName(gridInfo({ kind: 'hex', cols: 30, rows: 30, cell: 1 }), 6 + 30 * 11), '0712');
  assert.equal(cellName(gridInfo({ kind: 'square', cols: 30, rows: 30, cell: 1 }), 2 + 30 * 6), 'C7');
  const cov = gridCover('hex', 'flat', 50, 0, 0, 1200, 900);
  const g = gridInfo({ kind: 'hex', cols: cov.cols, rows: cov.rows, cell: 50, orient: 'flat' });
  assert.ok(gridExtent(g).w >= 1200 && gridExtent(g).h >= 900, 'la grille couvre l’image');
});

test('générateurs : même graine → même carte (empreintes figées), autre graine → autre carte', () => {
  const sig = (m) => hashSeed(m.cells + '|' + m.feat + '|' + JSON.stringify(m.symbols.map((s) => [s.i, s.s])) + JSON.stringify(m.rooms));
  const golden = { dungeon: 4044937754, cave: 2957861462, hex: 1529988389 };
  for (const type of ['dungeon', 'cave', 'hex']) {
    const a = generate({ type, seed: 'marches-1', density: 0.5 });
    const b = generate({ type, seed: 'marches-1', density: 0.5 });
    assert.deepEqual(a, b, `${type} : reproductible`);
    assert.equal(sig(a), golden[type], `${type} : empreinte inchangée (un changement d’algorithme doit être voulu)`);
    assert.notEqual(sig(generate({ type, seed: 'marches-2', density: 0.5 })), sig(a));
    assert.notEqual(sig(generate({ type, seed: 'marches-1', density: 0.9 })), sig(a));
    assert.equal(a.gen.seed, 'marches-1');
  }
  assert.equal(hashSeed('abc'), hashSeed('abc'));
  assert.match(randomSeed(rng(1)), /^[a-z2-9]{6}$/);
});

test('générateurs : cartes jouables (tout est relié), rapides, dans les limites', () => {
  const walkable = (m, i) => isWalk(m.cells[i]);
  for (const [type, sizes] of Object.entries(GEN_SIZES)) {
    for (const [size, [cols, rows]] of Object.entries(sizes)) {
      for (const seed of ['a', 'b', 'c']) {
        const t0 = performance.now();
        const m = generate({ type, cols, rows, seed, density: size === 'l' ? 0.8 : 0.4 });
        const ms = performance.now() - t0;
        assert.ok(ms < 400, `${type}/${size} : ${ms.toFixed(0)} ms`);
        assert.equal(m.cells.length, cols * rows);
        const data = modelToData(m, { fog: true });
        validateMapData(data);
        assert.ok(JSON.stringify(data).length < 40000, `${type}/${size} : ${JSON.stringify(data).length} octets`);
        if (type !== 'hex') {
          // un seul ensemble de passages reliés
          const start = [...m.cells].findIndex((c, i) => walkable(m, i));
          const seen = new Set([start]); const q = [start];
          for (let k = 0; k < q.length; k++) for (const j of neighbors(m, q[k])) if (!seen.has(j) && walkable(m, j)) { seen.add(j); q.push(j); }
          const total = [...m.cells].filter((c, i) => walkable(m, i)).length;
          assert.equal(seen.size, total, `${type}/${size}/${seed} : tout est relié`);
          assert.ok(total / m.n > 0.12, `${type} : assez de place (${(total / m.n).toFixed(2)})`);
          assert.ok(m.cells.includes(SQ.stairs), 'un escalier');
          if (type === 'dungeon') { assert.ok(m.rooms.length >= 4); assert.ok(m.cells.includes(SQ.door), 'des portes'); }
        } else {
          for (const k of ['plain', 'forest', 'hills']) assert.ok(m.cells.includes(HEX[k]), `terrain ${k}`);
          const villages = [...m.feat].map((c, i) => [featMask(c), i]).filter(([f]) => f & FEAT.village).map(([, i]) => i);
          assert.ok(villages.length >= 2, 'au moins deux villages');
          // les villages sont reliés par la route
          const seen = new Set([villages[0]]); const q = [villages[0]];
          for (let k = 0; k < q.length; k++) for (const j of neighbors(m, q[k])) if (!seen.has(j) && featMask(m.feat[j]) & (FEAT.road | FEAT.village)) { seen.add(j); q.push(j); }
          for (const v of villages) assert.ok(seen.has(v), `${size}/${seed} : village ${v} relié`);
        }
      }
    }
  }
});

test('projection : cases cachées → « ? », secrets du MJ retirés, image d’origine remplacée ; carte 1.x intacte', () => {
  const m = generate({ type: 'hex', cols: 10, rows: 8, seed: 'p', density: 0.5 });
  const rev = m.rev.split(''); rev[0] = 'r'; rev[11] = 'r'; m.rev = rev.join('');
  m.labels = [{ id: 'a', x: cellCenter(m, 0)[0], y: cellCenter(m, 0)[1], text: 'Ici', size: 2 }, { id: 'b', x: cellCenter(m, 50)[0], y: cellCenter(m, 50)[1], text: 'Là-bas', size: 2 }, { id: 'c', x: cellCenter(m, 11)[0], y: cellCenter(m, 11)[1], text: 'MJ', gm: true }];
  m.symbols = [{ id: 's1', i: 0, s: 'tower' }, { id: 's2', i: 50, s: 'cave' }, { id: 's3', i: 11, s: 'trap', gm: true }];
  m.notes = { 11: 'secret' };
  const data = { ...modelToData(m, { fog: true }), image: 'ORIGINAL0001', playerImage: 'MASKED000001' };
  const p = projectMapData(data);
  const cells = rleDecode(p.grid.cells, m.n);
  const feat = rleDecode(p.grid.feat, m.n);
  for (let i = 0; i < m.n; i++) {
    if (m.rev[i] === 'r') { assert.equal(cells[i], m.cells[i]); assert.equal(feat[i], m.feat[i]); } else { assert.equal(cells[i], UNKNOWN); assert.equal(feat[i], 'a'); }
  }
  assert.deepEqual(p.labels.map((l) => l.id), ['a']);
  assert.deepEqual(p.symbols.map((s) => s.id), ['s1']);
  assert.equal(p.image, 'MASKED000001');
  for (const k of ['gen', 'notes', 'rooms', 'playerImage']) assert.equal(p[k], undefined, k);
  assert.ok(!JSON.stringify(p).includes('ORIGINAL0001'));
  assert.equal(publicImageOf(data), 'MASKED000001');
  // sans brouillard : tout est visible sauf les secrets du MJ
  const open = projectMapData({ ...data, fog: { on: false } });
  assert.equal(open.grid.cells, data.grid.cells);
  assert.deepEqual(open.labels.map((l) => l.id), ['a', 'b']);
  assert.equal(open.image, 'ORIGINAL0001');
  assert.equal(open.notes, undefined);
  // données illisibles : rien n'est transmis
  const broken = projectMapData({ ...data, grid: { ...data.grid, cells: 'zz' } });
  assert.equal(broken.grid, undefined);
  assert.deepEqual(broken.labels, []);
  // carte 1.x : objet rendu tel quel
  const old = { image: 'abc', width: 10, height: 10 };
  assert.equal(projectMapData(old), old);
  // décodage / encodage du modèle
  const d2 = decodeMap(data);
  assert.equal(d2.cells, m.cells);
  assert.deepEqual(encodeMap(d2).grid, data.grid);
});

test('validation : données reçues refusées si illisibles ou hors limites', () => {
  const m = generate({ type: 'dungeon', cols: 20, rows: 15, seed: 'v' });
  const ok = modelToData(m, { fog: true });
  validateMapData(ok);
  validateMapData({ image: 'x', width: 3, height: 3 });
  const bads = [
    { ...ok, grid: { ...ok.grid, kind: 'tri' } },
    { ...ok, grid: { ...ok.grid, cols: 300 } },
    { ...ok, grid: { ...ok.grid, cells: rleEncode(UNKNOWN.repeat(300)) } },
    { ...ok, fog: { on: true, rev: 'r12' } },
    { ...ok, labels: [{ id: 'a b', x: 1, y: 1, text: 'x' }] },
    { ...ok, symbols: [{ id: 'a', i: 9999, s: 'star' }] },
    { ...ok, notes: { abc: 'x' } },
    { ...ok, rooms: [{ x: 1, y: 1, w: 0, h: 2 }] },
    { ...ok, gen: { seed: 'x'.repeat(100) } },
  ];
  for (const b of bads) assert.throws(() => validateMapData(b), JSON.stringify(b).slice(0, 80));
});

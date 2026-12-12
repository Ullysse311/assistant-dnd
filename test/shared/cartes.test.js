// Cartes (chantier D) : codec RLE, géométrie, générateurs déterministes, validation et projection du brouillard
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rleEncode, rleDecode, gridInfo, cellCenter, cellAt, neighbors, cellDistance, gridExtent, gridCover, cellName, decodeMap, encodeMap,
  projectMapData, validateMapData, isWalk, featMask, FEAT, UNKNOWN, SQ, HEX, publicImageOf, palOf, isTerrain, shiftCell, stepCell, convertModel,
  floodSame, fillAround, roomAt, cellsBox, blankCode, featChar } from '../../shared/mapdata.js';
import { generate, modelToData, hashSeed, rng, randomSeed, GEN_SIZES, regenMerge, genGrid, defaultGrid, handmade } from '../../shared/mapgen.js';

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
  // 4.0 (cartes-v4) : la génération 1 (cartes d'avant la 4.0, gen.algo absent) reste figée ; la 2 a ses empreintes
  // dans test/shared/cartographie.test.js
  for (const type of ['dungeon', 'cave', 'hex']) {
    const a = generate({ type, seed: 'marches-1', density: 0.5, algo: 1 });
    const b = generate({ type, seed: 'marches-1', density: 0.5, algo: 1 });
    assert.deepEqual(a, b, `${type} : reproductible`);
    assert.equal(sig(a), golden[type], `${type} : empreinte inchangée (un changement d’algorithme doit être voulu)`);
    assert.notEqual(sig(generate({ type, seed: 'marches-2', density: 0.5, algo: 1 })), sig(a));
    assert.notEqual(sig(generate({ type, seed: 'marches-1', density: 0.9, algo: 1 })), sig(a));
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
        if (type !== 'hex' && type !== 'world') {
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
          // 4.0 (cartes-v4-2) : monde — les villes d'une même terre sont reliées, jamais de route sur la mer
          const terre = (i) => { const s2 = new Set([i]); const q2 = [i]; for (let k = 0; k < q2.length; k++) for (const j of neighbors(m, q2[k])) if (!s2.has(j) && m.cells[j] !== HEX.water) { s2.add(j); q2.push(j); } return s2; };
          const t0v = type === 'world' ? terre(villages[0]) : null;
          for (const v of villages) if (!t0v || t0v.has(v)) assert.ok(seen.has(v), `${type}/${size}/${seed} : village ${v} relié`);
          if (type === 'world') for (let i = 0; i < m.n; i++) assert.ok(!(featMask(m.feat[i]) & FEAT.road) || m.cells[i] !== HEX.water, `${size}/${seed} : pas de route sur la mer`);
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

// ------------------------------------------------------------ 2.2 : toute forme de case pour tout type de carte
test('2.2 : les deux familles de lettres dans toute grille (donjon en hexagones, région en carrés), palette retenue', () => {
  const sq = generate({ type: 'hex', grid: 'square', cols: 20, rows: 15, seed: 'mix' });
  assert.equal(sq.kind, 'square');
  assert.ok(/[pfhm]/.test(sq.cells) && !/[.#]/.test(sq.cells), 'région en cases carrées : des terrains');
  assert.equal(palOf(sq), 'terrain');
  const hx = generate({ type: 'dungeon', grid: 'hex', cols: 30, rows: 24, seed: 'mix' });
  assert.equal(hx.kind, 'hex');
  assert.ok(hx.cells.includes(SQ.floor) && hx.cells.includes(SQ.door), 'donjon en hexagones : sol et portes');
  assert.equal(palOf(hx), 'dungeon');
  assert.equal(hx.gen.grid, 'hex');
  assert.equal(genGrid(hx.gen), 'hex');
  assert.equal(genGrid({ type: 'hex' }), 'hex', 'carte d’avant la 2.2 : forme du type');
  assert.equal(defaultGrid('cave'), 'square');
  // entrée de donjon dans une région : terrain et sol côte à côte, dans les deux formes
  for (const m of [sq, hx]) {
    const cells = m.cells.split(''); cells[0] = 'f'; cells[1] = SQ.floor; cells[2] = SQ.stairs; m.cells = cells.join('');
    const data = modelToData(m, { fog: true });
    validateMapData(data);
    const back = decodeMap(data);
    assert.equal(back.cells, m.cells);
    assert.equal(palOf(back), palOf(m));
    assert.ok(isTerrain('f') && !isTerrain('.'));
  }
  // routes et villages en cases carrées : écrits seulement s'il y en a ; masqués pour les joueurs
  assert.ok(sq.feat.includes('b') || sq.feat.includes('c') || sq.feat.includes('d'), 'des routes ou villages');
  const d = modelToData(sq, { fog: true });
  assert.ok(d.grid.feat);
  const p = projectMapData(d);
  assert.equal(p.grid.feat, `a${sq.n}`);
  assert.equal(p.grid.pal, 'terrain', 'région en cases carrées : la palette « extérieur » est retenue (et transmise)');
  assert.equal(modelToData(generate({ type: 'hex', cols: 8, rows: 6, seed: 'x' })).grid.pal, undefined, 'palette par défaut non écrite');
  const blank = decodeMap({ grid: { kind: 'square', cols: 3, rows: 2, cell: 10 } });
  assert.equal(encodeMap(blank).grid.feat, undefined, 'pas de routes : pas de champ');
  // palette inconnue refusée ; palette retenue même pour une projection
  assert.throws(() => validateMapData({ ...d, grid: { ...d.grid, pal: 'space' } }), /palette/);
  const withPal = { ...d, grid: { ...d.grid, pal: 'dungeon' } };
  assert.equal(projectMapData(withPal).grid.pal, 'dungeon');
  assert.equal(blankCode(decodeMap(withPal)), SQ.rock);
});

test('2.2 : générateurs dans les deux formes — même graine, même plan ; reproductibles ; jouables', () => {
  for (const type of ['dungeon', 'cave', 'hex']) {
    for (const grid of ['square', 'hex']) {
      const [cols, rows] = GEN_SIZES[type].m;
      const a = generate({ type, grid, cols, rows, seed: 'forme' });
      assert.deepEqual(a, generate({ type, grid, cols, rows, seed: 'forme' }), `${type}/${grid} reproductible`);
      assert.equal(a.kind, grid);
      validateMapData(modelToData(a, { fog: true }));
      if (type !== 'hex') {
        const walk = [...a.cells].map((c, i) => (isWalk(c) ? i : -1)).filter((i) => i >= 0);
        const seen = new Set([walk[0]]); const q = [walk[0]];
        for (let k = 0; k < q.length; k++) for (const j of neighbors(a, q[k])) if (!seen.has(j) && isWalk(a.cells[j])) { seen.add(j); q.push(j); }
        // en hexagones, le plan tracé en lignes et colonnes reste d'un seul tenant (une case de bord peut s'isoler)
        assert.ok(seen.size / walk.length > 0.9, `${type}/${grid} : ${seen.size}/${walk.length} cases reliées`);
      }
      // numéros de salle (MJ) au-dessus de leur salle, quelle que soit la forme
      for (const l of a.labels.filter((x) => x.gm)) assert.ok(cellAt(a, l.x, l.y) >= 0, `${type}/${grid} : étiquette ${l.text} dans la grille`);
    }
    // le même plan : mêmes lettres case par case (la forme change seulement la géométrie)
    const [cols, rows] = GEN_SIZES[type].s;
    const s1 = generate({ type, grid: 'square', cols, rows, seed: 'plan' }), h1 = generate({ type, grid: 'hex', cols, rows, seed: 'plan' });
    if (type === 'dungeon') assert.equal(s1.cells, h1.cells, 'donjon : même plan');
  }
});

test('2.2 : déplacer un groupe de cases garde sa forme (hexagones compris) ; voisin au clavier ; zones', () => {
  for (const g0 of [{ kind: 'square', cols: 12, rows: 10, cell: 10 }, { kind: 'hex', cols: 12, rows: 10, cell: 10, orient: 'flat' }, { kind: 'hex', cols: 12, rows: 10, cell: 10, orient: 'pointy' }]) {
    const g = gridInfo(g0);
    const shape = [g.cols * 3 + 3, g.cols * 3 + 4, g.cols * 4 + 3]; // trois cases voisines
    for (const [a, b] of [[shape[0], g.cols * 3 + 4], [shape[0], g.cols * 6 + 5], [shape[0], g.cols * 2 + 7]]) {
      const moved = shape.map((i) => shiftCell(g, i, a, b));
      assert.ok(moved.every((j) => j >= 0));
      // mêmes distances deux à deux : la forme est gardée
      for (let x = 0; x < shape.length; x++) for (let y = x + 1; y < shape.length; y++) assert.equal(cellDistance(g, moved[x], moved[y]), cellDistance(g, shape[x], shape[y]), `${g.kind}/${g.orient} ${a}→${b}`);
      assert.equal(moved[0], b);
    }
    assert.equal(shiftCell(g, 0, g.cols + 1, 0), -1, 'hors de la grille');
    assert.equal(stepCell(g, 0, -1, 0), 0, 'bloqué au bord');
    assert.equal(stepCell(g, 0, 1, 1, 2), g.cols * 2 + 2);
  }
  const m = decodeMap({ grid: { kind: 'square', cols: 6, rows: 4, cell: 10, cells: '#7.3#3.3#8' } });
  // ##### ; #...## ; #...## ; ######
  const zone = floodSame(m, 7);
  assert.equal(zone.length, 6);
  assert.equal(fillAround(m, zone), SQ.rock);
  assert.deepEqual(cellsBox(m, zone), { x: 1, y: 1, w: 3, h: 2 });
  m.rooms = [{ x: 1, y: 1, w: 3, h: 2 }];
  assert.equal(roomAt(m, 8), 0);
  assert.equal(roomAt(m, 0), -1);
});

test('2.2 : conversion cases carrées ↔ hexagones — même étendue, dessin, brouillard, repères suivent', () => {
  const sq = generate({ type: 'dungeon', cols: 30, rows: 22, seed: 'conv' });
  const rev = sq.rev.split(''); const room = sq.rooms[0];
  for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) rev[y * sq.cols + x] = 'r';
  sq.rev = rev.join('');
  const ri = (room.y + 1) * sq.cols + room.x + 1;
  sq.symbols = [{ id: 'sym1', i: ri, s: 'chest' }];
  sq.notes = { [ri]: 'coffre piégé' };
  const hx = convertModel(sq, 'hex', 'flat');
  assert.equal(hx.kind, 'hex');
  assert.equal(hx.width, sq.width); assert.equal(hx.height, sq.height);
  const ext = gridExtent(hx);
  assert.ok(ext.w >= sq.width - hx.cell * 2 && ext.h >= sq.height - hx.cell * 2, 'la nouvelle grille couvre la carte');
  validateMapData(modelToData(hx, { fog: true }));
  // chaque case reprend la lettre de l'ancienne case sous son centre
  for (let j = 0; j < hx.n; j += 7) { const [x, y] = cellCenter(hx, j); const i = cellAt(sq, x, y); if (i >= 0) { assert.equal(hx.cells[j], sq.cells[i]); assert.equal(hx.rev[j], sq.rev[i]); } }
  const s2 = hx.symbols.find((s) => s.id === 'sym1');
  assert.ok(s2 && Math.hypot(cellCenter(hx, s2.i)[0] - cellCenter(sq, ri)[0], cellCenter(hx, s2.i)[1] - cellCenter(sq, ri)[1]) < sq.cell, 'le symbole suit');
  assert.equal(Object.values(hx.notes)[0], 'coffre piégé');
  assert.equal(hx.rooms.length, sq.rooms.length, 'les salles suivent');
  assert.ok(hx.gen.conv && hx.gen.grid === 'hex');
  assert.deepEqual(hx.labels.map((l) => [l.x, l.y]), sq.labels.map((l) => [l.x, l.y]), 'étiquettes à la même place');
  assert.notEqual(sq.kind, 'hex', 'l’ancien modèle n’est pas touché');
  // et retour : une carte en hexagones repasse en carrés
  const back = convertModel(hx, 'square');
  assert.equal(back.kind, 'square');
  validateMapData(modelToData(back, { fog: true }));
  const region = generate({ type: 'hex', cols: 16, rows: 12, seed: 'conv' });
  const rsq = convertModel(region, 'square');
  assert.ok(/[pfhm]/.test(rsq.cells) && rsq.feat.length === rsq.n);
  validateMapData(modelToData(rsq, { fog: true }));
});

test('2.2 : générer à nouveau garde les ajouts à la main (étiquettes, symboles, notes, cases repeintes)', () => {
  const p = { type: 'dungeon', cols: 30, rows: 22, seed: 'regen-a', density: 0.5 };
  const cur = generate(p);
  const genLabels = cur.labels.length, genSyms = cur.symbols.length;
  const room = cur.rooms[0];
  const ri = (room.y + 1) * cur.cols + room.x + 1;
  cur.labels = [...cur.labels, { id: 'mine1', x: 40, y: 40, text: 'Camp', size: 2 }];
  cur.symbols = [...cur.symbols, { id: 'mysym', i: ri, s: 'trap', gm: true }];
  cur.notes = { [ri]: 'piège à fosse' };
  const painted = cur.cells.split(''); const j0 = painted.findIndex((c) => c === SQ.rock); painted[j0] = SQ.water; cur.cells = painted.join('');
  assert.deepEqual(handmade(cur), { labels: 1, symbols: 1, notes: 1 }, 'les éléments générés ne comptent pas');
  const next = generate({ ...p, seed: 'regen-b' });
  // « mes ajouts » : les éléments générés de l'ancien plan partent, les ajouts restent
  const a = regenMerge(cur, next, 'items');
  assert.ok(a.m.labels.some((l) => l.id === 'mine1'));
  assert.ok(a.m.symbols.some((s) => s.id === 'mysym'));
  assert.equal(a.m.labels.length, next.labels.length + 1, `${genLabels} étiquettes générées remplacées`);
  assert.equal(a.m.symbols.filter((s) => s.id !== 'mysym').length, next.symbols.filter((s) => s.i !== ri).length, `${genSyms} symboles générés remplacés`);
  assert.equal(a.m.notes[ri], 'piège à fosse');
  assert.deepEqual(a.kept, { labels: 1, symbols: 1, notes: 1, cells: 0 });
  assert.equal(a.m.cells, next.cells, 'les cases suivent le nouveau plan');
  assert.ok(!a.m.rev.includes('r'), 'tout redevient caché');
  // « ajouts et cases repeintes » : la case peinte à la main reste
  const b = regenMerge(cur, next, 'cells');
  assert.equal(b.m.cells[j0], SQ.water);
  assert.equal(b.kept.cells, 1);
  // « tout remplacer »
  const c = regenMerge(cur, next, 'none');
  assert.deepEqual(c.m.labels, next.labels);
  assert.deepEqual(c.m.notes, {});
  // autre taille : les ajouts suivent leur position (ou disparaissent hors de la carte)
  const big = generate({ ...p, cols: 40, rows: 30, seed: 'regen-c' });
  const d = regenMerge(cur, big, 'cells');
  assert.ok(d.m.symbols.some((s) => s.id === 'mysym' && s.i === cellAt(big, ...cellCenter(cur, ri))));
  assert.equal(d.kept.cells, 0, 'autre grille : les cases ne sont pas reportées');
  // carte dessinée sans générateur : tout est « à la main »
  const drawn = { ...cur, gen: null };
  const e = regenMerge(drawn, next, 'items');
  assert.equal(e.kept.labels, cur.labels.length);
  validateMapData(modelToData(a.m, { fog: true }));
  assert.equal(featChar(3), 'd');
});

test('4.0 (cartes-v4-2) : carte du monde — mers et continents nommés, chaînes de montagnes, niveau « monde » de l’atlas', async () => {
  const { niveauDe } = await import('../../shared/atlas.js');
  for (const seed of ['a', 'b', 'grimoire', 'monde']) {
    const m = generate({ type: 'world', seed });
    assert.equal(m.kind, 'hex');
    const mer = [...m.cells].filter((c) => c === HEX.water).length / m.n;
    assert.ok(mer > 0.4 && mer < 0.75, `${seed} : mer ${mer.toFixed(2)}`);
    assert.ok(m.cells.includes(HEX.mountain), `${seed} : des montagnes`);
    // le bord de la carte est en mer (la carte montre des terres entières)
    const bord = [];
    for (let i = 0; i < m.n; i++) { const c = i % m.cols, r = (i - c) / m.cols; if (c === 0 || r === 0 || c === m.cols - 1 || r === m.rows - 1) bord.push(m.cells[i]); }
    assert.ok(bord.filter((c) => c === HEX.water).length / bord.length > 0.8, `${seed} : bord en mer`);
    const cont = m.labels.filter((l) => l.k === 'c');
    assert.ok(cont.length >= 1 && cont.every((l) => l.size === 3 && /^\p{Lu}/u.test(l.text)), `${seed} : continents nommés`);
    assert.equal(new Set(m.labels.map((l) => l.text)).size, m.labels.length, `${seed} : noms tous différents`);
    const data = modelToData(m, { fog: true });
    assert.equal(niveauDe(data), 'world');
    assert.deepEqual(generate({ type: 'world', seed }).cells, m.cells, 'reproductible');
  }
  // la région n'est pas touchée par l'ajout du monde (même graine, même carte qu'avant la 4.0 cartes-v4-2)
  assert.equal(generate({ type: 'hex', seed: 'a' }).gen.type, 'hex');
});

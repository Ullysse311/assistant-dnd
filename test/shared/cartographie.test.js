// 4.0 (chantier cartes-v4) : algorithmes de cartographe (Poisson, isolignes, Chaikin, écoulement, étiquettes, PNG) et
// générateurs de la génération 2 (reproductibles ; génération 1 intacte pour les cartes d'avant).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { poisson, isolignes, chaikin, ecoulement, placerEtiquettes, chevauche, pngAlpha, nomLieu, bruit2, aire, base64 } from '../../shared/cartographie.js';
import { generate, hashSeed, modelToData, regenMerge, handmade, GEN_ALGO, COINS_HABILLAGE } from '../../shared/mapgen.js';
import { decodeMap, encodeMap, validateMapData, SQ, SYMBOLS, neighbors } from '../../shared/mapdata.js';

test('Poisson (Bridson) : aucun couple plus proche que r, zone permise respectée, reproductible', () => {
  const r = 10;
  const pts = poisson(300, 200, r, 'graine', { accept: (x) => x < 250 });
  assert.ok(pts.length > 150, `assez de points (${pts.length})`);
  for (let a = 0; a < pts.length; a++) {
    assert.ok(pts[a][0] < 250);
    for (let b = a + 1; b < pts.length; b++) assert.ok(Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]) >= r - 1e-9);
  }
  assert.deepEqual(poisson(300, 200, r, 'graine', { accept: (x) => x < 250 }), pts);
  assert.notDeepEqual(poisson(300, 200, r, 'autre'), pts);
});

test('isolignes (marching squares) : un disque donne un anneau fermé de bonne aire ; Chaikin garde la forme', () => {
  const n = 41, champ = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) champ[j * n + i] = 1 - Math.hypot(i - 20, j - 20) / 20;
  const c = isolignes(champ, n, n, 0.5, { pas: 1 });
  assert.equal(c.length, 1); assert.ok(c[0].ferme);
  const A = Math.abs(aire(c[0].pts));
  assert.ok(Math.abs(A - Math.PI * 100) / (Math.PI * 100) < 0.03, `aire ${A}`);
  const lisse = chaikin(c[0].pts, 2, true);
  assert.equal(lisse.length, c[0].pts.length * 4);
  assert.ok(Math.abs(Math.abs(aire(lisse)) - A) / A < 0.02);
  // bord : un champ plein se ferme sur le cadre
  const plein = isolignes(new Float32Array(25).fill(1), 5, 5, 0.5, { pas: 1, bord: 0 });
  assert.equal(plein.length, 1); assert.ok(plein[0].ferme);
});

test('écoulement : chaque case descend jusqu’à un exutoire (mer ou bord), cuvettes comblées, flux cumulé', () => {
  // 1 × 7 : exutoire à gauche, cuvette au milieu
  const alt = [0, 3, 2, 1, 2, 5, 6];
  const vois = (i) => [i - 1, i + 1].filter((j) => j >= 0 && j < 7);
  const { vers, flux } = ecoulement(7, alt, vois, (i) => i === 0);
  for (let i = 1; i < 7; i++) { let k = i, pas = 0; while (vers[k] >= 0 && pas++ < 10) k = vers[k]; assert.equal(k, 0, `case ${i} atteint la mer`); }
  assert.equal(flux[0], 7, 'tout arrive à la mer');
});

test('étiquettes : placées sans collision, priorité aux plus importantes, cachées seulement si rien ne va', () => {
  const items = Array.from({ length: 12 }, (_, k) => ({ id: 'e' + k, x: 100 + (k % 4) * 30, y: 100 + Math.floor(k / 4) * 18, w: 60, h: 14, prio: k % 3 }));
  const out = placerEtiquettes(items, [{ x: 95, y: 95, w: 10, h: 10 }], { x: 0, y: 0, w: 400, h: 400 });
  const vus = out.filter((p) => !p.cache);
  for (let a = 0; a < vus.length; a++) for (let b = a + 1; b < vus.length; b++) assert.ok(!chevauche(vus[a], vus[b]), `${vus[a].id} / ${vus[b].id}`);
  assert.ok(vus.length >= 6, `assez d’étiquettes posées (${vus.length})`);
  const libre = placerEtiquettes([{ id: 'a', x: 10, y: 10, w: 50, h: 10 }, { id: 'b', x: 10, y: 10, w: 50, h: 10, libre: true, pos: [[0, 0]] }, { id: 'c', x: 10, y: 10, w: 50, h: 10, pos: [[0, 0]] }]);
  assert.equal(libre.find((p) => p.id === 'b').cache, false, 'une étiquette du MJ n’est jamais cachée');
});

test('PNG maison (relief ombré) : signature, taille, base 64 ; noms de lieux reproductibles ; bruit borné', () => {
  const url = pngAlpha(3, 2, [10, 20, 30], new Uint8Array([0, 50, 100, 150, 200, 255]));
  assert.match(url, /^data:image\/png;base64,iVBORw0KGgo/);
  const bin = Buffer.from(url.split(',')[1], 'base64');
  assert.equal(bin.readUInt32BE(16), 3); assert.equal(bin.readUInt32BE(20), 2);
  assert.equal(base64(new Uint8Array([1, 2, 3, 4])), Buffer.from([1, 2, 3, 4]).toString('base64'));
  assert.equal(nomLieu(42, 'village'), nomLieu(42, 'village'));
  assert.match(nomLieu(7, 'foret'), /^[A-ZÀ-Ý][\p{L}-]+$/u);
  const n = bruit2(5);
  for (let k = 0; k < 200; k++) { const v = n(k * 0.37, k * 0.11); assert.ok(v >= 0 && v < 1); }
});

const sig = (m) => hashSeed(m.cells + '|' + m.feat + '|' + JSON.stringify(m.symbols.map((s) => [s.i, s.s])) + JSON.stringify(m.labels.map((l) => [l.text, l.x, l.y, l.k || ''])));
// 4.0 (cartes-v4-2) : la génération 2 reste figée (algo: 2 explicite) ; la génération 3 est la courante
test('génération 2 : même graine → même carte (empreintes figées) ; gen.algo enregistré', () => {
  const golden = { dungeon: 2868446539, cave: 2957861462, hex: 4114066061 };
  const vus = {};
  for (const type of ['dungeon', 'cave', 'hex']) {
    const a = generate({ type, seed: 'marches-1', density: 0.5, algo: 2 });
    assert.deepEqual(a, generate({ type, seed: 'marches-1', density: 0.5, algo: 2 }), `${type} reproductible`);
    assert.equal(a.gen.algo, 2);
    vus[type] = sig(a);
    if (golden[type]) assert.equal(sig(a), golden[type], `${type} : empreinte de la génération 2`);
  }
  assert.ok(vus.dungeon && vus.cave && vus.hex);
});

test('génération 3 (courante) : même graine → même carte (empreintes figées) ; grottes et régions inchangées', () => {
  assert.equal(GEN_ALGO, 3);
  const golden = { dungeon: 3527180747, cave: 2957861462, hex: 4114066061 };
  for (const type of ['dungeon', 'cave', 'hex']) {
    const a = generate({ type, seed: 'marches-1', density: 0.5 });
    assert.deepEqual(a, generate({ type, seed: 'marches-1', density: 0.5 }), `${type} reproductible`);
    assert.equal(a.gen.algo, 3);
    assert.equal(sig(a), golden[type], `${type} : empreinte de la génération 3`);
  }
});

test('génération 3 : salles de formes variées, tout relié, coins de l’habillage libres, numéros jamais sur un meuble', () => {
  let formes = 0;
  for (const seed of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
    const m = generate({ type: 'dungeon', cols: 60, rows: 45, seed });
    // formes : une salle (rectangle du MJ) qui contient de la roche n'est plus rectangulaire
    for (const r of m.rooms) { let roche = 0; for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (m.cells[y * m.cols + x] === SQ.rock) roche++; if (roche) formes++; }
    const walk = (ch) => ch !== SQ.rock && ch !== SQ.empty;
    const start = m.cells.indexOf(SQ.stairs);
    const seen = new Set([start]); const q = [start];
    for (let k = 0; k < q.length; k++) for (const j of neighbors(m, q[k])) if (!seen.has(j) && walk(m.cells[j])) { seen.add(j); q.push(j); }
    assert.equal(seen.size, [...m.cells].filter(walk).length, `${seed} : tout est relié`);
    for (const [a, b, c, d] of COINS_HABILLAGE) for (const r of m.rooms) {
      const x0 = Math.floor(a * m.cols), y0 = Math.floor(b * m.rows), x1 = Math.ceil(c * m.cols), y1 = Math.ceil(d * m.rows);
      assert.ok(!(r.x < x1 && r.x + r.w > x0 && r.y < y1 && r.y + r.h > y0), `${seed} : salle dans un coin de l’habillage`);
    }
    const meubles = new Set(m.symbols.map((s) => s.i));
    for (const l of m.labels) {
      const i = Math.floor(l.y / m.cell) * m.cols + Math.floor(l.x / m.cell);
      assert.equal(m.cells[i], SQ.floor, `${seed} : numéro ${l.text} sur le sol`);
      assert.ok(!meubles.has(i), `${seed} : numéro ${l.text} sur un meuble`);
    }
    assert.doesNotThrow(() => validateMapData(modelToData(m)));
  }
  assert.ok(formes >= 8, `salles de formes variées : ${formes}`);
});

test('génération 2 : portes verrouillées et secrètes (tout reste accessible), noms des villages et des zones', () => {
  let lock = 0, secret = 0;
  for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
    const m = generate({ type: 'dungeon', cols: 60, rows: 45, seed });
    for (const s of m.symbols) {
      assert.ok(SYMBOLS.includes(s.s));
      if (s.s === 'lock') { lock++; assert.equal(m.cells[s.i], SQ.door); assert.ok(!s.gm, 'un verrou se voit'); }
      if (s.s === 'secret') { secret++; assert.equal(m.cells[s.i], SQ.rock, 'porte secrète : un mur pour les joueurs'); assert.equal(s.gm, true); }
    }
    // tout le sol reste relié (une porte secrète n'est posée que sur une boucle)
    const walk = (ch) => ch !== SQ.rock && ch !== SQ.empty;
    const start = m.cells.indexOf(SQ.stairs);
    const seen = new Set([start]); const q = [start];
    for (let k = 0; k < q.length; k++) for (const j of neighbors(m, q[k])) if (!seen.has(j) && walk(m.cells[j])) { seen.add(j); q.push(j); }
    assert.equal(seen.size, [...m.cells].filter(walk).length, `${seed} : tout est relié`);
    assert.doesNotThrow(() => validateMapData(modelToData(m)));
  }
  assert.ok(lock > 0 && secret > 0, `verrous ${lock}, secrets ${secret}`);
  const r = generate({ type: 'hex', cols: 24, rows: 18, seed: 'grimoire' });
  const v = r.labels.filter((l) => l.k === 'v'), z = r.labels.filter((l) => 'fmws'.includes(l.k));
  assert.ok(v.length >= 2 && z.length >= 1, 'villages et zones nommés');
  assert.equal(new Set(r.labels.map((l) => l.text)).size, r.labels.length, 'noms distincts');
  assert.doesNotThrow(() => validateMapData(modelToData(r)));
});

test('compatibilité : une carte de la génération 1 est relue et réécrite à l’identique ; régénérer garde les ajouts', () => {
  for (const type of ['dungeon', 'cave', 'hex']) {
    const old = generate({ type, seed: 'ancienne', density: 0.5, algo: 1 });
    assert.equal(old.gen.algo, undefined, 'génération 1 : rien de nouveau dans gen');
    const data = modelToData(old);
    const back = decodeMap(JSON.parse(JSON.stringify(data)));
    assert.deepEqual(encodeMap({ ...back }).grid, data.grid, `${type} : grille identique`);
    assert.deepEqual(back.symbols, old.symbols); assert.deepEqual(back.labels, old.labels);
    // ce que la génération 1 a posé n'est pas pris pour un ajout du MJ
    assert.deepEqual(handmade({ ...back, gen: data.gen }), { labels: 0, symbols: 0, notes: 0 }, `${type} : rien d’ajouté à la main`);
    const cur = { ...back, gen: data.gen, labels: [...back.labels, { id: 'mien', x: 10, y: 10, text: 'Ici' }] };
    const { m, kept } = regenMerge(cur, generate({ type, seed: 'nouvelle', density: 0.5 }), 'items');
    assert.equal(kept.labels, 1); assert.ok(m.labels.some((l) => l.id === 'mien'));
  }
});

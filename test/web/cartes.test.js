// Cartes (chantier D) : rendu SVG (léger, reproductible, sans fuite) et logique de l'éditeur, sans navigateur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, modelToData } from '../../shared/mapgen.js';
import { decodeMap, projectMapData, cellCenter, rleDecode, SQ, HEX, FEAT, featMask, UNKNOWN } from '../../shared/mapdata.js';
import { mapSvg, SVG_RULES, CT_VARS, SYM_PATHS, mapStats } from '../../web/src/views/_carte-render.js';
import * as ED from '../../web/src/views/_carte-edit.js';
import fs from 'node:fs';

const elements = (svg) => (svg.match(/<(path|rect|text|circle|polyline|ellipse)\b/g) || []).length;
const pt = (m, i) => { const [x, y] = cellCenter(m, i); return { x: x / m.width, y: y / m.height }; };

test('rendu : une poignée d’éléments quelle que soit la taille, reproductible', () => {
  for (const type of ['dungeon', 'cave', 'hex']) {
    const small = generate({ type, cols: type === 'hex' ? 12 : 30, rows: type === 'hex' ? 9 : 24, seed: 'r' });
    const big = generate({ type, cols: type === 'hex' ? 60 : 150, rows: type === 'hex' ? 45 : 110, seed: 'r' });
    const a = mapSvg(small, { key: 't', view: 'full' });
    assert.equal(a, mapSvg(small, { key: 't', view: 'full' }), 'même entrée, même SVG');
    const t0 = performance.now();
    const b = mapSvg(big, { key: 't', view: 'full' });
    const ms = performance.now() - t0;
    assert.ok(ms < 600, `${type} : rendu en ${ms.toFixed(0)} ms`);
    // un chemin par couche et par bande de 6 lignes : le nombre d'éléments ne suit pas le nombre de cases
    const bound = 30 + 18 * Math.ceil(big.rows / 6) + big.symbols.length + big.labels.length;
    assert.ok(elements(b) < bound && elements(b) < big.n / 12, `${type} : ${elements(b)} éléments pour ${big.n} cases`);
    assert.match(b, /^<svg class="ct-svg/);
    assert.ok(b.includes('ct-fog-gm'), 'brouillard du MJ (translucide)');
  }
});

test('rendu joueur : aucune trace des cases cachées, des étiquettes ni des symboles secrets', () => {
  const m = generate({ type: 'dungeon', cols: 40, rows: 30, seed: 'fuite', density: 0.7 });
  const room = m.rooms[0];
  const rev = m.rev.split('');
  for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) rev[y * m.cols + x] = 'r';
  m.rev = rev.join('');
  m.labels.push({ id: 'zz', x: 10, y: 10, text: 'Trésor caché', size: 2 });
  const data = modelToData(m, { fog: true });
  const pm = decodeMap(projectMapData(data));
  const svg = mapSvg(pm, { key: 'p', view: 'player' });
  assert.ok(!svg.includes('Trésor caché'));
  assert.ok(!/class="ct-label gm/.test(svg), 'pas de numéro de salle du MJ');
  assert.ok(!svg.includes('ct-sym gm'));
  assert.ok(svg.includes('class="ct-fog"'), 'brouillard opaque des joueurs');
  const st = mapStats(pm, 'player');
  assert.equal(st.shown, room.w * room.h);
  // le MJ voit ses secrets
  const gm = mapSvg(m, { key: 'g', view: 'full' });
  assert.ok(gm.includes('Trésor caché') && gm.includes('ct-label gm'));
});

test('rendu : règles de style et variables de couleur cohérentes avec styles/cartes.css', () => {
  const css = fs.readFileSync(new URL('../../web/src/styles/cartes.css', import.meta.url), 'utf8');
  for (const v of CT_VARS) assert.ok(css.includes(`--ct-${v}:`), `--ct-${v} déclarée`);
  for (const v of SVG_RULES.match(/var\(--ct-[\w-]+\)/g)) assert.ok(CT_VARS.includes(v.slice(9, -1)), `${v} listée pour l’export`);
  for (const [k, d] of Object.entries(SYM_PATHS)) assert.match(d, /^M[\d.\s,a-zA-Z-]+$/, k);
});

test('éditeur : pinceaux, pièce, gomme, annuler / refaire', () => {
  const m0 = generate({ type: 'dungeon', cols: 30, rows: 20, seed: 'ed' });
  const map = { id: 'm1', version: 1, data: modelToData(m0, { fog: true }) };
  ED.dropEditor('m1');
  const ed = ED.editorOf(map);
  const wall = ED.toolDef(ed.m, 'draw', 'wall');
  const i = ed.m.cells.indexOf(SQ.floor);
  ED.strokeStart(ed, wall, pt(ed.m, i), { brush: 1 });
  assert.ok(ED.strokeEnd(ed, wall));
  assert.equal(ed.m.cells[i], SQ.rock);
  // trait : toutes les cases traversées sont peintes, au pinceau large aussi
  const water = ED.toolDef(ed.m, 'draw', 'water');
  ED.strokeStart(ed, water, pt(ed.m, 2 * 30 + 2), { brush: 2 });
  ED.strokeMove(ed, water, pt(ed.m, 2 * 30 + 12), { brush: 2 });
  ED.strokeEnd(ed, water);
  for (let c = 2; c <= 12; c++) for (const r of [1, 2, 3]) assert.equal(ed.m.cells[r * 30 + c], SQ.water, `case ${c},${r}`);
  assert.equal(ed.undo.length, 2);
  // pièce glissée : sol dedans, murs autour, salle enregistrée
  const room = ED.toolDef(ed.m, 'draw', 'room');
  const rooms0 = ed.m.rooms.length;
  ED.strokeStart(ed, room, pt(ed.m, 12 * 30 + 3));
  ED.strokeMove(ed, room, pt(ed.m, 15 * 30 + 7));
  ED.strokeEnd(ed, room);
  assert.equal(ed.m.rooms.length, rooms0 + 1);
  assert.deepEqual(ed.m.rooms.at(-1), { x: 3, y: 12, w: 5, h: 4 });
  assert.equal(ed.m.cells[13 * 30 + 5], SQ.floor);
  // gomme : la case et son symbole
  ED.toggleSymbol(ed, 13 * 30 + 5, 'chest', false);
  assert.ok(ed.m.symbols.some((s) => s.i === 13 * 30 + 5));
  const erase = ED.toolDef(ed.m, 'draw', 'erase');
  ED.strokeStart(ed, erase, pt(ed.m, 13 * 30 + 5)); ED.strokeEnd(ed, erase);
  assert.ok(!ed.m.symbols.some((s) => s.i === 13 * 30 + 5));
  assert.equal(ed.m.cells[13 * 30 + 5], SQ.rock);
  // annuler jusqu'au début, puis refaire
  const before = ed.m.cells;
  while (ED.undo(ed));
  assert.equal(ed.m.cells, m0.cells);
  ED.redo(ed);
  assert.equal(ed.m.cells[i], SQ.rock);
  assert.notEqual(ed.m.cells, before);
  // un trait annulé (deux doigts) ne laisse rien
  const c0 = ed.m.cells;
  ED.strokeStart(ed, ED.toolDef(ed.m, 'draw', 'floor'), pt(ed.m, 0)); ED.strokeCancel(ed);
  assert.equal(ed.m.cells, c0);
  ED.dropEditor('m1');
});

test('éditeur : brouillard — révéler au pinceau, toute la salle, compteur d’annonce ; data enregistrée valide', () => {
  const m0 = generate({ type: 'dungeon', cols: 40, rows: 30, seed: 'fog' });
  const map = { id: 'm2', version: 3, data: { ...modelToData(m0, { fog: true }), width: m0.width, height: m0.height } };
  ED.dropEditor('m2');
  const ed = ED.editorOf(map);
  const r = m0.rooms[1];
  assert.ok(ED.tapCell(ed, 'area', (r.y + 1) * 40 + r.x + 1));
  // la salle et sa bordure (murs) sont révélées, rien d'autre
  const shown = [...ed.m.rev].filter((c) => c === 'r').length;
  assert.equal(shown, (r.w + 2) * (r.h + 2));
  assert.equal(ed.revealedSince, shown);
  const reveal = ED.toolDef(ed.m, 'fog', 'reveal');
  ED.strokeStart(ed, reveal, pt(ed.m, 0)); ED.strokeEnd(ed, reveal);
  assert.equal(ed.m.rev[0], 'r');
  const hide = ED.toolDef(ed.m, 'fog', 'hide');
  ED.strokeStart(ed, hide, pt(ed.m, 0)); ED.strokeEnd(ed, hide);
  assert.equal(ed.m.rev[0], 'h');
  const data = ED.dataOf(ed);
  assert.equal(data.gen.seed, 'fog', 'les paramètres du générateur restent (MJ)');
  assert.equal(rleDecode(data.fog.rev, ed.m.n), ed.m.rev);
  // la projection de ce qui sera enregistré ne montre que la salle
  const p = decodeMap(projectMapData(data));
  assert.equal([...p.cells].filter((c) => c !== UNKNOWN).length, shown);
  ED.revealAll(ed, true);
  assert.ok(!ed.m.rev.includes('h'));
  ED.setFog(ed, false);
  assert.equal(ED.dataOf(ed).fog.on, false);
  ED.dropEditor('m2');
});

test('éditeur : hexagones — terrain, route (bascule selon la 1re case), village, étiquette, notes', () => {
  const m0 = generate({ type: 'hex', cols: 12, rows: 10, seed: 'hx' });
  const map = { id: 'm3', version: 1, data: modelToData(m0, { fog: true }) };
  ED.dropEditor('m3');
  const ed = ED.editorOf(map);
  const forest = ED.toolDef(ed.m, 'draw', 't-f');
  ED.strokeStart(ed, forest, pt(ed.m, 5)); ED.strokeEnd(ed, forest);
  assert.equal(ed.m.cells[5], HEX.forest);
  const road = ED.toolDef(ed.m, 'draw', 'road');
  const i = [...ed.m.feat].findIndex((c) => !(featMask(c) & FEAT.road));
  ED.strokeStart(ed, road, pt(ed.m, i)); ED.strokeEnd(ed, road);
  assert.ok(featMask(ed.m.feat[i]) & FEAT.road, 'route posée');
  ED.strokeStart(ed, road, pt(ed.m, i)); ED.strokeEnd(ed, road);
  assert.ok(!(featMask(ed.m.feat[i]) & FEAT.road), 'route retirée');
  assert.ok(ED.tapCell(ed, 'village', 7));
  assert.ok(featMask(ed.m.feat[7]) & FEAT.village);
  assert.equal(ED.areaCells(ed.m, 30).length, 7, 'hexagone et ses six voisins');
  const [x, y] = cellCenter(ed.m, 30);
  ED.putLabel(ed, { id: 'lab1', x, y, text: 'Gué du Saule', size: 2 });
  assert.equal(ED.labelNear(ed.m, x + 2, y + 2).id, 'lab1');
  ED.putLabel(ed, { id: 'lab1', remove: true });
  assert.equal(ed.m.labels.length, 0);
  ED.setNote(ed, 30, 'Un ogre dort sous le pont');
  assert.equal(ED.dataOf(ed).notes[30], 'Un ogre dort sous le pont');
  ED.setNote(ed, 30, '');
  assert.equal(ED.dataOf(ed).notes[30], undefined);
  ED.dropEditor('m3');
});

test('calage sur image : la grille couvre l’image ; changer la taille repart de zéro, garder la taille conserve', () => {
  const c = ED.defaultCalib('hex', 1600, 1000);
  const m = ED.calibModel(c);
  assert.ok(m.cols * m.cell * 1.5 >= 1600 - m.cell);
  assert.equal(m.cells, HEX.none.repeat(m.n));
  const rev = m.rev.split(''); rev[3] = 'r'; m.rev = rev.join('');
  assert.equal(ED.calibModel({ ...c, ox: 0 }, m).rev[3], 'r', 'même grille : révélations gardées');
  assert.equal(ED.calibModel({ ...c, cell: c.cell * 2 }, m).rev[3], 'h', 'autre grille : tout est caché');
  const sq = ED.calibModel(ED.defaultCalib('square', 900, 600));
  assert.equal(sq.kind, 'square');
  assert.equal(sq.cells[0], SQ.empty);
  const data = ED.dataOfModel({ ...sq, fogOn: true });
  assert.equal(data.fog.on, true);
});

// Cartes 2.2 : plateau de jeu (shared/board.js) — jetons, tailles, règle de mesure, gabarits, projection, opérations
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridInfo, cellCenter, cellAt } from '../../shared/mapdata.js';
import { generate, modelToData } from '../../shared/mapgen.js';
import { snapToken, tokenCells, measure, templateCells, projectBoard, applyBoardOp, normalizeBoard, initials, playerColor, tokenColor, COLORS, BoardError, stepOf, tokenFromCombatant, nextName, sizeFromSrd, nearestFree } from '../../shared/board.js';

const sq = gridInfo({ kind: 'square', cols: 20, rows: 20, cell: 10 });
const hx = gridInfo({ kind: 'hex', cols: 20, rows: 20, cell: 10, orient: 'flat' });

test('jetons : placement sur la case (ou le coin pour un Grand), empreinte selon la taille', () => {
  assert.deepEqual(snapToken(sq, 33, 47, 'M'), [35, 45]);
  assert.deepEqual(snapToken(sq, 33, 47, 'L'), [30, 50], 'un Grand se pose au coin de quatre cases');
  assert.equal(tokenCells(sq, { x: 30, y: 50, size: 'L' }).length, 4);
  assert.equal(tokenCells(sq, { x: 35, y: 45, size: 'H' }).length, 9);
  assert.equal(tokenCells(sq, { x: 40, y: 40, size: 'G' }).length, 16);
  assert.equal(tokenCells(sq, { x: 35, y: 45, size: 'T' }).length, 1);
  assert.deepEqual(snapToken(sq, 999, 999, 'M'), null, 'hors de la grille');
  assert.deepEqual(snapToken(sq, 199, 199, 'L'), [190, 190], 'un Grand reste dans la grille');
  // hexagones : centré sur un hexagone, un Énorme couvre l'hexagone et ses voisins
  const [x, y] = cellCenter(hx, 5 * 20 + 5);
  assert.deepEqual(snapToken(hx, x + 2, y - 2, 'H'), [Math.round(x * 10) / 10, Math.round(y * 10) / 10]);
  assert.equal(tokenCells(hx, { x, y, size: 'H' }).length, 7);
  assert.ok(Math.abs(stepOf(hx) - 10 * Math.sqrt(3)) < 1e-9);
});

test('règle de mesure : diagonale = une case (règles 2024), hexagones, pieds et mètres selon l’échelle', () => {
  assert.deepEqual(measure(sq, 0, 3 * 20 + 4), { cells: 4, ft: 20, m: 6 });
  assert.deepEqual(measure(sq, 0, 6, { ft: 10 }), { cells: 6, ft: 60, m: 18 });
  assert.equal(measure(hx, cellAt(hx, ...cellCenter(hx, 0)), 3).cells, 3);
  assert.equal(measure(sq, -1, 3), null);
});

test('gabarits : sphère, cube, cône et ligne touchent les bonnes cases', () => {
  const [cx, cy] = cellCenter(sq, 10 * 20 + 10);
  // sphère de 10 pieds de rayon (2 cases) : un disque de cases
  const sph = templateCells(sq, { shape: 'sphere', x: cx, y: cy, size: 10 });
  assert.ok(sph.includes(10 * 20 + 12) && sph.includes(8 * 20 + 10) && !sph.includes(8 * 20 + 12), `${sph.length} cases`);
  assert.equal(sph.length, 13);
  // ligne de 30 pieds vers la droite : 6 cases dans l'axe (5 pieds de large)
  const line = templateCells(sq, { shape: 'line', x: cx - 5, y: cy, size: 30, dir: 0 });
  assert.equal(line.length, 6);
  assert.ok(line.every((i) => Math.floor(i / 20) === 10));
  // cube de 10 pieds depuis le bord gauche d'une case : 2 × 2 cases
  const cube = templateCells(sq, { shape: 'cube', x: cx - 5, y: cy + 5, size: 10, dir: 0 });
  assert.equal(cube.length, 4);
  // cône de 15 pieds vers le bas : s'élargit
  const cone = templateCells(sq, { shape: 'cone', x: cx, y: cy + 5, size: 15, dir: 90 });
  const rows = new Map();
  for (const i of cone) rows.set(Math.floor(i / 20), (rows.get(Math.floor(i / 20)) || 0) + 1);
  assert.deepEqual([...rows.keys()].sort((a, b) => a - b), [11, 12, 13]);
  assert.ok(rows.get(13) >= rows.get(11), 'plus large au bout');
  // échelle : 10 pieds par case, la même sphère couvre moins de cases
  assert.ok(templateCells(sq, { shape: 'sphere', x: cx, y: cy, size: 10 }, { ft: 10 }).length < sph.length);
});

test('projection : cachés, combattants cachés et jetons sous le brouillard retirés ; personnages des joueurs toujours là', () => {
  const m = generate({ type: 'dungeon', cols: 20, rows: 16, seed: 'proj' });
  const rev = m.rev.split(''); rev[0] = 'r'; m.rev = rev.join('');
  const data = modelToData(m, { fog: true });
  const [x0, y0] = cellCenter(m, 0), [x9, y9] = cellCenter(m, 99);
  const board = { tokens: [
    { id: 'a', k: 'monster', name: 'Vu', x: x0, y: y0, note: 'secret', srd: 'vampire' },
    { id: 'b', k: 'monster', name: 'Dans le noir', x: x9, y: y9 },
    { id: 'c', k: 'pc', name: 'Tobin', x: x9, y: y9, ctrl: 'u1' },
    { id: 'd', k: 'trap', name: 'Piège', x: x0, y: y0, hidden: true },
    { id: 'e', k: 'monster', name: 'Assassin', x: x0, y: y0, combatantId: 'cmb1' },
  ], playersMove: true };
  const full = projectBoard(board, { full: true, mapData: data });
  assert.equal(full.tokens.length, 5);
  const p = projectBoard(board, { mapData: data, hiddenCombatants: new Set(['cmb1']) });
  assert.deepEqual(p.tokens.map((t) => t.id), ['a', 'c']);
  assert.equal(p.tokens[0].note, undefined, 'note du MJ retirée');
  assert.equal(p.tokens[0].srd, undefined, 'monstre du SRD retiré (le nom affiché peut le cacher)');
  assert.equal(full.tokens[0].srd, 'vampire');
  assert.equal(p.playersMove, true);
  // sans brouillard : tout ce qui n'est pas caché
  assert.deepEqual(projectBoard(board, { mapData: { ...data, fog: { on: false } } }).tokens.map((t) => t.id), ['a', 'b', 'c', 'e']);
  // plateau illisible : rien n'est transmis
  assert.deepEqual(projectBoard({ tokens: [{ id: 'bad id', k: 'x' }] }).tokens, []);
});

test('opérations : ajout, déplacement, modification, suppression, réglages ; droits du joueur', () => {
  const ext = { w: 200, h: 200 };
  const full = { full: true, userId: 'gm', canWrite: true };
  const julien = { full: false, userId: 'u1', canWrite: true };
  let b = applyBoardOp(null, { op: 'add', tokens: [{ id: 't1', k: 'pc', name: 'Tobin', x: 15, y: 15, ctrl: 'u1' }, { id: 't2', k: 'monster', name: 'Ogre', x: 55, y: 55, size: 'L' }] }, full, ext);
  assert.equal(b.tokens.length, 2);
  assert.throws(() => applyBoardOp(b, { op: 'move', id: 't1', x: 25, y: 15 }, julien, ext), BoardError, 'pas encore permis');
  b = applyBoardOp(b, { op: 'settings', playersMove: true, ft: 5, tv: true }, full, ext, '2026-12-05T20:00:00Z');
  assert.equal(b.tvAt, '2026-12-05T20:00:00Z');
  b = applyBoardOp(b, { op: 'move', id: 't1', x: 25, y: 15 }, julien, ext);
  assert.equal(b.tokens[0].x, 25);
  assert.throws(() => applyBoardOp(b, { op: 'move', id: 't2', x: 25, y: 15 }, julien, ext), (e) => e.code === 'forbidden');
  assert.throws(() => applyBoardOp(b, { op: 'remove', ids: ['t2'] }, julien, ext), (e) => e.code === 'forbidden');
  assert.throws(() => applyBoardOp(b, { op: 'move', id: 'zz', x: 1, y: 1 }, full, ext), (e) => e.code === 'not_found');
  assert.throws(() => applyBoardOp(b, { op: 'move', id: 't1', x: 900, y: 1 }, full, ext), (e) => e.code === 'bad_board');
  // jeton caché : son joueur ne le déplace plus
  b = applyBoardOp(b, { op: 'update', id: 't1', patch: { hidden: true, name: 'Tobin le discret', color: 'green' } }, full, ext);
  assert.equal(b.tokens[0].name, 'Tobin le discret');
  assert.throws(() => applyBoardOp(b, { op: 'move', id: 't1', x: 35, y: 15 }, julien, ext), (e) => e.code === 'forbidden');
  b = applyBoardOp(b, { op: 'update', id: 't1', patch: { hidden: false, color: null } }, full, ext);
  assert.equal(b.tokens[0].hidden, undefined); assert.equal(b.tokens[0].color, undefined);
  assert.throws(() => applyBoardOp(b, { op: 'update', id: 't1', patch: { color: 'fuchsia-fluo' } }, full, ext), (e) => e.code === 'bad_board');
  b = applyBoardOp(b, { op: 'tplAdd', tpl: { id: 'g', shape: 'cone', x: 10, y: 10, size: 15, dir: 450 } }, full, ext);
  assert.equal(b.templates[0].dir, 90);
  b = applyBoardOp(b, { op: 'remove', ids: ['t2'] }, full, ext);
  assert.deepEqual(b.tokens.map((t) => t.id), ['t1']);
  b = applyBoardOp(b, { op: 'clear', what: 'templates' }, full, ext);
  assert.equal(b.templates.length, 0);
  assert.throws(() => normalizeBoard({ tokens: [{ id: 'a', k: 'pc', name: '', x: 1, y: 1 }, { id: 'a', k: 'pc', name: '', x: 1, y: 1 }] }), /double/);
  // lien avec le combat (combat lancé depuis la carte) et jetons cachés montrés d'un geste : MJ seulement
  b = applyBoardOp(b, { op: 'add', tokens: [{ id: 'm1', k: 'monster', name: 'Gobelin 1', x: 45, y: 45, hidden: true }, { id: 'm2', k: 'trap', name: 'Fosse', x: 65, y: 45, hidden: true }] }, full, ext);
  b = applyBoardOp(b, { op: 'link', links: [{ id: 't1', combatantId: 'c-pc' }, { id: 'm1', combatantId: 'c-gob' }] }, full, ext);
  assert.deepEqual(b.tokens.map((t) => t.combatantId || null), ['c-pc', 'c-gob', null]);
  assert.throws(() => applyBoardOp(b, { op: 'link', links: [{ id: 't1', combatantId: 'x' }] }, julien, ext), (e) => e.code === 'forbidden');
  assert.throws(() => applyBoardOp(b, { op: 'link', links: [{ id: 'absent', combatantId: 'x' }] }, full, ext), (e) => e.code === 'not_found');
  b = applyBoardOp(b, { op: 'link', links: [{ id: 't1', combatantId: null }] }, full, ext);
  assert.equal(b.tokens[0].combatantId, undefined);
  assert.throws(() => applyBoardOp(b, { op: 'reveal' }, julien, ext), (e) => e.code === 'forbidden');
  b = applyBoardOp(b, { op: 'reveal', ids: ['m1'] }, full, ext);
  assert.deepEqual(b.tokens.filter((t) => t.hidden).map((t) => t.id), ['m2']);
  b = applyBoardOp(b, { op: 'reveal' }, full, ext);
  // 2.4 (M8) : « Montrer les jetons cachés » laisse les pièges cachés ; un piège se montre en le nommant
  assert.deepEqual(b.tokens.filter((t) => t.hidden).map((t) => t.id), ['m2']);
  b = applyBoardOp(b, { op: 'reveal', ids: ['m2'] }, full, ext);
  assert.equal(b.tokens.filter((t) => t.hidden).length, 0);
});

test('lien avec le combat : jeton tiré d’un combattant, noms numérotés, taille du SRD, cases libres', () => {
  const pc = tokenFromCombatant({ id: 'c1', kind: 'pc', name: 'Tobin', ownerId: 'u1', characterId: 'ch1' }, { id: 't1', x: 5, y: 5 });
  assert.deepEqual({ k: pc.k, ctrl: pc.ctrl, charId: pc.charId, combatantId: pc.combatantId, color: pc.color }, { k: 'pc', ctrl: 'u1', charId: 'ch1', combatantId: 'c1', color: playerColor('u1') });
  const ogre = tokenFromCombatant({ id: 'c2', kind: 'npc', name: 'Ogre', hidden: true, srd: { kind: 'monstre', id: 'ogre' } }, { id: 't2', x: 5, y: 5, size: 'L' });
  assert.deepEqual({ k: ogre.k, hidden: ogre.hidden, size: ogre.size, srd: ogre.srd }, { k: 'monster', hidden: true, size: 'L', srd: 'ogre' });
  assert.equal(tokenFromCombatant({ id: 'c3', kind: 'ally', name: 'Garde' }, { id: 't3', x: 1, y: 1 }).k, 'npc');
  assert.equal(tokenFromCombatant({ id: 'c4', kind: 'lair', name: 'Repaire' }, { id: 't4', x: 1, y: 1 }), null, 'pas de jeton pour les actions de repaire');
  assert.equal(nextName('Gobelin', []), 'Gobelin');
  assert.equal(nextName('Gobelin', ['Gobelin 1', 'Gobelin 2']), 'Gobelin 3');
  assert.equal(nextName('Gobelin 4', ['Gobelin']), 'Gobelin 2');
  assert.equal(sizeFromSrd('Large'), 'L');
  assert.equal(sizeFromSrd('Medium or Small'), 'M');
  assert.equal(sizeFromSrd(''), 'M');
  const free = nearestFree(sq, 5 * 20 + 5, 3, (i) => i === 5 * 20 + 5);
  assert.equal(free.length, 3);
  assert.ok(!free.includes(5 * 20 + 5) && free.every((i) => Math.abs((i % 20) - 5) <= 1 && Math.abs(Math.floor(i / 20) - 5) <= 1), 'les plus proches, sans la case occupée');
});

test('jetons : initiales, couleur du joueur stable, couleur par genre', () => {
  assert.equal(initials('Gobelin 3'), 'G3');
  assert.equal(initials('Tobin Sinistrel'), 'TS');
  assert.equal(initials('Ogre'), 'OG');
  assert.equal(initials('Tobin « Lefty » Sinistrel'), 'TL', 'ponctuation ignorée');
  assert.equal(initials(''), '?');
  assert.equal(playerColor('u1'), playerColor('u1'));
  assert.ok(COLORS[playerColor('u2')]);
  assert.equal(tokenColor({ k: 'monster' }), COLORS.red);
  assert.equal(tokenColor({ k: 'pc', color: 'green' }), COLORS.green);
});

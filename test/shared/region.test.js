// 2.4 (lot 3, M5) carte de région vivante : temps de marche, danger, jet de rencontre, cases dégagées, opérations,
// projection pour les joueurs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { regionOf, stepMinutes, dangerAt, encounterFor, sightCells, applyRegionOp, projectRegion, currentRoute, routeTotals, routeSummary, RegionError, REGION_LIMITS } from '../../shared/region.js';
import { gridInfo, cellDistance, featChar, FEAT } from '../../shared/mapdata.js';

const g = gridInfo({ kind: 'hex', cols: 6, rows: 5, cell: 40, orient: 'flat' });
const cells = 'pppppp' + 'ffffff' + 'hhhhhh' + 'mmmmmm' + 'wwssss';
const feat = (featChar(FEAT.village) + featChar(FEAT.road).repeat(2)) + 'a'.repeat(27);
let ids = 0;
const env = (over = {}) => ({ g, cells, feat, now: 1000, userId: 'u-mj', newId: () => `id${++ids}`, rng: () => 20, ...over });
const run = (reg, body, over) => applyRegionOp(reg, body, env(over));

test('valeurs par défaut, bornes et éléments illisibles retirés', () => {
  const r = regionOf({}, g.n);
  assert.deepEqual([r.on, r.home, r.dist, r.miles, r.pace, r.sight, r.clock, r.enc, r.party, r.routes, r.cells], [false, null, 0, 6, 'normal', 1, true, 'ask', null, [], {}]);
  const x = regionOf({ region: { on: 1, home: 99, miles: 500, pace: 'warp', sight: 9, clock: false, party: 3, routes: [{ id: 'a', steps: [{ i: 1 }, { i: 99 }] }, { id: 'b', steps: [] }, 'x'], cells: { 2: { d: 7, log: [{ text: ' ' }, { id: 'l', text: 'Ours' }] }, 999: { d: 1 } } } }, g.n);
  assert.deepEqual([x.on, x.home, x.miles, x.pace, x.sight, x.clock, x.party], [true, null, REGION_LIMITS.miles, 'normal', 2, false, 3]);
  assert.deepEqual(x.routes.map((r) => [r.id, r.steps.map((s) => s.i)]), [['a', [1]]]);
  assert.deepEqual(x.cells, { 2: { log: [{ id: 'l', text: 'Ours', at: null, by: null }] } });
});

test('temps de marche : rythme, terrain, route', () => {
  assert.equal(stepMinutes({ letter: 'p', pace: 'normal', miles: 6 }), 120, '6 milles à 3 mi/h');
  assert.equal(stepMinutes({ letter: 'f', pace: 'normal', miles: 6 }), 240, 'forêt × 2');
  assert.equal(stepMinutes({ letter: 'm', pace: 'normal', miles: 6 }), 360, 'montagne × 3');
  assert.equal(stepMinutes({ letter: 'm', road: true, pace: 'normal', miles: 6 }), 120, 'une route ramène à × 1');
  assert.equal(stepMinutes({ letter: 'p', pace: 'fast', miles: 6 }), 90);
  assert.equal(stepMinutes({ letter: 'p', pace: 'slow', miles: 6 }), 180);
  assert.equal(stepMinutes({ letter: 'p', pace: 'normal', miles: 1 }), 20);
  assert.equal(stepMinutes({ letter: '_', pace: 'normal', miles: 6 }), 120, 'sans terrain : × 1');
});

test('danger : posé par le MJ, sinon selon la distance au départ (option)', () => {
  const r = regionOf({ region: { home: 0, dist: 2, cells: { 5: { d: 0 }, 12: { d: 3 } } } }, g.n);
  assert.equal(dangerAt(r, g, 0), 0);
  assert.equal(cellDistance(g, 0, 2), 2);
  assert.equal(dangerAt(r, g, 2), 1, 'deux cases : un cran');
  assert.equal(dangerAt(r, g, 5), 0, 'posé par le MJ : 0 malgré la distance');
  assert.equal(dangerAt(r, g, 12), 3);
  assert.equal(dangerAt(r, g, 29), 3, 'plafond');
  assert.equal(dangerAt(regionOf({ region: { home: 0 } }, g.n), g, 29), 0, 'option coupée');
});

test('jet de rencontre : seuil selon le danger, milieu selon le terrain, village', () => {
  assert.deepEqual(encounterFor('f', 'a', 0), { need: 19, env: 'forest', diff: 'low' });
  assert.deepEqual(encounterFor('m', 'a', 2), { need: 15, env: 'mountain', diff: 'moderate' });
  assert.deepEqual(encounterFor('s', 'a', 3), { need: 13, env: 'swamp', diff: 'high' });
  assert.deepEqual(encounterFor('w', 'a', 1), { need: 17, env: 'coast', diff: 'low' });
  assert.deepEqual(encounterFor('p', featChar(FEAT.village), 3), { need: 20, env: 'urban', diff: 'high' });
  assert.equal(encounterFor('_', 'a', 0).env, 'any');
});

test('cases dégagées autour du groupe', () => {
  assert.deepEqual(sightCells(g, 14, 0), [14]);
  const one = sightCells(g, 14, 1);
  assert.equal(one.length, 7, 'la case et ses six voisines');
  assert.ok(one.every((j) => cellDistance(g, 14, j) <= 1));
  const two = sightCells(g, 14, 2);
  assert.ok(two.length > 7 && two.every((j) => cellDistance(g, 14, j) <= 2));
  assert.equal(sightCells(g, 0, 1).length, 3, 'coin de la carte');
});

test('départ, pas, jet, retour en arrière, fin ; erreurs lisibles', () => {
  let r = regionOf({}, g.n);
  assert.throws(() => run(r, { op: 'start', at: 0 }), /Active d’abord/);
  r = run(r, { op: 'settings', on: true, home: 0, dist: 2, miles: 6 }).region;
  assert.throws(() => run(r, { op: 'move', to: 1 }), /Place d’abord le groupe/);
  const a = run(r, { op: 'start', at: 0, exp: 'e1', title: 'La tour' });
  r = a.region;
  assert.equal(r.party, 0);
  assert.deepEqual(r.routes[0].steps, [{ i: 0, at: 1000, min: 0, t: 'p' }]);
  assert.equal(a.reveal.length, 3);
  assert.throws(() => run(r, { op: 'move', to: 2 }), /une case à la fois/);
  assert.throws(() => run(r, { op: 'move', to: 999 }), /hors de la carte/);
  assert.throws(() => run(r, { op: 'roll' }), /Aucun jet/);
  // 0 → 1 (plaine avec route) puis 1 → 7 (forêt)
  const b = run(r, { op: 'move', to: 1 });
  assert.deepEqual(b.offer, { need: 19, env: 'grassland', diff: 'low', min: 120, danger: 0, terrain: 'p' });
  assert.equal(b.region.routes[0].steps[1].road, true);
  r = b.region;
  const c = run(r, { op: 'move', to: 7, pace: 'slow' });
  assert.equal(c.offer.min, 360, 'forêt au rythme lent : 6/2 × 60 × 2');
  r = c.region;
  const d = run(r, { op: 'roll' }, { rng: () => 19 });
  assert.deepEqual(d.roll, { need: 17, env: 'forest', diff: 'low', roll: 19, hit: true, cell: 7 }, 'deux cases du départ : danger 1');
  assert.throws(() => run(d.region, { op: 'roll' }), (e) => e instanceof RegionError && e.code === 'conflict');
  r = d.region;
  assert.deepEqual(routeTotals(currentRoute(r)), { cells: 2, min: 480 });
  assert.deepEqual(routeSummary('m1', currentRoute(r)), { mapId: 'm1', n: 2, min: 480, from: 0, to: 7, end: false });
  r = run(r, { op: 'undo' }).region;
  assert.equal(r.party, 1);
  r = run(r, { op: 'end' }, { now: 5000 }).region;
  assert.equal(r.routes[0].end, 5000);
  assert.equal(currentRoute(r), null);
  assert.throws(() => run(r, { op: 'move', to: 2 }), /Place d’abord/);
  // un nouveau départ termine la route en cours
  r = run(r, { op: 'start', at: 14 }).region;
  r = run(r, { op: 'start', at: 20 }, { now: null }).region;
  assert.equal(r.routes.length, 3);
  assert.equal(r.routes[1].end, true, 'sans temps de jeu');
  assert.equal(r.routes[2].steps[0].at, null);
  // retour en arrière jusqu'au bout : la route disparaît, le groupe revient à la fin de la précédente ? non : plus de route en cours
  r = run(r, { op: 'undo' }).region;
  assert.equal(r.routes.length, 2);
  assert.equal(r.party, null);
  assert.throws(() => run(r, { op: 'nope' }), /Opération inconnue/);
  assert.throws(() => run(r, { op: 'settings', miles: 0 }), /Taille de case invalide/);
  assert.throws(() => run(r, { op: 'settings', pace: 'warp' }), /Rythme inconnu/);
  assert.throws(() => run(r, { op: 'settings', enc: 'parfois' }), /jet de rencontre inconnu/);
  assert.equal(run(r, { op: 'settings', enc: 'auto' }).region.enc, 'auto');
});

test('danger et événements des cases ; projection pour les joueurs', () => {
  let r = run(regionOf({}, g.n), { op: 'settings', on: true }).region;
  r = run(r, { op: 'start', at: 0 }).region;
  r = run(r, { op: 'move', to: 1 }).region;
  r = run(r, { op: 'danger', cell: 1, level: 2 }).region;
  assert.throws(() => run(r, { op: 'danger', cell: 1, level: 4 }), /de 0 à 3/);
  r = run(r, { op: 'log', cell: 1, text: 'Traces d’ours' }).region;
  r = run(r, { op: 'log', cell: 1, text: 'Le MJ sait que c’est un piège', gm: true }).region;
  r = run(r, { op: 'log', cell: 20, text: 'Caché' }).region;
  assert.throws(() => run(r, { op: 'log', cell: 1, text: '  ' }), /Écris/);
  assert.equal(r.cells[1].log.length, 2);
  assert.equal(r.cells[1].log[0].by, 'u-mj');
  const id = r.cells[1].log[1].id;
  assert.equal(run(r, { op: 'unlog', cell: 1, id }).region.cells[1].log.length, 1);
  assert.throws(() => run(r, { op: 'unlog', cell: 1, id: 'zz' }), (e) => e.code === 'not_found');
  assert.equal(run(r, { op: 'danger', cell: 1, level: null }).region.cells[1].d, undefined);
  // brouillard : seules les cases 0, 1 et leurs voisines sont révélées
  const rev = Array.from({ length: g.n }, (_, i) => ([0, 1, 2, 6, 7].includes(i) ? 'r' : 'h')).join('');
  const p = projectRegion(r, { rev });
  assert.deepEqual(Object.keys(p.cells), ['1']);
  assert.deepEqual(p.cells[1], { d: 2, log: [{ id: r.cells[1].log[0].id, text: 'Traces d’ours', at: 1000 }] }, 'secret et auteur retirés');
  assert.ok(p.routes[0].steps.every((s) => s.enc === undefined), 'jets du MJ retirés');
  assert.equal(p.party, 1);
  const hidden = projectRegion({ ...r, party: 20, home: 20 }, { rev });
  assert.equal(hidden.party, null); assert.equal(hidden.home, null);
  assert.equal(projectRegion(r, { full: true }), r);
  assert.equal(projectRegion(r, { rev: null }).cells[20].log.length, 1, 'sans brouillard : tout est visible');
});

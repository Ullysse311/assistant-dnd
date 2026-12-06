// 2.4 (lot 3, M5) carte de région vivante : données à part de la carte (jamais écrites par PATCH ni servies avec
// elle), écriture par le MJ ou l'auteur, brouillard dégagé autour du groupe, projection pour les joueurs, jet de
// rencontre tiré par le serveur, résumé du trajet sur l'expédition reliée.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { rleDecode } from '../../shared/mapdata.js';

let srv, P, B, map, ex;
const grid = { kind: 'hex', cols: 6, rows: 5, cell: 40, orient: 'flat', ox: 0, oy: 0, cells: 'p6f6h6m6w2s4', feat: 'cb2a27' };
const R = (c) => c.get(`${B}/entries/${map}/region`);
const op = (c, body) => c.post(`${B}/entries/${map}/region`, body);
const revOf = async (c) => { const e = (await c.get(`${B}/entries/${map}`)).body; return rleDecode(e.data.fog.rev, 30, 'hr'); };

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  const m = await P.gm.post(`${B}/entries`, { type: 'map', title: 'Les Marches', visibility: 'group', data: { grid, fog: { on: true, rev: 'h30' }, width: 400, height: 380 } });
  assert.equal(m.status, 201, m.text);
  map = m.body.id;
  const e = await P.julien.post(`${B}/entries`, { type: 'expedition', title: 'La tour du marais', visibility: 'group', collab: true, data: { status: 'proposed', signups: [] } });
  ex = e.body.id;
  await P.gm.patch(`/api/campaigns/${P.cid}`, { settings: { clock: { minute: 480, day: 1 } } });
});
after(async () => { await srv.close(); });

test('lecture : carte de région éteinte par défaut ; seuls le MJ et l’auteur la font vivre', async () => {
  const r = await R(P.julien);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([r.body.region.on, r.body.grid, r.body.canEdit], [false, true, false]);
  assert.equal((await R(P.gm)).body.canEdit, true);
  assert.equal((await op(P.julien, { op: 'settings', on: true })).status, 403);
  assert.equal((await op(P.guest, { op: 'settings', on: true })).status, 403);
  assert.equal((await op(P.gm, { op: 'start', at: 0 })).status, 400, 'pas encore activée');
  const s = await op(P.gm, { op: 'settings', on: true, home: 0, dist: 2, miles: 6, sight: 1 });
  assert.equal(s.status, 200, s.text);
  assert.deepEqual([s.body.region.on, s.body.region.home, s.body.region.dist], [true, 0, 2]);
  assert.equal((await op(P.gm, { op: 'settings', miles: 500 })).status, 400);
  // une carte sans grille ne peut pas vivre
  const plain = (await P.gm.post(`${B}/entries`, { type: 'map', title: 'Image seule', visibility: 'group', data: { width: 10, height: 10 } })).body;
  assert.equal((await P.gm.get(`${B}/entries/${plain.id}/region`)).body.grid, false);
  assert.equal((await P.gm.post(`${B}/entries/${plain.id}/region`, { op: 'settings', on: true })).status, 400);
});

test('départ relié à une expédition, pas d’une case : brouillard dégagé, temps de marche, jet proposé', async () => {
  const v0 = (await P.gm.get(`${B}/entries/${map}`)).body.version;
  const a = await op(P.gm, { op: 'start', at: 0, exp: ex });
  assert.equal(a.status, 200, a.text);
  assert.equal(a.body.opened, 3, 'la case et ses deux voisines (coin)');
  const route = a.body.region.routes[0];
  assert.deepEqual([route.exp, route.title, route.steps[0].i, route.steps[0].t], [ex, 'La tour du marais', 0, 'p']);
  assert.equal(route.steps[0].at, 1 * 1440 + 480, 'temps de jeu de la campagne');
  assert.equal((await P.gm.get(`${B}/entries/${map}`)).body.version, v0 + 1, 'brouillard changé : version suivante');
  const rev = await revOf(P.julien);
  assert.equal(rev.slice(0, 2), 'rr');
  assert.equal(rev[29], 'h');
  assert.equal((await op(P.gm, { op: 'move', to: 3 })).status, 400, 'une case à la fois');
  const b = await op(P.gm, { op: 'move', to: 1 });
  assert.equal(b.status, 200, b.text);
  assert.deepEqual(b.body.offer, { need: 19, env: 'grassland', diff: 'low', min: 120, danger: 0, terrain: 'p' });
  assert.equal(b.body.region.party, 1);
  const c = await op(P.gm, { op: 'move', to: 7 });
  assert.equal(c.body.offer.min, 240, 'forêt');
  assert.equal(c.body.offer.need, 17, 'deux cases du départ : danger 1');
  // le jet est tiré par le serveur, une seule fois
  const roll = await op(P.gm, { op: 'roll' });
  assert.equal(roll.status, 200, roll.text);
  assert.ok(roll.body.roll.roll >= 1 && roll.body.roll.roll <= 20);
  assert.equal(roll.body.roll.hit, roll.body.roll.roll >= 17);
  assert.equal((await op(P.gm, { op: 'roll' })).status, 409);
  // l'expédition résume son trajet ; personne ne l'écrit à la main
  const e = (await P.julien.get(`${B}/entries/${ex}`)).body;
  assert.deepEqual(e.data.route, { mapId: map, n: 2, min: 360, from: 0, to: 7, end: false });
  const w = await P.julien.patch(`${B}/entries/${ex}`, { data: { ...e.data, route: { mapId: 'x', n: 99 } } });
  assert.equal(w.status, 200, w.text);
  assert.equal(w.body.data.route.n, 2, 'trajet gardé');
});

test('les données de région ne passent jamais par l’entrée de la carte', async () => {
  const e = (await P.gm.get(`${B}/entries/${map}`)).body;
  assert.equal(e.data.region, undefined, 'pas servie avec la carte');
  const r = await P.gm.patch(`${B}/entries/${map}`, { data: { ...e.data, region: { on: false, routes: [] } }, ifVersion: e.version });
  assert.equal(r.status, 200, r.text);
  assert.equal((await R(P.gm)).body.region.on, true, 'PATCH ne l’écrit pas');
  assert.equal((await R(P.gm)).body.region.routes[0].steps.length, 3);
});

test('danger, événements, projection pour les joueurs ; retour en arrière et fin de route', async () => {
  assert.equal((await op(P.gm, { op: 'danger', cell: 7, level: 3 })).status, 200);
  assert.equal((await op(P.gm, { op: 'log', cell: 7, text: 'Embuscade de loups' })).status, 200);
  assert.equal((await op(P.gm, { op: 'log', cell: 7, text: 'Le nid est au nord', gm: true })).status, 200);
  assert.equal((await op(P.gm, { op: 'log', cell: 29, text: 'Repaire secret' })).status, 200);
  assert.equal((await op(P.julien, { op: 'log', cell: 7, text: 'Moi aussi' })).status, 403);
  const j = (await R(P.julien)).body.region;
  assert.deepEqual(j.cells[7].d, 3);
  assert.deepEqual(j.cells[7].log.map((l) => l.text), ['Embuscade de loups']);
  assert.equal(j.cells[29], undefined, 'case cachée');
  assert.ok(j.routes[0].steps.every((s) => s.enc === undefined), 'jets du MJ invisibles');
  assert.equal(j.party, 7);
  const g = (await R(P.gm)).body.region;
  assert.equal(g.cells[7].log.length, 2);
  assert.ok(g.routes[0].steps[2].enc.roll >= 1);
  // anglais pour un compte anglophone
  await P.remy.patch('/api/me', { lang: 'en' });
  assert.match((await op(P.remy, { op: 'end' })).body.error.message, /Only the GM and the map’s author/);
  await P.remy.patch('/api/me', { lang: 'fr' });
  assert.match((await op(P.gm, { op: 'move', to: 20 })).body.error.message, /une case à la fois/);
  // retour en arrière : le groupe revient, l'expédition suit ; fin de route
  const u = await op(P.gm, { op: 'undo' });
  assert.equal(u.body.region.party, 1);
  assert.equal((await P.gm.get(`${B}/entries/${ex}`)).body.data.route.n, 1);
  const end = await op(P.gm, { op: 'end' });
  assert.equal(end.status, 200);
  assert.equal((await P.gm.get(`${B}/entries/${ex}`)).body.data.route.end, true);
  assert.equal((await op(P.gm, { op: 'move', to: 2 })).status, 400, 'plus de route en cours');
  assert.equal((await P.gm.post(`${B}/entries/${map}/region`, { op: 'start', at: 2, exp: 'inconnue' })).status, 404);
});

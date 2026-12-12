// 4.0 (finitions-c) : murs fins, fenêtres et portes fermées d'un plan arrêtent le déplacement des jetons des joueurs,
// contre le serveur (services/board.js → shared/board.js move, shared/plan.js moveBlocking) ; le MJ passe outre ;
// l'état en jeu des portes compte ; refus 409 « blocked », message traduit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { rleEncode } from '../../shared/mapdata.js';
import { emptyPlan, encodePlan, vIndex } from '../../shared/plan.js';

let srv, P, B;
const COLS = 10, ROWS = 6;
const at = (c, r) => ({ x: c * 10 + 5, y: r * 10 + 5 });
const idx = (c, r) => r * COLS + c;
const KEY = 'v' + vIndex({ cols: COLS }, 5, 2);
/** Deux pièces (colonnes 0–4 et 5–9) séparées par un mur fin en x = 5, percé d'une porte en ligne 2. */
function plan(door) {
  const pl = emptyPlan({ kind: 'square', cols: COLS, rows: ROWS, n: COLS * ROWS });
  const ev = pl.ev.split('');
  for (let r = 0; r < ROWS; r++) ev[vIndex({ cols: COLS }, 5, r)] = r === 2 ? door : 'w';
  pl.ev = ev.join('');
  return encodePlan(pl);
}
async function newMap(door) {
  const data = { grid: { kind: 'square', cols: COLS, rows: ROWS, cell: 10, ox: 0, oy: 0, cells: rleEncode('.'.repeat(COLS * ROWS)) }, width: 100, height: 60, plan: plan(door) };
  const m = await P.gm.post(`${B}/entries`, { type: 'map', title: 'Deux pièces', visibility: 'group', data });
  assert.equal(m.status, 201, m.text);
  const url = `${B}/entries/${m.body.id}/board`;
  const r = await P.gm.post(url, { op: 'add', tokens: [{ id: 'pc', k: 'pc', name: 'Héros', ...at(3, 2), ctrl: P.julien.user.id }] });
  assert.equal(r.status, 200, r.text);
  assert.equal((await P.gm.post(url, { op: 'settings', playersMove: true })).status, 200);
  return url;
}
const pos = (r) => { const t = r.body.board.tokens.find((x) => x.id === 'pc'); return [t.x, t.y]; };

before(async () => { srv = await startServer(); P = await party(srv); B = `/api/campaigns/${P.cid}`; });
after(async () => { await srv.close(); });

test('passage : le joueur ne traverse pas la porte fermée ni le mur, la traverse ouverte ; le MJ passe outre', async () => {
  const url = await newMap('d');
  const { gm, julien } = P;
  let r = await julien.post(url, { op: 'move', id: 'pc', ...at(6, 2) });
  assert.equal(r.status, 409, r.text);
  assert.equal(r.body.error.code, 'blocked');
  assert.equal(r.body.error.message, 'Un mur ou une porte fermée barre le passage.');
  r = await julien.post(url, { op: 'move', id: 'pc', ...at(8, 5) });
  assert.equal(r.status, 409, 'à travers le mur, en biais');
  // rien n'a bougé
  assert.deepEqual(pos(await julien.get(url)), [at(3, 2).x, at(3, 2).y]);
  // dans sa pièce : libre
  r = await julien.post(url, { op: 'move', id: 'pc', ...at(4, 2) });
  assert.equal(r.status, 200, r.text);
  // le MJ passe outre (il pose le jeton où il veut), puis le ramène
  r = await gm.post(url, { op: 'move', id: 'pc', ...at(7, 4) });
  assert.equal(r.status, 200, r.text);
  assert.equal((await gm.post(url, { op: 'move', id: 'pc', ...at(4, 2) })).status, 200);
  // la porte ouverte en jeu par le MJ : le joueur passe, tout droit ou par les cases du glisser
  assert.equal((await gm.post(url, { op: 'door', edges: [KEY], state: 'o' })).status, 200);
  r = await julien.post(url, { op: 'move', id: 'pc', ...at(6, 2) });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(pos(r), [at(6, 2).x, at(6, 2).y]);
  r = await julien.post(url, { op: 'move', id: 'pc', ...at(1, 5), path: [idx(5, 2), idx(4, 2), idx(3, 3)] });
  assert.equal(r.status, 200, r.text);
  // à travers le mur sans passer par la porte : refusé, même avec la porte ouverte
  r = await julien.post(url, { op: 'move', id: 'pc', ...at(8, 5) });
  assert.equal(r.status, 409);
  // refermée (et verrouillée) en jeu : de nouveau arrêté
  assert.equal((await gm.post(url, { op: 'door', edges: [KEY], state: 'l' })).status, 200);
  r = await julien.post(url, { op: 'move', id: 'pc', ...at(7, 2), path: [idx(4, 2), idx(5, 2)] });
  assert.equal(r.status, 409);
});

test('passage : porte secrète et fenêtre arrêtent le joueur ; message en anglais pour un compte anglais', async () => {
  for (const door of ['s', 'n']) {
    const url = await newMap(door);
    const r = await P.julien.post(url, { op: 'move', id: 'pc', ...at(6, 2) });
    assert.equal(r.status, 409, `porte « ${door} »`);
  }
  const url = await newMap('d');
  assert.equal((await P.julien.patch('/api/me', { lang: 'en' })).status, 200);
  try {
    const r = await P.julien.post(url, { op: 'move', id: 'pc', ...at(6, 2) });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.message, 'A wall or a closed door blocks the way.');
  } finally { await P.julien.patch('/api/me', { lang: 'fr' }); }
});

test('passage : une carte sans plan reste comme avant', async () => {
  const data = { grid: { kind: 'square', cols: COLS, rows: ROWS, cell: 10, ox: 0, oy: 0, cells: rleEncode('.'.repeat(COLS * ROWS)) }, width: 100, height: 60 };
  const m = await P.gm.post(`${B}/entries`, { type: 'map', title: 'Sans plan', visibility: 'group', data });
  const url = `${B}/entries/${m.body.id}/board`;
  await P.gm.post(url, { op: 'add', tokens: [{ id: 'pc', k: 'pc', name: 'Héros', ...at(3, 2), ctrl: P.julien.user.id }] });
  await P.gm.post(url, { op: 'settings', playersMove: true });
  const r = await P.julien.post(url, { op: 'move', id: 'pc', ...at(8, 5) });
  assert.equal(r.status, 200, r.text);
});

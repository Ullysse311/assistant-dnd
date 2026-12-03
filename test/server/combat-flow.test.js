// Déroulé d'un combat de soirée (QA de la v1.1) : tours des monstres cachés, round 1 après les initiatives,
// résumé publié au groupe sans secrets
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, tobinId, sazId;
const B = () => `/api/campaigns/${P.cid}`;
before(async () => {
  srv = await startServer(); P = await party(srv);
  const C = `${B()}/characters`;
  tobinId = (await P.julien.post(C, { name: 'Tobin', sheet: { name: 'Tobin', hp: { current: 35, max: 35, temp: 0 }, ac: 16 }, shareGroup: 'full' })).body.id;
  sazId = (await P.remy.post(C, { name: 'Saz', sheet: { name: 'Saz', hp: { current: 40, max: 40, temp: 0 }, ac: 14 }, shareGroup: 'status' })).body.id;
});
after(async () => { await srv.close(); });
const op = (c, id, action, args = {}) => c.post(`${B()}/combats/${id}/ops`, { action, args });
const turnName = (v) => v.order.find((x) => x.id === v.turnId)?.name;

test('round 1 : les personnages qui rejoignent après le lancement jouent dans l’ordre d’initiative', async () => {
  const { gm, julien, remy } = P;
  const c = (await gm.post(`${B()}/combats`, { name: 'Embuscade', combatants: [{ name: 'Goblin Boss', init: 11, hp: 21 }, { name: 'Goblin Warrior', init: 9, hp: 10 }] })).body;
  assert.equal(turnName(c), 'Goblin Boss');
  await op(julien, c.id, 'join', { characterId: tobinId, init: 17 });
  const v = (await op(remy, c.id, 'join', { characterId: sazId, init: 12 })).body;
  assert.deepEqual(v.order.map((x) => x.name), ['Tobin', 'Saz', 'Goblin Boss', 'Goblin Warrior']);
  assert.equal(turnName((await gm.get(`${B()}/combat`)).body.current), 'Tobin', 'personne n’a joué : le round 1 commence en haut');
  // une fois le combat commencé, un retardataire ne vole pas le tour en cours
  const g = (await op(julien, c.id, 'next')).body;
  assert.equal(turnName(g), 'Saz');
  const late = (await P.gm.post(`${B()}/combats/${c.id}/ops`, { action: 'add', args: { combatants: [{ name: 'Wolf', init: 20, hp: 11 }] } })).body;
  assert.equal(turnName(late), 'Saz', 'combat commencé : le tour en cours ne bouge pas');
  await op(gm, c.id, 'end');
});

test('un monstre caché joue son tour même quand c’est un joueur qui termine le sien', async () => {
  const { gm, julien, remy } = P;
  const c = (await gm.post(`${B()}/combats`, { name: 'Crypte', combatants: [{ name: 'Goblin Boss', init: 11, hp: 21, hidden: true }, { name: 'Goblin Warrior 1', init: 9, hp: 10 }] })).body;
  await op(julien, c.id, 'join', { characterId: tobinId, init: 17 });
  await op(remy, c.id, 'join', { characterId: sazId, init: 12 });
  await op(julien, c.id, 'next'); // Tobin → Saz
  const afterSaz = (await op(remy, c.id, 'next')).body; // Saz termine son tour
  assert.equal(afterSaz.turnId, null, 'le joueur ne voit pas qui joue (monstre caché)');
  const gmView = (await gm.get(`${B()}/combat`)).body.current;
  assert.equal(turnName(gmView), 'Goblin Boss', 'le monstre caché n’est pas sauté');
  assert.equal(turnName((await op(gm, c.id, 'next')).body), 'Goblin Warrior 1');
  await op(gm, c.id, 'end');
});

test('résumé publié au groupe : ni monstre resté caché, ni secret du meneur, ni dégâts d’un personnage partagé en « état »', async () => {
  const { gm, julien, remy } = P;
  const s = (await gm.post(`${B()}/sessions`, { title: 'Soirée 5' })).body;
  const c = (await gm.post(`${B()}/combats`, { name: 'Route du nord', combatants: [{ name: 'Goblin Boss', init: 11, hp: 21, hidden: true }, { name: 'Goblin Warrior', init: 9, hp: 10 }] })).body;
  const order = (await gm.get(`${B()}/combat`)).body.current.order;
  for (const x of order) await op(gm, c.id, 'update', { id: x.id, damage: 30 });
  await julien.post(`${B()}/characters/${tobinId}/actions`, { action: 'damage', args: { amount: 12 } });
  await remy.post(`${B()}/characters/${sazId}/actions`, { action: 'damage', args: { amount: 8 } });
  await op(gm, c.id, 'end');
  const mine = (await gm.get(`${B()}/sessions/${s.id}/digest`)).body;
  assert.ok(JSON.stringify(mine).includes('Goblin Boss'), 'le MJ voit tout dans sa propre vue');
  const pub = (await gm.get(`${B()}/sessions/${s.id}/digest?audience=group`)).body;
  const txt = JSON.stringify(pub);
  assert.ok(!txt.includes('Goblin Boss'), `monstre jamais révélé : ${txt}`);
  assert.ok(pub.combats[0].defeated.some((d) => d.name === 'Goblin Warrior'));
  assert.ok(pub.damage.some((d) => d.name === 'Tobin' && d.taken === 12), 'Tobin partagé en entier');
  assert.ok(!pub.damage.some((d) => d.name === 'Saz'), 'Saz ne partage que son état');
  // Rémy, auteur du résumé, peut publier ses propres dégâts
  const byRemy = (await remy.get(`${B()}/sessions/${s.id}/digest?audience=group`)).body;
  assert.ok(byRemy.damage.some((d) => d.name === 'Saz' && d.taken === 8));
});

test('un invité ne lance pas de dés dans l’historique de la table (il n’écrit jamais)', async () => {
  const r = await P.guest.post(`${B()}/dice`, { expr: '1d20', visibility: 'group' });
  assert.equal(r.status, 403);
  assert.equal((await P.julien.post(`${B()}/dice`, { expr: '1d20', visibility: 'group' })).status, 201);
});

test('PV d’un monstre cachés aux joueurs : ils ne savent que s’il est vaincu (sauf « PV visibles »)', async () => {
  const { gm, julien } = P;
  const cur = (await gm.get(`${B()}/combat`)).body.current;
  if (cur) await op(gm, cur.id, 'end');
  const c = (await gm.post(`${B()}/combats`, { name: 'Pont', combatants: [{ name: 'Bandit', init: 12, hp: 11 }] })).body;
  const bid = c.order.find((x) => x.name === 'Bandit').id;
  await op(gm, c.id, 'update', { id: bid, damage: 7 });
  const seen = () => julien.get(`${B()}/combats/${c.id}`).then((r) => r.body.order.find((x) => x.id === bid));
  let b = await seen();
  assert.equal(b.hp, undefined); assert.equal(b.hpState, undefined, 'pas de « en sang » pour un joueur');
  assert.equal((await gm.get(`${B()}/combats/${c.id}`)).body.order.find((x) => x.id === bid).hpState, 'bloodied');
  await op(gm, c.id, 'update', { id: bid, damage: 10 });
  b = await seen();
  assert.equal(b.hpState, 'down', 'vaincu : visible de tous');
  await op(gm, c.id, 'update', { id: bid, damage: -5, showHp: true });
  b = await seen();
  assert.equal(b.hpState, 'bloodied'); assert.equal(b.hp.current, 5);
  await op(gm, c.id, 'end');
});

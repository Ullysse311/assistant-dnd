// Chantier R1 (ré-audit des règles 2.0, N26) : le combat partagé affiche la CA calculée par le moteur (armure, bonus sourcés,
// bonus du MJ), pas la CA brute de la fiche.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, ninaId, plainId;
const B = () => `/api/campaigns/${P.cid}`;
before(async () => {
  srv = await startServer(); P = await party(srv);
  const C = `${B()}/characters`;
  // CA saisie (acMode manuel) + Cape de protection déclarée comme bonus sourcé : 14 + 1
  ninaId = (await P.julien.post(C, { name: 'Nina', sheet: { name: 'Nina', hp: { current: 20, max: 20, temp: 0 }, ac: 14, bonuses: [{ id: 'cape', target: 'ac', value: 1, label: 'Cape de protection', source: 'item' }] }, shareGroup: 'full' })).body.id;
  plainId = (await P.remy.post(C, { name: 'Saz', sheet: { name: 'Saz', hp: { current: 40, max: 40, temp: 0 }, ac: 16 }, shareGroup: 'full' })).body.id;
});
after(async () => { await srv.close(); });
const op = (c, id, action, args = {}) => c.post(`${B()}/combats/${id}/ops`, { action, args });

test('N26 combat partagé : CA du moteur (bonus sourcés compris), CA de la fiche inchangée sans bonus', async () => {
  const c = (await P.gm.post(`${B()}/combats`, { name: 'Pont', combatants: [{ name: 'Ogre', init: 8, hp: 59 }] })).body;
  await op(P.julien, c.id, 'join', { characterId: ninaId, init: 15 });
  const v = (await op(P.remy, c.id, 'join', { characterId: plainId, init: 12 })).body;
  assert.equal(v.order.find((x) => x.name === 'Nina').ac, 15, '14 saisie + 1 (Cape de protection)');
  assert.equal(v.order.find((x) => x.name === 'Saz').ac, 16);
  await op(P.gm, c.id, 'end');
});

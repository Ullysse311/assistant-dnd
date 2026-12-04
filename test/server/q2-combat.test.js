// QA 2.0 du MJ (chantier Q2, MJ-10) : durée facultative des états d'une créature, décomptée au passage des tours
// (position d'expiration : « Précédent » puis « Suivant » ne la raccourcissent pas), rappel au meneur quand elle est
// écoulée (sans retirer l'état), réservée au meneur ; les joueurs ne voient ni la durée ni la ligne du journal.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { timerRound, timerExpired, timerLeft } from '../../server/services/combat.js';
import * as R from '../../shared/rules/index.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

test('calcul de l’expiration : round, bord du tour, combattant de référence', () => {
  // posée au tour 0 (round 1) sur le tour du combattant 1 : expire au round 1
  assert.equal(timerRound(1, 0, 1, 1), 1);
  // posée pendant le tour du combattant lui-même (« jusqu'à la fin de son PROCHAIN tour ») : round suivant
  assert.equal(timerRound(1, 1, 1, 1), 2);
  // 1 minute = 10 rounds, depuis le tour du lanceur (combattant 0, en cours) : début de son tour du round 11
  assert.equal(timerRound(1, 0, 0, 10), 11);
  const t = { R: 2, edge: 'end' };
  assert.equal(timerExpired(t, 2, 1, 1), false, 'pendant son tour : pas encore');
  assert.equal(timerExpired(t, 2, 2, 1), true);
  assert.equal(timerExpired({ R: 2, edge: 'start' }, 2, 1, 1), true, 'début de son tour : écoulée');
  assert.equal(timerLeft(t, 1, 1, 1), 1);
  assert.equal(timerLeft(t, 2, 0, 1), 1);
  assert.equal(timerLeft(t, 2, 1, 1), 0, 'elle tombe à la fin de ce tour');
});

test('MJ-10 : durée d’un état d’une créature, rappel au meneur, rien chez les joueurs', async () => {
  const { gm, julien, cid } = P;
  const tobin = (await julien.post(`/api/campaigns/${cid}/characters`, { name: 'Tobin', sheet: R.newSheet({ name: 'Tobin', species: 'halfling', classes: [{ id: 'rogue', level: 3 }] }) })).body;
  const cb = (await gm.post(`/api/campaigns/${cid}/combats`, { name: 'Ambush', combatants: [
    { name: 'Goblin Boss', init: 15, kind: 'npc', hp: { current: 21, max: 21 } },
    { name: 'Goblin', init: 12, kind: 'npc', hp: { current: 7, max: 7 } },
  ] })).body;
  const op = (who, action, args) => who.post(`/api/campaigns/${cid}/combats/${cb.id}/ops`, { action, args });
  assert.equal((await op(julien, 'join', { characterId: tobin.id, init: 10 })).status, 200);
  const ids = Object.fromEntries((await gm.get(`/api/campaigns/${cid}/combats/${cb.id}`)).body.order.map((c) => [c.name, c.id]));
  // « Frightened jusqu'à la fin de son prochain tour », posé pendant le tour du chef (round 1)
  assert.equal((await op(gm, 'conditions', { id: ids.Goblin, conditions: ['frightened'] })).status, 200);
  const set = await op(gm, 'condTimer', { id: ids.Goblin, cond: 'frightened', rounds: 1, edge: 'end', ref: ids.Goblin });
  assert.equal(set.status, 200, set.text);
  let g = set.body.order.find((c) => c.id === ids.Goblin);
  assert.deepEqual({ ...g.timers[0] }, { cond: 'frightened', rounds: 1, edge: 'end', ref: ids.Goblin, refName: 'Goblin', round: 1, left: 1, expired: false });
  // les joueurs ne voient pas la durée (l'état, oui)
  const pv = (await julien.get(`/api/campaigns/${cid}/combats/${cb.id}`)).body.order.find((c) => c.id === ids.Goblin);
  assert.deepEqual(pv.conditions, ['frightened']);
  assert.equal(pv.timers, undefined);
  // droits
  assert.equal((await op(julien, 'condTimer', { id: ids.Goblin, cond: 'frightened', rounds: 2 })).status, 403);
  assert.equal((await op(gm, 'condTimer', { id: ids.Goblin, cond: 'prone', rounds: 2 })).status, 400, 'état absent');
  assert.equal((await op(gm, 'condTimer', { id: ids.Goblin, cond: 'frightened', rounds: 0 })).status, 400);
  assert.equal((await op(gm, 'condTimer', { id: ids.Goblin, cond: 'frightened', rounds: 101 })).status, 400);
  const pc = await op(gm, 'condTimer', { id: ids.Tobin, cond: 'prone', rounds: 1 });
  assert.equal(pc.status, 400);
  assert.match(pc.body.error.message, /fiche/);
  // tour du gobelin : la durée tombe à la fin de ce tour
  let r = (await op(gm, 'next', {})).body;
  g = r.order.find((c) => c.id === ids.Goblin);
  assert.equal(g.timers[0].left, 0);
  assert.equal(g.timers[0].expired, false);
  // fin de son tour : écoulée, rappel au journal du meneur ; l'état reste (le meneur décide)
  r = (await op(gm, 'next', {})).body;
  g = r.order.find((c) => c.id === ids.Goblin);
  assert.equal(g.timers[0].expired, true);
  assert.deepEqual(g.conditions, ['frightened']);
  const lines = r.log.filter((l) => l.code === 'expire');
  assert.equal(lines.length, 1);
  assert.equal(lines[0].q, 'Goblin : Frightened (Effrayé), durée écoulée');
  // le joueur ne lit pas la ligne
  assert.ok(!(await julien.get(`/api/campaigns/${cid}/combats/${cb.id}`)).body.log.some((l) => l.code === 'expire'));
  // « Précédent » puis « Suivant » : pas de second rappel
  await op(gm, 'prev', {});
  r = (await op(gm, 'next', {})).body;
  assert.equal(r.log.filter((l) => l.code === 'expire').length, 1);
  // le meneur retire l'état : la durée part avec lui
  r = (await op(gm, 'conditions', { id: ids.Goblin, conditions: [] })).body;
  assert.equal(r.order.find((c) => c.id === ids.Goblin).timers, undefined);
  // « Stunned jusqu'au début du prochain tour de Tobin », posé pendant le tour de Tobin (round 1)
  await op(gm, 'conditions', { id: ids['Goblin Boss'], conditions: ['stunned'] });
  r = (await op(gm, 'condTimer', { id: ids['Goblin Boss'], cond: 'Stunned', rounds: 1, edge: 'start', ref: ids.Tobin })).body;
  let b = r.order.find((c) => c.id === ids['Goblin Boss']);
  assert.equal(b.timers[0].round, 2);
  assert.equal(b.timers[0].refName, 'Tobin');
  assert.equal(b.timers[0].left, 1);
  // le gobelin est vaincu : son tour est sauté (MJ-08), le décompte suit la position
  await op(gm, 'update', { id: ids.Goblin, damage: 7 });
  r = (await op(gm, 'next', {})).body; // round 2 : chef
  assert.equal(r.round, 2);
  b = r.order.find((c) => c.id === ids['Goblin Boss']);
  assert.equal(b.timers[0].expired, false);
  r = (await op(gm, 'next', {})).body; // gobelin vaincu sauté : Tobin
  assert.equal(r.turnId, ids.Tobin);
  assert.equal(r.order.find((c) => c.id === ids['Goblin Boss']).timers[0].expired, true);
  // retirer seulement la durée (l'état reste)
  r = (await op(gm, 'condTimer', { id: ids['Goblin Boss'], cond: 'stunned', clear: true })).body;
  b = r.order.find((c) => c.id === ids['Goblin Boss']);
  assert.deepEqual(b.conditions, ['stunned']);
  assert.equal(b.timers, undefined);
  // compte anglais : rappel en anglais
  const en = srv.client();
  const inv = (await gm.post(`/api/campaigns/${cid}/invites`, { role: 'gm' })).body;
  assert.equal((await en.post(`/api/invites/${inv.token}/accept`, { username: 'kate', password: 'motdepasse-solide', displayName: 'Kate', lang: 'en' })).status, 201);
  const ek = (await en.get(`/api/campaigns/${cid}/combats/${cb.id}`)).body.log.find((l) => l.code === 'expire');
  assert.equal(ek.q, 'Goblin: Frightened, duration over');
});

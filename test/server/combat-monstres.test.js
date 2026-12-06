// 2.3 (lot « Soirée de jeu », M2) « Combat des monstres complet » : actions et résistances légendaires, Recharge au
// début du tour, usages par jour, repaire, concentration d'une créature ; réservé au meneur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, B, cb;
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  const r = await P.gm.post(`${B}/combats`, { name: 'Antre', combatants: [
    { kind: 'npc', name: 'Dragon rouge', init: 20, hp: 256, ac: 19, srd: 'adult-red-dragon' },
    { kind: 'npc', name: 'Mage', init: 10, hp: 81, ac: 15, srd: 'mage' },
    { kind: 'npc', name: 'Bandit', init: 5, hp: 11, ac: 12 },
  ] });
  assert.equal(r.status, 201, r.text);
  cb = r.body;
});
after(async () => { await srv.close(); });

const C = (v, name) => v.order.find((c) => c.name === name);
const op = (who, action, args) => who.post(`${B}/combats/${cb.id}/ops`, { action, args });

test('suivi lu dans le bloc de stats, montré au seul meneur', async () => {
  const d = C(cb, 'Dragon rouge').mon;
  assert.deepEqual([d.la.max, d.la.left, d.lr.max, d.lr.left], [3, 3, 3, 3]);
  assert.equal(d.hasLair, true);
  assert.deepEqual(d.rech.map((x) => [x.name, x.min, x.ready]), [['Fire Breath', 5, true]]);
  assert.ok(d.uses.some((u) => u.name === 'Fireball' && u.max === 1));
  assert.equal(C(cb, 'Bandit').mon, undefined, 'rien à suivre sans bloc de stats');
  const pv = (await P.julien.get(`${B}/combat`)).body.current;
  assert.ok(pv.order.every((c) => c.mon === undefined), 'les joueurs ne voient rien du suivi');
  assert.equal((await op(P.julien, 'monster', { id: C(cb, 'Dragon rouge').id, act: 'lr' })).status, 403);
});

test('actions légendaires (coût), résistances, usages : dépenser, refuser au-delà, journal du meneur seulement', async () => {
  const id = C(cb, 'Dragon rouge').id;
  let v = (await op(P.gm, 'monster', { id, act: 'la', what: 'Wing Attack (Costs 2 Actions)' })).body;
  assert.equal(C(v, 'Dragon rouge').mon.la.left, 1);
  assert.equal((await op(P.gm, 'monster', { id, act: 'la', d: -2 })).status, 400, 'pas assez');
  v = (await op(P.gm, 'monster', { id, act: 'lr' })).body;
  assert.equal(C(v, 'Dragon rouge').mon.lr.left, 2);
  assert.match(v.log.at(-1).q, /résistance légendaire, reste 2\/3/);
  v = (await op(P.gm, 'monster', { id, act: 'use', k: 'fireball' })).body;
  assert.equal(C(v, 'Dragon rouge').mon.uses.find((u) => u.k === 'fireball').left, 0);
  assert.equal((await op(P.gm, 'monster', { id, act: 'use', k: 'fireball' })).status, 400);
  assert.equal((await op(P.gm, 'monster', { id, act: 'use', k: 'inconnu' })).status, 400);
  const pl = (await P.julien.get(`${B}/combat`)).body.current.log;
  assert.ok(!pl.some((l) => /légendaire|Fireball/.test(l.q || '')), 'lignes secrètes');
  // repaire : 4 actions et 4 résistances (ce qui reste suit l'écart)
  v = (await op(P.gm, 'monster', { id, act: 'lair', on: true })).body;
  const m = C(v, 'Dragon rouge').mon;
  assert.deepEqual([m.la.max, m.la.left, m.lr.max, m.lr.left], [4, 2, 4, 3]);
  assert.equal((await op(P.gm, 'monster', { id: C(cb, 'Mage').id, act: 'lair', on: true })).status, 400, 'le mage n’a pas de repaire');
});

test('Recharge relancée au début du tour de la créature ; actions légendaires remises', async () => {
  const id = C(cb, 'Dragon rouge').id;
  let v = (await op(P.gm, 'monster', { id, act: 'rech', k: 'fire-breath', ready: false })).body;
  assert.equal(C(v, 'Dragon rouge').mon.rech[0].ready, false);
  assert.match(v.log.at(-1).q, /Fire Breath utilisée/);
  // tour du dragon (rang 20) : on fait le tour complet
  for (let i = 0; i < 3; i++) v = (await op(P.gm, 'next', {})).body;
  assert.equal(v.turnId, id);
  const line = v.log.find((l) => l.code === 'recharge');
  assert.ok(line, 'ligne de recharge');
  assert.equal(C(v, 'Dragon rouge').mon.rech[0].ready, line.p.roll >= 5);
  assert.equal(C(v, 'Dragon rouge').mon.la.left, 4, 'actions légendaires remises au début de son tour');
  assert.ok(!(await P.julien.get(`${B}/combat`)).body.current.log.some((l) => l.code === 'recharge'));
});

test('concentration : sauvegarde de Constitution aux dégâts ; ratée avec une résistance en réserve, le meneur choisit', async () => {
  const mage = C(cb, 'Mage').id, drag = C(cb, 'Dragon rouge').id;
  let v = (await op(P.gm, 'monster', { id: mage, act: 'conc', spell: 'Fly' })).body;
  assert.deepEqual(C(v, 'Mage').mon.conc, { spell: 'Fly' });
  // 60 dégâts : DD 30, Constitution +0 : rompue à coup sûr
  v = (await op(P.gm, 'update', { id: mage, damage: 60 })).body;
  assert.equal(C(v, 'Mage').mon.conc, null);
  assert.ok(v.log.some((l) => l.code === 'concLost' && l.p.dc === 30));
  // dragon (Constitution +7) : DD 30 impossible, mais une résistance légendaire reste : on demande au meneur
  await op(P.gm, 'monster', { id: drag, act: 'conc', spell: 'Command' });
  v = (await op(P.gm, 'update', { id: drag, damage: 60 })).body;
  let m = C(v, 'Dragon rouge').mon;
  assert.ok(m.concAsk && m.conc, 'en attente du choix');
  v = (await op(P.gm, 'monster', { id: drag, act: 'concAsk', useLr: true })).body;
  m = C(v, 'Dragon rouge').mon;
  assert.equal(m.concAsk, undefined); assert.deepEqual(m.conc, { spell: 'Command' }); assert.equal(m.lr.left, 2);
  // à 0 PV, la concentration prend fin
  v = (await op(P.gm, 'update', { id: drag, damage: 999 })).body;
  assert.equal(C(v, 'Dragon rouge').mon.conc, null);
  // nouveau jour : tout revient
  v = (await op(P.gm, 'monster', { id: drag, act: 'rest' })).body;
  m = C(v, 'Dragon rouge').mon;
  assert.equal(m.lr.left, m.lr.max); assert.ok(m.uses.every((u) => u.left === u.max)); assert.ok(m.rech.every((r) => r.ready));
  assert.equal((await op(P.gm, 'monster', { id: C(cb, 'Bandit').id, act: 'rest' })).status, 400);
});

test('lairCrossed : rang 20 en perdant les égalités, nouveau round compris', async () => {
  const { lairCrossed } = await import('../../server/services/combat.js');
  assert.equal(lairCrossed(22, 15, false), true);
  assert.equal(lairCrossed(20, 19, false), true, 'à égalité, le repaire joue après');
  assert.equal(lairCrossed(20, 20, false), false);
  assert.equal(lairCrossed(15, 10, false), false);
  assert.equal(lairCrossed(5, 15, true), true, 'nouveau round : le repaire joue avant le premier, sous 20');
  assert.equal(lairCrossed(5, 22, true), false);
  assert.equal(lairCrossed(21, 22, true), true, 'tous au-dessus de 20 : le repaire joue en fin de round');
  assert.equal(lairCrossed(null, null, true), true);
});

test('actions de repaire au rang 20 (contenu maison) : rappel au journal du meneur quand le tour passe le rang 20', async () => {
  const hb = await P.gm.post(`${B}/homebrew`, { kind: 'monstre', published: true, data: {
    n: 'Wyrm des cavernes', ty: 'Dragon', cr: 8, hp: 120, ac: 17, ab: [20, 10, 18, 12, 12, 14],
    d: 'Actions de repaire. Au rang 20 de l’initiative (en perdant les égalités), le wyrm fait tomber des stalactites.',
    tr: [['Legendary Resistance (2/Day)', 'If the wyrm fails a saving throw, it can choose to succeed instead.']], ac_: [['Bite', 'Melee Attack Roll: +8']],
  } });
  assert.equal(hb.status, 201, hb.text);
  assert.equal((await op(P.gm, 'end', {})).status, 200);
  const r = await P.gm.post(`${B}/combats`, { name: 'Caverne', combatants: [
    { kind: 'npc', name: 'Éclaireur', init: 22, hp: 20, ac: 14 },
    { kind: 'npc', name: 'Wyrm', init: 12, hp: 120, ac: 17, srd: hb.body.ref || `hb-${hb.body.slug}` },
    { kind: 'npc', name: 'Rat', init: 3, hp: 2, ac: 10 },
  ] });
  assert.equal(r.status, 201, r.text);
  const cav = r.body;
  const w = cav.order.find((c) => c.name === 'Wyrm');
  assert.equal(w.mon.lairActs, true); assert.equal(w.mon.hasLair, true);
  const go = (args) => P.gm.post(`${B}/combats/${cav.id}/ops`, args);
  await go({ action: 'monster', args: { id: w.id, act: 'lair', on: true } });
  // tour 0 = Éclaireur (22) → Wyrm (12) : rang 20 franchi
  let v = (await go({ action: 'next', args: {} })).body;
  assert.ok(v.log.some((l) => l.code === 'lairTurn' && l.p.name === 'Wyrm'), JSON.stringify(v.log.slice(-3)));
  const n = v.log.filter((l) => l.code === 'lairTurn').length;
  v = (await go({ action: 'next', args: {} })).body; // Wyrm → Rat : rien
  assert.equal(v.log.filter((l) => l.code === 'lairTurn').length, n);
  assert.ok(!(await P.julien.get(`${B}/combat`)).body.current.log.some((l) => l.code === 'lairTurn'), 'ligne du meneur seulement');
});

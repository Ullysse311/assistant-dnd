// 2.0 (chantier F) « Soirée » : dés physiques, gestes du MJ (« Lancez l'initiative », pause), avis retenus pendant le jeu,
// journal de combat au changement réel (QA B-25), dégâts hors combat hors de « Combat » dans le bilan (QA B-17).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { inPlay, URGENT } from '../../server/services/notifications.js';

let srv, P, B, tobin, remyChar;
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: { name: 'Tobin', hp: { current: 35, max: 35, temp: 0 } }, shareGroup: 'full' })).body.id;
  remyChar = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: { name: 'Mass Baf', hp: { current: 31, max: 31, temp: 0 } }, shareGroup: 'full' })).body.id;
});
after(async () => { await srv.close(); });

test('dés physiques : la valeur lue sur le dé, les bonus ajoutés par le moteur ; valeurs vérifiées ; invité refusé', async () => {
  const r = await P.julien.post(`${B}/dice`, { expr: '1d20+5', label: 'Discrétion', given: [17], characterId: tobin });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.result.total, 22);
  assert.equal(r.body.result.nat, 17);
  assert.equal(r.body.result.physical, true);
  // avantage : deux dés, le plus haut gardé
  const a = (await P.julien.post(`${B}/dice`, { expr: '1d20+5', adv: true, given: [3, 18] })).body.result;
  assert.equal(a.total, 23); assert.match(a.detail, /3\|18→18/);
  // 20 naturel en attaque : critique ; sur un test : signalé (nat20) sans « critique »
  assert.equal((await P.julien.post(`${B}/dice`, { expr: '1d20+4', given: [20], kind: 'attack' })).body.result.crit, true);
  const chk = (await P.julien.post(`${B}/dice`, { expr: '1d20+4', given: [20], kind: 'check' })).body.result;
  assert.equal(chk.crit, false); assert.equal(chk.nat20, true);
  // Chance halfeline : un 1 saisi n'est pas relancé d'office, la relance est proposée
  const luck = (await P.julien.post(`${B}/dice`, { expr: '1d20+5', given: [1], luck: true })).body.result;
  assert.equal(luck.nat, 1); assert.deepEqual(luck.offers, ['luck-reroll']);
  // dégâts saisis dé par dé
  const dmg = (await P.julien.post(`${B}/dice`, { expr: '2d6+3', dice: [4, 6] })).body.result;
  assert.equal(dmg.total, 13);
  for (const body of [{ expr: '1d20', given: [25] }, { expr: '1d20', given: [0] }, { expr: '1d6', dice: [7] }]) assert.equal((await P.julien.post(`${B}/dice`, body)).status, 400, JSON.stringify(body));
  assert.equal((await P.guest.post(`${B}/dice`, { expr: '1d20', given: [10] })).status, 403);
  // sans valeur saisie : jet de l'appli, comme avant
  const app = (await P.julien.post(`${B}/dice`, { expr: '1d20' })).body.result;
  assert.ok(app.nat >= 1 && app.nat <= 20); assert.equal(app.physical, undefined);
});

test('QA B-25 : le journal du combat dit le changement réel des PV (soins plafonnés : +0)', async () => {
  const c = (await P.gm.post(`${B}/combats`, { name: 'Pont', combatants: [{ name: 'Bandit Captain', init: 14, hp: 52, ac: 15 }] })).body;
  const cap = c.order[0];
  let v = (await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'update', args: { id: cap.id, damage: -100 } })).body;
  let l = v.log.at(-1);
  assert.equal(l.code, 'hp'); assert.equal(l.p.delta, 0, JSON.stringify(l)); assert.equal(l.p.asked, 100);
  assert.match(l.q, /\+0 /);
  v = (await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'update', args: { id: cap.id, damage: 60 } })).body;
  l = v.log.at(-1);
  assert.equal(l.p.delta, -52, 'les PV ne descendent pas sous 0'); assert.equal(v.order[0].hp.current, 0);
  // soins saisis en PV par le meneur (pavé) : journalisés au changement réel
  v = (await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'update', args: { id: cap.id, hp: { current: 10, max: 52 }, log: true } })).body;
  assert.equal(v.log.at(-1).p.delta, 10);
  // correction du maximum : pas une ligne de soins
  const n = v.log.length;
  v = (await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'update', args: { id: cap.id, hp: { current: 10, max: 60 }, log: true } })).body;
  assert.equal(v.log.length, n);
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'end', args: {} });
});

test('geste du MJ « Lancez l\'initiative » : le meneur seulement ; l\'appel est visible dans le combat', async () => {
  const c = (await P.gm.post(`${B}/combats`, { name: 'Embuscade', combatants: [{ name: 'Gobelin', init: 12, hp: 7 }] })).body;
  assert.equal(c.initCall, null);
  assert.equal((await P.julien.post(`${B}/combats/${c.id}/ops`, { action: 'callInit', args: {} })).status, 403, 'un joueur qui ne mène pas le combat');
  assert.equal((await P.guest.post(`${B}/combats/${c.id}/ops`, { action: 'callInit', args: {} })).status, 403);
  const r = await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'callInit', args: {} });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.initCall.n, 1);
  assert.equal(r.body.log.at(-1).code, 'call');
  const seen = (await P.julien.get(`${B}/combat`)).body.current;
  assert.equal(seen.initCall.n, 1, 'les joueurs voient l’appel');
  // le joueur répond avec son jet (saisi ou lancé) : rien n'est lancé à sa place
  assert.ok(!seen.order.some((x) => x.characterId === tobin));
  await P.julien.post(`${B}/combats/${c.id}/ops`, { action: 'join', args: { characterId: tobin, init: 17 } });
  assert.equal((await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'callInit', args: {} })).body.initCall.n, 2);
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'end', args: {} });
});

test('geste du MJ « Pause » / « Reprise » : MJ seulement ; avis non urgents retenus pendant le jeu, pas pendant la pause', async () => {
  const s = (await P.gm.post(`${B}/sessions`, { title: 'Soirée 7' })).body;
  await P.julien.post(`${B}/sessions/${s.id}/join`, { characterId: tobin });
  assert.equal(inPlay(srv.ctx, P.julien.user.id, P.cid), true, 'présent, hors pause : en jeu');
  assert.equal(inPlay(srv.ctx, P.remy.user.id, P.cid), false, 'absent de la soirée : pas en jeu');
  for (const c of [P.julien, P.guest]) assert.equal((await c.post(`${B}/sessions/${s.id}/pause`, { on: true })).status, 403);
  const p = await P.gm.post(`${B}/sessions/${s.id}/pause`, { on: true });
  assert.equal(p.status, 200, p.text);
  assert.ok(p.body.data.pause?.at); assert.equal(p.body.data.pause.by, P.gm.user.id);
  assert.equal(inPlay(srv.ctx, P.julien.user.id, P.cid), false, 'en pause : les avis passent');
  const live = (await P.julien.get(`${B}/sessions/live`)).body.items.find((x) => x.id === s.id);
  assert.ok(live.data.pause, 'les joueurs voient la pause');
  const r = (await P.gm.post(`${B}/sessions/${s.id}/pause`, { on: false })).body;
  assert.equal(r.data.pause, null); assert.equal(r.data.pauses.length, 1);
  assert.equal(inPlay(srv.ctx, P.julien.user.id, P.cid), true);
  // les avis urgents ne sont jamais retenus
  for (const k of ['your_turn', 'on_deck', 'init_call', 'revealed', 'gm_answer', 'pause']) assert.ok(URGENT.includes(k), k);
  assert.ok(!URGENT.includes('comment') && !URGENT.includes('mention'));
  await P.gm.post(`${B}/sessions/${s.id}/end`, {});
  assert.equal((await P.gm.post(`${B}/sessions/${s.id}/pause`, { on: true })).status, 400, 'session terminée');
  assert.equal(inPlay(srv.ctx, P.julien.user.id, P.cid), false);
});

test('QA B-17 : bilan de soirée — dégâts subis hors combat à part, « 1 sur 3 » pour les vaincus', async () => {
  const s = (await P.gm.post(`${B}/sessions`, { title: 'Soirée 8' })).body;
  const c = (await P.gm.post(`${B}/combats`, { name: 'Grotte', combatants: [1, 2, 3].map((i) => ({ name: `Goblin Boss ${i}`, init: 10, hp: 21, showHp: true })) })).body;
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'update', args: { id: c.order[0].id, damage: 30 } });
  await P.remy.post(`${B}/characters/${remyChar}/actions`, { action: 'damage', args: { amount: 9 } });
  await new Promise((r) => setTimeout(r, 15));
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'end', args: {} });
  await new Promise((r) => setTimeout(r, 15));
  await P.remy.post(`${B}/characters/${remyChar}/actions`, { action: 'damage', args: { amount: 4 } });
  const d = (await P.remy.get(`${B}/sessions/${s.id}/digest?audience=group`)).body;
  const fight = d.combats.find((x) => x.id === c.id);
  assert.deepEqual(fight.defeated, [{ name: 'Goblin Boss', n: 1, of: 3 }]);
  assert.deepEqual(d.damage.map((x) => [x.name, x.taken]), [['Mass Baf', 9]], 'pendant le combat');
  assert.deepEqual(d.damageOut.map((x) => [x.name, x.taken]), [['Mass Baf', 4]], 'après le combat');
  await P.gm.post(`${B}/sessions/${s.id}/end`, {});
});

test('égalité d’initiative (audit B4, SRD p. 13) : personnages d’abord par défaut, le meneur départage ; un joueur ne peut pas', async () => {
  const c = (await P.gm.post(`${B}/combats`, { name: 'Ex aequo', combatants: [{ name: 'Orc', init: 12, hp: 15, ac: 13 }, { name: 'Loup', init: 12, hp: 11, ac: 13 }] })).body;
  await P.julien.post(`${B}/combats/${c.id}/ops`, { action: 'join', args: { characterId: tobin, init: 12 } });
  const names = (v) => v.order.map((x) => x.name);
  let v = (await P.gm.get(`${B}/combats/${c.id}`)).body;
  assert.deepEqual(names(v), ['Tobin', 'Loup', 'Orc']);
  const orc = v.order.find((x) => x.name === 'Orc').id;
  v = (await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'tieMove', args: { id: orc, dir: 'up' } })).body;
  assert.deepEqual(names(v.combat || v), ['Tobin', 'Orc', 'Loup']);
  v = (await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'tieMove', args: { id: orc, dir: 'up' } })).body;
  assert.deepEqual(names(v.combat || v), ['Orc', 'Tobin', 'Loup']);
  const r = await P.julien.post(`${B}/combats/${c.id}/ops`, { action: 'tieMove', args: { id: orc, dir: 'down' } });
  assert.equal(r.status, 403);
  // une nouvelle initiative sort le combattant des ex aequo
  v = (await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'setInit', args: { id: orc, init: 5 } })).body;
  assert.deepEqual(names(v.combat || v), ['Tobin', 'Loup', 'Orc']);
});

test('une créature vaincue (0 PV) ne reprend pas son tour ; un personnage à 0 PV garde le sien (QA MJ-08)', async () => {
  // un seul combat à la fois : on clôt celui du test précédent
  for (const x of (await P.gm.get(`${B}/combats`)).body.items || []) if (!x.endedAt && !x.ended) await P.gm.post(`${B}/combats/${x.id}/ops`, { action: 'end' });
  const r0 = await P.gm.post(`${B}/combats`, { name: 'Vaincus', combatants: [{ name: 'A', init: 20, hp: 5, ac: 10 }, { name: 'B', init: 15, hp: 5, ac: 10 }, { name: 'C', init: 10, hp: 5, ac: 10 }] });
  assert.equal(r0.status, 201, r0.text);
  const c = r0.body;
  let v = (await P.gm.get(`${B}/combats/${c.id}`)).body;
  const id = (n) => v.order.find((x) => x.name === n).id;
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'update', args: { id: id('B'), damage: 5 } });
  v = (await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'next' })).body;
  const cur = (x) => { const o = x.combat || x; return o.order.find((y) => y.id === o.turnId)?.name; };
  assert.equal(cur(v), 'C', 'B est sauté');
  v = (await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'next' })).body;
  assert.equal(cur(v), 'A');
});

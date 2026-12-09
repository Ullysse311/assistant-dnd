// 3.2 (lot 10, MJ7 + MJ8) : carnet de bord du MJ (chronomètre, marques, promesses reprises dans le plan suivant) et
// équilibre des projecteurs (agrégats lus avec les droits du MJ, alerte douce) ; réservés au MJ (QA4) ; le canari d'une
// marque n'est jamais lisible d'un joueur (QA5).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { setClockStart } from '../../server/lib/ids.js';
import * as R from '../../shared/rules/index.js';

let srv, P, B, aldric, brom;
const CANARY = 'canaricarnetbord5x9';
const sheetOf = (name) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 3 }], hp: { max: 28, current: 28 } });
const ok = (r, status = 200) => { assert.equal(r.status, status, JSON.stringify(r.body)); return r.body; };
const at = (iso) => setClockStart(iso);

before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  aldric = ok(await P.julien.post(`${B}/characters`, { name: 'Aldric', sheet: sheetOf('Aldric'), shareGroup: 'full' }), 201).id;
  brom = ok(await P.remy.post(`${B}/characters`, { name: 'Brom', sheet: sheetOf('Brom'), shareGroup: 'full' }), 201).id;
});
after(async () => { setClockStart(null); await srv.close(); });

/** Session lancée à `iso`, avec julien et remy présents. */
async function startSession(iso, title) {
  at(iso);
  const s = ok(await P.gm.post(`${B}/sessions`, { title }), 201);
  ok(await P.julien.post(`${B}/sessions/${s.id}/join`, { characterId: aldric }));
  ok(await P.remy.post(`${B}/sessions/${s.id}/join`, { characterId: brom }));
  return s.id;
}

test('carnet de bord : chronomètre pauses retirées, marques rapides, promesse à un joueur', async () => {
  const s1 = await startSession('2026-12-01T19:00:00.000Z', 'Session A');
  at('2026-12-01T19:30:00.000Z');
  ok(await P.gm.post(`${B}/sessions/${s1}/pause`, { on: true }));
  at('2026-12-01T19:40:00.000Z');
  ok(await P.gm.post(`${B}/sessions/${s1}/pause`, { on: false }));
  at('2026-12-01T20:00:00.000Z');
  const v = ok(await P.gm.get(`${B}/logbook`));
  assert.equal(v.session.id, s1);
  assert.ok(Math.abs(v.clock.elapsed - 50 * 60) <= 1, `une heure moins dix minutes de pause (${v.clock.elapsed})`);
  assert.deepEqual(v.players.map((p) => p.name).sort(), ['julien', 'remy']);
  const resume = ok(await P.gm.post(`${B}/logbook`, { kind: 'resume', text: `Le passeur ment ${CANARY}` }), 201);
  assert.ok(Math.abs(resume.elapsed - 50 * 60) <= 1);
  assert.equal(resume.sessionId, s1);
  assert.equal(resume.status, 'open');
  const promise = ok(await P.gm.post(`${B}/logbook`, { kind: 'promise', text: 'Une scène pour la famille d’Aldric', characterId: aldric }), 201);
  assert.equal(promise.userId, P.julien.user.id, 'le joueur du personnage');
  assert.equal(promise.characterName, 'Aldric');
  const shine = ok(await P.gm.post(`${B}/logbook`, { kind: 'shine', userId: P.remy.user.id }), 201);
  assert.equal(shine.status, 'done', 'une marque « a brillé » n’attend rien');
  ok(await P.gm.post(`${B}/logbook`, { kind: 'idea', text: 'Un orage sur le col' }), 201);
  // refus
  assert.equal((await P.gm.post(`${B}/logbook`, { kind: 'shine' })).status, 400, 'a brillé : un joueur');
  assert.equal((await P.gm.post(`${B}/logbook`, { kind: 'idea', text: '' })).status, 400);
  assert.equal((await P.gm.post(`${B}/logbook`, { kind: 'bof', text: 'x' })).status, 400);
  assert.equal((await P.gm.post(`${B}/logbook`, { kind: 'promise', text: 'x', userId: P.remy.user.id, characterId: aldric })).status, 400, 'personnage d’un autre joueur');
  assert.equal((await P.gm.post(`${B}/logbook`, { kind: 'promise', text: 'x', userId: P.guest.user.id })).status, 400, 'un invité n’est pas un joueur');
  assert.equal((await P.gm.post(`${B}/logbook`, { kind: 'idea', text: 'x'.repeat(501) })).status, 400);
  const v2 = ok(await P.gm.get(`${B}/logbook`));
  assert.equal(v2.items.length, 4);
  assert.equal(v2.carried.length, 0, 'rien de repris tant qu’on est dans la session');
});

test('carnet de bord : réservé au MJ (joueurs, invité, écran de table : 403) et canari jamais lu ailleurs (QA5)', async () => {
  const any = ok(await P.gm.get(`${B}/logbook`)).items[0];
  for (const c of [P.julien, P.remy, P.guest]) {
    assert.equal((await c.get(`${B}/logbook`)).status, 403);
    assert.equal((await c.post(`${B}/logbook`, { kind: 'idea', text: 'x' })).status, 403);
    assert.equal((await c.patch(`${B}/logbook/${any.id}`, { status: 'done' })).status, 403);
    assert.equal((await c.del(`${B}/logbook/${any.id}`)).status, 403);
    assert.equal((await c.get(`${B}/spotlight`)).status, 403);
    for (const path of ['/search?q=' + CANARY, '/activity', '/entries?limit=200']) {
      const r = await c.get(B + path);
      assert.ok(!JSON.stringify(r.body).includes(CANARY), `${path} : pas de canari`);
    }
  }
  // un autre MJ d'une autre campagne ne lit pas ce carnet
  const other = await srv.userClient('sarah');
  assert.equal((await other.get(`${B}/logbook`)).status, 404);
});

test('carnet de bord : marques ouvertes reprises dans la session suivante et son plan ; faites, elles sortent', async () => {
  const live = ok(await P.gm.get(`${B}/logbook`));
  at('2026-12-01T22:00:00.000Z');
  ok(await P.gm.post(`${B}/sessions/${live.session.id}/end`, {}));
  // session terminée, la suivante pas encore lancée : ses marques ouvertes sont déjà à reprendre (pour le plan)
  const between = ok(await P.gm.get(`${B}/logbook`));
  assert.equal(between.session.status, 'ended');
  assert.deepEqual(between.carried.map((x) => x.kind).sort(), ['idea', 'promise', 'resume']);
  assert.equal(ok(await P.gm.get(`${B}/logbook?session=${live.session.id}`)).carried.length, 0, 'session demandée : ses marques dans la liste, pas en reprises');
  const s2 = await startSession('2026-12-08T19:00:00.000Z', 'Session B');
  const v = ok(await P.gm.get(`${B}/logbook`));
  assert.equal(v.session.id, s2);
  assert.deepEqual(v.carried.map((x) => x.kind).sort(), ['idea', 'promise', 'resume'], 'à reprendre, idée et promesse reprises ; pas « a brillé »');
  assert.ok(v.carried.every((x) => x.sessionTitle === 'Session A'));
  // reprise dans un plan de session : planId, puis « fait »
  const plan = ok(await P.gm.post(`${B}/scenes`, { title: 'Plan B', sessionId: s2, scenes: [{ title: 'Ouverture' }] }), 201);
  const idea = v.carried.find((x) => x.kind === 'idea');
  const up = ok(await P.gm.patch(`${B}/logbook/${idea.id}`, { planId: plan.id }));
  assert.equal(up.planId, plan.id);
  assert.equal((await P.gm.patch(`${B}/logbook/${idea.id}`, { planId: 'zzzzzzzzzzzz' })).status, 404);
  const done = ok(await P.gm.patch(`${B}/logbook/${idea.id}`, { status: 'done' }));
  assert.equal(done.status, 'done');
  assert.ok(done.doneAt);
  const after = ok(await P.gm.get(`${B}/logbook`));
  assert.equal(after.carried.length, 2);
  // rouverte : de nouveau reprise ; supprimée : disparue
  ok(await P.gm.patch(`${B}/logbook/${idea.id}`, { status: 'open' }));
  assert.equal(ok(await P.gm.get(`${B}/logbook`)).carried.length, 3);
  ok(await P.gm.del(`${B}/logbook/${idea.id}`));
  assert.equal(ok(await P.gm.get(`${B}/logbook`)).carried.length, 2);
  assert.equal((await P.gm.del(`${B}/logbook/${idea.id}`)).status, 404);
  // la session d'avant se relit avec ses marques
  const back = ok(await P.gm.get(`${B}/logbook?session=${live.session.id}`));
  assert.equal(back.session.status, 'ended');
  assert.equal(back.clock.running, false);
  assert.equal(back.items.length, 3);
});

test('projecteurs : agrégats lus avec les droits du MJ, alerte douce après deux sessions dans l’ombre', async () => {
  // session B (en cours) : julien écrit au fil et brille, remy rien ; une ligne privée de remy ne compte pas
  const s2 = ok(await P.gm.get(`${B}/logbook`)).session.id;
  at('2026-12-08T19:20:00.000Z');
  ok(await P.julien.post(`${B}/sessions/${s2}/feed`, { body: 'Aldric ouvre la porte' }), 201);
  ok(await P.remy.post(`${B}/sessions/${s2}/feed`, { body: 'note privée', visibility: 'private' }), 201);
  ok(await P.gm.post(`${B}/logbook`, { kind: 'shine', userId: P.julien.user.id }), 201);
  ok(await P.gm.post(`${B}/roll-requests`, { check: { type: 'skill', id: 'perception' }, targets: [aldric] }), 201);
  // un combat où Aldric joue cinq minutes
  srv.ctx.db.prepare("INSERT INTO combats (id, campaign_id, state, status, version, created_by, created_at, updated_at) VALUES ('cbtspot00001', ?, ?, 'ended', 1, ?, ?, ?)")
    .run(P.cid, JSON.stringify({ order: [{ kind: 'pc', name: 'Aldric', characterId: aldric }, { kind: 'pc', name: 'Brom', characterId: brom }], log: [
      { t: '2026-12-08T19:30:00.000Z', code: 'start' }, { t: '2026-12-08T19:30:00.000Z', code: 'turn', p: { name: 'Aldric' } },
      { t: '2026-12-08T19:35:00.000Z', code: 'turn', p: { name: 'Brom' } }, { t: '2026-12-08T19:35:30.000Z', code: 'end' }] }), P.gm.user.id, '2026-12-08T19:30:00.000Z', '2026-12-08T19:36:00.000Z');
  at('2026-12-08T22:00:00.000Z');
  ok(await P.gm.post(`${B}/sessions/${s2}/end`, {}));
  // une quête personnelle de remy partagée au MJ, une autre gardée privée (pas comptée)
  ok(await P.remy.post(`${B}/entries`, { type: 'quest', title: 'Le marteau de mon père', visibility: 'gm', data: { status: 'open', personal: true, participants: [P.remy.user.id] } }), 201);
  ok(await P.remy.post(`${B}/entries`, { type: 'quest', title: 'Secret de Brom', visibility: 'private', data: { status: 'open', personal: true } }), 201);
  const r = ok(await P.gm.get(`${B}/spotlight`));
  assert.deepEqual(r.players.map((p) => p.name), ['julien', 'remy'], 'ordre alphabétique');
  const [jul, rem] = r.players;
  const b = (p) => p.sessions.find((x) => x.sessionId === s2);
  assert.deepEqual({ shine: b(jul).shine, feed: b(jul).feed, asked: b(jul).asked, combatSec: b(jul).combatSec }, { shine: 1, feed: 1, asked: 1, combatSec: 300 });
  assert.deepEqual({ shine: b(rem).shine, feed: b(rem).feed, asked: b(rem).asked, combatSec: b(rem).combatSec }, { shine: 0, feed: 0, asked: 0, combatSec: 30 });
  assert.equal(b(rem).shadow, true);
  assert.deepEqual(rem.quests, { pending: 1, titles: ['Le marteau de mon père'] }, 'la quête privée n’est pas lue');
  // session A : remy a brillé → pas d'alerte encore
  assert.equal(rem.alert, false);
  assert.equal(r.alerts.length, 0);
  // session C : remy de nouveau dans l'ombre → alerte douce
  const s3 = await startSession('2026-12-15T19:00:00.000Z', 'Session C');
  at('2026-12-15T19:10:00.000Z');
  ok(await P.gm.post(`${B}/logbook`, { kind: 'shine', userId: P.julien.user.id }), 201);
  at('2026-12-15T22:00:00.000Z');
  ok(await P.gm.post(`${B}/sessions/${s3}/end`, {}));
  // une session seulement prévue ne compte pas (personne n'y a joué)
  ok(await P.gm.post(`${B}/entries`, { type: 'session', title: 'Session D (prévue)', visibility: 'group', data: { status: 'planned' } }), 201);
  const r2 = ok(await P.gm.get(`${B}/spotlight?sessions=3`));
  assert.equal(r2.sessions.length, 3);
  assert.ok(!r2.sessions.some((x) => /prévue/.test(x.title)), 'session prévue écartée');
  assert.deepEqual(r2.alerts.map((a) => a.name), ['remy']);
  assert.deepEqual(ok(await P.gm.get(`${B}/spotlight?sessions=3`)), r2, 'déterministe');
  assert.equal((await P.gm.get(`${B}/spotlight?sessions=40`)).status, 400);
  for (const c of [P.julien, P.remy, P.guest]) assert.equal((await c.get(`${B}/spotlight`)).status, 403);
});

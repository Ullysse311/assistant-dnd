// 3.2 (lot 10, MJ7 + MJ8) : logique pure du carnet de bord (chronomètre de session, marques reprises) et de
// l'équilibre des projecteurs (agrégats déterministes, ombre, alerte douce après deux sessions, jamais de classement).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionClock, clockText, carriedItems, LOG_KINDS, CARRIED_KINDS } from '../../shared/carnet-bord.js';
import { spotlight, turnSeconds, sessionAt, SPOT } from '../../shared/projecteurs.js';

const T = (min) => new Date(Date.UTC(2026, 11, 5, 19, 0, 0) + min * 60000).toISOString();

test('chronomètre de session : pauses retirées, pause en cours, session finie arrêtée', () => {
  assert.equal(sessionClock({}, T(0)), null);
  const live = { status: 'live', startedAt: T(0), pauses: [{ from: T(30), to: T(40) }] };
  assert.deepEqual(sessionClock(live, T(60)), { startedAt: T(0), elapsed: 50 * 60, paused: false, running: true });
  const paused = { ...live, pause: { at: T(55) } };
  assert.deepEqual(sessionClock(paused, T(60)), { startedAt: T(0), elapsed: 45 * 60, paused: true, running: false });
  const ended = { status: 'ended', startedAt: T(0), endedAt: T(120), pauses: [{ from: T(30), to: T(40) }] };
  assert.equal(sessionClock(ended, T(600)).elapsed, 110 * 60, 'arrêté à la fin');
  assert.equal(sessionClock(ended, T(600)).running, false);
  // pause qui déborde de la session : bornée
  assert.equal(sessionClock({ status: 'ended', startedAt: T(0), endedAt: T(10), pauses: [{ from: T(-5), to: T(5) }] }, T(20)).elapsed, 5 * 60);
  assert.equal(clockText(0), '0:00');
  assert.equal(clockText(65), '1:05');
  assert.equal(clockText(3600 + 5 * 60 + 9), '1:05:09');
});

test('marques reprises : ouvertes, « à reprendre », « idée » et « promesse » d’une autre session', () => {
  assert.deepEqual(CARRIED_KINDS, ['resume', 'idea', 'promise']);
  assert.ok(LOG_KINDS.includes('shine') && LOG_KINDS.includes('note'));
  const items = [
    { id: 'a', kind: 'resume', status: 'open', sessionId: 's1' },
    { id: 'b', kind: 'idea', status: 'done', sessionId: 's1' },
    { id: 'c', kind: 'promise', status: 'open', sessionId: 's2' },
    { id: 'd', kind: 'shine', status: 'done', sessionId: 's1' },
    { id: 'e', kind: 'idea', status: 'open', sessionId: null },
  ];
  assert.deepEqual(carriedItems(items).map((x) => x.id), ['a', 'c', 'e']);
  assert.deepEqual(carriedItems(items, 's2').map((x) => x.id), ['a', 'e'], 'pas celles de la session montrée');
});

test('tours de combat : durée jusqu’à la ligne suivante, plafonnée, personnages seulement', () => {
  const order = [{ kind: 'pc', name: 'Tobin', characterId: 'cTobin' }, { kind: 'npc', name: 'Gobelin' }, { kind: 'pc', name: 'Saz', characterId: 'cSaz' }];
  const log = [
    { t: T(0), code: 'start' },
    { t: T(0), code: 'turn', p: { name: 'Tobin' } },
    { t: T(2), code: 'turn', p: { name: 'Gobelin' } },
    { t: T(3), code: 'turn', p: { name: 'Saz' } },
    { t: T(30), code: 'turn', p: { name: 'Tobin' } }, // Saz : 27 min → plafond
    { t: T(31), code: 'hp', p: { name: 'Tobin' } },
    { t: T(32), code: 'end' },
  ];
  assert.deepEqual(turnSeconds(log, order), [
    { characterId: 'cTobin', t: T(0), sec: 120 },
    { characterId: 'cSaz', t: T(3), sec: SPOT.turnCapSec },
    { characterId: 'cTobin', t: T(30), sec: 120 },
  ]);
  assert.deepEqual(turnSeconds(null, null), []);
  assert.equal(sessionAt([{ id: 's1', from: T(0), to: T(100) }], T(50)), 's1');
  assert.equal(sessionAt([{ id: 's1', from: T(0), to: T(100) }], T(150)), null);
});

const PLAYERS = [
  { id: 'uZoe', name: 'Zoé', characters: [{ id: 'cZ', name: 'Zéphyr' }] },
  { id: 'uAnn', name: 'Anne', characters: [{ id: 'cA', name: 'Aldric' }] },
  { id: 'uBen', name: 'Ben', characters: [{ id: 'cB', name: 'Brom' }] },
];
// sessions : les plus récentes d'abord ; s0 est en cours
const SESSIONS = [
  { id: 's0', status: 'live', present: ['uZoe', 'uAnn', 'uBen', 'gm'] },
  { id: 's1', status: 'ended', present: ['uZoe', 'uAnn', 'uBen', 'gm'] },
  { id: 's2', status: 'ended', present: ['uZoe', 'uAnn', 'gm'] },
  { id: 's3', status: 'ended', present: ['uZoe', 'uAnn', 'uBen', 'gm'] },
];
const INPUT = {
  sessions: SESSIONS,
  players: PLAYERS,
  // Anne et Ben brillent ; Zoé jamais (s1, s2 : dans l'ombre)
  marks: [{ sessionId: 's1', userId: 'uAnn' }, { sessionId: 's1', userId: 'uBen' }, { sessionId: 's2', userId: 'uAnn' }, { sessionId: 's3', userId: 'uZoe' }, { sessionId: 's0', userId: 'uBen' }],
  feed: [{ sessionId: 's1', ownerId: 'uAnn' }, { sessionId: 's1', ownerId: 'gm' }, { sessionId: 's2', ownerId: 'uAnn' }, { sessionId: 'autre', ownerId: 'uZoe' }],
  asked: [{ sessionId: 's1', characterIds: ['cA', 'cB'] }, { sessionId: 's2', characterIds: ['cA', 'cX'] }, { sessionId: 's3', characterIds: ['cZ'] }],
  rolls: [{ sessionId: 's1', userId: 'uZoe' }, { sessionId: 's1', userId: 'uZoe' }],
  turns: [{ sessionId: 's1', characterId: 'cB', sec: 300 }, { sessionId: 's3', characterId: 'cZ', sec: 3000 }],
  quests: [{ id: 'q1', title: 'La dette de Zéphyr', userIds: ['uZoe'] }, { id: 'q2', title: 'Le serment', userIds: ['uZoe', 'uAnn'] }],
};

test('projecteurs : agrégats par joueur et par session, ordre alphabétique (pas de classement)', () => {
  const r = spotlight(INPUT);
  assert.deepEqual(r.players.map((p) => p.name), ['Anne', 'Ben', 'Zoé']);
  assert.deepEqual(r.sessions.map((s) => [s.id, s.present]), [['s0', 3], ['s1', 3], ['s2', 2], ['s3', 3]]);
  const ann = r.players[0];
  const s1 = ann.sessions.find((x) => x.sessionId === 's1');
  assert.deepEqual({ shine: s1.shine, feed: s1.feed, asked: s1.asked, rolls: s1.rolls, combatSec: s1.combatSec }, { shine: 1, feed: 1, asked: 1, rolls: 0, combatSec: 0 });
  assert.equal(s1.attention, SPOT.shineWeight + 1 + 1);
  const ben = r.players[1];
  assert.equal(ben.sessions.find((x) => x.sessionId === 's1').combatSec, 300);
  assert.equal(ben.sessions.find((x) => x.sessionId === 's2').present, false);
  const zoe = r.players[2];
  assert.equal(zoe.totals.rolls, 2, 'jets lancés comptés');
  assert.equal(zoe.sessions.find((x) => x.sessionId === 's3').attention, SPOT.shineWeight + 1 + SPOT.combatMinCap, 'temps de combat plafonné');
  assert.deepEqual(zoe.quests, { pending: 2, titles: ['La dette de Zéphyr', 'Le serment'] });
  assert.equal(ann.quests.pending, 1);
  assert.equal(zoe.characters[0], 'Zéphyr');
});

test('projecteurs : ombre sous la moitié de la moyenne, alerte douce après deux sessions finies de suite', () => {
  const r = spotlight(INPUT);
  const zoe = r.players.find((p) => p.userId === 'uZoe');
  assert.deepEqual(zoe.sessions.map((x) => x.shadow), [true, true, true, false], 's0 (en cours), s1, s2 dans l’ombre ; s3 non');
  assert.equal(zoe.streak, 2, 'la session en cours ne compte pas dans la série');
  assert.equal(zoe.alert, true);
  assert.deepEqual(r.alerts, [{ userId: 'uZoe', name: 'Zoé', streak: 2 }]);
  const ben = r.players.find((p) => p.userId === 'uBen');
  assert.equal(ben.alert, false);
  // un seul joueur présent : personne dans l'ombre ; personne n'a rien eu : personne non plus
  const solo = spotlight({ sessions: [{ id: 'x', status: 'ended', present: ['uZoe'] }, { id: 'y', status: 'ended', present: ['uZoe'] }], players: PLAYERS });
  assert.equal(solo.alerts.length, 0);
  const calme = spotlight({ sessions: [{ id: 'x', status: 'ended', present: ['uZoe', 'uAnn'] }, { id: 'y', status: 'ended', present: ['uZoe', 'uAnn'] }], players: PLAYERS });
  assert.equal(calme.alerts.length, 0);
  // une absence ne casse pas la série : on compte les sessions où il était là
  const absent = spotlight({ ...INPUT, sessions: [SESSIONS[1], { id: 'sx', status: 'ended', present: ['uAnn', 'uBen'] }, SESSIONS[2]] });
  assert.equal(absent.players.find((p) => p.userId === 'uZoe').streak, 2);
});

test('projecteurs : déterministe (mêmes entrées dans un autre ordre → même résultat)', () => {
  const a = spotlight(INPUT);
  const shuffled = { ...INPUT, players: [...PLAYERS].reverse(), marks: [...INPUT.marks].reverse(), feed: [...INPUT.feed].reverse(), asked: [...INPUT.asked].reverse(), turns: [...INPUT.turns].reverse() };
  assert.deepEqual(spotlight(shuffled), a);
  assert.deepEqual(spotlight(INPUT), a);
  assert.deepEqual(spotlight({ sessions: [], players: [] }), { sessions: [], players: [], alerts: [] });
});

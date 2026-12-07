// 2.8 (J8) : logique pure du sondage éclair (shared/polls.js) : demande propre, état à un instant, décompte.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPoll, pollStatus, recentlyClosed, tally, remainingS, clockText, POLL_LIMITS, DURATIONS, DEFAULT_DURATION } from '../../shared/polls.js';

test('cleanPoll : question et réponses nettoyées, doublons fusionnés, secret par défaut', () => {
  const p = cleanPoll({ question: '  Le pont   ou la forêt ?\n', options: [' Le pont ', '', 'La forêt', 'la FORET', '  '] });
  assert.deepEqual(p, { question: 'Le pont ou la forêt ?', options: ['Le pont', 'La forêt'], duration: DEFAULT_DURATION, secret: true });
  assert.equal(cleanPoll({ question: 'Q', options: ['a', 'b'], secret: false }).secret, false);
  assert.equal(cleanPoll({ question: 'Q', options: ['a', 'b'], secret: 'non' }).secret, true, 'seul false explicite rend le vote à main levée');
  assert.equal(cleanPoll({ question: 'Q', options: [1, 2] }).options.join(','), '1,2');
  assert.equal(cleanPoll({ question: 'Q\u0007 ?', options: ['a\u0000b', 'c'] }).question, 'Q ?');
});

test('cleanPoll : bornes (question, 2 à 6 réponses, longueur, durées proposées)', () => {
  assert.deepEqual(cleanPoll({}), { error: 'poll_question' });
  assert.deepEqual(cleanPoll(null), { error: 'poll_question' });
  assert.deepEqual(cleanPoll({ question: 'x'.repeat(POLL_LIMITS.question + 1), options: ['a', 'b'] }), { error: 'poll_question_long' });
  assert.deepEqual(cleanPoll({ question: 'Q', options: ['a'] }), { error: 'poll_options' });
  assert.deepEqual(cleanPoll({ question: 'Q', options: ['a', 'A'] }), { error: 'poll_options' }, 'deux fois la même réponse');
  assert.deepEqual(cleanPoll({ question: 'Q', options: ['a', 'b', 'c', 'd', 'e', 'f', 'g'] }), { error: 'poll_options' });
  assert.equal(cleanPoll({ question: 'Q', options: ['a', 'b', 'c', 'd', 'e', 'f'] }).options.length, 6);
  assert.deepEqual(cleanPoll({ question: 'Q', options: ['a', 'x'.repeat(POLL_LIMITS.option + 1)] }), { error: 'poll_option_long' });
  assert.deepEqual(cleanPoll({ question: 'Q', options: 'a,b' }), { error: 'poll_options' });
  for (const d of DURATIONS) assert.equal(cleanPoll({ question: 'Q', options: ['a', 'b'], duration: d }).duration, d);
  assert.equal(cleanPoll({ question: 'Q', options: ['a', 'b'], duration: '120' }).duration, 120);
  for (const d of [45, -30, 600, 'abc', 1.5]) assert.deepEqual(cleanPoll({ question: 'Q', options: ['a', 'b'], duration: d }), { error: 'poll_duration' }, String(d));
});

test('pollStatus : ouvert, fermé à l’heure, fermé par un geste, sondage à la main oublié', () => {
  const t0 = Date.parse('2026-12-07T20:00:00.000Z');
  const d = { openedAt: '2026-12-07T20:00:00.000Z', endsAt: '2026-12-07T20:01:00.000Z', closedAt: null };
  assert.deepEqual(pollStatus(d, t0 + 59000), { open: true, closedAt: null, endsAt: d.endsAt, auto: false });
  assert.deepEqual(pollStatus(d, t0 + 60000), { open: false, closedAt: d.endsAt, endsAt: d.endsAt, auto: true });
  assert.deepEqual(pollStatus({ ...d, closedAt: '2026-12-07T20:00:30.000Z' }, t0 + 40000), { open: false, closedAt: '2026-12-07T20:00:30.000Z', endsAt: d.endsAt, auto: false });
  const manual = { openedAt: d.openedAt, endsAt: null };
  assert.equal(pollStatus(manual, t0 + 3600000).open, true);
  const late = pollStatus(manual, t0 + POLL_LIMITS.manualMaxMin * 60000);
  assert.equal(late.open, false);
  assert.equal(late.closedAt, '2026-12-07T22:00:00.000Z');
  assert.equal(pollStatus(null, t0).open, true, 'données absentes : rien ne plante');
  // fermé depuis moins de deux minutes : encore montré
  assert.equal(recentlyClosed(d, t0 + 60000 + 119000), true);
  assert.equal(recentlyClosed(d, t0 + 60000 + 120000), false);
  assert.equal(recentlyClosed(d, t0 + 30000), false, 'ouvert : pas « récemment fermé »');
});

test('tally : un compte par réponse, pourcentages qui font 100, réponses en tête, noms seulement sur demande', () => {
  const votes = [{ value: 1, name: 'Rémy' }, { value: 2, name: 'Julien' }, { value: 2, name: 'Arsène' }, { value: 3, name: 'Noah' }, { value: 9, name: 'X' }, { value: 'a' }, null];
  const t = tally(3, votes);
  assert.deepEqual(t.counts, [1, 2, 1]);
  assert.equal(t.total, 4);
  assert.deepEqual(t.pct, [25, 50, 25]);
  assert.deepEqual(t.winners, [2]);
  assert.equal(t.voters, undefined, 'vote secret : aucun nom');
  const n = tally(3, votes, { withNames: true });
  assert.deepEqual(n.voters, [['Rémy'], ['Arsène', 'Julien'], ['Noah']]);
  // égalité et arrondis : 1/3 chacun → 34 + 33 + 33
  const third = tally(3, [{ value: 1 }, { value: 2 }, { value: 3 }]);
  assert.deepEqual(third.winners, [1, 2, 3]);
  assert.equal(third.pct.reduce((a, b) => a + b, 0), 100);
  const six = tally(6, [{ value: 1 }, { value: 1 }, { value: 2 }, { value: 3 }, { value: 4 }, { value: 5 }, { value: 6 }]);
  assert.equal(six.pct.reduce((a, b) => a + b, 0), 100);
  assert.equal(six.pct[5] > 0, true);
  const none = tally(2, []);
  assert.deepEqual([none.total, none.pct, none.winners], [0, [0, 0], []]);
});

test('compte à rebours : secondes restantes et affichage m:ss', () => {
  const t0 = Date.parse('2026-12-07T20:00:00.000Z');
  assert.equal(remainingS('2026-12-07T20:01:00.000Z', t0), 60);
  assert.equal(remainingS('2026-12-07T20:01:00.000Z', t0 + 59001), 1);
  assert.equal(remainingS('2026-12-07T20:01:00.000Z', t0 + 70000), 0);
  assert.equal(remainingS(null, t0), null);
  assert.deepEqual([clockText(0), clockText(9), clockText(65), clockText(120), clockText(-3)], ['0:00', '0:09', '1:05', '2:00', '0:00']);
});

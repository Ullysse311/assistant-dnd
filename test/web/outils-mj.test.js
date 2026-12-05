// Outils de table de l'écran du MJ (views/_mj-outils-logic.js) : monnaie (total, conversions, le moins de pièces,
// partage, poids) et minuteur (démarrer, pause, reprise, temps ajouté, fin, réinitialisation, durées saisies).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanCoins, coinsCp, coinCount, coinWeightLb, inCoin, breakdown, split,
  newTimer, remainingMs, isRunning, isDone, startTimer, pauseTimer, addTime, resetTimer, progress, fmtClock, parseDuration, TIMER_MAX,
} from '../../web/src/views/_mj-outils-logic.js';

test('monnaie : total, valeur dans chaque pièce, le moins de pièces, poids', () => {
  assert.deepEqual(cleanCoins({ pp: '2', gp: 3.7, ep: -1, sp: 'x', cp: '12,9', zz: 5 }), { pp: 2, gp: 3, ep: 0, sp: 0, cp: 12 });
  const pile = { pp: 1, gp: 2, ep: 1, sp: 3, cp: 4 };
  assert.equal(coinsCp(pile), 1000 + 200 + 50 + 30 + 4);
  assert.equal(coinCount(pile), 11);
  assert.equal(inCoin(1284, 'gp'), 12.84);
  assert.equal(inCoin(1284, 'pp'), 1.28);
  assert.equal(inCoin(1284, 'sp'), 128.4);
  assert.equal(inCoin(1284, 'cp'), 1284);
  assert.deepEqual(breakdown(1284), { pp: 1, gp: 2, ep: 0, sp: 8, cp: 4 });
  assert.deepEqual(breakdown(1284, ['gp', 'sp', 'cp']), { pp: 0, gp: 12, ep: 0, sp: 8, cp: 4 });
  assert.deepEqual(breakdown(-5), { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 });
  assert.equal(coinWeightLb({ gp: 100, sp: 50 }), 3);
});

test('monnaie : partage équitable et reste indivisible', () => {
  assert.deepEqual(split(1000, 3), { n: 3, each: 333, rest: 1 });
  assert.deepEqual(split(1200, 4), { n: 4, each: 300, rest: 0 });
  assert.deepEqual(split(7, 0), { n: 1, each: 7, rest: 0 }, 'au moins un');
  assert.deepEqual(split(10, 500).n, 100, 'cent parts au plus');
});

test('minuteur : démarrer, pause, reprise, temps ajouté, fin, recommencer', () => {
  const t0 = 1_000_000;
  let t = newTimer(300000, 'La crypte s’effondre');
  assert.equal(remainingMs(t, t0), 300000);
  assert.ok(!isRunning(t, t0) && !isDone(t, t0));
  t = startTimer(t, t0);
  assert.ok(isRunning(t, t0 + 1000));
  assert.equal(remainingMs(t, t0 + 60000), 240000);
  assert.ok(Math.abs(progress(t, t0 + 60000) - 0.2) < 1e-9);
  t = pauseTimer(t, t0 + 60000);
  assert.ok(!isRunning(t, t0 + 120000));
  assert.equal(remainingMs(t, t0 + 999999), 240000, 'en pause, le temps ne passe pas');
  t = addTime(t, 60000, t0 + 120000);
  assert.equal(remainingMs(t, t0 + 120000), 300000);
  assert.equal(t.dur, 360000);
  t = startTimer(t, t0 + 120000);
  t = addTime(t, 30000, t0 + 130000);
  assert.equal(remainingMs(t, t0 + 130000), 320000, 'temps ajouté en marche');
  const end = t.end;
  assert.ok(isDone(t, end) && !isRunning(t, end));
  assert.equal(fmtClock(remainingMs(t, end + 5000)), '0:00');
  const again = addTime(t, 60000, end + 5000);
  assert.ok(isRunning(again, end + 6000), '« 1 min » relance un minuteur fini');
  assert.equal(remainingMs(again, end + 5000), 60000);
  const restart = startTimer(resetTimer(t), end + 10000);
  assert.equal(remainingMs(restart, end + 10000), restart.dur, 'recommencer repart de la durée');
  assert.equal(newTimer(TIMER_MAX * 3).dur, TIMER_MAX);
  assert.equal(startTimer(newTimer(0), t0).end, null, 'pas de minuteur de zéro seconde');
});

test('minuteur : affichage et durées saisies (français et anglais)', () => {
  assert.equal(fmtClock(245000), '4:05');
  assert.equal(fmtClock(600000), '10:00');
  assert.equal(fmtClock(3723000), '1:02:03');
  assert.equal(fmtClock(1), '0:01', 'seconde entamée');
  const cases = { 5: 300000, '2,5': 150000, '5:30': 330000, '1:05:00': 3900000, '90 s': 90000, '90s': 90000, '2 min': 120000, '1 h 30': 5400000, '1h30': 5400000, '45 sec': 45000, '2 heures': 7200000, '1 hour and 20 minutes': 4800000, '1 h et 5 min': 3900000 };
  for (const [k, v] of Object.entries(cases)) assert.equal(parseDuration(k), v, k);
  for (const k of ['', '0', 'abc', '5 dragons', '3:75', '25h', '-5']) assert.equal(parseDuration(k), null, k);
});

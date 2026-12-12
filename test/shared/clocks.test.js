// 2.4 (M7) horloges et événements programmés : temps de jeu absolu (shared/gametime.js), horloges (shared/clocks.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAY, absDay, dateOfDay, gameNow, hasGameTime, settingsDate, usesCalendar } from '../../shared/gametime.js';
import { clockState, stepClock, clockSvg, splitEvents, crossed, untilParts, CLOCK_SIZES } from '../../shared/clocks.js';
import { yearLength, DEFAULT } from '../../shared/calendar.js';

test('temps de jeu : date en jeu ou compteur de jours, minute de l’horloge ; aller-retour jour ↔ date', () => {
  const len = yearLength(DEFAULT);
  assert.equal(gameNow({}), 0); assert.equal(hasGameTime({}), false);
  assert.equal(gameNow({ clock: { day: 45, minute: 600 } }), 45 * DAY + 600);
  assert.equal(gameNow({ clock: { day: 45 } }), 45 * DAY + 480, 'heure par défaut : 8 h');
  assert.equal(gameNow({ gameDate: { year: 1492, dayOfYear: 10 } }), (1492 * len + 10) * DAY, 'sans horloge : minuit');
  assert.equal(gameNow({ gameDate: { year: 1492, dayOfYear: 10 }, clock: { day: 3, minute: 60 } }), (1492 * len + 10) * DAY + 60, 'la date l’emporte sur le compteur');
  assert.equal(usesCalendar({ gameDate: { year: 1, dayOfYear: 1 } }), true); assert.equal(settingsDate({ gameDate: { year: 0 } }), null);
  for (const d of [1, 2, len, len + 1, 1492 * len + 200]) assert.equal(absDay(dateOfDay(d, DEFAULT), DEFAULT), d);
  assert.deepEqual(dateOfDay(len + 1, DEFAULT), { year: 1, dayOfYear: 1 });
});

test('horloges : 4, 6 ou 8 segments, remplissage borné, SVG accessible', () => {
  assert.deepEqual(CLOCK_SIZES, [4, 6, 8]);
  assert.deepEqual(clockState({ segments: 6, filled: 9 }), { segments: 6, filled: 6, full: true });
  assert.deepEqual(clockState({ segments: 5, filled: -2 }), { segments: 4, filled: 0, full: false });
  assert.equal(stepClock({ segments: 8, filled: 7 }, 3).filled, 8); assert.equal(stepClock({ segments: 8, filled: 1 }, -3).filled, 0);
  const svg = clockSvg(6, 2, { label: 'Rituel : 2 sur 6' });
  assert.equal((svg.match(/clk-on/g) || []).length, 2); assert.equal((svg.match(/clk-off/g) || []).length, 4);
  assert.match(svg, /role="img" aria-label="Rituel : 2 sur 6"/);
  assert.match(clockSvg(4, 0, { label: '<b>' }), /aria-label="&lt;b&gt;"/);
  // 4.0 (apparences-a) : contrat des gestes, l'horloge expose ses paliers aux apparences (secteurs numérotés, plein)
  assert.match(svg, /data-paliers="6" data-rempli="2"/);
  assert.doesNotMatch(svg, /data-plein/);
  assert.deepEqual([...svg.matchAll(/data-i="(\d+)"/g)].map((m) => Number(m[1])), [1, 2, 3, 4, 5, 6]);
  assert.match(clockSvg(4, 4, { label: 'x' }), /data-paliers="4" data-rempli="4" data-plein=""/);
});

test('événements : à venir et passés, franchis en avançant, redevenus futurs en reculant', () => {
  const ev = (id, at, o = {}) => ({ id, type: 'reminder', data: { gameAt: at, ...o } });
  const items = [ev('a', 100), ev('b', 200), ev('c', 300, { firedAt: 'x' }), ev('d', 50, { done: true }), { id: 'r', type: 'reminder', data: { due: '2026-12-24' } }];
  const s = splitEvents(items, 150);
  assert.deepEqual(s.upcoming.map((e) => e.id), ['b']); assert.deepEqual(s.past.map((e) => e.id), ['c', 'a', 'd']);
  const evs = items.slice(0, 4);
  assert.deepEqual(crossed(evs, 90, 250).fire.map((e) => e.id), ['a', 'b']);
  assert.deepEqual(crossed(evs, 100, 250).fire.map((e) => e.id), ['b'], 'déjà à l’instant de départ : pas refranchi');
  assert.deepEqual(crossed(evs, 400, 250).unfire.map((e) => e.id), ['c']);
  assert.deepEqual(crossed(evs, 250, 250), { fire: [], unfire: [] });
  assert.deepEqual(untilParts(100, 100 + 2 * 1440 + 90), { days: 2, minutes: 90, past: false });
  assert.equal(untilParts(500, 100).past, true);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan } from '../../shared/travel.js';
import { DEFAULT, addDays, format, fromMonthDay, describe, yearLength } from '../../shared/calendar.js';

test('voyage : rythme, jours, rations, marche forcée (SRD 5.2.1)', () => {
  const p = plan({ miles: 50, pace: 'normal', travelers: [{}, {}, { size: 'small' }] });
  assert.equal(p.milesPerDay, 24);
  assert.equal(p.days, 3);
  assert.equal(p.lastDayMiles, 2);
  assert.equal(p.rations, 9);
  assert.equal(p.waterGal, 9);
  const f = plan({ miles: 30, pace: 'fast', hoursPerDay: 10, mounts: [{ size: 'large' }] });
  assert.equal(f.milesPerDay, 40);
  assert.equal(f.days, 1);
  assert.deepEqual(f.forcedMarch, [{ hour: 9, dc: 11 }, { hour: 10, dc: 12 }]);
  assert.equal(f.foodLb, 5, 'monture Grande : 4 lb par jour');
  assert.equal(plan({ miles: 0 }).days, 0);
});
test('calendrier configurable : fêtes, passage d’année, format', () => {
  const cal = { ...DEFAULT, months: [{ name: 'Givre', days: 30 }, { name: 'Dégel', days: 30 }], festivals: [{ name: 'Mi-hiver', afterMonth: 0, days: 1 }], era: 'CV' };
  assert.equal(yearLength(cal), 61);
  const d = fromMonthDay(1492, 0, 30, cal);
  assert.equal(format(d, cal), '30 Givre, an 1492 CV');
  assert.equal(format(addDays(d, 1, cal), cal), 'Mi-hiver, an 1492 CV');
  assert.equal(describe(addDays(d, 2, cal), cal).monthName, 'Dégel');
  const ny = addDays(fromMonthDay(1492, 1, 30, cal), 1, cal);
  assert.deepEqual(ny, { year: 1493, dayOfYear: 1 });
  assert.deepEqual(addDays(ny, -1, cal), { year: 1492, dayOfYear: 61 });
});

test('calendrier : format anglais natif', async () => {
  const { DEFAULT, format, fromMonthDay } = await import('../../shared/calendar.js');
  const cal = { ...DEFAULT, months: [{ name: 'Frost', days: 30 }], era: 'DR' };
  assert.equal(format(fromMonthDay(1492, 0, 3, cal), cal, 'en'), 'Frost 3, year 1492 DR');
});

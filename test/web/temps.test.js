// Temps qui passe et météo (views/_temps-logic.js) : horloge et date en jeu, moments de la journée et lumière,
// saisons, météo (tables originales : bornes, climats, suite d'un jour à l'autre), règles liées, durées des sorts des
// quatre versions de règles, suivis qui se terminent quand le temps passe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  DAY, CLIMATES, SEASONS, TEMPS, SKIES, WINDS, LIGHTS, clockOf, absDay, currentDay, nowAbs, advance, setMinute, phaseOf, lightOf, fmtTime, fmtSpan,
  seasonOf, rollWeather, weatherAfter, weatherRules, putsOutFlames, spellMinutes, newTracker, trackersLeft,
} from '../../web/src/views/_temps-logic.js';
import { seeded } from '../../web/src/views/_mj-tables.js';
import { DEFAULT as CAL, yearLength } from '../../shared/calendar.js';

const ROOT = new URL('../../web/data/', import.meta.url);
const spellsOf = (rs) => JSON.parse(fs.readFileSync(new URL(rs ? `rulesets/${rs}/srd-sorts.json` : 'srd-sorts.json', ROOT), 'utf8'));

test('horloge : valeurs par défaut, instant absolu tiré de la date en jeu', () => {
  assert.equal(clockOf({}), null);
  const c = clockOf({ clock: { minute: 1500, climate: 'lunaire', season: 'mousson', trackers: [{ id: 'a', end: 10 }, { end: 5 }, null] } });
  assert.deepEqual([c.minute, c.climate, c.season, c.trackers.length], [60, '', 'auto', 1]);
  const date = { year: 3, dayOfYear: 10 };
  assert.equal(absDay(date, CAL), 3 * yearLength(CAL) + 10);
  assert.equal(currentDay({ day: 99 }, date, CAL), absDay(date, CAL), 'la date en jeu prime');
  assert.equal(currentDay({ day: 99 }, null, CAL), 99);
  assert.equal(nowAbs({ minute: 90, day: 2 }, null, CAL), 2 * DAY + 90);
  assert.equal(setMinute(c, -30).minute, DAY - 30);
});

test('le temps passe : minuit franchi, date et compteur de jours, suivis terminés, météo des nouveaux jours', () => {
  const date = { year: 1, dayOfYear: 300 };
  const clock = clockOf({ clock: { minute: 22 * 60, climate: 'temperate', trackers: [] } });
  const now = nowAbs(clock, date, CAL);
  clock.trackers = [newTracker({ id: 't', kind: 'torch', who: 'Tobin', min: 60, now }), newTracker({ id: 's', kind: 'spell', label: 'Mage Armor', min: 480, now })];
  const r = advance({ clock, date, cal: CAL, minutes: 3 * 60, rng: seeded(7) });
  assert.equal(r.clock.minute, 60);
  assert.equal(r.days, 1);
  assert.deepEqual(r.date, { year: 1, dayOfYear: 301 });
  assert.deepEqual(r.ended.map((x) => x.id), ['t'], 'la torche s’éteint, l’armure du mage dure');
  assert.deepEqual(r.clock.trackers.map((x) => x.id), ['s']);
  assert.equal(r.clock.weather.day, absDay(r.date, CAL), 'météo du nouveau jour');
  // fin d'année du calendrier
  const y = advance({ clock: r.clock, date: { year: 1, dayOfYear: yearLength(CAL) }, cal: CAL, minutes: DAY });
  assert.deepEqual(y.date, { year: 2, dayOfYear: 1 });
  // sans date en jeu : compteur de jours ; sans climat : pas de météo
  const n = advance({ clock: clockOf({ clock: { minute: 600, day: 4 } }), date: null, cal: CAL, minutes: 2 * DAY + 30 });
  assert.deepEqual([n.clock.day, n.clock.minute, n.days, n.clock.weather], [6, 630, 2, null]);
  assert.equal(advance({ clock: n.clock, date: null, cal: CAL, minutes: -50 }).clock.minute, 630, 'pas de retour en arrière');
});

test('moments de la journée, lumière dehors, affichage des heures et des durées', () => {
  assert.deepEqual([0, 300, 420, 720, 840, 1080, 1200, 1320].map(phaseOf), ['night', 'dawn', 'morning', 'midday', 'afternoon', 'dusk', 'evening', 'night']);
  assert.deepEqual([300, 600, 1100, 1250].map(lightOf), ['dim', 'bright', 'dim', 'darkness']);
  assert.equal(fmtTime(845, 'fr'), '14 h 05');
  assert.equal(fmtTime(845, 'en'), '2:05 pm');
  assert.equal(fmtTime(15, 'en'), '12:15 am');
  assert.equal(fmtSpan(35), '35 min');
  assert.equal(fmtSpan(80), '1 h 20');
  assert.equal(fmtSpan(80, 'en'), '1 h 20 min');
  assert.equal(fmtSpan(120), '2 h');
  assert.equal(fmtSpan(DAY * 2 + 180, 'fr'), '2 j 3 h');
  assert.equal(fmtSpan(DAY, 'en'), '1 d');
});

test('saisons : d’après la date (fraction de l’année) ou imposée par le MJ', () => {
  const len = yearLength(CAL);
  const at = (f) => ({ year: 1, dayOfYear: Math.floor(f * len) + 1 });
  assert.deepEqual([0, 0.2, 0.5, 0.7, 0.95].map((f) => seasonOf({ season: 'auto' }, at(f), CAL)), ['winter', 'spring', 'summer', 'autumn', 'winter']);
  assert.equal(seasonOf({ season: 'summer' }, at(0), CAL), 'summer');
  assert.equal(seasonOf({ season: 'auto' }, null, CAL), 'spring');
});

test('météo : valeurs bornées et cohérentes, climats différents, tirage reproductible', () => {
  const stats = {};
  for (const climate of CLIMATES) {
    for (const season of SEASONS) {
      const rng = seeded(climate.length * 31 + season.length);
      let rain = 0, prev = null;
      for (let i = 0; i < 400; i++) {
        const w = rollWeather({ climate, season, prev, rng });
        assert.ok(w.temp >= 0 && w.temp < TEMPS.length && SKIES.includes(w.sky) && WINDS.includes(w.wind), JSON.stringify(w));
        if (w.precip) {
          rain++;
          assert.equal(w.sky, 'overcast');
          if (w.precip.kind === 'snow') assert.ok(w.temp <= 2, 'neige par temps froid seulement');
          if (w.precip.kind === 'storm') assert.ok(w.temp >= 4 && WINDS.indexOf(w.wind) >= 2, 'orage par temps chaud, venteux');
        }
        if (w.sky === 'fog') assert.ok(!w.precip && w.wind === 'calm');
        prev = w;
      }
      stats[`${climate}:${season}`] = rain / 400;
    }
  }
  assert.ok(stats['arid:summer'] < 0.12, `désert : ${stats['arid:summer']}`);
  assert.ok(stats['tropical:summer'] > 0.6, `saison des pluies : ${stats['tropical:summer']}`);
  const polar = Array.from({ length: 200 }, (_, i) => rollWeather({ climate: 'polar', season: 'winter', rng: seeded(i + 1) }));
  assert.ok(polar.every((w) => w.temp <= 2) && polar.some((w) => w.temp === 0), 'hiver polaire : froid, parfois extrême');
  assert.ok(Array.from({ length: 200 }, (_, i) => rollWeather({ climate: 'tropical', season: 'winter', rng: seeded(i + 9) })).every((w) => w.precip?.kind !== 'snow'));
  assert.deepEqual(rollWeather({ climate: 'temperate', season: 'autumn', rng: seeded(42) }), rollWeather({ climate: 'temperate', season: 'autumn', rng: seeded(42) }));
});

test('météo : suite d’un jour à l’autre, trente jours au plus', () => {
  const clock = { climate: 'temperate', season: 'auto', weather: { day: 100, temp: 3, sky: 'clear', precip: null, wind: 'calm' } };
  const w = weatherAfter(clock, 105, { year: 1, dayOfYear: 50 }, CAL, seeded(3));
  assert.equal(w.day, 105);
  const far = weatherAfter(clock, 900, null, CAL, seeded(3));
  assert.equal(far.day, 900);
  const first = weatherAfter({ climate: 'arid', season: 'summer', weather: null }, 12, null, CAL, seeded(1));
  assert.equal(first.day, 12);
});

test('règles liées à la météo ; flammes nues éteintes par la pluie battante et le vent violent', () => {
  assert.deepEqual(weatherRules({ temp: 0, sky: 'overcast', precip: { kind: 'snow', level: 'heavy' }, wind: 'strong' }), ['Extreme Cold', 'Heavy Precipitation', 'Strong Wind']);
  assert.deepEqual(weatherRules({ temp: 6, sky: 'clear', precip: null, wind: 'calm' }), ['Extreme Heat']);
  assert.deepEqual(weatherRules({ temp: 3, sky: 'fog', precip: null, wind: 'calm' }), ['Lightly Obscured']);
  assert.ok(putsOutFlames({ precip: { kind: 'rain', level: 'heavy' }, wind: 'calm' }));
  assert.ok(putsOutFlames({ precip: null, wind: 'strong' }));
  assert.ok(!putsOutFlames({ precip: { kind: 'snow', level: 'heavy' }, wind: 'windy' }));
  assert.ok(!putsOutFlames({ precip: { kind: 'rain', level: 'moderate' }, wind: 'windy' }));
  assert.equal(LIGHTS.torch.min, 60);
  assert.equal(LIGHTS.lamp.min, 360);
});

test('durées des sorts des quatre versions de règles ; suivis triés avec ce qui reste', () => {
  assert.deepEqual(spellMinutes('up to 1 hour'), { min: 60, conc: true });
  assert.deepEqual(spellMinutes('8 hours'), { min: 480, conc: false });
  assert.deepEqual(spellMinutes('1 minute', true), { min: 1, conc: true });
  assert.deepEqual(spellMinutes('Concentration, up to 10 minutes'), { min: 10, conc: true });
  assert.equal(spellMinutes('10 days').min, 14400);
  for (const s of ['Instantaneous', '1 round', 'up to 6 rounds', 'Until dispelled', 'Special', 'Permanent', '1d4+2 rounds', '']) assert.equal(spellMinutes(s), null, s);
  for (const rs of [null, 'srd51', 'a5e', 'bfrd']) {
    const list = spellsOf(rs);
    const ok = list.filter((x) => spellMinutes(x.dur, x.conc));
    assert.ok(ok.length > 150, `${rs || 'srd521'} : ${ok.length} sorts à durée`);
    assert.ok(ok.every((x) => spellMinutes(x.dur, x.conc).min >= 1));
  }
  const mage = spellsOf(null).find((x) => x.id === 'mage-armor');
  assert.deepEqual(spellMinutes(mage.dur, mage.conc), { min: 480, conc: false });
  const t = newTracker({ kind: 'lantern', label: 'x'.repeat(200), who: 'Saz', min: 0, now: 1000 });
  assert.equal(t.end, 1001);
  assert.equal(t.label.length, 80);
  assert.equal(newTracker({ kind: 'dragon', now: 0, min: 5 }).kind, 'custom');
  const left = trackersLeft({ trackers: [{ id: 'b', end: 1300 }, { id: 'a', end: 1100 }, { id: 'c', end: 900 }] }, 1000);
  assert.deepEqual(left.map((x) => [x.id, x.left]), [['c', 0], ['a', 100], ['b', 300]]);
});

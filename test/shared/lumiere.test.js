// 3.1 (lot 6, VP12) lumière et météo du monde : lumiereDuMonde (forme stable lue par carte-vivante), effets, teintes
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lumiereDuMonde, TEINTES, VOILES, EFFETS, soleilDe, effetDe, meteoDuJour, cleLumiere, LUMIERE_V, motMeteo, METEOS } from '../../shared/lumiere.js';
import { PHASES } from '../../shared/gametime.js';

const CLES = ['v', 'actif', 'minute', 'phase', 'moment', 'lumiere', 'soleil', 'teinte', 'voile', 'meteo', 'temps', 'effet'];

test('sans horloge : lumière neutre de midi, temps clair, aucune teinte ; forme complète', () => {
  for (const st of [undefined, null, {}, { clock: null }, { gameDate: { year: 3, dayOfYear: 4 } }]) {
    const l = lumiereDuMonde(st);
    assert.deepEqual(Object.keys(l), CLES);
    assert.equal(l.v, LUMIERE_V);
    assert.equal(l.actif, false);
    assert.equal(l.phase, 'midday'); assert.equal(l.moment, 'jour'); assert.equal(l.lumiere, 'bright'); assert.equal(l.soleil, 1);
    assert.equal(l.teinte.force, 0); assert.equal(l.voile.a, 0);
    assert.equal(l.meteo, 'clair'); assert.equal(l.temps, null); assert.deepEqual(l.effet, { genre: null, force: 0, vent: 0 });
  }
});

test('l’heure de jeu donne le moment, la lumière des règles et la teinte', () => {
  const at = (minute) => lumiereDuMonde({ clock: { day: 3, minute } });
  assert.equal(at(23 * 60).phase, 'night'); assert.equal(at(23 * 60).moment, 'nuit'); assert.equal(at(23 * 60).lumiere, 'darkness');
  assert.equal(at(6 * 60).phase, 'dawn'); assert.equal(at(6 * 60).moment, 'aube'); assert.equal(at(6 * 60).lumiere, 'dim');
  assert.equal(at(12 * 60).phase, 'midday'); assert.equal(at(12 * 60).lumiere, 'bright'); assert.equal(at(12 * 60).teinte.force, 0);
  assert.equal(at(18 * 60 + 30).moment, 'crepuscule');
  assert.equal(at(21 * 60).phase, 'evening'); assert.equal(at(21 * 60).moment, 'nuit');
  assert.ok(at(23 * 60).teinte.force > 0 && at(23 * 60).voile.a > at(23 * 60).teinte.force);
  // l'heure se lit modulo une journée ; une valeur illisible vaut 8 h (comme l'horloge)
  assert.equal(at(1440 + 60).minute, 60);
  assert.equal(lumiereDuMonde({ clock: { day: 1, minute: 'x' } }).minute, 480);
  // soleil continu et borné
  assert.equal(soleilDe(0), 0); assert.equal(soleilDe(720), 1);
  let prev = -1;
  for (let m = 0; m <= 720; m += 15) { const s = soleilDe(m); assert.ok(s >= prev && s >= 0 && s <= 1); prev = s; }
});

test('chaque moment a sa teinte et son voile, discrets', () => {
  for (const [p] of PHASES) {
    assert.ok(TEINTES[p] && VOILES[p], p);
    assert.ok(TEINTES[p].force >= 0 && TEINTES[p].force <= 0.22, `teinte de ${p} trop forte`);
    assert.ok(TEINTES[p].c <= 0.08 && VOILES[p].a <= 0.4, p);
  }
});

test('la météo du jour (réglée par le MJ) donne l’effet ; une météo d’un autre jour ne compte pas', () => {
  const pluie = { day: 3, temp: 3, sky: 'overcast', precip: { kind: 'rain', level: 'moderate' }, wind: 'windy' };
  const l = lumiereDuMonde({ clock: { day: 3, minute: 600, weather: pluie } });
  assert.equal(l.meteo, 'pluie');
  assert.deepEqual(l.temps, { ciel: 'overcast', precip: { kind: 'rain', level: 'moderate' }, vent: 'windy', temp: 3 });
  assert.deepEqual(l.effet, { genre: 'pluie', force: 0.6, vent: 0.35 });
  assert.equal(lumiereDuMonde({ clock: { day: 4, minute: 600, weather: pluie } }).temps, null, 'météo de la veille');
  assert.equal(lumiereDuMonde({ clock: { day: 4, minute: 600, weather: pluie } }).meteo, 'clair');
  assert.equal(motMeteo({ ciel: 'overcast', precip: null, vent: 'calm' }), 'couvert');
  assert.equal(motMeteo({ ciel: 'cloudy', precip: null, vent: 'calm' }), 'nuageux');
  for (const m of ['clair', 'pluie', 'brume', 'neige']) assert.ok(METEOS.includes(m));
  // date en jeu : le jour absolu vient du calendrier
  const cal = { gameDate: { year: 2, dayOfYear: 10 } };
  const jour = 2 * 360 + 10;
  assert.equal(lumiereDuMonde({ ...cal, clock: { minute: 60, weather: { ...pluie, day: jour } } }).effet.genre, 'pluie');
  assert.equal(effetDe({ ciel: 'fog', precip: null, vent: 'calm' }).genre, 'brume');
  assert.equal(effetDe({ ciel: 'clear', precip: null, vent: 'strong' }).genre, null);
  assert.equal(effetDe({ ciel: 'overcast', precip: { kind: 'snow', level: 'heavy' }, vent: 'strong' }).genre, 'neige');
  assert.equal(effetDe({ ciel: 'overcast', precip: { kind: 'storm', level: 'heavy' }, vent: 'windy' }).genre, 'orage');
  assert.equal(effetDe({ ciel: 'overcast', precip: { kind: 'sleet', level: 'light' }, vent: 'calm' }).genre, 'neige-fondue');
  for (const g of ['pluie', 'orage', 'neige', 'neige-fondue', 'brume']) assert.ok(EFFETS.includes(g));
  // valeurs inconnues bornées, jamais d'exception
  assert.deepEqual(meteoDuJour({ weather: { day: 1, sky: 'lava', precip: { kind: 'frogs' }, wind: 'x', temp: 99 } }, 1), { ciel: 'clear', precip: null, vent: 'calm', temp: 6 });
  assert.equal(meteoDuJour({ weather: 'pluie' }, 1), null);
});

test('clé de lumière : change avec le moment et l’effet, pas avec la minute dans un même moment', () => {
  const a = lumiereDuMonde({ clock: { day: 1, minute: 23 * 60 } });
  const b = lumiereDuMonde({ clock: { day: 1, minute: 23 * 60 + 20 } });
  const c = lumiereDuMonde({ clock: { day: 1, minute: 6 * 60 } });
  assert.equal(cleLumiere(a), cleLumiere(b));
  assert.notEqual(cleLumiere(a), cleLumiere(c));
});

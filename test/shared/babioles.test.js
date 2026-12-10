// 4.0 (chantier atelier-import) : babioles (shared/babioles.js) et table du SRD 5.2.1 (web/data/babioles.json, 1d100,
// CC-BY-4.0). Les babioles « du MJ » des tests sont inventées.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanTrinketSettings, trinketRows, drawTrinket, trinketText, trinketItem, MAX_OWN } from '../../shared/babioles.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA = JSON.parse(fs.readFileSync(path.join(ROOT, 'web/data/babioles.json'), 'utf8'));

test('table du SRD : 100 lignes numérotées de 1 à 100, en anglais et en français, licence ouverte', () => {
  assert.equal(DATA.license, 'CC-BY-4.0');
  assert.equal(DATA.ruleset, 'srd52');
  assert.equal(DATA.die, '1d100');
  assert.equal(DATA.items.length, 100);
  DATA.items.forEach((x, i) => {
    assert.equal(x.r, i + 1);
    assert.ok(x.en && x.fr && x.en.length < 200 && x.fr.length < 200, `ligne ${x.r}`);
    assert.doesNotMatch(`${x.en} ${x.fr}`, /\s{2}|­|- \w/, `ligne ${x.r} : coupure de PDF`);
  });
  assert.equal(new Set(DATA.items.map((x) => x.en)).size, 100);
  assert.equal(new Set(DATA.items.map((x) => x.fr)).size, 100);
});

test('réglage du MJ : textes nettoyés, doublons et vides retirés, bornes, null remet la table seule', () => {
  assert.deepEqual(cleanTrinketSettings({ add: ['  Une plume de hibou en verre  ', '', 'une plume de hibou en verre', 'Un bouton\nqui fredonne'] }),
    { add: ['Une plume de hibou en verre', 'Un bouton qui fredonne'], only: false });
  assert.deepEqual(cleanTrinketSettings({ add: ['Un dé à huit faces'], only: true }), { add: ['Un dé à huit faces'], only: true });
  assert.deepEqual(cleanTrinketSettings({ add: [], only: true }), { add: [], only: false }, 'seulement les miennes, sans aucune : la table du SRD reste');
  assert.equal(cleanTrinketSettings(null), null);
  assert.equal(cleanTrinketSettings('x'), undefined);
  assert.equal(cleanTrinketSettings({ add: 'x' }), undefined);
  assert.equal(cleanTrinketSettings({ add: [3] }), undefined);
  assert.equal(cleanTrinketSettings({ add: Array.from({ length: MAX_OWN + 1 }, (_, i) => `Babiole ${i}`) }), undefined);
  assert.equal(cleanTrinketSettings({ add: ['x'.repeat(500)] }).add[0].length, 200);
});

test('lignes et tirage : table du SRD (1d100), puis celles du MJ (le dé grandit), ou seulement celles du MJ', () => {
  const srd = trinketRows(DATA, null);
  assert.equal(srd.length, 100);
  assert.equal(drawTrinket(srd, () => 0).roll, 1);
  assert.equal(drawTrinket(srd, () => 0.999999).roll, 100);
  const r = drawTrinket(srd, () => 0.415);
  assert.deepEqual([r.roll, r.die], [42, 100]);
  assert.equal(trinketText(r.row, 'fr'), DATA.items[41].fr);
  assert.equal(trinketText(r.row, 'en'), DATA.items[41].en);
  const mine = trinketRows(DATA, { add: ['Une clé qui ouvre une porte de nuages'] });
  assert.equal(mine.length, 101);
  assert.deepEqual(mine[100], { r: 101, text: 'Une clé qui ouvre une porte de nuages', own: true });
  assert.equal(drawTrinket(mine, () => 0.9999).die, 101);
  assert.equal(trinketText(mine[100], 'en'), 'Une clé qui ouvre une porte de nuages', 'la babiole du MJ reste telle qu’il l’a écrite');
  const only = trinketRows(DATA, { add: ['Une clé qui ouvre une porte de nuages'], only: true });
  assert.equal(only.length, 1);
  assert.equal(drawTrinket(only, Math.random).row.own, true);
  assert.equal(drawTrinket([], Math.random), null);
  assert.deepEqual(trinketRows(null, null), [], 'données absentes : table vide, pas d’erreur');
});

test('objet du sac : nom français et anglais, minuscule, catégorie « divers »', () => {
  const it = trinketItem(trinketRows(DATA, null)[0]);
  assert.deepEqual(it, { name: DATA.items[0].fr, nameEn: DATA.items[0].en, qty: 1, cat: 'misc', note: 'Babiole / Trinket' });
});

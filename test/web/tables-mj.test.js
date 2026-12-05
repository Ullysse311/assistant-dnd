// Tables aléatoires du MJ : saisie (plages, puces, lignes vides), plages et dé, aller-retour, dés dans le texte,
// tables imbriquées (casse et accents ignorés, profondeur bornée, pas de boucle), import et export.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRows, formatRows, ranges, dieOf, rollDiceIn, rollTable, findTable, exportTables, readTables, MAX_ROWS, MAX_DEPTH } from '../../web/src/views/_tables-logic.js';

const seeded = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const T = (title, text) => ({ id: title, title, data: { rows: parseRows(text) } });

test('saisie : plages « a-b | », « n : », puces, lignes vides ; dé = somme des poids ; aller-retour', () => {
  const rows = parseRows('1-3 | Une patrouille\n4 : Un marchand\n\n- Rien\n5–6\tLa pluie');
  assert.deepEqual(rows, [{ text: 'Une patrouille', w: 3 }, { text: 'Un marchand', w: 1 }, { text: 'Rien', w: 1 }, { text: 'La pluie', w: 2 }]);
  assert.equal(dieOf(rows), 7);
  assert.deepEqual(ranges(rows).map((r) => [r.from, r.to]), [[1, 3], [4, 4], [5, 5], [6, 7]]);
  assert.deepEqual(parseRows(formatRows(rows)), rows);
  assert.equal(formatRows([{ text: 'a', w: 1 }, { text: 'b', w: 1 }]), 'a\nb');
  assert.deepEqual(parseRows('2d6 gobelins\n10 pièces d’or'), [{ text: '2d6 gobelins', w: 1 }, { text: '10 pièces d’or', w: 1 }], 'un nombre sans séparateur n’est pas une plage');
  assert.equal(parseRows(Array.from({ length: 300 }, (_, i) => `r${i}`).join('\n')).length, MAX_ROWS);
});

test('dés dans le texte : résultat en gras et expression gardée ; faces inconnues laissées telles quelles', () => {
  const out = rollDiceIn('2d6 gobelins et 1d4+1 loups, d20 jets, 3d7 rien', seeded(1));
  const m = /^\*\*(\d+)\*\* \(2d6\) gobelins et \*\*(\d+)\*\* \(1d4\+1\) loups, \*\*(\d+)\*\* \(d20\) jets, 3d7 rien$/.exec(out);
  assert.ok(m, out);
  assert.ok(+m[1] >= 2 && +m[1] <= 12 && +m[2] >= 2 && +m[2] <= 5 && +m[3] >= 1 && +m[3] <= 20);
  assert.equal(rollDiceIn('sans dés, d’accord', seeded(1)), 'sans dés, d’accord');
});

test('tirage : distribution selon les poids, reproductible', () => {
  const t = T('Rencontre', '1-3 | A\n4 | B');
  const rng = seeded(4);
  const n = { A: 0, B: 0 };
  for (let i = 0; i < 4000; i++) n[rollTable(t, { rng }).text]++;
  assert.ok(n.A > 2700 && n.A < 3300, JSON.stringify(n));
  assert.deepEqual(rollTable(t, { rng: seeded(9) }), rollTable(t, { rng: seeded(9) }));
  const r = rollTable(t, { rng: seeded(9) });
  assert.ok(r.roll >= 1 && r.roll <= 4 && r.die === 4 && r.row.from <= r.roll && r.row.to >= r.roll);
  assert.equal(rollTable(T('Vide', ''), { rng }), null);
});

test('tables imbriquées : par titre (casse, accents), profondeur bornée, boucle coupée', () => {
  const meteo = T('Météo', 'Brouillard');
  const route = T('Route', 'Sur la route : [[meteo]], et [[Inconnue]]');
  assert.equal(findTable([meteo], 'METEO'), meteo);
  assert.equal(rollTable(route, { tables: [route, meteo], rng: seeded(1) }).text, 'Sur la route : Brouillard, et Inconnue');
  const a = T('A', 'a>[[B]]'); const b = T('B', 'b>[[A]]');
  assert.equal(rollTable(a, { tables: [a, b], rng: seeded(1) }).text, 'a>b>A', 'la boucle s’arrête au retour sur A');
  const chain = Array.from({ length: 8 }, (_, i) => T(`T${i}`, i < 7 ? `${i}[[T${i + 1}]]` : 'fin'));
  const deep = rollTable(chain[0], { tables: chain, rng: seeded(1) }).text;
  assert.equal(deep, `${Array.from({ length: MAX_DEPTH }, (_, i) => i).join('')}T${MAX_DEPTH}`);
});

test('import et export : format « grimoire-tables », liste brute, lignes texte, erreurs', () => {
  const tables = [T('Météo', '1-2 | Pluie\nSoleil')];
  const file = exportTables(tables);
  assert.equal(file.format, 'grimoire-tables');
  assert.deepEqual(readTables(JSON.stringify(file)), [{ title: 'Météo', rows: [{ text: 'Pluie', w: 2 }, { text: 'Soleil', w: 1 }] }]);
  assert.deepEqual(readTables(JSON.stringify([{ title: 'X', rows: ['a', ' ', 'b'] }])), [{ title: 'X', rows: [{ text: 'a', w: 1 }, { text: 'b', w: 1 }] }]);
  assert.throws(() => readTables('{'), (e) => e.code === 'json');
  assert.throws(() => readTables('{"tables":[]}'), (e) => e.code === 'format');
  assert.throws(() => readTables('[{"title":"","rows":["a"]}]'), (e) => e.code === 'format');
});

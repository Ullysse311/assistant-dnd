// Listes de fiches de règles (views/_listes-logic.js) : éléments valides sans doublon, ajout borné, notes, groupes par
// genre, export Markdown et CSV (séparateur selon la langue, formules neutralisées, BOM), nom de fichier sûr.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listItems, addItem, removeItem, setNote, hasItem, groupByKind, displayName, toMarkdown, toCsv, csvCell, fileName, writableLists, listsWith, LIST_MAX } from '../../web/src/views/_listes-logic.js';

const FB = { k: 'sort', id: 'fireball', n: 'Fireball', fr: 'Boule de feu' };
const OGRE = { k: 'monstre', id: 'ogre', n: 'Ogre', fr: 'Ogre' };
const ROPE = { k: 'equipement', id: 'rope', n: 'Rope', fr: 'Corde' };

test('éléments d’une liste : invalides et doublons écartés, textes bornés', () => {
  const items = listItems({ data: { items: [FB, { ...FB, n: 'Again' }, null, { k: 'sort' }, { id: 'x' }, { ...OGRE, note: 'x'.repeat(500), extra: 1 }] } });
  assert.equal(items.length, 2);
  assert.deepEqual(items[0], FB);
  assert.equal(items[1].note.length, 200);
  assert.equal(items[1].extra, undefined);
  assert.deepEqual(listItems({}), []);
  assert.deepEqual(listItems({ items: [FB] }), [FB], 'data seul');
});

test('ajout, retrait, note', () => {
  let items = addItem([], FB);
  assert.equal(addItem(items, FB), items, 'pas de doublon');
  items = addItem(items, OGRE);
  assert.ok(hasItem(items, 'monstre', 'ogre'));
  items = setNote(items, 'sort', 'fireball', '  Préparé  ');
  assert.equal(items[0].note, 'Préparé');
  items = setNote(items, 'sort', 'fireball', '');
  assert.equal(items[0].note, undefined, 'note vide retirée');
  assert.deepEqual(removeItem(items, 'sort', 'fireball'), [OGRE]);
  const full = Array.from({ length: LIST_MAX }, (_, i) => ({ k: 'sort', id: `s${i}`, n: `S${i}`, fr: '' }));
  assert.equal(addItem(full, FB), null, 'liste pleine');
});

test('groupes par genre et noms affichés', () => {
  const g = groupByKind([ROPE, OGRE, FB, { k: 'zzz', id: 'a', n: 'A' }]);
  assert.deepEqual(g.map(([k]) => k), ['sort', 'monstre', 'equipement', 'zzz']);
  assert.equal(displayName(FB, 'fr'), 'Boule de feu (Fireball)');
  assert.equal(displayName(FB, 'en'), 'Fireball');
  assert.equal(displayName(OGRE, 'fr'), 'Ogre', 'même nom : pas de répétition');
});

test('export Markdown : titre, méta, groupes, sous-titres et notes', () => {
  const md = toMarkdown([OGRE, { ...FB, note: 'Préparé' }], { title: 'Ce soir', lang: 'fr', meta: 'Liste du Grimoire · 2 fiches', kindLabel: (k) => ({ sort: 'Sorts', monstre: 'Monstres' }[k]), sub: (it) => (it.k === 'sort' ? 'Niveau 3 · Évocation' : 'FP 2 · géant') });
  assert.equal(md, '# Ce soir\n\n*Liste du Grimoire · 2 fiches*\n\n## Sorts\n\n- **Boule de feu (Fireball)** · Niveau 3 · Évocation · Préparé\n\n## Monstres\n\n- **Ogre** · FP 2 · géant\n');
  assert.match(toMarkdown([{ k: 'sort', id: 'x', n: 'A *bold* [link]' }], { title: '#1' }), /A \\\*bold\\\* \\\[link\\\]/, 'Markdown échappé');
});

test('export CSV : séparateur selon la langue, guillemets, formules neutralisées', () => {
  const fr = toCsv([{ ...FB, note: 'à acheter; vite' }], { lang: 'fr', kindLabel: () => 'Sort', sub: () => 'Niveau 3 · Évocation' });
  assert.ok(fr.startsWith('﻿Genre;Nom;Nom anglais;Nom français;Détails;Note\r\n'), fr);
  assert.ok(fr.includes('Sort;Boule de feu;Fireball;Boule de feu;Niveau 3 · Évocation;"à acheter; vite"\r\n'), fr);
  const en = toCsv([{ ...OGRE, note: 'He said "hi"' }], { lang: 'en' });
  assert.ok(en.includes('Kind,Name,English name,French name,Details,Note'));
  assert.ok(en.includes('monstre,Ogre,Ogre,Ogre,,"He said ""hi"""'), en);
  assert.equal(csvCell('=HYPERLINK("x")', ','), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('-2', ';'), "'-2");
  assert.equal(csvCell('plain', ';'), 'plain');
});

test('nom de fichier et listes modifiables', () => {
  assert.equal(fileName('Sorts préparés !', 'md'), 'sorts-prepares.md');
  assert.equal(fileName('', 'csv'), 'liste.csv');
  const lists = [{ id: 'a', canWrite: true, data: { items: [FB] } }, { id: 'b', canWrite: false, data: { items: [FB] } }, { id: 'c', canWrite: true, deletedAt: 'x', data: {} }];
  assert.deepEqual(writableLists(lists).map((l) => l.id), ['a']);
  assert.deepEqual(listsWith(lists, 'sort', 'fireball').map((l) => l.id), ['a', 'b']);
});

// 2.3 « Demander un jet » : logique de l'interface (web/src/views/_jets-logic.js) et textes FR/EN
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUICK_CHECKS, checkValue, parseCheckValue, checkOptions, pendingFor, noticeList } from '../../web/src/views/_jets-logic.js';
import parts from '../../web/src/i18n/parts/jets.js';
import { validCheck } from '../../shared/rollrequest.js';

test('jets courants valides ; valeur d’option aller-retour', () => {
  assert.ok(QUICK_CHECKS.length >= 5);
  for (const c of QUICK_CHECKS) { assert.ok(validCheck(c), JSON.stringify(c)); assert.deepEqual(parseCheckValue(checkValue(c)), c); }
  assert.equal(parseCheckValue('skill:dex'), null); assert.equal(parseCheckValue(''), null); assert.equal(parseCheckValue('attack:str'), null);
});

test('options : 18 compétences triées dans la langue, 6 sauvegardes, 6 tests', () => {
  const fr = checkOptions('fr'); const en = checkOptions('en');
  assert.equal(fr.skills.length, 18); assert.equal(fr.saves.length, 6); assert.equal(fr.checks.length, 6);
  assert.equal(en.skills[0].en, 'Acrobatics');
  assert.equal(fr.skills[0].fr, 'Acrobaties');
  const sortedFr = [...fr.skills].sort((a, b) => a.fr.localeCompare(b.fr, 'fr'));
  assert.deepEqual(fr.skills, sortedFr);
  for (const o of [...fr.skills, ...fr.saves, ...fr.checks]) assert.ok(parseCheckValue(o.value), o.value);
});

test('pendingFor : mes personnages visés sans réponse, demande ouverte seulement', () => {
  const req = { open: true, targets: [{ characterId: 'a' }, { characterId: 'b' }, { characterId: 'c' }], answers: [{ characterId: 'a' }] };
  assert.deepEqual(pendingFor(req, ['a', 'b']).map((t) => t.characterId), ['b']);
  assert.deepEqual(pendingFor({ ...req, open: false }, ['b']), []);
  assert.deepEqual(pendingFor(req, []), []);
});

test('noticeList : qui remarque d’abord ; fiche masquée sans valeur inventée', () => {
  const chars = [{ id: 'x', name: 'Mira' }, { id: 'y', name: 'Tobin', p: 13 }, { id: 'z', name: 'Brann', p: 16 }];
  const rows = noticeList(chars, 15, (c) => (c.p == null ? null : c.p));
  assert.deepEqual(rows.map((r) => [r.name, r.ok]), [['Brann', true], ['Tobin', false], ['Mira', null]]);
  assert.equal(rows[2].passive, null);
  assert.equal(noticeList(chars, '', (c) => c.p ?? null)[0].ok, null, 'sans DD : rien de décidé');
});

test('textes : mêmes clés en français et en anglais, aucune valeur vide', () => {
  assert.deepEqual(Object.keys(parts.fr).sort(), Object.keys(parts.en).sort());
  for (const [k, v] of [...Object.entries(parts.fr), ...Object.entries(parts.en)]) assert.ok(String(v).trim(), k);
});

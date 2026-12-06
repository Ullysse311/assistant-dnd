// 2.3 (J6) jets enregistrés : formules avec références à la fiche, calculées au moment du jet (shared/savedrolls.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { resolveExpr, validFormula, cleanRolls, rollPresets, refValue, ROLL_LIMITS } from '../../shared/savedrolls.js';

const rogue = (level = 5) => R.derive(R.newSheet({ name: 'Tobin', species: 'halfling', classes: [{ id: 'rogue', level }], abilities: { str: 8, dex: 18, con: 14, int: 12, wis: 12, cha: 10 } }));

test('références : caractéristiques (FR et EN), maîtrise, niveau, niveau de classe ; inconnue → null', () => {
  const d = rogue(5);
  assert.equal(refValue('dex', d).value, 4); assert.equal(refValue('DEX', d).value, 4);
  assert.equal(refValue('for', d).value, -1); assert.equal(refValue('str', d).value, -1);
  assert.equal(refValue('sag', d).value, 1); assert.equal(refValue('wis', d).value, 1);
  assert.equal(refValue('maitrise', d).value, 3); assert.equal(refValue('maîtrise', d).value, 3); assert.equal(refValue('pb', d).value, 3);
  assert.equal(refValue('niveau', d).value, 5); assert.equal(refValue('roublard', d).value, 5); assert.equal(refValue('rogue', d).value, 5);
  assert.equal(refValue('guerrier', d).value, 0, 'pas la classe : 0');
  assert.equal(refValue('chance', d), null);
});

test('resolveExpr : constantes additionnées, nombre de dés calculé, aucun dé si le nombre est nul, erreurs claires', () => {
  const d = rogue(5);
  assert.deepEqual(resolveExpr('1d20 + @dex + @maitrise', d), { expr: '1d20+7', parts: [{ ref: '@dex', en: 'Dexterity', fr: 'Dextérité', value: 4 }, { ref: '@maitrise', en: 'Proficiency Bonus', fr: 'Maîtrise', value: 3 }] });
  assert.equal(resolveExpr('((@roublard + 1) / 2)d6', d).expr, '3d6', 'Attaque sournoise au niveau 5');
  assert.equal(resolveExpr('((@roublard + 1) / 2)d6', rogue(1)).expr, '1d6');
  assert.equal(resolveExpr('((@roublard + 1) / 2)d6', rogue(20)).expr, '10d6');
  assert.equal(resolveExpr('2d6 - @for', d).expr, '2d6+1', 'moins un malus : bonus');
  assert.equal(resolveExpr('((@guerrier+1)/2)d6+3', d).expr, '3', 'sans la classe : pas de dé');
  assert.equal(resolveExpr('(2*@niveau)d4kh2', d).expr, '10d4kh2');
  assert.equal(resolveExpr('d20+1', d).expr, '1d20+1'); assert.equal(resolveExpr('d%', d).expr, '1d100'); assert.equal(resolveExpr('4d6kh3', d).expr, '4d6kh3');
  assert.equal(resolveExpr('1d20 + -2', d).expr, '1d20-2');
  assert.equal(resolveExpr('1d20+@dex', d, 'en').parts[0].en, 'Dexterity');
  assert.throws(() => resolveExpr('1d20+@inconnu', d), /Référence inconnue : @inconnu/);
  assert.throws(() => resolveExpr('1d20+@nope', d, 'en'), /Unknown reference: @nope/);
  assert.throws(() => resolveExpr('1d20+(1', d), /Formule illisible/);
  assert.throws(() => resolveExpr('', d), /Formule vide/);
  assert.throws(() => resolveExpr('1d20+'.repeat(40), d), /trop longue/);
  assert.throws(() => resolveExpr('1d20/0', d), /illisible/);
});

test('validFormula, cleanRolls (limites, formules invalides écartées), suggestions selon les classes', () => {
  assert.ok(validFormula('((@roublard+1)/2)d6')); assert.ok(validFormula('1d100')); assert.ok(!validFormula('1d20+@zz')); assert.ok(!validFormula('bonjour'));
  const list = cleanRolls([{ id: 'a', name: '  Attaque   sournoise ', expr: '((@roublard+1)/2)d6', kind: 'damage' }, { id: 'b', name: 'Mauvais', expr: '1d20+@zz' }, { id: 'a', name: 'Doublon', expr: '1d4' }, { name: 'Sans id', expr: '1d100', kind: 'bizarre' }, null]);
  assert.deepEqual(list, [{ id: 'a', name: 'Attaque sournoise', expr: '((@roublard+1)/2)d6', kind: 'damage' }, { id: 'r2', name: 'Sans id', expr: '1d100', kind: 'other' }]);
  assert.equal(cleanRolls(Array.from({ length: 40 }, (_, i) => ({ id: `x${i}`, name: `J${i}`, expr: '1d6' }))).length, ROLL_LIMITS.items);
  assert.deepEqual(cleanRolls('non'), []);
  const keys = (d) => rollPresets(d).map((p) => p.key);
  assert.ok(keys(rogue()).includes('sneak'));
  assert.ok(!keys(rogue()).includes('secondwind'));
  for (const p of rollPresets(rogue())) { assert.ok(validFormula(p.expr.fr), p.expr.fr); assert.ok(validFormula(p.expr.en), p.expr.en); }
});

test('moteur de fiche : rollSave (ajout, modification), rollRemove ; formule refusée ; 30 au plus', () => {
  let s = R.newSheet({ name: 'Tobin', species: 'halfling', classes: [{ id: 'rogue', level: 5 }], abilities: { str: 8, dex: 18, con: 14, int: 12, wis: 12, cha: 10 } });
  const a = R.apply(s, 'rollSave', { name: 'Attaque sournoise', expr: '((@roublard+1)/2)d6', kind: 'damage' });
  s = a.sheet;
  assert.equal(s.rolls.length, 1);
  s = R.apply(s, 'rollSave', { id: a.data.id, name: 'Attaque sournoise', expr: '((@roublard+1)/2)d6+1', kind: 'damage' }).sheet;
  assert.equal(s.rolls.length, 1); assert.equal(s.rolls[0].expr, '((@roublard+1)/2)d6+1');
  assert.throws(() => R.apply(s, 'rollSave', { name: 'X', expr: '1d20+@zz' }), /Formule illisible/);
  assert.throws(() => R.apply(s, 'rollSave', { name: '', expr: '1d20' }), /Nom du jet manquant/);
  assert.equal(R.apply(s, 'rollRemove', { id: a.data.id }).sheet.rolls.length, 0);
  assert.throws(() => R.apply(s, 'rollRemove', { id: 'nope' }), /introuvable/);
  for (let i = 1; i < 30; i++) s = R.apply(s, 'rollSave', { name: `J${i}`, expr: '1d6' }).sheet;
  assert.equal(s.rolls.length, 30);
  assert.throws(() => R.apply(s, 'rollSave', { name: 'Trop', expr: '1d6' }), /Au plus 30/);
});

// 2.3 « Demander un jet » : logique partagée (shared/rollrequest.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validCheck, checkTerm, checkRoll, d20Expr, successOf, tally, CHECK_TYPES, REQ_LIMITS } from '../../shared/rollrequest.js';
import * as R from '../../shared/rules/index.js';

test('validCheck : compétences, sauvegardes et caractéristiques du SRD seulement', () => {
  assert.deepEqual(CHECK_TYPES, ['skill', 'save', 'ability']);
  for (const c of [{ type: 'skill', id: 'perception' }, { type: 'skill', id: 'sleight' }, { type: 'save', id: 'dex' }, { type: 'ability', id: 'str' }]) {
    assert.equal(validCheck(c), true, JSON.stringify(c));
  }
  for (const c of [null, {}, { type: 'skill', id: 'dex' }, { type: 'save', id: 'perception' }, { type: 'attack', id: 'str' }, { type: 'ability', id: '' }]) assert.equal(validCheck(c), false, JSON.stringify(c));
  assert.ok(REQ_LIMITS.open >= 1 && REQ_LIMITS.dcMax === 40);
});

test('checkTerm : termes de jeu anglais et français', () => {
  assert.deepEqual(checkTerm({ type: 'skill', id: 'perception' }), { en: 'Perception', fr: 'Perception' });
  const s = checkTerm({ type: 'save', id: 'wis' });
  assert.equal(s.en, 'Wisdom Saving Throw'); assert.equal(s.fr, 'Sauvegarde de Sagesse');
  const a = checkTerm({ type: 'ability', id: 'str' });
  assert.equal(a.en, 'Strength Check'); assert.equal(a.fr, 'Test de Force');
  assert.equal(checkTerm({ type: 'skill', id: 'nope' }), null);
});

test('checkRoll : mêmes bonus que les boutons de la fiche, épuisement compris', () => {
  const sheet = R.newSheet({ name: 'Tobin', species: 'halfling', classes: [{ id: 'rogue', level: 3 }], abilities: { str: 8, dex: 18, con: 14, int: 12, wis: 12, cha: 10 }, skills: { stealth: 2, perception: 1 }, saves: {} });
  const d = R.derive(sheet);
  const st = checkRoll(d, { type: 'skill', id: 'stealth' });
  assert.equal(st.bonus, d.skills.stealth.bonus); assert.equal(st.kind, 'check'); assert.equal(st.ability, 'dex'); assert.equal(st.nature, 'skill'); assert.equal(st.proficient, true);
  assert.equal(checkRoll(d, { type: 'save', id: 'dex' }).bonus, d.saves.dex.bonus);
  assert.equal(checkRoll(d, { type: 'save', id: 'dex' }).kind, 'save');
  assert.equal(checkRoll(d, { type: 'ability', id: 'str' }).bonus, d.mods.str);
  // épuisement : le malus de d20 s'applique (comme « f-roll »)
  const tired = R.derive({ ...sheet, exhaustion: 2 });
  assert.ok(tired.d20malus > 0, 'épuisement 2 : malus aux d20');
  assert.equal(checkRoll(tired, { type: 'ability', id: 'str' }).bonus, tired.mods.str - tired.d20malus);
  assert.equal(checkRoll(null, { type: 'ability', id: 'str' }), null);
  assert.equal(checkRoll(d, { type: 'skill', id: 'nope' }), null);
});

test('d20Expr, successOf (20 et 1 naturels sans effet propre), tally', () => {
  assert.equal(d20Expr(5), '1d20+5'); assert.equal(d20Expr(-1), '1d20-1'); assert.equal(d20Expr(0), '1d20');
  assert.equal(successOf(15, 15), true); assert.equal(successOf(14, 15), false); assert.equal(successOf(30, null), null);
  assert.equal(successOf(30, 10, { autoFail: true }), false);
  assert.deepEqual(tally({ targets: [1, 2, 3], answers: [{ success: true }, { success: false }] }), { asked: 3, answered: 2, success: 1, failure: 1 });
  assert.deepEqual(tally({}), { asked: 0, answered: 0, success: 0, failure: 0 });
});

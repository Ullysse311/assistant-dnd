import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capabilities, synergiesFor } from '../../shared/synergies.js';

const tobin = { id: 't', name: 'Tobin', sheet: { classes: [{ id: 'rogue', level: 4, subclass: 'thief' }], species: 'Halfling', ac: 16, hp: { max: 35 }, level: 4 } };
const massBaf = { id: 'm', name: 'Mass Baf’', sheet: { classes: [{ id: 'monk', level: 4, subclass: 'warrior-of-the-open-hand' }], species: 'Orc' } };
const saz = { id: 's', name: 'Saz', sheet: { classes: [{ id: 'druid', level: 4, subclass: 'circle-of-the-shepherd' }], species: 'Dwarf', spells: { prepared: [{ id: 'faerie-fire' }, { name: 'Healing Word' }] } } };

test('capacités déduites de la classe, de la sous-classe, de l’espèce et des sorts', () => {
  assert.deepEqual(capabilities(massBaf.sheet).sort(), ['advantage', 'control', 'darkvision', 'frontliner'].sort());
  const s = capabilities(saz.sheet);
  for (const k of ['healer', 'revive', 'advantage', 'darkvision', 'scout']) assert.ok(s.includes(k), k);
  assert.deepEqual(capabilities({}), []);
});
test('pour un roublard : qui permet la Sneak Attack, ce qui manque', () => {
  const r = synergiesFor(tobin, [tobin, massBaf, saz]);
  const front = r.list.find((x) => x.cap === 'frontliner');
  assert.deepEqual(front.allies, ['Mass Baf’']);
  assert.equal(front.relevant, true);
  assert.equal(r.list[0].relevant, true, 'les apports pertinents d’abord');
  assert.ok(r.list.find((x) => x.cap === 'darkvision').allies.includes('Saz'));
  assert.deepEqual(r.missing, []);
  assert.ok(synergiesFor(tobin, [massBaf]).missing.some((m) => m.cap === 'healer'));
});

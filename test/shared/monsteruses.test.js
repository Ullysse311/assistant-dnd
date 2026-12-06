// 2.3 « Combat des monstres complet » (M2) : lecture des blocs de stats (shared/monsteruses.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { monsterTracker, setLair, startTurn, resetTracker, concDc, legendaryCost, baseName, saveBonus, spellsIn } from '../../shared/monsteruses.js';
import { RULESETS } from '../../shared/rulesets.js';

const DATA = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'data');
const monsters = (id) => { const d = JSON.parse(fs.readFileSync(path.join(DATA, RULESETS[id].data, 'srd-monstres.json'), 'utf8')); return Array.isArray(d) ? d : d.items || Object.values(d); };
const byName = (id, n) => monsters(id).find((m) => m.n === n);

test('dragon rouge adulte (2024) : actions et résistances légendaires, repaire, Recharge, sort 1/jour', () => {
  const t = monsterTracker(byName('srd52', 'Adult Red Dragon'));
  assert.deepEqual(t.la, { base: 3, lairMax: 4, max: 3, left: 3 });
  assert.deepEqual(t.lr, { base: 3, lairMax: 4, max: 3, left: 3 });
  assert.equal(t.hasLair, true);
  assert.deepEqual(t.rech, [{ k: 'fire-breath', name: 'Fire Breath', min: 5, ready: true }]);
  assert.ok(t.uses.some((u) => u.name === 'Fireball' && u.max === 1));
  assert.ok(t.spells.includes('Scorching Ray'));
  assert.equal(t.con, 7, 'bonus de sauvegarde de Constitution lu dans le bloc');
  // dans son repaire dès l'ajout
  const l = monsterTracker(byName('srd52', 'Adult Red Dragon'), { lair: true });
  assert.equal(l.lair, true); assert.equal(l.la.max, 4); assert.equal(l.lr.left, 4);
});

test('liche (2024) : « 2/Day Each » donne un compteur par sort', () => {
  const t = monsterTracker(byName('srd52', 'Lich'));
  for (const [n, max] of [['Animate Dead', 2], ['Dimension Door', 2], ['Plane Shift', 2], ['Power Word Kill', 1]]) {
    assert.ok(t.uses.some((u) => u.name === n && u.max === max && u.left === max), n);
  }
  assert.equal(t.lr.base, 4); assert.equal(t.lr.lairMax, 5);
});

test('mage (SRD 5.1) : emplacements de sorts à l’ancienne, puces « * » comprises', () => {
  const t = monsterTracker(byName('srd51', 'Mage'));
  assert.deepEqual(t.uses.map((u) => [u.name, u.max]), [['slot:1', 4], ['slot:2', 3], ['slot:3', 3], ['slot:4', 3], ['slot:5', 1]]);
  assert.ok(t.spells.includes('cone of cold'));
  assert.equal(t.la, null); assert.equal(t.hasLair, false);
});

test('créature sans rien à suivre : null ; actions de repaire au rang 20 repérées dans le texte', () => {
  assert.equal(monsterTracker(byName('srd52', 'Goblin Warrior') || { n: 'Gobelin', tr: [], ac_: [['Scimitar', 'Melee Attack Roll: +4']] }), null);
  assert.equal(monsterTracker(null), null);
  const home = monsterTracker({ n: 'Dragon maison', d: 'Au rang 20 de l’initiative (en perdant les égalités), le dragon fait trembler la caverne.', tr: [], ac_: [] });
  assert.equal(home.lairActs, true); assert.equal(home.hasLair, true);
  assert.equal(monsterTracker({ n: 'Couatl', d: 'retains its lair actions, and Intelligence', tr: [], ac_: [] }), null, 'simple mention : pas d’actions de repaire');
  assert.equal(monsterTracker({ n: 'Wyrm', d: 'On initiative count 20 (losing initiative ties), the wyrm takes a lair action.', tr: [], ac_: [] }).lairActs, true);
});

test('setLair : les maximums suivent, ce qui reste garde l’écart', () => {
  const t = monsterTracker(byName('srd52', 'Adult Red Dragon'));
  t.la.left = 1;
  setLair(t, true); assert.equal(t.la.max, 4); assert.equal(t.la.left, 2);
  setLair(t, false); assert.equal(t.la.max, 3); assert.equal(t.la.left, 1);
  t.lr.left = 0; setLair(t, false); assert.equal(t.lr.left, 0);
  const mage = monsterTracker(byName('srd51', 'Mage'));
  setLair(mage, true); assert.equal(mage.lair, false, 'sans repaire, rien ne change');
});

test('startTurn : actions légendaires remises, Recharge relancée seulement si elle n’est pas prête', () => {
  const t = monsterTracker(byName('srd52', 'Adult Red Dragon'));
  t.la.left = 0;
  assert.deepEqual(startTurn(t, () => 1), [], 'souffle prêt : pas de jet');
  assert.equal(t.la.left, 3);
  t.rech[0].ready = false;
  assert.deepEqual(startTurn(t, () => 4), [{ k: 'fire-breath', name: 'Fire Breath', roll: 4, ready: false }]);
  assert.equal(t.rech[0].ready, false);
  assert.deepEqual(startTurn(t, () => 5), [{ k: 'fire-breath', name: 'Fire Breath', roll: 5, ready: true }]);
  assert.equal(t.rech[0].ready, true);
  assert.deepEqual(startTurn(null, () => 6), []);
});

test('resetTracker : nouveau jour (usages, recharges, résistances, concentration)', () => {
  const t = monsterTracker(byName('srd52', 'Lich'));
  t.uses[0].left = 0; t.lr.left = 1; t.la.left = 0; t.conc = { spell: 'Fly' };
  resetTracker(t);
  assert.equal(t.uses[0].left, t.uses[0].max); assert.equal(t.lr.left, t.lr.max); assert.equal(t.la.left, t.la.max);
});

test('concDc, legendaryCost, baseName, saveBonus, spellsIn', () => {
  assert.equal(concDc(4), 10); assert.equal(concDc(25), 12); assert.equal(concDc(90), 30); assert.equal(concDc('x'), 10);
  assert.equal(legendaryCost('Wing Attack (Costs 2 Actions)'), 2); assert.equal(legendaryCost('Pounce'), 1);
  assert.equal(baseName('Fire Breath (Recharge 5–6)'), 'Fire Breath');
  assert.equal(baseName('Legendary Resistance (3/Day, or 4/Day in Lair)'), 'Legendary Resistance');
  assert.equal(saveBonus({ sv: 'DEX +6, CON +13', ab: [10, 10, 29, 10, 10, 10] }, 'con'), 13);
  assert.equal(saveBonus({ ab: [10, 10, 14, 10, 10, 10] }, 'con'), 2);
  assert.deepEqual(spellsIn('At Will: Light, Mage Hand\n1/Day Each: Fireball (level 4 version), Fly'), ['Light', 'Mage Hand', 'Fireball', 'Fly']);
});

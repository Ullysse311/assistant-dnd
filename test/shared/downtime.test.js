// 2.4 (lot 3, J1) intermèdes : règles de fabrication des deux versions du SRD, coûts et gains d'une étape, outils.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dtRules, craftPlan, stepMoney, dtProgress, dtTitle, craftTools, knowsTool, knowsLanguage, cleanDtRules, SCROLL_COSTS } from '../../shared/downtime.js';

const equip = JSON.parse(readFileSync(new URL('../../web/data/srd-equipement.json', import.meta.url)));
const rec = (n) => equip.find((x) => x.n === n);

test('fabriquer : exemples du SRD 5.2.1 (10 po par jour, un aide) et du SRD 5.1 (5 po par jour, aides cumulés)', () => {
  const r24 = dtRules({}), r14 = dtRules({ ruleset: 'srd51' });
  assert.equal(r24.edition, '2024'); assert.equal(r14.edition, '2014');
  assert.deepEqual(craftPlan({ priceCp: 150000 }, r24), { needDays: 150, materialsCp: 75000 }); // Plate Armor : 750 po de matières
  assert.equal(craftPlan({ priceCp: 5000 }, r24).needDays, 5); // Heavy Crossbow : 5 jours
  assert.equal(craftPlan({ priceCp: 150000, helpers: 3 }, r24).needDays, 75, 'un seul aide en principe');
  assert.equal(craftPlan({ priceCp: 150000 }, r14).needDays, 300); // plate armor seul : 300 jours
  assert.equal(craftPlan({ priceCp: 150000, helpers: 2 }, r14).needDays, 100); // à trois : 100 jours
  assert.equal(craftPlan({ priceCp: 5 }, r24).needDays, 1, 'au moins un jour');
  assert.deepEqual(craftPlan({ recipe: 'potion' }, r24), { needDays: 1, materialsCp: 2500 });
  assert.deepEqual(craftPlan({ recipe: 'scroll', spellLevel: 3 }, r24), { needDays: 5, materialsCp: 15000 });
  assert.equal(SCROLL_COSTS.length, 10);
  assert.equal(r24.recipes, true); assert.equal(r14.recipes, false);
});

test('étape : coût et gain selon l’activité ; réglages du MJ bornés', () => {
  const r = dtRules({ downtime: { learnDays: 30, learnGpPerDay: 2, skilledCp: 300, craftGpPerDay: 0, bogus: 4, untrainedCp: 'x' } });
  assert.deepEqual(r.custom.sort(), ['craftGpPerDay', 'learnDays', 'learnGpPerDay', 'skilledCp']);
  assert.equal(r.craftGpPerDay, 1, 'borné'); assert.equal(r.untrainedCp, 20);
  assert.deepEqual(stepMoney({ activity: 'learn', ask: 10 }, r), { costCp: 2000, earnedCp: 0 });
  assert.deepEqual(stepMoney({ activity: 'work', skilled: true, ask: 4 }, r), { costCp: 0, earnedCp: 1200 });
  assert.deepEqual(stepMoney({ activity: 'work', ask: 4 }, r), { costCp: 0, earnedCp: 80 });
  assert.deepEqual(stepMoney({ activity: 'craft', materialsCp: 750, done: 0, ask: 1 }, r), { costCp: 750, earnedCp: 0 });
  assert.deepEqual(stepMoney({ activity: 'craft', materialsCp: 750, done: 1, ask: 1 }, r), { costCp: 0, earnedCp: 0 }, 'matières payées une fois');
  assert.deepEqual(stepMoney({ activity: 'rumors', ask: 3 }, r), { costCp: 300, earnedCp: 0 });
  assert.deepEqual(cleanDtRules([1, 2]), {});
  assert.deepEqual(dtProgress({ activity: 'craft', done: 1, need: 4 }), { done: 1, need: 4, left: 3, pct: 25 });
  assert.equal(dtProgress({ activity: 'work', done: 2 }).need, null);
});

test('titres dans les deux langues', () => {
  assert.equal(dtTitle({ activity: 'craft', item: { name: 'Épée longue', nameEn: 'Longsword' } }, 'fr'), 'Fabriquer : Épée longue');
  assert.equal(dtTitle({ activity: 'craft', item: { name: 'Épée longue', nameEn: 'Longsword' } }, 'en'), 'Craft: Longsword');
  assert.equal(dtTitle({ activity: 'learn', learn: { name: 'Elfique', nameEn: 'Elvish' } }, 'en'), 'Learn: Elvish');
  assert.equal(dtTitle({ activity: 'rumors', topic: 'La tour' }, 'fr'), 'Chercher des rumeurs : La tour');
  assert.equal(dtTitle({ activity: 'shop' }, 'en'), 'Shopping');
  assert.equal(dtTitle({ activity: 'other', text: 'Prier au temple' }, 'fr'), 'Prier au temple');
});

test('outils de fabrication (section « Tools » du SRD 5.2.1) et maîtrises de la fiche', () => {
  assert.deepEqual(craftTools(rec('Longsword')), ['smiths-tools']);
  assert.deepEqual(craftTools(rec('Longbow')), ['woodcarvers-tools']);
  assert.deepEqual(craftTools(rec('Pistol')), ['tinkers-tools'], 'pas le sculpteur sur bois');
  assert.deepEqual(craftTools(rec('Hide Armor')), ['leatherworkers-tools'], 'pas le forgeron');
  assert.deepEqual(craftTools(rec('Chain Mail')), ['smiths-tools']);
  assert.deepEqual(craftTools(rec('Case, Map or Scroll')), ['leatherworkers-tools']);
  assert.deepEqual(craftTools(rec('Poison, Basic')), ['poisoners-kit']);
  assert.deepEqual(craftTools(rec('Spell Scroll (Level 1)')), ['calligraphers-supplies']);
  assert.deepEqual(craftTools(rec('Club')), ['carpenters-tools', 'woodcarvers-tools']);
  assert.deepEqual(craftTools(rec('Potion of Healing')), ['herbalism-kit']);
  assert.deepEqual(craftTools(rec('Shield')), [], 'le MJ décide');
  const sheet = { tools: [{ id: 'smiths-tools', name: 'Outils de forgeron', prof: 1 }, { name: 'Kit d’herboriste', nameEn: 'Herbalism Kit', prof: 0 }], languages: ['Common', 'Elvish'] };
  assert.equal(knowsTool(sheet, 'smiths-tools'), true);
  assert.equal(knowsTool(sheet, 'herbalism-kit', ['Herbalism Kit']), false, 'sans maîtrise');
  assert.equal(knowsLanguage(sheet, ['Elfique', 'Elvish']), true);
  assert.equal(knowsLanguage(sheet, ['Nain', 'Dwarvish']), false);
});

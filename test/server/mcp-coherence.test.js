// Chantier J (2.0) : les copies côté connecteur des règles de l'appli restent identiques à celles du client
// (montants des registres, champs d'un registre, statistiques SRD selon le réglage du MJ du chantier E).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMoney, registerFields, hideMonsterSub, offersOf, explainParts } from '../../server/mcp/v2.js';
import { parseMoney as parseMoneyApp } from '../../web/src/views/_registres-logic.js';
import { fieldDefs, templateData, COLLECTION_TEMPLATES } from '../../web/src/views/_espace-logic.js';
import { explain } from '../../shared/rules/index.js';

test('montants : même lecture que l’appli', () => {
  for (const s of ['2 po', '2 pa', '1,5 po', '3 gp 4 sp', '1 po 5 pa', '12', '2 pp', '5 pc et 3 pa', 'beaucoup', '', '2 po trois', '0', '7 pe', '1.25 gp']) {
    assert.equal(parseMoney(s), parseMoneyApp(s), s);
  }
});

test('champs d’un registre : même champ principal, mêmes clés et types que l’appli', () => {
  for (const tpl of COLLECTION_TEMPLATES) {
    const col = { data: templateData(tpl.id) };
    const mine = registerFields(col), app = fieldDefs(col);
    assert.deepEqual(mine.map((f) => [f.key, f.type, !!f.main]), app.map((f) => [f.key, f.type, !!f.main]), tpl.id);
  }
  const legacy = { data: { fields: ['piece', 'proprietaire', 'etat'] } };
  assert.deepEqual(registerFields(legacy).map((f) => [f.key, f.type, !!f.main]), fieldDefs(legacy).map((f) => [f.key, f.type, !!f.main]).filter(([k]) => k !== 'odeurNiv'));
  assert.equal(registerFields({ data: {} })[0].key, 'nom');
});

test('statistiques cachées : le facteur de puissance disparaît de la ligne de recherche', () => {
  assert.equal(hideMonsterSub({ sub: 'FP 1/4 · humanoïde' }).sub, 'humanoïde');
  assert.equal(hideMonsterSub({ sub: 'CR 3 · beast' }).sub, 'beast');
});

test('propositions du moteur et détail des calculs', () => {
  const msgs = [{ t: 'info', m: 'x' }, { t: 'info', m: 'Rester à 1 PV ?', code: 'offer-relentless-endurance', offer: { action: 'feature', args: { id: 'relentless-endurance' } } }];
  assert.deepEqual(offersOf(msgs), [{ message: 'Rester à 1 PV ?', code: 'offer-relentless-endurance', action: 'feature', args: { id: 'relentless-endurance' } }]);
  const parts = [{ en: 'Orc', fr: 'Orc', value: 30, kind: 'base' }, { en: 'Unarmored Movement', fr: 'Déplacement sans armure', value: 10 }, { en: 'Granted by the GM', fr: 'Accordé par le MJ', value: 20 }];
  assert.equal(explainParts(parts, 'fr', 'ft'), explain(parts, 'fr', 'ft'));
  assert.equal(explainParts(parts, 'en', 'ft'), '30 (Orc) + 10 (Unarmored Movement) + 20 (Granted by the GM) = 60 ft');
});

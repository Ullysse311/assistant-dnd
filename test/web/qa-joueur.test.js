// Corrections du test joueur 2.0 (QA J-*) : logique pure, sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { missingWeights, plainName, srdUnitWeight, srdItemArgs } from '../../web/src/views/_g1-logic.js';

const equip = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-equipement.json', import.meta.url), 'utf8'));
const index = new Map();
for (const r of equip) for (const k of [r.n, r.fr]) if (k && !index.has(plainName(k))) index.set(plainName(k), r);

test('J-02 : objets 1.x sans poids estimés au poids du SRD, munitions à la pièce, le reste compté « sans poids »', () => {
  const inv = [
    { id: 'a', name: 'Corde de chanvre', nameEn: 'Rope', qty: 1 },
    { id: 'b', name: 'Flèches', nameEn: 'Arrows', qty: 20 },
    { id: 'c', name: 'Rations', nameEn: 'Rations', qty: 9 },
    { id: 'd', name: 'Pain de Mass Baf', qty: 3 },
    { id: 'e', name: 'Épée maison', qty: 1, weight: 3 },
  ];
  const m = missingWeights(inv, index);
  assert.deepEqual(m.fill.map((x) => [x.id, x.weight]), [['a', 5], ['b', 0.05], ['c', 2]]);
  assert.equal(m.extra, 5 + 1 + 18);
  assert.equal(m.unknown, 1, 'le pain maison n’a pas de poids connu');
  assert.equal(missingWeights(inv, null).unknown, 4, 'index pas encore chargé : rien n’est inventé');
  assert.equal(srdUnitWeight(equip.find((r) => r.id === 'arrows')), 0.05);
  assert.equal(srdItemArgs(equip.find((r) => r.id === 'arrows'), 'equip', 'fr').weight, 0.05, 'ajout du SRD : poids d’une flèche');
});

test('J-03 : vitesse importée au-dessus de celle de l’espèce → vitesse du SRD + bonus sourcé (Mass Baf’ : 30 + 10 + 20 = 60 ft)', async () => {
  const { migrateTobin } = await import('../../shared/rules/tobin.js');
  const { derive } = await import('../../shared/rules/index.js');
  const d = JSON.parse(fs.readFileSync(new URL('../fixtures/massbaf-hq.json', import.meta.url), 'utf8')).docs;
  const s = migrateTobin(d['tobin/etat'], d['tobin/fiche'], d['tobin/inventaire'], { app: 'Mass Baf HQ' });
  assert.equal(s.speed, 30);
  const v = derive(s);
  assert.equal(v.speed, 60);
  assert.deepEqual(v.breakdown.speed.map((x) => [x.en, x.value]), [['Orc', 30], ['Unarmored Movement', 10], ['Vitesse saisie dans Mass Baf HQ', 20]]);
  const t = JSON.parse(fs.readFileSync(new URL('../fixtures/tobinhq-backup.json', import.meta.url), 'utf8')).docs;
  const tob = migrateTobin(t['tobin/etat'], t['tobin/fiche'], t['tobin/inventaire'], { app: 'Tobin HQ' });
  assert.equal(derive(tob).speed, 30); assert.equal(tob.bonuses.length, 0, 'Tobin (halfelin à 30 ft) : rien ne change');
});

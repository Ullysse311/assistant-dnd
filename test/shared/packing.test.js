// 2.4 (lot 3, J2) préparer l'expédition : besoins du groupe selon la durée et le nombre d'inscrits, promesses, manques.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PACK_BASE, PACK_LIMITS, packingOf, packingStarted, packNeeds, bagCount, prefill, packStatus, packMissing, missingText, cleanPledge } from '../../shared/packing.js';

const party = [{ userId: 'u1', characterId: 'c1' }, { userId: 'u2', characterId: 'c2' }, { userId: 'u3', characterId: 'c3' }];
const need = (list, id) => list.find((x) => x.id === id)?.need;

test('valeurs par défaut et bornes de data.packing', () => {
  assert.deepEqual(packingOf({}), { days: 1, off: [], custom: [], pledges: {} });
  assert.equal(packingOf({ packing: { days: 500 } }).days, PACK_LIMITS.days);
  assert.equal(packingOf({ packing: { days: -3 } }).days, 1);
  assert.deepEqual(packingOf({ packing: { off: ['rope', 'inconnu'] } }).off, ['rope']);
  const c = packingOf({ packing: { custom: [{ label: '  Pied-de-biche ' }, { label: '' }, { label: 'Antidote', need: 1000 }] } }).custom;
  assert.deepEqual(c.map((x) => [x.label, x.need]), [['Pied-de-biche', 1], ['Antidote', PACK_LIMITS.need]]);
  assert.match(c[0].id, /^c-pied-de-biche$/);
  assert.equal(packingOf({ packing: { pledges: [] } }).pledges.constructor, Object, 'pledges toujours un objet');
  assert.equal(packingStarted({}), false);
  assert.equal(packingStarted({ packing: { pledges: {} } }), false);
  assert.equal(packingStarted({ packing: { days: 2 } }), true);
  assert.equal(packingStarted({ packing: { pledges: { c1: { items: { rope: 1 } } } } }), true);
});

test('besoins : une ration par personne et par jour, une outre et une potion par personne, le reste pour le groupe', () => {
  const n = packNeeds({ packing: { days: 3 } }, 4);
  assert.deepEqual(n.map((x) => x.id), PACK_BASE.map((b) => b.id));
  assert.deepEqual([need(n, 'rations'), need(n, 'water'), need(n, 'light'), need(n, 'healing'), need(n, 'healerkit'), need(n, 'rope')], [12, 4, 2, 4, 1, 1]);
  assert.equal(n[0].label.en, 'Rations');
  const m = packNeeds({ packing: { off: ['rope', 'healing'], custom: [{ id: 'c-antidote', label: 'Antidote', need: 2 }] } }, 0);
  assert.equal(need(m, 'rope'), undefined); assert.equal(need(m, 'rations'), 1, 'au moins une personne');
  assert.deepEqual(m.at(-1), { id: 'c-antidote', label: { fr: 'Antidote', en: 'Antidote' }, need: 2, custom: true });
});

test('sac : noms français ou anglais, quantités ; préremplissage plafonné au besoin', () => {
  const inv = [{ name: 'Rations (1 jour)', qty: 10 }, { name: 'Torche', qty: 3 }, { name: 'Corde', nameEn: 'Rope' }, { name: 'Potion de guérison', qty: 2 }, { name: 'Épée longue', qty: 1 }];
  assert.equal(bagCount(inv, 'rations'), 10);
  assert.equal(bagCount(inv, 'light'), 3);
  assert.equal(bagCount(inv, 'rope'), 1, 'qty absente = 1');
  assert.equal(bagCount(inv, 'water'), 0);
  assert.equal(bagCount(null, 'rope'), 0);
  assert.equal(bagCount([{ name: 'Healer’s Kit', qty: 1 }], 'healerkit'), 1, 'apostrophe typographique');
  const pre = prefill(inv, packNeeds({ packing: { days: 2 } }, 3));
  assert.deepEqual(pre, { rations: 6, light: 2, rope: 1, healing: 2 });
});

test('état de la liste : seules les promesses des inscrits comptent, ce qui manque, texte court', () => {
  const data = { packing: { days: 2, pledges: {
    c1: { userId: 'u1', items: { rations: 4, light: 2, rope: 1 } },
    c2: { userId: 'u2', items: { rations: 1, healing: 3 } },
    c9: { userId: 'u9', items: { rations: 50, water: 9 } }, // désinscrit
  } } };
  const st = packStatus(data, party);
  const row = (id) => st.find((x) => x.id === id);
  assert.deepEqual([row('rations').need, row('rations').have, row('rations').missing], [6, 5, 1]);
  assert.deepEqual(row('rations').who, [{ characterId: 'c1', qty: 4 }, { characterId: 'c2', qty: 1 }]);
  assert.equal(row('water').missing, 3, 'c9 ne compte pas');
  assert.equal(row('healing').missing, 0);
  const miss = packMissing(data, party);
  assert.deepEqual(miss.map((m) => [m.id, m.n]), [['rations', 1], ['water', 3], ['healerkit', 1]]);
  assert.equal(missingText(miss, 'fr'), 'Rations, Outres d’eau ×3, Trousse de soins');
  assert.equal(missingText(miss, 'en'), 'Rations, Waterskins ×3, Healer’s Kit');
  assert.equal(missingText([], 'fr'), '');
  assert.equal(packStatus(data, [{ userId: 'u1' }]).find((x) => x.id === 'rations').need, 2, 'inscription sans personnage ignorée');
});

test('promesse reçue : besoins connus seulement, entiers positifs, plafond', () => {
  const needs = packNeeds({ packing: { custom: [{ id: 'c-antidote', label: 'Antidote' }] } }, 2);
  assert.deepEqual(cleanPledge({ rations: '3', rope: 0, water: -2, magie: 4, 'c-antidote': 1.7, light: 5000 }, needs), { rations: 3, 'c-antidote': 1, light: PACK_LIMITS.qty });
  assert.deepEqual(cleanPledge(null, needs), {});
  assert.deepEqual(cleanPledge([1, 2], needs), {});
});

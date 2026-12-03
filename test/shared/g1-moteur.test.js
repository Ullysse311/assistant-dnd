/* Chantier G1 : corrections et ajouts du moteur pour la fiche (résistance d'espèce du Drakéide et du Tieffelin,
   effets déclarés d'un objet modifiés par itemUpdate, objets v2 de bout en bout, accords des messages B-24). */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';

const mk = (o) => R.newSheet({ name: 'T', ...o });
const codes = (r) => r.msgs.map((m) => m.code);

test('Drakéide (SRD 5.2.1 p. 84) et Tieffelin (p. 86, Fiendish Legacies) : résistance du type choisi à la création', () => {
  const red = mk({ species: 'dragonborn', class: 'fighter', level: 3, hp: 30, build: { origin: { ancestry: 'red' } } });
  let r = R.apply(red, 'damage', { amount: 10, type: 'fire' });
  assert.equal(r.sheet.hp.current, 25, 'feu : moitié des dégâts');
  assert.ok(codes(r).includes('species-resistance'));
  assert.match(r.msgs.find((m) => m.code === 'species-resistance').m, /Drakéide/);
  r = R.apply(red, 'damage', { amount: 10, type: 'cold' });
  assert.equal(r.sheet.hp.current, 20, 'froid : dégâts entiers');
  const inf = mk({ species: 'tiefling', class: 'warlock', level: 3, hp: 30, build: { origin: { legacy: 'infernal' } } });
  assert.equal(R.apply(inf, 'damage', { amount: 9, type: 'fire' }, { lang: 'en' }).sheet.hp.current, 26);
  assert.match(R.apply(inf, 'damage', { amount: 9, type: 'fire' }, { lang: 'en' }).msgs.find((m) => m.code === 'species-resistance').m, /Tiefling Resistance to Fire/);
  const cht = mk({ species: 'tiefling', class: 'warlock', level: 3, hp: 30, build: { origin: { legacy: 'chthonic' } } });
  assert.equal(R.apply(cht, 'damage', { amount: 9, reason: 'nécrotique' }).sheet.hp.current, 26, 'le type peut venir de la raison');
  // sans choix d'origine enregistré : on ne devine pas
  assert.equal(R.apply(mk({ species: 'dragonborn', class: 'fighter', level: 3, hp: 30 }), 'damage', { amount: 10, type: 'fire' }).sheet.hp.current, 20);
  // Pétrifié et résistance d'espèce ne se cumulent pas (une seule moitié)
  const pet = R.apply(red, 'condition', { id: 'petrified', on: true }).sheet;
  assert.equal(R.apply(pet, 'damage', { amount: 10, type: 'fire' }).sheet.hp.current, 25);
});

test('itemUpdate : les effets déclarés de l’objet sont remplacés ; ceux du MJ restent', () => {
  let s = mk({ class: 'rogue', level: 3 });
  s = R.apply(s, 'itemAdd', { id: 'c1', name: 'Cape', cat: 'magic', attunement: true, bonuses: [{ target: 'ac', value: 1 }, { target: 'saves', value: 1 }] }).sheet;
  s = R.apply(s, 'bonus', { target: 'speed', value: 10, itemId: 'c1', label: 'Bénédiction' }, { gm: true }).sheet;
  assert.equal(s.bonuses.length, 3);
  const r = R.apply(s, 'itemUpdate', { id: 'c1', fields: { name: 'Cape de protection', bonuses: [{ id: 'keep', target: 'ac', value: 2, label: 'Cape', requires: { attuned: true } }] } });
  const bs = r.sheet.bonuses;
  assert.deepEqual(bs.filter((b) => b.source === 'item').map((b) => [b.id, b.target, b.value, b.requires]), [['keep', 'ac', 2, { attuned: true }]]);
  assert.ok(bs.some((b) => b.source === 'gm' && b.target === 'speed'), 'le bonus du MJ lié à l’objet est gardé');
  // sans « bonuses » dans la modification : rien ne change
  assert.equal(R.apply(r.sheet, 'itemUpdate', { id: 'c1', fields: { note: 'x' } }).sheet.bonuses.length, 2);
  // CA : le bonus « harmonisé » ne compte qu'une fois l'objet harmonisé
  const ac0 = R.derive(r.sheet).ac;
  assert.equal(R.derive(R.apply(r.sheet, 'attune', { id: 'c1' }).sheet).ac, ac0 + 2);
});

test('objets v2 de bout en bout : armure et bouclier maison équipés (CA et détail), arme du sac, charges au repos long', () => {
  let s = mk({ class: 'fighter', level: 1, abilities: { str: 15, dex: 14 } });
  const add = (a) => { const r = R.apply(s, 'itemAdd', a); s = r.sheet; return r; };
  add({ id: 'a1', name: 'Cuir de wyverne', cat: 'armor', armor: { type: 'medium', base: 13, maxDex: 3 }, equipped: true });
  add({ id: 'a2', name: 'Pavois', cat: 'armor', armor: { type: 'shield', base: 2, magic: 1 }, equipped: true });
  let d = R.derive(s);
  assert.equal(d.ac, 13 + 2 + 2 + 1, 'base 13 + Dex 2 (max 3) + bouclier 2 + magie 1');
  assert.deepEqual(d.breakdown.ac.map((p) => p.fr), ['Cuir de wyverne', 'Dextérité', 'Pavois', 'Bonus magique du bouclier']);
  // une seconde armure équipée retire la première (une seule armure à la fois)
  add({ id: 'a3', name: 'Cotte de mailles', cat: 'armor' });
  const r = R.apply(s, 'itemEquip', { id: 'a3' });
  assert.ok(codes(r).includes('item-unequipped'));
  assert.match(r.msgs.find((m) => m.code === 'item-unequipped').m, /^Retiré : /, 'B-24 : plus de « retiré(e) »');
  s = r.sheet;
  assert.equal(R.derive(s).ac, 16 + 3);
  // arme maison : attaque seulement équipée
  add({ id: 'w1', name: 'Hache runique', cat: 'weapon', weapon: { die: '1d10', dmgType: 'slashing', category: 'martial', kind: 'melee', magic: 1 } });
  assert.ok(!R.derive(s).attacks.some((x) => x.itemId === 'w1'));
  s = R.apply(s, 'itemEquip', { id: 'w1' }).sheet;
  d = R.derive(s);
  const atk = d.attacks.find((x) => x.itemId === 'w1');
  assert.deepEqual([atk.hit, atk.dmg], [2 + 2 + 1, '1d10+3']);
  // charges déclarées « au repos long »
  add({ id: 'b1', name: 'Baguette', cat: 'magic', charges: { max: 7, reset: 'long' } });
  s = R.apply(s, 'itemCharges', { id: 'b1', op: 'use', n: 7 }).sheet;
  assert.throws(() => R.apply(s, 'itemCharges', { id: 'b1', op: 'use' }), (e) => e.code === 'charges-empty' && /plus aucune charge/.test(e.message));
  assert.throws(() => R.apply(s, 'itemCharges', { id: 'b1', op: 'use' }, { lang: 'en' }), (e) => /has no charges left/.test(e.message));
  s = R.apply(s, 'longRest', {}).sheet;
  assert.equal(s.inventory.find((x) => x.id === 'b1').charges.value, 7);
});

test('B-24 : accords sans « (s) » dans les messages du moteur', () => {
  const s = mk({ class: 'fighter', level: 2, hp: 20 });
  const t = R.apply(R.apply(s, 'tempHp', { amount: 1 }).sheet, 'damage', { amount: 3 });
  assert.match(t.msgs.find((m) => m.code === 'temp-absorbed').m, /^1 absorbé par/);
  const t2 = R.apply(R.apply(s, 'tempHp', { amount: 5 }).sheet, 'damage', { amount: 3 });
  assert.match(t2.msgs.find((m) => m.code === 'temp-absorbed').m, /^3 absorbés par/);
  let w = R.apply(mk({ class: 'rogue' }), 'itemAdd', { id: 'd', name: 'Dague', qty: 2, cat: 'weapon' }).sheet;
  const th = R.apply(w, 'throwWeapon', { id: 'd', n: 2 });
  assert.equal(th.q, 'Lancer : 2 × Dague');
  assert.ok(!/\(s\)/.test(JSON.stringify(th)));
  w = th.sheet;
  const hurt = R.apply(s, 'damage', { amount: 10 }).sheet;
  const one = R.apply(hurt, 'spendHitDice', { count: 1 }).sheet;
  assert.throws(() => R.apply(one, 'spendHitDice', { count: 2 }), (e) => e.message === 'Seulement 1 dé de vie d10 disponible.');
  assert.throws(() => R.apply(one, 'spendHitDice', { count: 2 }, { lang: 'en' }), (e) => e.message === 'Only 1 d10 Hit Point Die left.');
  const none = R.apply(one, 'spendHitDice', { count: 1 }).sheet;
  assert.throws(() => R.apply(none, 'spendHitDice', { count: 1 }), (e) => e.message === 'Plus aucun dé de vie d10 disponible.');
});

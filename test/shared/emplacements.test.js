/* 3.1 (lot 5, chantier fiche-sac-sorts, JO1) : emplacements d'équipement du moteur (shared/rules/emplacements.js) et
   itemEquip avec emplacement : un seul objet à la fois aux emplacements exclusifs, emplacement refusé, choix gardé. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { emplacementNaturel, emplacementsPossibles, placement, aRetirer, SLOT_IDS, EMPLACEMENTS } from '../../shared/rules/emplacements.js';

const mk = (o) => R.newSheet({ name: 'T', ...o });
const codes = (r) => r.msgs.map((m) => m.code);
const it = (o) => ({ id: 'x', name: '', nameEn: '', qty: 1, cat: 'magic', ...o });

test('emplacement calculé : armure, bouclier, arme, objets merveilleux d’après leur nom (FR ou EN)', () => {
  assert.equal(emplacementNaturel(it({ armor: { type: 'light', base: 11 } })), 'body');
  assert.equal(emplacementNaturel(it({ armor: { type: 'shield', base: 2 } })), 'off');
  assert.equal(emplacementNaturel(it({ weapon: { die: '1d8' } })), 'main');
  const cas = { 'Boots of Elvenkind': 'feet', 'Bottes de vitesse': 'feet', 'Gauntlets of Ogre Power': 'hands', 'Bracers of Defense': 'wrists',
    'Cloak of Protection': 'shoulders', 'Cape du saltimbanque': 'shoulders', 'Helm of Brilliance': 'head', 'Chapeau de déguisement': 'head',
    'Amulet of Health': 'neck', 'Périapte de santé': 'neck', 'Belt of Giant Strength': 'waist', 'Ceinture de force de géant': 'waist',
    'Ring of Protection': 'ring', 'Anneau de nage': 'ring', 'Bague de feu': 'ring' };
  for (const [n, slot] of Object.entries(cas)) assert.equal(emplacementNaturel(it({ name: n })), slot, n);
  assert.equal(emplacementNaturel(it({ name: 'Baguette des secrets', rarity: 'uncommon' })), 'other', 'objet magique tenu : « autre »');
  assert.equal(emplacementNaturel({ id: 'c', name: 'Corde de chanvre', qty: 1, cat: 'gear' }), null, 'une corde ne se porte pas');
  assert.deepEqual(emplacementsPossibles(it({ weapon: { die: '1d6', props: ['light'] } })), ['main', 'off']);
  assert.deepEqual(emplacementsPossibles(it({ weapon: { die: '2d6', props: ['two-handed', 'heavy'] } })), ['main'], 'arme à deux mains');
  assert.equal(emplacementsPossibles(it({ name: 'Pierre porte-bonheur' }))[0], 'other');
  assert.equal(SLOT_IDS.length, EMPLACEMENTS.length);
  for (const e of EMPLACEMENTS) assert.ok(e.en && e.fr, e.id);
});

test('placement : armes en main directrice puis dans l’autre main, bouclier dans l’autre main', () => {
  const inv = [
    { id: 'w1', name: 'Rapière', qty: 1, equipped: true, weapon: { die: '1d8', props: ['finesse'] } },
    { id: 'w2', name: 'Dague', qty: 1, equipped: true, weapon: { die: '1d4', props: ['light'] } },
    { id: 'b', name: 'Bottes elfiques', nameEn: 'Boots of Elvenkind', qty: 1, equipped: true, cat: 'magic' },
    { id: 'n', name: 'Bottes', qty: 0, equipped: true, cat: 'magic' },
  ];
  const p = placement(inv);
  assert.deepEqual(p.main.map((x) => x.id), ['w1']);
  assert.deepEqual(p.off.map((x) => x.id), ['w2']);
  assert.deepEqual(p.feet.map((x) => x.id), ['b'], 'sans exemplaire : pas porté');
  const p2 = placement([...inv, { id: 's', name: 'Bouclier', qty: 1, equipped: true, armor: { type: 'shield', base: 2 } }]);
  assert.deepEqual(p2.off.map((x) => x.id), ['s']);
  assert.deepEqual(p2.main.map((x) => x.id), ['w1', 'w2']);
  assert.deepEqual(aRetirer(inv, it({ id: 'b2', name: 'Bottes de vitesse' }), 'feet').map((x) => x.id), ['b']);
  assert.deepEqual(aRetirer(inv, it({ id: 'r', name: 'Anneau' }), 'ring'), [], 'anneaux : pas de limite');
});

test('itemEquip : un seul objet à la fois aux emplacements exclusifs (bottes, cape…), message du moteur, CA recalculée', () => {
  let s = mk({ class: 'fighter', level: 3, abilities: { str: 14, dex: 14 } });
  s = R.apply(s, 'itemAdd', { id: 'b1', name: 'Bottes elfiques', nameEn: 'Boots of Elvenkind', cat: 'magic', rarity: 'uncommon' }).sheet;
  s = R.apply(s, 'itemAdd', { id: 'b2', name: 'Bottes de vitesse', nameEn: 'Boots of Speed', cat: 'magic', rarity: 'rare' }).sheet;
  s = R.apply(s, 'itemAdd', { id: 'r1', name: 'Anneau de nage', cat: 'magic' }).sheet;
  s = R.apply(s, 'itemAdd', { id: 'r2', name: 'Anneau de saut', cat: 'magic' }).sheet;
  s = R.apply(s, 'itemEquip', { id: 'b1' }).sheet;
  let r = R.apply(s, 'itemEquip', { id: 'b2', on: true });
  assert.ok(codes(r).includes('item-unequipped'));
  assert.deepEqual(r.sheet.inventory.filter((x) => x.equipped).map((x) => x.id), ['b2']);
  s = R.apply(r.sheet, 'itemEquip', { id: 'r1' }).sheet;
  r = R.apply(s, 'itemEquip', { id: 'r2' });
  assert.ok(!codes(r).includes('item-unequipped'), 'deux anneaux : rien retiré');
  assert.deepEqual(r.sheet.inventory.filter((x) => x.equipped).map((x) => x.id).sort(), ['b2', 'r1', 'r2']);
  const en = R.apply(R.apply(s, 'itemEquip', { id: 'b1' }, { lang: 'en' }).sheet, 'itemEquip', { id: 'b2' }, { lang: 'en' });
  assert.match(en.msgs.find((m) => m.code === 'item-unequipped').m, /only one item at a time \(feet\)/);
});

test('itemEquip avec emplacement : refusé s’il ne convient pas, gardé pour un objet au nom libre, arme dans l’autre main', () => {
  let s = mk({ class: 'rogue', level: 2 });
  s = R.apply(s, 'itemAdd', { id: 'a', name: 'Cuir clouté', nameEn: 'Studded Leather Armor', cat: 'armor' }).sheet;
  s = R.apply(s, 'itemAdd', { id: 'p', name: 'Pierre porte-bonheur', cat: 'magic' }).sheet;
  s = R.apply(s, 'itemAdd', { id: 'd', name: 'Dague', nameEn: 'Dagger', cat: 'weapon' }).sheet;
  assert.throws(() => R.apply(s, 'itemEquip', { id: 'a', slot: 'head' }), (e) => e.code === 'slot-invalid');
  assert.throws(() => R.apply(s, 'itemEquip', { id: 'a', slot: 'nulle-part' }), (e) => e.code === 'slot-invalid');
  let r = R.apply(s, 'itemEquip', { id: 'p', slot: 'neck' });
  assert.equal(r.sheet.inventory.find((x) => x.id === 'p').slot, 'neck', 'choix du joueur gardé');
  assert.deepEqual(placement(r.sheet.inventory).neck.map((x) => x.id), ['p']);
  // la fiche normalisée garde l'emplacement (objets v2) ; l'emplacement naturel n'est pas écrit
  const again = R.apply(r.sheet, 'itemUpdate', { id: 'p', note: 'trouvée à Brume' }).sheet;
  assert.equal(again.inventory.find((x) => x.id === 'p').slot, 'neck');
  r = R.apply(s, 'itemEquip', { id: 'a', slot: 'body' });
  assert.equal(r.sheet.inventory.find((x) => x.id === 'a').slot, undefined);
  r = R.apply(s, 'itemEquip', { id: 'd', slot: 'off' });
  assert.equal(r.sheet.inventory.find((x) => x.id === 'd').slot, 'off');
  assert.deepEqual(placement(r.sheet.inventory).off.map((x) => x.id), ['d']);
});

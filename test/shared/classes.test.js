/* Tables des 12 classes (SRD 5.2.1, VF AideDD) : emplacements, ressources, multiclassage. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { SRD } from './fixtures/tobin.js';

const LEVELS = [1, 2, 3, 5, 9, 11, 17, 20];
// Tables attendues, recopiées des tables de classe (aidedd.org/regles-24 et SRD 5.2.1), pas calculées.
const FULL = { 1: [2], 2: [3], 3: [4, 2], 5: [4, 3, 2], 9: [4, 3, 3, 3, 1], 11: [4, 3, 3, 3, 2, 1], 17: [4, 3, 3, 3, 2, 1, 1, 1, 1], 20: [4, 3, 3, 3, 3, 2, 2, 1, 1] };
const HALF = { 1: [2], 2: [2], 3: [3], 5: [4, 2], 9: [4, 3, 2], 11: [4, 3, 3], 17: [4, 3, 3, 3, 1], 20: [4, 3, 3, 3, 2] };
const PACT = { 1: [1, 1], 2: [2, 1], 3: [2, 2], 5: [2, 3], 9: [2, 5], 11: [3, 5], 17: [4, 5], 20: [4, 5] };
const sheetOf = (id, level, extra = {}) => R.newSheet({ name: id, classes: [{ id, level, subclass: extra.subclass }], abilities: extra.abilities });
const slotsOf = (s) => R.derive(s).slots.map((x) => x.max);

function checkClass(id, table, pact = null) {
  for (const l of LEVELS) {
    assert.deepEqual(R.classSlots(id, l), table ? table[l] : [], `${id} ${l} (table)`);
    const s = sheetOf(id, l);
    assert.deepEqual(slotsOf(s), table ? table[l] : [], `${id} ${l} (fiche)`);
    assert.deepEqual(Object.values(s.slots).map((x) => x.max), table ? table[l] : [], `${id} ${l} (stocké)`);
    const d = R.derive(s);
    if (pact) assert.deepEqual([d.pact.max, d.pact.level], pact[l], `${id} ${l} (pacte)`);
    else assert.equal(d.pact.max, 0, `${id} ${l} sans pacte`);
  }
}

test('Barbare : aucun emplacement aux niveaux 1, 2, 3, 5, 9, 11, 17, 20', () => checkClass('barbarian', null));
test('Barde : lanceur complet (Charisme)', () => { checkClass('bard', FULL); assert.equal(R.spellAbility({ id: 'bard' }), 'cha'); });
test('Clerc : lanceur complet (Sagesse)', () => { checkClass('cleric', FULL); assert.equal(R.spellAbility({ id: 'cleric' }), 'wis'); });
test('Druide : lanceur complet (Sagesse)', () => { checkClass('druid', FULL); assert.equal(R.spellAbility({ id: 'druid' }), 'wis'); });
test('Guerrier : aucun emplacement (Champion) ; sous-classe déclarée « tiers de lanceur »', () => {
  checkClass('fighter', null);
  const ek = { 3: [2], 4: [3], 7: [4, 2], 10: [4, 3], 13: [4, 3, 2], 16: [4, 3, 3], 19: [4, 3, 3, 1], 20: [4, 3, 3, 1] };
  for (const [l, v] of Object.entries(ek)) assert.deepEqual(R.classSlots('fighter', Number(l), 'perso', 'third'), v, `tiers ${l}`);
  assert.deepEqual(R.classSlots('fighter', 2, 'perso', 'third'), []);
});
test('Moine : aucun emplacement', () => checkClass('monk', null));
test('Paladin : demi-lanceur 2024 (emplacements dès le niveau 1, Charisme)', () => { checkClass('paladin', HALF); assert.equal(R.spellAbility({ id: 'paladin' }), 'cha'); });
test('Rôdeur : demi-lanceur 2024 (emplacements dès le niveau 1, Sagesse)', () => { checkClass('ranger', HALF); assert.equal(R.spellAbility({ id: 'ranger' }), 'wis'); });
test('Roublard : aucun emplacement (Voleur)', () => checkClass('rogue', null));
test('Ensorceleur : lanceur complet (Charisme)', () => { checkClass('sorcerer', FULL); assert.equal(R.spellAbility({ id: 'sorcerer' }), 'cha'); });
test('Occultiste : magie de pacte seulement (Charisme)', () => { checkClass('warlock', null, PACT); assert.equal(R.spellAbility({ id: 'warlock' }), 'cha'); });
test('Magicien : lanceur complet (Intelligence)', () => { checkClass('wizard', FULL); assert.equal(R.spellAbility({ id: 'wizard' }), 'int'); });

test('magie de pacte : table complète niveaux 1-20 (AideDD)', () => {
  const t = [null, [1, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [2, 4], [2, 4], [2, 5], [2, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [4, 5], [4, 5], [4, 5], [4, 5]];
  for (let l = 1; l <= 20; l++) { const p = R.pactSlots(l); assert.deepEqual([p.count, p.level], t[l], `niveau ${l}`); }
});

test('ressources : maxima par niveau = colonnes du SRD (Rage, Conduit divin, Forme sauvage, Second souffle, crédo, sorcellerie, Ennemi juré)', () => {
  const cols = [['barbarian', 'rage', 'rage_count'], ['cleric', 'channel-divinity', 'channel_divinity_charges'], ['paladin', 'channel-divinity-paladin', 'channel_divinity_charges'],
    ['druid', 'wild-shape', 'wild_shape_uses'], ['fighter', 'second-wind', 'second_wind_uses'], ['monk', 'focus', 'focus_points'],
    ['sorcerer', 'sorcery-points', 'sorcery_points'], ['ranger', 'favored-enemy', 'favored_enemies']];
  for (const [cls, rid, col] of cols) {
    const srd = SRD.classes.find((c) => c.id === cls);
    for (let l = 1; l <= 20; l++) {
      const res = R.characterResources({ classes: [{ id: cls, level: l }], level: l }).find((r) => r.id === rid);
      assert.equal(res ? res.max : 0, srd.lv[String(l)].cs[col], `${cls} ${rid} niveau ${l}`);
    }
  }
});

test('valeurs de classe = SRD : dégâts de Rage, bottes d’arme, arts martiaux, déplacement sans armure, dé bardique, manifestations', () => {
  const cols = [['barbarian', 'rageDamage', 'rage_damage_bonus'], ['barbarian', 'weaponMastery', 'weapon_mastery'], ['fighter', 'weaponMastery', 'weapon_mastery'],
    ['monk', 'martialArts', 'martial_arts_die'], ['monk', 'unarmoredMovement', 'unarmored_movement_bonus'], ['bard', 'inspirationDie', 'bardic_inspiration_die'],
    ['warlock', 'invocations', 'eldritch_invocations']];
  for (const [cls, k, col] of cols) {
    const srd = SRD.classes.find((c) => c.id === cls);
    for (let l = 1; l <= 20; l++) assert.equal(R.classStats(cls, l)[k] || 0, srd.lv[String(l)].cs[col], `${cls} ${k} niveau ${l}`);
  }
});

test('dés de vie, bonus de maîtrise et noms FR = SRD et VF 2024', () => {
  for (const c of SRD.classes) {
    assert.equal(R.CLASSES[c.id].hd, c.hd, c.id);
    assert.equal(R.CLASSES[c.id].fr, c.fr, c.id);
    for (let l = 1; l <= 20; l++) assert.equal(R.profBonus(l), c.lv[String(l)].pb);
  }
  assert.equal(R.getClass('Occultiste').id, 'warlock');
  assert.equal(R.getClass('rôdeur').id, 'ranger');
  assert.equal(R.subclassId('monk', 'Credo de la Paume'), 'warrior-of-the-open-hand');
  assert.equal(R.subclassId('rogue', 'Thief'), 'thief');
  assert.equal(R.getSpecies('Halfelin').id, 'halfling');
});

test('sauvegardes maîtrisées (2024) et PV fixes par niveau', () => {
  const saves = { barbarian: 'con,str', bard: 'cha,dex', cleric: 'cha,wis', druid: 'int,wis', fighter: 'con,str', monk: 'dex,str', paladin: 'cha,wis', ranger: 'dex,str', rogue: 'dex,int', sorcerer: 'cha,con', warlock: 'cha,wis', wizard: 'int,wis' };
  const fixed = { barbarian: 7, fighter: 6, paladin: 6, ranger: 6, bard: 5, cleric: 5, druid: 5, monk: 5, rogue: 5, warlock: 5, sorcerer: 4, wizard: 4 };
  for (const id of R.CLASS_IDS) {
    assert.equal([...R.CLASSES[id].saves].sort().join(), saves[id], id);
    assert.equal(R.fixedHp(id, 0), fixed[id], id);
  }
  assert.equal(R.fixedHp('wizard', -5), 1, 'minimum 1 PV par niveau');
});

test('récupération des ressources : Rage 1 au repos court, Fougue au repos court, Inflexible au long, Inspiration bardique courte dès le niveau 5', () => {
  const find = (classes, id, mods = {}) => R.characterResources({ classes, level: classes.reduce((t, e) => t + e.level, 0), mods }).find((r) => r.id === id);
  assert.equal(find([{ id: 'barbarian', level: 3 }], 'rage').recover, 'short1');
  assert.equal(find([{ id: 'fighter', level: 17 }], 'action-surge').max, 2);
  assert.equal(find([{ id: 'fighter', level: 17 }], 'action-surge').recover, 'short');
  assert.equal(find([{ id: 'fighter', level: 13 }], 'indomitable').max, 2);
  assert.equal(find([{ id: 'fighter', level: 13 }], 'indomitable').recover, 'long');
  assert.equal(find([{ id: 'fighter', level: 8 }], 'indomitable'), undefined);
  assert.equal(find([{ id: 'bard', level: 4 }], 'bardic-inspiration', { cha: 3 }).recover, 'long');
  assert.equal(find([{ id: 'bard', level: 5 }], 'bardic-inspiration', { cha: 3 }).recover, 'short');
  assert.equal(find([{ id: 'bard', level: 1 }], 'bardic-inspiration', { cha: -1 }).max, 1, 'minimum 1');
  assert.equal(find([{ id: 'bard', level: 1 }], 'bardic-inspiration', { cha: 4 }).max, 4);
  assert.equal(find([{ id: 'monk', level: 1 }], 'focus'), undefined, 'crédo dès le niveau 2');
  assert.equal(find([{ id: 'warlock', level: 17 }], 'mystic-arcanum-9').max, 1);
  assert.equal(find([{ id: 'wizard', level: 1 }], 'arcane-recovery').fr, 'Restauration magique');
});

test('Imposition des mains = 5 × niveau de paladin ; ressources de sous-classe et d’espèce', () => {
  for (const l of [1, 6, 20]) assert.equal(R.characterResources({ classes: [{ id: 'paladin', level: l }], level: l }).find((r) => r.id === 'lay-on-hands').max, 5 * l);
  const monk = R.characterResources({ classes: [{ id: 'monk', level: 6, subclass: 'warrior-of-the-open-hand' }], level: 6, mods: { wis: 3 } });
  assert.equal(monk.find((r) => r.id === 'wholeness-of-body').max, 3);
  const dwarf = R.characterResources({ classes: [{ id: 'fighter', level: 5 }], species: 'dwarf', level: 5 });
  assert.equal(dwarf.find((r) => r.id === 'stonecunning').max, 3, 'bonus de maîtrise au niveau 5');
  const orc = R.characterResources({ classes: [], species: 'orc', level: 1 });
  assert.equal(orc.find((r) => r.id === 'adrenaline-rush').recover, 'short');
  assert.equal(orc.find((r) => r.id === 'relentless-endurance').max, 1);
  assert.equal(R.characterResources({ species: 'dragonborn', level: 4 }).some((r) => r.id === 'draconic-flight'), false, 'Vol draconique au niveau 5');
});

test('multiclassage magicien 3 / clerc 2 : lanceur de niveau 5, deux DD de sort, dés de vie par type, sauvegardes de la 1re classe', () => {
  const s = R.newSheet({ name: 'Mira', classes: [{ id: 'wizard', level: 3 }, { id: 'cleric', level: 2 }], abilities: { int: 16, wis: 14, con: 12 } });
  const d = R.derive(s);
  assert.equal(d.level, 5); assert.equal(d.pb, 3); assert.equal(d.casterLevel, 5);
  assert.deepEqual(d.slots.map((x) => x.max), [4, 3, 2]);
  assert.deepEqual(d.spellcasting.map((x) => [x.classId, x.ability, x.dc, x.attack]), [['wizard', 'int', 14, 6], ['cleric', 'wis', 13, 5]]);
  assert.equal(d.spellDc, 14);
  assert.deepEqual(s.hitDice, { d8: { max: 2, used: 0 }, d6: { max: 3, used: 0 } });
  assert.ok(d.saves.int.prof && d.saves.wis.prof && !d.saves.cha.prof, 'sauvegardes du magicien seulement');
  assert.equal(s.hp.max, 6 + 1 + 2 * (4 + 1) + 2 * (5 + 1), 'd6 max au niveau 1, puis valeurs fixes');
  assert.ok(s.resources['arcane-recovery'] && s.resources['channel-divinity']);
});

test('multiclassage : demi-lanceurs arrondis au supérieur (2024), pacte à part', () => {
  assert.equal(R.casterLevel([{ id: 'paladin', level: 3 }, { id: 'ranger', level: 3 }]), 4);
  assert.deepEqual(R.spellSlots([{ id: 'paladin', level: 3 }, { id: 'ranger', level: 3 }]).slots, [4, 3]);
  assert.equal(R.casterLevel([{ id: 'paladin', level: 5 }, { id: 'sorcerer', level: 1 }]), 4);
  assert.equal(R.casterLevel([{ id: 'fighter', level: 7, subclass: 'perso', caster: 'third' }, { id: 'wizard', level: 1 }]), 3, 'tiers arrondi à l’inférieur');
  const ws = R.spellSlots([{ id: 'warlock', level: 5 }, { id: 'sorcerer', level: 3 }]);
  assert.deepEqual(ws.slots, [4, 2]); assert.deepEqual(ws.pact, { count: 2, level: 3 });
  assert.deepEqual(R.spellSlots([{ id: 'paladin', level: 1 }, { id: 'fighter', level: 5 }]).slots, [2], 'un seul lanceur : sa propre table');
});

test('occultiste 5 : emplacements de pacte, repos court, Rouerie magique', () => {
  const s0 = R.newSheet({ name: 'Vex', class: 'warlock', level: 5, abilities: { cha: 16 } });
  assert.deepEqual(s0.pactSlots, { max: 2, used: 0, level: 3 });
  assert.deepEqual(s0.slots, {});
  let r = R.apply(s0, 'useSlot', { level: 1 });
  assert.match(r.q, /pacte \(niv\. 3\)/);
  r = R.apply(r.sheet, 'useSlot', {});
  assert.equal(r.sheet.pactSlots.used, 2);
  assert.throws(() => R.apply(r.sheet, 'useSlot', {}), R.RuleError);
  const cun = R.apply(r.sheet, 'magicalCunning');
  assert.equal(cun.sheet.pactSlots.used, 1, 'moitié du maximum (2) arrondie au supérieur = 1');
  assert.throws(() => R.apply(cun.sheet, 'magicalCunning'), R.RuleError);
  const sr = R.apply(cun.sheet, 'shortRest');
  assert.equal(sr.sheet.pactSlots.used, 0);
  assert.equal(sr.sheet.resources['magical-cunning'].used, 1, 'Rouerie magique : repos long seulement');
  assert.equal(R.derive(s0).spellDc, 14);
});

test('sous-classe hors SRD : le type de lanceur se déclare dans la fiche (tiers de lanceur)', async () => {
  const R = await import('../../shared/rules/index.js');
  const { default: assert } = await import('node:assert/strict');
  assert.deepEqual(R.spellSlots([{ id: 'fighter', level: 7, subclass: 'perso', caster: 'third' }]).slots, [4, 2]);
  assert.deepEqual(R.spellSlots([{ id: 'rogue', level: 2, caster: 'third' }]).slots, []);
  assert.deepEqual(R.spellSlots([{ id: 'fighter', level: 7 }]).slots, []);
});

/* Chantier B1 : corrections de l'audit des règles (audit-regles.md) côté moteur, une mécanique par test,
   avec la page du SRD 5.2.1 (PDF : SRD_PDF) qui la fonde. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { plan } from '../../shared/travel.js';
import { capabilities } from '../../shared/synergies.js';
import { monsterInitMod as soireeInit, encounterCombatants } from '../../web/src/views/_soiree-logic.js';
import { combatants } from '../../web/src/views/_mj-enc.js';
import { d20Mods } from '../../web/src/views/_espace-logic.js';

const mk = (o) => R.newSheet({ name: 'T', ...o });
const d = (o) => R.derive(mk(o));
const game = (s) => ({ s, r: null, do(a, args = {}, o) { this.r = R.apply(this.s, a, args, o); this.s = this.r.sheet; return this.r; } });
const codes = (r) => r.msgs.map((m) => m.code);

// ------------------------------------------------------------ A. erreurs de calcul
test('A1 Aura of Protection (p. 55) : + Cha (min +1) aux sauvegardes du paladin 6, inactive s’il est Incapable d’agir', () => {
  const p = d({ class: 'paladin', level: 6, abilities: { str: 16, cha: 16, con: 14 } });
  assert.deepEqual(Object.fromEntries(Object.entries(p.saves).map(([a, v]) => [a, v.bonus])), { str: 6, dex: 3, con: 5, int: 3, wis: 6, cha: 9 });
  assert.ok(p.breakdown.saves.str.some((x) => x.en === 'Aura of Protection' && x.value === 3));
  assert.equal(d({ class: 'paladin', level: 6, abilities: { cha: 8 } }).saves.str.bonus, 0 + 1, 'minimum +1');
  assert.equal(d({ class: 'paladin', level: 5, abilities: { cha: 16 } }).saves.str.bonus, 0, 'avant le niveau 6 : pas d’aura');
  const stunned = d({ class: 'paladin', level: 6, abilities: { cha: 16 }, conditions: [{ id: 'stunned' }] });
  assert.equal(stunned.saves.wis.bonus, 0 + 3, 'Étourdi (donc Incapable d’agir) : aura inactive');
  assert.equal(stunned.auraOfProtection, 0);
  const g = game(mk({ class: 'paladin', level: 6, abilities: { cha: 16, con: 14 } }));
  g.do('concentration', { spell: 'Bless' });
  assert.equal(g.do('damage', { amount: 4 }).msgs.find((m) => m.code === 'concentration-save').params.bonus, 2 + 3, 'sauvegarde de Concentration avec l’aura');
});

test('A2 Initiative des monstres (p. 254) : modificateur du bloc SRD, pas la Dextérité', () => {
  assert.equal(R.monsterInitMod({ id: 'aboleth', ab: [21, 9] }), 7);
  assert.equal(R.monsterInitMod({ id: 'ancient-black-dragon', ab: [27, 14] }), 16);
  assert.equal(R.monsterInitMod({ id: 'balor' }), 14);
  assert.equal(R.monsterInitMod({ id: 'vampire-bat' }), 14, 'formes du Vampire : un seul bloc dans le SRD (p. 336)');
  assert.equal(R.monsterInitMod({ id: 'goblin-maison', ab: [8, 14] }), 2, 'créature hors SRD : Dextérité');
  assert.equal(R.monsterInitMod({ id: 'aboleth', init: 9 }), 9, 'champ init des données s’il existe');
  assert.equal(Object.keys(R.MONSTER_INITIATIVE).length >= 330, true);
  assert.equal(soireeInit({ id: 'assassin', ab: [11, 18] }), 10);
  const rolled = encounterCombatants([{ srd: 'balor', count: 1 }], { srd: { balor: { id: 'balor', n: 'Balor', hp: 287, ac: 19, ab: [26, 15] } }, rng: () => 10 });
  assert.equal(rolled[0].init, 24);
  const mj = combatants([{ srd: 'aboleth', count: 2 }], new Map([['aboleth', { id: 'aboleth', n: 'Aboleth', hp: 150, ac: 17, ab: [21, 9] }]]), () => 10);
  assert.deepEqual(mj.map((c) => c.init), [17, 17]);
});

test('A3 Two-Weapon Fighting (p. 88) : le modificateur s’ajoute à l’attaque supplémentaire Light', () => {
  const w = [{ name: 'Épée courte', die: '1d6', ability: 'finesse', props: 'Finesse, Light' }, { name: 'Dague', die: '1d4', ability: 'finesse', addMod: false, props: 'Finesse, Light' }];
  assert.equal(d({ class: 'fighter', level: 4, abilities: { str: 16, dex: 14 }, weapons: w }).attacks[1].dmg, '1d4', 'sans le style : propriété Light (p. 89)');
  assert.equal(d({ class: 'fighter', level: 4, abilities: { str: 16, dex: 14 }, feats: ['two-weapon-fighting'], weapons: w }).attacks[1].dmg, '1d4+3');
});

test('A4 Initiative : test de Dextérité (p. 13) avec épuisement (p. 181) et Empoisonné (p. 186)', () => {
  const r = d({ class: 'rogue', level: 4, abilities: { dex: 18 }, exhaustion: 2, conditions: [{ id: 'poisoned' }] });
  assert.equal(r.init, 4, 'modificateur (sans épuisement, comme les autres bonus de derive)');
  assert.equal(r.initiative.total, 0, '+4 − 2 × 2');
  assert.equal(r.initiative.dis, true);
  assert.equal(r.initiative.score, 10 + 0 - 5, 'score d’initiative : −5 avec désavantage (p. 184)');
  assert.deepEqual(d20Mods(mk({ conditions: [{ id: 'poisoned' }] }), 'init').dis, true);
});

test('A5 Jet contre la mort : malus d’épuisement sur le total, 1 et 20 naturels gardés (p. 18, p. 181)', () => {
  const g = game(mk({ class: 'fighter', level: 3, exhaustion: 2 }));
  g.do('damage', { amount: g.s.hp.current });
  assert.match(g.do('deathSave', { roll: 11 }).q, /échec \(11 − 4 = 7\)/);
  assert.equal(g.s.deathSaves.failure, 1);
  g.do('deathSave', { roll: 14 });
  assert.equal(g.s.deathSaves.success, 1, '14 − 4 = 10 : succès');
  g.do('deathSave', { roll: 20 });
  assert.equal(g.s.hp.current, 1, '20 naturel : 1 PV malgré l’épuisement');
});

test('A6 Armes à distance : Dextérité par défaut (p. 7, « Attack Roll Abilities »)', () => {
  const r = d({ class: 'fighter', level: 1, abilities: { str: 8, dex: 16 }, weapons: [{ name: 'Arc court', die: '1d6', ability: 'str', ranged: true }] });
  assert.equal(r.attacks[0].hit, 3 + 2); assert.equal(r.attacks[0].dmg, '1d6+3'); assert.equal(r.attacks[0].abilityUsed, 'dex');
  const jav = d({ class: 'fighter', level: 1, abilities: { str: 16, dex: 10 }, weapons: [{ name: 'Javeline', nameEn: 'Javelin', die: '1d6', ability: 'str', props: 'Thrown (Range 30/120)' }] });
  assert.equal(jav.attacks[0].abilityUsed, 'str', 'arme de corps à corps lancée : même caractéristique qu’au contact (p. 90)');
});

test('A7 Vitesse 0 sous Grappled, Restrained, Paralyzed, Petrified, Unconscious (p. 182-191), même avec un bonus', () => {
  for (const id of ['grappled', 'restrained', 'paralyzed', 'petrified', 'unconscious']) {
    const r = d({ class: 'monk', level: 6, conditions: [{ id }], speeds: { climb: 20 }, bonuses: [{ target: 'speed', value: 20, source: 'gm' }] });
    assert.equal(r.speed, 0, id); assert.equal(r.speeds.climb, 0, id); assert.deepEqual(r.speedZero, [id]);
  }
  assert.equal(d({ conditions: [{ id: 'stunned' }] }).speed, 30, 'Stunned ne met pas la vitesse à 0 (p. 189)');
});

test('A8 Armure lourde sans la Force requise : −10 ft (p. 92)', () => {
  assert.equal(d({ class: 'fighter', armor: 'plate', abilities: { str: 8 } }).speed, 20);
  assert.equal(d({ class: 'fighter', armor: 'plate', abilities: { str: 15 } }).speed, 30);
  assert.equal(d({ class: 'fighter', armor: 'ring-mail', abilities: { str: 8 } }).speed, 30, 'Broigne : pas de Force requise');
  assert.ok(d({ class: 'fighter', armor: 'splint', abilities: { str: 10 } }).breakdown.speed.some((p) => p.value === -10));
});

test('A9 Pétrifié : résistance à tous les dégâts et immunité à l’état Empoisonné (p. 186)', () => {
  const g = game(mk({ class: 'fighter', level: 5, conditions: [{ id: 'poisoned' }] }));
  const r = g.do('condition', { id: 'petrified' });
  assert.ok(codes(r).includes('condition-immune'));
  assert.ok(!g.s.conditions.some((c) => c.id === 'poisoned'));
  const hp = g.s.hp.current;
  g.do('damage', { amount: 11, type: 'fire' });
  assert.equal(g.s.hp.current, hp - 5);
  assert.throws(() => g.do('condition', { id: 'poisoned', on: true }), (e) => e.code === 'condition-immune');
});

test('A10 Potions of Healing (p. 236) : PV selon la potion ; B-10 à PV max, confirmation', () => {
  assert.equal(R.potionExpr({ name: 'Potion de soins' }), '2d4+2');
  assert.equal(R.potionExpr({ name: 'Potion of Healing (greater)' }), '4d4+4');
  assert.equal(R.potionExpr({ name: 'Potion de soins supérieurs' }), '4d4+4');
  assert.equal(R.potionExpr({ name: 'Potion of Healing (superior)' }), '8d4+8');
  assert.equal(R.potionExpr({ name: 'Potion de soins suprêmes' }), '10d4+20');
  assert.equal(R.potionExpr({ name: 'Grande potion dorée d’avantage' }), null);
  const g = game(mk({ class: 'fighter', level: 10, inventory: [{ id: 'p', name: 'Potion of Healing (greater)', qty: 2, cat: 'consumable' }] }));
  assert.throws(() => g.do('drinkPotion', {}), (e) => e.code === 'hp-full', 'B-10 : PV max');
  g.do('damage', { amount: 30 });
  const r = g.do('drinkPotion', {}, { rng: () => 1 });
  assert.match(r.q, /\+8/, '4d4+4 avec des 1');
  assert.equal(r.data.gain, 8);
  const full = game(mk({ class: 'fighter', level: 1, inventory: [{ id: 'p', name: 'Potion de soins', qty: 1 }] }));
  full.do('damage', { amount: 1 });
  assert.match(full.do('drinkPotion', {}, { rng: () => 4 }).q, /\+1 PV \(jet 10, PV max atteints\)/, 'B-10 : gain réel affiché');
  const odd = game(mk({ class: 'fighter', inventory: [{ id: 'x', name: 'Potion dorée', qty: 1 }] }));
  odd.do('damage', { amount: 3 });
  assert.throws(() => odd.do('drinkPotion', { query: 'dorée' }), (e) => e.code === 'potion-expr');
});

test('A11 Voyage : distances par jour du SRD (p. 12)', () => {
  assert.equal(plan({ miles: 90, pace: 'slow' }).days, 5);
  assert.equal(plan({ miles: 32, pace: 'fast' }).days, 2);
});

test('A12 Font of Magic (p. 66) : pas de conversion à perte sans confirmation', () => {
  const g = game(mk({ class: 'sorcerer', level: 5 }));
  assert.throws(() => g.do('fontOfMagic', { mode: 'slotToPoints', level: 1 }), (e) => e.code === 'points-capped');
  g.do('useResource', { id: 'sorcery-points', n: 1 });
  g.do('fontOfMagic', { mode: 'slotToPoints', level: 1 });
  assert.equal(g.s.resources['sorcery-points'].used, 0);
  g.do('fontOfMagic', { mode: 'slotToPoints', level: 1, confirm: true });
  assert.equal(g.s.slots[1].used, 2);
});

test('A13 Multiclassage (p. 25-26) : un DD et une attaque de sort par classe, avec son nom', () => {
  const r = d({ classes: [{ id: 'paladin', level: 2 }, { id: 'druid', level: 3 }], abilities: { cha: 16, wis: 12 } });
  assert.deepEqual(r.spellcasting.map((x) => [x.classId, x.en, x.dc]), [['paladin', 'Paladin', 8 + 3 + 3], ['druid', 'Druid', 8 + 1 + 3]]);
});

test('A14 Reprise Tobin HQ : armure intermédiaire reconnue par son nom (Dex max 2, p. 92)', () => {
  assert.deepEqual(R.tobinArmor({ nom: 'Cuirasse', base: 14, dex: true }), { id: 'breastplate', name: 'Cuirasse', base: 14, type: 'medium' });
  assert.equal(R.tobinArmor({ nom: 'Unarmored Defense', base: 10, dex: true, wis: true }), null);
  const s = R.migrateTobin({ niveau: 3 }, { classe: 'Fighter', carac: { dex: 18 }, armure: { nom: 'Breastplate', base: 14, dex: true } });
  assert.equal(R.derive(s).ac, 14 + 2);
});

// ------------------------------------------------------------ B. mécaniques inventées
test('B1 Tough (hors SRD 5.2.1, p. 87-88) : plus de PV ajoutés automatiquement ; avertissement', () => {
  const t = d({ class: 'fighter', level: 4, abilities: { con: 14 }, feats: ['tough'] });
  assert.equal(t.hp.max, 12 + 3 * 8);
  assert.ok(t.warnings.some((w) => w.code === 'tough-not-srd'));
  const kept = R.derive({ ...mk({ class: 'fighter', level: 4, feats: ['tough'] }), hp: { current: 44, max: 44, temp: 0 } });
  assert.equal(kept.hp.max, 44, 'une fiche 1.3.3 garde ses PV max enregistrés');
});

test('B2 Dés : 20 naturel = critique et 1 = échec automatique pour une attaque seulement (p. 7)', () => {
  const skill = R.roll('1d20+5', { kind: 'check', given: [20] });
  assert.equal(skill.crit, false); assert.equal(skill.nat20, true);
  assert.equal(R.roll('1d20+5', { kind: 'save', given: [1] }).fumble, false);
  assert.equal(R.roll('1d20+5', { kind: 'attack', given: [20] }).crit, true);
  assert.equal(R.roll('1d20+5', { given: [20] }).crit, true, 'sans kind : comportement historique');
  assert.equal(R.roll('1d20', { kind: 'attack', given: [19], critOn: 19 }).crit, true);
});

test('B3 Weapon Mastery au repos long : seulement Barbarian, Fighter, Paladin, Ranger, Rogue (p. 29-62)', () => {
  const wiz = R.apply(mk({ class: 'wizard', level: 3, weapons: [{ name: 'Dague', die: '1d4' }] }), 'longRest', {});
  assert.ok(!codes(wiz).includes('weapon-mastery-swap'));
  const f = R.apply(mk({ class: 'fighter', level: 3, weapons: [{ name: 'Épée', die: '1d8' }] }), 'longRest', {});
  assert.ok(codes(f).includes('weapon-mastery-swap'));
});

test('B5 Retour à la vie : un niveau d’épuisement en moins (glossaire « Dead », p. 180 ; audit 2.0 : règle corrigée)', () => {
  const g = game(mk({ class: 'fighter', level: 3, exhaustion: 3 }));
  g.do('damage', { amount: g.s.hp.current });
  g.do('deathSave', { result: 'nat1' }); g.do('deathSave', { result: 'failure' });
  g.do('revive', { hp: 1 });
  assert.equal(g.s.exhaustion, 2);
});

test('B6 Wild Shape (p. 43) : PV temporaires en prenant une forme seulement', () => {
  const s = mk({ class: 'druid', level: 4 });
  assert.equal(R.apply(s, 'useResource', { id: 'wild-shape' }).sheet.hp.temp, 0);
  const f = R.apply(s, 'feature', { id: 'wild-shape', form: 'Wolf' });
  assert.equal(f.sheet.hp.temp, 4); assert.equal(f.sheet.resources['wild-shape'].used, 1);
  assert.ok(f.sheet.effects.some((e) => e.feature === 'wild-shape'));
});

test('B8 Synergies : le Goliath n’a pas Darkvision (p. 85-86)', () => {
  assert.ok(!capabilities({ species: 'goliath', classes: [{ id: 'fighter', level: 1 }] }).includes('darkvision'));
  assert.ok(capabilities({ species: 'dwarf' }).includes('darkvision'));
});

// ------------------------------------------------------------ C. mécaniques SRD sans condition
test('C1 États sur les jets : Restrained (Dex), échec auto For/Dex (Paralyzed, Petrified, Stunned, Unconscious), initiative', () => {
  const sv = (conds, ab) => R.derive(mk({ conditions: conds.map((id) => ({ id })) })).saves[ab];
  assert.equal(sv(['restrained'], 'dex').dis, true); assert.equal(sv(['restrained'], 'str').dis, undefined);
  for (const id of ['paralyzed', 'petrified', 'stunned', 'unconscious']) { assert.equal(sv([id], 'str').autoFail, true, id); assert.equal(sv([id], 'dex').autoFail, true, id); assert.equal(sv([id], 'wis').autoFail, undefined, id); }
  assert.equal(R.derive(mk({ conditions: [{ id: 'incapacitated' }] })).initiative.dis, true, 'Incapacitated (p. 184)');
  assert.equal(R.derive(mk({ conditions: [{ id: 'invisible' }] })).initiative.adv, true, 'Invisible (p. 184)');
  const t = R.d20Roll(mk({ conditions: [{ id: 'paralyzed' }] }), { kind: 'save', ability: 'dex' }, { given: [20] });
  assert.equal(t.autoFail, true); assert.equal(t.success, false);
  assert.match(R.modsLabel(t.mods, 'en'), /Automatic failure \(Paralyzed\)/);
});

test('C2 Gnomish Cunning (p. 85) : avantage aux sauvegardes d’Int, Sag, Cha', () => {
  const g = d({ species: 'gnome', class: 'wizard' });
  assert.equal(g.saves.int.adv, true); assert.equal(g.saves.cha.adv, true); assert.equal(g.saves.dex.adv, undefined);
});

test('C3 Champion (p. 49) : critique sur 19-20 puis 18-20 ; Remarkable Athlete (initiative, Athlétisme)', () => {
  const c3 = d({ class: 'fighter', level: 3, subclass: 'champion', weapons: [{ name: 'Épée longue', nameEn: 'Longsword', die: '1d8' }] });
  assert.equal(c3.critOn, 19); assert.equal(c3.attacks[0].critOn, 19); assert.equal(c3.unarmed.critOn, 19);
  assert.equal(d({ class: 'fighter', level: 15, subclass: 'champion' }).critOn, 18);
  assert.equal(c3.initiative.adv, true); assert.equal(c3.skills.athletics.adv, true); assert.equal(c3.skills.acrobatics.adv, undefined);
  assert.equal(R.d20Roll(mk({ class: 'fighter', level: 3, subclass: 'champion' }), { kind: 'attack', attack: 0 }, { given: [19] }).crit, true);
});

test('C4 Feral Instinct (barbare 7, p. 29) : avantage à l’initiative', () => {
  assert.equal(d({ class: 'barbarian', level: 7 }).initiative.adv, true);
  assert.equal(d({ class: 'barbarian', level: 6 }).initiative.adv, false);
  assert.equal(d({ class: 'barbarian', level: 7, conditions: [{ id: 'poisoned' }] }).initiative.cancelled, true, 'avantage + désavantage s’annulent');
});

test('C5 Reliable Talent (roublard 7, p. 63) : un d20 de 9 ou moins compte pour 10 (compétences et outils maîtrisés)', () => {
  const s = mk({ class: 'rogue', level: 7, abilities: { dex: 16 }, skills: { stealth: 1 } });
  const r = R.d20Roll(s, { kind: 'check', skill: 'stealth' }, { given: [2] });
  assert.equal(r.total, 10 + 3 + 3); assert.equal(r.nat, 2);
  assert.equal(R.d20Roll(s, { kind: 'check', skill: 'athletics' }, { given: [2] }).total, 2, 'compétence non maîtrisée');
  assert.equal(R.derive(s).skills.stealth.minD20, 10);
});

test('C6 Roving (rôdeur 6, p. 59) et Second-Story Work (Voleur 3, p. 64)', () => {
  const r = d({ class: 'ranger', level: 6, armor: 'leather' });
  assert.equal(r.speed, 40); assert.deepEqual(r.speeds, { climb: 40, swim: 40 });
  assert.equal(d({ class: 'ranger', level: 6, armor: 'chain-mail', abilities: { str: 13 } }).speed, 30, 'pas en armure lourde');
  assert.equal(d({ class: 'rogue', level: 3, subclass: 'thief' }).speeds.climb, 30);
});

test('C7/R4 Frappe à mains nues pour tous (p. 190) et Arts martiaux du moine (p. 50)', () => {
  const f = d({ class: 'fighter', level: 1, abilities: { str: 16, dex: 14 } });
  assert.deepEqual([f.unarmed.hit, f.unarmed.dmg, f.unarmed.abilityUsed], [5, '4', 'str']);
  assert.equal(f.grapple.dc, 8 + 3 + 2);
  const m = d({ class: 'monk', level: 5, abilities: { str: 10, dex: 18 }, weapons: [{ name: 'Lance', nameEn: 'Spear', die: '1d6', props: 'Thrown, Versatile' }, { name: 'Épée longue', nameEn: 'Longsword', die: '1d8' }] });
  assert.deepEqual([m.unarmed.hit, m.unarmed.dmg], [7, '1d8+4']);
  assert.deepEqual([m.attacks[0].hit, m.attacks[0].dmg], [7, '1d8+4'], 'arme de moine : Dex et dé d’arts martiaux');
  assert.equal(m.attacks[1].martialArts, false, 'Épée longue : arme de guerre sans Light, pas une arme de moine');
  assert.equal(m.attacks[0].martialArtsFor, '1d6', '4.3.1 : la fiche dit « 1d8 au lieu de 1d6 »');
  assert.equal(m.attacks[1].martialArtsFor, undefined);
  assert.equal(m.unarmed.martialArtsFor, undefined, 'mains nues : pas de dé d’arme remplacé');
  assert.equal(m.grapple.ability, 'dex');
  const armored = d({ class: 'monk', level: 5, abilities: { str: 10, dex: 18 }, armor: 'leather' });
  assert.deepEqual([armored.unarmed.dmg, armored.grapple.ability], ['1', 'str'], 'en armure : pas d’arts martiaux');
  assert.equal(d({ name: 'Garde', hp: 22, ac: 15 }).unarmed, null, 'suivi léger : pas de ligne calculée');
});

test('C8 Danger Sense (barbare 2, p. 29) : avantage aux sauvegardes de Dex sauf Incapable d’agir', () => {
  assert.equal(d({ class: 'barbarian', level: 2 }).saves.dex.adv, true);
  assert.equal(d({ class: 'barbarian', level: 2, conditions: [{ id: 'incapacitated' }] }).saves.dex.adv, undefined);
});

test('C9 Indomitable Might (barbare 18, p. 30) : total de Force au moins égal à la valeur de Force', () => {
  const s = mk({ class: 'barbarian', level: 18, abilities: { str: 20 } });
  assert.equal(R.d20Roll(s, { kind: 'save', ability: 'str' }, { given: [2] }).total, 20);
  assert.equal(R.d20Roll(s, { kind: 'check', ability: 'str' }, { given: [2] }).total, 20);
});

test('C10 Propriété Heavy (p. 89) : désavantage sous 13 de Force (contact) ou de Dex (distance)', () => {
  const r = d({ class: 'fighter', abilities: { str: 12, dex: 14 }, weapons: [{ name: 'Hache à deux mains', nameEn: 'Greataxe', die: '1d12' }, { name: 'Arc long', nameEn: 'Longbow', die: '1d8' }] });
  assert.equal(r.attacks[0].heavyDis, true); assert.equal(r.attacks[1].heavyDis, false);
  assert.ok(R.rollMods(R.normalizeSheet(mk({})), { kind: 'attack', weapon: { heavyDis: true } }).dis);
});

test('C11 Formation aux armures (p. 92) : sans formation, désavantage For/Dex et bouclier sans effet', () => {
  const w = mk({ class: 'wizard', armor: 'leather', shield: true, abilities: { dex: 14 } });
  const r = R.derive(w);
  assert.equal(r.ac, 11 + 2, 'cuir + Dex, bouclier ignoré');
  assert.ok(r.warnings.some((x) => x.code === 'armor-untrained') && r.warnings.some((x) => x.code === 'shield-untrained'));
  assert.equal(r.saves.dex.dis, true); assert.equal(r.skills.stealth.dis, true); assert.equal(r.saves.wis.dis, undefined);
  const declared = R.derive({ ...w, armorTraining: ['light', 'shield'] });
  assert.equal(declared.ac, 15, 'formation déclarée (don, objet, MJ)');
  assert.equal(R.derive(mk({ class: 'fighter', armor: 'chain-mail', abilities: { str: 13 } })).skills.stealth.dis, true, 'Cotte de mailles : désavantage en Discrétion (p. 92)');
});

test('C12 Initiative : Superior Inspiration (barde 18, p. 33), Perfect Focus (moine 15, p. 52) ; Extra Attack', () => {
  const bard = game(mk({ class: 'bard', level: 18, abilities: { cha: 16 } }));
  bard.do('useResource', { id: 'bardic-inspiration', n: 3 });
  assert.match(bard.do('combatStart', {}).d, /Superior Inspiration/);
  assert.equal(bard.s.resources['bardic-inspiration'].max - bard.s.resources['bardic-inspiration'].used, 2);
  const monk = game(mk({ class: 'monk', level: 15 }));
  monk.do('useResource', { id: 'focus', n: 14 });
  monk.do('combatStart', {});
  assert.equal(monk.s.resources.focus.max - monk.s.resources.focus.used, 4);
  assert.equal(d({ class: 'barbarian', level: 5 }).attacksPerAction, 2);
  assert.equal(d({ class: 'fighter', level: 11 }).attacksPerAction, 3);
  assert.equal(d({ class: 'wizard', level: 11 }).attacksPerAction, 1);
});

test('F4/F5 Textes d’aide des états : Invisible conditionnel, Pétrifié et Inconscient complets (p. 184-191)', () => {
  const c = (id) => R.CONDITIONS.find((x) => x.id === id).brief;
  assert.match(c('invisible').en, /except against a creature that can see you/);
  assert.match(c('invisible').fr, /sauf face à une créature qui peut te voir/);
  assert.match(c('petrified').en, /Immunity to the Poisoned condition/);
  assert.match(c('unconscious').fr, /vitesse 0/);
  assert.match(c('incapacitated').en, /can't speak/);
});

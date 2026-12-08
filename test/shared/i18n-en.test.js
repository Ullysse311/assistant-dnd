/* Version anglaise native : chaque action en lang 'en' sans français, parité FR/EN des messages,
   erreurs bilingues, libellés (label, term, actionLabel), parseur et aide en anglais. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { B2_SCENARIOS } from './fixtures/b2-scenarios.js';

const NOW = '2026-12-02T20:00:00.000Z';
const FR_ACCENTS = /[àâäçéèêëîïôöùûüÿœæ]/i;
const FR_WORDS = /\b(pv|degats|soins|repos|emplacements?|jets?|reussites?|echecs?|inspiration heroique|epuisement|po)\b/i;
/** Vrai si le texte n'a ni accent français ni mot français fréquent (vérifié aussi sans accents). */
const isEnglish = (txt) => !FR_ACCENTS.test(txt) && !FR_WORDS.test(txt.normalize('NFD').replace(/[̀-ͯ]/g, ''));
const texts = (r) => [r.q, r.d, ...r.msgs.map((m) => m.m)];
const seq = (...vals) => { let i = 0; return () => vals[i++ % vals.length]; };

// ------------------------------------------------------------ fiches de départ (données saisies avec un nom anglais)
const items = () => [
  { id: 'arr', name: 'Flèches', nameEn: 'Arrows', qty: 4, cat: 'ammo', tracked: true },
  { id: 'kit', name: 'Trousse de soins', nameEn: "Healer's Kit", qty: 2, cat: 'consumable', tracked: true },
  { id: 'pot', name: 'Potion de soins', nameEn: 'Potion of Healing', qty: 2, cat: 'consumable', tracked: true },
  { id: 'rat', name: 'Rations', nameEn: 'Rations', qty: 3, cat: 'consumable', tracked: true },
  { id: 'rope', name: 'Corde', nameEn: 'Rope', qty: 1, cat: 'gear' },
  { id: 'ring', name: 'Anneau de protection', nameEn: 'Ring of Protection', qty: 1, cat: 'magic' },
];
const base = (o = {}) => R.newSheet({ name: 'Brin', species: 'human', classes: [{ id: 'wizard', level: 5 }], abilities: { con: 14, int: 16 }, inventory: items(), money: { pp: 1, gp: 5 }, ...o });
/** Fiche après une suite d'actions (en français, peu importe). */
const after = (sheet, ...steps) => steps.reduce((s, [a, args]) => R.apply(s, a, args, { now: NOW, rng: () => 3 }).sheet, sheet);
const down = (s) => after(s, ['damage', { amount: s.hp.current }]);
const dead = (s) => after(down(s), ['deathSave', { result: 'nat1' }], ['deathSave', { result: 'failure' }]);
const fighter = (lvl = 5, o = {}) => base({ species: 'halfling', classes: [{ id: 'fighter', level: lvl }], abilities: { str: 16, con: 14, int: 8 }, ...o });

// 2.5 (J3) : blocs de stats au format des données SRD (extraits)
const CAT = { id: 'cat', n: 'Cat', fr: 'Chat', sz: 'Tiny', ty: 'beast', ac: 12, hp: 2, spd: '40 ft., Climb 40 ft.', ab: [3, 15, 10, 3, 12, 7], cr: 0, ac_: [['Scratch', 'Melee Attack Roll: +4, reach 5 ft. Hit: 1 Slashing damage.']] };
const WOLF = { id: 'wolf', n: 'Wolf', fr: 'Loup', sz: 'Medium', ty: 'beast', ac: 12, hp: 11, spd: '40 ft.', ab: [14, 15, 12, 3, 12, 6], cr: 0.25, ac_: [['Bite', 'Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing damage. If the target is a Large or smaller creature, it has the Prone condition.']] };
const ZOMBIE = { id: 'zombie', n: 'Zombie', fr: 'Zombi', sz: 'Medium', ty: 'undead', ac: 8, hp: 15, spd: '20 ft.', ab: [13, 6, 16, 3, 6, 5], cr: 0.25, tr: [['Undead Fortitude', 'If damage reduces the zombie to 0 Hit Points, it makes a Constitution saving throw (DC 5 plus the damage taken) unless the damage is Radiant or from a Critical Hit. On a successful save, the zombie drops to 1 Hit Point instead.']], ac_: [['Slam', 'Melee Attack Roll: +3, reach 5 ft. Hit: 4 (1d6 + 1) Bludgeoning damage.']] };
const withCat = () => after(base(), ['creatureAdd', { kind: 'familiar', ref: 'cat', block: CAT }]);
const druidSheet = () => base({ classes: [{ id: 'druid', level: 2 }], abilities: { con: 14, wis: 16 } });

/** Un ou plusieurs scénarios par action de ACTIONS : [action, fiche, args]. */
const SCENARIOS = [
  ...B2_SCENARIOS,
  ['damage', () => after(base(), ['tempHp', { amount: 3 }], ['concentration', { spell: 'Bless' }]), { amount: 20, reason: 'ogre' }],
  ['damage', () => after(base(), ['concentration', { spell: 'Bless' }]), { amount: 40 }],
  ['damage', () => down(base()), { amount: 3, crit: true }],
  ['damage', () => after(down(base()), ['deathSave', { result: 'failure' }]), { amount: 2, crit: true }],
  ['damage', () => after(base(), ['setHp', { value: 5 }]), { amount: 60 }],
  ['damage', () => down(base()), { amount: 50 }],
  ['heal', () => down(base()), { amount: 6, reason: 'Cure Wounds' }],
  ['setHp', () => after(base(), ['concentration', { spell: 'Haste' }]), { value: 0 }],
  ['setHp', () => down(base()), { value: 4 }],
  ['tempHp', () => after(base(), ['tempHp', { amount: 8 }]), { amount: 5 }],
  ['deathSave', () => down(base()), { roll: 20 }],
  ['deathSave', () => after(down(base()), ['deathSave', { result: 'success' }], ['deathSave', { result: 'success' }]), { result: 'success' }],
  ['deathSave', () => after(down(base()), ['deathSave', { result: 'nat1' }]), { roll: 4 }],
  ['deathSave', () => down(base()), { result: 'stable' }],
  ['deathSave', () => down(base()), { result: 'reset' }],
  ['revive', () => dead(base()), { hp: 1 }],
  ['spendHitDice', () => after(base(), ['damage', { amount: 10 }]), { rolls: [3, 5] }],
  ['shortRest', () => after(fighter(5), ['useResource', { id: 'second-wind', n: 2 }], ['useResource', { id: 'action-surge' }], ['damage', { amount: 10 }]), { rolls: [6] }],
  ['shortRest', () => base({ classes: [{ id: 'wizard', level: 4 }, { id: 'sorcerer', level: 5 }] }), {}],
  ['shortRest', () => after(base({ classes: [{ id: 'ranger', level: 10 }, { id: 'warlock', level: 2 }, { id: 'druid', level: 6, subclass: 'circle-of-the-land' }] }), ['exhaustion', { value: 2 }], ['useSlot', { pact: true }]), {}],
  ['longRest', () => after(base(), ['concentration', { spell: 'Fly' }], ['exhaustion', { value: 2 }], ['inspiration', { on: true }], ['damage', { amount: 5 }]), { ration: true }],
  ['longRest', () => after(fighter(3, { weapons: [{ id: 'ls', name: 'Épée longue', nameEn: 'Longsword', die: '1d8' }], inventory: [] }), ['combatStart', {}]), { ration: true }],
  ['useSlot', () => after(base({ classes: [{ id: 'wizard', level: 1 }] }), ['useSlot', { level: 1 }]), { level: 1 }],
  ['useSlot', () => base({ classes: [{ id: 'warlock', level: 5 }] }), { level: 2 }],
  ['recoverSlot', () => after(base(), ['useSlot', { level: 2 }]), { level: 2 }],
  ['recoverSlot', () => after(base({ classes: [{ id: 'warlock', level: 3 }] }), ['useSlot', {}]), { pact: true }],
  ['arcaneRecovery', () => after(base({ classes: [{ id: 'wizard', level: 6 }] }), ['useSlot', { level: 2 }], ['useSlot', { level: 1 }]), { slots: { 2: 1, 1: 1 } }],
  ['magicalCunning', () => after(base({ classes: [{ id: 'warlock', level: 5 }] }), ['useSlot', {}], ['useSlot', {}]), {}],
  ['fontOfMagic', () => base({ classes: [{ id: 'sorcerer', level: 5 }] }), { mode: 'slotToPoints', level: 2, confirm: true }],
  ['fontOfMagic', () => after(base({ classes: [{ id: 'sorcerer', level: 5 }] }), ['useResource', { id: 'sorcery-points', n: 1 }]), { mode: 'slotToPoints', level: 3, confirm: true }],
  ['fontOfMagic', () => base({ classes: [{ id: 'sorcerer', level: 5 }] }), { mode: 'pointsToSlot', level: 1 }],
  ['concentration', () => after(base(), ['concentration', { spell: 'Bless' }]), { spell: 'Hold Person' }],
  ['concentration', () => after(base(), ['concentration', { spell: 'Bless' }]), { on: false }],
  ['useResource', () => after(fighter(5), ['useResource', { id: 'second-wind', n: 2 }]), { id: 'Second Wind' }],
  ['useResource', () => base({ classes: [{ id: 'paladin', level: 3 }] }), { id: 'lay-on-hands', n: 5 }],
  ['recoverResource', () => after(fighter(5), ['useResource', { id: 'action-surge' }]), { id: 'action-surge' }],
  ['setResource', () => base(), { id: 'Wand of Magic Missiles', max: 7, value: 5, recover: 'long' }],
  ['setResource', () => after(fighter(5), ['useResource', { id: 'second-wind' }]), { id: 'second-wind', value: 3 }],
  ['condition', () => base({ species: 'halfling' }), { id: 'frightened' }],
  ['condition', () => after(base(), ['concentration', { spell: 'Bless' }]), { id: 'stunned', on: true }],
  ['condition', () => down(base()), { id: 'unconscious', on: false }],
  ['condition', () => after(base(), ['condition', { id: 'poisoned' }]), { name: 'Poisoned', on: false }],
  ['exhaustion', () => base(), { delta: 2 }],
  ['exhaustion', () => base(), { value: 6 }],
  ['inspiration', () => after(base(), ['inspiration', { on: true }]), { on: true }],
  ['inspiration', () => after(base(), ['inspiration', { on: true }]), {}],
  ['money', () => base(), { amount: -3, unit: 'sp', reason: 'ferry' }],
  ['money', () => base(), { amount: 12, unit: 'gp' }],
  ['convert', () => base(), { amount: 2, from: 'gp', to: 'sp' }],
  ['buy', () => base(), { id: 'lan', name: 'Lanterne', nameEn: 'Lantern', cost: 5, unit: 'gp', cat: 'gear' }],
  ['sell', () => base(), { query: 'rope', price: 5, unit: 'sp' }],
  ['itemAdd', () => base(), { id: 'dag', name: 'Dague', nameEn: 'Dagger', qty: 2, cat: 'weapon', note: 'balanced' }],
  ['itemAdd', () => base(), { name: 'Arrows', qty: 5 }],
  ['itemUse', () => base(), { query: 'arrows', n: 1, reason: 'practice' }],
  ['itemUse', () => base(), { query: "healer's kit", n: 2 }],
  ['itemUse', () => base(), { query: 'rope' }],
  ['itemSet', () => base(), { query: 'rations', qty: 7 }],
  ['itemUpdate', () => base(), { id: 'rope', fields: { note: '50 ft', tracked: true } }],
  ['itemRemove', () => base(), { query: 'Ring of Protection' }],
  ['attune', () => base(), { query: 'ring' }],
  ['attune', () => after(base(), ['attune', { query: 'ring' }]), { query: 'ring', on: false }],
  ['drinkPotion', () => after(base(), ['damage', { amount: 12 }]), {}],
  ['shoot', () => base(), { n: 2, ammo: 'arrows' }],
  ['combatStart', () => base(), { init: 17 }],
  ['combatRound', () => after(base(), ['combatStart', {}], ['effectAdd', { id: 'e1', name: 'Bless', rounds: 1 }]), {}],
  ['combatFlag', () => after(base(), ['combatStart', {}]), { key: 'sneak' }],
  ['combatEnd', () => after(base(), ['combatStart', {}], ['shoot', { n: 4 }], ['damage', { amount: 3 }]), {}],
  ['effectAdd', () => base(), { id: 'e2', name: 'Bless', rounds: 10 }],
  ['effectAdd', () => base(), { id: 'e3', name: 'Mage Armor' }],
  ['effectRemove', () => after(base(), ['effectAdd', { id: 'e4', name: 'Bless', rounds: 10 }]), { id: 'e4' }],
  ['sessionStart', () => base(), { number: 4, date: '2026-12-05' }],
  ['sessionEnd', () => after(base(), ['sessionStart', { number: 4, date: '2026-12-05' }]), {}],
  ['levelUp', () => fighter(2), {}],
  ['levelUp', () => fighter(3), { classId: 'wizard' }],
  ['levelUp', () => base({ classes: [{ id: 'rogue', level: 4, subclass: 'thief' }] }), { hp: 'roll', roll: 6 }],
  ['levelUp', () => base({ classes: [], hp: 20, ac: 14 }), { hp: 7 }],
  ['setField', () => base(), { path: 'abilities.cha', value: 14 }],
  ['setField', () => base(), { path: 'ac', value: 17 }],
  // 2.0 (chantier B1)
  ['bonus', () => base(), { id: 'b1', target: 'speed', value: 10, label: 'Boots' }],
  ['bonus', () => after(base(), ['bonus', { id: 'b2', target: 'ac', value: 1 }]), { id: 'b2', op: 'remove' }],
  ['bonus', () => base({ acBonus: 2 }), { id: 'legacy-acBonus', label: 'Ring' }],
  ['itemEquip', () => after(base(), ['itemAdd', { id: 'cm', name: 'Cotte de mailles', nameEn: 'Chain Mail', cat: 'armor', armor: { type: 'heavy', base: 16, str: 13 } }]), { id: 'cm' }],
  ['armorLink', () => base({ armor: { name: 'Armure de cuir clouté', base: 12, type: 'light' }, shield: 2 }), {}],
  ['itemCharges', () => after(base(), ['itemAdd', { id: 'wand', name: 'Baguette', nameEn: 'Wand', cat: 'magic', charges: { max: 7, reset: 'long' } }]), { id: 'wand', op: 'use', n: 2 }],
  ['throwWeapon', () => after(base(), ['itemAdd', { id: 'dg', name: 'Dagues', nameEn: 'Daggers', qty: 3, cat: 'weapon' }], ['combatStart', {}]), { id: 'dg', n: 2 }],
  ['pickUp', () => after(base(), ['itemAdd', { id: 'dg', name: 'Dagues', nameEn: 'Daggers', qty: 3, cat: 'weapon' }], ['combatStart', {}], ['throwWeapon', { id: 'dg', n: 2 }], ['combatEnd', {}]), { id: 'dg' }],
  ['feature', () => after(fighter(5), ['damage', { amount: 10 }]), { id: 'second-wind' }],
  ['feature', () => base({ classes: [{ id: 'monk', level: 10 }] }), { id: 'patient-defense' }],
  ['feature', () => down(base({ species: 'orc' })), { id: 'relentless-endurance' }],
  ['stock', () => after(base(), ['setResource', { id: 'bread', name: 'Pain', nameEn: 'Bread', max: 6, value: 3, kind: 'stock' }]), { id: 'bread', delta: 5 }],
  ['xp', () => base(), { id: 'x1', amount: 7000, reason: 'goblins' }],
  // 2.3 (J6) : jets enregistrés
  ['rollSave', () => base(), { id: 'r1', name: 'Sneak Attack', expr: '((@rogue+1)/2)d6', kind: 'damage' }],
  ['rollRemove', () => after(base(), ['rollSave', { id: 'r2', name: 'Wild Magic', expr: '1d100' }]), { id: 'r2' }],
  // 2.4 (J4) : donner un objet à un autre personnage
  ['itemGive', () => after(base(), ['itemAdd', { id: 'gp1', name: 'Grappin', nameEn: 'Grappling Hook', qty: 2, cat: 'gear', weight: 4 }]), { id: 'gp1', n: 1, to: 'Lyra' }],
  ['itemReceive', () => base(), { item: { name: 'Corde', nameEn: 'Rope', qty: 1, cat: 'gear' }, from: 'Tobin' }],
  // 2.4 (J1) : intermèdes
  ['learn', () => base(), { kind: 'tool', id: 'smiths-tools', reason: 'Downtime' }],
  ['learn', () => base(), { kind: 'language', name: 'Elfique', nameEn: 'Elvish' }],
  ['downtime', () => base(), { title: { fr: 'Fabriquer : Épée longue', en: 'Craft: Longsword' }, days: 3, status: 'progress' }],
  // 2.5 (J3) : créatures du personnage (bloc résolu par le serveur, passé en `block`)
  ['creatureAdd', () => base(), { kind: 'familiar', ref: 'cat', block: CAT, type: 'fey' }],
  ['creatureAdd', () => withCat(), { kind: 'familiar', ref: 'wolf', block: WOLF }],
  ['creatureAdd', () => base({ classes: [{ id: 'paladin', level: 5 }] }), { kind: 'steed', level: 3, type: 'fiend', name: 'Dawn' }],
  ['creatureAdd', () => base(), { kind: 'undead', ref: 'zombie', block: ZOMBIE, count: 2 }],
  ['creatureAdd', () => druidSheet(), { kind: 'wildshape', ref: 'wolf', block: WOLF }],
  ['creatureAdd', () => base(), { kind: 'other', name: 'Mule', hp: 11, ac: 10 }],
  ['creatureRemove', () => withCat(), { id: 'cr3' }],
  ['creatureHp', () => withCat(), { id: 'cr3', op: 'damage', amount: 5 }],
  ['creatureHp', () => after(base(), ['creatureAdd', { kind: 'undead', ref: 'zombie', block: ZOMBIE }]), { id: 'cr3', op: 'damage', amount: 18 }],
  ['creatureHp', () => after(withCat(), ['creatureHp', { id: 'cr3', op: 'damage', amount: 5 }], ['creatureSet', { id: 'cr3', active: false }]), { id: 'cr3', op: 'heal', amount: 2 }],
  ['creatureHp', () => withCat(), { id: 'cr3', op: 'temp', amount: 4 }],
  ['creatureCond', () => withCat(), { id: 'cr3', conditions: ['Prone', 'poisoned'] }],
  ['creatureCond', () => after(withCat(), ['creatureCond', { id: 'cr3', cond: 'prone', on: true }]), { id: 'cr3', cond: 'prone', on: false }],
  ['creatureSet', () => after(base(), ['creatureAdd', { kind: 'steed', level: 2 }]), { id: 'cr3', level: 4, name: 'Dawn', notes: 'Saddle' }],
  ['creatureSet', () => withCat(), { id: 'cr3', active: false, ac: 13, hpMax: 3 }],
  ['feature', () => after(druidSheet(), ['creatureAdd', { kind: 'wildshape', ref: 'wolf', block: WOLF }]), { id: 'wild-shape', creature: 'cr3' }],
  // 2.8 (J7) : chronique du personnage (textes du joueur en anglais : seuls les libellés du moteur sont vérifiés)
  ['chronicle', () => base(), { op: 'add', text: 'Knighted by the queen', date: '2026-03-01', game: 'Month 3' }],
  ['chronicle', () => after(base(), ['chronicle', { op: 'add', text: 'Old line', date: '2026-03-01' }]), { op: 'remove', id: 'm3' }],
  ['chronicle', () => base(), { op: 'hide', key: 'fall:12' }],
  ['chronicle', () => after(base(), ['chronicle', { op: 'hide', key: 'fall:12' }]), { op: 'show', key: 'fall:12' }],
  ['chronicle', () => base(), { op: 'note', key: 'level:5', text: 'The storm night' }],
  // 3.0 (JO3) : réactions proposées hors tour, appliquées sur le geste du joueur
  ['reaction', () => after(base(), ['spellAdd', { spell: { id: 'shield', n: 'Shield', fr: 'Bouclier', lvl: 1 }, classId: 'wizard', prepared: true }], ['combatStart', {}]), { id: 'shield' }],
  ['reaction', () => base({ classes: [{ id: 'rogue', level: 5 }] }), { id: 'uncanny-dodge', parts: [{ n: 9, type: 'slashing' }] }],
  ['reaction', () => base({ classes: [{ id: 'monk', level: 3 }], abilities: { dex: 16 } }), { id: 'deflect', parts: [{ n: 12, type: 'piercing' }], roll: 4 }],
  ['reaction', () => after(fighter(5), ['combatStart', {}], ['combatFlag', { key: 'reaction', on: true }]), { id: 'opportunity' }],
  ['takeHit', () => fighter(5), { parts: [{ n: 5, type: 'slashing' }, { n: 3, type: 'poison' }], reason: 'Scimitar' }],
];

test('chaque action de ACTIONS a au moins un scénario bilingue', () => {
  const covered = new Set(SCENARIOS.map(([a]) => a));
  for (const a of R.ACTIONS) assert.ok(covered.has(a.name), a.name);
});

test('anglais natif : q, d et msgs de CHAQUE action sans accent ni mot français', () => {
  let nMsgs = 0;
  for (const [action, mk, args] of SCENARIOS) {
    const r = R.apply(mk(), action, args, { lang: 'en', now: NOW, rng: seq(4, 3) });
    nMsgs += r.msgs.length;
    for (const txt of texts(r)) assert.ok(isEnglish(txt), `${action} ${JSON.stringify(args)} → « ${txt} »`);
    for (const m of r.msgs) assert.ok(m.code, `${action} : message sans code`);
  }
  assert.ok(nMsgs >= 40, `assez de messages vérifiés (${nMsgs})`);
});

test('parité FR/EN : même fiche, mêmes codes et paramètres de messages, mêmes données', () => {
  for (const [action, mk, args] of SCENARIOS) {
    const s0 = mk();
    const fr = R.apply(s0, action, args, { now: NOW, rng: seq(4, 3) });
    const en = R.apply(s0, action, args, { lang: 'en', now: NOW, rng: seq(4, 3) });
    const key = `${action} ${JSON.stringify(args)}`;
    assert.deepEqual(en.sheet, fr.sheet, `${key} : fiche`);
    assert.deepEqual(en.msgs.map((m) => [m.t, m.code, m.params]), fr.msgs.map((m) => [m.t, m.code, m.params]), `${key} : messages`);
    assert.equal(en.undoable, fr.undoable, key);
    assert.deepEqual(en.data, fr.data, `${key} : data`);
    if (fr.q) assert.notEqual(en.q + en.d + en.msgs.map((m) => m.m).join(), '', key);
  }
});

test('français inchangé par défaut : sans option, lang « fr » et lang inconnue donnent le même texte', () => {
  for (const [action, mk, args] of SCENARIOS.slice(0, 20)) {
    const s0 = mk();
    const a = R.apply(s0, action, args, { now: NOW, rng: seq(4, 3) });
    const b = R.apply(s0, action, args, { lang: 'fr', now: NOW, rng: seq(4, 3) });
    const c = R.apply(s0, action, args, { lang: 'de', now: NOW, rng: seq(4, 3) });
    assert.deepEqual([b.q, b.d, b.msgs], [a.q, a.d, a.msgs]);
    assert.deepEqual([c.q, c.d, c.msgs], [a.q, a.d, a.msgs]);
  }
  assert.equal(R.apply(base(), 'longRest', {}).q, 'Long Rest (Repos long)');
  assert.equal(R.apply(base(), 'longRest', {}, { lang: 'en' }).q, 'Long Rest');
  assert.equal(R.apply(base(), 'damage', { amount: 3 }, { lang: 'en' }).q, '−3 HP');
});

test('erreurs : message anglais selon la langue, même code', () => {
  const cases = [
    ['damage', base, { amount: 'lots' }], ['damage', base, { amount: -2 }], ['heal', () => dead(base()), { amount: 3 }],
    ['deathSave', base, { result: 'success' }], ['deathSave', () => down(base()), { result: 'maybe' }], ['deathSave', () => down(base()), { roll: 25 }],
    ['spendHitDice', () => down(base()), { rolls: [2] }], ['spendHitDice', base, { rolls: [9] }], ['spendHitDice', base, { rolls: [1, 1, 1, 1, 1, 1] }],
    ['spendHitDice', () => base({ classes: [], hp: 9 }), { rolls: [1] }], ['shortRest', () => down(base()), {}], ['longRest', () => dead(base()), {}],
    ['useSlot', base, { level: 4 }], ['useSlot', base, { level: 12 }], ['useSlot', base, { pact: true }], ['recoverSlot', base, { level: 1 }],
    ['arcaneRecovery', base, { slots: { 1: 1 } }], ['magicalCunning', base, {}], ['fontOfMagic', base, { mode: 'pointsToSlot', level: 1 }],
    ['concentration', base, { on: false }], ['concentration', () => after(base(), ['condition', { id: 'stunned' }]), { spell: 'Bless' }],
    ['useResource', base, { id: 'rage' }], ['useResource', () => fighter(5), { id: 'action-surge', n: 3 }], ['setResource', () => fighter(5), { id: 'second-wind', max: 9 }],
    ['condition', base, { id: 'blinded', on: false }], ['condition', () => after(base(), ['condition', { id: 'prone' }]), { id: 'prone', on: true }],
    ['money', base, { amount: 1, unit: 'zz' }], ['money', base, { amount: 0, unit: 'gp' }], ['money', base, { amount: -9, unit: 'pp' }],
    ['convert', base, { amount: 3, from: 'sp', to: 'gp' }], ['buy', base, { name: 'Castle', cost: 900, unit: 'gp' }],
    ['itemAdd', base, { name: ' ' }], ['itemUse', base, { query: 'unicorn' }], ['itemUse', () => base({ inventory: [{ name: 'Torche', nameEn: 'Torch A' }, { name: 'Torche 2', nameEn: 'Torch B' }] }), { query: 'torch' }],
    ['itemUse', base, { query: 'rope', n: 4 }], ['itemUpdate', base, { id: 'nope', fields: {} }], ['attune', () => after(base(), ['attune', { query: 'ring' }]), { query: 'ring', on: true }],
    ['shoot', () => base({ inventory: [] }), {}], ['combatRound', base, {}], ['combatStart', () => after(base(), ['combatStart', {}]), {}],
    ['effectRemove', base, { id: 'x' }], ['sessionStart', base, {}], ['sessionEnd', base, {}],
    ['levelUp', base, { level: 9 }], ['levelUp', () => base({ classes: [], hp: 9 }), {}], ['levelUp', base, { classId: 'bard-ish' }],
    ['setField', base, { path: 'deathSaves', value: 1 }], ['setField', base, { path: 'name', value: '' }], ['revive', base, {}],
  ];
  for (const [action, mk, args] of cases) {
    const s0 = mk();
    let efr = null, een = null;
    try { R.apply(s0, action, args); } catch (e) { efr = e; }
    try { R.apply(s0, action, args, { lang: 'en' }); } catch (e) { een = e; }
    const key = `${action} ${JSON.stringify(args)}`;
    assert.ok(efr instanceof R.RuleError && een instanceof R.RuleError, `${key} : RuleError attendue`);
    assert.equal(een.code, efr.code, `${key} : même code`);
    assert.ok(een.code, `${key} : code présent`);
    assert.notEqual(een.message, efr.message, `${key} : message traduit`);
    assert.ok(isEnglish(een.message), `${key} → « ${een.message} »`);
  }
  let err = null;
  try { R.apply(base(), 'fly', {}, { lang: 'en' }); } catch (e) { err = e; }
  assert.equal(err.code, 'unknown-action'); assert.equal(err.message, 'Unknown action: "fly".');
  assert.throws(() => R.rollDice('2x6', { lang: 'en' }), /Invalid dice expression/);
  assert.throws(() => R.parseDice('2x6'), /Expression de dés invalide/);
  assert.throws(() => R.toInt('abc', 'level', 'en'), /"abc" is not a valid level\./);
});

test('libellés de derive() : en et fr partout, label() sans parenthèse française', () => {
  const s = after(base({ species: 'halfling', classes: [{ id: 'rogue', level: 5, subclass: 'thief' }], tools: [{ id: 'th', name: 'Outils de voleur', nameEn: "Thieves' Tools", ability: 'dex', prof: 1 }],
    weapons: [{ id: 'sw', name: 'Épée courte', nameEn: 'Shortsword', die: '1d6', ability: 'finesse' }] }), ['condition', { id: 'poisoned' }], ['setResource', { id: 'Wand', max: 3 }]);
  const d = R.derive(s);
  const all = [...Object.values(d.saves), ...Object.values(d.skills), ...d.conditions, ...d.resources, ...d.classes, ...d.tools, ...d.attacks, d.species];
  for (const o of all) {
    assert.ok(o.en && o.fr, JSON.stringify(o));
    assert.ok(!/\(/.test(R.label(o, 'en')) && !FR_ACCENTS.test(R.label(o, 'en')), R.label(o, 'en'));
  }
  assert.equal(R.label(d.skills.stealth, 'en'), 'Stealth'); assert.equal(R.label(d.skills.stealth), 'Discrétion');
  assert.equal(R.label(d.saves.wis, 'en'), 'Wisdom'); assert.equal(R.label(d.saves.wis, 'fr'), 'Sagesse');
  assert.equal(R.label(d.conditions[0], 'en'), 'Poisoned'); assert.equal(R.label(d.conditions[0]), 'Empoisonné');
  assert.equal(R.label(d.resources.find((r) => r.id === 'wand'), 'en'), 'Wand', 'ressource saisie : repli sur son nom');
  assert.equal(R.label(d.species, 'en'), 'Halfling'); assert.equal(R.label(d.species), 'Halfelin');
  assert.equal(R.label(d.classes[0], 'en'), 'Rogue'); assert.equal(R.label({ en: d.classes[0].subclassEn, fr: d.classes[0].subclassFr }), 'Voleur');
  assert.equal(R.label(d.attacks[0], 'en'), 'Shortsword');
  assert.equal(R.label(R.CLASS_STATS.sneakAttack, 'en'), 'Sneak Attack');
  assert.equal(R.label(R.ITEM_CATEGORIES[0], 'en'), 'Weapons');
  assert.equal(R.label({ name: 'Corde', nameEn: 'Rope' }, 'en'), 'Rope'); assert.equal(R.label({ name: 'Corde', nameEn: 'Rope' }), 'Corde');
  assert.equal(R.label(null), ''); assert.equal(R.label('Texte'), 'Texte');
  for (const k of Object.keys(d.classStats.rogue)) assert.ok(R.CLASS_STATS[k], `libellé pour ${k}`);
});

test('term() : « EN (FR) » en français bilingue, « FR » en style french, « EN » en anglais', () => {
  assert.equal(R.term('Sneak Attack', 'Attaque sournoise'), 'Sneak Attack (Attaque sournoise)');
  assert.equal(R.term('Sneak Attack', 'Attaque sournoise', 'fr', 'bilingual'), 'Sneak Attack (Attaque sournoise)');
  assert.equal(R.term('Sneak Attack', 'Attaque sournoise', 'fr', 'french'), 'Attaque sournoise');
  assert.equal(R.term('Sneak Attack', 'Attaque sournoise', 'en'), 'Sneak Attack');
  assert.equal(R.term('Sneak Attack', 'Attaque sournoise', 'en', 'french'), 'Sneak Attack');
  assert.equal(R.term('Initiative', 'Initiative'), 'Initiative');
  assert.equal(R.term('', 'Seulement FR'), 'Seulement FR'); assert.equal(R.term('Only EN', '', 'fr', 'french'), 'Only EN');
  for (const c of R.CONDITIONS) assert.ok(!/\(/.test(R.term(c.en, c.fr, 'en')));
});

test('actionLabel() : libellé court de chaque action en anglais et en français', () => {
  for (const a of R.ACTIONS) {
    assert.equal(R.actionLabel(a.name, 'en'), a.en);
    assert.equal(R.actionLabel(a.name), a.fr);
    assert.ok(isEnglish(a.en), a.en);
  }
  assert.equal(R.actionLabel('longRest', 'en'), 'Long Rest');
  assert.equal(R.actionLabel('nope', 'en'), 'nope');
});

test('ACTIONS en anglais : libellés et arguments exposés au connecteur sans français', () => {
  for (const a of R.ACTIONS) {
    for (const txt of [R.actionLabel(a.name, 'en'), R.actionArgs(a.name, 'en'), a.args, a.en]) assert.ok(isEnglish(txt) && !/\b(ou|niveau|nombre|et)\b/i.test(txt), `${a.name} → « ${txt} »`);
    assert.equal(R.actionArgs(a.name, 'en'), R.actionArgs(a.name, 'fr'), 'arguments neutres');
  }
  assert.equal(R.actionArgs('damage'), 'amount, type?, crit?, reason?, resist?, vuln?');
  assert.equal(R.actionArgs('nope'), '');
});

test('parseur anglais natif : le vocabulaire de table attendu donne une action utilisable', () => {
  const cases = {
    '-7 goblin': ['damage', { amount: 7, crit: false, reason: 'goblin' }], 'heal 8': ['heal', { amount: 8, reason: '' }],
    '+12 gp': ['money', { amount: 12, unit: 'gp', reason: '' }], 'short rest': ['shortRest', {}], 'long rest': ['longRest', { ration: true }],
    'use potion of healing': ['potion', {}], 'cond + poisoned': ['condition', { id: 'poisoned', on: true }], 'insp on': ['inspiration', { on: true }],
    'death save success': ['deathSave', { result: 'success' }], 'spend 2 hit dice': ['spendHitDice', { count: 2 }], 'spend a hit die': ['spendHitDice', { count: 1 }],
    'slot 2': ['useSlot', { level: 2 }], undo: ['undo', {}], 'level up': ['levelUp', {}], 'gain 5 temp hp': ['tempHp', { amount: 5 }],
    'take 7 fire damage': ['damage', { amount: 7, crit: false, reason: 'fire damage' }], 'spend 2 sorcery points': ['useResource', { id: 'sorcery-points', n: 2 }],
    'use second wind': ['useResource', { id: 'second-wind', n: 1 }], 'end my turn': ['combatRound', {}], 'no longer prone': ['condition', { id: 'prone', on: false }],
    "i'm poisoned": ['condition', { id: 'poisoned', on: true }], 'concentration off': ['concentration', { on: false }], 'pact slot': ['useSlot', { pact: true }],
  };
  for (const [txt, [c, args]] of Object.entries(cases)) assert.deepEqual(R.parseCommand(txt, 'en'), { c, args }, txt);
  // Enchaînement en anglais sur une fiche réelle, sorties en anglais.
  let s = R.newSheet({ name: 'Pip', species: 'halfling', classes: [{ id: 'fighter', level: 3 }], abilities: { con: 14 } });
  for (const txt of ['-7 goblin', 'cond + poisoned', 'use second wind', 'spend 2 hit dice', 'insp on', 'short rest', 'long rest', 'level up']) {
    const cmd = R.parseCommand(txt, 'en', { sheet: s });
    const r = R.apply(s, cmd.c, cmd.args, { lang: 'en', rng: () => 5, now: NOW });
    for (const x of texts(r)) assert.ok(isEnglish(x), `${txt} → ${x}`);
    s = r.sheet;
  }
  assert.equal(s.level, 4);
});

test('aide : version anglaise native et version française, mêmes entrées', () => {
  const en = R.helpFor('en'), fr = R.helpFor('fr');
  assert.equal(en.length, fr.length); assert.ok(en.length >= 20);
  for (const [ex, desc] of en) { assert.ok(isEnglish(ex) && isEnglish(desc), `${ex} — ${desc}`); }
  for (const [ex] of en) {
    const first = ex.split(' / ')[0].replace('…', 'x');
    assert.notEqual(R.parseCommand(first, 'en')?.c, 'unknown', `exemple d’aide compris : ${first}`);
  }
  assert.ok(fr.some(([, d]) => /Dégâts/.test(d)));
  assert.equal(R.helpFor('xx'), fr);
});

test('dés et monnaie en anglais : note de Luck, bourse en gp/sp, conversion en cp', () => {
  const r = R.rollDice('1d20', { luck: true, rng: seq(1, 15), lang: 'en' });
  assert.equal(r.nat, 15); assert.equal(r.notes[0], 'Luck: rerolled a 1 → 15');
  assert.equal(R.rollDice('1d20', { luck: true, rng: seq(1, 15) }).notes[0], 'Luck (Chance) : 1 relancé → 15');
  assert.equal(R.moneyStr({ gp: 18, sp: 5 }, 'en'), '18 gp · 5 sp'); assert.equal(R.moneyStr({ gp: 18, sp: 5 }), '18 po · 5 pa');
  assert.equal(R.moneyStr({}, 'en'), '0 gp'); assert.equal(R.cpStr(123, 'en'), '1 gp 2 sp 3 cp');
  assert.throws(() => R.pay({ gp: 1 }, 500, 'en'), /Not enough money: you need 5 gp, the purse holds 1 gp\./);
  assert.equal(R.newSheet({}, { lang: 'en' }).name, 'Unnamed'); assert.equal(R.newSheet({}).name, 'Sans nom');
});

test('dégâts typés : la résistance du nain au poison (SRD 5.2.1) ; Wild Shape donne des PV temporaires', () => {
  const saz = R.newSheet({ name: 'Saz', species: 'dwarf', classes: [{ id: 'druid', level: 4 }] });
  const hp = saz.hp.current;
  const r = R.apply(saz, 'damage', { amount: 10, reason: 'poison' });
  assert.equal(r.sheet.hp.current, hp - 5);
  assert.ok(r.msgs.some((m) => m.code === 'species-resistance'));
  assert.equal(R.apply(saz, 'damage', { amount: 10, type: 'piercing' }).sheet.hp.current, hp - 10);
  assert.equal(R.apply(saz, 'damage', { amount: 10, type: 'Poison' }, { lang: 'en' }).sheet.hp.current, hp - 5);
  // 2.0 (audit B6, SRD 5.2.1 p. 43) : les PV temporaires viennent en prenant une forme (aptitude), pas à chaque dépense
  const ws = R.apply(saz, 'useResource', { id: 'wild-shape' });
  assert.equal(ws.sheet.hp.temp, 0);
  assert.ok(ws.msgs.some((m) => m.offer?.args?.id === 'wild-shape'));
  assert.equal(R.apply(saz, 'feature', { id: 'wild-shape' }).sheet.hp.temp, 4);
  assert.deepEqual(R.parseCommand('wildshape'), { c: 'feature', args: { id: 'wild-shape' } });
});

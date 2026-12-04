// Chantier G1 « Personnage » : logique pure de l'interface (propositions, objets v2, objets de la campagne et du SRD,
// bonus, détail des calculs, réserves, port), sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';
import {
  offersOf, CONFIRM_CODES, toGp, bestUnit, fmtWeight, carryInfo, itemArgs, itemFormValues, bonusWhen, srdGearProfile, plainLinks,
  itemFromEntry, itemFromLoot, srdItemArgs, srdSearch, bonusTargets, bonusTargetLabel, bonusValueText, explainRows, stockGauge,
} from '../../web/src/views/_g1-logic.js';

const data = (f) => JSON.parse(fs.readFileSync(new URL(`../../web/data/${f}`, import.meta.url), 'utf8'));

test('propositions : seules les questions « offer-… » deviennent des boutons ; confirmation des erreurs à confirmer', () => {
  const msgs = [
    { t: 'danger', m: 'Tombe à 0 PV', code: 'down' },
    { t: 'info', m: 'Relentless Endurance : rester à 1 PV ?', code: 'offer-relentless-endurance', offer: { action: 'feature', args: { id: 'relentless-endurance' } } },
    { t: 'info', m: 'Pour prendre une forme…', code: 'hint-wild-shape', offer: { action: 'feature', args: { id: 'wild-shape' } } },
  ];
  assert.deepEqual(offersOf(msgs), [{ code: 'offer-relentless-endurance', text: 'Relentless Endurance : rester à 1 PV ?', action: 'feature', args: { id: 'relentless-endurance' } }]);
  assert.deepEqual(offersOf(null), []);
  assert.ok(CONFIRM_CODES.includes('hp-full') && CONFIRM_CODES.includes('points-capped'));
  // de vraies propositions du moteur : un orc tombe à 0 PV
  const s = R.newSheet({ name: 'Mass', species: 'orc', class: 'monk', level: 3 });
  const r = R.apply(s, 'damage', { amount: s.hp.max });
  const of = offersOf(r.msgs);
  assert.equal(of.length, 1);
  const r2 = R.apply(r.sheet, of[0].action, of[0].args);
  assert.equal(r2.sheet.hp.current, 1, '« Oui » rejoue l’action proposée');
});

test('pièces et poids : valeur dans n’importe quelle pièce, meilleure pièce pour l’afficher, capacité de port', () => {
  assert.equal(toGp('5', 'sp'), 0.5);
  assert.equal(toGp('3', 'cp'), 0.03);
  assert.equal(toGp('2', 'pp'), 20);
  assert.equal(toGp('', 'gp'), null);
  assert.deepEqual(bestUnit(0.5), [5, 'sp']);
  assert.deepEqual(bestUnit(0.03), [3, 'cp']);
  assert.deepEqual(bestUnit(15), [15, 'gp']);
  assert.equal(fmtWeight(0.5, 'fr'), '0,5 lb');
  assert.equal(fmtWeight(0.5, 'en'), '0.5 lb');
  assert.deepEqual(carryInfo({ weight: 100, capacity: 120, drag: 240 }), { weight: 100, capacity: 120, drag: 240, pct: 83, tone: 'warn' });
  assert.equal(carryInfo({ weight: 130, capacity: 120 }).tone, 'bad');
  // le moteur : For 8 × 15 = 120 lb (SRD p. 178) ; 50 pièces = 1 lb
  const d = R.derive(R.newSheet({ name: 'T', abilities: { str: 8 }, class: 'rogue', money: { gp: 50 }, inventory: [{ name: 'Corde', qty: 2, weight: 5 }] }));
  assert.deepEqual([d.carry.weight, d.carry.capacity, d.carry.drag], [11, 120, 240]);
});

test('objet personnalisé : formulaire → arguments du moteur (arme, armure, charges, effets déclarés), erreurs', () => {
  const { args, errors } = itemArgs({
    name: ' Épée de Valombre ', qty: '1', cat: 'weapon', value: '25', unit: 'pp', weight: '3', desc: 'Forgée à **Valombre**.', note: '', rarity: 'rare', attunement: true,
    chargesOn: true, chargesMax: '3', chargesValue: '', chargesReset: 'long',
    isWeapon: true, wDie: '1d8', wVersatile: '1D10', wType: 'slashing', wProps: ['finesse', 'bogus'], wCategory: 'martial', wKind: 'melee', wRange: '', wMastery: 'sap', wMagic: '1', wAbility: '',
    isArmor: false, bonuses: [{ target: 'save.wis', value: '+1', label: 'Lueur', when: 'attuned' }, { target: 'resist.necrotic', value: '', when: 'both' }, { target: 'damage', value: '1d6', when: 'equipped' }],
  });
  assert.deepEqual(errors, []);
  assert.equal(args.name, 'Épée de Valombre');
  assert.equal(args.value, 250, '25 pp = 250 po');
  assert.deepEqual(args.charges, { max: 3, value: 3, reset: 'long' });
  assert.deepEqual(args.weapon, { die: '1d8', versatile: '1d10', dmgType: 'slashing', props: ['finesse', 'versatile'], category: 'martial', kind: 'melee', mastery: 'sap', magic: 1 });
  assert.equal(args.armor, null, 'case décochée à l’ajout : pas de profil d’armure deviné');
  assert.deepEqual(args.bonuses, [
    { target: 'save.wis', value: 1, label: 'Lueur', requires: { attuned: true } },
    { target: 'resist.necrotic', value: 1, requires: { equipped: true, attuned: true } },
    { target: 'damage', value: '1d6', requires: { equipped: true } },
  ]);
  // le moteur accepte tout, sans « champs ignorés » (B-01)
  const s = R.newSheet({ name: 'T', class: 'fighter', level: 3, abilities: { str: 16 } });
  const r = R.apply(s, 'itemAdd', { id: 'o1', ...args, equipped: true });
  assert.ok(!r.msgs.some((m) => m.code === 'fields-ignored'), JSON.stringify(r.msgs));
  const atk = R.derive(r.sheet).attacks.find((a) => a.itemId === 'o1');
  assert.equal(atk.hit, 3 + 2 + 1, 'For + maîtrise + bonus magique déclaré');
  assert.equal(atk.dmg, '1d8+4+1d6', 'dé de l’arme + For + magie, dés déclarés');
  // erreurs
  assert.deepEqual(itemArgs({ name: '', qty: '0' }).errors, ['name', 'qty']);
  assert.deepEqual(itemArgs({ name: 'X', isWeapon: true, wDie: 'beaucoup' }).errors, ['die']);
  assert.deepEqual(itemArgs({ name: 'X', bonuses: [{ target: 'ac', value: '0' }] }).errors, ['bonus']);
  assert.deepEqual(itemArgs({ name: 'X', chargesOn: true, chargesMax: '' }).errors, ['charges']);
  // modification : un bloc décoché efface le champ (null), une valeur vidée aussi
  const u = itemArgs({ name: 'X', qty: '2', value: '', weight: '', isWeapon: false, isArmor: false, chargesOn: false }, { update: true }).args;
  assert.deepEqual([u.value, u.weight, u.weapon, u.armor, u.charges, u.rarity, u.attunement, u.desc], [null, null, null, null, null, null, false, '']);
});

test('objet personnalisé : aller-retour formulaire ↔ objet (rien ne se perd)', () => {
  const it = { id: 'o2', name: 'Cuir de wyverne', nameEn: 'Wyvern Leather', qty: 1, cat: 'armor', value: 0.5, weight: 12, desc: 'Écailles', note: 'cadeau', tracked: false, rarity: 'uncommon', attunement: true,
    armor: { type: 'medium', base: 13, maxDex: 3, magic: 1, stealth: true }, charges: { value: 1, max: 2, reset: 'manual' } };
  const b = [{ id: 'b1', target: 'speed', value: 10, label: 'Ailes', requires: { equipped: true, attuned: true }, itemId: 'o2', source: 'item' }];
  const v = itemFormValues(it, b, 'fr');
  assert.deepEqual([v.value, v.unit], [5, 'sp']);
  assert.equal(v.bonuses[0].when, 'both');
  const { args, errors } = itemArgs(v, { update: true });
  assert.deepEqual(errors, []);
  assert.deepEqual(args.armor, { type: 'medium', base: 13, maxDex: 3, stealth: true, magic: 1 });
  assert.deepEqual(args.charges, { max: 2, value: 1, reset: 'manual' });
  assert.equal(args.value, 0.5);
  assert.deepEqual(args.bonuses, [{ target: 'speed', value: 10, label: 'Ailes', requires: { equipped: true, attuned: true }, id: 'b1' }]);
  assert.equal(bonusWhen({}), 'always');
  assert.deepEqual(srdGearProfile('Épée longue').weapon.versatile, '1d10');
  assert.deepEqual(srdGearProfile('Chain Mail').armor, { srd: 'chain-mail', type: 'heavy', base: 16, str: 13, stealth: true });
});

test('« Prendre » : fiche « objet » du wiki (chantier H) et ligne de butin → objet du sac avec entryId', () => {
  const e = { id: 'E1', title: 'Cape de Valombre', body: 'Tissée à [[entry:abcdefghijkl|Valombre]], voir [[Lune]].', data: { nameEn: 'Valombre Cloak', magic: true,
    item: { cat: 'magic', rarity: 'uncommon', attunement: true, attunementNote: 'par un elfe', weight: 1, value: 400, charges: { max: 3, reset: 'long' }, bonuses: [{ target: 'ac', value: 1, requires: { attuned: true } }, { target: 'x' }] } } };
  const a = itemFromEntry(e);
  assert.deepEqual(a, { name: 'Cape de Valombre', qty: 1, nameEn: 'Valombre Cloak', cat: 'magic', rarity: 'uncommon', attunement: true, weight: 1, value: 400,
    charges: { max: 3, value: 3, reset: 'long' }, bonuses: [{ target: 'ac', value: 1, requires: { attuned: true } }], desc: 'Tissée à Valombre, voir Lune.\n\npar un elfe', entryId: 'E1' });
  assert.equal(plainLinks('[[entry:abcdefghijkl]] x'), ' x');
  // données posées directement dans data (tolérance), sans effet déclaré : rien d'inventé
  const b = itemFromEntry({ id: 'E2', title: 'Bâton', body: '', data: { weapon: { die: '1d6', dmgType: 'bludgeoning' } } });
  assert.deepEqual([b.cat, b.weapon.die, b.bonuses, b.entryId], ['weapon', '1d6', undefined, 'E2']);
  // le moteur l'accepte tel quel
  const s = R.apply(R.newSheet({ name: 'T' }), 'itemAdd', a);
  assert.ok(!s.msgs.some((m) => m.code === 'fields-ignored'));
  assert.equal(s.sheet.inventory[0].entryId, 'E1');
  assert.equal(s.sheet.bonuses.length, 1);
  // butin : ligne liée à une fiche « objet » (Donner du MJ) ou ligne simple
  const loot = { id: 'L1', data: { items: [{ name: 'Lingot de platine', qty: 4, value: 200 }, { name: 'Cape', qty: 1, entryId: 'E1', magic: true }] } };
  assert.deepEqual(itemFromLoot(loot, 0), { name: 'Lingot de platine', qty: 4, cat: 'treasure', entryId: 'L1', value: 200 });
  assert.deepEqual(itemFromLoot(loot, 1), { entryId: 'E1', qty: 1, fromLoot: 'L1' });
  assert.equal(itemFromLoot(loot, 5), null);
});

test('SRD : ajout rapide (poids, prix, profil), objets magiques sans effets devinés, recherche FR/EN', () => {
  const equip = data('srd-equipement.json'), magic = data('srd-objets.json');
  const find = (list, n) => list.find((x) => x.n === n);
  const ls = srdItemArgs(find(equip, 'Longsword'), 'equip', 'fr');
  assert.deepEqual([ls.name, ls.nameEn, ls.cat, ls.weight, ls.value, ls.weapon.die, ls.weapon.versatile, ls.weapon.mastery], ['Épée longue', 'Longsword', 'weapon', 3, 15, '1d8', '1d10', 'sap']);
  const cm = srdItemArgs(find(equip, 'Chain Mail'), 'equip', 'en');
  assert.deepEqual([cm.name, cm.nameEn, cm.cat, cm.weight, cm.armor.base, cm.armor.str], ['Cotte de mailles', 'Chain Mail', 'armor', 55, 16, 13], 'le nom français reste pour les joueurs FR');
  const ra = srdItemArgs(find(equip, 'Rations'), 'equip');
  assert.deepEqual([ra.cat, ra.value, ra.weight], ['consumable', 0.5, 2]);
  const cl = srdItemArgs(find(magic, 'Cloak of Protection'), 'magic');
  assert.deepEqual([cl.cat, cl.rarity, cl.attunement, cl.bonuses], ['magic', 'uncommon', true, undefined], 'le +1 de la cape est déclaré par le joueur, pas deviné');
  assert.equal(srdItemArgs(find(magic, 'Weapon, +1, +2, or +3'), 'magic').rarity, 'varies');
  const hits = srdSearch(equip, 'dague');
  assert.equal(hits[0].rec.n, 'Dagger');
  assert.equal(srdSearch(equip, 'rope')[0].score, 0);
  assert.equal(srdSearch(equip, 'é').length, 0, 'au moins deux lettres');
});

test('bonus : toutes les cibles proposées sont acceptées par le moteur ; libellés et valeurs', () => {
  const ids = bonusTargets().flatMap((g) => g.items.map(([id]) => id));
  assert.ok(ids.length > 40);
  for (const id of ids) assert.ok(R.isBonusTarget(id), id);
  assert.deepEqual(bonusTargetLabel('save.int'), { en: 'Intelligence saving throw', fr: 'Sauvegarde d’Intelligence' });
  assert.equal(bonusTargetLabel('resist.acid').fr, 'Résistance aux dégâts d’acide');
  assert.equal(bonusValueText({ target: 'speed', value: 10 }, 'fr'), '+3\u00a0m', 'espace insécable avant l’unité (J-08)');
  assert.equal(bonusValueText({ target: 'speed', value: 10 }, 'en'), '+10\u00a0ft');
  assert.equal(bonusValueText({ target: 'ac', value: -1 }), '−1');
  assert.equal(bonusValueText({ target: 'damage', value: '1d6' }), '+1d6');
  assert.equal(bonusValueText({ target: 'resist.fire', value: 1 }), '');
});

test('détail des calculs : CA, vitesse (mètres en français), initiative avec l’épuisement, sauvegardes, DD de sort', () => {
  const s = R.apply(R.newSheet({ name: 'Mass', species: 'orc', class: 'monk', level: 5, abilities: { dex: 18, wis: 12 } }), 'bonus', { target: 'speed', value: 20 }, { gm: true }).sheet;
  const d = R.derive({ ...s, exhaustion: 1 });
  const sp = explainRows(d, 'speed', 'fr');
  assert.equal(sp.line, '9 (Orc) + 3 (Déplacement sans armure) + 6 (Accordé par le MJ) − 1,5 (Épuisement 1) = 16,5 m');
  assert.equal(explainRows(d, 'speed', 'en').line, '30 (Orc) + 10 (Unarmored Movement) + 20 (Granted by the GM) − 5 (Exhaustion 1) = 55 ft');
  const ac = explainRows(d, 'ac', 'fr');
  assert.equal(ac.total, 15);
  assert.equal(ac.parts.reduce((t, p) => t + p.value, 0), 15);
  const ini = explainRows(d, 'init', 'en');
  assert.equal(ini.total, 2, 'Dex +4, exhaustion 1: −2');
  assert.match(ini.line, /Exhaustion 1/);
  assert.equal(explainRows(d, 'save.dex', 'fr').total, d.saves.dex.bonus);
  assert.equal(explainRows(R.derive(R.newSheet({ name: 'Z', class: 'wizard', abilities: { dex: 10 } })), 'init', 'fr').line, '+0 (Dextérité) = +0', 'une valeur nulle reste expliquée (modificateur signé, J-26)');
  const wiz = R.derive(R.apply(R.newSheet({ name: 'W', class: 'wizard', level: 3, abilities: { int: 16 } }), 'bonus', { target: 'spellDc', value: 1, label: 'Pierre' }).sheet);
  const dc = explainRows(wiz, 'spellDc', 'fr');
  assert.equal(dc.total, 8 + 3 + 2 + 1);
  assert.equal(dc.line, '8 (Base) + 3 (Intelligence) + 2 (Bonus de maîtrise) + 1 (Pierre) = 14');
  assert.equal(explainRows(R.derive(R.newSheet({ name: 'F', class: 'fighter' })), 'spellDc'), null);
});

test('réserves : jauge plafonnée, au-delà du plafond, vide', () => {
  assert.deepEqual(stockGauge({ value: 3, max: 6 }), { pct: 50, over: false, empty: false });
  assert.deepEqual(stockGauge({ value: 9, max: 6 }), { pct: 100, over: true, empty: false });
  assert.deepEqual(stockGauge({ value: 0, max: 6 }), { pct: 0, over: false, empty: true });
});

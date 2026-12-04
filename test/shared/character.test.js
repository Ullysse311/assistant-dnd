/* Fiche générique : création, valeurs dérivées, actions pures (repos, dégâts, concentration, sorts, argent, niveau…). */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { tobin, game, withRolls, deepFreeze, SEED } from './fixtures/tobin.js';

const mk = (o) => game(R.newSheet(o));
const has = (s, id) => s.conditions.some((c) => c.id === id);
const codes = (r) => r.msgs.map((m) => m.code);

// ------------------------------------------------------------ création, contrat, immuabilité
test('suivi léger : juste PV et CA, et les actions de base fonctionnent', () => {
  const g = mk({ name: 'Garde', hp: 22, ac: 15 });
  assert.equal(g.s.ac, 15); assert.equal(g.s.acMode, 'manual'); assert.deepEqual(g.s.hp, { current: 22, max: 22, temp: 0 });
  assert.deepEqual(g.s.classes, []); assert.equal(g.s.level, 1);
  const d = R.derive(g.s);
  assert.equal(d.ac, 15); assert.equal(d.pb, 2); assert.equal(d.init, 0); assert.deepEqual(d.slots, []);
  g.do('damage', { amount: 12 });
  assert.equal(R.hpState(g.s), 'bloodied');
  g.do('heal', { amount: 3 });
  assert.equal(g.s.hp.current, 13);
  assert.throws(() => g.do('spendHitDice', { rolls: [4] }), /Aucun dé de vie/);
  assert.throws(() => g.do('levelUp'), R.RuleError, 'suivi léger : PV à indiquer');
  g.do('levelUp', { hp: 6 });
  assert.equal(g.s.level, 2); assert.equal(g.s.hp.max, 28);
});

test('contrat de la fiche : champs de premier niveau attendus par le serveur', () => {
  const s = tobin();
  for (const k of ['hp', 'deathSaves', 'conditions', 'exhaustion', 'inspiration', 'classes', 'level', 'species', 'name', 'abilities', 'ac', 'speed', 'money', 'inventory', 'slots', 'pactSlots', 'resources', 'concentration', 'hitDice', 'notes']) assert.ok(k in s, k);
  assert.deepEqual(Object.keys(s.hp).sort(), ['current', 'max', 'temp']);
  assert.deepEqual(Object.keys(s.deathSaves).sort(), ['failure', 'stable', 'success']);
  assert.deepEqual(Object.keys(s.money).sort(), ['cp', 'ep', 'gp', 'pp', 'sp']);
  assert.deepEqual(Object.keys(s.inventory[0]).filter((k) => k !== 'value').sort(), ['cat', 'id', 'name', 'nameEn', 'note', 'qty', 'tracked']);
  const cl = R.newSheet({ name: 'C', class: 'cleric', level: 3 });
  assert.deepEqual(cl.slots, { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } });
  assert.deepEqual(Object.keys(cl.resources['channel-divinity']).sort(), ['auto', 'max', 'name', 'nameEn', 'recover', 'used']);
  assert.equal(JSON.stringify(JSON.parse(JSON.stringify(s))), JSON.stringify(s), 'fiche sérialisable en JSON');
});

test('aucune action ne modifie la fiche d’entrée (fiche gelée)', () => {
  const s0 = deepFreeze(R.newSheet({ name: 'Ilse', class: 'wizard', level: 5, abilities: { con: 14, int: 18 }, inventory: [{ name: 'Rations', qty: 3, tracked: true }], money: { gp: 10 } }));
  const before = JSON.stringify(s0);
  const steps = [['damage', { amount: 5 }], ['tempHp', { amount: 3 }], ['useSlot', { level: 2 }], ['concentration', { spell: 'Hâte' }], ['condition', { id: 'poisoned' }],
    ['money', { amount: -3, unit: 'gp' }], ['itemUse', { query: 'rations' }], ['exhaustion', { delta: 1 }], ['useResource', { id: 'arcane-recovery' }], ['levelUp', {}], ['shortRest', { rolls: [3] }], ['longRest', { ration: true }]];
  for (const [a, args] of steps) {
    const r = R.apply(s0, a, args);
    assert.notEqual(r.sheet, s0);
    assert.equal(typeof r.q, 'string');
  }
  assert.equal(JSON.stringify(s0), before);
});

test('PV par défaut : maximum du dé au niveau 1, puis valeur fixe + Con ; Ténacité naine', () => {
  assert.equal(R.newSheet({ name: 'F', class: 'fighter', level: 1, abilities: { con: 14 } }).hp.max, 12);
  assert.equal(R.newSheet({ name: 'F', class: 'fighter', level: 3, abilities: { con: 14 } }).hp.max, 12 + 8 + 8);
  assert.equal(R.newSheet({ name: 'N', class: 'cleric', level: 2, species: 'Nain', abilities: { con: 12 } }).hp.max, 9 + 6 + 2);
  assert.equal(R.newSheet({ name: 'S', class: 'sorcerer', level: 3, subclass: 'draconic-sorcery' }).hp.max, 6 + 4 + 4 + 3, 'Résistance draconique');
  const partial = R.newSheet({ name: 'P', class: 'rogue', level: 2, hp: { current: 4 } });
  assert.equal(partial.hp.max, 8 + 5); assert.equal(partial.hp.current, 4);
});

test('hpState : unhurt, hurt, bloodied (≤ moitié), down, dead', () => {
  const g = mk({ name: 'X', hp: 20, ac: 10 });
  assert.equal(R.hpState(g.s), 'unhurt');
  g.do('damage', { amount: 9 }); assert.equal(R.hpState(g.s), 'hurt');
  g.do('damage', { amount: 1 }); assert.equal(R.hpState(g.s), 'bloodied');
  g.do('damage', { amount: 10 }); assert.equal(R.hpState(g.s), 'down');
  g.do('deathSave', { result: 'nat1' }); g.do('deathSave', { result: 'failure' });
  assert.equal(R.hpState(g.s), 'dead');
  assert.equal(R.derive(g.s).dead, true);
});

// ------------------------------------------------------------ dégâts, mort, concentration
test('dégâts massifs depuis tous les PV : mort ; soins refusés, retour à la vie possible', () => {
  const g = mk({ name: 'Y', hp: 12, ac: 10 });
  g.do('setHp', { value: 6 });
  const r = g.do('damage', { amount: 18 }); // exemple du SRD : 12 restants = PV max
  assert.ok(codes(r).includes('massive-damage'));
  assert.equal(R.hpState(g.s), 'dead');
  assert.throws(() => g.do('heal', { amount: 5 }), R.RuleError);
  assert.throws(() => g.do('damage', { amount: 1 }), R.RuleError);
  g.do('revive', { hp: 1 });
  assert.equal(g.s.hp.current, 1); assert.equal(R.hpState(g.s), 'bloodied');
  assert.throws(() => g.do('revive'), R.RuleError);
  const g2 = mk({ name: 'Z', hp: 12, ac: 10 });
  g2.do('setHp', { value: 6 });
  g2.do('damage', { amount: 17 }); // 11 restants < 12
  assert.equal(R.hpState(g2.s), 'down'); assert.ok(has(g2.s, 'unconscious'));
});

test('résistance et vulnérabilité : moitié arrondie à l’inférieur, double', () => {
  const g = mk({ name: 'R', hp: 30, ac: 10 });
  g.do('damage', { amount: 7, resist: true });
  assert.equal(g.s.hp.current, 27);
  g.do('damage', { amount: 4, vuln: true });
  assert.equal(g.s.hp.current, 19);
});

test('concentration : DD max(10, moitié des dégâts), plafonné à 30, avec le bonus de sauvegarde de Con', () => {
  const g = mk({ name: 'Cléo', class: 'cleric', level: 5, abilities: { con: 14 }, hp: 200 });
  g.do('concentration', { spell: 'Bénédiction' });
  let r = g.do('damage', { amount: 7 });
  let m = r.msgs.find((x) => x.code === 'concentration-save');
  assert.equal(m.params.dc, 10); assert.equal(m.params.bonus, 2); assert.match(m.m, /DD 10/);
  r = g.do('damage', { amount: 31 });
  assert.equal(r.msgs.find((x) => x.code === 'concentration-save').params.dc, 15);
  r = g.do('damage', { amount: 70 });
  m = r.msgs.find((x) => x.code === 'concentration-save');
  assert.equal(m.params.dc, 30);
  assert.deepEqual(g.s.concentration.spell, 'Bénédiction', 'la sauvegarde se fait à la table');
  const w = mk({ name: 'W', class: 'wizard', level: 1, abilities: { con: 10 }, hp: 30 });
  w.do('concentration', { spell: 'Bouclier' });
  w.do('tempHp', { amount: 10 });
  r = w.do('damage', { amount: 4 });
  assert.ok(codes(r).includes('concentration-save'), 'même si les PV temporaires absorbent tout');
});

test('concentration : rompue par Incapable d’agir ou 0 PV, remplacée par un autre sort, interdite si neutralisé', () => {
  const g = mk({ name: 'D', class: 'druid', level: 3, hp: 20 });
  g.do('concentration', { spell: 'Lueurs féeriques' });
  let r = g.do('concentration', { spell: 'Croissance d’épines' });
  assert.ok(codes(r).includes('concentration-replaced')); assert.equal(g.s.concentration.spell, 'Croissance d’épines');
  r = g.do('condition', { id: 'stunned' });
  assert.ok(codes(r).includes('concentration-lost')); assert.equal(g.s.concentration, null);
  assert.throws(() => g.do('concentration', { spell: 'X' }), R.RuleError);
  g.do('condition', { id: 'stunned', on: false });
  g.do('concentration', { spell: 'Y' });
  r = g.do('damage', { amount: 25 });
  assert.equal(g.s.concentration, null); assert.ok(codes(r).includes('concentration-lost'));
  assert.throws(() => R.apply(R.newSheet({ name: 'a', hp: 5 }), 'concentration', { on: false }), /Aucune concentration/);
});

test('jets contre la mort par valeur du d20 (10+ succès, 1 = 2 échecs, 20 = 1 PV) et stabilisation', () => {
  const g = mk({ name: 'M', hp: 10, ac: 10 });
  g.do('damage', { amount: 10 });
  g.do('deathSave', { roll: 14 }); g.do('deathSave', { roll: 5 });
  assert.deepEqual([g.s.deathSaves.success, g.s.deathSaves.failure], [1, 1]);
  g.do('deathSave', { roll: 1 });
  assert.equal(g.s.deathSaves.failure, 3); assert.equal(R.hpState(g.s), 'dead');
  const g2 = mk({ name: 'N', hp: 10, ac: 10 });
  g2.do('damage', { amount: 10 });
  g2.do('deathSave', { result: 'stable' });
  assert.equal(R.derive(g2.s).stable, true);
  g2.do('deathSave', { roll: 20 });
  assert.equal(g2.s.hp.current, 1); assert.ok(has(g2.s, 'prone'));
  assert.throws(() => g2.do('deathSave', { roll: 21 }), R.RuleError);
});

// ------------------------------------------------------------ repos
test('repos court : ressources « court » et « 1 au repos court », pacte ; refusé à 0 PV', () => {
  const g = mk({ name: 'B', classes: [{ id: 'fighter', level: 5 }], abilities: { con: 14 } });
  g.do('useResource', { id: 'second-wind', n: 2 }); g.do('useResource', { id: 'action-surge' });
  assert.equal(g.s.resources['second-wind'].used, 2);
  const r = g.do('shortRest');
  assert.equal(g.s.resources['second-wind'].used, 1, 'Second souffle : une utilisation');
  assert.equal(g.s.resources['action-surge'].used, 0, 'Fougue : tout');
  assert.match(r.d, /Second Wind \(Second souffle\) \+1/);
  g.do('damage', { amount: g.s.hp.current });
  assert.throws(() => g.do('shortRest'), /au moins 1 PV/);
});

test('repos court avec dés de vie dans la même action ; dés lancés par l’appli si seul le nombre est donné', () => {
  const g = mk({ name: 'H', class: 'barbarian', level: 4, abilities: { con: 16 } });
  g.do('damage', { amount: 30 });
  const before = g.s.hp.current;
  g.do('shortRest', { rolls: [7] });
  assert.equal(g.s.hp.current, before + 10); assert.equal(g.s.hitDice.d12.used, 1);
  withRolls([12, 1], () => g.do('spendHitDice', { count: 2 }));
  assert.equal(g.s.hp.current, Math.min(g.s.hp.max, before + 10 + 15 + 4));
  assert.equal(g.r.data.rolls.length, 2);
});

test('repos long 2024 : PV, tous les dés de vie, emplacements, ressources, épuisement −1, fin de concentration', () => {
  const g = mk({ name: 'L', class: 'wizard', level: 5, abilities: { con: 12, int: 16 } });
  g.do('useSlot', { level: 3 }); g.do('useSlot', { level: 1 }); g.do('useResource', { id: 'arcane-recovery' });
  g.do('damage', { amount: 10 }); g.do('spendHitDice', { rolls: [2, 2, 2] }); g.do('tempHp', { amount: 5 });
  g.do('exhaustion', { value: 3 }); g.do('concentration', { spell: 'Vol' });
  const r = g.do('longRest');
  assert.equal(g.s.hp.current, g.s.hp.max); assert.equal(g.s.hp.temp, 0);
  assert.equal(g.s.hitDice.d6.used, 0, 'tous les dés de vie (pas la moitié)');
  assert.ok(Object.values(g.s.slots).every((x) => x.used === 0));
  assert.equal(g.s.resources['arcane-recovery'].used, 0);
  assert.equal(g.s.exhaustion, 2); assert.equal(g.s.concentration, null);
  assert.ok(codes(r).includes('concentration-lost'));
});

test('repos long : un humain gagne l’Inspiration héroïque (Ingénieux)', () => {
  const g = mk({ name: 'Hu', species: 'Humain', class: 'fighter', level: 1 });
  g.do('longRest');
  assert.equal(g.s.inspiration, true);
  const r = g.do('longRest');
  assert.ok(codes(r).includes('inspiration-already'));
});

test('rôdeur 10 : Infatigable retire 1 niveau d’épuisement au repos court', () => {
  const g = mk({ name: 'Ro', class: 'ranger', level: 10, abilities: { wis: 14 } });
  g.do('exhaustion', { value: 2 });
  g.do('shortRest');
  assert.equal(g.s.exhaustion, 1);
  assert.equal(g.s.resources.tireless.max, 2);
});

// ------------------------------------------------------------ sorts
test('emplacements : dépense, récupération, erreurs claires', () => {
  const g = mk({ name: 'W5', class: 'wizard', level: 5 });
  g.do('useSlot', { level: 3 }); g.do('useSlot', { level: 3 });
  assert.throws(() => g.do('useSlot', { level: 3 }), /Plus d’emplacement de niveau 3/);
  assert.throws(() => g.do('useSlot', { level: 4 }), /Pas d’emplacement de niveau 4/);
  assert.throws(() => g.do('useSlot', { level: 10 }), R.RuleError);
  g.do('recoverSlot', { level: 3 });
  assert.equal(R.derive(g.s).slots.find((x) => x.level === 3).available, 1);
  assert.throws(() => g.do('recoverSlot', { level: 1 }), R.RuleError);
});

test('Restauration magique : moitié du niveau arrondie au supérieur, pas de niveau 6+, une fois par repos long', () => {
  const g = mk({ name: 'W6', class: 'wizard', level: 6 });
  g.do('useSlot', { level: 3 }); g.do('useSlot', { level: 2 }); g.do('useSlot', { level: 1 });
  assert.throws(() => g.do('arcaneRecovery', { slots: { 3: 1, 2: 1 } }), /Total 5 niveaux > 3/);
  g.do('arcaneRecovery', { slots: { 2: 1, 1: 1 } });
  assert.equal(g.s.slots[2].used, 0); assert.equal(g.s.slots[1].used, 0); assert.equal(g.s.slots[3].used, 1);
  assert.throws(() => g.do('arcaneRecovery', { slots: { 3: 1 } }), /repos long/);
  const d = mk({ name: 'D6', class: 'druid', level: 6, subclass: 'Cercle de la Terre' });
  d.do('useSlot', { level: 3 });
  d.do('arcaneRecovery', { slots: { 3: 1 } });
  assert.equal(d.s.resources['natural-recovery'].used, 1, 'Ressourcement du druide');
});

test('Réserve arcanique : emplacement → points (plafonnés), points → emplacement (coût et niveau minimal)', () => {
  const g = mk({ name: 'S5', class: 'sorcerer', level: 5 });
  g.do('useResource', { id: 'sorcery-points', n: 4 });
  g.do('fontOfMagic', { mode: 'slotToPoints', level: 2 });
  assert.equal(g.s.resources['sorcery-points'].used, 2);
  g.do('fontOfMagic', { mode: 'pointsToSlot', level: 1 });
  assert.equal(g.s.resources['sorcery-points'].used, 4);
  assert.equal(g.s.slots[1].extra, 1, 'emplacement en plus, jusqu’au repos long');
  assert.equal(R.derive(g.s).slots[0].available, 5);
  assert.throws(() => g.do('fontOfMagic', { mode: 'pointsToSlot', level: 4 }), /niveau 7/);
  g.do('longRest');
  assert.equal(g.s.slots[1].extra, undefined);
});

// ------------------------------------------------------------ ressources, états, épuisement
test('ressources : dépense, récupération, valeur fixée, ressource personnalisée, recherche par nom FR', () => {
  const g = mk({ name: 'Ba', class: 'barbarian', level: 3 });
  g.do('useResource', { id: 'Rage' });
  g.do('useResource', { id: 'rage', n: 2 });
  const r = (() => { try { g.do('useResource', { id: 'rage' }); return null; } catch (e) { return e; } })();
  assert.ok(r instanceof R.RuleError && /Il ne reste que 0 Rage/.test(r.message));
  g.do('recoverResource', { id: 'rage', n: 1 });
  assert.equal(g.s.resources.rage.used, 2);
  g.do('setResource', { id: 'rage', value: 3 });
  assert.equal(g.s.resources.rage.used, 0);
  assert.throws(() => g.do('setResource', { id: 'rage', max: 9 }), /dépend de la classe/);
  g.do('setResource', { id: 'Baguette de projectiles', max: 7, value: 5, recover: 'long' });
  assert.deepEqual([g.s.resources['baguette-de-projectiles'].max, g.s.resources['baguette-de-projectiles'].used], [7, 2]);
  g.do('levelUp', {});
  assert.ok(g.s.resources['baguette-de-projectiles'], 'ressource personnalisée conservée');
  assert.throws(() => g.do('useResource', { id: 'ki' }), /Ressource inconnue/);
  const p = mk({ name: 'Pa', class: 'paladin', level: 3 });
  p.do('useResource', { id: 'conduit divin' });
  p.do('useResource', { id: 'Imposition des mains', n: 7 });
  assert.equal(p.s.resources['channel-divinity-paladin'].used, 1);
  assert.equal(p.s.resources['lay-on-hands'].used, 7); assert.equal(p.s.resources['lay-on-hands'].pool, true);
});

test('états : avantage d’espèce signalé, fin d’Inconscient = À terre, « Neutralisé » reconnu', () => {
  const g = game(tobin());
  let r = g.do('condition', { id: 'frightened' });
  assert.ok(codes(r).includes('species-advantage'));
  r = g.do('condition', { name: 'Neutralisé' });
  assert.ok(has(g.s, 'incapacitated'));
  g.do('damage', { amount: 35 });
  g.do('condition', { id: 'unconscious', on: false });
  assert.ok(has(g.s, 'prone'));
  assert.throws(() => g.do('condition', { id: 'blinded', on: false }), /n’est pas actif/);
  assert.equal(R.CONDITIONS.length, 14);
});

test('épuisement : bornes 0-6, inspiration : doublon signalé', () => {
  const g = mk({ name: 'E', hp: 10 });
  g.do('exhaustion', { delta: -3 }); assert.equal(g.s.exhaustion, 0);
  g.do('exhaustion', {}); assert.equal(g.s.exhaustion, 1);
  g.do('inspiration', { on: true });
  const r = g.do('inspiration', { on: true });
  assert.ok(codes(r).includes('inspiration-already'));
  g.do('inspiration'); assert.equal(g.s.inspiration, false);
});

// ------------------------------------------------------------ argent et objets
test('argent : rendu de monnaie depuis le platine, achat, vente, erreurs', () => {
  const g = mk({ name: 'O', hp: 10, money: { pp: 2, gp: 0 } });
  g.do('money', { amount: -3, unit: 'sp' });
  assert.equal(R.totalCp(g.s.money), 1970);
  assert.deepEqual(g.s.money, { pp: 1, gp: 9, ep: 0, sp: 7, cp: 0 });
  const b = g.do('buy', { name: 'Corde', nameEn: 'Rope', cost: 1, unit: 'gp', cat: 'gear' });
  assert.match(b.q, /Corde/); assert.equal(g.s.money.gp, 8);
  assert.equal(g.s.inventory[0].value, 1);
  g.do('sell', { query: 'rope', price: 5, unit: 'sp' });
  assert.equal(g.s.inventory.length, 0); assert.equal(g.s.money.sp, 12);
  assert.throws(() => g.do('money', { amount: 1, unit: 'zz' }), /Monnaie inconnue/);
  assert.throws(() => g.do('money', { amount: 0, unit: 'gp' }), /nul/);
  assert.throws(() => g.do('convert', { amount: 3, from: 'sp', to: 'gp' }), /ne tombe pas juste/);
  assert.equal(R.moneyStr(g.s.money), '1 pp · 8 po · 12 pa');
});

test('objets : harmonisation (3 maximum, 4 pour un Voleur 13), potion de soins, munitions', () => {
  const items = ['Anneau A', 'Anneau B', 'Cape C', 'Bottes D'].map((n) => ({ name: n, cat: 'magic' }));
  const g = mk({ name: 'Ha', class: 'rogue', level: 5, subclass: 'thief', inventory: [...items, { name: 'Potion de soins', nameEn: 'Potion of Healing', qty: 2, tracked: true }, { name: 'Carreaux', nameEn: 'Bolts', qty: 10, cat: 'ammo', tracked: true }] });
  for (const n of ['Anneau A', 'Anneau B', 'Cape C']) g.do('attune', { query: n });
  assert.throws(() => g.do('attune', { query: 'Bottes D' }), /Maximum 3/);
  g.do('setField', { path: 'classes', value: [{ id: 'rogue', level: 13, subclass: 'thief' }] });
  g.do('attune', { query: 'Bottes D' });
  assert.equal(g.s.attuned.length, 4);
  g.do('itemRemove', { query: 'Anneau A' });
  assert.equal(g.s.attuned.length, 3, 'objet retiré : plus harmonisé');
  g.do('damage', { amount: 20 });
  const hp = g.s.hp.current;
  const r = withRolls([3, 4], () => g.do('drinkPotion'));
  assert.equal(g.s.hp.current, hp + 9); assert.equal(r.data.amount, 9);
  assert.equal(R.findItem(g.s.inventory, 'potion').qty, 1);
  g.do('combatStart'); g.do('shoot', { n: 3, ammo: 'bolts' }); g.do('combatEnd', { recover: true }); // récupération demandée (p. 89)
  assert.equal(R.findItem(g.s.inventory, 'carreaux').qty, 8);
  assert.throws(() => g.do('shoot', { ammo: 'arrows' }), /munition/);
});

test('inventaire : modification, catégorie inconnue → divers, nom obligatoire', () => {
  const g = mk({ name: 'I', hp: 5 });
  const r = g.do('itemAdd', { name: 'Lanterne', cat: 'zzz', value: 5 });
  const id = r.data.id;
  assert.equal(g.s.inventory[0].cat, 'misc');
  g.do('itemUpdate', { id, fields: { name: 'Lanterne à capote', cat: 'gear', tracked: true, qty: 2 } });
  assert.deepEqual([g.s.inventory[0].name, g.s.inventory[0].cat, g.s.inventory[0].tracked, g.s.inventory[0].qty], ['Lanterne à capote', 'gear', true, 2]);
  assert.throws(() => g.do('itemUpdate', { id, fields: { name: '' } }), /Nom d’objet/);
  assert.throws(() => g.do('itemAdd', { name: ' ' }), R.RuleError);
});

// ------------------------------------------------------------ combat, sessions
test('combat : pas deux combats à la fois ; indicateur de tour non annulable ; session', () => {
  const g = mk({ name: 'Co', hp: 10 });
  g.do('combatStart', { init: 14 });
  assert.throws(() => g.do('combatStart'), /déjà en cours/);
  assert.equal(g.do('combatFlag', { key: 'reaction' }).undoable, false);
  assert.equal(g.do('damage', { amount: 1 }).undoable, true);
  g.do('combatEnd');
  assert.equal(g.s.combat.last.rounds, 1);
  assert.throws(() => g.do('combatRound'), /Aucun combat/);
  g.do('sessionStart', { number: 3, date: '2026-12-05' });
  assert.deepEqual(g.s.session, { number: '3', date: '2026-12-05', active: true, id: null });
  g.do('sessionEnd');
  assert.throws(() => g.do('sessionEnd'), R.RuleError);
});

// ------------------------------------------------------------ niveau, champs
test('montée de niveau : PV fixes, dé lancé, multiclassage sans nouvelles sauvegardes, rappel de sous-classe', () => {
  const g = mk({ name: 'Lv', class: 'fighter', level: 2, abilities: { con: 14, str: 15, dex: 12, int: 9 } });
  const hp = g.s.hp.max;
  let r = g.do('levelUp');
  assert.equal(g.s.hp.max, hp + 8); assert.ok(codes(r).includes('choose-subclass'));
  r = g.do('levelUp', { hp: 'roll', roll: 1, subclass: 'champion' });
  assert.equal(g.s.hp.max, hp + 8 + 3); assert.ok(codes(r).includes('asi'));
  assert.equal(g.s.classes[0].subclass, 'champion');
  assert.throws(() => g.do('levelUp', { hp: 'roll', roll: 11 }), /entre 1 et 10/);
  r = g.do('levelUp', { classId: 'wizard' });
  assert.deepEqual(g.s.classes.map((e) => [e.id, e.level]), [['fighter', 4], ['wizard', 1]]);
  assert.ok(codes(r).includes('multiclass-prereq'), 'Int 9 < 13');
  assert.equal(g.s.hp.max, hp + 8 + 3 + 6, 'magicien : 4 + 2');
  const d = R.derive(g.s);
  assert.ok(!d.saves.int.prof, 'pas de sauvegardes de la nouvelle classe');
  assert.deepEqual(d.slots.map((x) => x.max), [2]);
  assert.deepEqual(Object.keys(g.s.hitDice), ['d10', 'd6']);
  assert.throws(() => g.do('levelUp', { level: 9 }), /un niveau à la fois/);
  assert.throws(() => R.apply(R.newSheet({ name: 'max', class: 'monk', level: 20 }), 'levelUp'), /Niveau 20/);
});

test('dés de vie en multiclassage : par type de dé, le plus gros par défaut, type imposé', () => {
  const g = mk({ name: 'Mc', classes: [{ id: 'fighter', level: 2 }, { id: 'wizard', level: 1 }], abilities: { con: 10 } });
  g.do('damage', { amount: 15 });
  assert.throws(() => g.do('spendHitDice', { rolls: [7], die: 'd6' }), /entre 1 et 6/);
  g.do('spendHitDice', { rolls: [7] });
  assert.equal(g.s.hitDice.d10.used, 1);
  g.do('spendHitDice', { rolls: [{ die: 'd6', value: 4 }, { die: 'd10', value: 2 }] });
  assert.deepEqual([g.s.hitDice.d10.used, g.s.hitDice.d6.used], [2, 1]);
  assert.throws(() => g.do('spendHitDice', { rolls: [3] }), /(dé|dés) de vie d10|d6/);
  assert.throws(() => g.do('spendHitDice', { rolls: [3], die: 'd8' }), /Pas de dé de vie d8/);
});

test('setField : CA saisie ou calculée, caractéristiques (ressources recalculées), champs interdits', () => {
  const g = mk({ name: 'Bd', class: 'bard', level: 2, abilities: { cha: 14, dex: 14 }, armor: 'leather' });
  assert.equal(g.s.ac, 13); assert.equal(g.s.resources['bardic-inspiration'].max, 2);
  g.do('setField', { path: 'abilities.cha', value: 18 });
  assert.equal(g.s.resources['bardic-inspiration'].max, 4);
  g.do('setField', { path: 'ac', value: 17 });
  assert.equal(R.derive(g.s).ac, 17); assert.equal(g.s.acMode, 'manual');
  g.do('setField', { path: 'ac', value: 'auto' });
  assert.equal(g.s.ac, 13);
  g.do('setField', { path: 'classes.bard.subclass', value: 'Collège du Savoir' });
  assert.equal(g.s.classes[0].subclass, 'college-of-lore');
  g.do('setField', { path: 'skills.performance', value: 2 });
  assert.equal(R.derive(g.s).skills.performance.bonus, 4 + 4);
  for (const p of ['hp.current', 'resources', '__proto__', 'deathSaves']) assert.throws(() => g.do('setField', { path: p, value: 1 }), /non modifiable/);
  assert.throws(() => g.do('setField', { path: 'name', value: '' }), R.RuleError);
  assert.throws(() => g.do('setField', { path: 'level', value: 3 }), /levelUp/);
});

test('CA calculée : Défense sans armure (barbare, moine), armure intermédiaire et lourde, bouclier, style Défense', () => {
  const ac = (o) => R.derive(R.newSheet({ name: 'ac', ...o })).ac;
  assert.equal(ac({ class: 'barbarian', abilities: { dex: 14, con: 16 }, shield: 2 }), 10 + 2 + 3 + 2);
  assert.equal(ac({ class: 'monk', abilities: { dex: 16, wis: 14 } }), 15);
  // 2.0 : pas de Défense sans armure du moine avec un bouclier ; et le moine n'a pas la formation au bouclier :
  // « You gain the Armor Class benefit of a Shield only if you have training with it » (SRD 5.2.1 p. 92) → 10 + Dex
  assert.equal(ac({ class: 'monk', abilities: { dex: 16, wis: 14 }, shield: 2 }), 13, 'pas de Défense sans armure ni de bouclier pour le moine');
  assert.equal(ac({ class: 'cleric', abilities: { dex: 16 }, shield: 2 }), 15, 'le clerc a la formation au bouclier');
  assert.equal(ac({ class: 'fighter', abilities: { dex: 18 }, armor: 'half-plate' }), 17);
  assert.equal(ac({ class: 'fighter', abilities: { dex: 8 }, armor: 'Harnois', shield: true, feats: ['Defense'] }), 18 + 2 + 1);
  assert.equal(ac({ class: 'sorcerer', level: 3, subclass: 'draconic-sorcery', abilities: { dex: 14, cha: 16 } }), 15);
  assert.equal(ac({ abilities: { dex: 14 } }), 12);
});

test('vitesse : Déplacement sans armure, Déplacement rapide, Goliath, épuisement ; Touche-à-tout et sauvegardes de haut niveau', () => {
  const d = (o) => R.derive(R.newSheet({ name: 'v', ...o }));
  assert.equal(d({ class: 'monk', level: 6 }).speed, 45);
  assert.equal(d({ class: 'barbarian', level: 5, armor: 'chain-mail', abilities: { str: 13 } }).speed, 30);
  // 2.0 : Cotte de mailles sans Force 13 : −10 ft (SRD 5.2.1 p. 92, audit A8)
  assert.equal(d({ class: 'barbarian', level: 5, armor: 'chain-mail' }).speed, 20);
  assert.equal(d({ class: 'barbarian', level: 5 }).speed, 40);
  assert.equal(d({ species: 'goliath' }).speed, 35);
  assert.equal(d({ species: 'goliath', exhaustion: 3 }).speed, 20);
  const bard = d({ class: 'bard', level: 2, abilities: { str: 10 } });
  assert.equal(bard.skills.athletics.bonus, 1, 'Touche-à-tout : moitié de +2');
  const rogue = d({ class: 'rogue', level: 15 });
  assert.ok(rogue.saves.wis.prof && rogue.saves.cha.prof, 'Esprit fuyant');
  assert.ok(Object.values(d({ class: 'monk', level: 14 }).saves).every((x) => x.prof), 'Survivant discipliné');
  assert.equal(d({ class: 'paladin', level: 6, abilities: { cha: 16 } }).auraOfProtection, 3);
});

test('ACTIONS : chaque action listée est acceptée ; une action inconnue lève RuleError', () => {
  assert.ok(R.ACTIONS.length >= 40);
  for (const a of R.ACTIONS) { assert.ok(R.isAction(a.name)); assert.ok(a.fr && a.en, a.name); }
  for (const n of ['damage', 'heal', 'setHp', 'tempHp', 'deathSave', 'spendHitDice', 'shortRest', 'longRest', 'useSlot', 'recoverSlot', 'concentration', 'useResource', 'setResource', 'condition', 'exhaustion', 'inspiration', 'money', 'itemAdd', 'itemUse', 'itemSet', 'itemRemove', 'levelUp', 'setField']) assert.ok(R.isAction(n), n);
  assert.throws(() => R.apply(tobin(), 'fly', {}), (e) => e instanceof R.RuleError && e.code === 'unknown-action');
  assert.throws(() => R.apply(tobin(), 'toString', {}), R.RuleError);
  assert.throws(() => R.apply(tobin(), 'damage', { amount: 'beaucoup' }), (e) => e.code === 'invalid-number');
});

test('migrateTobin : les documents de Tobin HQ deviennent une fiche du nouveau format', () => {
  const s = R.migrateTobin(SEED.etat, SEED.fiche, SEED.inventaire);
  assert.equal(s.name, 'Tobin « Lefty » Sinistrel'); assert.equal(s.species, 'halfling');
  assert.deepEqual(s.classes, [{ id: 'rogue', level: 4, subclass: 'thief' }]);
  assert.equal(s.money.gp, 18); assert.equal(s.inventory.length, SEED.inventaire.items.length);
  assert.equal(s.inventory.find((i) => i.nameEn === 'Arrows').cat, 'ammo');
  assert.equal(s.inventory.find((i) => i.nameEn === 'Platinum bars').value, 200);
  assert.deepEqual(s.hitDice, { d8: { max: 4, used: 0 } });
  assert.equal(s.saveProfs, null, 'mêmes sauvegardes que la classe');
  assert.deepEqual(s.masteries, { Shortsword: 'Vex', Dagger: 'Nick' });
  const d = R.derive(s);
  assert.deepEqual([d.ac, d.init, d.passive.perception, s.hp.max], [16, 6, 15, 35]);
  assert.equal(d.attacks.find((w) => w.id === 'shortbow').dmg, '1d6+4');
  const empty = R.migrateTobin(null, null, null);
  assert.equal(empty.name, 'Sans nom'); assert.equal(empty.classes[0].id, 'rogue');
});

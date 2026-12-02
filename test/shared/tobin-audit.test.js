/* Audit des règles D&D 2024 de Tobin HQ (test/rules-audit.test.js, 25 tests) porté sur le moteur générique.
   Les tests marqués [BUG] gardent les corrections de l'audit du 2 déc. 2026. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { tobin, game, withRolls, SRD, CORE_ITEMS } from './fixtures/tobin.js';

const ROGUE_SRD = SRD.classes.find((c) => c.id === 'rogue');
const audit = () => game(tobin({ items: CORE_ITEMS.filter((i) => ['a', 'd'].includes(i.id)) }));
const zero = (g) => { g.do('damage', { amount: g.s.hp.current }); return g; };
const has = (g, id) => g.s.conditions.some((c) => c.id === id);
const withLevel = (g, lvl) => g.do('setField', { path: 'classes', value: [{ id: 'rogue', level: lvl, subclass: 'thief' }] });

// ------------------------------------------------------------ progression
test('progression : bonus de maîtrise et Attaque sournoise identiques à la table du SRD (niveaux 1-20)', () => {
  for (let l = 1; l <= 20; l++) {
    const row = ROGUE_SRD.lv[String(l)];
    assert.equal(R.profBonus(l), row.pb, `PB niveau ${l}`);
    assert.equal(R.classStats('rogue', l).sneakAttack, row.cs.sneak_attack.dice_count, `Attaque sournoise niveau ${l}`);
  }
});

test('progression : niveaux d’Amélioration de caractéristique = SRD pour les 12 classes', () => {
  // Généralisation du test de la table d'aptitudes du Roublard : chaque classe, ses niveaux d'ASI.
  for (const c of SRD.classes) {
    const srd = Object.entries(c.lv).filter(([, v]) => v.f.includes('Ability Score Improvement')).map(([l]) => Number(l));
    assert.deepEqual(R.CLASSES[c.id].asi, srd, c.id);
  }
});

test('chiffres de Tobin aux niveaux 4, 5 et 9 (Alert, Expertise, outils, DD de Frappe malicieuse)', () => {
  const g = audit();
  let d = R.derive(g.s);
  assert.deepEqual([d.ac, d.init, d.passive.perception, d.speed, d.speeds.climb, d.classStats.rogue.dc], [16, 6, 15, 30, 30, 14]);
  assert.equal(d.tools.find((t) => t.id === 'thieves').bonus, 6);
  withLevel(g, 5); d = R.derive(g.s);
  assert.deepEqual([d.pb, d.init, d.passive.perception, d.classStats.rogue.dc, d.classStats.rogue.sneakDice], [3, 7, 17, 15, 3]);
  assert.equal(d.tools.find((t) => t.id === 'thieves').bonus, 7);
  withLevel(g, 9); d = R.derive(g.s);
  assert.deepEqual([d.pb, d.init, d.skills.stealth.bonus, d.classStats.rogue.sneakDice], [4, 8, 12, 5]);
});

test('épuisement 2024 : −2 par niveau aux d20, −5 ft par niveau (vitesse et escalade), mort au niveau 6', () => {
  const g = audit();
  g.do('exhaustion', { delta: 2 });
  const d = R.derive(g.s);
  assert.deepEqual([d.d20malus, d.speed, d.speeds.climb], [4, 20, 20]);
  const r = g.do('exhaustion', { delta: 9 });
  assert.equal(g.s.exhaustion, 6);
  assert.ok(r.msgs.some((m) => m.t === 'danger' && /mort/i.test(m.m)));
  // Différence voulue avec Tobin HQ : au niveau 6 le personnage est mort, plus de repos long possible.
  assert.equal(R.hpState(g.s), 'dead');
  assert.throws(() => g.do('longRest'), R.RuleError);
  g.do('exhaustion', { value: 5 });
  g.do('longRest');
  assert.equal(g.s.exhaustion, 4);
});

// ------------------------------------------------------------ armes : propriété Légère (Light), Coup double (Nick)
test('[BUG] propriété Light : la 2e attaque ajoute le modificateur s’il est NÉGATIF', () => {
  // SRD 5.2.1, Light : « you don't add your ability modifier to the extra attack's damage unless that modifier is negative ».
  const g = audit();
  g.do('setField', { path: 'abilities.dex', value: 8 }); // Dex −1, Force −1 : Finesse garde −1
  const nick = R.derive(g.s).attacks.find((w) => w.id === 'dagger-nick');
  assert.equal(nick.dmg, '1d4-1');
});

test('propriété Light : pas de modificateur positif sur la 2e attaque (Tobin Dex +4)', () => {
  const nick = R.derive(audit().s).attacks.find((w) => w.id === 'dagger-nick');
  assert.equal(nick.dmg, '1d4');
});

// ------------------------------------------------------------ PV, dégâts massifs, 0 PV
test('dégâts massifs : le reliquat après 0 PV ≥ PV max = mort, PV temporaires déduits d’abord', () => {
  const g = audit();
  g.do('setHp', { value: 10 }); g.do('tempHp', { amount: 5 });
  const r = g.do('damage', { amount: 50 }); // 5 absorbés, 45 restants, 10 pour tomber à 0, reliquat 35 = PV max
  assert.equal(g.s.hp.current, 0);
  assert.ok(r.msgs.some((m) => m.t === 'danger' && /massifs/i.test(m.m)));
  const g2 = audit(); g2.do('setHp', { value: 10 });
  const r2 = g2.do('damage', { amount: 44 }); // reliquat 34 < 35 : inconscient, pas mort
  assert.ok(has(g2, 'unconscious'));
  assert.ok(!r2.msgs.some((m) => /massifs/i.test(m.m)));
});

test('à 0 PV : dégâts ≥ PV max = mort ; un critique = 2 échecs', () => {
  const g = zero(audit());
  const r = g.do('damage', { amount: 35 });
  assert.ok(r.msgs.some((m) => m.t === 'danger' && /mort/i.test(m.m)));
  const g2 = zero(audit());
  g2.do('damage', { amount: 3, crit: true });
  assert.equal(g2.s.deathSaves.failure, 2);
});

test('Bloodied (En péril) : moitié des PV ou moins, arrondi correct pour un maximum impair', () => {
  const g = audit(); g.do('setHp', { value: 19 });
  assert.ok(!g.do('damage', { amount: 1 }).msgs.some((m) => /Bloodied/.test(m.m))); // 18 > 17,5
  assert.ok(g.do('damage', { amount: 1 }).msgs.some((m) => /Bloodied/.test(m.m))); // 17 ≤ 17,5
});

test('[BUG] fin de l’état Inconscient : on reste À terre, même si les PV sont corrigés à la main', () => {
  // SRD 5.2.1, Unconscious : « When this condition ends, you remain Prone. »
  const g = zero(audit());
  g.do('setHp', { value: 5 });
  assert.ok(!has(g, 'unconscious'));
  assert.ok(has(g, 'prone'));
});

test('jets contre la mort : impossible au-dessus de 0 PV, stable après 3 succès, puis 1 échec si dégâts', () => {
  const g = audit();
  assert.throws(() => g.do('deathSave', { result: 'success' }), R.RuleError);
  zero(g);
  g.do('deathSave', { result: 'success' }); g.do('deathSave', { result: 'failure' }); g.do('deathSave', { result: 'success' });
  const r = g.do('deathSave', { result: 'success' });
  assert.ok(r.msgs.some((m) => /stable/i.test(m.m)));
  assert.deepEqual(g.s.deathSaves, { success: 0, failure: 0, stable: true });
  g.do('damage', { amount: 2 });
  assert.equal(g.s.deathSaves.failure, 1);
  assert.equal(g.s.deathSaves.stable, false);
});

test('jet contre la mort lancé par l’appli : Luck relance le 1 naturel (jet de sauvegarde = jet de d20)', () => {
  const r = withRolls([1, 14], () => R.rollDice('1d20', { luck: true }));
  assert.equal(r.nat, 14); assert.ok(!r.fumble); assert.match(r.notes.join(' '), /Luck/);
  const r2 = withRolls([1], () => R.rollDice('1d20', { luck: false }));
  assert.equal(r2.nat, 1); assert.ok(r2.fumble);
  assert.equal(R.derive(audit().s).luck, true, 'Luck déduite de l’espèce halfeline');
});

// ------------------------------------------------------------ PV temporaires
test('PV temporaires : ne se cumulent pas, disparaissent au repos long', () => {
  const g = audit();
  g.do('tempHp', { amount: 6 }); g.do('tempHp', { amount: 4 });
  assert.equal(g.s.hp.temp, 6);
  g.do('tempHp', { amount: 9 });
  assert.equal(g.s.hp.temp, 9);
  g.do('longRest');
  assert.equal(g.s.hp.temp, 0);
});

test('[BUG] « temp 0 » doit effacer les PV temporaires (sort terminé, erreur de saisie)', () => {
  const g = audit();
  g.do('tempHp', { amount: 7 });
  const c = R.parseCommand('temp 0');
  assert.equal(c.c, 'tempHp');
  g.do(c.c, c.args);
  assert.equal(g.s.hp.temp, 0);
});

// ------------------------------------------------------------ repos
test('[BUG] repos court : impossible de dépenser des dés de vie à 0 PV (« must have at least 1 Hit Point »)', () => {
  const g = zero(audit());
  assert.throws(() => g.do('spendHitDice', { rolls: [6] }), R.RuleError);
  assert.equal(g.s.hp.current, 0);
});

test('[BUG] repos long : impossible de le commencer à 0 PV (aucun bénéfice appliqué)', () => {
  const g = zero(audit());
  assert.throws(() => g.do('longRest'), R.RuleError);
});

test('dés de vie : minimum 1 PV par dé même avec un modificateur de Con négatif ; pas plus que le stock', () => {
  const g = audit();
  g.do('setHp', { value: 10 }); g.do('setField', { path: 'abilities.con', value: 4 }); // Con −3
  g.do('spendHitDice', { rolls: [1, 2] });
  assert.equal(g.s.hp.current, 12);
  g.do('spendHitDice', { rolls: [1, 1] });
  assert.equal(g.s.hitDice.d8.used, 4);
  assert.throws(() => g.do('spendHitDice', { rolls: [3] }), R.RuleError);
  assert.throws(() => audit().do('spendHitDice', { rolls: [9] }), R.RuleError); // d8
});

test('repos long : tous les PV et TOUS les dés de vie (2024), jets contre la mort remis à zéro', () => {
  const g = game(tobin({ etat: { pv: { actuels: 3, max: 35, temp: 0 }, dv: { total: 4, depenses: 4, de: 'd8', bonus: 3 }, mort: { succes: 1, echecs: 2 } } }));
  assert.equal(g.s.hitDice.d8.used, 4); assert.equal(g.s.deathSaves.failure, 2);
  g.do('longRest');
  assert.equal(g.s.hp.current, 35); assert.equal(g.s.hitDice.d8.used, 0);
  assert.deepEqual(g.s.deathSaves, { success: 0, failure: 0, stable: false });
});

// ------------------------------------------------------------ combat, munitions, dés
test('munitions : on récupère la moitié arrondie à l’inférieur après le combat', () => {
  const g = audit();
  g.do('combatStart', { init: 12 });
  g.do('shoot', { n: 5 });
  g.do('combatEnd', { recover: true });
  assert.equal(g.s.inventory.find((i) => i.id === 'a').qty, 17); // 20 − 5 + 2
});

test('critique : tous les dés doublés, pas le modificateur', () => {
  const r = withRolls([1, 1, 1, 1, 1, 1], () => R.rollDice('1d6+4+2d6', { crit: true }));
  assert.equal(r.total, 6 + 4); // 2d6 + 4d6 = 6 dés à 1, +4 une seule fois
});

test('avantage et Luck : chaque 1 est relancé, puis on garde le meilleur', () => {
  const r = withRolls([1, 3, 12], () => R.rollDice('1d20+6', { adv: true, luck: true }));
  assert.equal(r.nat, 12); assert.equal(r.total, 18);
  const r2 = withRolls([1, 1, 9], () => R.rollDice('1d20', { dis: true, luck: true })); // 1→1 (on garde le 2e jet), puis 9
  assert.equal(r2.nat, 1);
});

test('probabilité de toucher : 20 touche toujours, 1 rate toujours, Luck = ×(1 + 1/20)', () => {
  const p = R.hitProb(6, 16);
  assert.ok(Math.abs(p.pHit - 0.55) < 1e-9);
  assert.ok(Math.abs(R.hitProb(6, 16, { luck: true }).pHit - 0.55 * 1.05) < 1e-9);
  assert.ok(Math.abs(R.hitProb(6, 40).pHit - 0.05) < 1e-9);
  assert.ok(Math.abs(R.hitProb(30, 5).pHit - 0.95) < 1e-9);
  const a = R.hitProb(6, 16, { adv: true });
  assert.ok(Math.abs(a.pHit - (1 - 0.45 ** 2)) < 1e-9);
  const both = R.hitProb(6, 16, { adv: true, dis: true });
  assert.ok(Math.abs(both.pHit - 0.55) < 1e-9);
});

test('dégâts moyens : l’Attaque sournoise n’est comptée qu’une fois par tour et un allié l’augmente', () => {
  const attacks = [{ bonus: 6, dmg: '1d6+4', vex: true }, { bonus: 6, dmg: '1d4' }];
  const sans = R.dpr({ ac: 15, luck: true, attacks, once: { dice: '2d6', when: 'adv' } }); // seule la dague (Ouverture) a l'avantage
  const avec = R.dpr({ ac: 15, luck: true, attacks, once: { dice: '2d6', when: 'any' } }); // allié adjacent
  assert.ok(avec.dpr > sans.dpr);
  // plafond : épée + dague + 1 seule SA, toutes au maximum, critiques compris
  assert.ok(avec.dpr < (6 + 4) * 2 + 4 * 2 + 12 * 2);
  assert.ok(avec.pOnce <= 1);
});

// ------------------------------------------------------------ vocabulaire VF 2024
test('[BUG] VF 2024 : « incapable d’agir » (Incapacitated) est reconnu comme condition', () => {
  assert.equal(R.findCondition('incapable d’agir')?.id, 'incapacitated');
});

test('[BUG] VF 2024 : « potion de guérison » (Potion of Healing) est reconnue', () => {
  assert.equal(R.parseCommand('potion de guérison').c, 'potion');
});

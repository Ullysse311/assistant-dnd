/* Tests du noyau de Tobin HQ (test/core.test.js, 20 tests) portés sur le moteur générique.
   Mêmes comportements ; seuls les noms changent (fiche générique, actions en anglais, monnaie en clés gp/sp/cp). */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { tobin, game } from './fixtures/tobin.js';

const item = (g, id) => g.s.inventory.find((i) => i.id === id);

test('valeurs dérivées de Tobin niveau 4 (fiche validée)', () => {
  const d = R.derive(tobin());
  assert.equal(d.pb, 2); assert.equal(d.ac, 16); assert.equal(d.init, 6); assert.equal(d.attacks[0].hit, 6);
  assert.equal(d.skills.stealth.bonus, 8); assert.equal(d.skills.perception.bonus, 5); assert.equal(d.passive.perception, 15);
  assert.equal(d.skills.athletics.bonus, -1); assert.equal(d.skills.sleight.bonus, 6); assert.equal(d.skills.insight.bonus, 3);
  assert.equal(d.saves.dex.bonus, 6); assert.equal(d.saves.int.bonus, 3); assert.equal(d.saves.con.bonus, 3); assert.equal(d.saves.str.bonus, -1);
  assert.equal(d.classStats.rogue.sneakDice, 2); assert.equal(d.classStats.rogue.dc, 14); assert.equal(d.speed, 30);
  assert.equal(d.tools.find((t) => t.id === 'thieves').bonus, 6);
  assert.equal(d.attacks[0].dmg, '1d6+4'); assert.equal(d.attacks[1].dmg, '1d4');
});

test('niveau 5 : bonus de maîtrise +3 et Attaque sournoise 3d6', () => {
  const g = game(tobin());
  const r = g.do('levelUp', { hpMax: 43 });
  const d = R.derive(g.s);
  assert.equal(d.pb, 3); assert.equal(d.attacks[0].hit, 7); assert.equal(d.init, 7); assert.equal(d.skills.stealth.bonus, 10);
  assert.equal(d.passive.perception, 17); assert.equal(d.classStats.rogue.sneakDice, 3); assert.equal(d.classStats.rogue.dc, 15);
  assert.equal(g.s.hp.max, 43); assert.equal(g.s.hp.current, 43); assert.equal(g.s.hitDice.d8.max, 5);
  assert.match(r.d, /Sneak Attack \(Attaque sournoise\) 3d6/);
});

test('dégâts : PV temporaires d’abord, puis PV', () => {
  const g = game(tobin());
  g.do('tempHp', { amount: 5 });
  const r = g.do('damage', { amount: 8, reason: 'gobelin' });
  assert.equal(g.s.hp.temp, 0); assert.equal(g.s.hp.current, 32);
  assert.match(r.d, /PV 35 → 32/);
});

test('dégâts : tomber à 0 PV rend inconscient, dégâts massifs signalés', () => {
  const g = game(tobin());
  g.do('damage', { amount: 40 });
  assert.equal(g.s.hp.current, 0);
  assert.ok(g.s.conditions.some((c) => c.id === 'unconscious'));
  const r = R.apply(tobin(), 'damage', { amount: 70 });
  assert.ok(r.msgs.some((m) => /MASSIFS/.test(m.m)));
});

test('dégâts à 0 PV = échecs au jet contre la mort (2 sur un critique)', () => {
  const g = game(tobin());
  g.do('damage', { amount: 35 });
  g.do('damage', { amount: 3 });
  assert.equal(g.s.deathSaves.failure, 1);
  g.do('damage', { amount: 3, crit: true });
  assert.equal(g.s.deathSaves.failure, 3);
});

test('soin depuis 0 PV : réveil, à terre, jets remis à zéro', () => {
  const g = game(tobin());
  g.do('damage', { amount: 35 }); g.do('deathSave', { result: 'echec' });
  g.do('heal', { amount: 5 });
  assert.equal(g.s.hp.current, 5); assert.equal(g.s.deathSaves.failure, 0);
  assert.ok(!g.s.conditions.some((c) => c.id === 'unconscious')); assert.ok(g.s.conditions.some((c) => c.id === 'prone'));
  g.do('heal', { amount: 100 });
  assert.equal(g.s.hp.current, 35);
});

test('jets contre la mort : 3 succès = stable, 20 naturel = 1 PV, 1 naturel = 2 échecs', () => {
  const g = game(tobin());
  assert.throws(() => g.do('deathSave', { result: 'succes' }), R.RuleError);
  g.do('damage', { amount: 35 });
  g.do('deathSave', { result: 'succes' }); g.do('deathSave', { result: 'succes' });
  const r = g.do('deathSave', { result: 'succes' });
  assert.ok(r.msgs.some((m) => /stable/.test(m.m)));
  assert.equal(g.s.deathSaves.success, 0);
  g.do('deathSave', { result: 'nat1' });
  assert.equal(g.s.deathSaves.failure, 2);
  g.do('deathSave', { result: 'nat20' });
  assert.equal(g.s.hp.current, 1); assert.ok(!g.s.conditions.some((c) => c.id === 'unconscious'));
});

test('PV temporaires : on garde le plus grand', () => {
  const g = game(tobin());
  g.do('tempHp', { amount: 8 }); g.do('tempHp', { amount: 5 });
  assert.equal(g.s.hp.temp, 8);
  g.do('tempHp', { amount: 3, mode: 'replace' });
  assert.equal(g.s.hp.temp, 3);
});

test('dés de vie et repos long (2024 : tous les dés de vie récupérés)', () => {
  const g = game(tobin());
  g.do('damage', { amount: 20 });
  g.do('spendHitDice', { rolls: [5, 1] });
  assert.equal(g.s.hp.current, 15 + 8 + 4); assert.equal(g.s.hitDice.d8.used, 2);
  assert.throws(() => g.do('spendHitDice', { rolls: [9] }), R.RuleError);
  assert.throws(() => g.do('spendHitDice', { rolls: [1, 1, 1] }), R.RuleError);
  g.do('exhaustion', { value: 2 });
  g.do('longRest', { ration: true });
  assert.equal(g.s.hp.current, 35); assert.equal(g.s.hitDice.d8.used, 0); assert.equal(g.s.exhaustion, 1);
  assert.equal(item(g, 'd').qty, 4);
});

test('argent : gains, paiements avec rendu de monnaie, refus si pas assez', () => {
  const g = game(tobin());
  g.do('money', { amount: 15, unit: 'po' });
  assert.equal(g.s.money.gp, 33);
  g.do('money', { amount: -3, unit: 'pa' });
  assert.equal(R.totalCp(g.s.money), 3300 - 30);
  assert.equal(g.s.money.gp, 32); assert.equal(g.s.money.sp, 7);
  assert.throws(() => g.do('money', { amount: -4, unit: 'pp' }), R.RuleError);
  const g3 = game(tobin()); g3.do('money', { amount: -1, unit: 'pp' }); assert.equal(g3.s.money.gp, 8);
  const g4 = game(tobin({ etat: { argent: { pp: 1, po: 0, pe: 0, pa: 0, pc: 0 } } }));
  g4.do('money', { amount: -15, unit: 'pc' });
  assert.equal(R.totalCp(g4.s.money), 985);
  assert.deepEqual([g4.s.money.pp, g4.s.money.gp, g4.s.money.sp, g4.s.money.cp], [0, 9, 8, 5]);
  g4.do('convert', { amount: 9, from: 'po', to: 'pa' });
  assert.equal(g4.s.money.sp, 98);
});

test('inventaire : recherche, ambiguïté, utilisation, objets suivis', () => {
  const g = game(tobin());
  assert.equal(R.findItem(g.s.inventory, 'fleche').id, 'a');
  assert.equal(R.findItem(g.s.inventory, "healer's kit").id, 'b');
  assert.throws(() => R.findItem(g.s.inventory, 'armure'), /Plusieurs objets/);
  g.do('itemUse', { query: 'corde' });
  assert.ok(!g.s.inventory.some((i) => i.id === 'e'));
  g.do('itemSet', { query: 'trousse', qty: 1 });
  g.do('itemUse', { query: 'trousse' });
  assert.equal(item(g, 'b').qty, 0);
  assert.throws(() => g.do('itemUse', { query: 'trousse' }), R.RuleError);
  const r = g.do('itemAdd', { name: 'Dague', qty: 1 });
  assert.equal(item(g, 'c').qty, 3);
  g.do('itemAdd', { name: 'Potion de soins', nameEn: 'Potion of Healing', qty: 2, cat: 'consumable', tracked: true });
  assert.equal(R.findItem(g.s.inventory, 'potion').qty, 2);
  assert.ok(r.q.includes('+1'));
});

test('combat : flèches tirées, round, effets, fin avec récupération de la moitié (proposée, p. 89)', () => {
  const g = game(tobin());
  g.do('combatStart', { init: 17 });
  g.do('effectAdd', { name: 'Bless', rounds: 2 });
  g.do('shoot', { n: 3 });
  g.do('combatFlag', { key: 'sa' });
  g.do('combatRound');
  assert.equal(g.s.combat.round, 2); assert.equal(g.s.effects[0].rounds, 1);
  g.do('shoot', { n: 2 });
  const fin = g.do('combatRound');
  assert.equal(g.s.effects.length, 0); assert.ok(fin.msgs.length);
  g.do('damage', { amount: 6 });
  const r = g.do('combatEnd');
  const b = r.data.summary;
  assert.equal(b.shots, 5); assert.equal(b.recovered, 0); assert.equal(b.taken, 6); assert.equal(b.flags.sa, 1);
  // audit 2.0 (N13) : « you can spend 1 minute to recover half the ammunition » → proposé, pas appliqué d'office
  assert.equal(item(g, 'a').qty, 20 - 5);
  const o = r.msgs.find((m) => m.code === 'offer-recover-ammo').offer;
  assert.deepEqual(o, { action: 'pickUp', args: { id: item(g, 'a').id, n: 2 } });
  g.do(o.action, o.args);
  assert.equal(item(g, 'a').qty, 20 - 5 + 2);
  assert.throws(() => g.do('pickUp', { id: o.args.id }), (e) => e.code === 'nothing-to-recover', 'déjà récupérées');
  assert.equal(g.s.combat.active, false);
});

test('conditions : catalogue, recherche FR/EN, personnalisées', () => {
  const g = game(tobin());
  g.do('condition', { name: 'empoisonné', on: true });
  assert.ok(g.s.conditions.some((c) => c.id === 'poisoned'));
  assert.throws(() => g.do('condition', { id: 'poisoned', on: true }), R.RuleError);
  g.do('condition', { name: 'Poisoned', on: false });
  assert.ok(!g.s.conditions.some((c) => c.id === 'poisoned'));
  g.do('condition', { name: 'Béni (Bless)', on: true });
  assert.equal(g.s.conditions[0].name, 'Béni (Bless)');
  assert.equal(R.findCondition('a terre').id, 'prone');
  assert.equal(R.findCondition('frightened').id, 'frightened');
});

test('partage du butin HAAG avec dîme de 10 %', () => {
  const p = R.splitLoot(815, 4);
  assert.equal(p.tithe, 8150); assert.equal(p.net, 73350); assert.equal(p.part, 18337); assert.equal(p.rest, 2);
});

test('probabilités et dégâts moyens cohérents', () => {
  const h = R.hitProb(6, 13, { luck: true });
  assert.ok(h.pHit > 0.7 && h.pHit < 0.75);
  const a = R.hitProb(6, 13, { luck: true, adv: true });
  assert.ok(a.pHit > h.pHit);
  // Les trois options de Tobin : épée + dague (Ouverture), arc court avec Visée appliquée, dague lancée.
  const sa = { dice: '2d6', when: 'any' };
  const opts = [
    R.dpr({ ac: 13, luck: true, once: sa, attacks: [{ bonus: 6, dmg: '1d6+4', vex: true }, { bonus: 6, dmg: '1d4' }] }),
    R.dpr({ ac: 13, luck: true, once: sa, attacks: [{ bonus: 6, dmg: '1d6+4', adv: true }] }),
    R.dpr({ ac: 13, luck: true, once: sa, attacks: [{ bonus: 6, dmg: '1d4+4' }] }),
  ];
  assert.equal(opts.length, 3);
  assert.ok(opts.every((o) => o.dpr > 0 && o.dpr < 40));
  assert.equal(R.avgDice('2d6+4'), 11);
});

test('dés : analyse, bornes, critique, avantage', () => {
  assert.throws(() => R.parseDice('2x6'), R.RuleError);
  for (let i = 0; i < 300; i++) {
    const r = R.rollDice('1d20+6');
    assert.ok(r.total >= 7 && r.total <= 26);
    const c = R.rollDice('1d6+4', { crit: true });
    assert.ok(c.total >= 6 && c.total <= 16);
    const a = R.rollDice('1d20', { adv: true });
    assert.match(a.detail, /\|/);
    const l = R.rollDice('1d20', { luck: true });
    assert.ok(l.nat >= 1 && l.nat <= 20);
  }
  assert.deepEqual(R.diceStats('2d6+4'), { min: 6, max: 16, avg: 11 });
});

test('parseur : commandes principales', () => {
  const p = (t) => R.parseCommand(t);
  assert.deepEqual(p('-7 gobelin'), { c: 'damage', args: { amount: 7, crit: false, reason: 'gobelin' } });
  assert.equal(p('+8').c, 'heal');
  assert.equal(p('+12 po').c, 'money');
  assert.equal(p('+5 temp').c, 'tempHp');
  assert.equal(p('3 flèches').c, 'shoot');
  assert.equal(p('empoisonné').args.id, 'poisoned');
  assert.equal(p('1d20+6 adv').args.adv, true);
  assert.equal(p('vendu armure de cuir pour 5 po').c, 'sell');
  assert.equal(p('achète corde 1 po').c, 'buy');
  assert.equal(p('n’importe quoi').c, 'unknown');
  assert.equal(p('mon tour : un ogre').args.scene, 'un ogre');
});

test('utilitaires : normalisation, échappement, markdown sûr', () => {
  assert.equal(R.norm('  Épée  COURTE '), 'epee courte');
  assert.equal(R.esc('<b>"x"</b>'), '&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
  assert.equal(R.md('**Gras** et <script>'), '<p><strong>Gras</strong> et &lt;script&gt;</p>');
  assert.equal(R.md('- a\n- b'), '<ul><li>a</li><li>b</li></ul>');
});

test('fitBytes garde un tableau sous la limite (UTF-8) en coupant le début', () => {
  const big = Array.from({ length: 3000 }, (_, i) => ({ q: 'Dégâts −7 PV · épée ' + i, d: 'é'.repeat(50) }));
  const out = R.fitBytes(big, 190000);
  assert.ok(R.bytes(out) <= 190000);
  assert.ok(out.length > 100);
  assert.deepEqual(out[out.length - 1], big[big.length - 1]);
  assert.deepEqual(R.fitBytes([{ a: 1 }], 10), [{ a: 1 }]);
});

test('parseur : note de session, signe moins typographique, potion de guérison', () => {
  assert.deepEqual(R.parseCommand('note : Le forgeron Hrolf a une botte gauche'), { c: 'note', args: { text: 'Le forgeron Hrolf a une botte gauche' } });
  assert.equal(R.parseCommand('−12 po').args.amount, -12);
  assert.equal(R.parseCommand('–3 pa').args.amount, -3);
  assert.equal(R.parseCommand('je bois la potion de guérison').c, 'potion');
});

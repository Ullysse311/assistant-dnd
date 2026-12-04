/* Barre de commande FR/EN et dés : chaque commande d'action est directement utilisable par apply(). */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { tobin, game, withRolls } from './fixtures/tobin.js';

const p = (t, o) => R.parseCommand(t, 'fr', o);
const pe = (t, o) => R.parseCommand(t, 'en', o);
const same = (list, expected, parse = p) => { for (const t of list) assert.deepEqual(parse(t), expected, t); };

test('FR : dégâts, soins, PV temporaires, PV fixés', () => {
  assert.deepEqual(p('prends 7 de l’ogre'), { c: 'damage', args: { amount: 7, crit: false, reason: 'ogre' } });
  assert.deepEqual(p('-12 crit orque'), { c: 'damage', args: { amount: 12, crit: true, reason: 'orque' } });
  assert.deepEqual(p('dégâts 5 Feu'), { c: 'damage', args: { amount: 5, crit: false, reason: 'Feu' } });
  assert.deepEqual(p('soin de 6'), { c: 'heal', args: { amount: 6, reason: '' } });
  assert.deepEqual(p('+5 pv potion'), { c: 'heal', args: { amount: 5, reason: 'potion' } });
  same(['temp 8', 'pvt 8', '+8 temp', '+8 pv temporaires'], { c: 'tempHp', args: { amount: 8 } });
  same(['pv = 12', 'PV=12'], { c: 'setHp', args: { value: 12 } });
  assert.equal(p(''), null, 'saisie vide → null');
  assert.equal(p('   '), null);
});

test('EN : damage, heal, temp HP, set HP', () => {
  assert.deepEqual(pe('-7 goblin'), { c: 'damage', args: { amount: 7, crit: false, reason: 'goblin' } });
  assert.deepEqual(pe('took 7 from the Ogre'), { c: 'damage', args: { amount: 7, crit: false, reason: 'Ogre' } });
  assert.deepEqual(pe('damage 9 crit'), { c: 'damage', args: { amount: 9, crit: true, reason: '' } });
  assert.deepEqual(pe('healed 4 by Saz'), { c: 'heal', args: { amount: 4, reason: 'Saz' } });
  same(['heal 8', '+8', 'regain 8 hp'], { c: 'heal', args: { amount: 8, reason: '' } }, pe);
  same(['thp 8', 'temp hp 8', '+8 temp hp'], { c: 'tempHp', args: { amount: 8 } }, pe);
  assert.deepEqual(pe('hp = 3'), { c: 'setHp', args: { value: 3 } });
});

test('repos et dés de vie (FR/EN)', () => {
  same(['repos court', 'rc', 'short rest', 'rest short', 'sr'], { c: 'shortRest', args: {} });
  same(['repos long', 'rl', 'long rest', 'rest long'], { c: 'longRest', args: { ration: true } });
  same(['repos long sans ration', 'long rest no ration', 'rest long without ration'], { c: 'longRest', args: { ration: false } });
  same(['dv 5 3', 'dés de vie 5,3', 'hit dice 5 3', 'hd 5 3'], { c: 'spendHitDice', args: { rolls: [5, 3] } });
  same(['dv 1d8', 'hd 1d8', 'hit die d8'], { c: 'spendHitDice', args: { count: 1, die: 'd8' } });
  assert.deepEqual(pe('hit dice 2d10'), { c: 'spendHitDice', args: { count: 2, die: 'd10' } });
});

test('emplacements de sort et concentration (FR/EN)', () => {
  same(['emplacement 2', 'slot 2', 'emplacement de niveau 2', 'sort de niveau 2', 'spell slot level 2', 'cast at level 2'], { c: 'useSlot', args: { level: 2 } });
  same(['slot 3 pact', 'emplacement 3 de pacte'], { c: 'useSlot', args: { level: 3, pact: true } });
  same(['pacte', 'pact slot', 'emplacement de pacte'], { c: 'useSlot', args: { pact: true } });
  same(['+emplacement 1', 'récupère emplacement 1', 'recover slot 1', 'regain slot level 1'], { c: 'recoverSlot', args: { level: 1 } });
  assert.deepEqual(p('concentration'), { c: 'concentration', args: {} });
  assert.deepEqual(p('concentration Bénédiction'), { c: 'concentration', args: { on: true, spell: 'Bénédiction' } });
  assert.deepEqual(pe('concentrating on Hold Person'), { c: 'concentration', args: { on: true, spell: 'Hold Person' } });
  same(['concentration off', 'fin de concentration', '-concentration', 'conc fin', 'concentration lost', 'end concentration'], { c: 'concentration', args: { on: false } });
});

test('argent (FR/EN) : gains, paiements, achat, vente, unités', () => {
  same(['+12 po', '+12 gp', 'gagne 12 po', 'got 12 gold', '12 pièces d’or'], { c: 'money', args: { amount: 12, unit: 'gp', reason: '' } });
  same(['paye 3 pa', 'pay 3 sp', '-3 pa', 'spent 3 sp'], { c: 'money', args: { amount: -3, unit: 'sp', reason: '' } });
  assert.deepEqual(pe('found 7 gp in a chest'), { c: 'money', args: { amount: 7, unit: 'gp', reason: 'in a chest' } });
  assert.equal(p('+4 pp').args.unit, 'pp'); assert.equal(p('+4 pe').args.unit, 'ep'); assert.equal(p('+4 pc').args.unit, 'cp');
  assert.deepEqual(pe('sold my dagger for 2 gp'), { c: 'sell', args: { query: 'dagger', price: 2, unit: 'gp' } });
  assert.deepEqual(pe('buy a rope for 1 gp'), { c: 'buy', args: { name: 'Rope', cost: 1, unit: 'gp' } });
});

test('états (FR/EN) : ajout, retrait, bascule, personnalisés', () => {
  same(['+ empoisonné', 'je suis empoisonné', 'i am poisoned', 'i’m poisoned', 'condition + poisoned'], { c: 'condition', args: { id: 'poisoned', on: true } });
  same(['- poisoned', 'plus empoisonné', 'no longer poisoned', 'fin de empoisonné'], { c: 'condition', args: { id: 'poisoned', on: false } });
  same(['empoisonné', 'poisoned', 'Poisoned'], { c: 'condition', args: { id: 'poisoned' } });
  assert.equal(p('neutralisé').args.id, 'incapacitated');
  assert.equal(pe('stunned').args.id, 'stunned');
  assert.equal(p('à terre').args.id, 'prone');
  assert.deepEqual(p('condition + Béni'), { c: 'condition', args: { name: 'Béni', on: true } });
  assert.deepEqual(p('Tobin est à terre', { names: ['Tobin'] }), { c: 'condition', args: { id: 'prone', on: true } });
});

test('ressources de classe (FR/EN), avec la fiche pour choisir le bon Conduit divin', () => {
  // 2.0 (R9) : une aptitude nommée seule s'utilise avec son effet (feature) ; « utilise … » ne fait que dépenser
  same(['rage', 'Rage'], { c: 'feature', args: { id: 'rage' } });
  same(['utilise rage', 'use rage'], { c: 'useResource', args: { id: 'rage', n: 1 } });
  same(['second souffle', 'second wind'], { c: 'feature', args: { id: 'second-wind' } });
  same(['fougue', 'action surge'], { c: 'feature', args: { id: 'action-surge' } });
  same(['use action surge'], { c: 'useResource', args: { id: 'action-surge', n: 1 } });
  same(['ki 2', 'utilise 2 ki', 'credo 2', 'spend 2 focus'], { c: 'useResource', args: { id: 'focus', n: 2 } });
  assert.deepEqual(p('imposition des mains 5'), { c: 'useResource', args: { id: 'lay-on-hands', n: 5 } });
  assert.deepEqual(p('+1 rage'), { c: 'recoverResource', args: { id: 'rage', n: 1 } });
  assert.equal(p('conduit divin').args.id, 'channel-divinity');
  const pal = R.newSheet({ name: 'P', class: 'paladin', level: 3 });
  assert.equal(p('conduit divin', { sheet: pal }).args.id, 'channel-divinity-paladin');
  const custom = R.apply(pal, 'setResource', { id: 'Baguette', max: 7 }).sheet;
  assert.deepEqual(p('baguette 2', { sheet: custom }), { c: 'useResource', args: { id: 'baguette', n: 2 } });
});

test('munitions et objets (FR/EN)', () => {
  same(['3 flèches', 'tiré 3 flèches', '3 arrows', 'shot 3 arrows', 'fired 3 arrows'], { c: 'shoot', args: { n: 3, ammo: 'arrows' } });
  assert.deepEqual(pe('shoot 2 bolts'), { c: 'shoot', args: { n: 2, ammo: 'bolts' } });
  assert.deepEqual(p('tire 2'), { c: 'shoot', args: { n: 2 } });
  same(['+5 arrows', '+5 flèches', 'récupère 5 flèches'], { c: 'itemAdd', args: { name: 'Flèches', nameEn: 'Arrows', qty: 5, cat: 'ammo', tracked: true } });
  assert.deepEqual(pe('use healer’s kit'), { c: 'itemUse', args: { query: 'healer’s kit', n: 1 } });
  assert.deepEqual(p('mangé 2 rations'), { c: 'itemUse', args: { query: 'rations', n: 2 } }, 'les accents ne comptent pas');
  assert.deepEqual(p('mange 2 rations'), { c: 'itemUse', args: { query: 'rations', n: 2 } });
  assert.deepEqual(pe('found a rope'), { c: 'itemAdd', args: { name: 'Rope', qty: 1 } });
  assert.deepEqual(p('trouve dague x2'), { c: 'itemAdd', args: { name: 'Dague', qty: 2 } });
  same(['potion', 'drink a healing potion', 'bois une potion', 'potion of healing'], { c: 'potion', args: {} });
});

test('jets contre la mort, inspiration, épuisement, combat, session, niveau (FR/EN)', () => {
  same(['mort succès', 'death save success', 'ds s'], { c: 'deathSave', args: { result: 'success' } });
  same(['mort échec', 'death save fail'], { c: 'deathSave', args: { result: 'failure' } });
  same(['mort 14', 'death save 14'], { c: 'deathSave', args: { roll: 14 } });
  same(['mort stable', 'death save stabilized'], { c: 'deathSave', args: { result: 'stable' } });
  same(['insp on', 'inspiration oui', 'insp +'], { c: 'inspiration', args: { on: true } });
  assert.deepEqual(pe('heroic inspiration used'), { c: 'inspiration', args: { on: false } });
  same(['épuisement 2', 'exhaustion +2'], { c: 'exhaustion', args: { delta: 2 } });
  assert.deepEqual(pe('exhaustion = 0'), { c: 'exhaustion', args: { value: 0 } });
  same(['combat 15', 'initiative 15', 'init 15'], { c: 'combatStart', args: { init: 15 } });
  same(['round', 'next round', 'fin de mon tour', 'end turn'], { c: 'combatRound', args: {} });
  same(['fin du combat', 'end combat', 'victory', 'combat over'], { c: 'combatEnd', args: {} });
  same(['session 2', 'début de session 2', 'start session 2'], { c: 'sessionStart', args: { number: '2' } });
  same(['fin de session', 'end session'], { c: 'sessionEnd', args: {} });
  same(['niveau 5', 'level 5', 'lvl 5'], { c: 'levelUp', args: { level: 5 } });
});

test('commandes hors fiche : dés, notes, assistant, navigation, collection, annulation', () => {
  assert.deepEqual(p('1d20+6 adv'), { c: 'roll', args: { expr: '1d20+6', adv: true, dis: false, crit: false } });
  assert.deepEqual(pe('roll 1d20+5 with disadvantage'), { c: 'roll', args: { expr: '1d20+5', adv: false, dis: true, crit: false } });
  assert.equal(p('r 4d6kh3').args.expr, '4d6kh3');
  assert.equal(p('d%').args.expr, 'd100');
  assert.deepEqual(pe('note: The smith lies'), { c: 'note', args: { text: 'The smith lies' } });
  assert.deepEqual(pe('my turn: two goblins'), { c: 'aiTurn', args: { scene: 'two goblins' } });
  assert.equal(pe('How do I say sneak attack?').c, 'ai');
  assert.equal(p('je veux sauter par la fenêtre').c, 'ai');
  same(['undo', 'annule', 'oups'], { c: 'undo', args: {} });
  same(['help', 'aide', '?'], { c: 'help', args: {} });
  assert.deepEqual(pe('inventory'), { c: 'nav', args: { to: 'inventory', sub: 'inventory' } });
  assert.deepEqual(p('chaussette droite à rayures'), { c: 'collection', args: { type: 'chaussette', side: 'right', text: 'à rayures' } });
  assert.deepEqual(pe('left shoe from the tavern'), { c: 'collection', args: { type: 'shoe', side: 'left', text: 'from the tavern' } });
  assert.equal(pe('blabla').c, 'unknown');
  assert.equal(R.HELP.length > 20, true);
});

test('parseur → apply : une soirée de jeu tapée en français et en anglais', () => {
  const g = game(tobin());
  const run = (t, o) => { const c = R.parseCommand(t, 'fr', { sheet: g.s, ...o }); assert.ok(R.isAction(c.c), `${t} → ${c.c}`); return g.do(c.c, c.args); };
  run('session 6');
  run('combat 17');
  run('3 flèches');
  run('-7 goblin');
  run('+5 temp');
  run('next round');
  run('empoisonné');
  run('-9 crit orc');
  assert.deepEqual([g.s.hp.current, g.s.hp.temp], [35 - 7 - 4, 0]);
  const fin = run('fin du combat');
  assert.equal(g.s.inventory.find((i) => i.nameEn === 'Arrows').qty, 17, 'récupération proposée, pas appliquée (p. 89, audit 2.0 N13)');
  const o = fin.msgs.find((m) => m.code === 'offer-recover-ammo').offer;
  g.do(o.action, o.args);
  assert.equal(g.s.inventory.find((i) => i.nameEn === 'Arrows').qty, 18);
  run('- poisoned');
  run('+12 gp loot');
  run('pay 3 pa');
  assert.equal(R.moneyStr(g.s.money), '29 po · 7 pa');
  run('rest short');
  withRolls([6], () => run('dv 1d8'));
  assert.equal(g.s.hp.current, 24 + 6 + 3);
  run('insp');
  run('insp');
  assert.equal(g.s.inspiration, true, '« insp » deux fois de suite : toujours acquise (pas une bascule)');
  run('insp off');
  assert.equal(g.s.inspiration, false);
  run('insp');
  run('long rest');
  assert.equal(g.s.hp.current, 35); assert.equal(g.s.inspiration, true);
  assert.equal(g.s.inventory.find((i) => i.nameEn === 'Rations').qty, 4);
  run('end session');
  assert.equal(g.s.session.active, false);
});

test('dés : garder les meilleurs (4d6kh3), d%, critiques sans doubler les dés gardés, statistiques', () => {
  const r = withRolls([6, 1, 5, 3], () => R.rollDice('4d6kh3'));
  assert.equal(r.total, 14); assert.match(r.detail, /4d6kh3/);
  const lo = withRolls([6, 1, 5], () => R.rollDice('3d6kl1+2'));
  assert.equal(lo.total, 3);
  const pc = withRolls([73], () => R.rollDice('d%'));
  assert.equal(pc.total, 73);
  assert.throws(() => R.parseDice('4d6kh5'), R.RuleError);
  assert.throws(() => R.parseDice('200d6'), R.RuleError);
  assert.deepEqual(R.diceStats('4d6kh3'), { min: 3, max: 18, avg: 10.5 });
  assert.deepEqual(R.diceStats('1d8-1d4'), { min: -3, max: 7, avg: 2 });
  const c = withRolls([19], () => R.rollDice('1d20+5', { critOn: 19 }));
  assert.equal(c.crit, true, 'Critique amélioré (Champion)');
  const fixed = R.rollDice('1d20', { rng: () => 20, now: '2026-12-02T00:00:00.000Z' });
  assert.deepEqual([fixed.nat, fixed.crit, fixed.t], [20, true, '2026-12-02T00:00:00.000Z']);
});

test('probabilités : Critique amélioré, dégâts moyens d’une attaque simple, dés seuls doublés au critique', () => {
  const p19 = R.hitProb(5, 30, { critOn: 19 });
  assert.ok(Math.abs(p19.pHit - 0.1) < 1e-9 && Math.abs(p19.pCrit - 0.1) < 1e-9);
  assert.equal(R.avgDiceOnly('2d6+1d4+3'), 9.5);
  const one = R.dpr({ ac: 15, attacks: [{ bonus: 5, dmg: '1d8+3' }] });
  assert.ok(Math.abs(one.dpr - (0.55 * 7.5 + 0.05 * 4.5)) < 1e-9);
  assert.ok(Math.abs(one.pHit[0] - 0.55) < 1e-9);
});

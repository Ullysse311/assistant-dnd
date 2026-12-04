/* Chantier B1 : nouvelles actions et nouveaux champs du moteur (bonus sourcés, objets v2, réserves, aptitudes en un geste,
   options d'attaque, armes lancées, dés physiques, XP) et bugs de QA du moteur (B-01, B-10, B-11, B-19, B-20).
   Une mécanique par test, avec la page du SRD 5.2.1 quand il y a une règle. */
import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';

const mk = (o) => R.newSheet({ name: 'T', ...o });
const game = (s) => ({ s, r: null, do(a, args = {}, o) { this.r = R.apply(this.s, a, args, o); this.s = this.r.sheet; return this.r; } });
const codes = (r) => r.msgs.map((m) => m.code);
const offer = (r, code) => r.msgs.find((m) => m.code === code)?.offer;

// ------------------------------------------------------------ R5 bonus sourcés
test('R5 bonus sourcé de vitesse accordé par le MJ : détail du calcul (« 30 (Orc) + 10 + 20 = 60 ft »)', () => {
  const g = game(mk({ species: 'orc', class: 'monk', level: 5 }));
  assert.throws(() => g.do('bonus', { target: 'speed', value: 20, source: 'gm' }), (e) => e.code === 'gm-only', 'un joueur ne pose pas un bonus du MJ');
  const r = g.do('bonus', { target: 'speed', value: 20 }, { gm: true, now: '2026-12-03T20:00:00Z' });
  assert.match(r.d, /accordé par le MJ/);
  const b = g.s.bonuses[0];
  assert.deepEqual([b.source, b.target, b.value, b.at], ['gm', 'speed', 20, '2026-12-03T20:00:00Z']);
  const d = R.derive(g.s);
  assert.equal(d.speed, 60);
  assert.equal(R.explain(d.breakdown.speed, 'fr', 'ft'), '30 (Orc) + 10 (Déplacement sans armure) + 20 (Accordé par le MJ) = 60 ft');
  assert.equal(R.explain(d.breakdown.speed, 'en', 'ft'), '30 (Orc) + 10 (Unarmored Movement) + 20 (Granted by the GM) = 60 ft');
  assert.throws(() => g.do('bonus', { id: b.id, op: 'remove' }), (e) => e.code === 'gm-only', 'le joueur ne retire pas un bonus du MJ');
  g.do('bonus', { id: b.id, op: 'remove' }, { gm: true });
  assert.equal(g.s.bonuses.length, 0);
});

test('R5 le MJ ne touche que ses bonus ; preserveGmBonuses garde les bonus du MJ quand le joueur réécrit sa fiche', () => {
  const g = game(mk({ class: 'fighter' }));
  g.do('bonus', { id: 'mine', target: 'ac', value: 1, label: 'Cape' });
  assert.throws(() => g.do('bonus', { id: 'mine', op: 'remove' }, { gm: true }), (e) => e.code === 'gm-own-only');
  g.do('bonus', { id: 'gm1', target: 'init', value: 2 }, { gm: true });
  const forged = { ...g.s, bonuses: [{ id: 'gm1', target: 'init', value: 9, source: 'gm' }, { id: 'fake', target: 'ac', value: 5, source: 'gm' }, { id: 'mine', target: 'ac', value: 1, source: 'item' }] };
  const kept = R.preserveGmBonuses(g.s, forged);
  assert.deepEqual(kept.map((b) => [b.id, b.value, b.source]), [['mine', 1, 'item'], ['gm1', 2, 'gm']]);
});

test('R5 cibles : CA, initiative, sauvegardes, compétence, passive, DD et attaque de sort, attaque et dégâts', () => {
  const s = mk({ class: 'wizard', level: 5, abilities: { int: 16, dex: 14 }, bonuses: [
    { target: 'ac', value: 1, label: 'Ring of Protection' }, { target: 'saves', value: 1, label: 'Ring of Protection' }, { target: 'init', value: 2 },
    { target: 'save.wis', value: 1 }, { target: 'skill.stealth', value: 2 }, { target: 'passive.perception', value: 5 },
    { target: 'spellDc', value: 1 }, { target: 'spellAttack', value: 2 }, { target: 'attack', value: 1 }, { target: 'damage', value: '1d6' }] });
  const d = R.derive(s);
  assert.equal(d.ac, 10 + 2 + 1); assert.equal(d.init, 2 + 2);
  assert.equal(d.saves.int.bonus, 3 + 3 + 1); assert.equal(d.saves.wis.bonus, 0 + 3 + 1 + 1);
  assert.equal(d.skills.stealth.bonus, 2 + 2); assert.equal(d.passive.perception, 10 + 0 + 5);
  assert.equal(d.spellDc, 8 + 3 + 3 + 1); assert.equal(d.spellAttack, 3 + 3 + 2);
  assert.equal(d.unarmed.hit, 0 + 3 + 1); assert.match(d.unarmed.dmg, /\+1d6$/);
  assert.ok(d.breakdown.ac.some((p) => p.en === 'Ring of Protection'));
  assert.equal(R.isBonusTarget('skill.nope'), false); assert.equal(R.normTarget('vitesse'), 'speed'); assert.equal(R.normTarget('résistance feu'), 'resist.fire');
});

test('R5 PV max : bonus suivi dans hpMaxBonus (perLevel), retiré proprement', () => {
  const g = game(mk({ class: 'fighter', level: 4, abilities: { con: 14 } }));
  const max0 = g.s.hp.max;
  g.do('bonus', { id: 'tough', target: 'hpMax', value: 2, perLevel: true, source: 'feat', label: 'Tough (règle maison)' });
  assert.equal(g.s.hp.max, max0 + 8); assert.equal(g.s.hpMaxBonus, 8);
  g.do('levelUp', {});
  assert.equal(g.s.hpMaxBonus, 10);
  g.do('bonus', { id: 'tough', op: 'remove' });
  assert.equal(g.s.hpMaxBonus, 0); assert.equal(g.s.hp.max, max0 + 8, '+8 du niveau 5 (6 + Con), sans le bonus');
  assert.ok(g.s.hp.current <= g.s.hp.max);
});

test('R5 bonus d’objet : actif seulement si l’objet est équipé / harmonisé ; résistance déclarée', () => {
  const g = game(mk({ class: 'fighter', level: 1 }));
  g.do('itemAdd', { id: 'cloak', name: 'Cape de protection', nameEn: 'Cloak of Protection', cat: 'magic', attunement: true, bonuses: [{ target: 'ac', value: 1 }, { target: 'saves', value: 1 }] });
  assert.deepEqual(g.s.bonuses.map((b) => [b.itemId, b.requires]), [['cloak', { attuned: true }], ['cloak', { attuned: true }]]);
  const ac0 = R.derive(g.s).ac;
  g.do('attune', { id: 'cloak' });
  assert.equal(R.derive(g.s).ac, ac0 + 1);
  g.do('itemAdd', { id: 'ring', name: 'Anneau de résistance (feu)', cat: 'magic', bonuses: [{ target: 'resist.fire', value: 1, requires: {} }] });
  const hp = g.s.hp.current;
  const r = g.do('damage', { amount: 9, type: 'fire' });
  assert.equal(g.s.hp.current, hp - 4); assert.ok(codes(r).includes('resistance'));
  g.do('itemRemove', { id: 'cloak' });
  assert.ok(!g.s.bonuses.some((b) => b.itemId === 'cloak'), 'objet retiré : ses bonus aussi');
});

test('R5 migration douce : acBonus et initBonus (1.x) lus tels quels, puis convertis par l’action bonus', () => {
  const s = mk({ class: 'fighter', acBonus: 1, initBonus: 2 });
  const d = R.derive(s);
  assert.ok(d.bonuses.some((b) => b.id === 'legacy-acBonus' && b.legacy && b.active));
  const g = game(s);
  g.do('bonus', { id: 'legacy-initBonus', label: 'Vigilance de la guilde' });
  assert.equal(g.s.initBonus, 0);
  assert.deepEqual(g.s.bonuses.map((b) => [b.id, b.target, b.value, b.label]), [['migrated-initBonus', 'init', 2, 'Vigilance de la guilde']]);
  assert.equal(R.derive(g.s).init, d.init);
});

// ------------------------------------------------------------ objets v2, B4 équipement porté, B-01, B-20
test('B-01 objets v2 : description, poids, rareté, harmonisation, charges gardés ; champs inconnus signalés', () => {
  const g = game(mk({ class: 'wizard' }));
  const r = g.do('itemAdd', { name: 'Bâton maison', description: 'Un bâton **gravé**', weight: 4, rarity: 'rare', attunement: true, charges: { max: 7, reset: 'long' }, entryId: 'e123', effects: 'x', cat: 'magic' });
  const it = g.s.inventory.at(-1);
  assert.deepEqual([it.desc, it.weight, it.rarity, it.attunement, it.charges, it.entryId], ['Un bâton **gravé**', 4, 'rare', true, { value: 7, max: 7, reset: 'long' }, 'e123']);
  assert.ok(codes(r).includes('fields-ignored')); assert.match(r.msgs[0].m, /effects/);
  g.do('itemCharges', { id: it.id, n: 3 });
  assert.equal(g.s.inventory.at(-1).charges.value, 4);
  assert.throws(() => g.do('itemCharges', { id: it.id, n: 5 }), (e) => e.code === 'charges-empty');
  g.do('longRest', {});
  assert.equal(g.s.inventory.at(-1).charges.value, 7, 'remise au maximum au repos long (déclarée)');
  g.do('itemUpdate', { id: it.id, fields: { weight: null, desc: 'Autre' } });
  assert.equal(g.s.inventory.at(-1).weight, undefined); assert.equal(g.s.inventory.at(-1).desc, 'Autre');
  assert.equal(R.derive(g.s).carry.capacity, 150, 'Medium : For × 15 lb (p. 178)');
});

test('B-20 même nom dans une autre catégorie : nouvelle ligne, signalée ; même catégorie : fusion', () => {
  const g = game(mk({}));
  g.do('itemAdd', { name: 'Potion de soins', qty: 3, cat: 'consumable' });
  assert.equal(g.do('itemAdd', { name: 'potion de soins', qty: 1, cat: 'consumable' }).q, 'Potion de soins +1');
  const r = g.do('itemAdd', { name: 'potion de soins', qty: 2, cat: 'gear' });
  assert.ok(codes(r).includes('item-not-merged')); assert.equal(g.s.inventory.length, 2);
  g.do('itemAdd', { name: 'Potion de soins', qty: 1 });
  assert.equal(g.s.inventory[0].qty, 5, 'sans catégorie : fusion avec la première');
});

test('B4 armure et bouclier équipés calculent la CA (p. 92) ; une seule armure à la fois ; arme équipée = attaque', () => {
  const g = game(mk({ class: 'fighter', level: 1, abilities: { str: 16, dex: 14 } }));
  g.do('itemAdd', { id: 'cm', name: 'Cotte de mailles', cat: 'armor' });
  g.do('itemAdd', { id: 'cuir', name: 'Armure de cuir +1', cat: 'armor' });
  g.do('itemAdd', { id: 'bo', name: 'Bouclier', nameEn: 'Shield', cat: 'armor' });
  g.do('itemAdd', { id: 'ls', name: 'Épée longue +1', cat: 'weapon' });
  assert.equal(g.s.inventory.find((x) => x.id === 'cuir').armor.magic, 1);
  assert.equal(R.derive(g.s).ac, 12);
  g.do('itemEquip', { id: 'cm' }); g.do('itemEquip', { id: 'bo' });
  assert.equal(R.derive(g.s).ac, 16 + 2);
  const r = g.do('itemEquip', { id: 'cuir' });
  assert.ok(codes(r).includes('item-unequipped'));
  assert.equal(R.derive(g.s).ac, 11 + 1 + 2 + 2);
  const atk0 = R.derive(g.s).attacks.length;
  g.do('itemEquip', { id: 'ls' });
  const a = R.derive(g.s).attacks.find((x) => x.itemId === 'ls');
  assert.deepEqual([a.hit, a.dmg, a.dmgVersatile, a.mastery], [3 + 2 + 1, '1d8+4', '1d10+4', 'sap']);
  assert.equal(R.derive(g.s).attacks.length, atk0 + 1);
  g.do('itemEquip', { id: 'ls', on: false });
  assert.equal(R.derive(g.s).attacks.length, atk0);
});

test('C11 arme du sac : maîtrise calculée d’après la catégorie et les classes (p. 31-77)', () => {
  const g = game(mk({ class: 'wizard', level: 1, abilities: { str: 14 } }));
  g.do('itemAdd', { id: 'gs', name: 'Épée à deux mains', cat: 'weapon', equipped: true });
  assert.equal(R.derive(g.s).attacks.find((x) => x.itemId === 'gs').hit, 2, 'magicien : pas de maîtrise des armes de guerre');
  const r = game(mk({ class: 'rogue', level: 1, abilities: { dex: 16 } }));
  r.do('itemAdd', { id: 'rp', name: 'Rapière', cat: 'weapon', equipped: true });
  assert.equal(R.derive(r.s).attacks.find((x) => x.itemId === 'rp').hit, 3 + 2, 'roublard : armes de guerre Finesse');
});

// ------------------------------------------------------------ R8 réserves
test('R8 réserve : le plafond ne règle que la jauge, humeurs saisies, récupération manuelle, commandes « pain +3 »', () => {
  const g = game(mk({ class: 'monk' }));
  g.do('setResource', { id: 'pain', name: 'Pain', nameEn: 'Bread', max: 6, value: 5, kind: 'stock', icon: 'bread', moods: { zero: 'Faim !', one: 'Dernier pain…', other: 'Serein.' } });
  g.do('stock', { id: 'pain', delta: 3 });
  let d = R.derive(g.s).resources.find((x) => x.id === 'pain');
  assert.deepEqual([d.value, d.max, d.kind, d.mood], [8, 6, 'stock', 'Serein.']);
  g.do('useResource', { id: 'pain', n: 7 });
  assert.equal(R.derive(g.s).resources.find((x) => x.id === 'pain').mood, 'Dernier pain…');
  assert.throws(() => g.do('stock', { id: 'pain', delta: -2 }), (e) => e.code === 'resource-empty');
  g.do('shortRest', {}); g.do('longRest', {});
  assert.equal(g.s.resources.pain.value, 1, 'pas de récupération au repos');
  const sheet = g.s;
  assert.deepEqual(R.parseCommand('pain +3', 'fr', { sheet }), { c: 'stock', args: { id: 'pain', delta: 3 } });
  assert.deepEqual(R.parseCommand('bread -1', 'en', { sheet }), { c: 'stock', args: { id: 'pain', delta: -1 } });
  assert.equal(R.apply(sheet, 'stock', { name: 'Pain', delta: 2 }).sheet.resources.pain.value, 3, 'annulable : une action comme les autres');
});

// ------------------------------------------------------------ R9 aptitudes en un geste
test('R9 Uncanny Metabolism (p. 51) : proposé au jet d’initiative, jamais imposé ; dés physiques', () => {
  const g = game(mk({ class: 'monk', level: 5, abilities: { dex: 16, wis: 14 } }));
  g.do('useResource', { id: 'focus', n: 4 }); g.do('damage', { amount: 12 });
  assert.throws(() => g.do('feature', { id: 'uncanny-metabolism' }), (e) => e.code === 'trigger-initiative');
  const start = g.do('combatStart', { init: 15 });
  assert.deepEqual(offer(start, 'offer-uncanny-metabolism'), { action: 'feature', args: { id: 'uncanny-metabolism', atInitiative: true } });
  assert.equal(g.s.resources.focus.used, 4, 'rien n’est appliqué sans le joueur');
  const hp = g.s.hp.current;
  g.do('feature', { id: 'uncanny-metabolism', atInitiative: true, given: [6] });
  assert.equal(g.s.resources.focus.used, 0); assert.equal(g.s.hp.current, Math.min(g.s.hp.max, hp + 6 + 5));
  const g2 = game(mk({ class: 'monk', level: 5 }));
  g2.do('useResource', { id: 'focus', n: 2 });
  g2.do('combatStart', { uncannyMetabolism: true, given: [3] });
  assert.equal(g2.s.resources.focus.used, 0, 'choisi au lancement du combat');
});

test('R9 Adrenaline Rush (p. 86) : Dash en action bonus et PV temporaires = maîtrise', () => {
  const g = game(mk({ species: 'orc', class: 'fighter', level: 5 }));
  g.do('combatStart', {});
  const r = g.do('feature', { id: 'adrenaline-rush' });
  assert.equal(g.s.hp.temp, 3); assert.equal(g.s.resources['adrenaline-rush'].used, 1); assert.equal(g.s.combat.turn.bonus, true);
  assert.match(r.q, /Adrenaline Rush/);
  assert.ok(codes(g.do('feature', { id: 'second-wind', given: [5] })).includes('bonus-used'), 'action bonus déjà prise ce tour');
});

test('R9 Relentless Endurance (p. 86) : proposée à 0 PV ; acceptée, 1 PV et la concentration revient (sauvegarde)', () => {
  const g = game(mk({ species: 'orc', class: 'fighter', level: 3, abilities: { con: 14 } }));
  g.do('concentration', { spell: 'Bless' });
  const r = g.do('damage', { amount: g.s.hp.current + 2 });
  assert.deepEqual(offer(r, 'offer-relentless-endurance'), { action: 'feature', args: { id: 'relentless-endurance' } });
  assert.equal(g.s.hp.current, 0, 'le SRD dit « can » : rien n’est appliqué seul');
  const re = g.do('feature', { id: 'relentless-endurance' });
  assert.equal(g.s.hp.current, 1); assert.deepEqual(g.s.conditions, []); assert.equal(g.s.concentration.spell, 'Bless');
  assert.ok(codes(re).includes('concentration-save'));
  assert.throws(() => g.do('feature', { id: 'relentless-endurance' }), R.RuleError);
  const massive = game(mk({ species: 'orc', class: 'fighter', level: 1 }));
  const m = massive.do('damage', { amount: 50 });
  assert.equal(offer(m, 'offer-relentless-endurance'), undefined, 'tué net (dégâts massifs) : pas de proposition');
});

test('R9 Deflect Attacks (p. 51) : réduction 1d10 + Dex + niveau dans les dégâts, renvoi proposé pour 1 point', () => {
  const g = game(mk({ class: 'monk', level: 5, abilities: { dex: 16, wis: 14 } }));
  const hp = g.s.hp.current;
  g.do('combatStart', {});
  const r = g.do('damage', { amount: 10, type: 'piercing', deflect: true, deflectRoll: 2 });
  assert.equal(g.s.hp.current, hp, '10 − (2 + 3 + 5) = 0');
  assert.equal(g.s.combat.turn.reaction, true);
  assert.deepEqual(offer(r, 'offer-deflect-redirect'), { action: 'feature', args: { id: 'deflect-redirect' } });
  const red = g.do('feature', { id: 'deflect-redirect', given: [4, 5] });
  assert.equal(red.data.damage, 4 + 5 + 3); assert.equal(g.s.resources.focus.used, 1);
  assert.throws(() => R.apply(g.s, 'damage', { amount: 5, type: 'fire', deflect: true }), (e) => e.code === 'deflect-type', 'feu : seulement dès Deflect Energy (niveau 13)');
  const slow = game(mk({ class: 'monk', level: 4 }));
  const h = slow.s.hp.current;
  slow.do('damage', { amount: 25, type: 'bludgeoning', slowFall: true });
  assert.equal(slow.s.hp.current, h - 5, 'Slow Fall : −5 × niveau de moine');
});

test('R9 techniques du moine : Flurry, Patient Defense (avec ou sans point), Step of the Wind, Stunning Strike', () => {
  const g = game(mk({ class: 'monk', level: 10, abilities: { wis: 14 } }));
  assert.match(g.do('feature', { id: 'flurry-of-blows' }).d, /3 frappes/);
  g.do('feature', { id: 'patient-defense', focus: false });
  assert.equal(g.s.resources.focus.used, 1);
  g.do('feature', { id: 'patient-defense', given: [3, 4] });
  assert.equal(g.s.hp.temp, 7, 'Heightened Focus (p. 52) : deux dés d’arts martiaux de PV temporaires');
  assert.ok(g.s.effects.some((e) => e.feature === 'dodge'));
  assert.match(g.do('feature', { id: 'stunning-strike' }).d, /DD 14/, '8 + Sag 2 + maîtrise 4');
  assert.equal(g.s.resources.focus.used, 3);
  assert.throws(() => R.apply(mk({ class: 'monk', level: 2 }), 'feature', { id: 'stunning-strike' }), (e) => e.code === 'no-feature');
});

test('R9 Rage (p. 28-29) : effet en cours, résistance B/P/S, dégâts de Rage avec la Force, fin à l’état Incapable d’agir', () => {
  const g = game(mk({ class: 'barbarian', level: 5, abilities: { str: 18 }, weapons: [{ name: 'Hache', nameEn: 'Greataxe', die: '1d12' }] }));
  g.do('concentration', { spell: 'Jump' });
  const r = g.do('feature', { id: 'rage' });
  assert.ok(codes(r).includes('concentration-lost'), 'pas de concentration en Rage');
  const d = R.derive(g.s);
  assert.equal(d.attacks[0].dmg, '1d12+6'); assert.equal(d.saves.str.adv, true);
  const hp = g.s.hp.current;
  g.do('damage', { amount: 9, type: 'slashing' });
  assert.equal(g.s.hp.current, hp - 4);
  g.do('damage', { amount: 9, type: 'fire' });
  assert.equal(g.s.hp.current, hp - 13, 'feu : pas de résistance');
  g.do('condition', { id: 'incapacitated' });
  assert.equal(g.s.effects.length, 0);
  assert.throws(() => R.apply(mk({ class: 'barbarian', level: 5, armor: 'plate', abilities: { str: 15 } }), 'feature', { id: 'rage' }), (e) => e.code === 'rage-heavy-armor');
});

test('R9 autres classes : Second Wind (p. 48), Lay On Hands (p. 53), Divine Spark (p. 37), Superior Defense (p. 52)', () => {
  const f = game(mk({ class: 'fighter', level: 3 }));
  f.do('damage', { amount: 10 });
  const hp = f.s.hp.current;
  f.do('feature', { id: 'second-wind', given: [7] });
  assert.equal(f.s.hp.current, hp + 10);
  const p = game(mk({ class: 'paladin', level: 3, conditions: [{ id: 'poisoned' }] }));
  p.do('damage', { amount: 8 });
  p.do('feature', { id: 'lay-on-hands', n: 6 });
  assert.equal(p.s.resources['lay-on-hands'].used, 6);
  p.do('feature', { id: 'lay-on-hands', cure: true });
  assert.equal(p.s.resources['lay-on-hands'].used, 11); assert.deepEqual(p.s.conditions, []);
  assert.throws(() => p.do('feature', { id: 'lay-on-hands', n: 5 }), (e) => e.code === 'resource-empty');
  const c = game(mk({ class: 'cleric', level: 7, abilities: { wis: 16 } }));
  c.do('damage', { amount: 20 });
  const ch = c.s.hp.current;
  // audit 2.0 (N9) : Divine Spark vise « another creature » (p. 37) : le soin est chiffré, la fiche du clerc ne change pas
  assert.throws(() => c.do('feature', { id: 'divine-spark', mode: 'heal', target: 'self', given: [4, 5] }), (e) => e.code === 'target-other-only');
  const sp = c.do('feature', { id: 'divine-spark', mode: 'heal', given: [4, 5] });
  assert.equal(sp.data.total, 4 + 5 + 3, '2d8 + Sag au niveau 7');
  assert.equal(c.s.hp.current, ch);
  const m = game(mk({ class: 'monk', level: 18 }));
  m.do('feature', { id: 'superior-defense' });
  const mh = m.s.hp.current;
  m.do('damage', { amount: 10, type: 'force' }); m.do('damage', { amount: 10, type: 'cold' });
  assert.equal(m.s.hp.current, mh - 10 - 5);
});

test('R9 liste des aptitudes de la fiche (derive().features) et ressource sans définition', () => {
  const ids = R.derive(mk({ species: 'orc', class: 'monk', level: 5 })).features.map((f) => f.id);
  for (const id of ['flurry-of-blows', 'patient-defense', 'step-of-the-wind', 'stunning-strike', 'deflect-redirect', 'uncanny-metabolism', 'adrenaline-rush', 'relentless-endurance']) assert.ok(ids.includes(id), id);
  const s = R.apply(mk({ class: 'fighter' }), 'setResource', { id: 'Baguette', max: 3 }).sheet;
  assert.equal(R.apply(s, 'feature', { id: 'baguette' }).sheet.resources.baguette.used, 1);
});

// ------------------------------------------------------------ R11 options d'attaque, R17, R22
test('R11 options d’attaque : Savage Attacker (armes, p. 87), Sneak Attack (Finesse ou distance, p. 62), frappe bonus (p. 50)', () => {
  const d = R.derive(mk({ species: 'orc', class: 'monk', level: 5, abilities: { dex: 16 }, feats: ['savage-attacker'], weapons: [{ name: 'Lance', nameEn: 'Spear', die: '1d6' }] }));
  assert.deepEqual(d.attackOptions.map((o) => o.id), ['savage-attacker', 'martial-arts-bonus']);
  assert.ok(d.attacks[0].options.includes('savage-attacker')); assert.ok(!d.unarmed.options.includes('savage-attacker'), 'pas une arme');
  const rog = R.derive(mk({ class: 'rogue', level: 5, weapons: [{ name: 'Rapière', nameEn: 'Rapier', die: '1d8', props: 'Finesse' }, { name: 'Massue', nameEn: 'Greatclub', die: '1d8' }] }));
  assert.equal(rog.attackOptions.find((o) => o.id === 'sneak-attack').dice, '3d6');
  assert.ok(rog.attacks[0].options.includes('sneak-attack')); assert.ok(!rog.attacks[1].options.includes('sneak-attack'));
  const tw = R.derive(mk({ class: 'fighter', abilities: { dex: 16 }, inventory: [{ id: 'sc', name: 'Cimeterre', qty: 1, cat: 'weapon', equipped: true, weapon: { srd: 'scimitar', die: '1d6', props: ['finesse', 'light'], category: 'martial', kind: 'melee' } }] })).attacks.find((a) => a.itemId === 'sc');
  assert.deepEqual([tw.dmg, tw.dmgOffhand, tw.options.includes('light-extra')], ['1d6+3', '1d6', true], 'Light (p. 89) : attaque supplémentaire sans le modificateur');
  const sv = R.savageRoll('1d8+4', { dice: [2], dice2: [7] });
  assert.deepEqual([sv.first.total, sv.second.total, sv.best, sv.total], [6, 11, 'second', 11]);
});

test('R17 Invisible : avantage à l’initiative (p. 184), libellé du jet', () => {
  const s = mk({ class: 'rogue', level: 3, abilities: { dex: 16 }, conditions: [{ id: 'invisible' }] });
  const t = R.d20Roll(s, { kind: 'init' }, { given: [4, 15] });
  assert.equal(t.adv, true); assert.equal(t.nat, 15); assert.equal(t.total, 15 + 3);
  assert.match(t.label, /Advantage \(Avantage\) : Invisible/);
});

test('R22 armes lancées : suivies pendant le combat, ramassage proposé à la fin (pas de règle « moitié », p. 89)', () => {
  const g = game(mk({ class: 'rogue', level: 3, inventory: [{ id: 'dg', name: 'Dagues', nameEn: 'Daggers', qty: 3, cat: 'weapon' }] }));
  g.do('combatStart', {});
  g.do('throwWeapon', { id: 'dg', n: 2 }); g.do('throwWeapon', { id: 'dg' });
  assert.equal(g.s.inventory[0].qty, 0); assert.equal(g.s.inventory.length, 1, 'la ligne reste');
  const end = g.do('combatEnd', {});
  assert.deepEqual(offer(end, 'offer-pickup'), { action: 'pickUp', args: { id: 'dg', n: 3 } });
  assert.equal(g.s.inventory[0].qty, 0, 'rien n’est ramassé seul');
  g.do('pickUp', { id: 'dg' });
  assert.equal(g.s.inventory[0].qty, 3);
  assert.deepEqual(R.parseCommand('lance 2 dagues'), { c: 'throwWeapon', args: { query: 'dagues', n: 2 } });
});

// ------------------------------------------------------------ dés physiques, XP
test('Dés physiques : d20 fournis (avantage), dés de dégâts fournis, Chance halfeline proposée', () => {
  const s = mk({ species: 'halfling', class: 'fighter', level: 1, abilities: { str: 16 } });
  const a = R.d20Roll(s, { kind: 'attack', attack: 0, adv: true }, { given: [7, 18] });
  assert.deepEqual([a.nat, a.total, a.adv], [18, 18 + 5, true]);
  assert.deepEqual(R.d20Roll(s, { kind: 'check', ability: 'str' }, { given: [1] }).offers, ['luck-reroll'], 'Luck (p. 85) : « you can reroll » → proposé');
  assert.equal(R.roll('2d6+3', { dice: [4, 6], kind: 'damage' }).total, 13);
  assert.equal(R.roll('2d6', { dice: [1, 2], minDie: 3 }).total, 6, 'Great Weapon Fighting (p. 88)');
  assert.throws(() => R.roll('1d20', { given: [21] }), R.RuleError);
  const down = R.apply(s, 'damage', { amount: s.hp.current }).sheet;
  assert.match(R.apply(down, 'deathSave', { given: [12] }).q, /succès/);
});

test('XP (p. 23) : seuils, registre, montée disponible sans être forcée', () => {
  assert.deepEqual([R.levelForXp(299), R.levelForXp(300), R.levelForXp(355000)], [1, 2, 20]);
  const g = game(mk({ class: 'fighter', level: 4 }));
  // une fiche de niveau 4 sans XP (créée en 1.x, ou importée) vaut le seuil de son niveau : 2 700 XP, pas 0 (QA MJ-04)
  assert.equal(R.derive(g.s).xp.total, 2700);
  const r = g.do('xp', { amount: 1000, reason: 'Gobelins', session: 3, by: 'Noah' }, { now: '2026-12-03T21:00:00Z' });
  assert.ok(!codes(r).includes('level-up-available'));
  assert.deepEqual(R.derive(g.s).xp, { total: 3700, level: 4, xpLevel: 4, next: 6500, toNext: 2800, levelUpAvailable: false, log: 1 });
  assert.ok(codes(g.do('xp', { amount: 2800 })).includes('level-up-available'));
  assert.equal(R.derive(g.s).xp.levelUpAvailable, true);
  assert.equal(g.s.level, 4, 'pas de montée automatique (le jalon reste possible)');
  const id = g.s.xpLog[0].id;
  assert.deepEqual([g.s.xpLog[0].reason, g.s.xpLog[0].session, g.s.xpLog[0].by], ['Gobelins', '3', 'Noah']);
  g.do('xp', { remove: id });
  assert.equal(g.s.xp, 5500);
  g.do('xp', { set: 3000 });
  assert.equal(g.s.xp, 3000); assert.equal(g.s.xpLog.at(-1).amount, -2500);
  assert.deepEqual(R.parseCommand('xp +300 gobelins'), { c: 'xp', args: { amount: 300, reason: 'gobelins' } });
});

// ------------------------------------------------------------ barre de commande (B-11, R9), libellés (B-19)
test('B-11 vente sans « pour », en FR et en EN ; aptitudes, équipement à la barre de commande', () => {
  assert.deepEqual(R.parseCommand('vends corde en soie 5 po'), { c: 'sell', args: { query: 'corde en soie', price: 5, unit: 'gp' } });
  assert.deepEqual(R.parseCommand('sell rope 5 gp', 'en'), { c: 'sell', args: { query: 'rope', price: 5, unit: 'gp' } });
  assert.deepEqual(R.parseCommand('vendu dague pour 2 po'), { c: 'sell', args: { query: 'dague', price: 2, unit: 'gp' } });
  assert.deepEqual(R.parseCommand('flurry'), { c: 'feature', args: { id: 'flurry-of-blows' } });
  assert.deepEqual(R.parseCommand('défense patiente sans point'), { c: 'feature', args: { id: 'patient-defense', focus: false } });
  assert.deepEqual(R.parseCommand('renvoi'), { c: 'feature', args: { id: 'deflect-redirect' } });
  assert.deepEqual(R.parseCommand('adrénaline'), { c: 'feature', args: { id: 'adrenaline-rush' } });
  assert.deepEqual(R.parseCommand('équipe le bouclier'), { c: 'itemEquip', args: { query: 'bouclier', on: true } });
  assert.deepEqual(R.parseCommand('lance 1d20').c, 'roll');
});

test('B-19 avantage demandé + désavantage (Empoisonné) : ils s’annulent et le libellé le dit', () => {
  const s = R.normalizeSheet(mk({ class: 'rogue', level: 4, conditions: [{ id: 'poisoned' }] }));
  const m = R.rollMods(s, { kind: 'check', skill: 'stealth', ability: 'dex', adv: true });
  assert.deepEqual([m.adv, m.dis, m.cancelled], [false, false, true]);
  assert.equal(R.modsLabel(m, 'en'), 'Advantage (requested) + Disadvantage (Poisoned) → cancel out');
  assert.equal(R.modsLabel(m, 'fr'), 'Advantage (Avantage) demandé + Disadvantage (Désavantage) : Poisoned (Empoisonné) → s’annulent');
});

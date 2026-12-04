/* Chantier R1 (ré-audit des règles 2.0, /home/claude/v2/audit-regles-2.0.md) : partie moteur.
   Un test par constat corrigé, avec la page du SRD 5.2.1. Règle d'or : ce que le SRD applique sans condition est
   automatisé ; ce qui dépend d'un choix (« can ») est proposé (msgs[].offer), jamais appliqué d'office. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as R from '../../shared/rules/index.js';
import { sheetPhrases, commonPhrases, myFeatures } from '../../shared/phrases.js';
import { computed } from '../../server/services/sheetsummary.js';
import { toText } from '../../server/services/srd.js';
import en from '../../web/src/i18n/en.js';

const mk = (o) => R.newSheet({ name: 'T', ...o });
const game = (s) => ({ s, r: null, do(a, args = {}, o) { this.r = R.apply(this.s, a, args, o); this.s = this.r.sheet; return this.r; } });
const codes = (r) => r.msgs.map((m) => m.code);
const offer = (r, code) => r.msgs.find((m) => m.code === code)?.offer;
const hasFx = (s, id) => (s.effects || []).some((e) => e.feature === id);
const data = (f) => JSON.parse(readFileSync(new URL(`../../web/data/${f}`, import.meta.url), 'utf8'));
const phrase = (sheet, id) => sheetPhrases(sheet, { termsStyle: 'french' }).find((p) => p.id === id);

// ------------------------------------------------------------ critique
test('N1 Ordre divin Protecteur (p. 37) et Ordre primitif Gardien (p. 42) : armes de guerre, armure lourde / intermédiaire', () => {
  const opt = (k, v) => ({ build: { options: { [k]: v } } });
  const cl = mk({ class: 'cleric', ...opt('divine-order', 'protector') });
  assert.ok(R.training(cl).armor.has('heavy')); assert.ok(R.training(cl).weapons.has('martial'));
  assert.ok(!R.training(mk({ class: 'cleric', ...opt('divine-order', 'thaumaturge') })).armor.has('heavy'));
  const dr = mk({ class: 'druid', ...opt('primal-order', 'warden') });
  assert.ok(R.training(dr).armor.has('medium')); assert.ok(R.training(dr).weapons.has('martial'));
  // conséquence chiffrée : épée longue maîtrisée (bonus de maîtrise au toucher) et cotte de mailles sans pénalité
  const sword = { id: 'ls', name: 'Épée longue', nameEn: 'Longsword', qty: 1, cat: 'weapon', equipped: true, weapon: { srd: 'longsword' } };
  const mail = { id: 'cm', name: 'Cotte de mailles', nameEn: 'Chain Mail', qty: 1, cat: 'armor', equipped: true, armor: { srd: 'chain-mail' } };
  const prot = R.derive(mk({ class: 'cleric', abilities: { str: 14 }, inventory: [sword, mail], ...opt('divine-order', 'protector') }));
  const thau = R.derive(mk({ class: 'cleric', abilities: { str: 14 }, inventory: [sword, mail], ...opt('divine-order', 'thaumaturge') }));
  assert.equal(prot.attacks.find((a) => a.itemId === 'ls').hit, 2 + 2);
  assert.equal(thau.attacks.find((a) => a.itemId === 'ls').hit, 2);
  assert.ok(!prot.saves.str.dis && thau.saves.str.dis, 'armure sans formation : désavantage aux jets de For et Dex (p. 92)');
});

// ------------------------------------------------------------ majeur
test('N2 Thaumaturge (p. 37) et Mage (p. 42) : + Sagesse (min +1) aux tests d’Intelligence (Arcanes, Religion / Nature)', () => {
  const cl = R.derive(mk({ class: 'cleric', abilities: { int: 10, wis: 16 }, build: { options: { 'divine-order': 'thaumaturge' } } }));
  assert.equal(cl.skills.religion.bonus, 0 + 3); assert.equal(cl.skills.arcana.bonus, 3); assert.equal(cl.skills.nature.bonus, 0);
  assert.ok(cl.skills.religion.bonusParts.some((p) => p.id === 'order-thaumaturge'));
  const dr = R.derive(mk({ class: 'druid', abilities: { int: 10, wis: 8 }, build: { options: { 'primal-order': 'magician' } } }));
  assert.equal(dr.skills.nature.bonus, 1, 'minimum +1'); assert.equal(dr.skills.arcana.bonus, 1); assert.equal(dr.skills.religion.bonus, 0);
  assert.equal(R.derive(mk({ class: 'cleric', abilities: { wis: 16 } })).skills.religion.bonus, 0, 'sans l’ordre : rien');
});

test('N6 Incapable d’agir (p. 184) : ni aptitude d’action, ni réaction ; Acharnement reste possible', () => {
  const f = game(mk({ class: 'fighter', level: 3 }));
  f.do('damage', { amount: f.s.hp.current });
  assert.throws(() => f.do('feature', { id: 'second-wind' }), (e) => e.code === 'incapacitated');
  const b = game(mk({ class: 'barbarian', level: 3 }));
  b.do('condition', { id: 'stunned', on: true });
  assert.throws(() => b.do('feature', { id: 'rage' }), (e) => e.code === 'incapacitated');
  const m = game(mk({ class: 'monk', level: 5 }));
  m.do('condition', { id: 'stunned', on: true });
  assert.throws(() => m.do('damage', { amount: 8, type: 'slashing', deflect: true }), (e) => e.code === 'incapacitated', 'Déviation d’assaut : réaction');
  const o = game(mk({ species: 'orc', class: 'fighter', level: 3 }));
  const down = o.do('damage', { amount: o.s.hp.current });
  const of = offer(down, 'offer-relentless-endurance');
  o.do(of.action, of.args);
  assert.equal(o.s.hp.current, 1, 'aptitude sans action (déclenchée par la chute à 0 PV)');
});

test('N8 phrases et résumé pour Claude : épuisement retiré de chaque d20 cité (p. 181), avantage d’initiative dit', () => {
  const sheet = mk({ class: 'rogue', level: 1, abilities: { dex: 18 }, exhaustion: 2, skills: { stealth: 2 }, weapons: [{ name: 'Dague', nameEn: 'Dagger', die: '1d4', props: 'Finesse' }] });
  const d = R.derive(sheet);
  assert.equal(d.d20malus, 4);
  assert.match(phrase(sheet, 's-init').en, /\(d20 \+0\)/);
  assert.match(phrase(sheet, 's-save-dex').en, new RegExp(`\\(d20 \\+${d.saves.dex.bonus - 4}\\)`));
  assert.match(phrase(sheet, 's-skill-stealth').en, new RegExp(`\\(d20 \\+${d.skills.stealth.bonus - 4}\\)`));
  assert.equal(d.attacks[0].hit, 6);
  assert.match(sheetPhrases(sheet).find((p) => p.id.startsWith('s-atk-') && p.en.includes('Dagger')).en, /\(d20 \+2\)/, 'Dague +6, épuisement −4');
  const c = computed(R, sheet);
  assert.equal(c.initiative, 0); assert.equal(c.saves.dex, d.saves.dex.bonus - 4);
  const inv = mk({ class: 'rogue', abilities: { dex: 14 }, conditions: [{ id: 'invisible' }] });
  assert.match(phrase(inv, 's-init').en, /with Advantage: \[total\] \(d20 \+2\)/);
  assert.equal(computed(R, inv).initiativeAdvantage, true);
});

test('N9 Étincelle divine (p. 37) : « another creature » — pas de soin sur soi', () => {
  const g = game(mk({ class: 'cleric', level: 2, abilities: { wis: 16 } }));
  g.do('damage', { amount: 5 });
  const hp = g.s.hp.current;
  assert.throws(() => g.do('feature', { id: 'divine-spark', mode: 'heal', target: 'self', given: [6] }), (e) => e.code === 'target-other-only');
  assert.equal(g.do('feature', { id: 'divine-spark', mode: 'heal', given: [6] }).data.total, 6 + 3);
  assert.equal(g.s.hp.current, hp);
});

test('B5 retour à la vie (glossaire « Dead », p. 180) : un niveau d’épuisement en moins, plus aucune harmonisation', () => {
  const g = game(mk({ class: 'fighter', level: 3, exhaustion: 3, inventory: [{ id: 'ring', name: 'Anneau', qty: 1, cat: 'magic' }] }));
  g.do('attune', { id: 'ring' });
  assert.deepEqual(g.s.attuned, ['ring']);
  g.do('damage', { amount: g.s.hp.current });
  g.do('deathSave', { result: 'nat1' }); g.do('deathSave', { result: 'failure' });
  const r = g.do('revive', { hp: 1 });
  assert.equal(g.s.exhaustion, 2); assert.deepEqual(g.s.attuned, []);
  assert.ok(codes(r).includes('attunement-lost')); assert.match(r.d, /épuisement 3 → 2/);
  const six = game(mk({ class: 'fighter', level: 3, exhaustion: 6 }));
  six.do('revive', { hp: 1 });
  assert.equal(six.s.exhaustion, 5);
});

test('C9 Primal Champion (p. 30) et Body and Mind (p. 52) : +4 à deux caractéristiques (max 25), PV rétroactifs', () => {
  const b = game(mk({ class: 'barbarian', level: 19, abilities: { str: 20, con: 20 } }));
  const max0 = b.s.hp.max;
  const r = b.do('levelUp', { hp: 7 });
  assert.deepEqual([b.s.abilities.str, b.s.abilities.con], [24, 24]);
  assert.equal(b.s.hp.max, max0 + 7 + 2 * 20, 'Con +5 → +7 : +2 PV max par niveau');
  assert.ok(codes(r).includes('capstone'));
  const m = game(mk({ class: 'monk', level: 19, abilities: { dex: 18, wis: 23 } }));
  m.do('advance', { hp: 5 });
  assert.deepEqual([m.s.abilities.dex, m.s.abilities.wis], [22, 25], 'maximum 25');
  const f = game(mk({ class: 'fighter', level: 19, abilities: { str: 20 } }));
  f.do('levelUp', { hp: 6 });
  assert.equal(f.s.abilities.str, 20, 'autres classes : rien');
});

// ------------------------------------------------------------ mineur
test('N10 Large Form (Goliath, p. 86) : vitesse +10 ft', () => {
  const g = game(mk({ species: 'goliath', class: 'fighter', level: 5 }));
  assert.equal(R.derive(g.s).speed, 35);
  g.do('feature', { id: 'large-form' });
  assert.equal(R.derive(g.s).speed, 45);
});

test('N11 Dodge (p. 181, Patient Defense) : avantage aux sauvegardes de Dex, perdu à vitesse 0', () => {
  const g = game(mk({ class: 'monk', level: 2 }));
  g.do('feature', { id: 'patient-defense' });
  assert.equal(R.derive(g.s).saves.dex.adv, true);
  g.do('condition', { id: 'grappled', on: true });
  assert.ok(!R.derive(g.s).saves.dex.adv, 'Empoigné : vitesse 0');
});

test('N12 Great Weapon Fighting (p. 88) : minDie 3 pour une arme à deux mains, et la Polyvalente tenue à deux mains', () => {
  const inv = [{ id: 'gs', name: 'Épée à deux mains', nameEn: 'Greatsword', qty: 1, cat: 'weapon', equipped: true, weapon: { srd: 'greatsword' } },
    { id: 'ls', name: 'Épée longue', nameEn: 'Longsword', qty: 1, cat: 'weapon', equipped: true, weapon: { srd: 'longsword' } },
    { id: 'lb', name: 'Arc long', nameEn: 'Longbow', qty: 1, cat: 'weapon', equipped: true, weapon: { srd: 'longbow' } }];
  const d = R.derive(mk({ class: 'fighter', feats: ['great-weapon-fighting'], abilities: { str: 16 }, inventory: inv }));
  const w = (id) => d.attacks.find((a) => a.itemId === id);
  assert.equal(w('gs').minDie, 3); assert.equal(w('ls').minDie, undefined); assert.equal(w('ls').minDieVersatile, 3);
  assert.equal(w('lb').minDie, undefined, 'arme de corps à corps seulement');
  assert.equal(R.rollDice('2d6+3', { minDie: w('gs').minDie, dice: [1, 2] }).total, 3 + 3 + 3);
  const src = readFileSync(new URL('../../server/services/dice.js', import.meta.url), 'utf8');
  assert.match(src, /minDie: Number\(minDie\) === 3/, 'le service de dés transmet minDie au moteur');
});

test('N13 munitions (p. 89) : « you can spend 1 minute to recover half » → proposé, appliqué à la demande', () => {
  const g = game(mk({ class: 'ranger', inventory: [{ id: 'ar', name: 'Flèches', nameEn: 'Arrows', qty: 20, cat: 'ammo' }] }));
  g.do('combatStart'); g.do('shoot', { n: 5 });
  const r = g.do('combatEnd');
  assert.equal(g.s.inventory[0].qty, 15, 'rien d’office');
  assert.deepEqual(offer(r, 'offer-recover-ammo'), { action: 'pickUp', args: { id: 'ar', n: 2 } });
  g.do('pickUp', { id: 'ar', n: 2 });
  assert.equal(g.s.inventory[0].qty, 17);
  assert.throws(() => g.do('pickUp', { id: 'ar' }), (e) => e.code === 'nothing-to-recover');
  const h = game(mk({ class: 'ranger', inventory: [{ id: 'ar', name: 'Flèches', nameEn: 'Arrows', qty: 20, cat: 'ammo' }] }));
  h.do('combatStart'); h.do('shoot', { n: 5 });
  assert.equal(h.do('combatEnd', { recover: true }).data.summary.recovered, 2);
  assert.equal(h.s.inventory[0].qty, 17);
});

test('N14 Stunning Strike (p. 51) : proposée en armure (aucune condition d’armure)', () => {
  const d = R.derive(mk({ class: 'monk', level: 5, inventory: [{ id: 'la', name: 'Armure de cuir', nameEn: 'Leather Armor', qty: 1, cat: 'armor', equipped: true, armor: { srd: 'leather-armor' } }] }));
  assert.ok(d.unarmed.options.includes('stunning-strike'));
});

test('N15 Acharnement (p. 86) : la Rage terminée par la chute à 0 PV revient', () => {
  const g = game(mk({ species: 'orc', class: 'barbarian', level: 3 }));
  g.do('feature', { id: 'rage' });
  const down = g.do('damage', { amount: g.s.hp.current + 4, type: 'fire' }); // le feu n'est pas réduit par la Rage
  assert.ok(!hasFx(g.s, 'rage'));
  const o = offer(down, 'offer-relentless-endurance');
  const r = g.do(o.action, o.args);
  assert.equal(g.s.hp.current, 1); assert.ok(hasFx(g.s, 'rage')); assert.match(r.d, /Rage/);
});

test('N16 Rage persistante (barbare 15, p. 30) : fin sur Inconscient seulement ; regain proposé à l’initiative, 1/repos long', () => {
  const g = game(mk({ class: 'barbarian', level: 15 }));
  g.do('feature', { id: 'rage' });
  g.do('condition', { id: 'stunned', on: true });
  assert.ok(hasFx(g.s, 'rage'), 'Étourdi ne suffit pas');
  g.do('condition', { id: 'unconscious', on: true });
  assert.ok(!hasFx(g.s, 'rage'));
  const low = game(mk({ class: 'barbarian', level: 14 }));
  low.do('feature', { id: 'rage' }); low.do('condition', { id: 'stunned', on: true });
  assert.ok(!hasFx(low.s, 'rage'));
  const h = game(mk({ class: 'barbarian', level: 15 }));
  h.do('feature', { id: 'rage' });
  const st = h.do('combatStart', { init: 12 });
  const o = offer(st, 'offer-persistent-rage');
  assert.deepEqual(o, { action: 'feature', args: { id: 'persistent-rage', atInitiative: true } });
  assert.equal(h.s.resources.rage.used, 1, 'proposé, pas appliqué');
  h.do(o.action, o.args);
  assert.equal(h.s.resources.rage.used, 0);
  assert.throws(() => h.do('feature', { id: 'persistent-rage' }), (e) => e.code === 'trigger-initiative');
  h.do('combatEnd'); h.do('feature', { id: 'rage' });
  assert.ok(!offer(h.do('combatStart', { init: 10 }), 'offer-persistent-rage'), 'une fois par repos long');
  h.do('combatEnd'); h.do('longRest');
  h.do('feature', { id: 'rage' });
  assert.ok(offer(h.do('combatStart', { init: 10 }), 'offer-persistent-rage'));
});

test('N17 immunités : Aura of Courage (paladin 10, p. 55), Mindless Rage (Berserker 6, p. 30)', () => {
  const p = game(mk({ class: 'paladin', level: 10 }));
  assert.throws(() => p.do('condition', { id: 'frightened', on: true }), (e) => e.code === 'condition-immune');
  p.do('condition', { id: 'stunned', on: true });
  p.do('condition', { id: 'frightened', on: true });
  assert.ok(p.s.conditions.some((c) => c.id === 'frightened'), 'aura inactive sous Incapable d’agir');
  const b = game(mk({ class: 'barbarian', level: 6, subclass: 'path-of-the-berserker' }));
  b.do('condition', { id: 'charmed', on: true });
  const r = b.do('feature', { id: 'rage' });
  assert.ok(!b.s.conditions.some((c) => c.id === 'charmed')); assert.ok(codes(r).includes('condition-immune'));
  assert.throws(() => b.do('condition', { id: 'frightened', on: true }), (e) => e.code === 'condition-immune');
});

test('N18 Relentless Hunter (rôdeur 13, p. 59) : pas de sauvegarde de concentration pour Hunter’s Mark', () => {
  const g = game(mk({ class: 'ranger', level: 13 }));
  g.do('concentration', { spell: 'Hunter’s Mark' });
  assert.ok(!codes(g.do('damage', { amount: 12 })).includes('concentration-save'));
  g.do('concentration', { spell: 'Bless' });
  assert.ok(codes(g.do('damage', { amount: 4 })).includes('concentration-save'));
  const low = game(mk({ class: 'ranger', level: 12 }));
  low.do('concentration', { spell: 'Marque du chasseur' });
  assert.ok(codes(low.do('damage', { amount: 4 })).includes('concentration-save'));
});

test('N19 Powerful Build (Goliath, p. 86) : capacité de port d’une taille au-dessus', () => {
  assert.equal(R.derive(mk({ species: 'goliath', class: 'fighter', abilities: { str: 16 } })).carry.capacity, 16 * 15 * 2);
  assert.equal(R.derive(mk({ species: 'human', class: 'fighter', abilities: { str: 16 } })).carry.capacity, 16 * 15);
});

test('N20 Rage (p. 29) : prend fin en enfilant une armure lourde', () => {
  const g = game(mk({ class: 'barbarian', level: 3, inventory: [{ id: 'pl', name: 'Harnois', nameEn: 'Plate Armor', qty: 1, cat: 'armor', armor: { srd: 'plate-armor' } }] }));
  g.do('feature', { id: 'rage' });
  const r = g.do('itemEquip', { id: 'pl', on: true });
  assert.ok(!hasFx(g.s, 'rage')); assert.ok(codes(r).includes('rage-ended'));
});

test('N24 Déviation d’assaut : tout type de dégâts au niveau 13 (Deflect Energy, p. 52)', () => {
  assert.match(phrase(mk({ class: 'monk', level: 12 }), 'k-deflect').fr, /contondants, perforants ou tranchants/);
  assert.doesNotMatch(phrase(mk({ class: 'monk', level: 13 }), 'k-deflect').fr, /contondants/);
});

test('N25 noms VF 2024 (AideDD) identiques dans le moteur, les phrases et la liste des aptitudes', () => {
  const monk = mk({ class: 'monk', level: 5 });
  const all = JSON.stringify([sheetPhrases(monk, { termsStyle: 'french' }), myFeatures(monk, { termsStyle: 'french' }), sheetPhrases(mk({ class: 'barbarian', level: 2 }), { termsStyle: 'french' }), R.derive(monk).features]);
  for (const bad of ['Défense patiente', 'Pas du vent', 'Parade de projectiles', 'crédo', 'focalisation', 'Attaque téméraire']) assert.ok(!all.includes(bad), bad);
  // QA joueur J-24 : terme de jeu avec sa majuscule dans les phrases (« Focus Point (Point de Credo) », comme « Esquive »)
  for (const good of ['Patience défensive', 'Porté par le vent', 'Déviation d’assaut', 'Point de Credo', 'Témérité']) assert.ok(all.includes(good), good);
  const g = game(mk({ class: 'monk', level: 3 }));
  assert.match(g.do('damage', { amount: 5, type: 'piercing', deflect: true, deflectRoll: 10 }).msgs[0].m, /Déviation d’assaut/);
  assert.equal(R.actionLabel('drinkPotion', 'fr'), 'Boire une potion de guérison');
  assert.equal(R.derive(monk).resources.find((r) => r.id === 'focus').fr, 'Points de Credo');
  const ftr = R.derive(mk({ class: 'fighter', level: 3, subclass: 'champion', feats: ['savage-attacker'], weapons: [{ name: 'Hache', nameEn: 'Handaxe', die: '1d6' }] }));
  assert.equal(ftr.initiative.advWhy[0].fr, 'Athlète accompli');
  assert.equal(ftr.attackOptions.find((o) => o.id === 'savage-attacker').fr, 'Savage Attacker (Sauvagerie martiale)');
});

test('N29 Uncanny Metabolism (p. 51) : seulement au jet d’initiative', () => {
  const g = game(mk({ class: 'monk', level: 2 }));
  g.do('feature', { id: 'flurry-of-blows' });
  g.do('combatStart', { init: 14 });
  assert.throws(() => g.do('feature', { id: 'uncanny-metabolism' }), (e) => e.code === 'trigger-initiative');
  g.do('feature', { id: 'uncanny-metabolism', atInitiative: true, given: [3] });
  assert.equal(g.s.resources.focus.used, 0);
});

test('N30 données : les sept sacs d’équipement dans « Equipment Packs »', () => {
  const packs = data('srd-equipement.json').filter((x) => /Pack$/.test(x.n));
  assert.equal(packs.length, 7);
  for (const p of packs) assert.ok(p.cat.includes('Equipment Packs'), p.n);
});

test('F6 Help (p. 182-183) : aider un test exige une maîtrise de compétence ou d’outil ; aider une attaque, ennemi à 5 ft', () => {
  const c = commonPhrases();
  assert.match(c.find((p) => p.id === 'c-help').en, /proficiency/);
  assert.match(c.find((p) => p.id === 'c-help-attack').en, /within 5 feet/);
  const help = data('lexique.json').actions.find((a) => a.en === 'Help');
  assert.match(help.bref, /maîtrises/); assert.match(help.brefEn, /proficiencies/);
});

test('E7 terminologie 2024 : « Hit Point Dice », « Using a Higher-Level Spell Slot »', () => {
  const p = phrase(mk({ class: 'fighter', level: 2 }), 's-hd-d10');
  assert.match(p.en, /Hit Point Die/); assert.equal(p.sit.en, 'Hit Point Dice');
  assert.equal(en['w.perso.hitDice'], 'Hit Point Dice');
  assert.match(toText('sort', { n: 'Fireball', hl: 'The damage increases by 1d6.' }, 'en'), /Using a Higher-Level Spell Slot: The damage/);
  assert.match(toText('sort', { n: 'Fireball', hl: 'The damage increases by 1d6.' }, 'fr'), /Emplacement de niveau supérieur : The damage/);
  assert.ok(data('lexique.json').termes.some((x) => x.en.startsWith('Hit Point Dice')));
});

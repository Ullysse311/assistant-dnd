/* Moteur des sorts (shared/rules/spells.js) : tables de préparation du SRD 5.2.1, lancement (emplacement ≥ niveau,
   pacte, rituel, aptitude), concentration, listes de classe, toujours préparés, rétrocompatibilité de sheet.spells. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';
import { SPELLS, wizard, cleric } from './fixtures/b2-scenarios.js';

const LIB = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-sorts.json', import.meta.url), 'utf8'));
const sp = (id) => LIB.find((x) => x.id === id);
const ap = (s, a, args, lang) => R.apply(s, a, args, { lang, now: '2026-12-02T20:00:00.000Z' });
const sheet = (classes, abilities = {}) => R.newSheet({ name: 'T', classes, abilities: { int: 16, wis: 16, cha: 16, ...abilities } });

test('tables « … Features » : sorts mineurs et sorts préparés (exemples du SRD)', () => {
  // SRD p. 25 : « level 4 Ranger / level 3 Sorcerer … five level 1 Ranger spells … six Sorcerer spells … four Sorcerer cantrips »
  assert.equal(R.preparedMax('ranger', 4), 5);
  assert.equal(R.preparedMax('sorcerer', 3), 6);
  assert.equal(R.cantripsMax('sorcerer', 3), 4);
  assert.equal(R.maxSpellLevel('ranger', 4), 1);
  assert.equal(R.maxSpellLevel('sorcerer', 3), 2);
  // « if you're a level 3 Wizard, your list of prepared spells can include six spells of levels 1 and 2 »
  assert.equal(R.preparedMax('wizard', 3), 6);
  assert.equal(R.maxSpellLevel('wizard', 3), 2);
  assert.equal(R.preparedMax('paladin', 5), 6); // exemple du paladin de niveau 5
  assert.equal(R.cantripsMax('cleric', 1, { 'divine-order': 'thaumaturge' }), 4, 'Thaumaturge : un sort mineur de plus');
  assert.equal(R.cantripsMax('druid', 1, { 'primal-order': 'magician' }), 3);
  assert.equal(R.cantripsMax('paladin', 2, { 'fighting-style': 'blessed-warrior' }), 2);
  assert.equal(R.maxSpellLevel('warlock', 9), 5);
  assert.equal(R.cantripsMax('fighter', 5), 0);
  assert.deepEqual(R.spellListsFor('bard', 10), ['Bard', 'Cleric', 'Druid', 'Wizard'], 'Secrets magiques');
  assert.deepEqual(R.spellListsFor('bard', 9), ['Bard']);
  // quand la liste peut changer (table Spell Preparation by Class)
  assert.deepEqual([R.SPELLCASTING.cleric.change, R.SPELLCASTING.paladin.change, R.SPELLCASTING.bard.change], [{ when: 'long', count: 'any' }, { when: 'long', count: 'one' }, { when: 'level', count: 'one' }]);
  assert.match(R.changeRuleText('paladin'), /repos long.*un sort/);
  assert.match(R.changeRuleText('sorcerer', 'en'), /^When you gain a Sorcerer level, you can replace one prepared spell/);
});

test('liste de classe tirée du SRD (srd-sorts.json) : niveau préparable et sorts mineurs', () => {
  const w3 = R.classSpellList('wizard', LIB, { level: 3 });
  assert.ok(w3.length > 40 && w3.every((r) => r.cls.includes('Wizard') && r.lvl <= 2));
  assert.ok(R.classSpellList('cleric', LIB, { cantrips: true }).every((r) => r.lvl === 0));
  assert.ok(R.classSpellList('bard', LIB, { level: 10 }).some((r) => r.id === 'cure-wounds' || r.cls.includes('Cleric')));
  assert.equal(R.classSpellList('fighter', LIB).length, 0);
  assert.ok(R.onClassList(sp('fireball'), 'wizard') && !R.onClassList(sp('fireball'), 'cleric'));
});

test('lancer : emplacement du niveau du sort ou plus, niveau supérieur, plus d’emplacement', () => {
  let s = wizard(3);
  let r = ap(s, 'cast', { id: 'magic-missile' });
  assert.equal(r.data.level, 1); assert.equal(r.data.how, 'slot');
  assert.equal(r.sheet.slots['1'].used, 1);
  r = ap(r.sheet, 'cast', { id: 'magic-missile', level: 2 });
  assert.equal(r.data.level, 2); assert.equal(r.sheet.slots['2'].used, 1);
  assert.ok(r.msgs.some((m) => m.code === 'upcast'));
  s = r.sheet;
  for (let i = 0; i < 3; i++) s = ap(s, 'cast', { id: 'magic-missile', level: 1 }).sheet;
  assert.equal(s.slots['1'].used, 4);
  r = ap(s, 'cast', { id: 'magic-missile' });
  assert.equal(r.data.level, 2, 'plus de niveau 1 : le plus petit emplacement disponible');
  assert.throws(() => ap(s, 'cast', { id: 'magic-missile', level: 1 }), (e) => e.code === 'no-slot-left');
  assert.equal(r.sheet.slots['2'].used, 2, 'magicien 3 : deux emplacements de niveau 2');
  assert.throws(() => ap(r.sheet, 'cast', { id: 'magic-missile' }, 'en'), (e) => e.code === 'no-slot-left' && /No spell slot of level 1 or higher/.test(e.message));
});

test('lancer : sort mineur sans emplacement, rituel (+10 minutes), sort non préparé refusé', () => {
  const s = wizard(3);
  const c = ap(s, 'cast', { id: 'fire-bolt' });
  assert.equal(c.data.how, 'cantrip'); assert.deepEqual(c.sheet.slots, s.slots);
  // magicien : Savoir rituel, le sort du grimoire n'a pas besoin d'être préparé
  const rit = ap(s, 'cast', { id: 'detect-magic', ritual: true });
  assert.equal(rit.data.how, 'ritual'); assert.deepEqual(rit.sheet.slots, s.slots);
  assert.match(rit.d, /\+10 minutes/);
  assert.equal(rit.sheet.concentration.spell, 'Detect Magic', 'Detect Magic demande la concentration');
  assert.throws(() => ap(s, 'cast', { id: 'detect-magic' }), (e) => e.code === 'not-prepared', 'sans rituel : il faut le préparer');
  assert.throws(() => ap(s, 'cast', { id: 'magic-missile', ritual: true }), (e) => e.code === 'not-ritual');
  assert.throws(() => ap(s, 'cast', { id: 'fire-bolt', ritual: true }), (e) => e.code === 'ritual-cantrip');
  // clerc : le rituel doit être préparé
  const cl = ap(cleric(3), 'spellAdd', { spell: SPELLS['detect-magic'], classId: 'cleric' }).sheet;
  assert.throws(() => ap(cl, 'cast', { id: 'detect-magic', ritual: true }), (e) => e.code === 'not-prepared');
});

test('concentration : un sort à concentration met fin au précédent ; le nom stocké est le même dans les deux langues', () => {
  const s = ap(cleric(3), 'concentration', { spell: 'Shield of Faith' }).sheet;
  const fr = ap(s, 'cast', { id: 'bless' });
  const en = ap(s, 'cast', { id: 'bless' }, 'en');
  assert.deepEqual(fr.sheet, en.sheet);
  assert.equal(fr.sheet.concentration.spell, 'Bless');
  assert.ok(fr.msgs.some((m) => m.code === 'concentration-replaced'));
  assert.equal(R.concentrationLabel(fr.sheet), 'Bless (Bénédiction)');
  assert.equal(R.concentrationLabel(fr.sheet, 'en'), 'Bless');
  const mm = ap(wizard(3), 'cast', { id: 'magic-missile' });
  assert.equal(mm.sheet.concentration, null, 'sans concentration');
});

test('magie de pacte, multiclassage occultiste/magicien, lancement grâce à une aptitude', () => {
  let s = ap(sheet([{ id: 'warlock', level: 5 }]), 'spellAdd', { spell: SPELLS.hex, classId: 'warlock', prepared: true }).sheet;
  let r = ap(s, 'cast', { id: 'hex' });
  assert.deepEqual([r.data.how, r.data.level, r.sheet.pactSlots.used], ['pact', 3, 1]);
  // magicien 3 / occultiste 2 : un emplacement de pacte peut lancer un sort de magicien et inversement (SRD p. 26)
  s = sheet([{ id: 'wizard', level: 3 }, { id: 'warlock', level: 2 }]);
  s = ap(ap(s, 'spellAdd', { spell: SPELLS['magic-missile'], classId: 'wizard', prepared: true }).sheet, 'spellAdd', { spell: SPELLS.hex, classId: 'warlock', prepared: true }).sheet;
  r = ap(s, 'cast', { id: 'magic-missile', pact: true });
  assert.equal(r.data.how, 'pact');
  r = ap(s, 'cast', { id: 'hex', level: 2 });
  assert.equal(r.data.how, 'slot');
  // Châtiment de paladin : Divine Smite sans emplacement une fois par repos long
  s = ap(sheet([{ id: 'paladin', level: 2 }]), 'spellSync', { spells: LIB }).sheet;
  const ds = R.findSpell(s, 'divine-smite');
  assert.ok(ds && ds.always && ds.free === 'paladins-smite');
  assert.deepEqual(R.castOptions(s, ds).free, ['paladins-smite']);
  r = ap(s, 'cast', { id: 'divine-smite', free: true });
  assert.equal(r.data.how, 'free'); assert.equal(r.sheet.resources['paladins-smite'].used, 1); assert.equal(r.sheet.slots['1'].used, 0);
  assert.throws(() => ap(r.sheet, 'cast', { id: 'divine-smite', free: 'paladins-smite' }), (e) => e.code === 'resource-empty');
  // Ennemi juré : Hunter's Mark sans emplacement (2 fois au niveau 1)
  s = ap(sheet([{ id: 'ranger', level: 1 }]), 'spellSync', { spells: LIB }).sheet;
  assert.equal(R.castOptions(s, R.findSpell(s, 'hunters-mark')).free[0], 'favored-enemy');
});

test('toujours préparés : sous-classe, terrain du Cercle de la Terre, ne comptent pas dans le maximum', () => {
  let s = cleric(5);
  assert.deepEqual(R.alwaysPrepared(s).map((x) => x.id).sort(), ['aid', 'bless', 'cure-wounds', 'lesser-restoration', 'mass-healing-word', 'revivify'].sort());
  s = ap(s, 'spellSync', { spells: LIB }).sheet;
  const st = R.spellStatus(s).find((x) => x.classId === 'cleric');
  assert.equal(st.prepared.count, 0, 'Bless est toujours préparé : il ne compte pas');
  assert.equal(st.prepared.max, 9);
  // druide du Cercle de la Terre : le terrain choisi change les sorts ; spellSync retire ceux de l'ancien terrain
  let d = R.newSheet({ name: 'D', classes: [{ id: 'druid', level: 5, subclass: 'circle-of-the-land' }], abilities: { wis: 16 } });
  d.build = { options: { land: 'arid' } };
  d = ap(d, 'spellSync', { spells: LIB }).sheet;
  assert.ok(R.findSpell(d, 'fireball') && R.findSpell(d, 'speak-with-animals'));
  d.build.options.land = 'polar';
  const r = ap(d, 'spellSync', { spells: LIB });
  assert.ok(r.data.removed.includes('fireball') && r.data.added.includes('sleet-storm'));
  assert.ok(!R.findSpell(r.sheet, 'fireball'));
  assert.ok(R.spellChangeHints(r.sheet, 'long').some((m) => /terrain/.test(m.m)));
});

test('ajouter, préparer, remplacer : liste de la classe, niveau préparable, maximum de la table', () => {
  let s = R.newSheet({ name: 'C', classes: [{ id: 'cleric', level: 1 }], abilities: { wis: 16 } });
  assert.throws(() => ap(s, 'spellAdd', { spell: sp('fireball'), classId: 'cleric' }), (e) => e.code === 'spell-level-too-high');
  assert.throws(() => ap(s, 'spellAdd', { spell: sp('magic-missile'), classId: 'cleric' }), (e) => e.code === 'spell-not-on-list');
  assert.throws(() => ap(s, 'spellAdd', { spell: sp('bless'), classId: 'rogue' }), (e) => e.code === 'unknown-class');
  for (const id of ['bless', 'cure-wounds', 'guiding-bolt', 'shield-of-faith']) s = ap(s, 'spellAdd', { spell: sp(id), classId: 'cleric', prepared: true }).sheet;
  s = ap(s, 'spellAdd', { spell: sp('healing-word'), classId: 'cleric' }).sheet;
  assert.throws(() => ap(s, 'spellPrepare', { id: 'healing-word' }), (e) => e.code === 'prepared-full' && e.params?.max === 4 || e.code === 'prepared-full');
  s = ap(s, 'spellPrepare', { id: 'bless', on: false }).sheet;
  const r = ap(s, 'spellPrepare', { id: 'healing-word' });
  assert.equal(r.d, '4/4');
  assert.throws(() => ap(r.sheet, 'spellAdd', { spell: sp('bless'), classId: 'cleric' }), (e) => e.code === 'spell-duplicate');
  // remplacement (changement après un repos long)
  const rep = ap(r.sheet, 'spellAdd', { spell: sp('command'), classId: 'cleric', prepared: true, replace: 'guiding-bolt' });
  assert.ok(R.findSpell(rep.sheet, 'command') && !R.findSpell(rep.sheet, 'guiding-bolt'));
  // trop de sorts : avertissement, pas d'erreur (saisie en cours, objet, MJ)
  const over = ap(rep.sheet, 'spellAdd', { spell: sp('sanctuary'), classId: 'cleric', prepared: true });
  assert.ok(over.msgs.some((m) => m.code === 'too-many-prepared'));
  // un sort de magicien de niveau 1+ va dans le grimoire
  const w = ap(R.newSheet({ name: 'W', classes: [{ id: 'wizard', level: 1 }] }), 'spellAdd', { spell: sp('sleep'), classId: 'wizard' }).sheet;
  assert.equal(R.findSpell(w, 'sleep').book, true);
  assert.deepEqual(R.spellStatus(w)[0].spellbook, { count: 1, min: 6 });
  // Secrets magiques : un barde de niveau 10 peut préparer un sort de clerc
  const b = R.newSheet({ name: 'B', classes: [{ id: 'bard', level: 10 }], abilities: { cha: 16 } });
  assert.doesNotThrow(() => ap(b, 'spellAdd', { spell: sp('guiding-bolt'), classId: 'bard', prepared: true }));
});

test('rétrocompatibilité : ancienne liste libre (noms seuls), fiche 1.3.3 sans sorts', () => {
  const old = R.newSheet({ name: 'Vieux', classes: [{ id: 'wizard', level: 3 }] });
  old.spells = ['Fireball', { name: 'Bouclier', level: 1 }];
  const list = R.normSpells(old.spells);
  assert.deepEqual(list.map((x) => [x.id, x.level]), [['fireball', 1], ['bouclier', 1]]);
  // sort libre (sans classe) : pas de contrôle de préparation ; la fiche reste lisible
  const r = ap(old, 'cast', { name: 'Bouclier' });
  assert.equal(r.data.how, 'slot');
  assert.equal(R.derive(old).spellDc, R.derive({ ...old, spells: undefined }).spellDc);
  // fiche sans champ spells : spellStatus fonctionne
  const st = R.spellStatus(R.newSheet({ name: 'N', classes: [{ id: 'sorcerer', level: 1 }], abilities: { cha: 15 } }));
  assert.deepEqual([st[0].cantrips, st[0].prepared, st[0].dc, st[0].attack], [{ count: 0, max: 4 }, { count: 0, max: 2 }, 12, 4]);
  // forme { known, prepared } (synergies.js)
  assert.equal(R.normSpells({ known: ['Light'], prepared: ['Sleep'] }).find((x) => x.id === 'sleep').prepared, true);
});

test('DD et attaque de sort : bonus de la fiche via derive() quand il est fourni', () => {
  const s = R.newSheet({ name: 'S', classes: [{ id: 'cleric', level: 5 }, { id: 'wizard', level: 1 }], abilities: { wis: 18, int: 14 } });
  const st = R.spellStatus(s, { derived: R.derive(s) });
  assert.deepEqual(st.map((x) => [x.classId, x.dc, x.attack]), [['cleric', 15, 7], ['wizard', 13, 5]]);
  const fake = { spellcasting: [{ classId: 'cleric', dc: 16, attack: 8 }] };
  assert.equal(R.spellStatus(s, { derived: fake })[0].dc, 16);
});

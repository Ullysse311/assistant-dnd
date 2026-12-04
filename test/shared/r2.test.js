// Chantier R2 : création, montée de niveau et sorts (constats N3, N4, N5, N6, N7, N22, N23, N27, N28 de l'audit des règles 2.0)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';

const SPELLS = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-sorts.json', import.meta.url), 'utf8'));
const S = (id) => SPELLS.find((r) => r.id === id);
const code = (fn) => { try { fn(); return null; } catch (e) { return e.code || e.message; } };
const sheet = (classes, abilities = {}, extra = {}) => R.newSheet({ name: 'T', species: 'human', classes, abilities: { str: 10, dex: 14, con: 12, int: 10, wis: 10, cha: 10, ...abilities }, hp: 30, ...extra });
const kinds = (o) => o.choices.map((c) => c.kind);

test('N3 : création, Expertise et langue du roublard, bottes d’arme, invocation de l’occultiste', () => {
  const l1 = R.level1Choices('rogue');
  assert.equal(l1.expertise.n, 2);
  assert.deepEqual(l1.expertise.recommended, ['sleight-of-hand', 'stealth']);
  assert.equal(l1.classLanguages, 1);
  assert.equal(l1.weaponMastery.n, 2);
  assert.equal(R.level1Choices('fighter').weaponMastery.n, 3, 'guerrier : trois types d’armes (p. 48)');
  assert.equal(R.level1Choices('paladin').weaponMastery.n, 2);
  assert.equal(R.level1Choices('ranger').weaponMastery.n, 2);
  assert.ok(R.level1Choices('barbarian').weaponMastery.options.every((w) => R.WEAPONS[w.id].kind === 'melee'), 'barbare : armes de corps à corps (p. 29)');
  assert.equal(R.level1Choices('warlock').invocations, 1);
  assert.deepEqual(R.level1Choices('wizard'), {});
  assert.equal(R.creationOptions('rogue').class.expertise.n, 2);
  const base = {
    name: 'Tobin', species: 'halfling', background: 'criminal', backgroundBonus: { dex: 2, int: 1 }, classId: 'rogue', skills: ['acrobatics', 'perception', 'deception', 'investigation'],
    abilities: { method: 'standard', base: { str: 8, dex: 15, con: 14, int: 12, wis: 13, cha: 10 } }, equipment: { class: 'A', background: 'A' }, languages: ['elvish', 'halfling'],
  };
  const v = R.validateCreation(base);
  assert.deepEqual(v.errors.map((e) => e.code).sort(), ['class-expertise', 'class-language'], 'Expertise et langue obligatoires');
  assert.ok(v.warnings.some((w) => w.code === 'weapon-mastery-missing'), 'bottes d’arme : rappel, pas d’erreur');
  assert.ok(R.validateCreation({ ...base, expertise: ['stealth', 'arcana'], classLanguages: ['draconic'] }).errors.some((e) => e.code === 'class-expertise'), 'Expertise : compétence maîtrisée seulement');
  assert.ok(R.validateCreation({ ...base, expertise: ['stealth', 'sleight-of-hand'], classLanguages: ['common'] }).errors.some((e) => e.code === 'class-language'), 'langue déjà connue');
  const ok = { ...base, expertise: ['stealth', 'sleight-of-hand'], classLanguages: ['draconic'], masteries: ['dagger', 'shortbow'] };
  assert.deepEqual(R.validateCreation(ok).errors, []);
  const { sheet: s } = R.buildCharacter(ok);
  const d = R.derive(s);
  assert.equal(d.skills.stealth.prof, 2);
  assert.equal(d.skills.stealth.bonus, 7, 'Discrétion +7 au niveau 1 (Dex +3, maîtrise ×2)');
  assert.equal(d.skills.sleight.prof, 2);
  assert.ok(s.languages.includes("Thieves' Cant") && s.languages.includes('Draconic'));
  assert.deepEqual(s.masteries, { Dagger: 'Nick', Shortbow: 'Vex' });
  assert.ok(d.attacks.length >= 0);
  // occultiste : invocation notée (texte libre, journal de progression)
  const wl = R.buildCharacter({ ...base, classId: 'warlock', skills: ['arcana', 'deception'], expertise: undefined, classLanguages: undefined, invocations: ['Pact of the Tome'], cantrips: [], spells: [] }, { force: true }).sheet;
  assert.deepEqual(wl.build.invocations, ['Pact of the Tome']);
  assert.equal(wl.build.levels[0].note, 'Pact of the Tome');
});

test('N4 : sous-classe choisie dans la même montée (Savoir 3, Évocateur 3), Découvertes magiques acceptées', () => {
  const b2 = sheet([{ id: 'bard', level: 2 }], { cha: 16 });
  assert.deepEqual(kinds(R.levelUpOptions(b2, 'bard')), ['subclass', 'spells']);
  const o = R.levelUpOptions(b2, 'bard', { subclass: 'college-of-lore' });
  assert.ok(o.choices.some((c) => c.kind === 'skill' && c.n === 3 && c.detail === 'any'), 'Maîtrises supplémentaires (p. 35)');
  assert.deepEqual(o.features.map((f) => f.en), ['Bard Subclass', 'Bonus Proficiencies', 'Cutting Words']);
  assert.equal(R.levelUpOptions(b2, 'bard', { subclass: 'Collège du Savoir' }).subclass, 'college-of-lore', 'nom français reconnu');
  const w2 = sheet([{ id: 'wizard', level: 2 }], { int: 16 });
  const ev = R.levelUpOptions(w2, 'wizard', { subclass: 'evoker' }).choices.find((c) => c.kind === 'feature-spells');
  assert.deepEqual([ev.feature, ev.n, ev.levels, ev.school], ['evocation-savant', 2, [1, 2], 'Evocation']);
  const wa = R.apply(w2, 'advance', { subclass: 'evoker', hp: 'fixed', spells: { add: [{ spell: S('scorching-ray'), feature: 'evocation-savant' }, { spell: S('magic-missile'), feature: 'evocation-savant' }] } });
  assert.deepEqual(R.normSpells(wa.sheet.spells).filter((x) => x.feature === 'evocation-savant').map((x) => [x.id, x.book]), [['scorching-ray', true], ['magic-missile', true]]);
  assert.ok(wa.data.recap.features.some((f) => f.en === 'Evocation Savant'), 'aptitudes du niveau 3 dans le récapitulatif');
  assert.equal(code(() => R.apply(w2, 'advance', { subclass: 'evoker', hp: 'fixed', spells: { add: [{ spell: S('mage-armor'), feature: 'evocation-savant' }] } })), 'spell-school');
  // Barde du Savoir 5 → 6 : Guiding Bolt (liste de clerc) par Découvertes magiques, toujours préparé, hors décompte
  const b5 = sheet([{ id: 'bard', level: 5, subclass: 'college-of-lore' }], { cha: 18 });
  const md = R.levelUpOptions(b5, 'bard').choices.find((c) => c.kind === 'feature-spells');
  assert.deepEqual([md.feature, md.n, md.levels], ['magical-discoveries', 2, [0, 1, 2, 3]]);
  assert.equal(code(() => R.apply(b5, 'advance', { hp: 'fixed', spells: { add: [{ spell: S('guiding-bolt') }] } })), 'spell-not-on-list', 'sans l’aptitude : refus (liste de barde)');
  const out = R.apply(b5, 'advance', { hp: 'fixed', spells: { add: [{ spell: S('guiding-bolt'), feature: 'magical-discoveries' }, { spell: S('guidance'), feature: 'magical-discoveries' }] } }).sheet;
  const gb = R.normSpells(out.spells).find((x) => x.id === 'guiding-bolt');
  assert.deepEqual([gb.classId, gb.always, gb.source, gb.feature], ['bard', true, 'subclass', 'magical-discoveries']);
  assert.equal(R.spellStatus(R.normalizeSheet(out))[0].prepared.count, 0, 'hors du nombre de sorts préparés');
  assert.equal(code(() => R.apply(out, 'spellAdd', { spell: S('cure-wounds'), feature: 'magical-discoveries' })), 'feature-spells-full');
  assert.equal(code(() => R.apply(b5, 'spellAdd', { spell: S('guiding-bolt'), feature: 'magical-discoveries' })), 'feature-missing', 'barde 5 : pas encore l’aptitude');
});

test('N5, N6 : pas de sort en Rage, en Forme sauvage, en armure sans formation ni en étant Incapable d’agir', () => {
  let b = sheet([{ id: 'barbarian', level: 3 }, { id: 'cleric', level: 1 }], { str: 16, wis: 14 });
  b = R.apply(b, 'spellAdd', { spell: S('bless'), classId: 'cleric', prepared: true }).sheet;
  assert.equal(code(() => R.apply(b, 'cast', { id: 'bless' })), null);
  const raging = R.apply(b, 'feature', { id: 'rage' }).sheet;
  assert.equal(code(() => R.apply(raging, 'cast', { id: 'bless' })), 'cast-raging');
  assert.equal(raging.slots['1'].used, 0, 'aucun emplacement dépensé');
  assert.equal(code(() => R.apply(R.apply(b, 'condition', { id: 'stunned' }).sheet, 'cast', { id: 'bless' })), 'cast-incapacitated');
  assert.equal(code(() => R.apply(R.apply(b, 'condition', { id: 'unconscious' }).sheet, 'cast', { id: 'guidance', spell: S('guidance') })), 'cast-incapacitated', 'sort mineur aussi');
  let w = sheet([{ id: 'wizard', level: 3 }], { int: 16 }, { armor: 'chain-mail' });
  w = R.apply(w, 'spellAdd', { spell: S('magic-missile'), classId: 'wizard', prepared: true }).sheet;
  assert.equal(code(() => R.apply(w, 'cast', { id: 'magic-missile' })), 'cast-armor-untrained');
  let d = sheet([{ id: 'druid', level: 3 }], { wis: 16 });
  d = R.apply(d, 'spellAdd', { spell: S('cure-wounds'), classId: 'druid', prepared: true }).sheet;
  assert.equal(code(() => R.apply(R.apply(d, 'feature', { id: 'wild-shape' }).sheet, 'cast', { id: 'cure-wounds' })), 'cast-wild-shape');
  // Incantation animale (druide 18) : permis, avec le rappel des composantes matérielles
  let d18 = sheet([{ id: 'druid', level: 18 }], { wis: 18 }, { hp: 120 });
  d18 = R.apply(d18, 'spellAdd', { spell: S('cure-wounds'), classId: 'druid', prepared: true }).sheet;
  const r = R.apply(R.apply(d18, 'feature', { id: 'wild-shape' }).sheet, 'cast', { id: 'cure-wounds' });
  assert.ok(r.msgs.some((m) => m.code === 'beast-spells'));
  assert.deepEqual(R.castBlocked(R.normalizeSheet(raging), R.derive(raging)), { code: 'cast-raging', page: 29 });
});

test('N7 : Arcanum mystique, sort de niveau 6 à 9 lancé une fois sans emplacement', () => {
  const k10 = sheet([{ id: 'warlock', level: 10 }], { cha: 18 }, { hp: 70 });
  const ch = R.levelUpOptions(k10, 'warlock').choices.find((c) => c.kind === 'feature-spells');
  assert.deepEqual([ch.feature, ch.levels, ch.n], ['mystic-arcanum', [6], 1]);
  const k = R.apply(k10, 'advance', { hp: 'fixed', spells: { add: [{ spell: S('circle-of-death'), feature: 'mystic-arcanum' }] } }).sheet;
  const e = R.normSpells(k.spells).find((x) => x.id === 'circle-of-death');
  assert.deepEqual([e.level, e.free, e.feature, !!e.prepared], [6, 'mystic-arcanum-6', 'mystic-arcanum', false]);
  assert.equal(code(() => R.apply(k10, 'spellAdd', { spell: S('circle-of-death'), classId: 'warlock' })), 'spell-level-too-high', 'sans l’aptitude : niveau 5 au plus');
  assert.equal(code(() => R.apply(k, 'spellAdd', { spell: S('finger-of-death'), feature: 'mystic-arcanum' })), 'spell-level', 'niveau 7 : occultiste 13');
  assert.equal(code(() => R.apply(k, 'spellAdd', { spell: S('eyebite'), feature: 'mystic-arcanum' })), 'feature-spells-full', 'un arcanum par niveau');
  const o = R.castOptions(R.normalizeSheet(k), e);
  assert.deepEqual([o.ok, o.levels, o.pact, o.free], [true, [], null, ['mystic-arcanum-6']]);
  const c1 = R.apply(k, 'cast', { id: 'circle-of-death' });
  assert.equal(c1.data.how, 'free');
  assert.equal(c1.sheet.resources['mystic-arcanum-6'].used, 1);
  assert.equal(c1.sheet.pactSlots.used, 0, 'pas d’emplacement de pacte');
  assert.equal(code(() => R.apply(c1.sheet, 'cast', { id: 'circle-of-death' })), 'no-slot-left');
  // remplacement à un niveau d'occultiste : même niveau de sort
  const rep = R.apply(k, 'spellAdd', { spell: S('eyebite'), feature: 'mystic-arcanum', replace: 'circle-of-death' }).sheet;
  assert.deepEqual(R.normSpells(rep.spells).filter((x) => x.feature).map((x) => x.id), ['eyebite']);
});

test('N22 : multiclassage, choix de la nouvelle classe, outils donnés, prérequis précis', () => {
  const f = sheet([{ id: 'fighter', level: 3 }], { str: 16, dex: 14, wis: 10 }, { skills: { athletics: 1 } });
  const rg = R.levelUpOptions(f, 'rogue');
  assert.ok(rg.choices.some((c) => c.kind === 'skill' && c.multiclass && c.detail === 'class-list'));
  assert.ok(rg.choices.some((c) => c.kind === 'weapon-mastery' && c.n === 2), 'Weapon Mastery du roublard (p. 62)');
  assert.deepEqual(rg.tools.map((x) => x.id), ['thieves-tools']);
  const out = R.apply(f, 'advance', { classId: 'rogue', hp: 'fixed', skills: ['stealth'], masteries: ['dagger', 'shortbow'], expertise: ['stealth', 'athletics'] }).sheet;
  assert.ok(out.tools.some((x) => x.id === 'thieves-tools'), "Thieves' Tools donnés");
  assert.deepEqual(out.masteries, { Dagger: 'Nick', Shortbow: 'Vex' });
  const bd = R.levelUpOptions(sheet([{ id: 'fighter', level: 3 }], { str: 16, cha: 14 }), 'bard');
  assert.ok(bd.choices.some((c) => c.kind === 'skill' && c.detail === 'any') && bd.choices.some((c) => c.kind === 'tool' && c.options.every((x) => R.TOOLS[x.id].kind === 'instrument')));
  const bo = R.apply(sheet([{ id: 'fighter', level: 3 }], { str: 16, cha: 14 }), 'advance', { classId: 'bard', hp: 'fixed', skills: ['performance'], tools: ['lute'] }).sheet;
  assert.ok(bo.tools.some((x) => x.id === 'lute'));
  assert.ok(R.levelUpOptions(sheet([{ id: 'paladin', level: 2 }], { str: 16, cha: 14, dex: 13, wis: 14 }), 'ranger').choices.some((c) => c.kind === 'weapon-mastery'));
  // guerrier Dex 14 / Sag 10 → rôdeur : seule la Sagesse manque
  const pr = R.levelUpOptions(f, 'ranger').prereq;
  assert.deepEqual([pr.ok, pr.missing], [false, ['wis']]);
  const pf = R.levelUpOptions(sheet([{ id: 'wizard', level: 3 }], { str: 10, dex: 12, int: 16 }), 'fighter').prereq;
  assert.deepEqual(pf.groups, [{ classId: 'fighter', any: true, abilities: ['str', 'dex'] }], 'guerrier : Force OU Dextérité');
  assert.equal(R.weaponMasteryCount('paladin', 1), 2);
  assert.equal(R.weaponMasteryCount('fighter', 4), 4);
  assert.equal(R.weaponMasteryCount('wizard', 5), 0);
});

test('N23 : Proie du chasseur, Tactiques défensives, Affinité élémentaire, Résistance fiélonne, Maîtrise des sorts, Sorts de prédilection, Évocateur érudit', () => {
  const r2 = sheet([{ id: 'ranger', level: 2 }], { dex: 16, wis: 14 });
  assert.deepEqual(R.levelUpOptions(r2, 'ranger', { subclass: 'hunter' }).choices.find((c) => c.detail === 'hunters-prey').options.map((x) => x.id), ['colossus-slayer', 'horde-breaker']);
  assert.ok(R.levelUpOptions(sheet([{ id: 'ranger', level: 6, subclass: 'hunter' }], { dex: 16, wis: 14 }), 'ranger').choices.some((c) => c.detail === 'defensive-tactics'));
  const so = sheet([{ id: 'sorcerer', level: 5, subclass: 'draconic-sorcery' }], { cha: 16 });
  const ea = R.levelUpOptions(so, 'sorcerer').choices.find((c) => c.detail === 'elemental-affinity');
  assert.deepEqual(ea.options.map((x) => x.id), ['acid', 'cold', 'fire', 'lightning', 'poison']);
  const s6 = R.apply(so, 'advance', { hp: 'fixed', options: { 'elemental-affinity': 'fire' } }).sheet;
  assert.equal(s6.build.options['elemental-affinity'], 'fire');
  assert.ok(R.derive(s6).resistances.includes('fire'), 'résistance au feu inscrite (bonus resist.fire)');
  assert.equal(code(() => R.apply(so, 'advance', { hp: 'fixed', options: { 'elemental-affinity': 'force' } })), 'invalid-option');
  const fi = R.levelUpOptions(sheet([{ id: 'warlock', level: 9, subclass: 'fiend-patron' }], { cha: 16 }), 'warlock').choices.find((c) => c.detail === 'fiendish-resilience');
  assert.ok(fi.optional && !fi.options.some((x) => x.id === 'force'), 'choisie à chaque repos, jamais la force');
  // Évocateur : un sort d'évocation de plus à chaque nouveau niveau d'emplacement (magicien 5 : niveau 3)
  const e5 = R.levelUpOptions(sheet([{ id: 'wizard', level: 4, subclass: 'evoker' }], { int: 16 }), 'wizard').choices.find((c) => c.kind === 'feature-spells');
  assert.deepEqual([e5.feature, e5.n, e5.levels], ['evocation-savant', 1, [1, 2, 3]]);
  assert.ok(!R.levelUpOptions(sheet([{ id: 'wizard', level: 5, subclass: 'evoker' }], { int: 16 }), 'wizard').choices.some((c) => c.kind === 'feature-spells'), 'magicien 6 : pas de nouveau niveau d’emplacement');
  // Maîtrise des sorts (18) : sort du grimoire, action, à volonté
  let z = sheet([{ id: 'wizard', level: 18 }], { int: 20 }, { hp: 90 });
  for (const id of ['magic-missile', 'shield', 'misty-step', 'fireball', 'counterspell']) z = R.apply(z, 'spellAdd', { spell: S(id), classId: 'wizard' }).sheet;
  assert.equal(code(() => R.apply(z, 'spellAdd', { spell: S('shield'), feature: 'spell-mastery' })), 'spell-casting-time', 'Shield : réaction');
  assert.equal(code(() => R.apply(z, 'spellAdd', { spell: S('sleep'), feature: 'spell-mastery' })), 'spell-not-in-book');
  z = R.apply(z, 'spellAdd', { spell: S('magic-missile'), feature: 'spell-mastery' }).sheet;
  assert.equal(code(() => R.apply(z, 'spellAdd', { spell: S('burning-hands'), classId: 'wizard' })), null);
  const mm = R.normSpells(z.spells).find((x) => x.id === 'magic-missile');
  assert.deepEqual([mm.always, mm.book, mm.feature], [true, true, 'spell-mastery']);
  const cast = R.apply(z, 'cast', { id: 'magic-missile' });
  assert.equal(cast.data.how, 'at-will');
  assert.equal(cast.sheet.slots['1'].used, 0);
  assert.equal(R.apply(z, 'cast', { id: 'magic-missile', level: 3 }).sheet.slots['3'].used, 1, 'au niveau supérieur : un emplacement');
  // Sorts de prédilection (20)
  let z20 = sheet([{ id: 'wizard', level: 20 }], { int: 20 }, { hp: 100 });
  for (const id of ['fireball', 'counterspell', 'fly']) z20 = R.apply(z20, 'spellAdd', { spell: S(id), classId: 'wizard' }).sheet;
  z20 = R.apply(z20, 'spellAdd', { spell: S('fireball'), feature: 'signature-spells' }).sheet;
  z20 = R.apply(z20, 'spellAdd', { spell: S('counterspell'), feature: 'signature-spells' }).sheet;
  assert.equal(code(() => R.apply(z20, 'spellAdd', { spell: S('fly'), feature: 'signature-spells' })), 'feature-spells-full');
  const fb = R.apply(z20, 'cast', { id: 'fireball', free: true });
  assert.equal(fb.sheet.resources['signature-spells'].used, 1);
});

test('N27 : Doué (compétences ou outils), Initié à la magie avec une autre liste à chaque prise', () => {
  const human = {
    name: 'H', species: 'human', origin: { skillful: 'perception', versatileFeat: 'skilled' }, versatile: { skills: ['stealth', 'thieves-tools', 'lute'] },
    background: 'soldier', backgroundBonus: { str: 2, con: 1 }, backgroundTool: 'dice', classId: 'fighter', skills: ['acrobatics', 'history'],
    abilities: { method: 'standard', base: { str: 15, dex: 14, con: 13, int: 8, wis: 10, cha: 12 } }, equipment: { class: 'A', background: 'A' }, fightingStyle: 'defense', languages: ['elvish', 'dwarvish'],
  };
  assert.deepEqual(R.validateCreation(human).errors, []);
  const { sheet: s } = R.buildCharacter(human);
  assert.ok(['thieves-tools', 'lute'].every((id) => s.tools.some((x) => x.id === id)), 'outils de Doué');
  assert.equal(R.derive(s).skills.stealth.prof, 1);
  assert.ok(R.validateCreation({ ...human, versatile: { skills: ['stealth', 'nothing', 'lute'] } }).errors.some((e) => e.code === 'skilled-choices'));
  // montée de niveau / don pris plus tard : Doué avec un outil
  const f = sheet([{ id: 'fighter', level: 4 }]);
  assert.ok(R.apply(f, 'featTake', { feat: 'skilled', skills: ['arcana', 'smiths-tools', 'dice'] }).sheet.tools.some((x) => x.id === 'smiths-tools'));
  // Initié à la magie : liste déjà prise refusée, nouvelle liste avec ses sorts et sa ressource
  const mi = { ...sheet([{ id: 'fighter', level: 4 }]), feats: ['magic-initiate'], build: { feats: { 'magic-initiate': [{ list: 'cleric', ability: 'wis' }] } } };
  assert.equal(code(() => R.apply(mi, 'featTake', { feat: 'magic-initiate', list: 'cleric', ability: 'wis' })), 'feat-list-taken');
  assert.equal(code(() => R.apply(mi, 'featTake', { feat: 'magic-initiate', list: 'wizard', ability: 'int', spells: { cantrips: [S('fire-bolt'), S('light')], spell: S('cure-wounds') } })), 'magic-initiate-spell', 'sort hors de la liste');
  const out = R.apply(mi, 'featTake', { feat: 'magic-initiate', list: 'wizard', ability: 'int', spells: { cantrips: [S('fire-bolt'), S('light')], spell: S('magic-missile') } }).sheet;
  assert.deepEqual(out.build.feats['magic-initiate'].map((x) => x.list), ['cleric', 'wizard']);
  const e = R.normSpells(out.spells).find((x) => x.id === 'magic-missile');
  assert.deepEqual([e.always, e.source, e.ability, e.free], [true, 'feat', 'int', 'magic-initiate-magic-missile']);
  assert.equal(out.resources['magic-initiate-magic-missile'].max, 1);
  const all3 = { ...mi, build: { feats: { 'magic-initiate': ['cleric', 'druid', 'wizard'].map((list) => ({ list })) } } };
  assert.ok(!R.availableFeats(all3).find((x) => x.id === 'magic-initiate').ok, 'trois listes prises : plus disponible');
});

test('N28 : Sorcellerie incarnée, Sorcellerie innée contre 2 points de sorcellerie (sur demande)', () => {
  let s7 = sheet([{ id: 'sorcerer', level: 7 }], { cha: 18 }, { hp: 40 });
  s7 = R.apply(R.apply(s7, 'feature', { id: 'innate-sorcery' }).sheet, 'feature', { id: 'innate-sorcery' }).sheet;
  assert.equal(code(() => R.apply(s7, 'feature', { id: 'innate-sorcery' })), 'resource-empty-alt', 'proposé, pas appliqué d’office');
  const f = R.featureList(R.normalizeSheet(s7)).find((x) => x.id === 'innate-sorcery');
  assert.deepEqual([f.available, f.alt.resource, f.alt.cost], [true, 'sorcery-points', 2]);
  const r = R.apply(s7, 'feature', { id: 'innate-sorcery', points: true }).sheet;
  assert.equal(r.resources['sorcery-points'].used, 2);
  assert.equal(r.resources['innate-sorcery'].used, 2);
  assert.ok(r.effects.some((e) => e.feature === 'innate-sorcery'));
  let s6 = sheet([{ id: 'sorcerer', level: 6 }], { cha: 18 }, { hp: 40 });
  s6 = R.apply(R.apply(s6, 'feature', { id: 'innate-sorcery' }).sheet, 'feature', { id: 'innate-sorcery' }).sheet;
  assert.equal(code(() => R.apply(s6, 'feature', { id: 'innate-sorcery', points: true })), 'resource-empty', 'avant le niveau 7 : non');
});

test('P1 (audit perf.) : castOptions réutilise alwaysPrepared() passé par l’appelant', () => {
  const w = sheet([{ id: 'wizard', level: 20 }], { int: 20 }, { hp: 100 });
  w.spells = SPELLS.filter((r) => r.cls.includes('Wizard')).map((r) => R.spellEntry(r, { classId: 'wizard', book: r.lvl > 0 }));
  const n = R.normalizeSheet(w);
  const list = R.normSpells(n.spells);
  const always = R.alwaysPrepared(n);
  for (const e of list.slice(0, 40)) assert.deepEqual(R.castOptions(n, e, { always }), R.castOptions(n, e));
  const t0 = performance.now();
  for (const e of list) R.castOptions(n, e, { always });
  assert.ok(performance.now() - t0 < 100, `${list.length} sorts en moins de 100 ms`);
});

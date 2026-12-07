// 2.10 (chantier T4) : logique pure de la création guidée et de la montée de niveau des fiches de 2014 (SRD 5.1, A5E, BFRD)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  classicSteps, classicStepOf, increaseFrom, classicChoicesFromState, grantedClassicSkills, classicSpellPool, classicAdvanceArgs, classicLevelErrors, versionFile,
} from '../../web/src/views/_perso-classique-logic.js';
import { classAddList } from '../../web/src/views/_perso-logic.js';
import { classicCatalog, classicNeeds, validateClassicCreation, buildClassicCharacter, apply, derive, levelUpOptions } from '../../shared/rules/index.js';
import { dataUrl } from '../../shared/rulesets.js';

const load = (rs, file) => JSON.parse(fs.readFileSync(new URL(`../../web/data/rulesets/${rs}/${file}`, import.meta.url), 'utf8'));
const SP51 = load('srd51', 'srd-sorts.json');
const CAT51 = classicCatalog(load('srd51', 'srd-classes.json'), { ruleset: 'srd51', spells: SP51 });
const SPBF = load('bfrd', 'srd-sorts.json');
const CATBF = classicCatalog(load('bfrd', 'srd-classes.json'), { ruleset: 'bfrd', spells: SPBF });

const wizardState = () => ({
  name: 'Ysolde', classId: 'srd51/wizard', species: 'srd51/high-elf', background: 'srd51/acolyte', method: 'standard',
  base: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 }, inc: { species: { plus2: '', plus1: '', picks: [] } },
  skills: { class: ['arcana', 'history'], background: [], species: [] }, tools: { class: [], background: [] }, languages: ['Dwarvish', 'Giant'],
  eqLines: [0, 0, 0], cantrips: ['fire-bolt', 'light', 'mage-hand'], spellbook: ['magic-missile', 'shield', 'sleep', 'detect-magic', 'mage-armor', 'burning-hands'],
  spells: ['magic-missile', 'shield', 'sleep', 'mage-armor'],
});

test('étapes : celle des sorts seulement pour une classe qui en lance au niveau 1 ; erreurs rangées par étape', () => {
  assert.deepEqual(classicSteps(classicNeeds(CAT51, { classId: 'srd51/wizard' })), ['species', 'background', 'class', 'abilities', 'equipment', 'spells', 'finish']);
  assert.deepEqual(classicSteps(classicNeeds(CATBF, { classId: 'bfrd/mechanist' })), ['species', 'background', 'class', 'abilities', 'equipment', 'finish']);
  assert.equal(classicStepOf({ code: 'name-missing' }), 'finish');
  assert.equal(classicStepOf({ code: 'class-skills' }), 'class');
  assert.equal(classicStepOf({ code: 'species-skills' }), 'species');
  assert.equal(classicStepOf({ code: 'background-tools' }), 'background');
  assert.equal(classicStepOf({ code: 'equipment-option' }), 'equipment');
  assert.equal(classicStepOf({ code: 'spellbook-left' }), 'spells');
  assert.equal(classicStepOf({ code: 'cantrips-list' }), 'spells');
  assert.equal(classicStepOf({ code: 'asi-fixed' }), 'abilities');
  assert.equal(classicStepOf({ code: 'point-buy-budget' }), 'abilities');
});

test('augmentations : règle guidée (+2/+1) ou traits de l’espèce plus choix', () => {
  assert.deepEqual(increaseFrom({ guided: true }, { plus2: 'str', plus1: 'con' }), { str: 2, con: 1 });
  assert.deepEqual(increaseFrom({ guided: true }, { plus2: 'str', plus1: 'str' }), { str: 2 });
  const halfElf = CAT51.species.find((x) => x.base === 'half-elf').asi;
  assert.deepEqual(increaseFrom(halfElf, { picks: ['dex', 'con', 'wis'] }), { cha: 2, dex: 1, con: 1 }, 'deux au choix seulement');
  assert.deepEqual(increaseFrom(halfElf, { picks: ['cha'] }), { cha: 2 }, 'caractéristique exclue ignorée');
  assert.deepEqual(increaseFrom(null, { plus2: 'str' }), {});
});

test('choix → moteur : un magicien SRD 5.1 valide, construit et aux bons chiffres', () => {
  const st = wizardState();
  const need = classicNeeds(CAT51, st);
  const ch = classicChoicesFromState(st, need);
  assert.deepEqual(ch.increases.species, { dex: 2, int: 1 }, 'augmentations fixes de l’espèce');
  assert.deepEqual(ch.equipment, { lines: need.equipment.lines.map(() => 0) }, 'une option par ligne du texte de la classe');
  assert.ok(ch.spellbook && !('subclass' in ch));
  const v = validateClassicCreation(CAT51, ch, { spells: SP51 });
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  const { sheet } = buildClassicCharacter(CAT51, ch, { spells: SP51 });
  const d = derive(sheet);
  assert.equal(d.abilities.int, 16);
  assert.equal(d.hp.max, 7, 'd6 + Con +1');
  assert.equal(d.spellDc, 13);
  // historique hors données : son nom, sans erreur (avertissement du moteur)
  const custom = classicChoicesFromState({ ...st, background: '__custom', backgroundName: '  Sage errant  ' }, classicNeeds(CAT51, { ...st, background: '' }));
  assert.equal(custom.background, '');
  assert.equal(custom.backgroundName, 'Sage errant');
  const vc = validateClassicCreation(CAT51, custom, { spells: SP51 });
  assert.ok(vc.warnings.some((w) => w.code === 'background-custom'));
  // or à la place de l'équipement : seulement si la classe en propose
  assert.deepEqual(classicChoicesFromState({ ...st, eqGold: true }, need).equipment, ch.equipment);
});

test('compétences déjà données, sorts d’une liste de la version, fichier de sorts de la version', () => {
  const need = classicNeeds(CATBF, { classId: 'bfrd/mechanist', species: 'bfrd/half-orc', background: 'bfrd/acolyte' });
  const g = grantedClassicSkills(need, { skills: { background: [], species: [] } });
  assert.ok(g.has('intimidation') && g.has('insight') && g.has('religion'));
  const cans = classicSpellPool(SP51, 'Wizard', { cantrips: true });
  assert.ok(cans.length > 5 && cans.every((r) => r.lvl === 0 && r.cls.includes('Wizard')));
  const l2 = classicSpellPool(SP51, 'Wizard', { maxLevel: 2 });
  assert.ok(l2.some((r) => r.lvl === 2) && !l2.some((r) => r.lvl === 0 || r.lvl > 2));
  assert.ok(classicSpellPool(SP51, '*', { maxLevel: 1 }).length > classicSpellPool(SP51, 'Wizard', { maxLevel: 1 }).length, "« * » : toutes les listes");
  assert.equal(versionFile(dataUrl, 'srd51', 'srd-sorts.json'), 'rulesets/srd51/srd-sorts.json');
});

test('montée de niveau : arguments de l’action advance, erreurs d’étape, jusqu’au niveau 4 avec amélioration', () => {
  const { sheet: s1 } = buildClassicCharacter(CAT51, classicChoicesFromState(wizardState(), classicNeeds(CAT51, wizardState())), { spells: SP51 });
  assert.deepEqual(classicAdvanceArgs({ classId: 'srd51/wizard', method: 'roll', roll: '' }, { die: 6 }).error.key, 'g2.lvl.err.rollEmpty');
  assert.deepEqual(classicAdvanceArgs({ classId: 'srd51/wizard', method: 'roll', roll: '9' }, { die: 6 }).error.key, 'g2.lvl.err.rollRange');
  const ref = { feats: CAT51.feats, allowFeats: false, spells: SP51 };
  let s = s1;
  // niveau 2 : sous-classe (École), deux sorts au grimoire
  let o = levelUpOptions(s, 'srd51/wizard', ref);
  assert.ok(o.choices.some((x) => x.kind === 'subclass'));
  assert.deepEqual(classicLevelErrors({ subclass: '' }, o, 'choices').map((e) => e.key), ['cl.err.subclass']);
  const sub = o.choices.find((x) => x.kind === 'subclass').options[0].id;
  let r = classicAdvanceArgs({ classId: 'srd51/wizard', method: 'fixed', subclass: sub, spellbook: ['grease', 'identify'] }, { die: 6, spells: SP51 });
  assert.equal(r.args.spells.add[0].spell.id, 'grease');
  assert.equal(r.args.spells.add[0].book, true);
  s = apply(s, 'advance', r.args, { ref }).sheet;
  assert.equal(s.classes[0].level, 2);
  assert.equal(s.classes[0].subclass, sub);
  // niveau 3, puis 4 : amélioration de caractéristique (+2 Int) ; trop de sorts refusés à l'étape
  s = apply(s, 'advance', classicAdvanceArgs({ classId: 'srd51/wizard', method: 'roll', roll: '4' }, { die: 6 }).args, { ref }).sheet;
  o = levelUpOptions(s, 'srd51/wizard', ref);
  assert.ok(o.choices.some((x) => x.kind === 'feat'));
  assert.deepEqual(classicLevelErrors({ feat: '' }, o, 'choices').map((e) => e.key), ['cl.err.feat']);
  assert.deepEqual(classicLevelErrors({ feat: 'asi', asiMode: 'one', asiA: '' }, o, 'choices').map((e) => e.key), ['cl.err.asi']);
  assert.deepEqual(classicLevelErrors({ cantrips: ['a', 'b'] }, o, 'spells').map((e) => e.key), ['cl.err.tooMany']);
  r = classicAdvanceArgs({ classId: 'srd51/wizard', method: 'fixed', feat: 'asi', asiMode: 'one', asiA: 'int', cantrips: ['prestidigitation'], note: '  École choisie  ' }, { die: 6, spells: SP51 });
  assert.deepEqual(r.args.asi, { int: 2 });
  assert.equal(r.args.feat, 'ability-score-improvement');
  assert.equal(r.args.note, 'École choisie');
  s = apply(s, 'advance', r.args, { ref }).sheet;
  const d = derive(s);
  assert.equal(d.level, 4);
  assert.equal(d.abilities.int, 18);
  assert.equal(d.spellDc, 14);
  // « Ajouter » de Mes sorts : la liste de la version pour une classe classique
  const add = classAddList(s, 'srd51/wizard', SP51);
  assert.ok(add.length > 20 && add.some((x) => x.owned));
});

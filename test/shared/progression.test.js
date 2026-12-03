/* Progression (shared/rules/progression.js) : tables des 12 classes sur 20 niveaux, noms FR des aptitudes, choix de la
   montée de niveau, dons du SRD et leurs prérequis, action advance (récapitulatif avant → après), featTake. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';
import { SPELLS, cleric } from './fixtures/b2-scenarios.js';

const CLS = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-classes.json', import.meta.url), 'utf8'));
const ap = (s, a, args, lang) => R.apply(s, a, args, { lang, now: '2026-12-02T20:00:00.000Z' });

test('progression sur 20 niveaux : aptitudes, colonnes, sorts ; aptitudes de sous-classe à la place de « Subclass feature »', () => {
  for (const c of R.CLASS_LIST) {
    const p = R.classProgression(c.id);
    assert.equal(p.rows.length, 20, c.id);
    for (const row of p.rows) for (const f of row.features) assert.ok(f.fr, `${c.id} ${row.level} ${f.en} : nom FR`);
  }
  const rogue = R.classProgression('rogue', { subclass: 'thief', current: 9 });
  assert.deepEqual(rogue.rows[8].features.map((f) => f.en), ['Supreme Sneak']);
  assert.equal(rogue.rows[8].current, true);
  assert.equal(rogue.rows[19].values.sneakAttack, '10d6');
  assert.deepEqual(R.featuresAt('fighter', 2).map((f) => f.fr), ['Fougue (une utilisation)', 'Sens tactique']);
  assert.deepEqual(R.featuresAt('warlock', 13).map((f) => f.fr), ['Arcanum mystique (sort de niveau 7)']);
  assert.deepEqual(R.featuresAt('wizard', 3, 'evoker').map((f) => f.en), ['Wizard Subclass', 'Evocation Savant', 'Potent Cantrip']);
  const w = R.classProgression('warlock');
  assert.deepEqual(w.rows[10].pact, { count: 3, level: 5 });
  assert.deepEqual(R.classProgression('paladin').rows[4].slots, [4, 2]);
  assert.equal(R.featureFr('Eldritch Invocations'), 'Manifestations occultes');
});

test('noms FR des aptitudes (QA B-03) : toutes les aptitudes de srd-classes.json en ont un', () => {
  for (const c of CLS.classes) for (const f of c.f) assert.ok(f.fr, `${c.id} : ${f.n}`);
  for (const s of CLS.subclasses) { assert.ok(s.fr, s.id); for (const f of s.f) assert.ok(f.fr, `${s.id} : ${f.n}`); }
  for (const s of CLS.species) assert.ok(s.fr, s.id);
  for (const p of CLS.poisons) assert.ok(p.fr, p.id);
  // un même nom anglais a toujours le même nom FR que les ressources de classes.js (« Wild Shape (Forme sauvage) »)
  for (const r of R.ALL_RESOURCES) if (R.FEATURE_FR[r.en]) assert.equal(R.FEATURE_FR[r.en], r.fr, r.en);
});

test('montée de niveau : choix attendus (sous-classe, amélioration ou don, bottes, sorts, expertise, PV fixes avec la Ténacité naine)', () => {
  const f3 = R.newSheet({ name: 'F', species: 'dwarf', classes: [{ id: 'fighter', level: 3, subclass: 'champion' }], abilities: { con: 14 } });
  const o = R.levelUpOptions(f3);
  assert.equal(o.hp.fixed, 6 + 2 + 1, 'QA B-08 : 6 + Con + 1 (nain)');
  assert.deepEqual(o.choices.map((c) => c.kind), ['feat', 'weapon-mastery']);
  const w2 = R.levelUpOptions(R.newSheet({ name: 'W', classes: [{ id: 'wizard', level: 2 }] }));
  assert.deepEqual(w2.choices.map((c) => c.kind), ['subclass', 'spells', 'spellbook']);
  assert.deepEqual([w2.spells.newCantrips, w2.spells.newPrepared, w2.spells.maxLevel, w2.spells.spellbook], [0, 1, 2, 2]);
  assert.deepEqual(R.levelUpOptions(R.newSheet({ name: 'W', classes: [{ id: 'wizard', level: 3 }] })).choices.map((c) => c.kind), ['feat', 'cantrips', 'spells', 'spellbook']);
  assert.equal(w2.choices.find((c) => c.kind === 'subclass').options[0].id, 'evoker');
  const r5 = R.levelUpOptions(R.newSheet({ name: 'R', classes: [{ id: 'rogue', level: 5 }] }));
  assert.deepEqual(r5.choices.map((c) => [c.kind, c.n]), [['expertise', 2]]);
  const s1 = R.levelUpOptions(R.newSheet({ name: 'S', classes: [{ id: 'sorcerer', level: 1 }] }));
  assert.ok(s1.choices.some((c) => c.kind === 'metamagic' && c.n === 2));
  // multiclassage : prérequis 13 et maîtrises gagnées
  const mc = R.levelUpOptions(R.newSheet({ name: 'M', classes: [{ id: 'fighter', level: 3 }], abilities: { str: 15, wis: 12 } }), 'cleric');
  assert.deepEqual([mc.multiclass, mc.prereq.ok, mc.prereq.missing], [true, false, ['wis']]);
  assert.match(mc.proficiencies.fr, /boucliers/);
  // espèce : sorts aux niveaux de personnage 3 et 5
  const elf = R.newSheet({ name: 'E', species: 'elf', classes: [{ id: 'rogue', level: 2 }] });
  elf.build = { origin: { lineage: 'drow' } };
  assert.deepEqual(R.levelUpOptions(elf).speciesSpells.map((x) => x.id), ['faerie-fire']);
});

test('dons du SRD : catégories, prérequis (niveau, caractéristique, aptitude), répartition des points', () => {
  const lvl3 = R.newSheet({ name: 'A', classes: [{ id: 'rogue', level: 3 }], abilities: { str: 10, dex: 16 } });
  assert.deepEqual(R.checkFeat(lvl3, 'ability-score-improvement', { asi: { dex: 2 } }).errors.map((e) => e.code), ['feat-level']);
  const lvl4 = R.newSheet({ name: 'B', classes: [{ id: 'rogue', level: 4 }], abilities: { str: 10, dex: 19 } });
  assert.ok(R.checkFeat(lvl4, 'ability-score-improvement', { asi: { dex: 1, con: 1 } }).ok);
  assert.deepEqual(R.checkFeat(lvl4, 'ability-score-improvement', { asi: { dex: 2 } }).errors.map((e) => e.code), ['asi-max'], '20 au plus');
  assert.deepEqual(R.checkFeat(lvl4, 'ability-score-improvement', { asi: { dex: 1 } }).errors.map((e) => e.code), ['asi-total']);
  assert.deepEqual(R.checkFeat(lvl4, 'archery').errors.map((e) => e.code), ['feat-feature'], 'pas de Style de combat chez le roublard');
  assert.ok(R.checkFeat(R.newSheet({ name: 'C', classes: [{ id: 'ranger', level: 2 }] }), 'archery').ok);
  assert.deepEqual(R.checkFeat(R.newSheet({ name: 'D', classes: [{ id: 'wizard', level: 4 }], abilities: { str: 8, dex: 12 } }), 'grappler', { asi: { str: 1 } }).errors.map((e) => e.code), ['feat-ability']);
  assert.deepEqual(R.checkFeat(lvl4, 'tough').errors.map((e) => e.code), ['feat-unknown'], 'Tough n’est pas dans le SRD 5.2.1');
  const boon = R.checkFeat(R.newSheet({ name: 'E', classes: [{ id: 'fighter', level: 19 }], abilities: { str: 20 } }), 'boon-of-irresistible-offense', { asi: { str: 1 } });
  assert.ok(boon.ok, 'faveur : jusqu’à 30');
  assert.deepEqual(R.checkFeat(R.newSheet({ name: 'F', classes: [{ id: 'fighter', level: 19 }] }), 'boon-of-spell-recall', { asi: { int: 1 } }).errors.map((e) => e.code), ['feat-feature']);
  assert.equal(R.availableFeats(R.newSheet({ name: 'G', classes: [{ id: 'wizard', level: 4 }], abilities: { str: 8, dex: 12 } }), 'general').find((f) => f.id === 'grappler').ok, false);
  assert.equal(R.availableFeats(lvl4, 'general').find((f) => f.id === 'grappler').ok, true);
  for (const f of CLS.feats) assert.ok(R.FEATS[f.id], `${f.id} connu du moteur`);
});

test('action advance : PV, don (+Con → PV rétroactifs), expertise, sorts, journal, récapitulatif avant → après', () => {
  const s = R.newSheet({ name: 'Gorm', species: 'dwarf', classes: [{ id: 'fighter', level: 3 }], abilities: { str: 16, con: 15 }, skills: { athletics: 1 } });
  const r = ap(s, 'advance', { hp: 'fixed', feat: 'ability-score-improvement', asi: { con: 1, str: 1 }, note: 'Session 12' });
  assert.equal(r.sheet.level, 4);
  assert.equal(r.sheet.hp.max, s.hp.max + 9 + 4, 'fixe 9 (6 + 2 + nain) puis +1 PV par niveau (Con 15 → 16)');
  assert.ok(!r.msgs.some((m) => m.code === 'asi'), 'le rappel ASI disparaît quand le don est choisi');
  const ch = Object.fromEntries(r.data.recap.changes.map((c) => [c.key, [c.before, c.after]]));
  assert.deepEqual(ch['abilities.str'], [16, 17]);
  assert.deepEqual(ch['resource.second-wind'], [2, 3]);
  assert.deepEqual(ch['class.fighter.weaponMastery'], [3, 4]);
  assert.ok(ch.hpMax && ch.hitDice);
  assert.deepEqual(r.data.recap.features.map((f) => f.en), ['Ability Score Improvement']);
  assert.deepEqual(r.sheet.build.levels.at(-1), { level: 4, classId: 'fighter', classLevel: 4, hp: 9, feat: 'ability-score-improvement', asi: { con: 1, str: 1 }, note: 'Session 12', at: '2026-12-02T20:00:00.000Z' });
  assert.throws(() => ap(s, 'advance', { hp: 'fixed', expertise: ['stealth'] }), (e) => e.code === 'expertise-needs-prof');
  // clerc 3 → 4 : sort préparé en plus, validé par le module des sorts
  const c = ap(cleric(3), 'advance', { hp: 'fixed', feat: 'ability-score-improvement', asi: { wis: 2 }, spells: { add: [{ spell: SPELLS['cure-wounds'], prepared: true }] } });
  assert.ok(R.findSpell(c.sheet, 'cure-wounds').prepared);
  assert.ok(c.data.recap.changes.some((x) => x.key === 'spell.cleric'), 'DD de sort 13 → 14');
  assert.throws(() => ap(cleric(3), 'advance', { spells: { add: [{ spell: { ...SPELLS.aid, id: 'x', lvl: 3 } }] } }), (e) => e.code === 'spell-level-too-high');
  // sans don choisi au niveau 4 : rappel
  assert.ok(ap(cleric(3), 'advance', { hp: 'fixed' }).msgs.some((m) => m.code === 'asi-pending'));
  // sous-classe choisie au niveau 3
  const w = ap(R.newSheet({ name: 'W', classes: [{ id: 'wizard', level: 2 }] }), 'advance', { hp: 'fixed', subclass: 'Evoker' });
  assert.equal(w.sheet.classes[0].subclass, 'evoker');
  assert.ok(w.data.recap.features.some((f) => f.en === 'Potent Cantrip'));
});

test('featTake : don accordé hors montée de niveau ; sous-classe hors SRD gardée telle quelle (QA B-23)', () => {
  const s = R.newSheet({ name: 'G', classes: [{ id: 'fighter', level: 4 }], abilities: { str: 15 } });
  const r = ap(s, 'featTake', { feat: 'grappler', asi: { str: 1 } });
  assert.ok(r.sheet.feats.includes('grappler'));
  assert.equal(r.sheet.abilities.str, 16);
  assert.throws(() => ap(r.sheet, 'featTake', { feat: 'grappler', asi: { str: 1 } }), (e) => e.code === 'feat-owned');
  assert.equal(R.subclassId('cleric', 'Domaine de la Forge'), 'Domaine de la Forge');
  assert.equal(R.subclassId('cleric', 'Life Domain'), 'life-domain');
  assert.equal(R.subclassId('cleric', 'Domaine de la Vie'), 'life-domain');
  const free = R.newSheet({ name: 'H', classes: [{ id: 'druid', level: 5, subclass: '  Circle of the   Shepherd ' }] });
  assert.equal(free.classes[0].subclass, 'Circle of the Shepherd');
  assert.equal(R.derive(free).classes[0].subclassEn, 'Circle of the Shepherd');
  // une ancienne fiche avec un identifiant reste lue telle quelle
  assert.equal(R.newSheet({ name: 'I', classes: [{ id: 'cleric', level: 5, subclass: 'domaine-de-la-forge' }] }).classes[0].subclass, 'domaine-de-la-forge');
});

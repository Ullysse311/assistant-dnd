// Chantier R2 : vues de création, de montée de niveau et de sorts (logique pure), textes F3, F8, F9, F10, accessibilité A1
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  choicesFromState, stepOfError, advanceArgs, withSpellRecords, choicesErrors, pendingFeats, featureSpellPool, spellBookModel, castWays, attackLabel, replaceKinds,
} from '../../web/src/views/_perso-logic.js';
import { newSheet, apply, levelUpOptions, spellEntry, normSpells, terms } from '../../shared/rules/index.js';
import fr from '../../web/src/i18n/fr.js';
import en from '../../web/src/i18n/en.js';
import { RULESETS } from '../../shared/rulesets.js';

const SPELLS = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-sorts.json', import.meta.url), 'utf8'));
const S = (id) => SPELLS.find((r) => r.id === id);
const read = (p) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const part = async (name) => (await import(`../../web/src/i18n/parts/${name}.js`)).default;
const OFFICIAL = 'This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.';
// 4.0 (srd-francais) : mention officielle de la version française, montrée aux joueurs en français
const OFFICIAL_FR = RULESETS.srd52.attributionFr;

test('N3 (vue) : choix du niveau 1 transmis au moteur, langue du roublard rangée à l’étape « Finitions »', () => {
  const ch = choicesFromState({ classId: 'rogue', expertise: ['stealth', 'sleight-of-hand'], classLanguages: ['draconic'], masteries: ['dagger', 'shortbow'], invocation: '  Pact of the Tome ' });
  assert.deepEqual([ch.expertise, ch.classLanguages, ch.masteries, ch.invocations], [['stealth', 'sleight-of-hand'], ['draconic'], ['dagger', 'shortbow'], ['Pact of the Tome']]);
  assert.equal(choicesFromState({ classId: 'fighter' }).expertise, undefined);
  assert.equal(stepOfError({ code: 'class-language' }), 'finish');
  assert.equal(stepOfError({ code: 'class-expertise' }), 'class');
  assert.equal(stepOfError({ code: 'weapon-mastery' }), 'class');
});

test('N4, N7, N23 (vue) : sorts d’aptitude proposés et transmis avec leur aptitude', () => {
  // Arcanum mystique : sorts d'occultiste de niveau 6
  const k = newSheet({ classes: [{ id: 'warlock', level: 10 }], abilities: { cha: 18 } });
  const ch = levelUpOptions(k, 'warlock').choices.find((c) => c.kind === 'feature-spells');
  const pool = featureSpellPool(ch, k, SPELLS);
  assert.ok(pool.length > 3 && pool.every((r) => r.lvl === 6 && r.cls.includes('Warlock')));
  // Découvertes magiques : listes de clerc, druide, magicien ; pas les sorts déjà rattachés au barde
  const b = newSheet({ classes: [{ id: 'bard', level: 5, subclass: 'college-of-lore' }], abilities: { cha: 18 } });
  b.spells = [spellEntry(S('cure-wounds'), { classId: 'bard', prepared: true })];
  const md = featureSpellPool(levelUpOptions(b, 'bard').choices.find((c) => c.kind === 'feature-spells'), b, SPELLS);
  assert.ok(md.some((r) => r.id === 'guiding-bolt') && md.some((r) => r.id === 'fireball') && !md.some((r) => r.id === 'cure-wounds'));
  assert.ok(md.every((r) => r.lvl <= 3 && r.cls.some((c) => ['Cleric', 'Druid', 'Wizard'].includes(c))));
  // Maîtrise des sorts : seulement les sorts du grimoire de niveau 1 ou 2 lancés par une action
  const z = newSheet({ classes: [{ id: 'wizard', level: 17 }], abilities: { int: 20 } });
  z.spells = ['magic-missile', 'shield', 'misty-step', 'fireball'].map((id) => spellEntry(S(id), { classId: 'wizard', book: true }));
  const sm = featureSpellPool(levelUpOptions(z, 'wizard').choices.find((c) => c.feature === 'spell-mastery'), z, SPELLS);
  assert.deepEqual(sm.map((r) => r.id), ['magic-missile']);
  // arguments : le sort garde son aptitude jusqu'au moteur
  const a = withSpellRecords(advanceArgs({ classId: 'warlock', method: 'fixed', fspells: { 'mystic-arcanum': ['circle-of-death'] } }).args, SPELLS, 'warlock');
  assert.deepEqual(a.spells.add.map((x) => [x.spell.id, x.feature]), [['circle-of-death', 'mystic-arcanum']]);
  const out = apply(k, 'advance', a).sheet;
  assert.equal(normSpells(out.spells).find((x) => x.id === 'circle-of-death').free, 'mystic-arcanum-6');
  // étape « Sorts » : le choix est obligatoire s'il y a assez de sorts dans les données
  assert.deepEqual(choicesErrors({}, levelUpOptions(k, 'warlock'), { step: 'spells', pool: () => 5 }).map((e) => e.key), ['g2.lvl.err.fspells']);
  assert.deepEqual(choicesErrors({}, levelUpOptions(k, 'warlock'), { step: 'spells', pool: () => 0 }), []);
  assert.deepEqual(choicesErrors({ fspells: { 'mystic-arcanum': ['circle-of-death'] } }, levelUpOptions(k, 'warlock'), { step: 'spells', pool: () => 5 }), []);
  // « Mes sorts » : l'arcanum est prêt à lancer, sans emplacement ; Maîtrise des sorts : à volonté
  const m = spellBookModel(out, SPELLS);
  const arc = m.classes[0].prepared.find((v) => v.id === 'circle-of-death');
  assert.ok(arc && arc.cast.ok);
  assert.deepEqual(castWays(out, arc).map((w) => w.kind), ['free']);
  let z18 = apply(newSheet({ classes: [{ id: 'wizard', level: 18 }], abilities: { int: 20 } }), 'spellAdd', { spell: S('magic-missile'), classId: 'wizard' }).sheet;
  z18 = apply(z18, 'spellAdd', { spell: S('magic-missile'), feature: 'spell-mastery' }).sheet;
  const mm = spellBookModel(z18, SPELLS).classes[0].prepared.find((v) => v.id === 'magic-missile');
  assert.equal(castWays(z18, mm)[0].kind, 'atwill');
});

test('N21, N22, N27 (vue) : dons de toute catégorie, outils et bottes d’arme du multiclassage, Doué et Initié à la magie', () => {
  // dons d'origine au niveau 4 : Doué (avec un outil), Initié à la magie (liste, sorts)
  const sk = advanceArgs({ classId: 'fighter', method: 'fixed', feat: 'skilled', featSkills: ['arcana', 'smiths-tools', 'dice'] }).args;
  assert.deepEqual([sk.feat, sk.featSkills], ['skilled', ['arcana', 'smiths-tools', 'dice']]);
  const mi = withSpellRecords(advanceArgs({ classId: 'fighter', method: 'fixed', feat: 'magic-initiate', featList: 'wizard', featAbility: 'int', featCantrips: ['light', 'fire-bolt'], featSpell: 'magic-missile' }).args, SPELLS, 'fighter');
  assert.deepEqual([mi.featList, mi.featAbility, mi.featSpells.cantrips.map((r) => r.id), mi.featSpells.spell.id], ['wizard', 'int', ['light', 'fire-bolt'], 'magic-missile']);
  const f3 = newSheet({ classes: [{ id: 'fighter', level: 3 }], abilities: { str: 16, dex: 14, con: 14 } });
  const fo = levelUpOptions(f3, 'fighter');
  assert.deepEqual(choicesErrors({ feat: 'skilled', featSkills: ['arcana'], masteries: ['longsword'] }, fo).map((e) => e.key), ['g2.lvl.err.skilled']);
  assert.deepEqual(choicesErrors({ feat: 'magic-initiate', featList: 'wizard', masteries: ['longsword'] }, fo).map((e) => e.key), ['g2.lvl.err.mi']);
  const out = apply(f3, 'advance', { ...mi, masteries: ['longsword'] }).sheet;
  assert.ok(normSpells(out.spells).some((x) => x.id === 'magic-missile' && x.free === 'magic-initiate-magic-missile'));
  assert.equal(pendingFeats(out), 0, 'un don d’origine remplit le niveau d’amélioration');
  // reporté (« plus tard ») puis rattrapé par un don d'origine (featTake avec slot) ou général (ligne du don)
  const later = apply(f3, 'advance', { hp: 'fixed', masteries: ['longsword'] }).sheet;
  assert.equal(pendingFeats(later), 1);
  assert.equal(pendingFeats(apply(later, 'featTake', { feat: 'alert', slot: true }).sheet), 0);
  assert.equal(pendingFeats(apply(later, 'featTake', { feat: 'alert' }).sheet), 1, 'don accordé par le MJ : ne remplit rien');
  assert.equal(pendingFeats(apply(later, 'featTake', { feat: 'ability-score-improvement', asi: { str: 2 } }).sheet), 0);
  // multiclassage : outil et bottes d'arme transmis
  const bard = advanceArgs({ classId: 'bard', method: 'fixed', tools: ['lute'], skills: ['performance'] }).args;
  assert.deepEqual([bard.tools, bard.skills], [['lute'], ['performance']]);
  const bo = levelUpOptions(newSheet({ classes: [{ id: 'fighter', level: 3 }], abilities: { str: 16, cha: 14 } }), 'bard');
  assert.deepEqual(choicesErrors({ skills: ['performance'] }, bo).map((e) => e.key), ['g2.lvl.err.tools']);
  const so = levelUpOptions(newSheet({ classes: [{ id: 'warlock', level: 9, subclass: 'fiend-patron' }], abilities: { cha: 16 } }), 'warlock');
  assert.ok(!choicesErrors({}, so).some((e) => e.key === 'g2.lvl.err.option'), 'Résistance fiélonne : facultative à la montée');
});

test('A1 (accessibilité) : titre d’étape de la montée de niveau focalisable, numéroté, focus après le rendu', () => {
  const src = read('web/src/views/_perso-niveau.js');
  assert.match(src, /<h3 class="g2-steph" tabindex="-1"/);
  assert.match(src, /g2\.cr\.stepOf/);
  assert.match(src, /setTimeout\(\(\) => s2\.el\.querySelector\('\.g2-steph'\)\?\.focus\(\{ preventScroll: true \}\), 30\)/);
});

test('F3 : attribution CC-BY-4.0 officielle partout, aucune autre mention de l’éditeur', async () => {
  const mj = await part('mj'), espace = await part('espace'), g2 = await part('g2'), outils = await part('outils');
  // en anglais : la phrase officielle anglaise ; en français : la phrase officielle française (textes du SRD français),
  // sauf les textes des aptitudes de la création, restés en anglais avec leur mention anglaise
  for (const [d, k] of [[mj.en, 'mj.srdAttrib'], [mj.en, 'mj.srdAttribShort'], [espace.fr, 'espace.srd'], [espace.en, 'espace.srd'], [g2.en, 'g2.srd'], [en, 'settings.srd']]) assert.ok(String(d[k]).includes(OFFICIAL), `${k} : phrase officielle`);
  for (const [d, k] of [[mj.fr, 'mj.srdAttrib'], [mj.fr, 'mj.srdAttribShort'], [g2.fr, 'g2.srd'], [fr, 'settings.srd']]) assert.ok(String(d[k]).includes(OFFICIAL_FR), `${k} : phrase officielle française`);
  // « Wizards » n'apparaît que dans la phrase officielle (textes de l'appli, READMEs, guides)
  const texts = [...[mj, espace, g2, outils].flatMap((p) => [...Object.values(p.fr), ...Object.values(p.en)]), ...Object.values(fr), ...Object.values(en)].map((v) => (typeof v === 'object' ? JSON.stringify(v) : String(v)));
  for (const v of texts) assert.ok(!v.replaceAll(OFFICIAL, '').replaceAll(OFFICIAL_FR, '').includes('Wizards'), v.slice(0, 120));
  for (const f of ['README.md', 'README.en.md', 'docs/GUIDE_JOUEUR.md', 'docs/PLAYER_GUIDE.en.md', 'docs/ARCHITECTURE.md', 'CLAUDE.md']) {
    const t = read(f);
    assert.doesNotMatch(t, /Dungeons & Dragons|\bD&D\b|SRD 2024|2024 SRD/, f);
    assert.ok(!t.replaceAll(OFFICIAL, '').replaceAll(OFFICIAL_FR, '').includes('Wizards'), `${f} : Wizards hors de la phrase officielle`);
  }
  assert.ok(read('docs/GUIDE_JOUEUR.md').includes(OFFICIAL) && read('docs/PLAYER_GUIDE.en.md').includes(OFFICIAL) && read('README.md').includes(OFFICIAL));
});

test('F8, F9, F10 : don d’origine dès le niveau 1, rien hors SRD, anglais naturel', async () => {
  const espace = await part('espace'), mj = await part('mj'), wiki = await part('wiki'), soiree = await part('soiree');
  assert.doesNotMatch(espace.fr['espace.wiz.nextSteps'], /niveau 4/);
  assert.match(espace.fr['espace.wiz.nextSteps'], /don d’origine/);
  assert.match(espace.en['espace.wiz.nextSteps'], /Origin feat/);
  for (const v of [mj.fr['mj.gen.briefPh.npc'], mj.en['mj.gen.briefPh.npc'], ...wiki.fr['wiki.f.tagsHint'], read('web/src/core/mock.js')]) assert.doesNotMatch(v, /Beregost/);
  assert.deepEqual(terms.BACKGROUNDS.map((b) => b.id), ['acolyte', 'criminal', 'sage', 'soldier'], 'historiques du SRD seulement');
  assert.equal(terms.findBackground('Criminal').fr, 'Criminel');
  assert.doesNotMatch(soiree.en['soiree.travel.forcedHint'], /past 8 hours|calls for/);
  assert.match(soiree.en['soiree.travel.forcedHint'], /DC 10 \+ 1 per hour past 8/);
  assert.equal(en['w.des.fumble'], 'Natural 1');
});

test('J-06 : récapitulatif de montée de niveau, attaques « +6 · 1d6+4 » et noms sans parenthèses imbriquées', () => {
  const r = newSheet({ classes: [{ id: 'rogue', level: 4 }], abilities: { dex: 18 }, weapons: [{ id: 'w1', name: 'Dague (2e attaque)', nameEn: 'Dagger (Nick)', die: '1d4', ability: 'finesse', type: 'Piercing', props: 'Finesse, Light' }] });
  const ch = apply(r, 'advance', { hp: 'fixed' }).data.recap.changes.filter((c) => c.key.startsWith('attack.'));
  assert.ok(ch.length >= 1);
  for (const c of ch) assert.match(`${c.before} ${c.after}`, /^[+−]\d+ · \S+ [+−]\d+ · \S+$/, `${c.before} → ${c.after}`);
  assert.ok(ch.some((c) => c.before === '+6 · 1d4+4' && c.after === '+7 · 1d4+4'), JSON.stringify(ch));
  assert.equal(attackLabel('Dagger (Nick)', 'Dague (2e attaque)', 'fr'), 'Dague (2e attaque, Nick)');
  assert.equal(attackLabel('Dagger (thrown)', 'Dague lancée', 'fr'), 'Dague lancée');
  assert.equal(attackLabel('Dagger (Nick)', 'Dague (2e attaque)', 'en'), 'Dagger (Nick)');
  assert.equal(attackLabel('Shortsword', 'Épée courte', 'fr'), 'Shortsword (Épée courte)', 'nom simple : format habituel');
});

test('J-21 : montée de niveau d’un clerc, seul un sort mineur se remplace', () => {
  assert.deepEqual(replaceKinds('cleric'), ['cantrip']);
  assert.deepEqual(replaceKinds('druid'), ['cantrip']);
  assert.deepEqual(replaceKinds('bard'), ['spell', 'cantrip']);
  assert.deepEqual(replaceKinds('wizard'), []);
  assert.deepEqual(replaceKinds('paladin'), []);
  // l'état par défaut (« un sort préparé ») ne fait pas d'un sort mineur de clerc un sort préparé
  const a = advanceArgs({ classId: 'cleric', method: 'fixed', replaceKind: 'spell', replaceFrom: 'guidance', replaceTo: 'light' }).args;
  assert.deepEqual(a.spells, { add: [{ id: 'light', prepared: false }], remove: ['guidance'] });
  const src = read('web/src/views/_perso-niveau.js');
  assert.match(src, /g2\.lvl\.replaceHintCantrip/);
});

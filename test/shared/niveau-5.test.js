/* 4.0.2 (chantier niveau-5) : passage au niveau 5 de trois fiches de table (fixtures inventées, de la même forme que des
   fiches réelles) : guerrière d'une sous-classe maison avec des dons maison saisis en bonus, roublard importé, moine déjà au
   niveau 5 qui passe au 6. Bonus « × bonus de maîtrise » (perPb), PV des bonus « par niveau » à la montée, bottes d'arme
   qui manquaient, sorts préparés dans la même action que la montée. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';
import { normBonus, collect, bonusFactor, pbOfLevel } from '../../shared/rules/bonuses.js';
import { wizard } from './fixtures/b2-scenarios.js';

const F = JSON.parse(fs.readFileSync(new URL('./fixtures/niveau-5.json', import.meta.url), 'utf8'));
const ap = (s, a, args, lang = 'fr') => R.apply(s, a, args, { lang, now: '2026-12-15T20:00:00.000Z' });
const SUB = F.homebrew.items.find((x) => x.kind === 'sousclasse').data;
// l'instantané de la sous-classe maison, comme le serveur le pose sur la fiche (maison-fiche.js)
const guerriere = () => R.withMaison(structuredClone(F.guerriere), R.subclassDef('hb-garrison-blade', SUB, { classId: 'fighter' }));
const maxes = (s) => Object.fromEntries(Object.entries(s.resources).map(([k, v]) => [k, v.max]));
const weapon = (d, id) => d.attacks.find((x) => x.itemId === id);

test('bonus perPb : valeur × bonus de maîtrise, jamais avec perLevel, jamais pour des dés', () => {
  assert.deepEqual([1, 4, 5, 8, 9, 13, 17, 20].map(pbOfLevel), [2, 2, 3, 3, 4, 5, 6, 6]);
  assert.equal(normBonus({ target: 'damage', value: 1, perPb: true }).perPb, true);
  // perLevel l'emporte ; des dés ne suivent pas le bonus de maîtrise
  const both = normBonus({ target: 'hpMax', value: 1, perLevel: true, perPb: true });
  assert.equal(both.perLevel, true);
  assert.equal(both.perPb, undefined);
  assert.equal(normBonus({ target: 'damage', value: '1d6', perPb: true }).perPb, undefined);
  const b = normBonus({ target: 'damage', value: 1, perPb: true });
  assert.equal(bonusFactor(b, { classes: [{ id: 'fighter', level: 4 }] }), 2);
  assert.equal(bonusFactor(b, { classes: [{ id: 'fighter', level: 3 }, { id: 'rogue', level: 2 }] }), 3, 'niveau de personnage, toutes classes');
  assert.equal(bonusFactor(b, {}, { level: 9 }), 4);
  // perLevel sans niveau donné : le niveau de la fiche (et plus 1)
  const tough = normBonus({ target: 'hpMax', value: 2, perLevel: true });
  assert.equal(collect({ classes: [{ id: 'fighter', level: 4 }], bonuses: [tough] }, 'hpMax').total, 8);
});

test('guerrière 4 → 5 (sous-classe maison) : choix réclamés, rien d’impossible pour la sous-classe', () => {
  const s = guerriere();
  const o = R.levelUpOptions(s, 'fighter');
  assert.equal(o.subclass, 'hb-garrison-blade');
  // la fiche ne suit que 3 bottes d'arme sur les 4 du niveau 4 : la 4e est demandée (n'apparaît que comme rattrapage)
  assert.deepEqual(o.choices.map((c) => [c.kind, c.n, c.missing, c.total]), [['weapon-mastery', 1, 1, 4]]);
  assert.ok(o.choices[0].options.some((x) => x.id === 'greataxe'));
  // PV fixes : 6 + 3 (Con) ; le don « 2 PV par niveau » en ajoute 2, annoncés à part
  assert.equal(o.hp.fixed, 9);
  assert.equal(o.hp.bonus, 2);
  assert.deepEqual(o.hp.bonusFrom, [{ en: 'Sturdy Frame', fr: 'Sturdy Frame' }]);
  assert.deepEqual(o.features.map((f) => f.en), ['Extra Attack', 'Tactical Shift']);
  // une fiche qui suit déjà ses 4 bottes : rien à choisir
  const full = guerriere();
  full.masteries.Greataxe = 'Cleave';
  assert.deepEqual(R.levelUpOptions(full, 'fighter').choices, []);
  // une fiche qui n'en suit aucune (suivi léger) : rien n'est réclamé
  const none = guerriere();
  none.masteries = {};
  assert.deepEqual(R.levelUpOptions(none, 'fighter').choices, []);
});

test('guerrière 4 → 5 : PV 59/59 (bonus par niveau compris), maîtrise +3, 5d10, deux attaques, ressources', () => {
  const r = ap(guerriere(), 'advance', { classId: 'fighter', hp: 'fixed', masteries: ['greataxe'] });
  const s = r.sheet, d = R.derive(s);
  assert.equal(r.q, 'Niveau 4 → 5');
  assert.match(r.d, /^PV max 59 \(\+11 dont \+2 de bonus\) · bonus de maîtrise \+3/);
  assert.deepEqual(r.data.gain, 9);
  assert.deepEqual(s.hp, { current: 59, max: 59, temp: 0 });
  assert.equal(s.hpMaxBonus, 10);
  assert.equal(d.pb, 3);
  assert.deepEqual(d.hitDice.map((x) => `${x.max}${x.die}`), ['5d10']);
  assert.equal(d.attacksPerAction, 2);
  assert.deepEqual(maxes(s), { 'second-wind': 3, 'action-surge': 1, 'tactical-dice': 4, 'species-hellish-rebuke': 1 });
  assert.equal(Object.keys(s.masteries).length, 4);
  assert.equal(s.masteries.Greataxe, 'Cleave');
  assert.deepEqual(s.build.levels.at(-1).masteries, ['greataxe']);
  // le sort du legs au niveau 5 est annoncé (le serveur l'ajoute dans la même révision)
  assert.deepEqual(r.msgs.filter((m) => m.code === 'species-spell').map((m) => m.params?.id), ['darkness']);
  // en anglais : même total
  const en = ap(guerriere(), 'advance', { classId: 'fighter', hp: 'fixed', masteries: ['greataxe'] }, 'en');
  assert.match(en.d, /^HP maximum 59 \(\+11 incl\. \+2 from bonuses\) · Proficiency Bonus \+3/);
  // PV au dé : le dé de vie, plus les 2 du don ; un maximum saisi à la main (suivi léger) n'ajoute rien
  const rolled = ap(guerriere(), 'advance', { classId: 'fighter', hp: 'roll', roll: 1, masteries: ['greataxe'] });
  assert.deepEqual(rolled.sheet.hp, { current: 54, max: 54, temp: 0 });
  // PV entamés : le gain s'ajoute aux PV actuels sans les remplir
  const hurt = guerriere();
  hurt.hp.current = 30;
  assert.deepEqual(ap(hurt, 'advance', { classId: 'fighter', hp: 'fixed', masteries: ['greataxe'] }).sheet.hp, { current: 41, max: 59, temp: 0 });
});

test('Maître d’armes lourdes saisi en bonus : 2 fixes au niveau 4, × bonus de maîtrise ensuite (3 au niveau 5)', () => {
  const before = R.derive(guerriere());
  assert.equal(weapon(before, 'itflame').dmg, '2d6+6');
  const up = ap(guerriere(), 'advance', { classId: 'fighter', hp: 'fixed', masteries: ['greataxe'] }).sheet;
  assert.equal(weapon(R.derive(up), 'itflame').dmg, '2d6+6', 'un bonus fixe ne suit pas le niveau');
  // mise à jour de la fiche : les deux bonus passent à « 1 × bonus de maîtrise »
  let s = up;
  for (const id of ['bswing1', 'bswing2']) {
    const r = ap(s, 'bonus', { op: 'edit', id, value: 1, perPb: true, label: 'Woodcutter Swing' });
    assert.equal(r.q, 'Bonus modifié : Dégâts d’arme +1 × bonus de maîtrise');
    s = r.sheet;
  }
  const d = R.derive(s);
  assert.equal(weapon(d, 'itflame').dmg, '2d6+7');
  assert.deepEqual(weapon(d, 'itflame').dmgParts.map((p) => [p.id, p.value]), [['bswing1', 3]]);
  // la fiche (derive) donne la valeur du moment de chaque bonus qui suit le niveau
  assert.deepEqual(d.bonuses.map((b) => [b.id, b.effective]), [['bsturdy', 10], ['bswing1', 3], ['bswing2', 3]]);
  // le Maillet d'armes, une fois équipé, a le même bonus
  const maul = ap(s, 'itemEquip', { id: 'itmaul', on: true }).sheet;
  assert.equal(weapon(R.derive(maul), 'itmaul').dmg, '2d6+7');
  // au niveau 9, le bonus de maîtrise passe à +4 sans retouche
  const l9 = structuredClone(s);
  l9.classes[0].level = 9;
  assert.equal(weapon(R.derive(l9), 'itflame').dmg, '2d6+8');
  // en anglais
  assert.equal(ap(up, 'bonus', { op: 'edit', id: 'bswing1', value: 1, perPb: true }, 'en').q, 'Bonus edited: Weapon damage +1 × Proficiency Bonus');
});

test('un bonus lié à un objet garde sa source « don » quand l’objet est modifié', () => {
  const s = guerriere();
  const r = ap(s, 'itemUpdate', { id: 'itflame', bonuses: [{ id: 'bswing1', target: 'damage', value: 1, perPb: true, label: 'Woodcutter Swing', source: 'feat' }] });
  const b = r.sheet.bonuses.find((x) => x.id === 'bswing1');
  assert.equal(b.source, 'feat');
  assert.equal(b.perPb, true);
  assert.equal(b.itemId, 'itflame');
});

test('roublard voleur 4 → 5 (fiche importée) : aucun choix, 43 PV, 3d6, Frappe malicieuse, Esquive instinctive', () => {
  const s0 = structuredClone(F.roublard);
  const o = R.levelUpOptions(s0, 'rogue');
  assert.deepEqual(o.choices, []);
  assert.equal(o.hp.fixed, 8);
  assert.equal(o.hp.bonus, undefined);
  assert.deepEqual(o.features.map((f) => f.fr), ['Frappe malicieuse', 'Esquive instinctive']);
  const r = ap(s0, 'advance', { classId: 'rogue', hp: 'fixed' });
  const d = R.derive(r.sheet);
  assert.match(r.d, /^PV max 43 \(\+8\) · bonus de maîtrise \+3 · Sneak Attack \(Attaque sournoise\) 3d6/);
  assert.deepEqual(r.sheet.hp, { current: 43, max: 43, temp: 0 });
  assert.equal(d.pb, 3);
  assert.deepEqual(d.hitDice.map((x) => `${x.max}${x.die}`), ['5d8']);
  assert.equal(d.classStats.rogue.sneakAttack, '3d6');
  assert.equal(r.sheet.importedFrom, 'autre-appli');
  // armes saisies à la main : gardées, avec le nouveau bonus de maîtrise
  assert.deepEqual(r.sheet.weapons.map((w) => w.id), ['shortsword', 'dagger-nick', 'shortbow']);
  assert.ok(d.attacks.filter((x) => ['shortsword', 'shortbow'].includes(x.id)).every((x) => x.hit === 4 + 3), 'Dex +4, maîtrise +3');
  // l'expertise suit le bonus de maîtrise (Perception, Discrétion)
  assert.deepEqual([d.skills.stealth.bonus, d.skills.perception.bonus], [4 + 6, 1 + 6]);
});

test('moine Paume déjà niveau 5 : fiche complète, puis 5 → 6 sans rien casser', () => {
  const s0 = structuredClone(F.moine);
  const d0 = R.derive(s0);
  assert.equal(d0.level, 5);
  assert.equal(d0.classStats.monk.martialArts, 'd8');
  assert.equal(d0.classStats.monk.unarmoredMovement, 10);
  assert.equal(d0.speed, 30 + 10 + 20, 'vitesse de base, Déplacement sans armure, bonus du MJ');
  assert.equal(d0.attacksPerAction, 2);
  assert.deepEqual(d0.warnings, []);
  const o = R.levelUpOptions(s0, 'monk');
  assert.deepEqual(o.choices, []);
  assert.deepEqual(o.features.map((f) => f.en), ['Empowered Strikes', 'Wholeness of Body']);
  const r = ap(s0, 'advance', { classId: 'monk', hp: 'fixed' });
  const s = r.sheet, d = R.derive(s);
  assert.deepEqual(s.hp, { current: 39, max: 39, temp: 0 });
  assert.equal(d.speed, 30 + 15 + 20);
  assert.equal(maxes(s).focus, 6);
  assert.equal(maxes(s)['wholeness-of-body'], 1);
  assert.equal(maxes(s).horn, 1, 'ressource saisie à la main gardée');
  assert.deepEqual(s.bonuses.map((b) => [b.id, b.source, b.value]), [['bgmspeed', 'gm', 20]], 'bonus du MJ intact');
  assert.deepEqual(d.hitDice.map((x) => `${x.max}${x.die}`), ['6d8']);
});

test('avance d’un magicien : sorts du grimoire préparés dans la même action (spells.prepare)', () => {
  const s = wizard(3);
  const prepared = (x) => x.spells.filter((y) => y.prepared && y.level > 0).map((y) => y.id).sort();
  assert.deepEqual(prepared(s), ['magic-missile']);
  const r = ap(s, 'advance', { classId: 'wizard', hp: 'fixed', feat: 'ability-score-improvement', asi: { int: 2 }, spells: { prepare: ['detect-magic'] } });
  assert.deepEqual(prepared(r.sheet), ['detect-magic', 'magic-missile']);
  assert.deepEqual(r.sheet.build.levels.at(-1).spellsPrepared, ['detect-magic']);
  // un sort absent du grimoire est refusé, et toute la montée avec lui
  assert.throws(() => ap(s, 'advance', { classId: 'wizard', hp: 'fixed', feat: 'ability-score-improvement', asi: { int: 2 }, spells: { prepare: ['fireball'] } }), (e) => e.code === 'spell-not-found');
});

test('spells.prepare dans l’avance : un sort déjà préparé est ignoré, un sort de trop ne bloque pas la montée', () => {
  const s = wizard(3);
  const r = ap(s, 'advance', { classId: 'wizard', hp: 'fixed', feat: 'ability-score-improvement', asi: { int: 2 }, spells: { prepare: ['magic-missile', 'detect-magic'] } });
  assert.deepEqual(r.sheet.build.levels.at(-1).spellsPrepared, ['detect-magic']);
  // nombre de sorts préparés atteint : la montée passe, le sort reste dans le grimoire, avec un message
  const full = structuredClone(s);
  full.spells.find((x) => x.id === 'detect-magic').prepared = false;
  const st = R.spellStatus(full).find((x) => x.classId === 'wizard');
  for (let i = st.prepared.count; i < st.prepared.max + 1; i++) full.spells.push({ id: `filler-${i}`, name: `Filler ${i}`, level: 1, classId: 'wizard', prepared: true });
  const r2 = ap(full, 'advance', { classId: 'wizard', hp: 'fixed', feat: 'ability-score-improvement', asi: { int: 2 }, spells: { prepare: ['detect-magic'] } });
  assert.equal(r2.sheet.classes[0].level, 4);
  assert.ok(r2.msgs.some((m) => m.code === 'prepare-skipped' && m.params.id === 'detect-magic'));
  assert.equal(r2.sheet.build.levels.at(-1).spellsPrepared, undefined);
});

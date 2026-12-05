// Chantier G2 : logique pure de « Mes sorts », de la création guidée, de la montée de niveau et de l'XP (sans navigateur)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  progressionMode, xpView, castTimeText, rangeText, durationText, componentsText, distanceFr, spellVm, filterSpells, sortSpells, spellBookModel,
  syncExtract, classAddList, castWays, creationSteps, needsMagicInitiate, stepOfError, choicesFromState, pointBuyState, assignStandard, arrangeLike, startBase, roll4d6,
  equipStartingGear, finalSheet, hpChoiceError, asiFromChoice, advanceArgs, withSpellRecords, choicesErrors, pendingFeats, skillTerm, onSheet,
} from '../../web/src/views/_perso-logic.js';
import {
  newSheet, derive, apply, spellEntry, levelUpOptions, validateCreation, STANDARD_ARRAY_BY_CLASS, SPELLCASTING, CASTER_CLASSES, creationOptions, normSpells,
} from '../../shared/rules/index.js';

const SPELLS = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-sorts.json', import.meta.url), 'utf8'));
const EQUIP = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-equipement.json', import.meta.url), 'utf8'));
const LIB = new Map(SPELLS.map((r) => [r.id, r]));
const tt = (en, fr) => `${en} (${fr})`;

test('progression : XP ou jalons (réglage de campagne), barre vers le prochain seuil', () => {
  assert.equal(progressionMode(null), 'xp');
  assert.equal(progressionMode({ settings: { progression: 'milestones' } }), 'milestones');
  assert.equal(progressionMode({ settings: { progression: 'n’importe quoi' } }), 'xp');
  const s = newSheet({ classes: [{ id: 'fighter', level: 3 }], xp: 1800 });
  const x = xpView(derive(s));
  assert.deepEqual([x.total, x.from, x.next, x.toNext, x.pct, x.available], [1800, 900, 2700, 900, 50, false]);
  const ready = xpView(derive(newSheet({ classes: [{ id: 'fighter', level: 3 }], xp: 2700 })));
  assert.equal(ready.available, true);
  assert.equal(xpView(derive(newSheet({ classes: [{ id: 'fighter', level: 3 }], xp: 2700 })), 'milestones').available, false, 'jalons : jamais « disponible »');
  const max = xpView(derive(newSheet({ classes: [{ id: 'fighter', level: 20 }], xp: 400000 })));
  assert.equal(max.max, true); assert.equal(max.next, null); assert.equal(max.pct, 100);
});

test('fiches de sort : temps, portée, durée et composantes en français (termes au format du joueur), anglais intact', () => {
  assert.equal(castTimeText('Bonus Action', 'fr', tt), 'Bonus Action (Action bonus)');
  assert.equal(castTimeText('1 hour', 'fr'), '1 heure');
  assert.equal(castTimeText('10 minutes', 'fr'), '10 minutes');
  assert.match(castTimeText('Reaction, which you take when you or a creature you can see within 60 feet of you falls', 'fr', tt), /^Reaction \(Réaction\), quand toi ou une créature que tu vois à 18 m/);
  assert.equal(castTimeText('Bonus Action', 'en', tt), 'Bonus Action');
  assert.equal(rangeText('Self', 'fr', tt), 'Self (Personnelle)');
  assert.equal(rangeText('90 feet', 'fr'), '27 m');
  assert.equal(rangeText('15 feet', 'fr'), '4,5 m');
  assert.equal(rangeText('1 mile', 'fr'), '1,5 km');
  assert.equal(rangeText('90 feet', 'en'), '90 feet');
  assert.equal(distanceFr('Touch'), null);
  assert.equal(durationText('up to 1 minute', 'fr'), 'jusqu’à 1 minute');
  assert.equal(durationText('Up to 8 hours', 'fr'), 'jusqu’à 8 heures');
  assert.equal(durationText('Instantaneous', 'fr'), 'Instantanée');
  assert.equal(durationText('1 round', 'fr'), '1 round');
  assert.equal(durationText('10 days', 'fr'), '10 jours');
  assert.equal(componentsText('V S M'), 'V, S, M');
  // toutes les valeurs du SRD ont une forme française (pas d'anglais laissé tel quel, sauf les rares textes libres)
  const leftovers = new Set();
  for (const r of SPELLS) {
    for (const v of [castTimeText(r.ct, 'fr', tt), rangeText(r.rng, 'fr', tt), durationText(r.dur, 'fr')]) if (/\b(feet|hours?|minutes? \(|which|until|up to|instantaneous)\b/i.test(v)) leftovers.add(v);
  }
  assert.deepEqual([...leftovers], []);
});

test('Mes sorts : filtres (nom FR ou EN sans accents, niveau, concentration, rituel) et tri', () => {
  const list = ['fireball', 'feather-fall', 'detect-magic', 'light', 'bless'].map((id) => spellVm(LIB.get(id)));
  assert.deepEqual(filterSpells(list, { q: 'boule' }).map((v) => v.id), ['fireball']);
  assert.deepEqual(filterSpells(list, { q: 'FEATHER' }).map((v) => v.id), ['feather-fall']);
  assert.deepEqual(filterSpells(list, { q: 'benediction' }).map((v) => v.id), ['bless'], 'sans accents');
  assert.deepEqual(filterSpells(list, { level: 'cantrip' }).map((v) => v.id), ['light']);
  assert.deepEqual(filterSpells(list, { level: '3' }).map((v) => v.id), ['fireball']);
  assert.deepEqual(filterSpells(list, { ritual: true }).map((v) => v.id), ['detect-magic']);
  assert.deepEqual(filterSpells(list, { conc: true }).map((v) => v.id).sort(), ['bless', 'detect-magic']);
  assert.deepEqual(sortSpells(list, 'en').map((v) => v.id), ['light', 'bless', 'detect-magic', 'feather-fall', 'fireball']);
});

test('Mes sorts : modèle d’un paladin (toujours préparés « fantômes », lancement gratuit) et d’un magicien (grimoire, rituel)', () => {
  let p = newSheet({ classes: [{ id: 'paladin', level: 2 }], abilities: { cha: 16 } });
  p.spells = [spellEntry(LIB.get('bless'), { classId: 'paladin', prepared: true })];
  let m = spellBookModel(p, SPELLS);
  const g = m.classes[0];
  assert.equal(g.status.classId, 'paladin');
  const smite = g.prepared.find((v) => v.id === 'divine-smite');
  assert.ok(smite?.ghost, 'Divine Smite toujours préparé, pas encore inscrit');
  assert.deepEqual(smite.cast.free, ['paladins-smite'], 'lancement sans emplacement proposé');
  assert.deepEqual(m.missing.map((r) => r.id), ['divine-smite']);
  assert.deepEqual(syncExtract(p, SPELLS).map((r) => r.id), ['divine-smite']);
  const ways = castWays(p, smite);
  assert.deepEqual(ways.map((w) => w.key), ['free-paladins-smite', 'slot-1']);
  // spellSync les inscrit : plus de fantôme
  p = apply(p, 'spellSync', { spells: syncExtract(p, SPELLS) }).sheet;
  m = spellBookModel(p, SPELLS);
  assert.equal(m.missing.length, 0);
  assert.ok(m.classes[0].prepared.some((v) => v.id === 'divine-smite' && !v.ghost && v.entry.always));
  // magicien : sorts du grimoire non préparés, rituel lançable sans préparation
  const w = newSheet({ classes: [{ id: 'wizard', level: 1 }], abilities: { int: 16 } });
  w.spells = [spellEntry(LIB.get('detect-magic'), { classId: 'wizard', book: true }), spellEntry(LIB.get('magic-missile'), { classId: 'wizard', book: true, prepared: true }), spellEntry(LIB.get('light'), { classId: 'wizard' })];
  const mw = spellBookModel(w, SPELLS).classes[0];
  assert.deepEqual(mw.book.map((v) => v.id), ['detect-magic']);
  assert.deepEqual(mw.prepared.map((v) => v.id), ['magic-missile']);
  assert.deepEqual(mw.cantrips.map((v) => v.id), ['light']);
  assert.equal(mw.book[0].cast.ok, true); assert.equal(mw.book[0].cast.ritual, true);
  assert.deepEqual(castWays(w, mw.book[0]).map((x) => x.key), ['ritual']);
  assert.deepEqual(castWays(w, mw.prepared[0]).map((x) => [x.key, x.left]), [['slot-1', 2]]);
  // liste « Ajouter » : sorts de magicien jusqu'au niveau 1, ceux de la fiche marqués
  const add = classAddList(w, 'wizard', SPELLS);
  assert.ok(add.every((v) => v.level <= 1 && v.lists.includes('Wizard')));
  assert.ok(add.find((v) => v.id === 'magic-missile').owned && !add.find((v) => v.id === 'sleep').owned);
  assert.equal(onSheet(w, 'light', 'wizard'), true);
  // non-lanceur : aucune classe, sorts d'espèce du tieffelin (Thaumaturgy) proposés
  const t = newSheet({ classes: [{ id: 'fighter', level: 1 }], species: 'tiefling' });
  const mt = spellBookModel(t, SPELLS);
  assert.equal(mt.classes.length, 0);
  assert.ok(mt.other.some((v) => v.id === 'thaumaturgy' && v.ghost));
});

test('Mes sorts : sorts mineurs d’option (Guerrier béni) dans la liste « Ajouter » du paladin', () => {
  const p = newSheet({ classes: [{ id: 'paladin', level: 2 }] });
  p.build = { options: { 'fighting-style': 'blessed-warrior' } };
  const add = classAddList(p, 'paladin', SPELLS);
  assert.ok(add.some((v) => v.id === 'guidance' && v.level === 0), 'sorts mineurs de clerc');
  assert.ok(!add.some((v) => v.level === 0 && !v.lists.includes('Cleric')));
});

/** Choix de création valables pour une classe (comme l'assistant les produit). */
function stateFor(classId, over = {}) {
  const co = creationOptions(classId, 'sage', 'human');
  const sc = SPELLCASTING[classId];
  const st = {
    name: 'Test', species: 'human', origin: { skillful: 'perception', versatileFeat: 'alert' }, background: 'sage', bonus: { int: 2, con: 1 },
    classId, skills: co.class.skills.from.filter((x) => !['arcana', 'history', 'perception'].includes(x)).slice(0, co.class.skills.n), method: 'standard', base: { ...STANDARD_ARRAY_BY_CLASS[classId] },
    eqClass: 'A', eqBg: 'A', instrument: 'lute', holySymbol: 'amulet', monkTool: 'flute', tools: classId === 'bard' ? ['lute', 'flute', 'drum'] : classId === 'monk' ? ['flute'] : [],
    feat: { cantrips: ['light', 'mage-hand'], spell: 'magic-missile', ability: 'int' }, languages: ['elvish', 'dwarvish'],
    options: classId === 'cleric' ? { 'divine-order': 'protector' } : classId === 'druid' ? { 'primal-order': 'warden' } : {}, fightingStyle: classId === 'fighter' ? 'defense' : '',
    cantrips: sc ? sc.recommended.cantrips.slice(0, co.class.cantrips) : [], spells: sc ? (sc.spellbook ? sc.recommended.spells.slice(0, co.class.prepared) : sc.recommended.spells) : [],
    spellbook: sc?.spellbook ? sc.recommended.spells : [],
    // N3 : roublard, Expertise dans deux compétences maîtrisées et une langue au choix
    ...(classId === 'rogue' ? { expertise: co.class.skills.from.filter((x) => !['arcana', 'history', 'perception'].includes(x)).slice(0, 2), classLanguages: ['draconic'] } : {}), ...over,
  };
  if (classId === 'druid') st.cantrips = [...st.cantrips];
  return st;
}

test('création guidée : étapes, choix → validateCreation, Initié à la magie, erreurs rangées par étape', () => {
  assert.deepEqual(creationSteps({ classId: 'fighter', background: 'criminal' }), ['species', 'background', 'class', 'abilities', 'equipment', 'finish']);
  assert.deepEqual(creationSteps({ classId: 'fighter', background: 'sage' }), ['species', 'background', 'class', 'abilities', 'equipment', 'spells', 'finish'], 'Initié à la magie du Sage');
  assert.ok(creationSteps({ classId: 'wizard', background: 'soldier' }).includes('spells'));
  assert.deepEqual(needsMagicInitiate({ background: 'acolyte', species: 'human', origin: { versatileFeat: 'magic-initiate' }, versatile: { list: 'druid' } }), [{ where: 'background', list: 'cleric' }, { where: 'versatile', list: 'druid' }]);
  for (const cls of [...CASTER_CLASSES, 'fighter', 'barbarian', 'monk', 'rogue']) {
    const ch = choicesFromState(stateFor(cls));
    const v = validateCreation(ch, { spells: SPELLS });
    assert.ok(v.ok, `${cls} : ${v.errors.map((e) => e.code).join(', ')}`);
  }
  const bad = validateCreation(choicesFromState(stateFor('wizard', { name: '', skills: [], spellbook: ['sleep'], bonus: { int: 3 } })), { spells: SPELLS });
  const steps = Object.fromEntries(bad.errors.map((e) => [e.code, stepOfError(e)]));
  assert.equal(steps['name-missing'], 'finish');
  assert.equal(steps['class-skills'], 'class');
  assert.equal(steps['background-bonus'], 'abilities');
  assert.equal(steps['spellbook-count'], 'spells');
  assert.equal(stepOfError({ code: 'equipment-holy-symbol' }), 'equipment');
  assert.equal(stepOfError({ code: 'species-lineage' }), 'species');
  assert.equal(stepOfError({ code: 'magic-initiate-spells' }), 'spells');
  // historique hors SRD : nom saisi gardé tel quel
  assert.equal(choicesFromState({ background: '__custom', customBackground: ' Artisan de guilde ' }).background, 'Artisan de guilde');
});

test('création guidée : achat de points, tableau standard sans doublon, tirage 4d6', () => {
  const pb = pointBuyState(startBase('pointbuy'));
  assert.equal(pb.left, 27); assert.ok(pb.can.str.up && !pb.can.str.down);
  const full = pointBuyState({ str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 });
  assert.equal(full.left, 0); assert.equal(full.can.int.up, false, 'plus de points');
  const almost = pointBuyState({ str: 15, dex: 15, con: 14, int: 8, wis: 8, cha: 8 });
  assert.equal(almost.left, 2); assert.equal(almost.can.con.up, true, '14 → 15 coûte 2 points, il en reste 2');
  assert.equal(pointBuyState({ str: 15, dex: 15, con: 14, int: 9, wis: 8, cha: 8 }).can.con.up, false, 'plus qu’un point');
  const st = assignStandard({ str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }, 'cha', 15);
  assert.deepEqual(st, { str: 8, dex: 14, con: 13, int: 12, wis: 10, cha: 15 }, 'échange');
  const seq = [6, 1, 3, 5, 2, 2, 2, 2];
  let i = 0;
  const r = roll4d6(() => seq[i++]);
  assert.deepEqual(r, { value: 14, dice: [6, 1, 3, 5] });
  // tirage réparti comme le tableau standard conseillé pour la classe ; un échange garde les six résultats
  const rolls = [9, 17, 12, 12, 14, 7];
  const barb = arrangeLike(rolls, STANDARD_ARRAY_BY_CLASS.barbarian);
  assert.deepEqual(Object.values(barb).sort((a, b) => a - b), [...rolls].sort((a, b) => a - b));
  assert.equal(barb.str, 17, 'barbare : la plus haute en Force');
  const wiz = arrangeLike(rolls, STANDARD_ARRAY_BY_CLASS.wizard);
  assert.equal(wiz.int, 17, 'magicien : la plus haute en Intelligence');
  assert.deepEqual(arrangeLike([10, 10, 10, 10, 10, 10], {}), { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 });
  const sw = assignStandard(barb, 'cha', 17);
  assert.equal(sw.cha, 17); assert.equal(sw.str, barb.cha, 'échange avec un tirage');
  assert.deepEqual(Object.values(sw).sort((a, b) => a - b), [...rolls].sort((a, b) => a - b));
});

test('création guidée : équipement de départ en objets v2 équipés, sans attaque en double, sorts toujours préparés inscrits', () => {
  for (const cls of [...CASTER_CLASSES, 'fighter', 'barbarian', 'monk', 'rogue']) {
    const { sheet } = finalSheet(choicesFromState(stateFor(cls)), { spells: SPELLS, equipment: EQUIP, lang: 'fr' });
    const d = derive(sheet);
    const names = d.attacks.map((a) => a.nameEn || a.name);
    assert.equal(new Set(names).size, names.length, `${cls} : attaques en double (${names})`);
    assert.equal((sheet.weapons || []).length, 0, `${cls} : pas de lignes d'attaque 1.x`);
    for (const it of sheet.inventory.filter((x) => x.cat === 'weapon')) assert.ok(it.weapon && it.equipped, `${cls} : ${it.nameEn} arme équipée`);
    for (const it of sheet.inventory.filter((x) => x.cat === 'armor')) assert.ok(it.armor && it.equipped, `${cls} : ${it.nameEn} armure équipée`);
    assert.ok(sheet.inventory.every((x) => x.weight === undefined || x.weight >= 0));
    assert.ok(d.carry.weight > 0, `${cls} : poids porté`);
  }
  // guerrier : cotte de mailles + Défense = CA 17 (16 + 1), comme la fiche 1.x l'aurait calculée
  const f = finalSheet(choicesFromState(stateFor('fighter')), { spells: SPELLS, equipment: EQUIP }).sheet;
  assert.equal(derive(f).ac, 17);
  assert.equal(f.armor, null);
  assert.equal(f.inventory.find((x) => x.nameEn === 'Arrows')?.weight, undefined, 'option A sans flèches');
  const r = finalSheet(choicesFromState(stateFor('ranger')), { spells: SPELLS, equipment: EQUIP }).sheet;
  assert.equal(r.inventory.find((x) => x.nameEn === 'Arrows').weight, 0.05, '20 flèches pour 1 lb');
  // druide : Speak with Animals toujours préparé, inscrit à la création ; clerc Protecteur : maîtrises du build
  const dr = finalSheet(choicesFromState(stateFor('druid')), { spells: SPELLS, equipment: EQUIP }).sheet;
  assert.ok(normSpells(dr.spells).some((s) => s.id === 'speak-with-animals' && s.always && s.classId === 'druid'));
  // compétences longues du SRD bien gardées sur la fiche (Dressage, Escamotage)
  const rg = finalSheet(choicesFromState(stateFor('ranger', { skills: ['animal-handling', 'stealth', 'survival'] })), { spells: SPELLS, equipment: EQUIP }).sheet;
  assert.equal(derive(rg).skills.animal.prof, 1);
});

test('création guidée : équipStartingGear seul (fiche 1.x avec armure et bouclier)', () => {
  const s = { inventory: [{ name: 'Bouclier', nameEn: 'Shield', cat: 'armor', qty: 1 }, { name: 'Dague', nameEn: 'Dagger', cat: 'weapon', qty: 2 }, { name: 'Corde', nameEn: 'Rope', cat: 'gear', qty: 1 }], armor: { id: 'leather' }, shield: 2, weapons: [{ name: 'Dague', nameEn: 'Dagger' }] };
  equipStartingGear(s, EQUIP);
  assert.equal(s.shield, 0); assert.deepEqual(s.armor, { id: 'leather' }, 'pas d’armure dans le sac : armure 1.x gardée');
  assert.equal(s.weapons.length, 0, 'ligne d’attaque remplacée par l’arme équipée');
  assert.equal(s.inventory[1].weapon.srd, 'dagger');
  assert.equal(s.inventory[2].weight, 5);
});

test('montée de niveau : PV (B-08, B-09), arguments de advance, sorts, choix obligatoires', () => {
  assert.equal(hpChoiceError('fixed', '', 6), null);
  assert.deepEqual(hpChoiceError('roll', '7', 6), { key: 'g2.lvl.err.rollRange', vars: { die: 6 } });
  assert.deepEqual(hpChoiceError('roll', '', 6), { key: 'g2.lvl.err.rollEmpty', vars: { die: 6 } });
  assert.deepEqual(hpChoiceError('manual', '2.5', 6), { key: 'g2.lvl.err.integer', vars: {} });
  assert.equal(hpChoiceError('roll', '6', 6), null);
  assert.deepEqual(asiFromChoice('one', 'str'), { str: 2 });
  assert.deepEqual(asiFromChoice('two', 'str', 'dex'), { str: 1, dex: 1 });
  assert.equal(asiFromChoice('two', 'str', 'str'), null);
  // B-08 : nain druide 4 → PV fixes annoncés = PV gagnés
  const saz = newSheet({ classes: [{ id: 'druid', level: 4 }], species: 'dwarf', abilities: { con: 14 } });
  const o = levelUpOptions(saz, 'druid');
  const r = advanceArgs({ classId: 'druid', method: 'fixed' }, { die: 8 });
  const res = apply(saz, 'advance', r.args);
  assert.equal(res.data.gain, o.hp.fixed);
  assert.equal(o.hp.fixed, 5 + 2 + 1);
  // erreur de saisie : pas d'arguments
  assert.ok(advanceArgs({ classId: 'wizard', method: 'roll', roll: '9' }, { die: 6 }).error);
  // magicien 3 → 4 : amélioration +2 Int, sort mineur, deux sorts au grimoire dont un préparé
  const w = newSheet({ classes: [{ id: 'wizard', level: 3 }], abilities: { int: 16, con: 12 } });
  w.spells = [spellEntry(LIB.get('magic-missile'), { classId: 'wizard', book: true, prepared: true })];
  const st = { classId: 'wizard', method: 'fixed', feat: 'asi', asiMode: 'one', asiA: 'int', cantrips: ['light'], spellbook: ['sleep', 'shield'], prepare: [], note: 'Rien' };
  const a = withSpellRecords(advanceArgs(st, { die: 6 }).args, SPELLS, 'wizard');
  assert.equal(a.feat, 'ability-score-improvement'); assert.deepEqual(a.asi, { int: 2 });
  assert.deepEqual(a.spells.add.map((x) => [x.spell.id, !!x.book, !!x.prepared]), [['light', false, false], ['sleep', true, false], ['shield', true, false]]);
  const out = apply(w, 'advance', a);
  assert.equal(out.sheet.abilities.int, 18);
  assert.equal(out.sheet.level, 4);
  assert.deepEqual(normSpells(out.sheet.spells).filter((x) => x.book).map((x) => x.id).sort(), ['magic-missile', 'shield', 'sleep']);
  assert.ok(out.data.recap.changes.some((c) => c.key === 'abilities.int' && c.before === 16 && c.after === 18));
  // B-22 : « Sauvegarde d’Intelligence »
  assert.ok(out.data.recap.changes.some((c) => c.fr === 'Sauvegarde d’Intelligence'));
  // espace réservé : pas de don fantôme
  assert.equal(advanceArgs({ classId: 'fighter', method: 'fixed', feat: '__pick' }).args.feat, undefined);
  // remplacement d'un sort (barde)
  const rep = advanceArgs({ classId: 'bard', method: 'fixed', replaceFrom: 'charm-person', replaceTo: 'sleep' });
  assert.deepEqual(rep.args.spells, { add: [{ id: 'sleep', prepared: true }], remove: ['charm-person'] });
  // choix obligatoires
  const f3 = newSheet({ classes: [{ id: 'fighter', level: 3 }] });
  const fo = levelUpOptions(f3, 'fighter');
  // guerrier 4 : une botte d'arme de plus (Weapon Mastery 3 → 4, choix proposé : R2)
  assert.deepEqual(choicesErrors({}, fo).map((e) => e.key), ['g2.lvl.err.feat', 'g2.lvl.err.masteries']);
  assert.deepEqual(choicesErrors({ feat: 'asi', asiMode: 'two', asiA: 'str', masteries: ['longsword'] }, fo).map((e) => e.key), ['g2.lvl.err.asi']);
  assert.deepEqual(choicesErrors({ feat: 'later', masteries: ['longsword'] }, fo), []);
  const b1 = newSheet({ classes: [{ id: 'bard', level: 1 }] });
  assert.deepEqual(choicesErrors({ expertise: ['performance'] }, levelUpOptions(b1, 'bard')).map((e) => e.key), ['g2.lvl.err.expertise']);
});

test('montée de niveau : amélioration reportée (« plus tard ») comptée puis rattrapée par featTake', () => {
  let s = newSheet({ classes: [{ id: 'fighter', level: 3 }], abilities: { str: 15 } });
  s = apply(s, 'advance', advanceArgs({ classId: 'fighter', method: 'fixed', feat: 'later' }).args).sheet;
  assert.equal(pendingFeats(s), 1);
  s = apply(s, 'featTake', { feat: 'ability-score-improvement', asi: { str: 2 } }).sheet;
  assert.equal(pendingFeats(s), 0);
  assert.equal(s.abilities.str, 17);
  let t = newSheet({ classes: [{ id: 'fighter', level: 3 }] });
  t = apply(t, 'advance', advanceArgs({ classId: 'fighter', method: 'fixed', feat: 'asi', asiMode: 'two', asiA: 'str', asiB: 'con' }).args).sheet;
  assert.equal(pendingFeats(t), 0);
  assert.equal(pendingFeats(newSheet({ classes: [{ id: 'fighter', level: 8 }] })), 0, 'fiche saisie librement : rien à rattraper');
});

test('compétences : libellés des identifiants longs du SRD', () => {
  assert.deepEqual(skillTerm('animal-handling'), { en: 'Animal Handling', fr: 'Dressage' });
  assert.deepEqual(skillTerm('sleight-of-hand'), { en: 'Sleight of Hand', fr: 'Escamotage' });
  assert.deepEqual(skillTerm('stealth'), { en: 'Stealth', fr: 'Discrétion' });
});

/* Fiches des versions de règles de 2014 (2.10, chantier T4) : couche d'adaptation shared/rules/classic.js (lecture des
   classes, espèces, historiques et dons de chaque version), création guidée (classic-creation.js), montée de niveau
   (action advance d'une fiche classique), calculs de la fiche (derive) et règles de 2014 qui diffèrent (épuisement,
   repos long). Les fiches 2024 ne changent pas : leurs tests restent ceux de creation/progression/character. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';
import { isClassic, hasEngine } from '../../shared/rulesets.js';

const read = (r, f) => JSON.parse(fs.readFileSync(new URL(`../../web/data/rulesets/${r}/${f}`, import.meta.url), 'utf8'));
const LOAD = {};
const load = (r) => {
  if (!LOAD[r]) { const spells = read(r, 'srd-sorts.json'); LOAD[r] = { cat: R.classicCatalog(read(r, 'srd-classes.json'), { ruleset: r, spells }), spells }; }
  return LOAD[r];
};
const cls = (r, base) => load(r).cat.classes.find((c) => c.base === base);
const AT = '2026-12-07T20:00:00.000Z';
const ap = (s, a, args, ref, lang = 'fr') => R.apply(s, a, args, { lang, now: AT, ...(ref ? { ref } : {}) });
const spellIds = (r, list, lvl, n, skip = []) => load(r).spells.filter((s) => s.lvl === lvl && (list === '*' || s.cls?.includes(list)) && !skip.includes(s.id)).slice(0, n).map((s) => s.id);

// personnages de référence (choix tels que les envoie la création guidée)
const wizard51 = () => {
  const book = spellIds('srd51', 'Wizard', 1, 6);
  return { name: 'Elwin', classId: 'srd51/wizard', species: 'srd51/high-elf', background: 'srd51/acolyte', abilities: { method: 'standard', base: { str: 8, dex: 13, con: 14, int: 15, wis: 12, cha: 10 } },
    increases: { species: { dex: 2, int: 1 } }, skills: { class: ['arcana', 'history'], background: [], species: [] }, tools: { class: [], background: [] }, languages: ['Draconic', 'Dwarvish'],
    equipment: { lines: [0, 0, 0] }, cantrips: spellIds('srd51', 'Wizard', 0, 3), spellbook: book, spells: book.slice(0, 4) };
};
const mechanist = () => ({ name: 'Brask', classId: 'bfrd/mechanist', species: 'bfrd/hill-dwarf', background: 'bfrd/acolyte', abilities: { method: 'pointbuy', base: { str: 10, dex: 14, con: 14, int: 15, wis: 10, cha: 8 } },
  increases: { species: { con: 2, wis: 1 } }, skills: { class: ['arcana', 'investigation'], background: [], species: [] }, tools: { class: ['smiths-tools', 'thieves-tools'], background: [] },
  languages: ['Gnomish', 'Giant'], equipment: { lines: [1, 0, 0, 0] } });
const marshal = () => ({ name: 'Ilsa', classId: 'a5e/marshal', species: 'a5e/human', background: 'a5e/soldier', abilities: { method: 'standard', base: { str: 15, dex: 12, con: 14, int: 8, wis: 13, cha: 10 } },
  increases: { species: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 }, background: { str: 1, con: 1 } }, skills: { class: ['insight', 'perception'], background: ['intimidation'], species: [] },
  tools: { class: [], background: ['dice'] }, languages: ['Dwarvish', 'Orc'], equipment: { lines: [0] } });
const build = (r, ch) => R.buildClassicCharacter(load(r).cat, ch, { spells: load(r).spells, now: AT }).sheet;

test('registre : moteur classique pour SRD 5.1, A5E et BFRD ; le moteur 2024 reste celui du SRD 5.2.1', () => {
  assert.equal(isClassic('srd52'), false);
  for (const r of ['srd51', 'a5e', 'bfrd']) { assert.equal(isClassic(r), true, r); assert.equal(hasEngine(r), false, r); assert.equal(R.isClassicRuleset(r), true); }
  assert.equal(R.isClassicId('srd51/wizard'), true);
  assert.equal(R.isClassicId('wizard'), false);
});

test('catalogues : classes, espèces et historiques de chaque version (chiffres des données)', () => {
  const n = (r) => { const c = load(r).cat; return [c.classes.length, c.species.length, c.backgrounds.length, c.feats.length]; };
  // SRD 5.1 : 12 classes, 13 espèces dans les données (4 espèces parentes choisies par leur sous-espèce → 9 proposées), 1 historique
  assert.equal(read('srd51', 'srd-classes.json').species.length, 13);
  assert.deepEqual(n('srd51'), [12, 9, 1, 1]);
  // A5E : 13 classes dont le Maréchal, 27 historiques, 59 dons
  assert.deepEqual(n('a5e'), [13, 9, 27, 59]);
  assert.ok(cls('a5e', 'marshal'));
  // BFRD : 16 classes dont Mécaniste, Théurge, Avant-garde et Sorcière ; espèces et historique du SRD 5.1
  assert.deepEqual(n('bfrd').slice(0, 3), [16, 9, 1]);
  for (const id of ['mechanist', 'theurge', 'vanguard', 'witch']) assert.ok(cls('bfrd', id), id);
  for (const r of ['srd51', 'a5e', 'bfrd']) for (const c of load(r).cat.classes) {
    assert.match(c.id, new RegExp(`^${r}/`), 'identifiant qualifié');
    assert.ok(c.hd >= 6 && c.hd <= 12, `${c.id} : dé de vie`);
    assert.equal(c.saves.length, 2, `${c.id} : deux sauvegardes`);
    assert.ok(c.asi.includes(4) && c.asi.includes(19), `${c.id} : améliorations aux niveaux 4 et 19`);
    assert.ok(c.subclassLevel >= 1 && c.subclassLevel <= 3, `${c.id} : niveau de sous-classe`);
    assert.ok(Object.keys(c.subclasses).length >= 1, `${c.id} : au moins une sous-classe`);
    assert.ok(c.skills.n >= 2 && c.skills.from.length >= c.skills.n, `${c.id} : compétences au choix lues`);
  }
});

test('classes de 2014 : dés de vie, sauvegardes, niveaux d’amélioration, sous-classes', () => {
  for (const r of ['srd51', 'a5e', 'bfrd']) {
    const wz = cls(r, 'wizard');
    assert.equal(wz.hd, 6); assert.deepEqual(wz.saves, ['int', 'wis']); assert.equal(wz.ability, 'int'); assert.equal(wz.caster, 'table');
    assert.deepEqual(wz.training.armor, []);
    assert.equal(cls(r, 'barbarian').hd, 12); assert.equal(cls(r, 'fighter').hd, 10);
    assert.deepEqual(cls(r, 'fighter').training.armor, ['light', 'medium', 'heavy', 'shield']);
  }
  // 2014 : guerrier 6 et 14, roublard 10 en plus ; sous-classe au niveau 1 (clerc), 2 (magicien), 3 (guerrier)
  assert.deepEqual(cls('srd51', 'fighter').asi, [4, 6, 8, 12, 14, 16, 19]);
  assert.deepEqual(cls('srd51', 'rogue').asi, [4, 8, 10, 12, 16, 19]);
  assert.deepEqual(cls('srd51', 'wizard').asi, [4, 8, 12, 16, 19]);
  assert.equal(cls('srd51', 'cleric').subclassLevel, 1);
  assert.equal(cls('srd51', 'wizard').subclassLevel, 2);
  assert.equal(cls('srd51', 'fighter').subclassLevel, 3);
  // classes propres : Mécaniste (BFRD) et Maréchal (A5E)
  const m = cls('bfrd', 'mechanist');
  assert.equal(m.hd, 10); assert.deepEqual(m.saves, ['con', 'int']); assert.equal(m.caster, null); assert.equal(m.subclassLevel, 3);
  assert.deepEqual(m.asi, [4, 8, 12, 16, 19]);
  assert.deepEqual(m.tools.fixed, ['tinkers-tools']); assert.equal(m.tools.choose, 2);
  assert.deepEqual(m.attacks, { 5: 2 });
  const ma = cls('a5e', 'marshal');
  assert.equal(ma.hd, 10); assert.deepEqual(ma.saves, ['wis', 'con']); assert.equal(ma.caster, null);
  assert.equal(ma.equipment.gold, 200, 'or de départ lu dans le texte');
  assert.ok(ma.equipment.lines[0].packages, 'lots d’équipement');
  assert.deepEqual(Object.keys(ma.subclasses).sort(), ['gambling-general', 'swift-strategist', 'talented-tactician']);
});

test('emplacements de sorts lus dans la table : lanceur complet, demi-lanceur, magie de pacte', () => {
  for (const r of ['srd51', 'a5e', 'bfrd']) {
    const wz = cls(r, 'wizard'), pal = cls(r, 'paladin');
    assert.deepEqual(R.tableSlots(wz, 1), [2]);
    assert.deepEqual(R.tableSlots(wz, 5), [4, 3, 2]);
    assert.deepEqual(R.tableSlots(wz, 20), [4, 3, 3, 3, 3, 2, 2, 1, 1]);
    assert.deepEqual(R.tableSlots(pal, 1), [], `${r} : pas de sorts de paladin au niveau 1`);
    assert.deepEqual(R.tableSlots(pal, 2), [2]);
    assert.deepEqual(R.tableSlots(pal, 5), [4, 2]);
    assert.equal(R.tableCantrips(wz, 1), 3);
  }
  // occultiste de 2014 : magie de pacte (Spell Slots + Slot Level)
  assert.deepEqual(R.tablePact(cls('srd51', 'warlock'), 5), { count: 2, level: 3 });
  assert.deepEqual(R.tablePact(cls('srd51', 'warlock'), 11), { count: 3, level: 5 });
  // sorts connus (barde, ensorceleur) et préparés (formule : mod. + niveau, ou moitié du niveau pour le paladin)
  assert.equal(R.tableSpells(cls('srd51', 'sorcerer'), 1), 2);
  assert.equal(R.tableSpells(cls('srd51', 'cleric'), 3, { wis: 16 }), 6);
  assert.equal(R.tableSpells(cls('srd51', 'paladin'), 5, { cha: 14 }), 4);
  assert.equal(R.tableSpells(cls('srd51', 'wizard'), 1, { int: 6 }), 1, 'minimum 1');
  assert.deepEqual(cls('srd51', 'wizard').spellbook, { start: 6, perLevel: 2 });
});

test('espèces et historiques : augmentations lues dans les traits, sinon choix ; A5E : augmentations de l’historique', () => {
  const sp = (r, id) => load(r).cat.species.find((x) => x.base === id);
  assert.deepEqual(sp('srd51', 'high-elf').asi.fixed, { dex: 2, int: 1 }, 'sous-espèce : traits de l’espèce parente + les siens');
  assert.equal(sp('srd51', 'high-elf').darkvision, 60);
  assert.deepEqual(sp('srd51', 'half-elf').asi, { fixed: { cha: 2 }, choose: { n: 2, amount: 1, exclude: ['cha'] } });
  assert.equal(sp('srd51', 'hill-dwarf').hpPerLevel, 1);
  assert.equal(sp('srd51', 'hill-dwarf').speed, 25);
  assert.equal(sp('srd51', 'lightfoot').size, 'Small');
  assert.equal(sp('srd51', 'lightfoot').luck, true);
  assert.deepEqual(R.parseAbilityIncrease('Your Strength score increases by 2, and your Charisma score increases by 1.'), { fixed: { str: 2, cha: 1 }, choose: { n: 0, amount: 1, exclude: [] } });
  assert.equal(R.parseAbilityIncrease('Nothing here.'), null);
  const aco = load('srd51').cat.backgrounds[0];
  assert.deepEqual(aco.skills.fixed, ['insight', 'religion']);
  assert.equal(aco.asi, null, 'SRD 5.1 : pas d’augmentation par l’historique');
  assert.equal(aco.languages.choose, 2);
  const soldier = load('a5e').cat.backgrounds.find((b) => b.base === 'soldier');
  assert.deepEqual(soldier.asi, { fixed: { str: 1 }, choose: { n: 1, amount: 1, exclude: ['str'] } });
  assert.deepEqual(soldier.skills, { fixed: ['athletics'], choose: 1, from: ['animal-handling', 'intimidation'] });
  // espèce sans augmentation chiffrée : choix guidé +2 / +1
  const cat = { ruleset: 'srd51', classes: [], species: [R.classicSpecies({ id: 'hb-sylph', n: 'Sylph', sz: 'Medium', spd: 30, tr: [{ n: 'Wings', d: 'You can glide.' }] }, null, { ruleset: 'srd51' })], backgrounds: [] };
  assert.deepEqual(R.classicNeeds(cat, { species: 'srd51/hb-sylph' }).asi.species, { guided: true });
});

test('création SRD 5.1 : magicien elfe — PV, sauvegardes, compétences, sorts, DD, emplacements, dés de vie, version notée', () => {
  const { cat, spells } = load('srd51');
  const v = R.validateClassicCreation(cat, wizard51(), { spells });
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  const s = build('srd51', wizard51());
  assert.equal(s.ruleset, 'srd51');
  assert.equal(s.rules.ruleset, 'srd51');
  assert.ok(s.rules.classes['srd51/wizard']);
  const d = R.derive(JSON.parse(JSON.stringify(s)));
  assert.equal(d.ruleset, 'srd51');
  assert.deepEqual(s.abilities, { str: 8, dex: 15, con: 14, int: 16, wis: 12, cha: 10 });
  assert.equal(d.hp.max, 8, 'd6 + Con +2');
  assert.equal(d.pb, 2);
  assert.equal(d.saves.int.prof, true); assert.equal(d.saves.int.bonus, 5);
  assert.equal(d.saves.wis.prof, true); assert.equal(d.saves.str.prof, false);
  for (const k of ['arcana', 'history', 'insight', 'religion', 'perception']) assert.ok(d.skills[R.sheetSkillId(k)]?.prof > 0, k);
  assert.equal(d.spellcasting[0].dc, 13); assert.equal(d.spellcasting[0].attack, 5);
  assert.deepEqual(d.slots.map((x) => x.max), [2]);
  assert.deepEqual(d.hitDice, [{ die: 'd6', max: 1, used: 0, available: 1 }]);
  assert.equal(d.ac, 12, 'sans armure : 10 + Dex');
  // équipement en objets v2 du sac, équipés ; maîtrise des armes nommées de 2014 (dague, bâton…)
  const weapon = s.inventory.find((x) => x.weapon && x.equipped);
  assert.ok(weapon && !weapon.weapon.mastery, 'arme équipée, sans botte d’arme (règle de 2024)');
  const atk = d.attacks.find((a) => a.itemId === weapon.id || a.nameEn === weapon.nameEn);
  assert.ok(atk, 'ligne d’attaque de l’arme équipée');
  assert.ok(atk.parts.some((x) => x.en === 'Proficiency' && x.value === 2), 'maîtrise lue dans le texte de la classe');
  assert.ok(!atk.masteryActive, 'pas de botte d’arme active (2024)');
  const st = R.spellStatus(s, { derived: d })[0];
  assert.deepEqual(st.cantrips, { count: 3, max: 3 });
  assert.equal(st.prepared.max, 4, 'Int +3 + niveau 1');
  assert.equal(s.spells.filter((x) => x.book).length, 6);
  assert.equal(s.build.levels[0].created, true);
  // ce que la fiche n'applique pas d'elle-même est listé « à la main » (Trance, Fey Ancestry gérée, Cantrip de l'elfe…)
  assert.ok(d.classic.manual.some((m) => m.en === 'Trance'));
  assert.ok(!d.classic.manual.some((m) => m.en === 'Fey Ancestry'), 'résistance appliquée par la fiche');
});

test('création : choix impossibles refusés (compétence hors liste, augmentation, sorts hors liste, historique 5.1 sans augmentation)', () => {
  const { cat, spells } = load('srd51');
  const codes = (ch) => R.validateClassicCreation(cat, ch, { spells }).errors.map((e) => e.code);
  assert.ok(codes({ ...wizard51(), skills: { class: ['stealth', 'arcana'] } }).includes('class-skills'));
  assert.ok(codes({ ...wizard51(), increases: { species: { str: 2, int: 1 } } }).includes('asi-fixed'));
  assert.ok(codes({ ...wizard51(), increases: { species: { dex: 2, int: 1 }, background: { wis: 1 } } }).includes('background-asi'));
  assert.ok(codes({ ...wizard51(), cantrips: [...spellIds('srd51', 'Wizard', 0, 3), spellIds('srd51', 'Wizard', 0, 4)[3]] }).includes('cantrips'));
  assert.ok(codes({ ...wizard51(), spellbook: ['cure-wounds', ...spellIds('srd51', 'Wizard', 1, 5)] }).includes('spellbook-list'));
  assert.ok(codes({ ...wizard51(), abilities: { method: 'standard', base: { str: 15, dex: 15, con: 14, int: 15, wis: 12, cha: 10 } } }).includes('standard-array'));
  assert.ok(codes({ ...wizard51(), subclass: 'school-of-evocation' }).includes('subclass-not-now'), 'magicien : tradition au niveau 2');
  assert.ok(codes({ ...wizard51(), classId: 'wizard' }).includes('class-missing'), 'classe 2024 refusée dans une version classique');
  assert.throws(() => R.buildClassicCharacter(cat, { ...wizard51(), skills: { class: ['stealth'] } }, { spells }), /compétence/);
  // clerc : domaine dès le niveau 1
  const cl = { ...wizard51(), classId: 'srd51/cleric', skills: { class: ['history', 'medicine'] }, cantrips: [], spellbook: [], spells: [] };
  assert.ok(codes(cl).includes('subclass-missing'));
  assert.ok(!codes({ ...cl, subclass: 'life-domain' }).includes('subclass-missing'));
});

test('montée de niveau SRD 5.1 : magicien 1 → 4 (tradition au niveau 2, amélioration au 4), refus des choix impossibles', () => {
  let s = build('srd51', wizard51());
  const ref = { spells: load('srd51').spells, feats: load('srd51').cat.feats, allowFeats: false };
  const o2 = R.levelUpOptions(s, 'srd51/wizard', { ref });
  assert.equal(o2.classic, true); assert.equal(o2.hp.die, 6); assert.equal(o2.hp.fixed, 6, '4 + Con +2');
  assert.ok(o2.choices.some((c) => c.kind === 'subclass'));
  assert.equal(o2.spells.spellbook, 2);
  assert.throws(() => ap(s, 'advance', { classId: 'srd51/wizard', subclass: 'champion' }, ref), /Sous-classe inconnue/);
  assert.throws(() => ap(s, 'advance', { classId: 'srd51/wizard', feat: 'ability-score-improvement', asi: { int: 2 } }, ref), /Pas d’amélioration/);
  for (const lv of [2, 3, 4]) {
    const o = R.levelUpOptions(s, 'srd51/wizard', { ref });
    const add = spellIds('srd51', 'Wizard', 1, 2, s.spells.map((x) => x.id));
    const a = { classId: 'srd51/wizard', hp: 'fixed', spells: { add } };
    if (o.choices.some((c) => c.kind === 'subclass')) a.subclass = 'school-of-evocation';
    if (o.choices.some((c) => c.kind === 'feat')) { a.feat = 'ability-score-improvement'; a.asi = { int: 2 }; }
    if (o.spells.newCantrips) a.spells.add.push(spellIds('srd51', 'Wizard', 0, 1, s.spells.map((x) => x.id))[0]);
    const r = ap(s, 'advance', a, ref);
    s = r.sheet;
    assert.equal(R.derive(s).level, lv);
  }
  const d = R.derive(s);
  assert.equal(d.hp.max, 8 + 3 * 6);
  assert.equal(s.abilities.int, 18);
  assert.equal(s.classes[0].subclass, 'school-of-evocation');
  assert.deepEqual(d.slots.map((x) => x.max), [4, 3]);
  assert.equal(d.spellcasting[0].dc, 14);
  assert.equal(R.spellStatus(s, { derived: d })[0].cantrips.max, 4);
  assert.ok(d.classic.manual.some((m) => m.en === 'Sculpt Spells'), 'aptitude de sous-classe à appliquer à la main');
  // refus : multiclassage, amélioration hors niveau, compétence non proposée, sort hors liste, PV hors du dé, don sans accord du MJ
  const err = (args) => { try { ap(s, 'advance', args, ref); return null; } catch (e) { return e.code; } };
  assert.equal(err({ classId: 'srd51/fighter' }), 'classic-multiclass');
  assert.equal(err({ classId: 'srd51/wizard', feat: 'ability-score-improvement', asi: { int: 2 } }), 'feat-not-now');
  assert.equal(err({ classId: 'srd51/wizard', skills: ['stealth'] }), 'choice-not-offered');
  assert.equal(err({ classId: 'srd51/wizard', spells: { add: ['cure-wounds'] } }), 'spell-not-on-list');
  assert.equal(err({ classId: 'srd51/wizard', hp: 40 }), 'hp-out-of-range');
  assert.equal(err({ classId: 'srd51/wizard', spells: { add: spellIds('srd51', 'Wizard', 1, 3, s.spells.map((x) => x.id)) } }), 'too-many-spells');
  assert.throws(() => ap(s, 'setField', { path: 'classes', value: [...s.classes, { id: 'srd51/fighter', level: 1 }] }), /Multiclassage/);
  assert.throws(() => ap(s, 'featTake', { feat: 'alert' }), /version de règles/);
});

test('création et montée BFRD : le Mécaniste se crée en guidé, CA, attaques, amélioration au niveau 4, aptitudes à la main', () => {
  const { cat, spells } = load('bfrd');
  assert.equal(R.validateClassicCreation(cat, mechanist(), { spells }).ok, true);
  let s = build('bfrd', mechanist());
  let d = R.derive(s);
  assert.equal(d.hp.max, 14, 'd10 + Con +3 + Ténacité naine 1');
  assert.equal(d.ac, 16, 'armure d’écailles 14 + Dex +2 (max 2)');
  assert.deepEqual(Object.entries(d.saves).filter(([, v]) => v.prof).map(([k]) => k).sort(), ['con', 'int']);
  assert.ok(s.tools.some((x) => x.id === 'tinkers-tools'));
  assert.ok(d.attacks.some((a) => /crossbow|arbalète/i.test(`${a.name} ${a.nameEn || ''}`) && a.hit === 4), 'arbalète légère : Dex +2 + maîtrise +2');
  assert.equal(d.speed, 25);
  const ref = { spells, feats: cat.feats, allowFeats: false };
  for (const lv of [2, 3, 4]) {
    const o = R.levelUpOptions(s, 'bfrd/mechanist', { ref });
    const a = { classId: 'bfrd/mechanist', hp: 'roll', roll: 6 };
    if (o.choices.some((c) => c.kind === 'subclass')) a.subclass = o.choices.find((c) => c.kind === 'subclass').options[0].id;
    if (o.choices.some((c) => c.kind === 'feat')) { a.feat = 'ability-score-improvement'; a.asi = { int: 1, con: 1 }; }
    if (lv === 2) assert.deepEqual(o.manual.map((x) => x.en), ['Augment', 'Efficient Action']);
    s = ap(s, 'advance', a, ref).sheet;
  }
  d = R.derive(s);
  assert.equal(d.level, 4);
  assert.equal(d.hp.max, 14 + 3 * (6 + 3 + 1), 'dé lancé 6 + Con +3 + Ténacité naine');
  assert.equal(s.abilities.int, 16); assert.equal(s.abilities.con, 17);
  assert.equal(s.classes[0].subclass, 'metallurgist');
  assert.deepEqual(d.hitDice, [{ die: 'd10', max: 4, used: 0, available: 4 }]);
  assert.ok(d.classic.manual.some((m) => m.en === 'Augment'));
  assert.deepEqual(d.classic.classes[0].cols, [{ n: 'Augment Effects Known', v: '3' }]);
  // niveau 5 : Multiattack lu comme une attaque supplémentaire
  s = ap(s, 'advance', { classId: 'bfrd/mechanist', hp: 'fixed' }, ref).sheet;
  assert.equal(R.derive(s).attacksPerAction, 2);
  assert.equal(R.derive(build('bfrd', mechanist())).attacksPerAction, 1);
});

test('création A5E : le Maréchal (lot d’équipement ou or), augmentations de l’historique, dons de la version si le MJ les autorise', () => {
  const { cat, spells } = load('a5e');
  const v = R.validateClassicCreation(cat, marshal(), { spells });
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  const s = build('a5e', marshal());
  assert.equal(s.abilities.str, 17, '15 + espèce 1 + historique 1');
  assert.equal(s.abilities.con, 16);
  const d = R.derive(s);
  assert.equal(d.hp.max, 13, 'd10 + Con +3');
  assert.deepEqual(Object.entries(d.saves).filter(([, x]) => x.prof).map(([k]) => k).sort(), ['con', 'wis']);
  // or à la place de l'équipement : 200 po lues dans le texte
  const g = build('a5e', { ...marshal(), equipment: { gold: true } });
  assert.equal(g.money.gp, 200);
  // l'historique A5E exige ses augmentations : sans elles, refus
  assert.ok(R.validateClassicCreation(cat, { ...marshal(), increases: { species: marshal().increases.species } }, { spells }).errors.some((e) => e.code === 'asi-fixed'));
  // montée au niveau 4 : un don de la version, seulement si le MJ les autorise
  let t = s;
  const off = { spells, feats: cat.feats, allowFeats: false }, on = { ...off, allowFeats: true };
  for (let i = 0; i < 3; i++) {
    const o = R.levelUpOptions(t, 'a5e/marshal', { ref: on });
    const a = { classId: 'a5e/marshal', hp: 'fixed' };
    if (o.choices.some((c) => c.kind === 'subclass')) a.subclass = 'swift-strategist';
    if (o.choices.some((c) => c.kind === 'feat')) {
      assert.equal(R.levelUpOptions(t, 'a5e/marshal', { ref: off }).choices.find((c) => c.kind === 'feat').feats.length, 0, 'dons éteints : seulement l’amélioration');
      assert.throws(() => ap(t, 'advance', { ...a, feat: 'athletic' }, off), /n’a pas autorisé les dons/);
      a.feat = 'athletic';
    }
    t = ap(t, 'advance', a, on).sheet;
  }
  assert.ok(t.build.classicFeats.some((f) => f.id === 'athletic'));
  assert.ok(R.derive(t).classic.manual.some((m) => m.en === 'Athletic'), 'effets du don à appliquer à la main');
});

test('fiche : la version et l’instantané voyagent avec la fiche ; une fiche 2024 n’en a pas ; refus d’un instantané incohérent', () => {
  const s = JSON.parse(JSON.stringify(build('srd51', wizard51())));
  // une autre fiche classique calculée entre-temps ne change rien
  R.derive(build('bfrd', mechanist()));
  const d = R.derive(s);
  assert.equal(d.hp.max, 8);
  assert.equal(d.classes[0].en, 'Wizard');
  assert.equal(d.classes[0].hd, 6);
  // fiche 2024 : ni version ni instantané
  const n = R.newSheet({ name: 'Tobin', classes: [{ id: 'rogue', level: 3 }], species: 'halfling' });
  assert.equal(n.ruleset, undefined); assert.equal(n.rules, undefined);
  const d2 = R.derive(n);
  assert.equal(d2.ruleset, 'srd52'); assert.equal(d2.classic, null);
  // un identifiant qualifié sans instantané n'est pas reconnu (pas de classe 2014 inventée)
  const x = R.newSheet({ name: 'X', classes: [{ id: 'srd51/wizard', level: 1 }] });
  assert.equal(R.getClass(x.classes[0]?.id)?.classic && !x.rules ? 'leak' : 'ok', 'ok');
  // instantané d'une version inconnue ou 2024 : retiré
  const y = R.newSheet({ name: 'Y', ruleset: 'srd52', rules: { ruleset: 'srd52', classes: {} }, classes: [{ id: 'wizard', level: 1 }] });
  assert.equal(y.rules, undefined);
});

test('règles de 2014 sur la fiche : épuisement par palier (désavantage, vitesse), repos long = moitié des dés de vie', () => {
  let s = build('bfrd', mechanist());
  for (let i = 0; i < 3; i++) s = ap(s, 'advance', { classId: 'bfrd/mechanist', hp: 'fixed', ...(i === 1 ? { subclass: 'metallurgist' } : {}), ...(i === 2 ? { feat: 'ability-score-improvement', asi: { int: 2 } } : {}) }, { spells: [], feats: [], allowFeats: false }).sheet;
  let r = ap(s, 'exhaustion', { value: 2 });
  assert.match(r.msgs[0].m, /règles 2014.*désavantage aux tests de caractéristique, vitesse divisée par deux/);
  let d = R.derive(r.sheet);
  assert.equal(d.d20malus, 0, 'pas de −2 par niveau en 2014');
  assert.equal(d.speed, 12, '25 ft divisés par deux (arrondi inférieur)');
  assert.equal(R.rollMods(r.sheet, { kind: 'check', ability: 'str' }).dis, true);
  assert.equal(R.rollMods(r.sheet, { kind: 'save', ability: 'con' }).dis, false);
  r = ap(r.sheet, 'exhaustion', { value: 3 });
  assert.equal(R.rollMods(r.sheet, { kind: 'save', ability: 'con' }).dis, true);
  r = ap(r.sheet, 'exhaustion', { value: 5 });
  assert.equal(R.derive(r.sheet).speed, 0);
  // repos long : 4 dés de vie dépensés → 2 récupérés ; épuisement −1
  let t = ap(ap(s, 'exhaustion', { value: 1 }).sheet, 'spendHitDice', { count: 4 }, null).sheet;
  assert.equal(R.derive(t).hitDice[0].available, 0);
  t = ap(t, 'longRest', {}).sheet;
  assert.equal(R.derive(t).hitDice[0].available, 2);
  assert.equal(t.exhaustion, 0);
  // fiche 2024 : inchangé (tous les dés de vie, −2 par niveau)
  let w = R.newSheet({ name: 'W', classes: [{ id: 'fighter', level: 4 }], species: 'human' });
  w = ap(w, 'exhaustion', { value: 2 }).sheet;
  assert.equal(R.derive(w).d20malus, 4);
});

// ------------------------------------------------------------ revue 2.10 (règles et données)
const fighter51 = (over = {}) => ({ name: 'Bram', classId: 'srd51/fighter', species: 'srd51/human', background: 'srd51/acolyte', abilities: { method: 'standard', base: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 } },
  increases: { species: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 } }, skills: { class: ['athletics', 'perception'], background: [], species: [] }, tools: { class: [], background: [] },
  languages: ['Dwarvish', 'Elvish'], equipment: { lines: [0, 0, 0, 0] }, ...over });
const atLevel = (s, id, level) => ap(s, 'setField', { path: 'classes', value: [{ id, level }] }).sheet;

test('revue 2.10 : attaques et ressources de 2014 lues avec leurs paliers (guerrier 20, Fougue, Inflexible, Conduit divin, Forme sauvage, Imposition des mains)', () => {
  const f = cls('srd51', 'fighter');
  assert.deepEqual(f.attacks, { 5: 2, 11: 3, 20: 4 }, '« three when you reach 11th level … and to four when you reach 20th level »');
  const res = (c, id) => c.resources.find((r) => r.id === id);
  assert.deepEqual(res(f, 'c-action-surge').max, { 2: 1, 17: 2 });
  assert.deepEqual(res(f, 'c-indomitable').max, { 9: 1, 13: 2, 17: 3 });
  assert.equal(res(f, 'c-indomitable').rec, 'long');
  assert.deepEqual(res(cls('srd51', 'cleric'), 'c-channel-divinity').max, { 2: 1, 6: 2, 18: 3 });
  assert.equal(res(cls('srd51', 'cleric'), 'c-channel-divinity').rec, 'short');
  assert.deepEqual(res(cls('srd51', 'druid'), 'c-wild-shape').max, { 2: 2 });
  assert.deepEqual(res(cls('srd51', 'paladin'), 'c-lay-on-hands'), { id: 'c-lay-on-hands', en: 'Lay on Hands', fr: res(cls('srd51', 'paladin'), 'c-lay-on-hands').fr, max: { per: 5 }, rec: 'long', from: 1, pool: true });
  // Inspiration bardique : repos long, puis repos court dès le niveau 5 (Font of Inspiration ; Greater Hex de la Sorcière BFRD)
  assert.deepEqual(res(cls('srd51', 'bard'), 'c-bardic-inspiration').rec, { 1: 'long', 5: 'short' });
  assert.deepEqual(res(cls('bfrd', 'bard'), 'c-bardic-inspiration').rec, { 1: 'long', 5: 'short' });
  assert.deepEqual(res(cls('bfrd', 'witch'), 'c-hex').rec, { 1: 'long', 5: 'short' });
  assert.deepEqual(cls('bfrd', 'fighter').attacks, { 5: 2, 9: 3, 17: 4 });
  // sur la fiche
  const s = R.buildClassicCharacter(load('srd51').cat, fighter51(), { spells: load('srd51').spells, now: AT }).sheet;
  assert.equal(R.derive(atLevel(s, 'srd51/fighter', 19)).attacksPerAction, 3);
  const d20 = R.derive(atLevel(s, 'srd51/fighter', 20));
  assert.equal(d20.attacksPerAction, 4);
  const r = Object.fromEntries(d20.resources.map((x) => [x.id, x]));
  assert.equal(r['c-action-surge'].max, 2);
  assert.equal(r['c-indomitable'].max, 3);
  assert.ok(!d20.classic.manual.some((m) => m.en === 'Indomitable'), 'Inflexible : compté par la fiche');
});

test('revue 2.10 : pas de règle 2024 sur une fiche de 2014 (arme lourde, bouclier sans maîtrise, lutte, jets contre la mort, repos long)', () => {
  const { cat, spells } = load('srd51');
  const mk = (over) => R.buildClassicCharacter(cat, fighter51(over), { spells, now: AT }).sheet;
  const greatsword = { name: 'Épée à deux mains', nameEn: 'Greatsword', cat: 'weapon', qty: 1, equipped: true, weapon: { srd: 'greatsword', die: '2d6', dmgType: 'slashing', props: ['heavy', 'two-handed'], category: 'martial', kind: 'melee' } };
  // Heavy : en 2014, désavantage pour une créature Petite seulement (pas sous 13 de Force)
  const weak = { ...mk({ abilities: { method: 'standard', base: { str: 8, dex: 15, con: 14, int: 13, wis: 12, cha: 10 } } }), inventory: [greatsword] };
  assert.equal(R.derive(weak).attacks.find((a) => a.nameEn === 'Greatsword').heavyDis, false, 'humain Force 9 : pas de désavantage en 2014');
  const small = { ...mk({ species: 'srd51/lightfoot', increases: { species: { dex: 2, cha: 1 } } }), inventory: [greatsword] };
  assert.equal(R.derive(small).attacks.find((a) => a.nameEn === 'Greatsword').heavyDis, true, 'halfelin : désavantage');
  const w24 = R.newSheet({ name: 'W', classes: [{ id: 'fighter', level: 1 }], species: 'human', abilities: { str: 9 }, inventory: [greatsword] });
  assert.equal(R.derive(w24).attacks.find((a) => a.nameEn === 'Greatsword').heavyDis, true, '2024 : Force sous 13');
  // bouclier sans maîtrise : en 2014 il protège (désavantage, pas de sorts) ; en 2024, pas de CA
  const shield = { name: 'Bouclier', nameEn: 'Shield', cat: 'armor', qty: 1, equipped: true, armor: { srd: 'shield', type: 'shield', base: 2 } };
  const wz = { ...build('srd51', wizard51()), inventory: [shield] };
  const dw = R.derive(wz);
  assert.equal(dw.ac, 10 + 2 + 2, 'Dex +2 et bouclier +2');
  assert.ok(dw.warnings.some((x) => x.code === 'shield-untrained'));
  assert.equal(dw.armor.trained, false);
  assert.equal(R.rollMods(wz, { kind: 'save', ability: 'dex' }).dis, true);
  const wz24 = R.newSheet({ name: 'W', classes: [{ id: 'wizard', level: 1 }], abilities: { dex: 14 }, inventory: [shield] });
  assert.equal(R.derive(wz24).ac, 12, '2024 : le bouclier sans formation ne donne rien');
  // lutte : test en opposition en 2014 (pas de DD sur la fiche), DD 8 + For + maîtrise en 2024
  assert.equal(R.derive(mk()).grapple, null);
  assert.equal(R.derive(w24).grapple.dc, 8 - 1 + 2);
  // épuisement 3 (2014) : désavantage aussi au jet contre la mort, qui est une sauvegarde
  let down = ap(mk(), 'exhaustion', { value: 3 }).sheet;
  down = ap(down, 'setHp', { value: 0 }).sheet;
  assert.equal(R.derive(down).deathSave.dis, true);
  assert.equal(ap(down, 'deathSave', { given: [15, 4] }).sheet.deathSaves.failure, 1, 'désavantage : le plus petit des deux d20');
  // repos long : le message dit « la moitié des dés de vie »
  assert.match(ap(mk(), 'longRest', {}).d, /moitié des dés de vie/);
  assert.match(ap(mk(), 'longRest', {}, null, 'en').d, /half your Hit Dice/);
});

test('revue 2.10 : prérequis de niveau d’un don de la version (A5E « 8th level or higher ») vérifiés à la montée de niveau', () => {
  const { cat, spells } = load('a5e');
  const deadeye = cat.feats.find((f) => f.id === 'deadeye');
  assert.equal(deadeye.level, 8);
  assert.equal(R.featLevel('Proficiency with Survival, 8th level or higher'), 8);
  assert.equal(R.featLevel('Strength 13 or higher'), 0);
  let t = build('a5e', marshal());
  const on = { spells, feats: cat.feats, allowFeats: true };
  for (let i = 0; i < 2; i++) t = ap(t, 'advance', { classId: 'a5e/marshal', hp: 'fixed', ...(i === 1 ? { subclass: 'swift-strategist' } : {}) }, on).sheet;
  const fc = R.levelUpOptions(t, 'a5e/marshal', { ref: on }).choices.find((c) => c.kind === 'feat');
  assert.equal(fc.feats.find((f) => f.id === 'deadeye').level, 8, 'le niveau requis voyage jusqu’au client');
  assert.throws(() => ap(t, 'advance', { classId: 'a5e/marshal', hp: 'fixed', feat: 'deadeye' }, on), (e) => e.code === 'feat-level');
  assert.ok(ap(t, 'advance', { classId: 'a5e/marshal', hp: 'fixed', feat: 'athletic' }, on).sheet.build.classicFeats.some((f) => f.id === 'athletic'));
});

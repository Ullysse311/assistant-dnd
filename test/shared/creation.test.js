/* Création de personnage (shared/rules/creation.js et species.js) : caractéristiques (tableau standard, achat de points),
   historiques du SRD, compétences de classe, équipement de départ, sorts de départ, dons d'origine, espèces. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';

const LIB = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-sorts.json', import.meta.url), 'utf8'));
const EQ = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-equipement.json', import.meta.url), 'utf8'));
const STD = (o) => ({ method: 'standard', base: o });

const fighter = () => ({
  name: 'Gorm', species: 'dwarf', background: 'soldier', backgroundBonus: { str: 2, con: 1 }, backgroundTool: 'dice', classId: 'fighter',
  skills: ['perception', 'survival'], abilities: STD(R.STANDARD_ARRAY_BY_CLASS.fighter), equipment: { class: 'A', background: 'A' }, fightingStyle: 'defense', languages: ['dwarvish', 'giant'],
});
const wizard = () => ({
  name: 'Ysolde', species: 'elf', origin: { lineage: 'high-elf', spellAbility: 'int', keenSenses: 'perception' }, background: 'sage', backgroundBonus: { int: 2, con: 1 },
  classId: 'wizard', skills: ['investigation', 'medicine'], abilities: STD(R.STANDARD_ARRAY_BY_CLASS.wizard), equipment: { class: 'A', background: 'A' },
  cantrips: ['light', 'mage-hand', 'ray-of-frost'], spellbook: ['detect-magic', 'feather-fall', 'mage-armor', 'magic-missile', 'sleep', 'thunderwave'], spells: ['mage-armor', 'magic-missile', 'sleep', 'thunderwave'],
  feat: { cantrips: ['fire-bolt', 'minor-illusion'], spell: 'shield', ability: 'int' }, languages: ['elvish', 'draconic'],
});

test('caractéristiques : tableau standard, achat de points (27), augmentations d’historique', () => {
  assert.deepEqual([...R.STANDARD_ARRAY], [15, 14, 13, 12, 10, 8]);
  assert.equal(R.pointBuyCost({ str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 }), 27);
  assert.equal(R.pointBuyCost({ str: 14, dex: 8, con: 8, int: 8, wis: 8, cha: 8 }), 7, 'SRD : « a score of 14 costs 7 »');
  assert.equal(R.pointBuyCost({ str: 16, dex: 8, con: 8, int: 8, wis: 8, cha: 8 }), null);
  for (const [cls, a] of Object.entries(R.STANDARD_ARRAY_BY_CLASS)) assert.deepEqual(Object.values(a).sort((x, y) => y - x), [15, 14, 13, 12, 10, 8], cls);
  const bg = R.BACKGROUNDS.sage;
  assert.ok(R.checkBackgroundBonus(bg, { int: 2, wis: 1 }));
  assert.ok(R.checkBackgroundBonus(bg, { con: 1, int: 1, wis: 1 }));
  assert.ok(!R.checkBackgroundBonus(bg, { int: 2, cha: 1 }), 'Charisme pas dans la liste du Sage');
  assert.ok(!R.checkBackgroundBonus(bg, { int: 3 }));
  assert.ok(!R.checkBackgroundBonus(bg, { int: 2, wis: 2 }));
  const v = R.validateCreation({ ...fighter(), abilities: { method: 'pointbuy', base: { str: 15, dex: 15, con: 15, int: 10, wis: 8, cha: 8 } } });
  assert.ok(v.errors.some((e) => e.code === 'point-buy-budget'), JSON.stringify(v.errors));
  const v2 = R.validateCreation({ ...fighter(), abilities: { method: 'standard', base: { str: 15, dex: 15, con: 13, int: 12, wis: 10, cha: 8 } } });
  assert.ok(v2.errors.some((e) => e.code === 'standard-array'));
  const v3 = R.validateCreation({ ...fighter(), abilities: { method: 'pointbuy', base: { str: 13, dex: 13, con: 13, int: 8, wis: 8, cha: 8 } } });
  assert.ok(v3.ok && v3.warnings.some((w) => w.code === 'point-buy-left'));
});

test('options de création : ce qu’il faut choisir pour une classe, un historique, une espèce', () => {
  const o = R.creationOptions('rogue', 'criminal', 'tiefling');
  assert.equal(o.class.skills.n, 4);
  assert.deepEqual(o.class.tools, { fixed: ['thieves-tools'] });
  assert.deepEqual(o.class.equipment, ['A', 'B']);
  assert.deepEqual(o.background.skills, ['sleight-of-hand', 'stealth']);
  assert.equal(o.background.feat, 'alert');
  assert.deepEqual(o.species.sizes, ['Medium', 'Small']);
  assert.deepEqual(o.species.choices.legacy.map((x) => x.id), ['abyssal', 'chthonic', 'infernal']);
  const w = R.creationOptions('wizard');
  assert.deepEqual([w.class.cantrips, w.class.prepared, w.class.spellbook], [3, 4, 6]);
  assert.deepEqual(w.class.recommended.cantrips, ['light', 'mage-hand', 'ray-of-frost'], 'recommandés par le SRD (aide, pas une règle)');
  assert.equal(R.creationOptions('fighter').class.recommendedFightingStyle, 'defense');
  assert.equal(R.creationOptions('bard').class.skills.from.length, 18, 'barde : trois compétences au choix');
});

test('guerrier nain soldat : PV, CA (cotte de mailles + Défense), compétences, outils, équipement, argent', () => {
  const v = R.validateCreation(fighter());
  assert.ok(v.ok, JSON.stringify(v.errors));
  const { sheet } = R.buildCharacter(fighter(), { spells: LIB });
  const d = R.derive(sheet);
  assert.equal(sheet.abilities.str, 17); assert.equal(sheet.abilities.con, 14);
  assert.equal(d.hp.max, 10 + 2 + 1, 'd10 + Con + Ténacité naine');
  assert.equal(d.ac, 16 + 1, 'Chain Mail 16 + style Défense');
  assert.deepEqual(Object.keys(sheet.skills).sort(), ['athletics', 'intimidation', 'perception', 'survival']);
  assert.deepEqual(sheet.feats.sort(), ['defense', 'savage-attacker']);
  assert.deepEqual(sheet.tools.map((t) => t.id), ['dice']);
  assert.deepEqual(sheet.languages, ['Common', 'Dwarvish', 'Giant']);
  assert.equal(sheet.money.gp, 4 + 14);
  assert.equal(sheet.vision, 'Darkvision 120 ft.');
  const inv = Object.fromEntries(sheet.inventory.map((i) => [i.nameEn, i.qty]));
  assert.equal(inv.Javelin, 8); assert.equal(inv.Rations, 10); assert.equal(inv.Torch, 10); assert.equal(inv.Arrows, 20); assert.equal(inv["Healer's Kit"], 10);
  assert.ok(d.attacks.some((a) => a.en === 'Greatsword' && a.dmg === '2d6+3'));
  assert.ok(d.attacks.some((a) => a.en === 'Shortbow'), 'arc court du Soldat');
  assert.equal(sheet.build.origin.background, 'soldier');
  assert.deepEqual(sheet.build.proficiencies.armor, ['light', 'medium', 'heavy', 'shield']);
  assert.equal(sheet.build.levels[0].level, 1);
  // option B : 155 po
  const b = R.buildCharacter({ ...fighter(), equipment: { class: 'C', background: 'B' } }).sheet;
  assert.deepEqual([b.money.gp, b.inventory.length, b.armor], [155 + 50, 0, null]);
});

test('magicienne haut-elfe sage : sorts mineurs, grimoire, sorts préparés, Initié à la magie, sorts d’espèce', () => {
  const v = R.validateCreation(wizard(), { spells: LIB });
  assert.ok(v.ok, JSON.stringify(v.errors));
  const { sheet } = R.buildCharacter(wizard(), { spells: LIB });
  const st = R.spellStatus(sheet, { derived: R.derive(sheet) })[0];
  assert.deepEqual([st.cantrips, st.prepared, st.spellbook], [{ count: 3, max: 3 }, { count: 4, max: 4 }, { count: 6, min: 6 }]);
  assert.equal(st.dc, 8 + 3 + 2);
  const shield = R.findSpell(sheet, 'shield');
  assert.ok(shield.always && shield.free === 'magic-initiate-shield' && shield.ability === 'int' && !shield.classId);
  assert.equal(sheet.resources['magic-initiate-shield'].max, 1);
  assert.ok(R.findSpell(sheet, 'prestidigitation')?.always, 'Haut-elfe : Prestidigitation');
  assert.ok(R.findSpell(sheet, 'fire-bolt')?.always);
  const r = R.apply(sheet, 'cast', { id: 'shield', free: true });
  assert.equal(r.data.how, 'free');
  // erreurs : sort hors liste, mauvais nombre, préparé hors grimoire
  const bad = R.validateCreation({ ...wizard(), cantrips: ['light', 'mage-hand', 'sacred-flame'], spells: ['mage-armor', 'magic-missile', 'sleep', 'shield'] }, { spells: LIB });
  assert.deepEqual([...new Set(bad.errors.map((e) => e.code))].sort(), ['prepared-not-in-book', 'spell-not-allowed']);
  assert.ok(bad.errors.every((e) => e.fr && e.en && !/[éèà]/.test(e.en)));
  assert.throws(() => R.buildCharacter({ ...wizard(), cantrips: [] }, { spells: LIB, lang: 'en' }), (e) => e.code === 'creation-invalid' && /cantrips/.test(e.message) && e.errors.length > 0);
});

test('espèces : Drakéide (ascendance), Elfe des bois (35 ft), Drow (120 ft), Gnome des forêts, Tieffelin, Humain', () => {
  assert.equal(R.speciesResistance('dragonborn', { ancestry: 'red' }), 'fire');
  assert.equal(R.speciesResistance('tiefling', { legacy: 'chthonic' }), 'necrotic');
  assert.equal(R.speciesSpeed('elf', { lineage: 'wood-elf' }), 35);
  assert.equal(R.speciesDarkvision('elf', { lineage: 'drow' }), 120);
  assert.deepEqual(R.speciesSpells('elf', { lineage: 'drow' }, 5).map((x) => [x.id, x.from]), [['dancing-lights', 1], ['faerie-fire', 3], ['darkness', 5]]);
  assert.deepEqual(R.speciesSpells('tiefling', { legacy: 'infernal' }, 3).map((x) => x.id), ['thaumaturgy', 'fire-bolt', 'hellish-rebuke']);
  const base = { ...fighter(), species: 'gnome', origin: { lineage: 'forest-gnome', spellAbility: 'wis' } };
  const g = R.buildCharacter(base, { spells: LIB }).sheet;
  assert.equal(g.resources['species-speak-with-animals'].max, 2, 'autant de lancements que le bonus de maîtrise');
  assert.equal(g.size, 'Small');
  assert.equal(R.validateCreation({ ...fighter(), species: 'dragonborn' }).errors[0].code, 'species-ancestry');
  const h = R.validateCreation({ ...fighter(), species: 'human', origin: { skillful: 'stealth', versatileFeat: 'skilled', size: 'Small' }, versatile: { skills: ['arcana', 'history', 'nature'] } });
  assert.ok(h.ok, JSON.stringify(h.errors));
  const hs = R.buildCharacter({ ...fighter(), species: 'human', origin: { skillful: 'stealth', versatileFeat: 'skilled', size: 'Small' }, versatile: { skills: ['arcana', 'history', 'nature'] } }).sheet;
  assert.ok(['stealth', 'arcana', 'history', 'nature'].every((k) => hs.skills[k] === 1));
  assert.deepEqual([hs.size, hs.feats.includes('skilled')], ['Small', true]);
  assert.ok(R.validateCreation({ ...fighter(), species: 'human', origin: { skillful: 'stealth', versatileFeat: 'grappler' } }).errors.some((e) => e.code === 'species-versatile'), 'Polyvalent : don d’origine seulement');
});

test('clerc, druide, barde, moine : options et outils à choisir', () => {
  const cl = { name: 'C', species: 'human', origin: { skillful: 'insight', versatileFeat: 'alert' }, background: 'acolyte', backgroundBonus: { wis: 2, cha: 1 }, classId: 'cleric',
    skills: ['history', 'medicine'], abilities: STD(R.STANDARD_ARRAY_BY_CLASS.cleric), equipment: { class: 'A', background: 'A', holySymbol: 'amulet' },
    options: { 'divine-order': 'thaumaturge' }, cantrips: ['guidance', 'sacred-flame', 'thaumaturgy', 'light'], spells: ['bless', 'cure-wounds', 'guiding-bolt', 'shield-of-faith'],
    feat: { cantrips: ['spare-the-dying', 'toll-the-dead'], spell: 'healing-word', ability: 'wis' }, languages: ['celestial', 'elvish'] };
  const v = R.validateCreation(cl, { spells: LIB });
  assert.ok(v.ok, JSON.stringify(v.errors));
  const s = R.buildCharacter(cl, { spells: LIB }).sheet;
  assert.equal(R.derive(s).ac, 13 - 1 + 2, 'Chain Shirt 13 + Dex (−1, max 2) + bouclier');
  assert.equal(s.build.options['divine-order'], 'thaumaturge');
  assert.ok(R.validateCreation({ ...cl, options: {} }, { spells: LIB }).errors.some((e) => e.code === 'divine-order'));
  const bard = { ...cl, classId: 'bard', background: 'acolyte', skills: ['acrobatics', 'performance', 'persuasion'], options: {}, tools: ['lute', 'flute'],
    equipment: { class: 'A', background: 'B', instrument: 'lute' }, cantrips: ['dancing-lights', 'vicious-mockery'], spells: ['charm-person', 'color-spray', 'dissonant-whispers', 'healing-word'] };
  assert.ok(R.validateCreation(bard, { spells: LIB }).errors.some((e) => e.code === 'class-tools'), 'trois instruments');
  const ok = R.buildCharacter({ ...bard, tools: ['lute', 'flute', 'drum'] }, { spells: LIB }).sheet;
  assert.deepEqual(ok.tools.map((t) => t.id).sort(), ['calligraphers-supplies', 'drum', 'flute', 'lute'].sort());
  const monk = { ...fighter(), classId: 'monk', skills: ['acrobatics', 'stealth'], fightingStyle: undefined, tools: ['brewers-supplies'], equipment: { class: 'A', background: 'A', tool: 'brewers-supplies' }, abilities: STD(R.STANDARD_ARRAY_BY_CLASS.monk) };
  const m = R.buildCharacter(monk).sheet;
  assert.equal(R.derive(m).ac, 10 + 2 + 2, 'Défense sans armure : 10 + Dex + Sag');
  assert.ok(m.inventory.some((i) => i.nameEn === "Brewer's Supplies"));
});

test('données de départ cohérentes avec srd-equipement.json (noms, prix)', () => {
  const byEn = new Map(EQ.map((e) => [e.n.replace(/’/g, "'").toLowerCase(), e]));
  for (const [id, it] of Object.entries(R.ITEMS)) {
    if (id === 'spellbook') continue;
    const e = byEn.get(it.en.toLowerCase()) || EQ.find((x) => x.id === id);
    assert.ok(e, `objet absent : ${it.en}`);
    const gp = e.q === null ? null : e.q * { gp: 1, sp: 0.1, cp: 0.01 }[e.u];
    if (it.gp !== undefined && gp !== null && !['arrows'].includes(id)) assert.ok(Math.abs(gp - it.gp) < 1e-9, `${it.en} : ${it.gp} po ≠ ${gp}`);
  }
  for (const [id, p] of Object.entries(R.PACKS)) for (const [x] of p.items) assert.ok(R.ITEMS[x], `${id} : ${x}`);
  for (const st of Object.values(R.CLASS_START)) for (const e of Object.values(st.equipment)) for (const [x] of e.items) assert.ok(R.ITEMS[x] || R.PACKS[x] || ['instrument', 'holy-symbol', 'monk-tool'].includes(x), x);
});

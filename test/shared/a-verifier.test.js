/* 4.2 (bilan-fiche) : encart « À vérifier » de la fiche (shared/rules/a-verifier.js) : vitesse de base et espèce du SRD,
   bottes d'arme en moins, langues en moins ; aucun faux positif sur les fiches de démo, de création, importées (Tobin HQ,
   Mass Baf' HQ) et sur le banc du moteur (toutes classes, multiclassage, versions de règles classiques). */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';
import { aVerifier, bottesClasses, bottesMax, bottesNotees, languesComptees, BOTTES_CLASSES, LANGUES_MIN } from '../../shared/rules/a-verifier.js';
import { corpus } from '../../scripts/banc-fiche.mjs';

const read = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url), 'utf8'));
const ids = (s) => aVerifier(s).map((x) => x.id);
const orc = (o = {}) => Object.assign(R.newSheet({ name: 'Essai', class: 'monk', species: 'orc', level: 4 }), o);
const fighter = (level, o = {}) => Object.assign(R.newSheet({ name: 'Essai', class: 'fighter', species: 'human', level }), o);

test('vitesse de base : comparée à celle de l’espèce du SRD, en pieds', () => {
  assert.deepEqual(aVerifier(orc({ speed: 60 })), [{ id: 'speed', section: 'combat', saisie: 60, espece: 30 }], 'base 60 pour un orc (30) : l’exemple de la fiche');
  assert.deepEqual(aVerifier(orc({ speed: 30 })), [], 'corrigé : le point disparaît');
  assert.deepEqual(aVerifier(orc({ speed: '30' })), [], 'nombre saisi en texte');
  assert.deepEqual(ids(orc({ speed: 25 })), ['speed']);
  assert.deepEqual(aVerifier(orc({ speed: undefined })), [], 'vitesse absente : rien à comparer');
  assert.deepEqual(aVerifier(orc({ speed: '' })), []);
  const goliath = R.newSheet({ name: 'G', class: 'fighter', species: 'goliath', level: 1 });
  assert.deepEqual(aVerifier({ ...goliath, speed: 35 }), [], 'Goliath : 35 (SRD p. 86)');
  assert.deepEqual(aVerifier({ ...goliath, speed: 30 })[0], { id: 'speed', section: 'combat', saisie: 30, espece: 35 });
});

test('vitesse : Elfe des bois (35) et anciens identifiants d’espèce, sans faux positif', () => {
  const elf = (o) => Object.assign(R.newSheet({ name: 'E', class: 'ranger', species: 'elf', level: 2 }), o);
  assert.deepEqual(aVerifier(elf({ speed: 35, build: { origin: { lineage: 'wood-elf' } } })), [], 'lignée Elfe des bois notée : 35 (SRD p. 85)');
  assert.deepEqual(aVerifier(elf({ speed: 30, build: { origin: { lineage: 'wood-elf' } } }))[0], { id: 'speed', section: 'combat', saisie: 30, espece: 35 });
  assert.deepEqual(ids(elf({ speed: 35, build: { origin: { lineage: 'high-elf' } } })), ['speed'], 'Haut-elfe : 30');
  assert.deepEqual(aVerifier(elf({ speed: 35 })), [], 'elfe sans lignée notée : 35 possible (Elfe des bois)');
  assert.deepEqual(aVerifier(elf({ speed: 30 })), []);
  assert.deepEqual(ids(elf({ speed: 40 })), ['speed']);
  for (const species of ['wood-elf', 'Wood Elf', 'Elfe des bois', 'high-elf', 'orque', 'hb-elfe-des-cendres', 'srd51/elf', 'Peuple du marais']) {
    assert.deepEqual(aVerifier(orc({ species, speed: 35 })), [], `${species} : espèce que le moteur ne reconnaît pas sans doute possible`);
    assert.deepEqual(aVerifier(orc({ species, speed: 60 })), [], species);
  }
  assert.deepEqual(ids(orc({ species: 'Orc', speed: 60 })), ['speed'], 'nom anglais reconnu');
  assert.deepEqual(ids(orc({ species: 'Halfelin', speed: 25 })), ['speed'], 'nom français reconnu (Halfelin : 30)');
});

test('bottes d’arme : compte des classes (SRD 5.2.1 p. 29, 48, 54, 58, 62) et choix en moins', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(BOTTES_CLASSES).map(([k, v]) => [k, [v.swap, v.page]])),
    { barbarian: ['one', 29], fighter: ['one', 48], paladin: ['all', 54], ranger: ['all', 58], rogue: ['all', 62] });
  assert.equal(bottesMax(fighter(1)), 3);
  assert.equal(bottesMax(fighter(4)), 4);
  assert.equal(bottesMax(R.newSheet({ name: 'B', class: 'barbarian', species: 'human', level: 4 })), 3);
  assert.equal(bottesMax(R.newSheet({ name: 'P', class: 'paladin', species: 'human', level: 1 })), 2);
  assert.equal(bottesMax(R.newSheet({ name: 'W', class: 'wizard', species: 'human', level: 5 })), 0);
  const multi = R.newSheet({ name: 'M', species: 'human', classes: [{ id: 'fighter', level: 4 }, { id: 'rogue', level: 1 }, { id: 'wizard', level: 1 }] });
  assert.deepEqual(bottesClasses(multi).map((c) => [c.id, c.n, c.swap]), [['fighter', 4, 'one'], ['rogue', 2, 'all']]);
  assert.equal(bottesMax(multi), 6, 'plafond = somme des weaponMasteryCount');
  const three = fighter(4, { masteries: { Dagger: 'Nick', Longsword: 'Sap', Greatsword: 'Graze' } });
  assert.equal(bottesNotees(three), 3);
  assert.deepEqual(aVerifier(three), [{ id: 'masteries', section: 'masteries', n: 1, have: 3, total: 4 }], '« 1 botte d’arme à choisir (3 sur 4) »');
  assert.deepEqual(aVerifier({ ...three, masteries: { ...three.masteries, Maul: 'Topple' } }), [], 'quatre sur quatre : rien');
  assert.deepEqual(aVerifier({ ...three, masteries: {} }), [], 'aucune botte notée : la fiche ne les suit pas (comme la montée de niveau 4.0.2)');
  assert.deepEqual(aVerifier({ ...three, masteries: { ...three.masteries, Maul: 'Topple', Club: 'Slow' } }), [], 'plus que permis : pas ce point-ci');
  assert.deepEqual(aVerifier(R.newSheet({ name: 'W', class: 'wizard', species: 'human', level: 5, masteries: { Dagger: 'Nick' } })), [], 'classe sans bottes');
  assert.deepEqual(bottesClasses({ ...three, ruleset: 'srd51' }), [], 'version classique : pas de bottes');
});

test('langues : le Commun et deux autres au moins (SRD 5.2.1 p. 20), langues de classe à part', () => {
  assert.equal(LANGUES_MIN, 3);
  assert.deepEqual(aVerifier(orc({ languages: ['Common', 'Orc'] })), [{ id: 'languages', section: 'profs', have: 2, min: 3 }], '« Langues : 2 sur 3 au moins »');
  assert.deepEqual(aVerifier(orc({ languages: ['Common', 'Orc', 'Giant'] })), []);
  assert.deepEqual(aVerifier(orc({ languages: [] })), [], 'aucune langue notée : la fiche ne les suit pas');
  assert.deepEqual(ids(orc({ languages: ['Commun', 'commun', 'Orc'] })), ['languages'], 'sans doublon');
  assert.equal(languesComptees({ languages: ['Common', 'Halfling', "Thieves' Cant", 'Druidique', 'thieves-cant'] }), 2, 'argot des voleurs et druidique en plus des trois (p. 42, 62)');
  assert.deepEqual(aVerifier(orc({ species: '', languages: ['Common'] })), [], 'sans espèce : rien');
  assert.deepEqual(ids(orc({ species: 'hb-peuple-des-cendres', languages: ['Common'] })), ['languages'], 'espèce maison : la règle des langues vaut aussi');
});

test('fiches hors du moteur 2024 : rien à vérifier', () => {
  const bad = orc({ speed: 60, languages: ['Common'] });
  assert.deepEqual(ids(bad), ['speed', 'languages'], 'ordre d’affichage : vitesse, bottes, langues');
  assert.deepEqual(aVerifier({ ...bad, hors: { classe: 'Moine' } }), [], 'personnage hors Grimoire');
  assert.deepEqual(aVerifier({ ...bad, ruleset: 'srd51' }), [], 'version classique');
  for (const s of [null, undefined, {}, 'fiche', [], { name: 'Gobelin', hp: 22, ac: 15 }]) assert.deepEqual(aVerifier(s), []);
});

test('aucun faux positif : démo, bac à sable, Tobin HQ, Mass Baf’ HQ, création, banc du moteur', () => {
  const tobin = read('../fixtures/tobinhq-backup.json');
  const seed = read('./fixtures/tobin-seed.json');
  const mb = read('./fixtures/massbaf-hq.json');
  const mbb = read('../fixtures/massbafhq-backup.json').docs;
  const sheets = [
    ['Mass Baf’ (démo)', R.newSheet({ name: 'Mass Baf’', class: 'monk', subclass: 'warrior-of-the-open-hand', species: 'orc', level: 4, hp: 31 })],
    ['Saz (démo)', R.newSheet({ name: 'Saz', class: 'druid', subclass: 'circle-of-the-shepherd', species: 'dwarf', level: 4, hp: 33 })],
    ['bac à sable', R.newSheet({ name: 'Essai', class: 'fighter', species: 'human', level: 3 }, { lang: 'fr' })],
    ['Tobin HQ (sauvegarde)', R.migrateTobin(tobin.docs['tobin/etat'], tobin.docs['tobin/fiche'], tobin.docs['tobin/inventaire'])],
    ['Tobin HQ (graine)', R.migrateTobin(structuredClone(seed.etat), seed.fiche)],
    ['Mass Baf’ HQ (natif, vitesse 60 avec le bonus du MJ)', R.migrateTobin(mb.massbafHQ.etat, mb.massbafHQ.fiche, mb.massbafHQ.inventaire)],
    ['Mass Baf’ HQ (sauvegarde)', R.migrateTobin(mbb['massbaf/etat'], mbb['massbaf/fiche'], mbb['massbaf/inventaire'])],
  ];
  for (const [label, s] of sheets) assert.deepEqual(aVerifier(s), [], label);
  let n = 0;
  for (const c of Object.keys(R.CLASSES)) for (const level of [1, 3, 4, 10, 20]) for (const species of Object.keys(R.SPECIES)) {
    assert.deepEqual(aVerifier(R.newSheet({ name: 'E', species, classes: [{ id: c, level }] })), [], `${c} ${level} ${species}`);
    n++;
  }
  const banc = corpus(R);
  for (const [label, s] of banc) assert.deepEqual(aVerifier(s), [], label);
  assert.ok(n > 500 && banc.length > 800, `${n} + ${banc.length} fiches`);
});

test('aucun faux positif : fiches faites par la création guidée (Elfe des bois 35, trois langues, trois bottes)', () => {
  const LIB = read('../../web/data/srd-sorts.json');
  const base = (species, origin) => ({ name: 'Gorm', species, origin, background: 'soldier', backgroundBonus: { str: 2, con: 1 }, backgroundTool: 'dice', classId: 'fighter',
    skills: ['perception', 'survival'], abilities: { method: 'standard', base: R.STANDARD_ARRAY_BY_CLASS.fighter }, equipment: { class: 'A', background: 'A' }, fightingStyle: 'defense',
    languages: ['dwarvish', 'giant'], masteries: ['dagger', 'longsword', 'greataxe'] });
  const cases = [['dwarf'], ['elf', { lineage: 'wood-elf', spellAbility: 'wis', keenSenses: 'perception' }], ['elf', { lineage: 'high-elf', spellAbility: 'int', keenSenses: 'perception' }],
    ['orc'], ['halfling'], ['gnome', { lineage: 'rock-gnome', spellAbility: 'int' }], ['tiefling', { legacy: 'infernal', spellAbility: 'cha' }], ['dragonborn', { ancestry: 'red' }]];
  for (const [species, origin] of cases) {
    const { sheet } = R.buildCharacter(base(species, origin), { spells: LIB });
    assert.deepEqual([Object.keys(sheet.masteries).length, sheet.languages.length], [3, 3], species);
    assert.deepEqual(aVerifier(sheet), [], `${species} ${origin?.lineage || ''}`);
    if (origin?.lineage === 'wood-elf') assert.equal(sheet.speed, 35);
  }
  const { sheet } = R.buildCharacter({ ...base('dwarf'), languages: [] }, { spells: LIB });
  assert.deepEqual(aVerifier(sheet), [{ id: 'languages', section: 'profs', have: 1, min: 3 }], 'langues oubliées à la création (la création l’avait signalé)');
});

test('fiches de la forme de fiches réelles (niveau 4-5, importées) : la botte manquante de la guerrière', () => {
  const n5 = read('./fixtures/niveau-5.json');
  const g = aVerifier(n5.guerriere.sheet || n5.guerriere);
  assert.deepEqual(g.find((x) => x.id === 'masteries'), { id: 'masteries', section: 'masteries', n: 1, have: 3, total: 4 }, 'guerrière de niveau 4 : 3 sur 4');
  for (const k of ['guerriere', 'roublard', 'moine']) assert.ok(!aVerifier(n5[k].sheet || n5[k]).some((x) => x.id === 'speed'), `${k} : vitesse juste`);
});

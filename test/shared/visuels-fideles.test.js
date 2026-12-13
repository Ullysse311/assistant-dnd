// Visuels fidèles (4.0.2, chantier visuels-fideles) : chaque créature nommée a son icône à elle (jamais celle d'une
// autre créature nommée), les croquis originaux du Grimoire sont des SVG sûrs d'une seule couleur, et le contenu maison
// écrit en français trouve l'icône de son genre et de sa classe parente. Audit : grimoire/v4/suivi/visuels-fideles-audit.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { iconeDe, iconesCitees, estCroquis, AUTEURS, AUTEUR_CROQUIS } from '../../shared/visuels.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'web', 'data', f), 'utf8'));
const MONSTRES = read('srd-monstres.json');
const parNom = (n) => { const r = MONSTRES.find((m) => m.n === n); assert.ok(r, `monstre SRD ${n}`); return r; };

// Paires interdites, tirées de l'audit : la créature recevait l'icône d'une autre créature (ou d'une autre chose).
const PAIRES_INTERDITES = [
  ['Kobold Warrior', 'lizardman'], ['Bugbear Warrior', 'goblin-head'], ['Bugbear Stalker', 'goblin-head'],
  ['Hobgoblin Warrior', 'goblin-head'], ['Hobgoblin Captain', 'goblin-head'], ['Wight', 'spectre'], ['Wight', 'shambling-zombie'],
  ['Ghoul', 'shambling-zombie'], ['Raven', 'eagle-head'], ['Cat', 'lion'], ['Tiger', 'lion'], ['Panther', 'lion'],
  ['Goat', 'deer-head'], ['Giant Goat', 'deer-head'], ['Giant Fly', 'bee'], ['Giant Wasp', 'bee'], ['Seahorse', 'horse-head'],
  ['Mule', 'horse-head'], ['Piranha', 'shark-jaws'], ['Lizard', 'lizardman'], ['Pegasus', 'griffin-symbol'], ['Efreeti', 'djinn'],
  ['Succubus', 'imp-laugh'], ['Incubus', 'imp-laugh'], ['Gnoll Warrior', 'visored-helm'], ['Gnoll Warrior', 'hyena-head'],
  ['Sahuagin Warrior', 'mermaid'], ['Oni', 'ogre'], ['Ettin', 'ogre'], ['Merrow', 'ogre'], ['Crocodile', 'horned-reptile'],
  ['Cockatrice', 'horned-reptile'], ['Archelon', 'whale-tail'], ['Owlbear', 'bear-head'], ['Hell Hound', 'hound'],
  ['Knight', 'horse-head'], ['Dust Mephit', 'spark-spirit'], ['Steam Mephit', 'spark-spirit'], ['Green Hag', 'witch-face'],
  ['Mammoth', 'elephant'], ['Rhinoceros', 'paw'], ['Pteranodon', 'paw'], ['Animated Armor', 'robot-golem'],
];
// Icônes propres : une icône qui montre une créature précise ne va qu'aux fiches de cette créature (ou de ses formes).
const ICONES_PROPRES = {
  lion: /^Lion$/, cat: /^Cat$/, 'tiger-head': /tiger/i, 'goblin-head': /^Goblin /, 'hyena-head': /Hyena/, deer: /^Deer$/,
  'eagle-head': /Eagle|^Roc$/, raven: /^Raven$/, 'shark-jaws': /Shark/, 'horned-reptile': /Basilisk/, djinn: /Djinni/, ifrit: /Efreeti/,
  imp: /^Imp$/, mermaid: /Merfolk/, 'fish-monster': /Sahuagin/, ogre: /^Ogre$/, oni: /^Oni$/, 'whale-tail': /Whale/,
  'bear-head': /^(Black|Brown) Bear$|^Werebear/, 'polar-bear': /^Polar Bear$/, spectre: /^Specter$/, 'shambling-zombie': /Zombie/,
  goat: /Goat/, gecko: /Lizard/, 'croc-jaws': /Crocodile/, rooster: /Cockatrice/, 'sea-turtle': /Archelon/, pegasus: /Pegasus/,
  'griffin-symbol': /Griffon|Hippogriff/, 'horse-head': /Horse|Pony|Warhorse|Nightmare/, seahorse: /Seahorse/, donkey: /^Mule$/,
  piranha: /Piranha/, 'spark-spirit': /^Magmin$/, lizardman: /Lizardfolk/,
  'croquis/kobold': /Kobold/, 'croquis/gobelours': /Bugbear/, 'croquis/hobgobelin': /Hobgoblin/, 'croquis/gnoll': /Gnoll/,
  'croquis/goule': /^(Ghoul|Ghast)$/, 'croquis/necronte': /^Wight$/, 'croquis/hibours': /^Owlbear$/, 'croquis/molosse-infernal': /^Hell Hound$/,
  'croquis/strige': /^Stirge$/, 'croquis/succube': /^Succubus$/, 'croquis/incube': /^Incubus$/, 'croquis/guenaude': / Hag$/,
  'croquis/mephite': / Mephit$/,
};

test('aucune créature nommée ne reçoit l’icône d’une autre (paires interdites de l’audit)', () => {
  for (const [n, ic] of PAIRES_INTERDITES) assert.notEqual(iconeDe('monstre', parNom(n)), ic, `${n} ne doit plus recevoir ${ic}`);
});

test('une icône propre à une créature ne va qu’à cette créature (SRD 5.2.1)', () => {
  for (const m of MONSTRES) {
    const ic = iconeDe('monstre', m);
    if (ICONES_PROPRES[ic]) assert.match(m.n, ICONES_PROPRES[ic], `${m.n} reçoit ${ic}`);
  }
  // les créatures du wiki de la table et les monstres courants des niveaux 1 à 8 ont chacune la leur
  const attendu = { 'Hell Hound': 'croquis/molosse-infernal', 'Green Hag': 'croquis/guenaude', Succubus: 'croquis/succube', Raven: 'raven',
    'Giant Crab': 'crab', Crab: 'crab', 'Kobold Warrior': 'croquis/kobold', 'Bugbear Warrior': 'croquis/gobelours', Wight: 'croquis/necronte',
    'Gnoll Warrior': 'croquis/gnoll', 'Hobgoblin Warrior': 'croquis/hobgobelin', Oni: 'oni', Owlbear: 'croquis/hibours', Ghoul: 'croquis/goule',
    Stirge: 'croquis/strige', Werewolf: 'werewolf', 'Dire Wolf': 'direwolf', Gargoyle: 'gargoyle', Pegasus: 'pegasus' };
  for (const [n, ic] of Object.entries(attendu)) assert.equal(iconeDe('monstre', parNom(n)), ic, n);
});

test('mots entiers : plus de fausses correspondances par morceau de mot', () => {
  const o = (n, cat = 'Wondrous Items') => iconeDe('objet', { n, cat });
  assert.equal(o('Bag of Devouring'), 'swap-bag');
  assert.notEqual(o('Gloves of Missile Snaring'), 'ring');
  assert.notEqual(o('Staff of Withering', 'Staffs'), 'ring');
  assert.notEqual(o('Sword of Sharpness', 'Weapons'), 'lyre');
  assert.equal(o('Hammer of Thunderbolts', 'Weapons'), 'thor-hammer');
  assert.equal(o('Flame Tongue', 'Weapons'), 'croquis/arme-ardente');
  assert.equal(o('Winged Boots'), 'wingfoot');
  assert.equal(o('Brass Horn of Valhalla'), 'hunting-horn');
  const e = (n, fr = '') => iconeDe('equipement', { n, fr, cat: ['Adventuring Gear'] });
  assert.equal(e('String'), 'sewing-string');
  assert.equal(e("Healer's Kit"), 'bandage-roll');
  assert.equal(e('Spear', 'Lance'), 'spears');
  assert.equal(e('Lance', 'Lance d’arçon'), 'mounted-knight');
  const s = (n, sch) => iconeDe('sort', { n, sch, d: '' });
  assert.notEqual(s('Blight', 'Necromancy'), 'sun');
  assert.notEqual(s('Darkness', 'Evocation'), 'fireball');
  assert.notEqual(s('Tiny Hut', 'Evocation'), 'fireball');
  assert.notEqual(s('Divine Smite', 'Evocation'), 'vine-flower');
  assert.notEqual(s('Wish', 'Conjuration'), 'death-skull');
  assert.equal(s('Hellish Rebuke', 'Evocation'), 'flaming-claw');
  assert.equal(iconeDe('monstre', { n: 'Knight', fr: 'Chevalier', ty: 'humanoid' }), 'visored-helm');
});

test('sous-classes, dons, espèces et historiques : une icône à chacun', () => {
  const c = read('srd-classes.json');
  const sc = c.subclasses.map((r) => iconeDe('sousclasse', r));
  assert.equal(new Set(sc).size, c.subclasses.length, `sous-classes : ${sc.join(', ')}`);
  for (const r of c.subclasses) assert.notEqual(iconeDe('sousclasse', r), iconeDe('classe', c.classes.find((k) => k.n === r.cls)), r.n);
  const dons = c.feats.map((r) => iconeDe('don', r));
  assert.ok(!dons.includes('laurel-crown'), 'chaque don a son icône');
  assert.equal(new Set(dons).size, c.feats.length);
  assert.equal(new Set(c.species.map((r) => iconeDe('espece', r))).size, c.species.length);
  assert.equal(iconeDe('espece', { n: 'Tiefling', fr: 'Tieffelin' }), 'croquis/tieffelin');
  assert.equal(iconeDe('espece', { n: 'Halfling' }), 'croquis/halfelin');
  for (const [n, ic] of [['Acolyte', 'prayer'], ['Criminal', 'robber-mask'], ['Sage', 'philosopher-bust'], ['Soldier', 'spartan-helmet'], ['Fermier', 'farmer']]) assert.equal(iconeDe('historique', { n }), ic, n);
});

test('contenu maison : l’icône de son genre et de sa classe parente, en français comme en anglais', () => {
  // une sous-classe maison de guerrier prend une icône martiale (classe écrite en français, en anglais ou par identifiant)
  for (const cls of ['Guerrier', 'Fighter', 'fighter']) assert.equal(iconeDe('sousclasse', { n: 'Voie des épines', cls }), 'crossed-swords', cls);
  assert.equal(iconeDe('sousclasse', { n: 'Maître de guerre', cls: 'Guerrier' }), 'master-of-arms');
  assert.equal(iconeDe('sousclasse', { n: 'Cercle des cendres', cls: 'Druide' }), 'oak-leaf');
  assert.equal(iconeDe('sousclasse', { n: 'Zzz', cls: 'Roublard' }), 'cloak-dagger');
  assert.equal(iconeDe('don', { n: 'Robuste' }), 'muscle-up');
  assert.equal(iconeDe('don', { n: 'Zzz', ty: 'fighting-style' }), 'crossed-swords');
  assert.equal(iconeDe('historique', { n: 'Zzz' }), 'scroll-quill');
  assert.equal(iconeDe('monstre', { n: 'Kobold des cavernes', ty: 'dragon' }), 'croquis/kobold');
  assert.equal(iconeDe('monstre', { n: 'Meenlock', ty: 'fey' }), 'croquis/meenlock');
  assert.equal(iconeDe('monstre', { n: 'Molosse infernal alpha', ty: 'fiend' }), 'croquis/molosse-infernal');
  assert.equal(iconeDe('monstre', { n: 'Zzz', fr: 'Hibours', ty: 'monstrosity' }), 'croquis/hibours');
  assert.equal(iconeDe('objet', { n: 'Langue de feu', cat: 'Weapons' }), 'croquis/arme-ardente');
  assert.equal(iconeDe('monstre', { n: 'Zzz', ty: 'monstrosity' }), 'monster-grasp');
});

test('chaque croquis est un SVG sûr, d’une seule couleur, teintable, cité et crédité au Grimoire', () => {
  const dir = path.join(ROOT, 'web', 'icones', 'croquis');
  const fichiers = fs.readdirSync(dir).filter((f) => f.endsWith('.svg')).sort();
  const cites = iconesCitees().filter(estCroquis).map((n) => `${n.slice(8)}.svg`).sort();
  assert.deepEqual(fichiers, cites, 'chaque croquis livré est cité, et inversement');
  assert.ok(fichiers.length >= 15, `${fichiers.length} croquis`);
  const credits = JSON.parse(fs.readFileSync(path.join(ROOT, 'web', 'icones', 'credits.json'), 'utf8'));
  const sources = fs.readdirSync(path.join(ROOT, 'scripts', 'croquis'));
  for (const f of fichiers) {
    const s = fs.readFileSync(path.join(dir, f), 'utf8');
    // un seul tracé, sans couleur (currentColor du thème), sans script, style, lien ni référence externe
    assert.match(s, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 512 512"><g id="i"><path d="[MLQZmlqz0-9 .-]+"\/><\/g><\/svg>\n$/, f);
    assert.doesNotMatch(s, /fill=|stroke=|style|script|href|url\(|<image|xlink|on[a-z]+=/i, f);
    assert.ok(s.length < 12000, `${f} : ${s.length} octets`);
    assert.equal(credits[`croquis/${f.slice(0, -4)}`], AUTEUR_CROQUIS, `crédit de ${f}`);
    assert.ok(sources.includes(f), `source de ${f} dans scripts/croquis/`);
  }
  assert.ok(AUTEURS[AUTEUR_CROQUIS]);
});

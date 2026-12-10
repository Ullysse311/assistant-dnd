// 4.0 (chantier atelier-import) : atelier d'import (logique pure). Toutes les fiches sont INVENTÉES pour les tests (aucun
// texte d'un livre) : une sous-classe imaginaire en anglais et en français, des sorts imaginaires, un don, un historique,
// une espèce et un objet magique imaginaires.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSheets, splitSheets, parseSubclass, resourceIn, featureHead, subclassMark, unknownSpells, importItems, guessKind } from '../../web/src/views/_import-logic.js';
import { cleanLines } from '../../web/src/views/_coller-logic.js';
import { parseResources, parseSpellRows, formatResources, formatSpellRows, toForm, fromForm } from '../../web/src/views/_maison-logic.js';
import { homebrewSubclasses, sheetWithSubclass } from '../../web/src/views/_perso-logic.js';

const FOG_EN = `Circle of Whispering Fog
Druid Subclass
Listen to the Grey
Druids of this imaginary circle listen to fog banks
and learn their quiet secrets.

Level 3: Circle of Whispering Fog Spells
When you reach a Druid level listed below, you always have these spells prepared.
Druid Level Spells
3 Fog Cloud, Lantern of Nowhere
5 Gaseous Form
Level 3: Veil Step
As a Bonus Action, you step into a nearby patch of fog. You can use this feature a number of times equal to your Wisdom modifier (minimum of once), and you regain all expended uses when you finish a Long Rest.
Level 6: Mist Ward
When you take damage, you can reduce it by 1d10. Once you use this feature, you can't use it again until you finish a Short or Long Rest.
Level 10: Grey Chorus
You understand the language of mist.`;

const FOG_FR = `Cercle de la Brume murmurante
Sous-classe de druide
Écouter le gris
Les druides de ce cercle imaginaire écoutent les nappes de brouillard.

Niveau 3 : Sorts du Cercle de la Brume murmurante
Niveau de druide Sorts
3 Nappe de brouillard, Lanterne de nulle part
5 Forme gazeuse
Niveau 3 : Pas voilé
Par une action bonus, vous entrez dans la brume. Vous pouvez utiliser cette aptitude un nombre de fois égal à votre modificateur de Sagesse (minimum 1), et vous récupérez toutes les utilisations dépensées à la fin d'un repos long.
Niveau 6 : Garde de brume
Une fois que vous avez utilisé cette aptitude, vous ne pouvez plus l'utiliser avant d'avoir terminé un repos court ou long.`;

const SPELLS = `Lantern of Nowhere
Level 1 Illusion (Druid, Wizard)
Casting Time: Action
Range: Self
Components: V, S
Duration: 1 hour
A pale lantern only you can see floats beside you.

Ember Thread
Level 2 Evocation (Wizard)
Casting Time: Bonus Action
Range: 60 feet
Components: V
Duration: Instantaneous
A thread of embers lashes a creature. It takes 2d6 Fire damage.`;

test('sous-classe en anglais : nom, classe, résumé, aptitudes par niveau, ressources, table de sorts', () => {
  const [s] = readSheets(FOG_EN);
  assert.equal(s.kind, 'sousclasse');
  assert.equal(s.lang, 'en');
  const d = s.data;
  assert.equal(d.n, 'Circle of Whispering Fog');
  assert.equal(d.cls, 'Druid');
  assert.equal(d.sum, 'Listen to the Grey');
  assert.match(d.d, /listen to fog banks and learn/);
  assert.deepEqual(d.f.map((f) => [f.lv, f.n]), [[3, 'Circle of Whispering Fog Spells'], [3, 'Veil Step'], [6, 'Mist Ward'], [10, 'Grey Chorus']]);
  assert.deepEqual(d.sp, [{ lv: 3, l: ['Fog Cloud', 'Lantern of Nowhere'] }, { lv: 5, l: ['Gaseous Form'] }]);
  assert.ok(!d.f[0].d.includes('Gaseous'), 'la table de sorts sort du texte');
  assert.deepEqual(d.res, [{ n: 'Veil Step', max: 'wis', rec: 'long', lv: 3 }, { n: 'Mist Ward', max: 1, rec: 'short', lv: 6 }]);
  assert.deepEqual(s.warnings, []);
});

test('sous-classe en français : mêmes champs, noms français, classe en anglais (données)', () => {
  const [s] = readSheets(FOG_FR);
  assert.equal(s.kind, 'sousclasse');
  assert.equal(s.lang, 'fr');
  assert.equal(s.data.cls, 'Druid');
  assert.equal(s.data.fr, 'Cercle de la Brume murmurante');
  assert.deepEqual(s.data.f.map((f) => [f.lv, f.fr]), [[3, 'Sorts du Cercle de la Brume murmurante'], [3, 'Pas voilé'], [6, 'Garde de brume']]);
  assert.deepEqual(s.data.sp[0], { lv: 3, l: ['Nappe de brouillard', 'Lanterne de nulle part'] });
  assert.deepEqual(s.data.res.map((r) => [r.fr, r.max, r.rec]), [['Pas voilé', 'wis', 'long'], ['Garde de brume', 1, 'short']]);
});

test('ressources : tournures reconnues, rien deviné sinon', () => {
  assert.deepEqual(resourceIn('You can use it a number of times equal to your Proficiency Bonus, and you regain all expended uses when you finish a Long Rest.'), { max: 'pb', rec: 'long' });
  assert.deepEqual(resourceIn('Vous pouvez le faire deux fois, et vous récupérez les utilisations à la fin d’un repos long.'), { max: 2, rec: 'long' });
  assert.deepEqual(resourceIn('un nombre de fois égal à votre bonus de maîtrise ; repos long'), { max: 'pb', rec: 'long' });
  assert.equal(resourceIn('You gain proficiency with Herbalism Kits.'), null);
  assert.equal(resourceIn('When you finish a Long Rest, you can change your choice.'), null, 'un repos cité sans utilisations : rien');
});

test('intitulés d’aptitude et marque de sous-classe', () => {
  assert.deepEqual(featureHead('Level 14: Fog Crown'), { lv: 14, n: 'Fog Crown' });
  assert.deepEqual(featureHead('Niveau 6 : Garde de brume'), { lv: 6, n: 'Garde de brume' });
  assert.deepEqual(featureHead('Fog Crown (level 14)'), { lv: 14, n: 'Fog Crown' });
  assert.equal(featureHead('As a Bonus Action, you step.'), null);
  assert.equal(subclassMark('Sous-classe de rôdeur'), 'Ranger');
  assert.equal(subclassMark('Wizard Subclass'), 'Wizard');
  assert.equal(subclassMark('A subclass of nothing'), '');
});

test('format de 2014 : intitulé sans niveau, niveau lu dans la phrase', () => {
  const r = parseSubclass(cleanLines(`Oath of Quiet Bells
Paladin Subclass

Bell Ward
Starting at 7th level, you hear distant bells. You can use this once, and regain it when you finish a long rest.

Silent Toll
At 15th level, your steps make no sound.`), 'en');
  assert.equal(r.data.cls, 'Paladin');
  assert.deepEqual(r.data.f.map((f) => [f.lv, f.n]), [[7, 'Bell Ward'], [15, 'Silent Toll']]);
  assert.deepEqual(r.data.res, [{ n: 'Bell Ward', max: 1, rec: 'long', lv: 7 }]);
});

test('lot : plusieurs sorts, séparateurs, sous-classes qui se suivent', () => {
  const two = readSheets(SPELLS);
  assert.deepEqual(two.map((s) => [s.kind, s.data.n, s.data.lvl]), [['sort', 'Lantern of Nowhere', 1], ['sort', 'Ember Thread', 2]]);
  const mixed = readSheets(`${FOG_EN}\n---\n${SPELLS}`);
  assert.deepEqual(mixed.map((s) => s.kind), ['sousclasse', 'sort', 'sort']);
  const subs = splitSheets(`${FOG_EN}\n\n${FOG_FR}`, { kind: 'sousclasse' });
  assert.equal(subs.length, 2);
  const bad = readSheets('lorem ipsum dolor\nsit amet');
  assert.equal(bad[0].error, 'unknown');
  assert.equal(importItems(bad).length, 0, 'une fiche illisible n’est pas importée');
  assert.deepEqual(importItems(mixed).map((x) => x.kind), ['sousclasse', 'sort', 'sort']);
  assert.equal(importItems([{ ...mixed[0], keep: false }]).length, 0);
});

test('sorts inconnus : ni dans la référence ni dans le même collage', () => {
  const sheets = readSheets(`${FOG_EN}\n---\n${SPELLS}`);
  const known = (n) => ['fog cloud', 'gaseous form'].includes(n.toLowerCase());
  assert.deepEqual(unknownSpells(sheets, known), []);
  assert.deepEqual(unknownSpells(readSheets(FOG_EN), known).map((x) => [x.name, x.lv]), [['Lantern of Nowhere', 3]]);
});

test('autres genres : don, historique 2024, espèce, objet magique', () => {
  const feat = readSheets(`Lucky Clover
Origin Feat
You carry an imaginary clover. Once per Long Rest, reroll a d20.`)[0];
  assert.equal(feat.kind, 'don');
  assert.equal(feat.data.ty, 'origin');
  const bg = readSheets(`Lamplighter
Ability Scores: Dexterity, Wisdom, Charisma
Feat: Lucky Clover
Skill Proficiencies: Perception and Stealth
Tool Proficiency: Tinker's Tools
Equipment: Choose A or B: (A) Ladder, Oil, 10 GP; or (B) 50 GP
You kept the city lamps alive.`)[0];
  assert.equal(bg.kind, 'historique');
  assert.deepEqual(bg.data.tr.map((x) => x.n), ['Ability Scores', 'Feat', 'Skill Proficiencies', 'Tool Proficiency', 'Equipment']);
  assert.match(bg.data.d, /city lamps/);
  const sp = readSheets(`Mistling
Creature Type: Humanoid
Size: Small
Speed: 30 feet
Fog Blood. You can breathe in thick fog.
Grey Eyes. You see 30 feet in fog.`)[0];
  assert.equal(sp.kind, 'espece');
  assert.deepEqual([sp.data.sz, sp.data.spd, sp.data.tr.length], ['Small', 30, 2]);
  const it = readSheets(`Lantern of the Quiet Road
Wondrous Item, Rare (Requires Attunement)
This lantern sheds no light that enemies can see.`)[0];
  assert.equal(it.kind, 'objet');
  assert.deepEqual([it.data.cat, it.data.rar, it.data.att], ['Wondrous Items', 'Rare', true]);
  assert.equal(guessKind('rien de reconnaissable'), null);
});

test('formulaire de sous-classe : ressources et sorts en lignes, aller-retour', () => {
  const [s] = readSheets(FOG_EN);
  const v = toForm('sousclasse', s.data);
  assert.equal(v.res.split('\n').length, 2);
  assert.match(v.sp, /^3: Fog Cloud, Lantern of Nowhere\n5: Gaseous Form$/);
  const back = fromForm('sousclasse', { ...v, cast: 'third', ab: 'int' });
  assert.deepEqual(back.res, s.data.res.map((r) => ({ ...r, fr: '' })));
  assert.deepEqual(back.sp, s.data.sp);
  assert.equal(back.cast, 'third');
  assert.deepEqual(parseResources('X | pb | short1 | 2'), [{ n: 'X', fr: '', max: 'pb', rec: 'short1', lv: 2 }]);
  assert.equal(formatSpellRows(parseSpellRows('7: A, B')), '7: A, B');
  assert.equal(formatResources([]), '');
});

test('montée de niveau côté client : définitions des sous-classes maison, sorts résolus, aperçu', () => {
  const [s] = readSheets(FOG_EN);
  const items = [{ kind: 'sousclasse', ref: 'hb-circle-of-whispering-fog', published: true, data: s.data }, { kind: 'sort', ref: 'hb-lantern-of-nowhere', published: true, data: { id: 'hb-lantern-of-nowhere', n: 'Lantern of Nowhere' } }];
  const defs = homebrewSubclasses(items, [{ id: 'fog-cloud', n: 'Fog Cloud', fr: 'Nappe de brouillard' }]);
  assert.equal(defs.length, 1);
  assert.equal(defs[0].cls, 'druid');
  assert.deepEqual(defs[0].spells, [[3, ['fog-cloud', 'hb-lantern-of-nowhere']]]);
  assert.deepEqual(defs[0].missing, [[5, 'Gaseous Form']]);
  const sheet = { classes: [{ id: 'druid', level: 2 }] };
  assert.ok(sheetWithSubclass(sheet, defs, 'hb-circle-of-whispering-fog').maison.sousclasses['hb-circle-of-whispering-fog']);
  assert.equal(sheetWithSubclass(sheet, defs, 'circle-of-the-land'), sheet);
});

// 4.0 (chantier finitions-b) : contenu maison à la création et à la montée de niveau, côté moteur : espèce maison (taille et
// vitesse appliquées, nom gardé sur la fiche, traits en texte), don maison (noté sans mécanique, refusé sans fiche maison).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { buildCharacter, validateCreation, homebrewSpecies } from '../../shared/rules/creation.js';
import { homebrewFeat } from '../../shared/rules/progression.js';

// espèce et don imaginaires, inventés pour les tests
const SP = { n: 'Lamplighter', fr: 'Allumeur', sz: 'Small', spd: 25 };
const base = { name: 'Lumi', classId: 'fighter', species: 'hb-lamplighter', speciesHb: SP, background: 'soldier', backgroundTool: 'dice', backgroundBonus: { str: 2, con: 1 },
  abilities: { method: 'standard', base: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } }, skills: ['acrobatics', 'perception'], fightingStyle: 'defense',
  masteries: ['longsword', 'shortbow', 'spear'], equipment: { class: 'B', background: 'B' } };

test('espèce maison : lue d’après la référence et ses champs, refusée sans nom ou avec un identifiant du SRD', () => {
  assert.deepEqual(homebrewSpecies(base), { id: 'hb-lamplighter', n: 'Lamplighter', fr: 'Allumeur', size: 'Small', speed: 25 });
  assert.equal(homebrewSpecies({ species: 'hb-x', speciesHb: { n: 'X', sz: 'Moyenne' } }).size, 'Medium');
  assert.equal(homebrewSpecies({ species: 'hb-x', speciesHb: { n: 'X', spd: 999 } }).speed, 30, 'vitesse hors bornes → 30');
  assert.equal(homebrewSpecies({ species: 'hb-x', speciesHb: { n: ' ' } }), null);
  assert.equal(homebrewSpecies({ species: 'elf', speciesHb: SP }), null);
  assert.equal(homebrewSpecies({ species: 'hb-x' }), null);
});

test('création : espèce maison acceptée (avertissement), taille et vitesse appliquées, nom sur la fiche calculée', () => {
  const v = validateCreation(base);
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  assert.ok(v.warnings.some((w) => w.code === 'species-homebrew'));
  const bad = validateCreation({ ...base, speciesHb: undefined });
  assert.ok(bad.errors.some((e) => e.code === 'species-missing'), 'référence maison sans sa fiche : espèce manquante');
  const { sheet } = buildCharacter(base);
  assert.equal(sheet.species, 'hb-lamplighter');
  assert.equal(sheet.size, 'Small');
  assert.equal(sheet.speed, 25);
  assert.deepEqual(sheet.build.origin.speciesHb, { n: 'Lamplighter', fr: 'Allumeur' });
  const d = R.derive(sheet);
  assert.deepEqual(d.species, { id: 'hb-lamplighter', en: 'Lamplighter', fr: 'Allumeur', hb: true });
});

test('don maison : featTake et montée de niveau le notent (nom dans build.feats), sans nom il reste inconnu', () => {
  assert.deepEqual(homebrewFeat('hb-luck', { homebrew: { n: 'Luck', fr: 'Chance' } }), { id: 'hb-luck', n: 'Luck', fr: 'Chance' });
  assert.equal(homebrewFeat('alert', { homebrew: { n: 'Luck' } }), null);
  const s = R.newSheet({ name: 'X', species: 'human', classes: [{ id: 'fighter', level: 4 }], abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } });
  const r = R.apply(s, 'featTake', { feat: 'hb-luck', homebrew: { n: 'Luck', fr: 'Chance' } });
  assert.ok(r.sheet.feats.includes('hb-luck'));
  assert.deepEqual(r.sheet.build.feats['hb-luck'][0].hb, { n: 'Luck', fr: 'Chance' });
  assert.deepEqual(r.sheet.abilities, s.abilities, 'aucune augmentation appliquée');
  assert.throws(() => R.apply(s, 'featTake', { feat: 'hb-luck' }), /inconnu|Not an SRD feat/);
  assert.throws(() => R.apply(r.sheet, 'featTake', { feat: 'hb-luck', homebrew: { n: 'Luck' } }), /déjà pris|already taken/);
  const s3 = R.newSheet({ name: 'Y', species: 'human', classes: [{ id: 'fighter', level: 3 }], abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }, hp: { max: 28, current: 28 } });
  const a = R.apply(s3, 'advance', { classId: 'fighter', hp: 'fixed', feat: 'hb-luck', featHomebrew: { n: 'Luck', fr: 'Chance' } });
  assert.equal(a.sheet.classes[0].level, 4);
  assert.ok(a.sheet.feats.includes('hb-luck'));
  assert.match(a.d, /Don : Chance/);
});

test('création : don maison d’origine pour Polyvalent (humain), noté avec son nom, refusé sans sa fiche', () => {
  const human = { ...base, species: 'human', speciesHb: undefined, origin: { skillful: 'insight', versatileFeat: 'hb-lantern-friend' }, versatileHb: { n: 'Lantern Friend', fr: 'Ami des lanternes' } };
  const v = validateCreation(human);
  assert.equal(v.ok, true, JSON.stringify(v.errors));
  const { sheet } = buildCharacter(human);
  assert.ok(sheet.feats.includes('hb-lantern-friend'));
  assert.deepEqual(sheet.build.feats['hb-lantern-friend'][0].hb, { n: 'Lantern Friend', fr: 'Ami des lanternes' });
  assert.ok(validateCreation({ ...human, versatileHb: undefined }).errors.some((e) => e.code === 'species-versatile'));
});

test('historiques : textes officiels français joints à part (pas de liste anglaise), lus par la création guidée', async () => {
  const { joinVf } = await import('../../shared/srd-fr.js');
  const j = joinVf({ classes: [], feats: [] }, { backgrounds: { soldier: { n: 'Soldat', d: 'Texte' } } });
  assert.deepEqual(j.vfBackgrounds.soldier, { n: 'Soldat', d: 'Texte' });
  assert.equal(j.backgrounds, undefined);
});

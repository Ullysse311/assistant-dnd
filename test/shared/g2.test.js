// Chantier G2 : corrections du moteur faites pour la création guidée et la montée de niveau
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCharacter, apply, derive, newSheet, sheetSkillId } from '../../shared/rules/index.js';

test('compétences longues du SRD (« animal-handling », « sleight-of-hand ») gardées sur la fiche à la création et au niveau', () => {
  assert.equal(sheetSkillId('animal-handling'), 'animal');
  assert.equal(sheetSkillId('sleight-of-hand'), 'sleight');
  const { sheet } = buildCharacter({
    name: 'T', species: 'human', origin: { skillful: 'perception', versatileFeat: 'alert' }, background: 'criminal', backgroundBonus: { dex: 2, con: 1 },
    classId: 'fighter', skills: ['animal-handling', 'athletics'], abilities: { method: 'standard', base: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } },
    equipment: { class: 'A', background: 'A' }, fightingStyle: 'defense', languages: ['elvish', 'dwarvish'],
  });
  const d = derive(sheet);
  assert.equal(d.skills.animal.prof, 1, 'Dressage (classe)');
  assert.equal(d.skills.sleight.prof, 1, 'Escamotage (historique Criminel)');
  const r = newSheet({ classes: [{ id: 'rogue', level: 5 }], skills: { sleight: 1, stealth: 1 } });
  const out = apply(r, 'advance', { hp: 'fixed', expertise: ['sleight-of-hand'] }).sheet;
  assert.equal(derive(out).skills.sleight.prof, 2, 'expertise d’Escamotage');
  const b = apply(newSheet({ classes: [{ id: 'barbarian', level: 2 }] }), 'advance', { hp: 'fixed', skills: ['animal-handling'] }).sheet;
  assert.equal(derive(b).skills.animal.prof, 1);
});

test('récapitulatif de niveau : « Sauvegarde d’Intelligence » (B-22), « Sauvegarde de Force »', () => {
  const s = newSheet({ classes: [{ id: 'wizard', level: 3 }], abilities: { int: 16 } });
  const r = apply(s, 'advance', { hp: 'fixed', feat: 'ability-score-improvement', asi: { int: 2 } });
  const ch = r.data.recap.changes.find((c) => c.key === 'saves.int');
  assert.equal(ch.fr, 'Sauvegarde d’Intelligence');
  const f = apply(newSheet({ classes: [{ id: 'fighter', level: 3 }], abilities: { str: 16 } }), 'advance', { hp: 'fixed', feat: 'ability-score-improvement', asi: { str: 2 } });
  assert.equal(f.data.recap.changes.find((c) => c.key === 'saves.str').fr, 'Sauvegarde de Force');
});

// 2.3 (M4) : listes de lignes et de voiles, synthèse sans nom (shared/safety.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTopics, synthesis, topicKey, SAFETY_LIMITS, SAFETY_TOPICS } from '../../shared/safety.js';

test('cleanTopics : textes propres, sans doublon (casse et accents), suggestions connues seulement, limites', () => {
  assert.deepEqual(cleanTopics(undefined), []);
  assert.deepEqual(cleanTopics(['  Araignées ', 'araignees', 'ARAIGNÉES', '', '#spiders', '#inconnu', 'Noyade\n\tprofonde']), ['Araignées', '#spiders', 'Noyade profonde']);
  assert.equal(cleanTopics('araignées'), null, 'pas une liste');
  assert.equal(cleanTopics([42]), null, 'pas un texte');
  assert.equal(cleanTopics(['x'.repeat(SAFETY_LIMITS.text + 1)]), null, 'trop long');
  assert.equal(cleanTopics(Array.from({ length: SAFETY_LIMITS.items + 1 }, (_, i) => `sujet ${i}`)), null, 'trop de sujets');
  assert.equal(cleanTopics(Array.from({ length: SAFETY_LIMITS.items }, (_, i) => `sujet ${i}`)).length, SAFETY_LIMITS.items);
  assert.ok(SAFETY_TOPICS.includes('spiders'));
  assert.equal(topicKey('  Éclat  Rouge '), 'eclat rouge');
});

test('synthesis : sujets regroupés et comptés, du plus cité au moins cité ; ligne l’emporte sur voile ; aucun nom', () => {
  const s = synthesis([
    { lines: ['#spiders', 'Noyade'], veils: ['#torture'] },
    { lines: ['#spiders'], veils: ['noyade', 'Rats'] },
    { lines: [], veils: ['#torture', 'rats'] },
    { lines: 'pas une liste', veils: null },
  ]);
  assert.deepEqual(s.lines, [{ text: '#spiders', n: 2 }, { text: 'Noyade', n: 2 }]);
  assert.deepEqual(s.veils, [{ text: '#torture', n: 2 }, { text: 'Rats', n: 2 }]);
  // un même membre qui met un sujet en ligne et en voile ne compte qu'une fois (en ligne)
  assert.deepEqual(synthesis([{ lines: ['Rats'], veils: ['rats'] }]), { lines: [{ text: 'Rats', n: 1 }], veils: [] });
  assert.deepEqual(synthesis([]), { lines: [], veils: [] });
});

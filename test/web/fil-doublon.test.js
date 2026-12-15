// 4.3.1 (retour de la table) : une note publiée au fil apparaissait deux fois jusqu'au rechargement. L'avis temps réel
// de la ligne arrive parfois avant la réponse du POST : le store l'a déjà ajoutée, la ligne d'attente ne doit pas devenir
// un second exemplaire.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { remplacerAttente } from '../../web/src/views/_soiree-logic.js';

const attente = { id: 'tmp-1', body: 'Coucou', pending: true };
const ligne = { id: 'abcdefghijkl', body: 'Coucou', pending: false };

test('réponse avant le temps réel : la ligne d’attente devient la ligne enregistrée', () => {
  assert.deepEqual(remplacerAttente([{ id: 'a' }, attente], 'tmp-1', ligne), [{ id: 'a' }, ligne]);
});

test('temps réel avant la réponse : la ligne d’attente disparaît, pas de doublon', () => {
  const out = remplacerAttente([{ id: 'a' }, attente, ligne], 'tmp-1', ligne);
  assert.deepEqual(out.map((x) => x.id), ['a', 'abcdefghijkl']);
});

test('réponse sans identifiant : remplacement simple', () => {
  assert.deepEqual(remplacerAttente([attente], 'tmp-1', { queued: true }), [{ queued: true }]);
});

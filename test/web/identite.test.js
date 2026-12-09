// 3.2 (lot 8, AD10) : les emblèmes que le serveur accepte (shared/identite.js) sont ceux que le client sait dessiner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMBLEMES } from '../../shared/identite.js';
import { MOTIFS } from '../../web/src/core/icons.js';

test('emblèmes de l’instance : la liste du serveur est celle des emblèmes dessinés du client', () => {
  assert.deepEqual([...EMBLEMES].sort(), [...MOTIFS].sort());
});

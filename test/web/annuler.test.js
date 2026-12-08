// Pile d'annulation commune (3.0, UX6 « Annuler partout ») : annuler, rétablir, limites, portée par campagne.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pushUndo, undo, redo, undoItem, canUndo, canRedo, lastUndoLabel, lastRedoLabel, clearUndo, setUndoScope, extendLastUndo, undoLabels, onUndo, UNDO_MAX } from '../../web/src/core/undo.js';

test('annuler puis rétablir : l’action revient, et s’annule de nouveau', async () => {
  clearUndo();
  let v = 0;
  pushUndo('PV −5', () => { v += 5; }, { redo: () => { v -= 5; } });
  v -= 5;
  assert.equal(v, -5);
  assert.equal(lastUndoLabel(), 'PV −5');
  assert.equal(await undo(), 'PV −5');
  assert.equal(v, 0);
  assert.equal(canUndo(), false); assert.equal(canRedo(), true); assert.equal(lastRedoLabel(), 'PV −5');
  assert.equal(await redo(), 'PV −5');
  assert.equal(v, -5);
  assert.equal(canRedo(), false); assert.equal(canUndo(), true);
  assert.equal(await undo(), 'PV −5');
  assert.equal(v, 0);
  assert.equal(await redo(), 'PV −5');
  assert.equal(await redo(), null, 'rien à rétablir');
});

test('une action sans « redo » s’annule mais ne se rétablit pas ; une nouvelle action vide « Rétablir »', async () => {
  clearUndo();
  pushUndo('a', () => {});
  await undo();
  assert.equal(canRedo(), false);
  pushUndo('b', () => {}, { redo: () => {} });
  await undo();
  assert.equal(canRedo(), true);
  pushUndo('c', () => {});
  assert.equal(canRedo(), false, 'un nouveau geste rend le refaire caduc');
});

test('annuler une action précise (bouton de son message) même si d’autres ont suivi', async () => {
  clearUndo();
  const log = [];
  const a = pushUndo('a', () => log.push('a'), { redo: () => log.push('A') });
  pushUndo('b', () => log.push('b'));
  assert.equal(await undoItem(a), 'a');
  assert.deepEqual(log, ['a']);
  assert.equal(lastUndoLabel(), 'b');
  assert.equal(lastRedoLabel(), 'a');
  assert.equal(await undoItem(a), null, 'déjà annulée');
});

test('limites : 30 actions au plus de chaque côté ; libellés du plus récent au plus ancien', async () => {
  clearUndo();
  for (let i = 0; i < UNDO_MAX + 5; i++) pushUndo(`n${i}`, () => {}, { redo: () => {} });
  assert.equal(undoLabels().length, UNDO_MAX);
  assert.equal(undoLabels()[0], `n${UNDO_MAX + 4}`);
  assert.equal(undoLabels().at(-1), 'n5');
  for (let i = 0; i < UNDO_MAX + 3; i++) await undo();
  assert.equal(canUndo(), false);
  assert.equal(canRedo(), true);
});

test('portée : changer de campagne vide la pile ; un écran hors campagne ne la touche pas', async () => {
  clearUndo();
  setUndoScope('camp-a');
  pushUndo('x', () => {}, { redo: () => {} });
  assert.equal(setUndoScope(null), false);
  assert.equal(canUndo(), true);
  assert.equal(setUndoScope('camp-a'), false);
  assert.equal(canUndo(), true);
  await undo();
  pushUndo('y', () => {});
  assert.equal(setUndoScope('camp-b'), true);
  assert.equal(canUndo(), false); assert.equal(canRedo(), false);
});

test('extendLastUndo : l’annulation fait les deux, et le refaire n’est plus proposé ; écouteurs prévenus', async () => {
  clearUndo();
  const log = [];
  let n = 0;
  const off = onUndo(() => { n++; });
  pushUndo('prendre', () => log.push('rendre au sac'), { redo: () => log.push('reprendre') });
  assert.equal(extendLastUndo(() => log.push('rendre au butin')), true);
  await undo();
  assert.deepEqual(log, ['rendre au sac', 'rendre au butin']);
  assert.equal(canRedo(), false);
  off();
  assert.ok(n >= 2);
});

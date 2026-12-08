// Mode « une main » (3.0, UX15, chantier palette-annuler) : logique pure du bouton d'action flottant
// (web/src/core/pouce-logic.js) : action principale selon l'écran, autres actions, côté, masquage pendant la saisie.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pouceFor, sideOf, hiddenFor, ACTIONS, NO_FAB } from '../../web/src/core/pouce-logic.js';

const player = { canAct: true, hasChar: true };

test('action principale selon l\'écran : dés, PV sur la fiche, noter en soirée et au wiki, tour suivant pour le MJ', () => {
  assert.equal(pouceFor('dashboard', player).main, 'roll');
  assert.equal(pouceFor('regles', player).main, 'roll');
  for (const s of ['fiche', 'moi', 'sac']) assert.equal(pouceFor(s, player).main, 'hp', s);
  for (const s of ['session', 'wiki', 'e', 'carnet']) assert.equal(pouceFor(s, player).main, 'note', s);
  // combat : le MJ (ou qui mène le combat) passe au tour suivant ; un joueur ouvre ses PV
  assert.equal(pouceFor('combat', { canAct: true, hasChar: false, combat: { canDrive: true } }).main, 'next');
  assert.equal(pouceFor('combat', { ...player, combat: { canDrive: false } }).main, 'hp');
  assert.equal(pouceFor('combat', { canAct: true, hasChar: false, combat: { canDrive: false } }).main, 'roll');
  // fiche sans personnage (MJ) : les dés
  assert.equal(pouceFor('fiche', { canAct: true, hasChar: false }).main, 'roll');
});

test('autres actions (appui long) : sans doublon, palette toujours là, annuler seulement s\'il y a quoi annuler', () => {
  const p = pouceFor('fiche', { ...player, canUndo: true });
  assert.equal(p.main, 'hp');
  assert.deepEqual(p.more, ['roll', 'note', 'palette', 'undo']);
  assert.ok(!pouceFor('fiche', player).more.includes('undo'));
  const gm = pouceFor('combat', { canAct: true, hasChar: true, combat: { canDrive: true }, canUndo: true });
  assert.equal(gm.main, 'next');
  assert.deepEqual(gm.more, ['hp', 'roll', 'note', 'palette', 'undo']);
  // « tour suivant » n'est proposé qu'au combat, à qui le mène
  assert.ok(!pouceFor('dashboard', { ...player, combat: { canDrive: true } }).more.includes('next'));
  for (const s of ['dashboard', 'fiche', 'combat', 'wiki']) {
    const r = pouceFor(s, { ...player, canUndo: true, combat: { canDrive: true } });
    assert.equal(new Set([r.main, ...r.more]).size, 1 + r.more.length, s);
    for (const id of [r.main, ...r.more]) assert.ok(ACTIONS[id], id);
  }
});

test('invité ou campagne archivée : la palette seule (lecture), jamais d\'action qui écrit', () => {
  const g = pouceFor('fiche', { canAct: false, hasChar: false, canUndo: true });
  assert.deepEqual(g, { main: 'palette', more: [] });
});

test('jamais sur l\'écran de table ni hors d\'un écran', () => {
  assert.ok(NO_FAB.has('tv'));
  assert.equal(pouceFor('tv', player), null);
  assert.equal(pouceFor('', player), null);
  assert.equal(pouceFor(null, player), null);
});

test('côté : droite par défaut, gauche pour les gauchers', () => {
  assert.equal(sideOf({}), 'right');
  assert.equal(sideOf(null), 'right');
  assert.equal(sideOf({ oneHandSide: 'left' }), 'left');
  assert.equal(sideOf({ oneHandSide: 'nimporte' }), 'right');
});

test('caché pendant la saisie et quand le clavier du téléphone est ouvert', () => {
  assert.equal(hiddenFor({}), false);
  assert.equal(hiddenFor({ focus: { tagName: 'TEXTAREA' } }), true);
  assert.equal(hiddenFor({ focus: { tagName: 'input', type: 'text' } }), true);
  assert.equal(hiddenFor({ focus: { tagName: 'INPUT' } }), true);
  assert.equal(hiddenFor({ focus: { tagName: 'SELECT' } }), true);
  assert.equal(hiddenFor({ focus: { tagName: 'DIV', isContentEditable: true } }), true);
  assert.equal(hiddenFor({ focus: { tagName: 'INPUT', type: 'checkbox' } }), false);
  assert.equal(hiddenFor({ focus: { tagName: 'BUTTON' } }), false);
  assert.equal(hiddenFor({ vv: 400, full: 800 }), true);
  assert.equal(hiddenFor({ vv: 760, full: 800 }), false);
});

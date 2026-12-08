// 3.0 (VP30) : chiffres flottants — logique pure (regroupement, écarts de PV, type de dégâts, PV cachés respectés).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { grouper, sorteDe, typeDegats, texteDe, ecartsPv, typeRecent, FENETRE_MS } from '../../web/src/core/flottants-logique.js';

test('type de dégâts : id du moteur, noms FR/EN, soins et PV temporaires ; inconnu → null', () => {
  assert.equal(typeDegats('fire'), 'fire');
  assert.equal(typeDegats('Feu'), 'fire');
  assert.equal(typeDegats('froid'), 'cold');
  assert.equal(typeDegats('Lightning'), 'lightning');
  assert.equal(typeDegats('heal'), 'heal');
  assert.equal(typeDegats('soins'), 'heal');
  assert.equal(typeDegats('temp'), 'temp');
  assert.equal(typeDegats('banane'), null);
  assert.equal(typeDegats(null), null);
  assert.equal(sorteDe(-5, 'fire'), 'degats');
  assert.equal(sorteDe(5, null), 'soin');
  assert.equal(sorteDe(5, 'temp'), 'temp');
  assert.equal(sorteDe('Raté', null), 'texte');
});

test('regroupement : coups rapprochés sur la même cible réunis (somme, nombre, critique gardé) ; autre cible ou trop tard : nouveau chiffre', () => {
  const g = new Map();
  const a = grouper(g, { cle: 'c1', valeur: -7, type: 'slashing' }, 1000);
  assert.equal(a.nouveau, true);
  const b = grouper(g, { cle: 'c1', valeur: -11, type: 'fire', critique: true }, 1000 + FENETRE_MS - 10);
  assert.equal(b.nouveau, false);
  assert.equal(b.groupe, a.groupe);
  assert.equal(b.groupe.valeur, -18);
  assert.equal(b.groupe.n, 2);
  assert.equal(b.groupe.critique, true);
  assert.equal(b.groupe.type, 'fire', 'le coup le plus fort donne la couleur');
  assert.equal(texteDe(b.groupe), '−18');
  // autre cible : nouveau
  assert.equal(grouper(g, { cle: 'c2', valeur: -3 }, 1100).nouveau, true);
  // soin sur la même cible : sorte différente, nouveau
  const h = grouper(g, { cle: 'c1', valeur: 4 }, 1100);
  assert.equal(h.nouveau, true);
  assert.equal(texteDe(h.groupe), '+4');
  // fenêtre glissante : chaque coup prolonge le groupe
  assert.equal(grouper(g, { cle: 'c1', valeur: -2 }, 1000 + FENETRE_MS * 1.5).nouveau, false);
  // trop tard : nouveau chiffre
  assert.equal(grouper(g, { cle: 'c1', valeur: -2 }, 1000 + FENETRE_MS * 4).nouveau, true);
  // un texte ne se regroupe jamais
  assert.equal(grouper(g, { cle: 'c3', valeur: 'Raté' }, 5000).nouveau, true);
  assert.equal(grouper(g, { cle: 'c3', valeur: 'Raté' }, 5001).nouveau, true);
  // ménage des vieux groupes
  grouper(g, { cle: 'c9', valeur: -1 }, 100000);
  assert.deepEqual([...g.keys()], ['c9|degats']);
});

test('écarts de PV : dégâts (PV temporaires compris), soins, gain de PV temporaires ; PV cachés ou autre combat : rien', () => {
  const avant = { id: 'K', order: [
    { id: 'a', name: 'Gobelin', hp: { current: 12, max: 12 } },
    { id: 'b', name: 'Tobin', hp: { current: 20, max: 35, temp: 5 } },
    { id: 'c', name: 'Ogre caché', hpState: 'ok' },
    { id: 'd', name: 'Sazed', hp: { current: 10, max: 30, temp: 0 } },
  ] };
  const apres = { id: 'K', order: [
    { id: 'a', name: 'Gobelin', hp: { current: 4, max: 12 } },
    { id: 'b', name: 'Tobin', hp: { current: 17, max: 35, temp: 0 } },
    { id: 'c', name: 'Ogre caché', hpState: 'hurt' },
    { id: 'd', name: 'Sazed', hp: { current: 18, max: 30, temp: 6 } },
  ] };
  assert.deepEqual(ecartsPv(avant, apres), [
    { id: 'a', name: 'Gobelin', valeur: -8 },
    { id: 'b', name: 'Tobin', valeur: -8 },
    { id: 'd', name: 'Sazed', valeur: 8, type: 'heal' },
    { id: 'd', name: 'Sazed', valeur: 6, type: 'temp' },
  ]);
  // PV devenus cachés (le MJ coupe « PV visibles ») : pas de chiffre
  assert.deepEqual(ecartsPv(avant, { id: 'K', order: [{ id: 'a', name: 'Gobelin', hpState: 'hurt' }] }), []);
  // autre combat, premier état : rien
  assert.deepEqual(ecartsPv(avant, { ...apres, id: 'L' }), []);
  assert.deepEqual(ecartsPv(null, apres), []);
  // nouveau combattant : rien pour lui
  assert.deepEqual(ecartsPv({ id: 'K', order: [] }, apres), []);
  // PV max changés et PV pleins (montée de niveau, nouvelle forme) : pas un soin
  assert.deepEqual(ecartsPv({ id: 'K', order: [{ id: 'b', hp: { current: 20, max: 35 } }] }, { id: 'K', order: [{ id: 'b', hp: { current: 42, max: 42 } }] }), []);
});

test('type de dégâts récent : ligne « PV » d’une zone (sort de zone) pour ce combattant, dans les 10 s', () => {
  const now = Date.parse('2026-12-08T10:00:10Z');
  const combat = {
    zones: [{ name: 'Boule de feu', type: 'fire' }, { name: 'Cône de froid', type: 'cold' }],
    log: [
      { code: 'hp', t: '2026-12-08T10:00:01Z', p: { name: 'Gobelin', delta: -5, what: 'Cône de froid' } },
      { code: 'hp', t: '2026-12-08T10:00:05Z', p: { name: 'Gobelin', delta: -28, what: 'Boule de feu' } },
      { code: 'hp', t: '2026-12-08T10:00:06Z', p: { name: 'Ogre', delta: -3 } },
    ],
  };
  assert.equal(typeRecent(combat, 'Gobelin', now), 'fire');
  assert.equal(typeRecent(combat, 'Ogre', now), null);
  assert.equal(typeRecent(combat, 'Personne', now), null);
  assert.equal(typeRecent(combat, 'Gobelin', now + 20000), null, 'trop vieux');
});

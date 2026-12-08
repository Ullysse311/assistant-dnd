// 3.1 (lot 6, MJ5) atlas à plusieurs niveaux : logique pure (niveaux, graphe, fil d'Ariane, sens du zoom).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NIVEAUX, niveauDe, construireAtlas, chemin, pas } from '../../shared/atlas.js';

const C = (id, level) => ({ id, title: id.toUpperCase(), data: level ? { level } : {} });
const P = (id, parentId, entryId, x = 0.5, y = 0.5) => ({ id, parentId, title: `vers ${entryId}`, data: { entryId, x, y } });

test('niveau : choisi, sinon déduit de la grille ; inconnu ignoré', () => {
  assert.deepEqual(NIVEAUX, ['world', 'region', 'city', 'dungeon']);
  assert.equal(niveauDe({ level: 'city' }), 'city');
  assert.equal(niveauDe({ level: 'galaxie', grid: { kind: 'square' } }), 'dungeon');
  assert.equal(niveauDe({ grid: { kind: 'hex' } }), 'region');
  assert.equal(niveauDe({ gen: { type: 'region' }, grid: { kind: 'square' } }), 'region');
  assert.equal(niveauDe({}), 'region');
  assert.equal(niveauDe(null), 'region');
});

test('graphe : imbrication par les repères, enfants du plus large au plus précis, même résultat à données égales', () => {
  const cartes = [C('d', 'dungeon'), C('w', 'world'), C('r', 'region'), C('v', 'city')];
  const pins = [P('p3', 'r', 'd', 0.2, 0.3), P('p1', 'w', 'r'), P('p2', 'r', 'v'), P('p4', 'r', 'npc'), P('p5', 'r', 'r'), P('p6', 'r', 'v'), P('p7', 'x', 'd')];
  const a = construireAtlas(cartes, pins);
  assert.equal(a.v, 1);
  assert.deepEqual(a.cartes.map((c) => c.id), ['w', 'r', 'v', 'd']);
  assert.deepEqual(a.racines, ['w']);
  const r = a.cartes.find((c) => c.id === 'r');
  // la ville avant le donjon ; un repère vers une fiche (npc), vers soi-même ou en double ne fait pas de lien
  assert.deepEqual(r.enfants.map((e) => e.id), ['v', 'd']);
  assert.deepEqual(r.enfants.map((e) => e.pin), ['p2', 'p3']);
  assert.deepEqual(r.enfants[1], { id: 'd', pin: 'p3', title: 'vers d', x: 0.2, y: 0.3 });
  assert.deepEqual(a.cartes.find((c) => c.id === 'd').parents, ['r']);
  // déterministe : ordre des entrées sans effet
  assert.deepEqual(construireAtlas([...cartes].reverse(), [...pins].reverse()), a);
});

test('fil d’Ariane : par le parent le plus large ; une boucle ne fait pas tourner en rond', () => {
  const a = construireAtlas([C('w', 'world'), C('r', 'region'), C('v', 'city'), C('d', 'dungeon'), C('r2', 'region')],
    [P('1', 'w', 'r'), P('2', 'r', 'v'), P('3', 'v', 'd'), P('4', 'r2', 'd'), P('5', 'd', 'v')]);
  assert.deepEqual(chemin(a, 'd'), ['w', 'r', 'v', 'd']);
  assert.deepEqual(chemin(a, 'w'), ['w']);
  assert.deepEqual(chemin(a, 'inconnue'), []);
  const boucle = construireAtlas([C('a', 'region'), C('b', 'region')], [P('1', 'a', 'b'), P('2', 'b', 'a')]);
  assert.deepEqual(boucle.racines, []);
  assert.deepEqual(chemin(boucle, 'a'), ['b', 'a']);
});

test('sens du pas : vers une carte plus précise, plus large, ou ailleurs', () => {
  const a = construireAtlas([C('w', 'world'), C('r', 'region'), C('d', 'dungeon'), C('z', 'region')], [P('1', 'w', 'r', 0.1, 0.9), P('2', 'r', 'd')]);
  assert.deepEqual(pas(a, 'w', 'r'), { sens: 'in', pin: '1', x: 0.1, y: 0.9 });
  assert.deepEqual(pas(a, 'r', 'w'), { sens: 'out', pin: '1', x: 0.1, y: 0.9 });
  assert.equal(pas(a, 'w', 'd').sens, 'in');
  assert.equal(pas(a, 'd', 'w').sens, 'out');
  assert.equal(pas(a, 'w', 'z').sens, 'to');
});

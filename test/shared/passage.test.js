// 4.0 (finitions-c) : murs fins, fenêtres et portes fermées d'un plan arrêtent le déplacement des jetons des joueurs
// (shared/plan.js moveBlocking, stepBlocked, cellsAlong, pathBlockedAt ; shared/board.js, opération move) ; le MJ passe outre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gridInfo, cellCenter } from '../../shared/mapdata.js';
import { emptyPlan, vIndex, hIndex, moveBlocking, stepBlocked, cellsAlong, pathBlockedAt, edgeBlocksMove } from '../../shared/plan.js';
import { applyBoardOp, BoardError } from '../../shared/board.js';

const G = gridInfo({ kind: 'square', cols: 10, rows: 6, cell: 10 });
const idx = (c, r) => r * G.cols + c;
const setEdge = (pl, o, k, ch) => { const key = o === 'h' ? 'eh' : 'ev'; const a = pl[key].split(''); a[k] = ch; pl[key] = a.join(''); };
/** Deux pièces (colonnes 0–4 et 5–9) séparées par un mur fin vertical en x = 5, percé d'une ouverture en ligne 2. */
function twoRooms(door = 'd') {
  const pl = emptyPlan(G);
  for (let r = 0; r < G.rows; r++) setEdge(pl, 'v', vIndex(G, 5, r), r === 2 ? door : 'w');
  return pl;
}
const at = (c, r) => { const [x, y] = cellCenter(G, idx(c, r)); return { x, y }; };
const KEY = 'v' + vIndex(G, 5, 2);
const GM = { full: true, userId: 'gm' }, JOUEUR = { full: false, userId: 'p1', canWrite: true };
const plateau = () => ({ playersMove: true, tokens: [{ id: 'pc', k: 'pc', name: 'A', ...at(3, 2), size: 'M', ctrl: 'p1' }] });
const bloque = (e) => e instanceof BoardError && e.code === 'blocked';

test('passage : mur fin, fenêtre, porte fermée, verrouillée ou secrète arrêtent le jeton ; ouverte ou rien, non', () => {
  assert.deepEqual('_wndols'.split('').filter(edgeBlocksMove), ['w', 'n', 'd', 'l', 's']);
  assert.equal(moveBlocking(G, null), null, 'sans plan : rien ne bloque');
  assert.equal(moveBlocking(G, emptyPlan(G)), null, 'plan vide : rien ne bloque');
  assert.equal(moveBlocking(gridInfo({ kind: 'hex', cols: 10, rows: 6, cell: 10 }), twoRooms()), null, 'hexagones : pas de plan');
  for (const ch of 'dlsn') {
    const bl = moveBlocking(G, twoRooms(ch));
    assert.equal(stepBlocked(bl, idx(4, 2), idx(5, 2)), true, `porte « ${ch} »`);
  }
  const open = moveBlocking(G, twoRooms('o'));
  assert.equal(stepBlocked(open, idx(4, 2), idx(5, 2)), false, 'porte ouverte');
  assert.equal(stepBlocked(open, idx(4, 1), idx(5, 1)), true, 'le mur à côté');
  assert.equal(stepBlocked(open, idx(4, 1), idx(4, 2)), false, 'le long du mur');
  // état en jeu des portes (plateau) : ouverte par-dessus fermée, et l'inverse ; un état en jeu n'ouvre pas un mur
  assert.equal(stepBlocked(moveBlocking(G, twoRooms('d'), { [KEY]: 'o' }), idx(4, 2), idx(5, 2)), false);
  assert.equal(stepBlocked(moveBlocking(G, twoRooms('o'), { [KEY]: 'd' }), idx(4, 2), idx(5, 2)), true);
  assert.equal(stepBlocked(moveBlocking(G, twoRooms('d'), { ['v' + vIndex(G, 5, 0)]: 'o' }), idx(4, 0), idx(5, 0)), true);
});

test('passage : la diagonale passe par un coin ouvert, jamais entre deux murs qui se touchent au coin', () => {
  const bl = moveBlocking(G, twoRooms('o'));
  // par la porte ouverte, en biais : (4,2) → (5,3) passe par (5,2)
  assert.equal(stepBlocked(bl, idx(4, 2), idx(5, 3)), false);
  // (4,0) → (5,1) : mur des deux côtés
  assert.equal(stepBlocked(bl, idx(4, 0), idx(5, 1)), true);
  // coin fermé : mur vertical et mur horizontal qui se touchent au coin de (4,4)/(5,5)
  // un mur en équerre au coin commun de (4,4), (5,4), (4,5), (5,5) : le détour par (4,5) reste ouvert
  const pl = emptyPlan(G);
  setEdge(pl, 'v', vIndex(G, 5, 4), 'w'); setEdge(pl, 'h', hIndex(G, 5, 5), 'w');
  assert.equal(stepBlocked(moveBlocking(G, pl), idx(4, 4), idx(5, 5)), false, 'un seul détour fermé : le pas passe par l’autre');
  // deux murs qui se touchent au coin et ferment le coin de (4,4) : pas de faufilement
  const pl2 = emptyPlan(G);
  setEdge(pl2, 'v', vIndex(G, 5, 4), 'w'); setEdge(pl2, 'h', hIndex(G, 4, 5), 'w');
  assert.equal(stepBlocked(moveBlocking(G, pl2), idx(4, 4), idx(5, 5)), true, 'deux détours fermés');
  assert.equal(stepBlocked(bl, idx(1, 1), idx(3, 1)), true, 'deux cases qui ne se touchent pas : ce n’est pas un pas');
  assert.equal(stepBlocked(bl, idx(1, 1), idx(1, 1)), false);
});

test('passage : trait droit case à case et trajet par jalons (cases traversées pendant le glisser)', () => {
  assert.deepEqual(cellsAlong(G, idx(1, 2), idx(6, 2)), [1, 2, 3, 4, 5, 6].map((c) => idx(c, 2)));
  const diag = cellsAlong(G, idx(0, 0), idx(3, 3));
  assert.deepEqual(diag, [idx(0, 0), idx(1, 1), idx(2, 2), idx(3, 3)]);
  const biais = cellsAlong(G, idx(0, 0), idx(7, 2));
  assert.equal(biais[0], idx(0, 0)); assert.equal(biais.at(-1), idx(7, 2));
  for (let i = 1; i < biais.length; i++) { const a = biais[i - 1], b = biais[i]; assert.ok(Math.abs((a % 10) - (b % 10)) <= 1 && Math.abs(Math.floor(a / 10) - Math.floor(b / 10)) <= 1, 'de proche en proche'); }
  const bl = moveBlocking(G, twoRooms('o'));
  // tout droit à travers le mur : arrêté à la première case de l'autre côté
  assert.equal(pathBlockedAt(bl, [idx(3, 0), idx(7, 0)]), idx(5, 0));
  // par la porte ouverte (jalons du glisser) : libre
  assert.equal(pathBlockedAt(bl, [idx(3, 0), idx(4, 2), idx(5, 2), idx(7, 0)]), -1);
  assert.equal(pathBlockedAt(bl, [idx(3, 0)]), -1, 'sur place');
});

test('plateau : le jeton d’un joueur ne franchit pas une porte fermée ni un mur, il franchit la porte ouverte ; le MJ passe outre', () => {
  const ferme = { w: 100, h: 60, passage: moveBlocking(G, twoRooms('d')) };
  assert.throws(() => applyBoardOp(plateau(), { op: 'move', id: 'pc', ...at(6, 2) }, JOUEUR, ferme), bloque, 'porte fermée');
  assert.throws(() => applyBoardOp(plateau(), { op: 'move', id: 'pc', ...at(8, 5) }, JOUEUR, ferme), bloque, 'mur en biais');
  // dans sa pièce : libre
  assert.deepEqual(['x', 'y'].map((k) => applyBoardOp(plateau(), { op: 'move', id: 'pc', ...at(0, 5) }, JOUEUR, ferme).tokens[0][k]), [at(0, 5).x, at(0, 5).y]);
  // le MJ passe outre (et l'auteur de la carte : même vue complète)
  assert.equal(applyBoardOp(plateau(), { op: 'move', id: 'pc', ...at(6, 2) }, GM, ferme).tokens[0].x, at(6, 2).x);
  // porte ouverte : tout droit par la porte, ou en contournant le mur par les cases du glisser (path)
  const ouvert = { w: 100, h: 60, passage: moveBlocking(G, twoRooms('o')) };
  assert.equal(applyBoardOp(plateau(), { op: 'move', id: 'pc', ...at(6, 2) }, JOUEUR, ouvert).tokens[0].x, at(6, 2).x);
  assert.throws(() => applyBoardOp(plateau(), { op: 'move', id: 'pc', ...at(8, 5) }, JOUEUR, ouvert), bloque, 'tout droit à travers le mur');
  const b = applyBoardOp(plateau(), { op: 'move', id: 'pc', ...at(8, 5), path: [idx(4, 2), idx(5, 2), idx(6, 3)] }, JOUEUR, ouvert);
  assert.deepEqual([b.tokens[0].x, b.tokens[0].y], [at(8, 5).x, at(8, 5).y]);
  // un trajet annoncé qui passe à travers le mur ne sert à rien ; des jalons invalides sont ignorés
  assert.throws(() => applyBoardOp(plateau(), { op: 'move', id: 'pc', ...at(6, 2), path: [idx(4, 0), idx(5, 0), 'x', -1, 1e9] }, JOUEUR, ouvert), bloque);
  // sans plan qui bloque (ext.passage absent) : comme avant
  assert.equal(applyBoardOp(plateau(), { op: 'move', id: 'pc', ...at(8, 5) }, JOUEUR, { w: 100, h: 60 }).tokens[0].x, at(8, 5).x);
});

test('plateau : glisser enregistré par envois successifs (toutes les 250 ms) : chaque envoi part de la place enregistrée', () => {
  const ferme = { w: 100, h: 60, passage: moveBlocking(G, twoRooms('d')) };
  let b = plateau();
  // le doigt avance case à case vers la porte fermée : (3,2) → (4,2) accepté, puis (5,2) et (6,2) refusés
  b = applyBoardOp(b, { op: 'move', id: 'pc', ...at(4, 2), path: [idx(3, 2)] }, JOUEUR, ferme);
  assert.throws(() => applyBoardOp(b, { op: 'move', id: 'pc', ...at(5, 2), path: [idx(4, 2)] }, JOUEUR, ferme), bloque);
  // l'envoi suivant (le doigt déjà plus loin) part toujours de (4,2), la place enregistrée : refusé aussi
  assert.throws(() => applyBoardOp(b, { op: 'move', id: 'pc', ...at(6, 2), path: [idx(5, 2)] }, JOUEUR, ferme), bloque);
  assert.deepEqual([b.tokens[0].x, b.tokens[0].y], [at(4, 2).x, at(4, 2).y], 'le jeton reste devant la porte');
  // la porte ouverte en jeu par le MJ : le même envoi passe
  b = applyBoardOp(b, { op: 'door', edges: [KEY], state: 'o' }, GM);
  const ouvert = { w: 100, h: 60, passage: moveBlocking(G, twoRooms('d'), b.doors) };
  b = applyBoardOp(b, { op: 'move', id: 'pc', ...at(6, 2), path: [idx(5, 2)] }, JOUEUR, ouvert);
  assert.equal(b.tokens[0].x, at(6, 2).x);
});

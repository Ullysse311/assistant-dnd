// 3.2 (lot 10, UX9) : annonces du combat pour les lecteurs d'écran et carte au clavier (règle, gabarit), sans navigateur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { instantane, annonces } from '../../web/src/views/_combat-annonces-logic.js';
import { regleClavier, gabaritClavier } from '../../web/src/views/_carte-clavier-logic.js';
import { generate } from '../../shared/mapgen.js';
import { cellAt, cellCenter, cellName } from '../../shared/mapdata.js';
import parts from '../../web/src/i18n/parts/accessibilite-premiers-pas.js';

const ME = 'u-moi';
const combat = (patch = {}) => ({
  id: 'cb1', status: 'active', name: 'Embuscade', round: 1, turnId: 'a',
  order: [
    { id: 'a', name: 'Héroïne d’essai', ownerId: ME, hp: { current: 12, max: 20, temp: 0 }, hpState: 'ok' },
    { id: 'b', name: 'Gobelin', ownerId: null, hpState: 'ok' },
    { id: 'c', name: 'Compagnon', ownerId: 'u-autre', hpState: 'ok' },
  ],
  ...patch,
});
const cles = (l) => l.map((a) => a.cle);

test('annonces du combat : instantané filtré (mes PV seulement, à qui le tour)', () => {
  const s = instantane(combat(), ME);
  assert.equal(s.active, true);
  assert.deepEqual(s.hp, { a: [12, 20] }, 'seuls mes combattants ont des PV annoncés');
  assert.deepEqual(s.cur, { id: 'a', name: 'Héroïne d’essai', mine: true });
  assert.deepEqual(instantane(null, ME), { id: null, active: false });
  assert.equal(instantane({ id: 'x', status: 'ended' }, ME).active, false);
});

test('annonces du combat : premier passage, début, round, tour, PV, à terre, fin', () => {
  // premier passage : rien, sauf le tour d'un autre (« C'est ton tour » vient de l'alerte du tour)
  assert.deepEqual(annonces(null, instantane(combat(), ME)), []);
  assert.deepEqual(annonces(null, instantane(combat({ turnId: 'b' }), ME)), [{ cle: 'turn', p: { name: 'Gobelin' } }]);
  // début d'un combat (nommé ou non)
  const rien = instantane(null, ME);
  assert.deepEqual(cles(annonces(rien, instantane(combat({ turnId: 'b' }), ME))), ['start', 'turn']);
  assert.deepEqual(cles(annonces(rien, instantane(combat({ name: '' }), ME))), ['startAnon']);
  // tour suivant, puis nouveau round
  const t1 = instantane(combat(), ME);
  const t2 = instantane(combat({ turnId: 'b' }), ME);
  assert.deepEqual(annonces(t1, t2), [{ cle: 'turn', p: { name: 'Gobelin' } }]);
  const t3 = instantane(combat({ turnId: 'c', round: 2 }), ME);
  assert.deepEqual(cles(annonces(t2, t3)), ['round', 'turn']);
  // mon tour revient : pas de « turn » (dit par l'alerte du tour)
  assert.deepEqual(annonces(t3, instantane(combat({ turnId: 'a', round: 2 }), ME)), []);
  // PV de mon combattant (perdus puis rendus), gobelin à terre, compagnon mort
  const blesse = combat({ turnId: 'b' });
  blesse.order[0] = { ...blesse.order[0], hp: { current: 5, max: 20 } };
  const a1 = annonces(t2, instantane(blesse, ME));
  assert.deepEqual(a1, [{ cle: 'hpDown', p: { name: 'Héroïne d’essai', hp: 5, max: 20, n: 7 } }]);
  const soigne = combat({ turnId: 'b' });
  soigne.order[0] = { ...soigne.order[0], hp: { current: 9, max: 20 } };
  assert.deepEqual(cles(annonces(instantane(blesse, ME), instantane(soigne, ME))), ['hpUp']);
  const aTerre = combat({ turnId: 'b' });
  aTerre.order[1] = { ...aTerre.order[1], hpState: 'down' };
  aTerre.order[2] = { ...aTerre.order[2], hpState: 'dead' };
  assert.deepEqual(annonces(t2, instantane(aTerre, ME)), [{ cle: 'down', p: { name: 'Gobelin' } }, { cle: 'dead', p: { name: 'Compagnon' } }]);
  // déjà à terre : pas répété
  assert.deepEqual(annonces(instantane(aTerre, ME), instantane(aTerre, ME)), []);
  // fin du combat : une phrase, et rien d'autre ; un autre combat qui commence aussitôt
  assert.deepEqual(annonces(t2, rien), [{ cle: 'end', p: {} }]);
  assert.deepEqual(cles(annonces(t2, instantane(combat({ id: 'cb2', turnId: 'b' }), ME))), ['end', 'start', 'turn']);
});

test('annonces du combat : chaque phrase a son texte en français et en anglais', () => {
  for (const k of ['start', 'startAnon', 'end', 'round', 'turn', 'mine', 'mineAnon', 'hpDown', 'hpUp', 'down', 'dead', 'region']) {
    assert.ok(parts.fr[`a11y.cb.${k}`] && parts.en[`a11y.cb.${k}`], k);
  }
  assert.match(parts.fr['a11y.cb.mine'], /^C’est ton tour/);
  assert.match(parts.en['a11y.cb.mine'], /^It’s your turn/);
});

test('carte au clavier : la règle part du jeton, avance aux flèches (Maj : cinq), repart du bout à Entrée', () => {
  const m = generate({ type: 'dungeon', cols: 10, rows: 8, seed: 'k' });
  const depart = cellAt(m, ...cellCenter(m, 2 * m.cols + 3)); // D3
  assert.equal(cellName(m, depart), 'D3');
  let r = regleClavier(m, null, depart, 'ArrowRight');
  assert.equal(cellName(m, r.a), 'D3');
  assert.equal(cellName(m, r.z), 'E3');
  r = regleClavier(m, r, depart, 'ArrowDown', true);
  assert.equal(cellName(m, r.z), 'E8', 'Maj : cinq cases');
  r = regleClavier(m, r, depart, 'Enter');
  assert.deepEqual([cellName(m, r.a), cellName(m, r.z)], ['E8', 'E8'], 'Entrée : repart du bout');
  r = regleClavier(m, r, depart, 'ArrowUp');
  assert.deepEqual([cellName(m, r.a), cellName(m, r.z)], ['E8', 'E7']);
  // bord de la carte : on ne sort pas
  const coin = regleClavier(m, { a: 0, z: 0 }, 0, 'ArrowLeft');
  assert.equal(coin.z, 0);
  // une autre touche ne concerne pas la règle (le jeton choisi garde ses flèches hors des outils)
  assert.equal(regleClavier(m, r, depart, 'x'), null);
  assert.equal(regleClavier(null, r, depart, 'ArrowUp'), null);
});

test('carte au clavier : le gabarit naît sur l’origine, se déplace d’une case, tourne de 15° (pas la sphère)', () => {
  const m = generate({ type: 'dungeon', cols: 10, rows: 8, seed: 'k' });
  const o = cellCenter(m, 2 * m.cols + 3);
  let d = gabaritClavier(m, null, o, 'ArrowRight', false, { shape: 'cone', size: 15 });
  assert.equal(d.shape, 'cone');
  assert.equal(d.size, 15);
  assert.equal(d.x, o[0] + m.cell);
  assert.equal(d.y, o[1]);
  d = gabaritClavier(m, d, null, 'r');
  assert.equal(d.dir, 15);
  d = gabaritClavier(m, d, null, 'R');
  d = gabaritClavier(m, d, null, 'R');
  assert.equal(d.dir, 345, 'Maj+R : dans l’autre sens, sans sortir de 0–359');
  d = gabaritClavier(m, d, null, 'ArrowUp', true);
  assert.equal(d.y, Math.max(0, o[1] - 5 * m.cell));
  const s = gabaritClavier(m, null, o, 'r');
  assert.equal(s.dir, 0, 'une sphère ne tourne pas');
  assert.equal(gabaritClavier(m, null, null, 'ArrowUp'), null);
  assert.equal(gabaritClavier(m, d, null, 'Tab'), null);
  // carte hexagonale : d'un centre de case à l'autre
  const h = generate({ type: 'hex', cols: 8, rows: 6, seed: 'k' });
  const oh = cellCenter(h, 9);
  const dh = gabaritClavier(h, null, oh, 'ArrowRight');
  const j = cellAt(h, dh.x, dh.y);
  assert.notEqual(j, 9);
  assert.deepEqual([dh.x, dh.y], cellCenter(h, j).map((v) => Math.round(v * 10) / 10));
});

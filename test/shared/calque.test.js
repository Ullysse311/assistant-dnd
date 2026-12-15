/* 4.3 (cartographes) : logique pure de la « Carte des joueurs » (shared/calque.js) : coordonnées bornées, tracés
   simplifiés, ajout, correction par l'auteur seul, retrait par l'auteur ou un modérateur (gardé pour « Annuler »),
   masque, projection pour un lecteur, désaccords côte à côte. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CALQUE, coord, texteCalque, simplifierTrace, pointsTrace, normaliserCalque, appliquerCalque, projeterCalque,
  resumeCalque, CalqueError, pointsDe,
} from '../../shared/calque.js';

let n = 0;
const qui = (userId, moderateur = false) => ({ userId, moderateur, now: '2026-12-15T10:00:00.000Z', newId: () => `id${String(++n).padStart(4, '0')}` });
const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof CalqueError, String(e)); return e.code; } return null; };

test('coordonnées et textes bornés', () => {
  assert.equal(coord(0.123456), 0.1235);
  assert.equal(coord(-2), 0);
  assert.equal(coord('1.5'), 1);
  for (const v of [null, undefined, '', 'abc', NaN, Infinity, true]) assert.equal(coord(v), null, String(v));
  assert.equal(texteCalque('  Gué\u0000 du   Loup ', 80), 'Gué du Loup');
  assert.equal(texteCalque('a'.repeat(200), 80).length, 80);
  assert.equal(texteCalque('l1\n\n\n\nl2', 300, { lignes: true }), 'l1\n\nl2');
});

test('tracé : simplifié, doublons retirés, borné', () => {
  const droite = Array.from({ length: 50 }, (_, i) => [i / 49, 0.5]);
  assert.deepEqual(simplifierTrace(droite), [[0, 0.5], [1, 0.5]]);
  assert.deepEqual(pointsTrace([[0.1, 0.1], [0.1, 0.1], [0.2, 0.2]]), [[0.1, 0.1], [0.2, 0.2]]);
  assert.equal(pointsTrace([[0.1, 0.1], [0.1, 0.1]]), null, 'un seul point distinct');
  assert.equal(pointsTrace([[0.1, 'x'], [0.2, 0.2]]), null);
  assert.equal(pointsTrace('nope'), null);
  const zigzag = Array.from({ length: 1000 }, (_, i) => [i / 999, (i % 2) * 0.3]);
  const p = pointsTrace(zigzag);
  assert.ok(p && p.length <= CALQUE.points && p.length >= 2, `${p?.length} points`);
});

test('ajout d’un repère et d’un tracé, signés et datés', () => {
  let c = appliquerCalque(null, { op: 'add', k: 'p', x: 0.4, y: 0.6, nom: 'Tour en ruine', note: 'vue de loin', sur: false }, qui('julien')).calque;
  const r = appliquerCalque(c, { op: 'add', k: 't', g: 'riviere', pts: [[0, 0], [0.5, 0.5], [1, 0.2]] }, qui('remy'));
  c = r.calque;
  assert.equal(c.items.length, 2);
  const [p, t] = c.items;
  assert.deepEqual({ k: p.k, by: p.by, sur: p.sur, nom: p.nom, note: p.note, x: p.x, y: p.y }, { k: 'p', by: 'julien', sur: false, nom: 'Tour en ruine', note: 'vue de loin', x: 0.4, y: 0.6 });
  assert.equal(p.at, '2026-12-15T10:00:00.000Z');
  assert.equal(t.k, 't'); assert.equal(t.g, 'riviere'); assert.equal(t.by, 'remy'); assert.equal(t.sur, true);
  assert.equal(r.item.id, t.id);
  assert.equal(code(() => appliquerCalque(c, { op: 'add', k: 'p', x: 0.1, y: 0.1 }, qui('julien'))), 'nom');
  assert.equal(code(() => appliquerCalque(c, { op: 'add', k: 'p', x: 'a', y: 0.1, nom: 'x' }, qui('julien'))), 'position');
  assert.equal(code(() => appliquerCalque(c, { op: 'add', k: 't', pts: [[0, 0]] }, qui('julien'))), 'trace');
  assert.equal(code(() => appliquerCalque(c, { op: 'zap' }, qui('julien'))), 'op');
  // genre inconnu : « autre »
  assert.equal(appliquerCalque(c, { op: 'add', k: 't', g: '<b>', pts: [[0, 0], [1, 1]] }, qui('julien')).item.g, 'autre');
});

test('désaccords côte à côte : deux tracés de la même rivière restent deux éléments signés', () => {
  let c = appliquerCalque(null, { op: 'add', k: 't', g: 'riviere', pts: [[0, 0.5], [1, 0.5]] }, qui('julien')).calque;
  c = appliquerCalque(c, { op: 'add', k: 't', g: 'riviere', pts: [[0, 0.52], [1, 0.48]], sur: false }, qui('remy')).calque;
  assert.deepEqual(c.items.map((e) => e.by), ['julien', 'remy']);
  assert.deepEqual(resumeCalque(c.items), { reperes: 0, traces: 2, auteurs: 2, incertains: 1 });
});

test('correction : l’auteur seul, même le MJ ne corrige pas le repère d’un autre', () => {
  let c = appliquerCalque(null, { op: 'add', k: 'p', x: 0.4, y: 0.6, nom: 'Gué' }, qui('julien')).calque;
  const id = c.items[0].id;
  assert.equal(code(() => appliquerCalque(c, { op: 'edit', id, nom: 'Pont' }, qui('remy'))), 'auteur');
  assert.equal(code(() => appliquerCalque(c, { op: 'edit', id, nom: 'Pont' }, qui('noah', true))), 'auteur');
  assert.equal(code(() => appliquerCalque(c, { op: 'edit', id: 'inconnu1', nom: 'Pont' }, qui('julien'))), 'inconnu');
  c = appliquerCalque(c, { op: 'edit', id, nom: 'Pont', x: 0.5, sur: false, note: '' }, qui('julien')).calque;
  assert.deepEqual({ nom: c.items[0].nom, x: c.items[0].x, y: c.items[0].y, sur: c.items[0].sur, maj: c.items[0].maj, by: c.items[0].by }, { nom: 'Pont', x: 0.5, y: 0.6, sur: false, maj: '2026-12-15T10:00:00.000Z', by: 'julien' });
  assert.equal(code(() => appliquerCalque(c, { op: 'edit', id, nom: '' }, qui('julien'))), 'nom');
  // tracé retracé par son auteur
  let t = appliquerCalque(c, { op: 'add', k: 't', pts: [[0, 0], [1, 1]] }, qui('remy'));
  t = appliquerCalque(t.calque, { op: 'edit', id: t.item.id, pts: [[0, 1], [1, 0]], g: 'chemin' }, qui('remy'));
  assert.deepEqual(t.item.pts, [[0, 1], [1, 0]]);
  assert.equal(t.item.g, 'chemin');
});

test('retrait : l’auteur ou un modérateur ; « Annuler » par qui a retiré seulement', () => {
  let c = appliquerCalque(null, { op: 'add', k: 'p', x: 0.4, y: 0.6, nom: 'Gué' }, qui('julien')).calque;
  const id = c.items[0].id;
  assert.equal(code(() => appliquerCalque(c, { op: 'remove', id }, qui('remy'))), 'auteur');
  const parMj = appliquerCalque(c, { op: 'remove', id }, qui('noah', true)).calque;
  assert.equal(parMj.items.length, 0);
  assert.equal(parMj.retires[0].rb, 'noah');
  assert.equal(code(() => appliquerCalque(parMj, { op: 'restore', id }, qui('julien'))), 'retour', 'l’auteur ne remet pas ce que le MJ a retiré');
  assert.equal(appliquerCalque(parMj, { op: 'restore', id }, qui('noah', true)).calque.items.length, 1);
  const parAuteur = appliquerCalque(c, { op: 'remove', id }, qui('julien')).calque;
  const remis = appliquerCalque(parAuteur, { op: 'restore', id }, qui('julien')).calque;
  assert.deepEqual(remis.items.map((e) => e.id), [id]);
  assert.equal(remis.retires.length, 0);
  assert.equal(code(() => appliquerCalque(remis, { op: 'restore', id }, qui('julien'))), 'retour', 'pas deux fois');
});

test('masque : un modérateur seulement ; masqué, seul un modérateur écrit et lit les éléments', () => {
  let c = appliquerCalque(null, { op: 'add', k: 'p', x: 0.4, y: 0.6, nom: 'Gué' }, qui('julien')).calque;
  assert.equal(code(() => appliquerCalque(c, { op: 'mask', on: true }, qui('julien'))), 'moderateur');
  c = appliquerCalque(c, { op: 'mask', on: true }, qui('noah', true)).calque;
  assert.deepEqual(c.masque, { by: 'noah', at: '2026-12-15T10:00:00.000Z' });
  assert.equal(code(() => appliquerCalque(c, { op: 'add', k: 'p', x: 0.1, y: 0.1, nom: 'x' }, qui('julien'))), 'masque');
  assert.deepEqual(projeterCalque(c), { masque: true, items: [] });
  assert.equal(projeterCalque(c, { moderateur: true }).items.length, 1);
  c = appliquerCalque(c, { op: 'mask', on: false }, qui('noah', true)).calque;
  assert.equal(c.masque, null);
  assert.equal(projeterCalque(c).items.length, 1);
});

test('relecture tolérante et bornes', () => {
  const raw = { items: [{ id: 'abcd', k: 'p', by: 'u1', at: 'x', x: 2, y: 0.5, nom: 'A' }, { id: 'abcd', k: 'p', by: 'u1', x: 0, y: 0, nom: 'B' }, { id: '!!', by: 'u' }, { id: 'tttt', k: 't', by: 'u2', pts: [[0, 0]] }, 'zz'], masque: 'oui', retires: [{ id: 'rrrr', k: 'p', by: 'u1', x: 0, y: 0, nom: 'R' }] };
  const c = normaliserCalque(raw);
  assert.deepEqual(c.items.map((e) => [e.id, e.x, e.at]), [['abcd', 1, '']]);
  assert.equal(c.masque, null);
  assert.equal(c.retires.length, 0, 'un retrait sans auteur du retrait est oublié');
  assert.deepEqual(normaliserCalque('n’importe quoi'), { items: [], masque: null, retires: [] });
  // plein
  const plein = { items: Array.from({ length: CALQUE.items }, (_, i) => ({ id: `p${String(i).padStart(4, '0')}`, k: 'p', by: 'u', x: 0, y: 0, nom: 'x' })) };
  assert.equal(code(() => appliquerCalque(plein, { op: 'add', k: 'p', x: 0, y: 0, nom: 'y' }, qui('u'))), 'plein');
  // trop de points de tracé
  const tr = (i) => ({ id: `t${String(i).padStart(4, '0')}`, k: 't', by: 'u', pts: Array.from({ length: 200 }, (_, j) => [j / 199, (j % 2) * 0.5]) });
  const lourd = { items: Array.from({ length: CALQUE.pointsTotal / 200 }, (_, i) => tr(i)) };
  assert.equal(pointsDe(normaliserCalque(lourd).items), CALQUE.pointsTotal);
  assert.equal(code(() => appliquerCalque(lourd, { op: 'add', k: 't', pts: [[0, 0], [1, 1]] }, qui('u'))), 'points');
});

// 2.4 (lot 4, M6) salles de donjon côté client et logique partagée : fiche d'une salle dans l'éditeur (bornée,
// identifiant stable même après « annuler »), révéler une salle, détails gardés quand la carte change (déplacement,
// conversion, nouvelle génération), cases libres pour poser des jetons, validation des fiches, écran de table (cadre
// de la salle, texte à lire échappé). Sans navigateur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generate, modelToData, regenMerge } from '../../shared/mapgen.js';
import { gridInfo, rleEncode, roomCells, validateMapData, convertModel, decodeMap, encodeMap, LIMITS } from '../../shared/mapdata.js';
import { carryDetails, roomSpots, roomBox, roomById, newRoomId, roomName, hasDetails, detailsOf } from '../../shared/rooms.js';
import * as ED from '../../web/src/views/_carte-edit.js';
import { focusFrame, readHtml } from '../../web/src/views/_tv-donjon.js';
import { esc } from '../../web/src/core/util.js';

const rows = ['##########', '#....#####', '#....#####', '#.........', '#....##..#', '#######..#', '#######..#', '##########'];
const grid = { kind: 'square', cols: 10, rows: 8, cell: 40, ox: 0, oy: 0, cells: rleEncode(rows.join('')) };
const g = gridInfo(grid);
const crypt = { x: 1, y: 1, w: 4, h: 3 };
const nook = { x: 7, y: 4, w: 2, h: 3 };

test('fiche de salle dans l’éditeur : bornée, identifiant stable (même après « annuler »), révéler la salle', () => {
  const map = { id: 'dj1', version: 1, data: { grid, fog: { on: true, rev: 'h80' }, rooms: [crypt, nook], width: 400, height: 320 } };
  ED.dropEditor('dj1');
  const ed = ED.editorOf(map);
  const id = ED.setRoom(ed, 0, { name: '  Crypte  ', read: 'Une odeur de cendre.', note: 'x'.repeat(LIMITS.roomText + 50), enc: 'enc1', loot: '' });
  assert.match(id, /^r[a-z0-9]+$/);
  const r = ed.m.rooms[0];
  assert.deepEqual([r.name, r.read, r.note.length, r.enc, 'loot' in r], ['Crypte', 'Une odeur de cendre.', LIMITS.roomText, 'enc1', false]);
  assert.deepEqual([r.x, r.y, r.w, r.h], [1, 1, 4, 3], 'la géométrie ne bouge pas');
  // « annuler » retire la fiche mais garde l'identifiant : les pièges posés et l'écran de table la désignent par lui
  assert.equal(ED.undo(ed), true);
  assert.equal(ed.m.rooms[0].name, undefined);
  assert.equal(ed.m.rooms[0].id, id);
  // identifiant posé sans entrée d'historique
  const before = ed.undo.length;
  const id2 = ED.roomIdOf(ed, 1);
  assert.ok(id2 && id2 !== id && ed.undo.length === before);
  assert.equal(ED.roomIdOf(ed, 1), id2, 'toujours le même');
  assert.equal(ED.roomIdOf(ed, 5), null);
  // révéler : les cases de la salle et leur bordure, annulable ; une seconde fois ne fait rien
  const n = ED.revealRoom(ed, 0);
  const inRoom = roomCells(ed.m, crypt);
  assert.ok(n >= inRoom.length && inRoom.every((i) => ed.m.rev[i] === 'r'));
  assert.equal(ed.m.rev[nook.y * 10 + nook.x], 'h', 'l’autre salle reste cachée');
  assert.ok(ed.maskDirty && ed.revealedSince >= inRoom.length);
  assert.equal(ED.revealRoom(ed, 0), 0);
  ED.undo(ed);
  assert.ok(inRoom.every((i) => ed.m.rev[i] === 'h'));
  // enregistrée avec la carte (data du MJ) et validée par le serveur
  const data = ED.dataOf(ed);
  assert.doesNotThrow(() => validateMapData(data));
  ED.dropEditor('dj1');
});

test('validation des fiches : longueurs, identifiants uniques, rencontre liée', () => {
  const base = { grid, rooms: [crypt], width: 400, height: 320 };
  assert.doesNotThrow(() => validateMapData({ ...base, rooms: [{ ...crypt, id: 'ra', name: 'A', read: 'Lu', note: 'MJ', enc: 'e1', loot: '10 po' }] }));
  assert.throws(() => validateMapData({ ...base, rooms: [{ ...crypt, id: 'ra' }, { ...nook, id: 'ra' }] }));
  assert.throws(() => validateMapData({ ...base, rooms: [{ ...crypt, name: 'x'.repeat(LIMITS.roomName + 1) }] }));
  assert.throws(() => validateMapData({ ...base, rooms: [{ ...crypt, read: 'x'.repeat(LIMITS.roomText + 1) }] }));
  assert.throws(() => validateMapData({ ...base, rooms: [{ ...crypt, loot: 'x'.repeat(LIMITS.roomLoot + 1) }] }));
  assert.throws(() => validateMapData({ ...base, rooms: [{ ...crypt, enc: 'pas un id !' }] }));
});

test('détails gardés : déplacement, conversion de grille, nouvelle génération de même taille', () => {
  const rich = { ...crypt, id: 'rc', name: 'Crypte', read: 'Lu', note: 'MJ', enc: 'e1', loot: '30 po' };
  assert.ok(hasDetails(rich) && !hasDetails(crypt));
  assert.deepEqual(Object.keys(detailsOf(rich)).sort(), ['enc', 'id', 'loot', 'name', 'note', 'read']);
  // même géométrie : la nouvelle liste reprend la fiche ; même ordre : aussi quand la salle a bougé
  assert.equal(carryDetails([rich, nook], [{ ...nook }, { ...crypt }])[1].name, 'Crypte');
  assert.equal(carryDetails([rich], [{ x: 2, y: 2, w: 3, h: 3 }], { sameOrder: true })[0].read, 'Lu');
  assert.equal(carryDetails([rich], [{ x: 2, y: 2, w: 3, h: 3 }])[0].name, undefined, 'autre géométrie, autre salle');
  // conversion en hexagones : la fiche suit la salle (convertModel)
  const m = decodeMap({ grid, rooms: [rich, nook], width: 400, height: 320 });
  const hx = convertModel(m, 'hex');
  assert.ok(!hx.rooms?.length || hx.rooms.some((r) => r.name === 'Crypte'));
  const sq2 = convertModel(m, 'square');
  assert.equal(sq2.rooms.find((r) => r.id === 'rc')?.read, 'Lu');
  // nouvelle génération de même taille (« garder les éléments ») : les fiches des salles retrouvées restent
  const g1 = generate({ type: 'dungeon', cols: 30, rows: 20, seed: 'dj' });
  g1.rooms = g1.rooms.map((r, k) => (k === 0 ? { ...r, id: 'r0', name: 'Entrée', read: 'Bienvenue.' } : r));
  const cur = decodeMap(modelToData(g1));
  const next = generate({ type: 'dungeon', cols: 30, rows: 20, seed: 'dj' });
  const { m: out } = regenMerge(cur, next, 'items');
  assert.equal(out.rooms[0].name, 'Entrée');
  assert.equal(out.rooms[0].id, 'r0');
  assert.ok(encodeMap(out));
});

test('salles : identifiants, noms, boîte, cases libres pour poser des jetons (centre d’abord, puis autour)', () => {
  const rooms = [{ ...crypt, id: 'ra' }, nook];
  assert.deepEqual(roomById(rooms, 'ra'), { room: rooms[0], k: 0 });
  assert.equal(roomById(rooms, 'zz'), null);
  const id = newRoomId(rooms);
  assert.match(id, /^r[a-z0-9]{4,}$/);
  assert.notEqual(id, 'ra');
  assert.equal(roomName(rooms[1], 1, (n) => `Salle ${n}`), 'Salle 2');
  assert.deepEqual(roomBox(g, crypt), { x: 40, y: 40, w: 160, h: 120 });
  const cells = rows.join('');
  const spots = roomSpots(g, cells, crypt, new Set(), 3);
  assert.equal(spots.length, 3);
  assert.ok(spots.every((i) => roomCells(g, crypt).includes(i)));
  // salle pleine : les cases praticables les plus proches, hors de la salle
  const all = new Set(roomCells(g, nook));
  const more = roomSpots(g, cells, nook, all, 2);
  assert.equal(more.length, 2);
  assert.ok(more.every((i) => !all.has(i) && cells[i] === '.'));
});

test('écran de table : cadre de la salle (une case de marge), texte à lire échappé, rien sans salle montrée', () => {
  const m = { ...g, width: 400, height: 320 };
  assert.deepEqual(focusFrame(m, { focus: { x: 40, y: 40, w: 160, h: 120 } }), { x0: 0, y0: 0, x1: 240, y1: 200 });
  assert.equal(focusFrame(m, {}), null);
  assert.equal(focusFrame(m, { focus: { x: 'a' } }), null);
  const ctx = { esc, th: (k) => k, icon: () => '<svg></svg>', md: (s) => `<p>${esc(s)}</p>` };
  assert.equal(readHtml(ctx, {}), '');
  const html = readHtml(ctx, { read: { title: '<b>Crypte</b>', text: 'Une odeur <img src=x onerror=alert(1)>', at: 'x' } });
  assert.match(html, /tv-read/);
  assert.ok(!html.includes('<img') && !html.includes('<b>Crypte'), 'tout est échappé');
  assert.match(readHtml(ctx, { read: { text: 'x'.repeat(600) } }), /tv-read-long/);
});

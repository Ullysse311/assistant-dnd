// Lot 4 (M9) : vision et lumière du plateau, contre le serveur. Vue du groupe calculée côté serveur avec toute la carte
// (murs, portes, lumières, horloge, fiches) ; un joueur et l'écran de table ne reçoivent ni les jetons hors de la vue du
// groupe, ni les réglages du MJ (suivis, vision réglée, portes), ni la lumière des cases qu'ils ne voient pas ; seul le
// MJ (ou l'auteur) règle la vision ; brouillard levé au passage (version de la carte seulement si une case s'ouvre).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf, frenchLeaks } from './mcp-helpers.js';
import { rleEncode, rleDecode } from '../../shared/mapdata.js';
import { decodeSight } from '../../shared/vision.js';

let srv, P, B, cid, tobin, dwarf;
const E = () => `${B}/entries`;
// 20 × 7 cases de 10 : deux salles séparées par un mur (colonne 9) percé d'une porte (ligne 3)
const ROWS = [
  '####################',
  '#........#.........#',
  '#........#.........#',
  '#........+.........#',
  '#........#.........#',
  '#........#.........#',
  '####################',
];
const COLS = 20, N = 20 * 7;
const CELLS = ROWS.join('');
const at = (c, r) => ({ x: c * 10 + 5, y: r * 10 + 5 });
const DOOR = 3 * COLS + 9;
const grid = () => ({ kind: 'square', cols: COLS, rows: 7, cell: 10, ox: 0, oy: 0, cells: rleEncode(CELLS) });

before(async () => {
  srv = await startServer(); P = await party(srv); cid = P.cid; B = `/api/campaigns/${cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: { name: 'Tobin', vision: 'Darkvision 60 ft.' }, shareGroup: 'name' })).body.id;
  dwarf = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: { name: 'Mass Baf', species: 'dwarf' }, shareGroup: 'name' })).body.id;
});
after(async () => { await srv.close(); });

async function newMap(title, data = {}) {
  const m = (await P.gm.post(E(), { type: 'map', title, visibility: 'group', data: { grid: grid(), width: 200, height: 70, ...data } })).body;
  return { id: m.id, url: `${E()}/${m.id}/board` };
}
const ids = (b) => b.tokens.map((t) => t.id).sort();

test('vision : les jetons hors de la vue du groupe ne partent pas chez les joueurs ni à l’écran de table', async () => {
  const { gm, julien, remy, guest } = P;
  const map = await newMap('Caveau');
  const r0 = await gm.post(map.url, { op: 'add', tokens: [
    { id: 'tpc', k: 'pc', name: 'Tobin', ...at(2, 3), ctrl: julien.user.id, charId: tobin },
    { id: 'gob1', k: 'monster', name: 'Gobelin 1', ...at(7, 2), srd: 'goblin-warrior' },
    { id: 'gob2', k: 'monster', name: 'Gobelin 2', ...at(15, 3) },
    { id: 'chest', k: 'treasure', name: 'Coffre', ...at(17, 5) },
  ] });
  assert.equal(r0.status, 200, r0.text);
  // vision coupée : rien ne change (cartes existantes)
  assert.deepEqual(ids((await julien.get(map.url)).body.board), ['chest', 'gob1', 'gob2', 'tpc']);
  assert.equal((await julien.get(map.url)).body.board.sight, undefined);
  // seuls le MJ et l'auteur règlent la vision
  for (const c of [julien, guest]) assert.equal((await c.post(map.url, { op: 'vision', on: true })).status, 403);
  assert.equal((await gm.post(map.url, { op: 'vision', on: true, ambient: 'nope' })).status, 400);
  const on = await gm.post(map.url, { op: 'vision', on: true, ambient: 'dark' });
  assert.equal(on.status, 200, on.text);
  // MJ : tout, la vue du groupe, la lumière, les yeux et leur vision dans le noir (fiche de Tobin : 60 pieds)
  const g = on.body.board;
  assert.deepEqual(ids(g), ['chest', 'gob1', 'gob2', 'tpc']);
  assert.deepEqual(g.eyes, [{ id: 'tpc', dv: 60, src: 'sheet' }]);
  assert.equal(g.amb, 'dark');
  assert.ok(g.sight && g.lit, 'vue et lumière pour le MJ');
  // joueur, invité, écran de table : Tobin voit le gobelin de sa salle (vision dans le noir), pas celui derrière la porte
  const tok = (await gm.post(`${B}/display-tokens`, { label: 'TV' })).body;
  await gm.post(map.url, { op: 'settings', tv: true });
  for (const view of [(await julien.get(map.url)).body.board, (await guest.get(map.url)).body.board, (await srv.client().get(`/api/display/${tok.token}`)).body.board.board]) {
    assert.deepEqual(ids(view), ['gob1', 'tpc']);
    assert.deepEqual(view.vision, { on: true, amb: 'dark', lights: [] });
    assert.equal(view.lit, undefined); assert.equal(view.eyes, undefined);
    const s = JSON.stringify(view);
    for (const w of ['Gobelin 2', 'Coffre', 'goblin-warrior', '"dv"', '"open"', 'track']) assert.ok(!s.includes(w), `${w} ne fuit pas`);
    const lv = decodeSight(view.sight, N);
    assert.equal(lv[2 * COLS + 7], 1, 'case du gobelin vue en lumière faible (ténèbres, vision dans le noir)');
    assert.equal(lv[3 * COLS + 15], 0, 'derrière la porte fermée : non vue');
    assert.equal(lv[3 * COLS + 9], 1, 'la porte elle-même se voit');
  }
  // porte ouverte : la salle d'à côté est à 65 pieds, hors de la vision dans le noir
  assert.equal((await gm.post(map.url, { op: 'door', cell: DOOR, open: true })).status, 200);
  assert.deepEqual(ids((await julien.get(map.url)).body.board), ['gob1', 'tpc']);
  // une torche pour le gobelin : il est éclairé, donc vu ; sa lumière part chez le joueur (sans suivi)
  const lit = await gm.post(map.url, { op: 'light', light: { id: 'l1', tok: 'gob2', kind: 'torch' } });
  assert.equal(lit.status, 200, lit.text);
  assert.deepEqual(lit.body.board.vision.lights, [{ id: 'l1', kind: 'torch', bright: 20, dim: 20, tok: 'gob2' }], 'rayons de la torche du SRD');
  const jb = (await julien.get(map.url)).body.board;
  assert.deepEqual(ids(jb), ['gob2', 'gob1', 'tpc'].sort());
  assert.deepEqual(jb.vision.lights, [{ id: 'l1', kind: 'torch', bright: 20, dim: 20, tok: 'gob2' }]);
  // le coffre, éclairé par la torche (2 cases) mais hors de la ligne de vue (derrière le mur), reste caché
  assert.ok(!ids(jb).includes('chest'));
  // vision dans le noir réglée sur le jeton (remplace la fiche) : 0 → Tobin ne voit plus le gobelin de sa salle
  assert.equal((await gm.post(map.url, { op: 'eye', id: 'tpc', dv: 0 })).body.board.eyes[0].src, 'token');
  assert.ok(!ids((await julien.get(map.url)).body.board).includes('gob1'));
  await gm.post(map.url, { op: 'eye', id: 'tpc', dv: null });
  // ténèbres magiques sur le gobelin de la salle : même la vision dans le noir ne le voit plus
  await gm.post(map.url, { op: 'light', light: { id: 'dk', ...at(7, 2), kind: 'darkness' } });
  assert.ok(!ids((await julien.get(map.url)).body.board).includes('gob1'));
  await gm.post(map.url, { op: 'unlight', ids: ['dk'] });
  // lumière ambiante vive : tout ce qui est en ligne de vue (porte ouverte)
  await gm.post(map.url, { op: 'vision', ambient: 'bright' });
  assert.deepEqual(ids((await remy.get(map.url)).body.board), ['gob1', 'gob2', 'tpc'], 'le coffre reste derrière le mur');
  // un second personnage (nain : 120 pieds d'après son espèce) ajoute sa vue à celle du groupe
  await gm.post(map.url, { op: 'add', tokens: [{ id: 'tdw', k: 'pc', name: 'Mass Baf', ...at(16, 1), charId: dwarf, ctrl: remy.user.id }] });
  assert.ok(ids((await julien.get(map.url)).body.board).includes('chest'), 'vue du groupe : union des personnages');
  const eyes = (await gm.get(map.url)).body.board.eyes;
  assert.deepEqual(eyes.find((e) => e.id === 'tdw'), { id: 'tdw', dv: 120, src: 'sheet' });
  // retirer un jeton retire sa lumière
  await gm.post(map.url, { op: 'remove', ids: ['gob2'] });
  assert.deepEqual((await gm.get(map.url)).body.board.vision.lights, []);
  // l'entrée ne transporte jamais le plateau, et un PATCH ne touche pas à la vision
  const entry = (await gm.get(`${E()}/${map.id}`)).body;
  assert.equal(entry.data.board, undefined);
  await gm.patch(`${E()}/${map.id}`, { data: { ...entry.data, board: { vision: { on: false } } }, ifVersion: entry.version });
  assert.equal((await gm.get(map.url)).body.board.vision.on, true);
  await gm.post(map.url, { op: 'settings', tv: false });
});

test('vision : torches suivies par le temps qui passe et lumière du dehors selon l’heure', async () => {
  const { gm, julien } = P;
  await gm.patch(B, { settings: { clock: { day: 3, minute: 23 * 60, trackers: [{ id: 'trk1', kind: 'torch', who: 'Gobelin', end: 3 * 1440 + 23 * 60 + 60 }] } } });
  const map = await newMap('Couloir');
  await gm.post(map.url, { op: 'add', tokens: [{ id: 'tpc', k: 'pc', name: 'Tobin', ...at(2, 3), ctrl: julien.user.id }, { id: 'gob', k: 'monster', name: 'Gobelin', ...at(7, 3) }] });
  await gm.post(map.url, { op: 'vision', on: true, ambient: 'clock' });
  // 23 h : nuit, aucune lumière, pas de vision dans le noir (jeton sans fiche) → le gobelin n'est pas vu
  assert.deepEqual(ids((await julien.get(map.url)).body.board), ['tpc']);
  assert.equal((await gm.get(map.url)).body.board.amb, 'dark');
  // torche reliée au suivi « trk1 » : elle brille
  await gm.post(map.url, { op: 'light', light: { id: 'tl', tok: 'tpc', kind: 'torch', track: 'trk1' } });
  const jb = (await julien.get(map.url)).body.board;
  assert.deepEqual(ids(jb), ['gob', 'tpc']);
  assert.ok(!JSON.stringify(jb).includes('trk1'), 'le suivi reste au MJ');
  // une heure plus tard, le suivi est fini : la torche s'éteint sur le plateau
  await gm.patch(B, { settings: { clock: { day: 4, minute: 1, trackers: [{ id: 'trk1', kind: 'torch', who: 'Gobelin', end: 3 * 1440 + 23 * 60 + 60 }] } } });
  assert.deepEqual(ids((await julien.get(map.url)).body.board), ['tpc']);
  // le jour se lève (midi) : lumière vive dehors
  await gm.patch(B, { settings: { clock: { day: 4, minute: 12 * 60, trackers: [] } } });
  assert.deepEqual(ids((await julien.get(map.url)).body.board), ['gob', 'tpc']);
  assert.equal((await gm.get(map.url)).body.board.amb, 'bright');
});

test('vision : le brouillard se lève au passage des personnages (version de la carte seulement si une case s’ouvre)', async () => {
  const { gm, julien } = P;
  const map = await newMap('Crypte', { fog: { on: true, rev: rleEncode('h'.repeat(N)) } });
  await gm.post(map.url, { op: 'add', tokens: [{ id: 'tpc', k: 'pc', name: 'Tobin', ...at(2, 3), ctrl: julien.user.id, charId: tobin }, { id: 'gob', k: 'monster', name: 'Gobelin', ...at(6, 3) }] });
  await gm.post(map.url, { op: 'settings', playersMove: true });
  const v0 = (await gm.get(`${E()}/${map.id}`)).body.version;
  // vision sans « au passage » : le brouillard ne bouge pas ; le gobelin, vu mais sous le brouillard, reste caché
  await gm.post(map.url, { op: 'vision', on: true, ambient: 'dark' });
  assert.equal((await gm.get(`${E()}/${map.id}`)).body.version, v0);
  const jb0 = (await julien.get(map.url)).body.board;
  assert.deepEqual(ids(jb0), ['tpc']);
  assert.ok(!decodeSight(jb0.sight, N).some(Boolean), 'aucune case vue sous le brouillard');
  // « au passage » : tout ce que voit Tobin se dégage (version suivante de la carte)
  const r = await gm.post(map.url, { op: 'vision', reveal: true });
  assert.ok(r.body.opened > 10, `cases ouvertes : ${r.body.opened}`);
  const e1 = (await julien.get(`${E()}/${map.id}`)).body;
  assert.equal(e1.version, v0 + 1);
  const rev1 = rleDecode(e1.data.fog.rev, N, 'hr');
  assert.equal(rev1[3 * COLS + 6], 'r'); assert.equal(rev1[3 * COLS + 12], 'h', 'au-delà de la porte fermée : toujours caché');
  assert.deepEqual(ids((await julien.get(map.url)).body.board), ['gob', 'tpc']);
  // le joueur déplace son jeton : rien de nouveau à voir → la carte ne change pas de version
  const m2 = await julien.post(map.url, { op: 'move', id: 'tpc', ...at(3, 3) });
  assert.equal(m2.status, 200, m2.text);
  assert.equal(m2.body.opened, undefined);
  assert.equal((await gm.get(`${E()}/${map.id}`)).body.version, v0 + 1);
  // porte ouverte par le MJ, puis le jeton s'avance : la salle d'à côté s'ouvre (version suivante)
  await gm.post(map.url, { op: 'door', cell: DOOR, open: true });
  const v2 = (await gm.get(`${E()}/${map.id}`)).body.version;
  const m3 = await julien.post(map.url, { op: 'move', id: 'tpc', ...at(8, 3) });
  assert.ok(m3.body.opened > 0);
  const e3 = (await julien.get(`${E()}/${map.id}`)).body;
  assert.equal(e3.version, v2 + 1);
  assert.equal(rleDecode(e3.data.fog.rev, N, 'hr')[3 * COLS + 12], 'r');
  // un monstre qui bouge ne lève rien
  const m4 = await gm.post(map.url, { op: 'move', id: 'gob', ...at(5, 4) });
  assert.equal(m4.body.opened, undefined);
});

test('vision : carte sans grille refusée, lumière invalide refusée, invité sans écriture', async () => {
  const { gm, guest } = P;
  const plain = (await gm.post(E(), { type: 'map', title: 'Image seule', visibility: 'group', data: { width: 100, height: 100 } })).body;
  const url = `${E()}/${plain.id}/board`;
  assert.equal((await gm.post(url, { op: 'vision', on: true })).status, 400);
  const map = await newMap('Salle');
  await gm.post(map.url, { op: 'add', tokens: [{ id: 'a', k: 'pc', name: 'A', ...at(2, 2) }] });
  assert.equal((await gm.post(map.url, { op: 'light', light: { id: 'x', kind: 'custom', bright: 0, dim: 0, ...at(1, 1) } })).status, 400, 'rayon nul');
  assert.equal((await gm.post(map.url, { op: 'light', light: { id: 'x', tok: 'nobody', kind: 'torch' } })).status, 400, 'jeton inconnu');
  assert.equal((await gm.post(map.url, { op: 'light', light: { id: 'x', kind: 'torch', x: 9999, y: 5 } })).status, 400, 'hors de la carte');
  assert.equal((await guest.post(map.url, { op: 'door', cell: DOOR, open: true })).status, 403);
});

test('vision : le connecteur Claude décrit la lumière (MJ : tout ; « comme les joueurs » : seulement ce que voit le groupe)', async () => {
  const { gm, julien } = P;
  const map = await newMap('Crypte');
  await gm.post(map.url, { op: 'add', tokens: [
    { id: 'tpc', k: 'pc', name: 'Tobin', ...at(2, 3), ctrl: julien.user.id, charId: tobin },
    { id: 'gob', k: 'monster', name: 'Gobelin caché', ...at(15, 3) },
  ] });
  await gm.post(map.url, { op: 'vision', on: true, ambient: 'dark', reveal: false });
  await gm.post(map.url, { op: 'light', light: { id: 'tor', tok: 'tpc', kind: 'torch' } });
  await gm.post(map.url, { op: 'light', light: { id: 'fl', kind: 'continual', ...at(16, 2) } });
  const clients = [];
  try {
    for (const u of ['noah', 'julien']) { const { tokens } = await connectAs(srv, u); clients.push(await mcpClient(srv.base, tokens.access_token)); }
    const [mgm, mj] = clients;
    const full = textOf(await mgm.callTool({ name: 'get_map', arguments: { map_id: map.id } }));
    assert.match(full, /## Vision et lumière/);
    assert.match(full, /lumière ambiante : ténèbres/);
    assert.match(full, /Le groupe voit par : Tobin \(vision dans le noir 60 ft\)/);
    assert.match(full, /Torche — portée par Tobin — vive 20 ft, faible \+20 ft/);
    assert.match(full, /Flamme éternelle — posée en /);
    assert.match(full, /Cases vues par le groupe : \d+/);
    // comme les joueurs : ni le gobelin derrière le mur, ni la flamme posée dans la salle qu'ils ne voient pas
    const players = textOf(await mgm.callTool({ name: 'get_map', arguments: { map_id: map.id, as_players: true } }));
    assert.ok(!players.includes('Gobelin caché') && !players.includes('Flamme éternelle') && !players.includes('voit par'), players);
    assert.match(players, /Torche — portée par Tobin/);
    const mine = textOf(await mj.callTool({ name: 'get_map', arguments: { map_id: map.id } }));
    assert.ok(!mine.includes('Gobelin caché') && !mine.includes('Flamme éternelle'), mine);
    assert.match(mine, /Vision et lumière/);
    // en anglais : termes du SRD, aucun mot français
    await julien.patch('/api/me', { lang: 'en' });
    try {
      const en = textOf(await mj.callTool({ name: 'get_map', arguments: { map_id: map.id } }));
      assert.match(en, /## Vision and light/);
      assert.match(en, /Torch — carried by Tobin — bright 20 ft, dim \+20 ft/);
      const vis = en.slice(en.indexOf('## Vision and light'));
      assert.deepEqual(frenchLeaks(vis), []);
    } finally { await julien.patch('/api/me', { lang: 'fr' }); }
  } finally { for (const c of clients) await c.close().catch(() => {}); }
});

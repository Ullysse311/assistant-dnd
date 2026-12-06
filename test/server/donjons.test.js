// 2.4 (lot 4, M6 + M8) salles de donjon et pièges : catalogue selon la version de règles, pièges maison gardés,
// fiches de salle jamais servies aux joueurs, donjon d'une carte (MJ et auteur seulement, jamais écrit par PATCH ni
// servi avec la carte), jeton de piège caché, déclenchement hors combat (demande de jet, dégâts dans le mot), écran de
// table (texte à lire, cadre de la salle), « Lancer la rencontre » (jetons dans la salle) et son annulation.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf, frenchLeaks } from './mcp-helpers.js';
import { rleEncode, gridInfo, cellAt, roomCells } from '../../shared/mapdata.js';

let srv, P, B, map, tobin;
// 10 × 8 cases carrées : roche, une salle de 4 × 3 cases de sol (colonnes 1-4, lignes 1-3), un couloir, une petite salle
const rows = ['##########', '#....#####', '#....#####', '#.........', '#....##..#', '#######..#', '#######..#', '##########'];
const grid = { kind: 'square', cols: 10, rows: 8, cell: 40, ox: 0, oy: 0, cells: rleEncode(rows.join('')) };
const g = gridInfo(grid);
const crypt = { x: 1, y: 1, w: 4, h: 3, id: 'rcrypt', name: 'Crypte des gardiens', note: 'Les gobelins dorment ici.', read: 'Une odeur de cendre froide flotte dans la salle.', loot: '30 po' };
const nook = { x: 7, y: 4, w: 2, h: 3 };
const D = (c) => c.get(`${B}/entries/${map}/dungeon`);
const op = (c, body) => c.post(`${B}/entries/${map}/dungeon`, body);

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: { name: 'Tobin', level: 3 }, shareGroup: 'full' })).body.id;
  const m = await P.gm.post(`${B}/entries`, { type: 'map', title: 'Crypte', visibility: 'group', data: { grid, fog: { on: true, rev: 'h80' }, rooms: [crypt, nook], width: 400, height: 320 } });
  assert.equal(m.status, 201, m.text);
  map = m.body.id;
});
after(async () => { await srv.close(); });

test('catalogue : les 8 pièges du SRD 5.2.1 avec leur texte ; SRD 5.1 pour une campagne en règles 2014 ; MJ seulement', async () => {
  const c = await P.gm.get(`${B}/traps`);
  assert.equal(c.status, 200, c.text);
  assert.equal(c.body.edition, '2024');
  assert.equal(c.body.items.length, 8);
  const pit = c.body.items.find((t) => t.ref === 'srd:hidden-pit');
  assert.ok(pit.text.startsWith('**Hidden Pit** Nuisance Trap'));
  assert.equal(pit.tiers.length, 4);
  assert.equal((await P.julien.get(`${B}/traps`)).status, 403);
  assert.equal((await P.guest.get(`${B}/traps`)).status, 403);
  assert.equal((await P.gm.patch(B, { settings: { ruleset: 'srd51' } })).status, 200);
  const c14 = (await P.gm.get(`${B}/traps`)).body;
  assert.equal(c14.edition, '2014');
  assert.equal(c14.items.length, 11);
  assert.ok(c14.items.find((t) => t.id === 'locking-pit').text.startsWith('**_Locking Pit_**'));
  await P.gm.patch(B, { settings: { ruleset: 'srd52' } });
});

test('pièges maison : entrée « trap » du MJ, données validées, jamais écrites par les routes communes', async () => {
  const bad = await P.gm.post(`${B}/traps`, { name: '' });
  assert.equal(bad.status, 400);
  const r = await P.gm.post(`${B}/traps`, { name: 'Dalle glissante', trigger: 'Marcher sur la dalle', checks: [{ k: 'detect', skill: 'perception', dc: 12 }], tiers: [{ save: { ab: 'dex', dc: 12 }, dmg: [{ dice: '2d6', type: 'bludgeoning' }] }], onSave: 'none', conds: [{ id: 'prone' }] });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.ref, `hb:${r.body.entryId}`);
  assert.equal(r.body.tiers[0].dmg[0].avg, 7);
  const e = (await P.gm.get(`${B}/entries/${r.body.entryId}`)).body;
  assert.deepEqual([e.type, e.visibility, e.title], ['trap', 'gm', 'Dalle glissante']);
  assert.equal((await P.julien.get(`${B}/entries/${r.body.entryId}`)).status, 404, 'secret du MJ');
  assert.equal((await P.julien.post(`${B}/traps`, { name: 'x' })).status, 403);
  assert.equal((await P.gm.post(`${B}/entries`, { type: 'trap', title: 'Triche', visibility: 'gm', data: {} })).status, 403);
  assert.equal((await P.gm.patch(`${B}/entries/${r.body.entryId}`, { data: { tiers: 'x' } })).status, 403);
  const u = await P.gm.put(`${B}/traps/${r.body.entryId}`, { name: 'Dalle huilée', tiers: [{ save: { ab: 'dex', dc: 14 } }] });
  assert.equal(u.status, 200, u.text);
  assert.equal(u.body.name, 'Dalle huilée');
  assert.equal(u.body.tiers[0].save.dc, 14);
  assert.equal((await P.gm.get(`${B}/traps`)).body.homebrew.length, 1);
  assert.equal((await P.gm.del(`${B}/traps/${r.body.entryId}`)).status, 200);
  assert.equal((await P.gm.get(`${B}/traps`)).body.homebrew.length, 0);
});

test('fiches de salle : bornées à l’écriture, gardées pour le MJ, jamais servies aux joueurs', async () => {
  const gm = (await P.gm.get(`${B}/entries/${map}`)).body;
  assert.deepEqual(gm.data.rooms[0], crypt);
  const pl = (await P.julien.get(`${B}/entries/${map}`)).body;
  assert.equal(pl.data.rooms, undefined);
  assert.ok(!JSON.stringify(pl).includes('cendre'));
  const long = await P.gm.patch(`${B}/entries/${map}`, { data: { ...gm.data, rooms: [{ ...crypt, read: 'x'.repeat(2001) }] } });
  assert.equal(long.status, 400);
  const dup = await P.gm.patch(`${B}/entries/${map}`, { data: { ...gm.data, rooms: [crypt, { ...nook, id: 'rcrypt' }] } });
  assert.equal(dup.status, 400, 'identifiant de salle unique');
});

test('donjon d’une carte : MJ et auteur seulement ; un piège posé avec un jeton caché ; jamais écrit par PATCH', async () => {
  assert.equal((await D(P.julien)).status, 403);
  assert.equal((await op(P.julien, { op: 'trapAdd', ref: 'srd:hidden-pit' })).status, 403);
  assert.equal((await op(P.guest, { op: 'trapAdd', ref: 'srd:hidden-pit' })).status, 403);
  assert.equal((await op(P.gm, { op: 'trapAdd', ref: 'srd:nope' })).status, 400);
  assert.equal((await op(P.gm, { op: 'trapAdd', ref: 'srd:hidden-pit', room: 'rnope' })).status, 400);
  const v0 = (await P.gm.get(`${B}/entries/${map}`)).body.version;
  const a = await op(P.gm, { op: 'trapAdd', ref: 'srd:hidden-pit', room: 'rcrypt', token: true });
  assert.equal(a.status, 200, a.text);
  const p = a.body.trap;
  assert.equal(p.tier, 0, 'tranche du groupe (niveau 3)');
  assert.equal(p.room, 'rcrypt');
  assert.ok(p.tok);
  assert.ok(roomCells(g, crypt).includes(p.y * 10 + p.x), 'jeton dans la salle');
  const board = (await P.gm.get(`${B}/entries/${map}/board`)).body.board;
  const tok = board.tokens.find((t) => t.id === p.tok);
  assert.deepEqual([tok.k, tok.hidden, tok.name], ['trap', true, 'Hidden Pit']);
  assert.ok(!(await P.julien.get(`${B}/entries/${map}/board`)).body.board.tokens.some((t) => t.id === p.tok), 'caché aux joueurs');
  assert.equal((await P.gm.get(`${B}/entries/${map}`)).body.version, v0, 'l’éditeur ouvert n’est pas dérangé');
  // « tout montrer » laisse le piège caché
  await P.gm.post(`${B}/entries/${map}/board`, { op: 'reveal' });
  assert.equal((await P.gm.get(`${B}/entries/${map}/board`)).body.board.tokens.find((t) => t.id === p.tok).hidden, true);
  // la carte servie ne porte pas le donjon ; un PATCH ne l'écrit pas
  const e = (await P.gm.get(`${B}/entries/${map}`)).body;
  assert.equal(e.data.dungeon, undefined);
  await P.gm.patch(`${B}/entries/${map}`, { data: { ...e.data, dungeon: { traps: [] } } });
  assert.equal((await D(P.gm)).body.traps.length, 1);
  // état, tranche, journal
  const u = await op(P.gm, { op: 'trapUpdate', id: p.id, patch: { st: 'found', tier: 2, note: 'Sous la dalle fendue' } });
  assert.equal(u.status, 200, u.text);
  assert.deepEqual([u.body.trap.st, u.body.trap.tier, u.body.trap.note, u.body.trap.log.at(-1).k], ['found', 2, 'Sous la dalle fendue', 'found']);
  const l = await op(P.gm, { op: 'trapLog', id: p.id, k: 'search', req: 'abc123', dc: 15 });
  assert.equal(l.body.trap.log.at(-1).req, 'abc123');
  // retiré : son jeton aussi
  const rm = await op(P.gm, { op: 'trapRemove', id: p.id });
  assert.equal(rm.body.traps.length, 0);
  assert.ok(!(await P.gm.get(`${B}/entries/${map}/board`)).body.board.tokens.some((t) => t.id === p.tok));
});

test('déclencher hors combat : dégâts tirés par le serveur, sauvegarde demandée, dégâts dans le mot ; le piège est épuisé', async () => {
  const a = (await op(P.gm, { op: 'trapAdd', ref: 'srd:collapsing-roof', room: 'rcrypt', tier: 0 })).body.trap;
  assert.equal((await op(P.julien, { op: 'trapTrigger', id: a.id, targets: [tobin] })).status, 403);
  const t = await op(P.gm, { op: 'trapTrigger', id: a.id, targets: [tobin] });
  assert.equal(t.status, 200, t.text);
  assert.ok(t.body.roll.total >= 2 && t.body.roll.total <= 20, '2d10');
  assert.equal(t.body.roll.expr, '2d10');
  assert.equal(t.body.trap.st, 'spent');
  const last = t.body.trap.log.at(-1);
  assert.deepEqual([last.k, last.ab, last.dc, last.onSave, last.chars], ['trigger', 'dex', 13, 'half', [tobin]]);
  const reqs = (await P.julien.get(`${B}/roll-requests`)).body.items;
  const rq = reqs.find((x) => x.id === t.body.request.id);
  assert.ok(rq, 'le joueur reçoit la demande');
  assert.deepEqual([rq.check.type, rq.check.id, rq.dc], ['save', 'dex', 13]);
  assert.match(rq.note, new RegExp(`^Collapsing Roof: ${t.body.roll.total} Bludgeoning, half on a success$`));
  // une statue de feu se réarme ; une fosse sans sauvegarde : pas de demande
  const s = (await op(P.gm, { op: 'trapAdd', ref: 'srd:fire-casting-statue' })).body.trap;
  assert.equal((await op(P.gm, { op: 'trapTrigger', id: s.id, targets: [tobin] })).body.trap.st, 'armed');
  const pit = (await op(P.gm, { op: 'trapAdd', ref: 'srd:spiked-pit', tier: 1 })).body.trap;
  const pt = (await op(P.gm, { op: 'trapTrigger', id: pit.id, targets: [tobin] })).body;
  assert.equal(pt.request, null);
  assert.equal(pt.roll.expr, '3d6+3d8');
  assert.equal((await op(P.gm, { op: 'trapTrigger', id: pit.id, targets: ['inconnu'] })).status, 400);
});

test('écran de table : la salle révélée et son texte à lire, seulement envoyés par le MJ, sur une carte publiée', async () => {
  const tv = (await P.gm.post(`${B}/display-tokens`, { label: 'TV' })).body.token;
  const view = async () => (await srv.client().get(`/api/display/${tv}`)).body;
  assert.equal((await view()).board, null);
  assert.equal((await op(P.julien, { op: 'tv', room: 'rcrypt', text: true })).status, 403);
  // révéler la salle (éditeur du MJ : brouillard) puis l'envoyer à l'écran
  const e = (await P.gm.get(`${B}/entries/${map}`)).body;
  const rev = 'h'.repeat(80).split('');
  for (const i of roomCells(g, crypt)) rev[i] = 'r';
  await P.gm.patch(`${B}/entries/${map}`, { data: { ...e.data, fog: { on: true, rev: rleEncode(rev.join('')) } } });
  const r = await op(P.gm, { op: 'tv', room: 'rcrypt', text: true, title: true });
  assert.equal(r.status, 200, r.text);
  const v = await view();
  assert.equal(v.board.id, map);
  assert.deepEqual(v.board.read.text, crypt.read);
  assert.equal(v.board.read.title, crypt.name);
  assert.deepEqual(v.board.focus, { x: 40, y: 40, w: 160, h: 120 });
  assert.ok(!JSON.stringify(v).includes('gobelins dorment'), 'la description du MJ ne part jamais à l’écran');
  assert.equal(v.board.data.rooms, undefined);
  // sans texte : le cadre seulement ; retirer le texte
  await op(P.gm, { op: 'tv', room: 'rcrypt' });
  assert.equal((await view()).board.read, undefined);
  await op(P.gm, { op: 'tv', room: 'rcrypt', text: true });
  await op(P.gm, { op: 'tvClear' });
  const after = await view();
  assert.equal(after.board.read, undefined);
  assert.equal(after.board.focus, undefined);
  // une carte privée ne va pas à l'écran
  const priv = (await P.gm.post(`${B}/entries`, { type: 'map', title: 'Plan secret', visibility: 'gm', data: { grid, rooms: [crypt] } })).body;
  assert.equal((await P.gm.post(`${B}/entries/${priv.id}/dungeon`, { op: 'tv', room: 'rcrypt' })).status, 400);
});

test('lancer la rencontre d’une salle : combat, jetons dans la salle, personnages reliés ; annuler remet tout', async () => {
  const enc = (await P.gm.post(`${B}/entries`, { type: 'encounter', title: 'Gardiens gobelins', visibility: 'private', data: { monsters: [{ srd: 'goblin-warrior', count: 2 }, { srd: 'ogre', count: 1 }], status: 'ready' } })).body;
  // le jeton de Tobin est déjà sur la carte (couloir)
  await P.gm.post(`${B}/entries/${map}/board`, { op: 'add', tokens: [{ id: 'ktobin', k: 'pc', name: 'Tobin', x: 260, y: 140, charId: tobin }] });
  assert.equal((await op(P.gm, { op: 'encounter', room: 'rcrypt' })).status, 400, 'aucune rencontre liée');
  const e = (await P.gm.get(`${B}/entries/${map}`)).body;
  await P.gm.patch(`${B}/entries/${map}`, { data: { ...e.data, rooms: [{ ...crypt, enc: enc.id }, nook] } });
  assert.equal((await op(P.julien, { op: 'encounter', room: 'rcrypt' })).status, 403);
  const r = await op(P.gm, { op: 'encounter', room: 'rcrypt', chars: [tobin] });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.combat.created, true);
  assert.equal(r.body.placed, 3);
  assert.equal(r.body.linked, 1);
  const combat = (await P.gm.get(`${B}/combat`)).body.current;
  assert.equal(combat.order.length, 4);
  const board = (await P.gm.get(`${B}/entries/${map}/board`)).body.board;
  const placed = board.tokens.filter((t) => t.combatantId && t.k === 'monster');
  assert.equal(placed.length, 3);
  const inside = new Set(roomCells(g, crypt));
  for (const t of placed.filter((x) => x.size !== 'L')) assert.ok(inside.has(cellAt(g, t.x, t.y)), `${t.name} dans la salle`);
  assert.equal(placed.find((t) => t.srd === 'ogre').size, 'L');
  assert.ok(board.tokens.find((t) => t.id === 'ktobin').combatantId, 'Tobin relié à son combattant');
  assert.equal((await P.gm.get(`${B}/entries/${enc.id}`)).body.data.status, 'used');
  // déjà un combat : 409 sans merge
  assert.equal((await op(P.gm, { op: 'encounter', room: 'rcrypt' })).status, 409);
  const u = await op(P.gm, { op: 'encounterUndo' });
  assert.equal(u.status, 200, u.text);
  assert.deepEqual(u.body.undone, { tokens: 3, ended: true });
  assert.equal((await P.gm.get(`${B}/combat`)).body.current, null);
  assert.equal((await P.gm.get(`${B}/entries/${map}/board`)).body.board.tokens.filter((t) => t.k === 'monster').length, 0);
  assert.equal((await P.gm.get(`${B}/entries/${enc.id}`)).body.data.status, 'ready');
  assert.equal((await op(P.gm, { op: 'encounterUndo' })).status, 400);
});

test('connecteur Claude : list_traps, place_trap, get_room (MJ seulement, anglais sans français)', async () => {
  // le MJ en anglais (la langue du connecteur suit celle du compte), le joueur en français
  assert.equal((await P.gm.patch('/api/me', { lang: 'en' })).status, 200);
  const M = {};
  for (const u of ['noah', 'julien']) M[u] = await mcpClient(srv.base, (await connectAs(srv, u)).tokens.access_token);
  try {
    const call = (who, name, args = {}) => M[who].callTool({ name, arguments: args });
    const { tools } = await M.noah.listTools();
    const by = Object.fromEntries(tools.map((t) => [t.name, t]));
    assert.equal(by.place_trap.title, 'Place a trap on a map (GM)');
    assert.equal((await M.julien.listTools()).tools.find((t) => t.name === 'place_trap').title, 'Poser un piège sur une carte (MJ)');
    for (const n of ['list_traps', 'place_trap', 'get_room']) assert.ok(by[n]?.title && by[n].description.length > 60, n);
    assert.equal(by.list_traps.annotations.readOnlyHint, true);
    assert.equal(by.place_trap.annotations.readOnlyHint, false);
    const outs = [];
    const okCall = async (name, args) => { const r = await call('noah', name, args); assert.ok(!r.isError, `${name} : ${textOf(r)}`); outs.push([name, textOf(r)]); return r; };
    const cat = textOf(await okCall('list_traps', {}));
    assert.match(cat, /Collapsing Roof \(`srd:collapsing-roof`\)/);
    const roof = textOf(await okCall('list_traps', { trap: 'Collapsing Roof' }));
    assert.match(roof, /DC 11 Perception/);
    assert.match(roof, /Tier 4: Deadly · levels 17–20 · DC 19 Dexterity Saving Throw · 99 \(18d10\) Bludgeoning/);
    // la petite salle n'a pas d'identifiant : il est posé et enregistré avec la carte
    const placed = await okCall('place_trap', { map_id: map, trap: 'srd:poisoned-needle', room: '2', tier: 2 });
    assert.match(textOf(placed), /Trap placed: \*\*Poisoned Needle\*\*/);
    assert.match(textOf(placed), /Hidden token placed on the board/);
    const e = (await P.gm.get(`${B}/entries/${map}`)).body;
    assert.ok(e.data.rooms[1].id, 'identifiant posé');
    const p = placed.structuredContent.trap;
    assert.equal(p.room, e.data.rooms[1].id);
    assert.equal(p.tier, 1);
    const list = textOf(await okCall('get_room', { map_id: map }));
    assert.match(list, /1\. Crypte des gardiens \(4 × 3, B2/);
    const crypte = textOf(await okCall('get_room', { map_id: map, room: 'Crypte des gardiens' }));
    assert.match(crypte, /> Une odeur de cendre froide/);
    assert.match(crypte, /Description \(GM\): Les gobelins dorment ici\./);
    const nook2 = textOf(await okCall('get_room', { map_id: map, room: '2' }));
    assert.match(nook2, /Poisoned Needle/);
    assert.match(textOf(await okCall('list_traps', { map_id: map })), /Poisoned Needle .*armed/);
    // joueur : refusé partout ; case inconnue : rien n'est posé
    for (const [n, a] of [['list_traps', {}], ['get_room', { map_id: map }], ['place_trap', { map_id: map, trap: 'srd:hidden-pit', cell: 'B2' }]]) {
      const r = await call('julien', n, a);
      assert.equal(r.isError, true, `${n} : ${textOf(r)}`);
    }
    const before = (await D(P.gm)).body.traps.length;
    assert.equal((await call('noah', 'place_trap', { map_id: map, trap: 'srd:hidden-pit', cell: 'Z99' })).isError, true);
    assert.equal((await D(P.gm)).body.traps.length, before);
    const allow = ['Crypte des gardiens', 'Une odeur de cendre froide flotte dans la salle.', 'Les gobelins dorment ici.', '30 po', 'Crypte'];
    for (const [name, text] of outs) assert.deepEqual(frenchLeaks(text, allow), [], `texte français dans ${name}`);
  } finally {
    for (const c of Object.values(M)) await c.close().catch(() => {});
    await P.gm.patch('/api/me', { lang: 'fr' });
  }
});

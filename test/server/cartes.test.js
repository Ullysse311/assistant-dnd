// Cartes (chantier D) : projection du brouillard côté serveur, tests de fuite (API, recherche, révisions, export,
// connecteur), garde-fous d'écriture (page commune, données illisibles), image d'origine protégée, annonce.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { generate, modelToData } from '../../shared/mapgen.js';
import { rleDecode, rleEncode, decodeMap, UNKNOWN } from '../../shared/mapdata.js';
import { projectEntryData, fullMapView } from '../../server/services/cartes.js';

let srv, P, custom;
before(async () => {
  srv = await startServer(); P = await party(srv);
  // un 4e membre pour la visibilité « choisis »
  const inv = (await P.gm.post(`/api/campaigns/${P.cid}/invites`, { role: 'player' })).body;
  custom = srv.client();
  const r = await custom.post(`/api/invites/${inv.token}/accept`, { username: 'sarah', password: 'motdepasse-solide', displayName: 'Sarah' });
  custom.user = r.body.user;
});
after(async () => { await srv.close(); });

const E = (cid) => `/api/campaigns/${cid}/entries`;
const SEED = 'graine-secrete-7';
/** Donjon généré, quelques cases révélées (la première salle), étiquette MJ et note secrète. */
function dungeonData() {
  const m = generate({ type: 'dungeon', cols: 40, rows: 30, density: 0.6, seed: SEED });
  const room = m.rooms[0];
  const rev = m.rev.split('');
  for (let y = room.y - 1; y <= room.y + room.h; y++) for (let x = room.x - 1; x <= room.x + room.w; x++) rev[y * m.cols + x] = 'r';
  m.rev = rev.join('');
  m.labels.push({ id: 'lpub', x: (room.x + 1) * m.cell, y: (room.y + 1) * m.cell, text: 'Salle des gardes', size: 2 });
  m.labels.push({ id: 'lhid', x: (m.cols - 2) * m.cell, y: (m.rows - 2) * m.cell, text: 'Trésor caché du roi', size: 2 });
  m.notes = { [room.y * m.cols + room.x]: 'Note secrète : piège à fléchettes' };
  m.symbols.push({ id: 'shid', i: (m.rows - 2) * m.cols + (m.cols - 2), s: 'chest' });
  return { m, data: modelToData(m, { fog: true }) };
}
const leaks = (obj, m) => {
  const s = JSON.stringify(obj);
  const out = [];
  for (const w of [SEED, 'Trésor caché du roi', 'Note secrète', '"rooms"', '"notes"', '"gen"']) if (s.includes(w)) out.push(w);
  if (m) { // aucune case cachée transmise en clair
    const g = obj.data?.grid;
    if (g?.cells) {
      const cells = rleDecode(g.cells, m.n);
      for (let i = 0; i < m.n; i++) if (m.rev[i] !== 'r' && cells[i] !== UNKNOWN) { out.push(`case ${i}`); break; }
    }
  }
  return out;
};

test('projection : le MJ reçoit tout, un joueur seulement les cases révélées (liste, fiche, recherche)', async () => {
  const { gm, julien, remy, guest, cid } = P;
  const { m, data } = dungeonData();
  const map = (await gm.post(E(cid), { type: 'map', title: 'Crypte du Roi-Liche', body: 'Sous la colline', visibility: 'group', data })).body;
  assert.equal(map.data.gen.seed, SEED, 'le MJ garde la graine');
  assert.equal(map.data.notes[Object.keys(m.notes)[0]], m.notes[Object.keys(m.notes)[0]]);
  // MJ : relecture complète
  const full = (await gm.get(`${E(cid)}/${map.id}`)).body;
  assert.equal(full.data.grid.cells, data.grid.cells);
  for (const c of [julien, remy, guest]) {
    const one = (await c.get(`${E(cid)}/${map.id}`)).body;
    assert.deepEqual(leaks(one, m), [], 'fiche');
    const cells = rleDecode(one.data.grid.cells, m.n);
    // les cases révélées sont transmises telles quelles
    for (let i = 0; i < m.n; i++) if (m.rev[i] === 'r') assert.equal(cells[i], m.cells[i]);
    assert.ok(one.data.labels.some((l) => l.text === 'Salle des gardes'), 'étiquette d’une case révélée');
    assert.ok(!one.data.labels.some((l) => l.gm), 'pas d’étiquette du MJ');
    assert.ok(!one.data.symbols.some((s) => s.gm || m.rev[s.i] !== 'r'), 'symboles des cases cachées ou du MJ retirés');
    const list = (await c.get(`${E(cid)}?type=map&full=1`)).body.items.find((x) => x.id === map.id);
    assert.deepEqual(leaks(list, m), [], 'liste');
    const s = (await c.get(`/api/campaigns/${cid}/search?q=Crypte&srd=0`)).body.entries.find((x) => x.id === map.id);
    assert.ok(s, 'trouvée par la recherche');
    assert.deepEqual(leaks(s, m), [], 'recherche');
  }
});

test('fuite : révisions, export JSON, livre, invité, membre « choisi » et connecteur reçoivent la projection', async () => {
  const { gm, julien, guest, cid } = P;
  const { m, data } = dungeonData();
  const map = (await gm.post(E(cid), { type: 'map', title: 'Mines oubliées', visibility: 'group', data })).body;
  // plusieurs versions : les révisions gardent d'anciennes data complètes
  const v2 = (await gm.patch(`${E(cid)}/${map.id}`, { data: { ...data, labels: [...data.labels, { id: 'l2', x: 5, y: 5, text: 'Trésor caché du roi', size: 1, gm: true }] }, ifVersion: map.version })).body;
  await gm.patch(`${E(cid)}/${map.id}`, { title: 'Mines oubliées (2)', ifVersion: v2.version });
  const revs = (await julien.get(`${E(cid)}/${map.id}/revisions`)).body.items;
  assert.ok(revs.length >= 2);
  for (const r of revs) assert.deepEqual(leaks(r, m), [], 'révision');
  const gmRevs = (await gm.get(`${E(cid)}/${map.id}/revisions`)).body.items;
  assert.ok(gmRevs.some((r) => r.data.gen?.seed === SEED), 'le MJ garde l’historique complet');
  // export JSON « tout ce que je peux lire »
  const exp = (await julien.get(`/api/campaigns/${cid}/export?format=json&scope=readable`)).body;
  const e = exp.entries.find((x) => x.id === map.id);
  assert.ok(e);
  assert.deepEqual(leaks(e, m), [], 'export');
  assert.deepEqual(leaks((await julien.get(`/api/campaigns/${cid}/book`)).body, null), [], 'livre');
  assert.deepEqual(leaks((await guest.get(`${E(cid)}/${map.id}`)).body, m), [], 'invité');
  // visibilité « choisis » : la projection s'applique aussi
  const sec = (await gm.post(E(cid), { type: 'map', title: 'Pour Sarah', visibility: 'custom', acl: [custom.user.id], data })).body;
  const cs = (await custom.get(`${E(cid)}/${sec.id}`)).body;
  assert.equal(cs.id, sec.id);
  assert.deepEqual(leaks(cs, m), [], 'choisis');
  // projection directe (point d'accroche de services/entries.js) : utilisée par toute lecture
  const row = { type: 'map', owner_id: P.gm.user.id };
  assert.ok(fullMapView({ userId: 'x', role: 'gm', isGm: true }, row));
  assert.ok(!fullMapView({ userId: 'x', isGm: false }, row));
  assert.deepEqual(leaks({ data: projectEntryData({ userId: 'x', isGm: false }, row, data) }, m), []);
  assert.equal(projectEntryData({ userId: 'x', isGm: false }, { type: 'note', owner_id: 'y' }, data), data, 'les autres types ne sont pas touchés');
  // écran de table (chantier C) et invité : projection pour TOUT acteur non-MJ, même s'il porte l'identifiant de l'auteur
  const owner = P.gm.user.id;
  for (const a of [
    { userId: owner, role: 'guest', isGm: false },
    { userId: owner, role: 'display', isGm: false },
    { userId: owner, role: 'gm', isGm: true, display: true },
    { userId: owner, role: 'gm', isGm: true, readOnly: true },
    { userId: owner, isGm: 1 },
    { userId: 'tok', role: 'display' },
  ]) {
    assert.ok(!fullMapView(a, row), JSON.stringify(a));
    assert.deepEqual(leaks({ data: projectEntryData(a, row, data) }, m), [], JSON.stringify(a));
  }
  assert.ok(fullMapView({ userId: owner, role: 'gm', isGm: true }, row), 'le MJ auteur');
  assert.ok(fullMapView({ userId: 'p1', role: 'player', isGm: false }, { type: 'map', owner_id: 'p1' }), 'un joueur auteur de sa carte');
});

test('écriture : un joueur sur la page commune ne peut ni écraser la grille ni révéler une case ; données illisibles refusées', async () => {
  const { gm, julien, cid } = P;
  const { m, data } = dungeonData();
  const map = (await gm.post(E(cid), { type: 'map', title: 'Tour noire', visibility: 'group', data })).body;
  assert.equal(map.collab, true, 'une carte publiée est une page commune');
  const seen = (await julien.get(`${E(cid)}/${map.id}`)).body;
  // le joueur renvoie la projection (édite le texte) puis tente de tout révéler
  const r1 = await julien.patch(`${E(cid)}/${map.id}`, { body: 'Nous y sommes allés.', data: seen.data, ifVersion: seen.version });
  assert.equal(r1.status, 200, r1.text);
  const cheat = { ...seen.data, fog: { on: true, rev: rleEncode('r'.repeat(m.n)) }, grid: { ...seen.data.grid, cells: rleEncode('.'.repeat(m.n)) }, image: 'zzzzzzzzzzzz' };
  const r2 = await julien.patch(`${E(cid)}/${map.id}`, { data: cheat, ifVersion: r1.body.version });
  assert.equal(r2.status, 200, r2.text);
  const after = (await gm.get(`${E(cid)}/${map.id}`)).body;
  assert.equal(after.body, 'Nous y sommes allés.');
  assert.equal(after.data.grid.cells, data.grid.cells, 'grille intacte');
  assert.equal(after.data.fog.rev, data.fog.rev, 'aucune case révélée par le joueur');
  assert.equal(after.data.gen.seed, SEED, 'graine conservée');
  assert.equal(after.data.image, undefined);
  // auteur ou MJ : données vérifiées
  for (const bad of [
    { ...data, grid: { ...data.grid, cells: 'x5' } },
    { ...data, grid: { ...data.grid, cells: rleEncode('?'.repeat(m.n)) } },
    { ...data, fog: { on: true, rev: 'r3' } },
    { ...data, grid: { ...data.grid, cols: 5000 } },
    { ...data, labels: [{ id: 'a', x: 1, y: 1, text: 'x'.repeat(500) }] },
    { ...data, symbols: [{ id: 'a', i: 0, s: 'dragon' }] },
  ]) {
    const r = await gm.patch(`${E(cid)}/${map.id}`, { data: bad });
    assert.equal(r.status, 400, JSON.stringify(bad).slice(0, 120));
    assert.equal(r.body.error.code, 'bad_map');
  }
  // une carte 1.x (image, repères) reste valable et inchangée pour tous
  const old = (await gm.post(E(cid), { type: 'map', title: 'Côte des Épées', visibility: 'group', data: { width: 1200, height: 900 } })).body;
  assert.deepEqual((await julien.get(`${E(cid)}/${old.id}`)).body.data, { width: 1200, height: 900 });
});

test('brouillard sur une image importée : l’image d’origine reste au MJ, les joueurs reçoivent l’image masquée', async () => {
  const { gm, julien, cid } = P;
  const png = Buffer.from('89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8FFFF3F0005FE02FEA7D6A5A00000000049454E44AE426082', 'hex');
  const up = async (vis) => {
    const fd = new FormData();
    fd.append('file', new Blob([png], { type: 'image/png' }), 'carte.png');
    fd.append('visibility', vis);
    const r = await fetch(`${srv.base}/api/campaigns/${cid}/assets`, { method: 'POST', headers: { cookie: gm.cookie, 'x-grimoire': '1' }, body: fd });
    return (await r.json()).id;
  };
  const original = await up('group'); // même envoyée « groupe » par erreur…
  const masked = await up('private');
  const grid = { kind: 'hex', cols: 4, rows: 3, cell: 50, orient: 'flat', ox: 0, oy: 0, cells: '_12', feat: 'a12' };
  const map = (await gm.post(E(cid), { type: 'map', title: 'Les Marches', visibility: 'group', data: { image: original, playerImage: masked, width: 400, height: 300, grid, fog: { on: true, rev: 'r2h10' } } })).body;
  assert.equal(map.data.image, original);
  const seen = (await julien.get(`${E(cid)}/${map.id}`)).body;
  assert.equal(seen.data.image, masked, 'le joueur reçoit l’image masquée');
  assert.equal(seen.data.playerImage, undefined);
  assert.ok(!JSON.stringify(seen).includes(original), 'aucune trace de l’image d’origine');
  // …elle est remise au MJ par le serveur ; l'image masquée suit la carte publiée
  assert.equal((await julien.get(`/api/campaigns/${cid}/assets/${original}`)).status, 404);
  assert.equal((await julien.get(`/api/campaigns/${cid}/assets/${masked}`)).status, 200);
  // impossible de republier l'image d'origine tant que le brouillard la couvre
  assert.equal((await gm.patch(`/api/campaigns/${cid}/assets/${original}`, { visibility: 'group' })).status, 403);
  // dépublier puis republier : l'image masquée suit, l'originale jamais
  await gm.post(`${E(cid)}/${map.id}/visibility`, { visibility: 'private' });
  assert.equal((await julien.get(`/api/campaigns/${cid}/assets/${masked}`)).status, 404);
  await gm.post(`${E(cid)}/${map.id}/visibility`, { visibility: 'group' });
  assert.equal((await julien.get(`/api/campaigns/${cid}/assets/${masked}`)).status, 200);
  assert.equal((await julien.get(`/api/campaigns/${cid}/assets/${original}`)).status, 404);
});

test('révélation annoncée : le MJ prévient la table d’un geste (notification « révélation »)', async () => {
  const { gm, julien, remy, cid } = P;
  const { m, data } = dungeonData();
  const map = (await gm.post(E(cid), { type: 'map', title: 'Marais gris', visibility: 'group', data })).body;
  const count = async (c) => (await c.get(`/api/notifications?campaign=${cid}`)).body.items.filter((n) => n.kind === 'revealed' && n.payload?.entryId === map.id).length;
  const before = await count(julien);
  const model = decodeMap(map.data);
  const rev = 'r'.repeat(m.n);
  const r = await gm.patch(`${E(cid)}/${map.id}`, { data: { ...map.data, fog: { on: true, rev: rleEncode(rev) } }, ifVersion: map.version, announce: true });
  assert.equal(r.status, 200, r.text);
  assert.equal(await count(julien), before + 1);
  assert.equal(await count(remy), before + 1);
  const n = (await julien.get(`/api/notifications?campaign=${cid}`)).body.items.find((x) => x.payload?.entryId === map.id);
  assert.equal(n.payload.type, 'map');
  assert.equal(n.payload.title, 'Marais gris');
  // tout est révélé : le joueur reçoit la carte entière (sans graine ni notes)
  const all = (await julien.get(`${E(cid)}/${map.id}`)).body;
  assert.equal(rleDecode(all.data.grid.cells, model.n), m.cells);
  assert.equal(all.data.gen, undefined);
  // un joueur ne peut pas annoncer
  const r2 = await julien.patch(`${E(cid)}/${map.id}`, { body: 'x', ifVersion: r.body.version, announce: true });
  assert.equal(r2.status, 200);
  assert.equal(await count(remy), before + 1);
});

test('connecteur Claude : la carte lue par un joueur est projetée', async () => {
  const { gm, julien, cid } = P;
  const { m, data } = dungeonData();
  const map = (await gm.post(E(cid), { type: 'map', title: 'Abbaye engloutie', visibility: 'group', data })).body;
  // l'outil du connecteur lit via services/entries.get : même projection (vérifiée ici sans OAuth)
  const entries = await import('../../server/services/entries.js');
  const actor = { user: { id: julien.user.id, displayName: 'Julien' }, userId: julien.user.id, campaignId: cid, role: 'player', isGm: false };
  const e = entries.get(srv.ctx, actor, map.id);
  assert.deepEqual(leaks(e, m), []);
  const l = entries.list(srv.ctx, actor, { type: 'map', full: true }).items.find((x) => x.id === map.id);
  assert.deepEqual(leaks(l, m), []);
});

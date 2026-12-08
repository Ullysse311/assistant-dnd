// 3.1 (lot 6, MJ5) atlas à plusieurs niveaux : imbrication et droits. Un joueur ne voit que les cartes publiées pour
// lui ; un repère vers une fiche ou une carte qu'il ne lit pas ne la trahit pas (ni identifiant, ni titre) ; QA5 :
// canari dans une carte non publiée.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, B, M;
before(async () => { srv = await startServer(); P = await party(srv); B = `/api/campaigns/${P.cid}`; M = await monde(); });
after(async () => { await srv.close(); });

const CANARI = 'CANARI-atlas-3c9e';
const mk = async (who, body) => { const r = await who.post(`${B}/entries`, body); assert.equal(r.status, 201, r.text); return r.body; };
const carte = (title, level, visibility, extra = {}) => mk(P.gm, { type: 'map', title, data: level ? { level } : {}, visibility, ...extra });
const pin = (parent, title, target, visibility = 'group', extra = {}) => mk(P.gm, { type: 'pin', title, parentId: parent.id, visibility, data: { x: 0.4, y: 0.6, entryId: target?.id || null }, ...extra });

async function monde() {
  const world = await carte('Les Royaumes', 'world', 'group');
  const region = await carte('La Marche du Nord', 'region', 'group');
  const city = await carte('Port-Brume', 'city', 'custom', { acl: [P.julien.user.id] });
  const dungeon = await carte(`Crypte ${CANARI}`, 'dungeon', 'gm');
  const npcGm = await mk(P.gm, { type: 'npc', title: `Liche ${CANARI}`, visibility: 'gm' });
  const npc = await mk(P.gm, { type: 'npc', title: 'Aubergiste', visibility: 'group' });
  const pins = {
    region: await pin(world, 'Vers le nord', region),
    city: await pin(region, 'Le port', city),
    dungeon: await pin(region, 'Une entrée sous la colline', dungeon),
    npcGm: await pin(region, 'Une tour en ruine', npcGm),
    npc: await pin(region, 'L’auberge', npc),
    hidden: await pin(world, 'Raccourci du MJ', city, 'gm'),
  };
  return { world, region, city, dungeon, npcGm, npc, pins };
}
const ids = (a) => a.cartes.map((c) => c.id).sort();

test('atlas du MJ : quatre niveaux imbriqués, fil d’Ariane monde → région → donjon', async () => {
  const r = await P.gm.get(`${B}/atlas?carte=${M.dungeon.id}`);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(ids(r.body), [M.world.id, M.region.id, M.city.id, M.dungeon.id].sort());
  assert.deepEqual(r.body.racines, [M.world.id]);
  assert.deepEqual(r.body.chemin, [M.world.id, M.region.id, M.dungeon.id]);
  const reg = r.body.cartes.find((c) => c.id === M.region.id);
  assert.equal(reg.niveau, 'region');
  // enfants rangés du plus large au plus précis : la ville avant le donjon ; les repères vers des PNJ ne sont pas des cartes
  assert.deepEqual(reg.enfants.map((e) => e.id), [M.city.id, M.dungeon.id]);
  assert.equal(reg.enfants[0].pin, M.pins.city.id);
  assert.equal(reg.enfants[0].x, 0.4);
  // l'ordre des niveaux suit le rang (monde d'abord)
  assert.deepEqual(r.body.cartes.map((c) => c.niveau), ['world', 'region', 'city', 'dungeon']);
});

test('atlas d’un joueur : seulement les cartes publiées pour lui, aucun lien vers une carte cachée', async () => {
  const j = await P.julien.get(`${B}/atlas?carte=${M.city.id}`);
  assert.equal(j.status, 200);
  assert.deepEqual(ids(j.body), [M.world.id, M.region.id, M.city.id].sort());
  assert.deepEqual(j.body.chemin, [M.world.id, M.region.id, M.city.id]);
  // le repère caché du MJ (monde → ville) ne fait pas de lien
  assert.equal(j.body.cartes.find((c) => c.id === M.city.id).parents.length, 1);
  const r = await P.remy.get(`${B}/atlas?carte=${M.dungeon.id}`);
  assert.deepEqual(ids(r.body), [M.world.id, M.region.id].sort());
  assert.deepEqual(r.body.chemin, []);
  assert.deepEqual(r.body.cartes.find((c) => c.id === M.region.id).enfants, []);
  const g = await P.guest.get(`${B}/atlas`);
  assert.deepEqual(ids(g.body), [M.world.id, M.region.id].sort());
  for (const res of [j, r, g]) {
    assert.ok(!res.text.includes(CANARI), 'QA5 : canari d’une carte non publiée');
    assert.ok(!res.text.includes(M.dungeon.id), 'identifiant de la carte cachée');
  }
});

test('repère vers une fiche ou une carte cachée : le lien ne part pas (liste, entrée, carte, révisions)', async () => {
  // une révision du repère (titre changé par le MJ) : l'ancienne data garde le lien, projeté de même
  assert.equal((await P.gm.patch(`${B}/entries/${M.pins.npcGm.id}`, { title: 'Une tour effondrée' })).status, 200);
  for (const who of [P.remy, P.guest]) {
    const l = await who.get(`${B}/entries?type=pin&parent=${M.region.id}&limit=500&full=1`);
    assert.equal(l.status, 200);
    const by = Object.fromEntries(l.body.items.map((p) => [p.id, p]));
    assert.equal(by[M.pins.npc.id].data.entryId, M.npc.id, 'lien vers une fiche lisible gardé');
    for (const k of ['city', 'dungeon', 'npcGm']) {
      assert.ok(by[M.pins[k].id], `repère ${k} visible`);
      assert.equal(by[M.pins[k].id].data.entryId, undefined, `lien du repère ${k} retiré`);
    }
    const one = await who.get(`${B}/entries/${M.pins.npcGm.id}`);
    assert.equal(one.body.data.entryId, undefined);
    const m = await who.get(`${B}/entries/${M.region.id}`);
    assert.equal(m.status, 200);
    const rv = await who.get(`${B}/entries/${M.pins.npcGm.id}/revisions`);
    assert.equal(rv.status, 200);
    assert.ok(rv.body.items.length >= 1);
    assert.ok(rv.body.items.every((x) => x.data?.entryId === undefined));
    assert.ok(!l.body.items.some((p) => p.id === M.pins.hidden.id), 'repère caché du MJ');
    const all = JSON.stringify([l.body, one.body, m.body, rv.body]);
    assert.ok(!all.includes(CANARI), 'QA5 : canari');
    assert.ok(!all.includes(M.npcGm.id) && !all.includes(M.dungeon.id), 'identifiants des cibles cachées');
  }
  // le joueur à qui la ville est montrée garde ce lien-là
  const j = await P.julien.get(`${B}/entries/${M.pins.city.id}`);
  assert.equal(j.body.data.entryId, M.city.id);
  // le MJ voit tous les liens
  assert.equal((await P.gm.get(`${B}/entries/${M.pins.npcGm.id}`)).body.data.entryId, M.npcGm.id);
});

test('écriture d’un repère : jamais vers une fiche illisible ; un lien qu’on ne voit pas reste en place', async () => {
  const r = await P.julien.post(`${B}/entries`, { type: 'pin', title: 'Curieux', parentId: M.region.id, visibility: 'private', data: { x: 0.1, y: 0.1, entryId: M.npcGm.id } });
  assert.equal(r.status, 400);
  assert.equal(r.body.error.code, 'bad_link');
  const ok = await P.julien.post(`${B}/entries`, { type: 'pin', title: 'Bière', parentId: M.region.id, visibility: 'private', data: { x: 0.1, y: 0.1, entryId: M.npc.id } });
  assert.equal(ok.status, 201, ok.text);
  // repère collaboratif du MJ vers la liche : un joueur le déplace sans le lien (qu'il n'a pas reçu) ; le lien reste
  const co = await pin(M.region, 'Repère commun', M.npcGm, 'group', { collab: true });
  const got = (await P.remy.get(`${B}/entries/${co.id}`)).body;
  assert.equal(got.data.entryId, undefined);
  const w = await P.remy.patch(`${B}/entries/${co.id}`, { data: { ...got.data, x: 0.9 } });
  assert.equal(w.status, 200, w.text);
  const after = (await P.gm.get(`${B}/entries/${co.id}`)).body;
  assert.equal(after.data.x, 0.9);
  assert.equal(after.data.entryId, M.npcGm.id);
  // vers une fiche d'une autre campagne : refusé
  const other = (await P.gm.post('/api/campaigns', { name: 'Ailleurs' })).body;
  const far = (await P.gm.post(`/api/campaigns/${other.id}/entries`, { type: 'npc', title: 'Lointain', visibility: 'group' })).body;
  const x = await P.gm.post(`${B}/entries`, { type: 'pin', title: 'Loin', parentId: M.world.id, visibility: 'gm', data: { x: 0.5, y: 0.5, entryId: far.id } });
  assert.equal(x.status, 400);
});

test('niveau d’une carte : liste fermée, déduit de la grille sans réglage', async () => {
  const bad = await P.gm.patch(`${B}/entries/${M.world.id}`, { data: { level: 'galaxy' } });
  assert.equal(bad.status, 400);
  const hex = await carte('Hexagones', null, 'gm', { data: { grid: { kind: 'hex', cols: 4, rows: 3, cell: 20, cells: 'p12' } } });
  const sq = await carte('Salles', null, 'gm', { data: { grid: { kind: 'square', cols: 4, rows: 3, cell: 32, cells: '.12' } } });
  const a = (await P.gm.get(`${B}/atlas`)).body;
  assert.equal(a.cartes.find((c) => c.id === hex.id).niveau, 'region');
  assert.equal(a.cartes.find((c) => c.id === sq.id).niveau, 'dungeon');
});

// 3.2 (lot 10, MJ6) Bibliothèque personnelle du MJ (migration 028) : envoyer depuis une campagne (contenu maison, PNJ et
// son portrait, piège maison, carte et son image), reprendre dans une autre campagne (copie, version de règles de la
// campagne visée), droits (propriétaire seul : ni un autre MJ de la même campagne, ni un joueur, ni l'administrateur),
// canari jamais lisible d'un autre compte, campagne archivée, suppression du compte.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { libraryMapData, mapForCampaign, librarySummary, rulesetDiffers, LIB_KINDS } from '../../shared/bibliotheque.js';

let srv, P, B, B2, cid2, sarah;
const CANARI = 'canaribibliozq81x';
const png = Buffer.from('89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8FFFF3F0005FE02FEA7D6A5A00000000049454E44AE426082', 'hex');
async function up(c, cid, vis = 'private') {
  const fd = new FormData();
  fd.append('file', new Blob([png], { type: 'image/png' }), 'image.png');
  fd.append('visibility', vis);
  const r = await fetch(`${srv.base}/api/campaigns/${cid}/assets`, { method: 'POST', headers: { cookie: c.cookie, 'x-grimoire': '1' }, body: fd });
  assert.equal(r.status, 201);
  return (await r.json()).id;
}
const ok = (r, s = 200) => { assert.equal(r.status, s, r.text); return r.body; };
const ids = {};

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  // second MJ de la même campagne
  const inv = (await P.gm.post(`${B}/invites`, { role: 'gm' })).body;
  sarah = srv.client();
  const r = await sarah.post(`/api/invites/${inv.token}/accept`, { username: 'sarah', password: 'motdepasse-solide', displayName: 'Sarah', lang: 'en' });
  assert.equal(r.status, 201, r.text);
  sarah.user = r.body.user;
  // seconde campagne de noah, en règles de 2014 (SRD 5.1)
  cid2 = ok(await P.gm.post('/api/campaigns', { name: 'Les Terres Brisées', settings: { ruleset: 'srd51' } }), 201).id;
  B2 = `/api/campaigns/${cid2}`;
  ids.monstre = ok(await P.gm.post(`${B}/homebrew`, { kind: 'monstre', data: { n: 'Gobelours des tourbières', fr: 'Gobelours', ty: 'humanoid', sz: 'Medium', ac: 15, hp: 27, cr: 1, ab: [15, 14, 13, 8, 11, 9], d: `Il garde ${CANARI} sous sa cape.` }, published: true }), 201).id;
  ids.objet = ok(await P.gm.post(`${B}/homebrew`, { kind: 'objet', data: { n: 'Lanterne des brumes', rar: 'Uncommon', rarfr: 'Peu commun', att: true, d: 'Éclaire à travers la brume.' }, published: false }), 201).id;
  const portrait = await up(P.gm, P.cid, 'gm');
  ids.npc = ok(await P.gm.post(`${B}/entries`, { type: 'npc', title: 'Dame Orsine', body: 'Aubergiste qui sait tout.', visibility: 'gm', data: { role: 'aubergiste', attitude: 'friendly', portrait } }), 201).id;
  ids.trap = ok(await P.gm.post(`${B}/traps`, { name: 'Dalle à fléchettes', fx: { fr: 'Des fléchettes jaillissent.', en: 'Darts shoot out.' }, tiers: [{ dmg: [{ dice: '2d4', type: 'piercing' }] }] }), 201).entryId;
  const image = await up(P.gm, P.cid, 'gm');
  const grid = { kind: 'hex', cols: 4, rows: 3, cell: 50, orient: 'flat', ox: 0, oy: 0, cells: '_12', feat: 'a12' };
  ids.map = ok(await P.gm.post(`${B}/entries`, { type: 'map', title: 'Vallée des brumes', visibility: 'gm', data: { image, width: 400, height: 300, grid, fog: { on: true, rev: 'r2h10' } } }), 201).id;
  ids.privateNote = ok(await P.julien.post(`${B}/entries`, { type: 'npc', title: 'Mon PNJ secret', visibility: 'private' }), 201).id;
});
after(async () => { await srv.close(); });

test('logique pure : copie d’une carte, résumé, genres', () => {
  const { data, imageId } = libraryMapData({ image: 'img000000001', playerImage: 'img000000002', board: { tokens: [1] }, region: { x: 1 }, dungeon: { traps: [] }, fog: { on: true, rev: 'r4', ann: 'r4' }, width: 10, _v: 2 });
  assert.equal(imageId, 'img000000001');
  assert.deepEqual(data, { fog: { on: true }, width: 10 });
  assert.deepEqual(mapForCampaign({ fog: { on: true }, image: 'old', board: {} }, null), { fog: { on: false } }, 'sans image ni grille, le brouillard s’éteint');
  assert.deepEqual(mapForCampaign({ fog: { on: true }, grid: { a: 1 } }, 'new000000001'), { fog: { on: true }, grid: { a: 1 }, image: 'new000000001' });
  assert.equal(librarySummary('monstre', { cr: 0.25, ty: 'beast' }).meta.cr, '1/4');
  assert.equal(librarySummary('npc', { body: '# Titre **gras**', fields: { role: 'garde' } }).meta.role, 'garde');
  assert.ok(rulesetDiffers('srd52', 'srd51') && !rulesetDiffers('srd52', 'srd52') && !rulesetDiffers(null, 'srd51'));
  assert.deepEqual(LIB_KINDS, ['monstre', 'objet', 'npc', 'trap', 'map']);
});

test('envoyer : MJ de la campagne seulement, d’un élément qu’il lit ; un second envoi met à jour', async () => {
  const src = ok(await P.gm.get(`${B}/library`));
  assert.equal(src.ruleset, 'srd52');
  for (const k of ['monstre', 'objet', 'npc', 'trap', 'map']) assert.ok(src.items.some((x) => x.kind === k && x.id === ids[k]), k);
  assert.ok(!src.items.some((x) => x.id === ids.privateNote), 'la note privée d’un joueur n’est pas proposée');
  for (const c of [P.julien, P.remy, P.guest]) {
    assert.equal((await c.get(`${B}/library`)).status, 403);
    assert.equal((await c.post(`${B}/library`, { kind: 'npc', id: ids.npc })).status, 403);
  }
  // un élément illisible n'est jamais copié
  assert.equal((await P.gm.post(`${B}/library`, { kind: 'npc', id: ids.privateNote })).status, 404);
  assert.equal((await P.gm.post(`${B}/library`, { kind: 'dragon', id: ids.npc })).status, 400);
  assert.equal((await P.gm.post(`${B}/library`, { kind: 'trap', id: ids.npc })).status, 404, 'genre et élément doivent aller ensemble');
  const sent = {};
  for (const k of ['monstre', 'objet', 'npc', 'trap', 'map']) {
    const r = ok(await P.gm.post(`${B}/library`, { kind: k, id: ids[k] }), 201);
    assert.equal(r.created, true);
    sent[k] = r.item;
  }
  ids.lib = Object.fromEntries(Object.entries(sent).map(([k, v]) => [k, v.id]));
  assert.equal(sent.npc.files.length, 1, 'le portrait part avec le PNJ');
  assert.equal(sent.map.files[0].role, 'image');
  assert.equal(sent.monstre.ruleset, 'srd52');
  assert.equal(sent.monstre.source.name, 'Mages de Toulouse');
  const again = ok(await P.gm.post(`${B}/library`, { kind: 'monstre', id: ids.monstre }));
  assert.equal(again.created, false);
  assert.equal(again.item.id, sent.monstre.id);
  assert.equal(again.item.version, 2);
  // le canari ne vit plus que dans la bibliothèque de noah : la fiche de la campagne est réécrite sans lui
  const hb = ok(await P.gm.get(`${B}/homebrew/${ids.monstre}`));
  ok(await P.gm.patch(`${B}/homebrew/${ids.monstre}`, { data: { ...hb.data, d: 'Un gros ours.' } }));
  assert.ok(ok(await P.gm.get(`/api/me/library/${sent.monstre.id}`)).data.d.includes(CANARI), 'la copie garde son texte');
  const mine = ok(await P.gm.get('/api/me/library'));
  assert.equal(mine.items.length, 5);
  assert.ok(mine.used.bytes > 0);
  const full = ok(await P.gm.get(`/api/me/library/${sent.map.id}`));
  assert.deepEqual(full.data.fields.fog, { on: true }, 'le brouillard repart tout caché');
  assert.equal(full.data.fields.image, undefined, 'aucun identifiant de fichier de la campagne');
  assert.equal(full.data.fields.board, undefined);
  assert.ok(ok(await P.gm.get('/api/me/library?kind=npc')).items.every((x) => x.kind === 'npc'));
});

test('jamais lisible d’un autre compte : second MJ, joueur, invité (canari)', async () => {
  const sources = ok(await sarah.get(`${B}/library`));
  assert.ok(sources.items.every((x) => !x.inLibrary), 'la bibliothèque de noah n’apparaît pas chez sarah');
  for (const c of [sarah, P.julien, P.remy, P.guest]) {
    const l = await c.get('/api/me/library');
    assert.equal(l.status, 200);
    assert.equal(l.body.items.length, 0);
    assert.ok(!l.text.includes(CANARI));
    for (const id of Object.values(ids.lib)) {
      const g = await c.get(`/api/me/library/${id}`);
      assert.equal(g.status, 404);
      assert.ok(!g.text.includes(CANARI));
      assert.equal((await c.patch(`/api/me/library/${id}`, { title: 'À moi' })).status, 404);
      assert.equal((await c.del(`/api/me/library/${id}`)).status, 404);
    }
  }
  // sarah est MJ de la campagne : reprendre l'élément de noah lui est refusé comme s'il n'existait pas
  assert.equal((await sarah.post(`${B}/library/${ids.lib.monstre}/take`)).status, 404);
  assert.equal((await P.julien.post(`${B}/library/${ids.lib.monstre}/take`)).status, 403);
  // ni la recherche, ni le contenu maison, ni l'export de campagne ne contiennent la bibliothèque
  for (const c of [P.gm, sarah, P.julien, P.remy, P.guest]) {
    for (const url of [`${B}/search?q=${CANARI}`, `${B}/homebrew`, `${B}/export?format=json&scope=readable`, `${B}/library`]) {
      const r = await c.get(url);
      assert.ok(!r.text.includes(CANARI), `${url} (${c.user?.username})`);
    }
  }
});

test('reprendre ailleurs : copie neuve, brouillon ou privée, version de règles de la campagne visée', async () => {
  const m = ok(await P.gm.post(`${B2}/library/${ids.lib.monstre}/take`), 201);
  assert.deepEqual(m.ruleset, { from: 'srd52', to: 'srd51', same: false });
  const hb = ok(await P.gm.get(`${B2}/homebrew/${m.created.id}`));
  assert.equal(hb.published, false, 'repris en brouillon : le MJ publie quand il veut');
  assert.equal(hb.data.n, 'Gobelours des tourbières');
  assert.equal(hb.data.xp, 200);
  // le contenu maison repris suit la référence de la campagne visée (SRD 5.1 + maison)
  const ref = ok(await P.gm.get(`${B2}/reference/search?q=Gobelours`));
  assert.ok(JSON.stringify(ref).includes('Gobelours'));
  const o = ok(await P.gm.post(`${B2}/library/${ids.lib.objet}/take`), 201);
  assert.equal(ok(await P.gm.get(`${B2}/homebrew/${o.created.id}`)).data.att, true);
  const n = ok(await P.gm.post(`${B2}/library/${ids.lib.npc}/take`), 201);
  const npc = ok(await P.gm.get(`${B2}/entries/${n.created.id}`));
  assert.equal(npc.visibility, 'private');
  assert.equal(npc.data.role, 'aubergiste');
  assert.ok(npc.data.portrait && npc.data.portrait.length === 12);
  const a = await fetch(`${srv.base}${B2}/assets/${npc.data.portrait}`, { headers: { cookie: P.gm.cookie } });
  assert.equal(a.status, 200, 'le portrait recopié est un fichier de la campagne visée');
  assert.equal(Buffer.from(await a.arrayBuffer()).equals(png), true);
  const t = ok(await P.gm.post(`${B2}/library/${ids.lib.trap}/take`), 201);
  const traps = ok(await P.gm.get(`${B2}/traps`));
  assert.ok(traps.homebrew.some((x) => x.entryId === t.created.id && x.name === 'Dalle à fléchettes'));
  const mp = ok(await P.gm.post(`${B2}/library/${ids.lib.map}/take`), 201);
  const map = ok(await P.gm.get(`${B2}/entries/${mp.created.id}`));
  assert.equal(map.visibility, 'private');
  assert.ok(map.data.image && map.data.image.length === 12);
  assert.equal(map.data.fog.on, true);
  assert.ok(!map.data.fog.rev || !/r/.test(map.data.fog.rev), 'aucune case révélée');
  // reprendre deux fois : deux copies (la bibliothèque n'est pas un lien)
  const m2 = ok(await P.gm.post(`${B2}/library/${ids.lib.monstre}/take`), 201);
  assert.notEqual(m2.created.id, m.created.id);
  // dans la même version de règles
  assert.equal(ok(await P.gm.post(`${B}/library/${ids.lib.npc}/take`), 201).ruleset.same, true);
});

test('renommer, retirer ; les copies reprises restent', async () => {
  const r = ok(await P.gm.patch(`/api/me/library/${ids.lib.objet}`, { title: 'Lanterne (version courte)' }));
  assert.equal(r.title, 'Lanterne (version courte)');
  assert.equal((await P.gm.patch(`/api/me/library/${ids.lib.objet}`, { title: '' })).status, 400);
  assert.equal((await P.gm.patch(`/api/me/library/${ids.lib.objet}`, { title: 'x', ifVersion: 1 })).status, 409);
  ok(await P.gm.del(`/api/me/library/${ids.lib.objet}`));
  assert.equal((await P.gm.get(`/api/me/library/${ids.lib.objet}`)).status, 404);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM gm_library_files WHERE item_id = ?').get(ids.lib.objet).n, 0);
  assert.ok((ok(await P.gm.get(`${B2}/homebrew`)).items).some((h) => h.data.n === 'Lanterne des brumes'), 'la copie reprise reste');
});

test('campagne archivée : on peut encore en sauver le contenu, pas y reprendre', async () => {
  ok(await P.gm.post(`${B2}/lifecycle/archive`, { confirm: true }));
  const items = ok(await P.gm.get(`${B2}/library`)).items;
  const npc = items.find((x) => x.kind === 'npc');
  assert.ok(npc);
  ok(await P.gm.post(`${B2}/library`, { kind: 'npc', id: npc.id }), 201);
  const r = await P.gm.post(`${B2}/library/${ids.lib.monstre}/take`);
  assert.equal(r.status, 403);
  assert.equal(r.body.error.code, 'campaign_archived');
  ok(await P.gm.post(`${B2}/lifecycle/unarchive`, { confirm: true }));
});

test('bornes : bibliothèque pleine', async () => {
  const n = srv.ctx.db.prepare('SELECT COUNT(*) n FROM gm_library WHERE owner_id = ?').get(P.gm.user.id).n;
  const t = new Date().toISOString();
  const ins = srv.ctx.db.prepare('INSERT INTO gm_library (id, owner_id, kind, title, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (let i = n; i < 500; i++) ins.run(`fill${String(i).padStart(8, '0')}`, P.gm.user.id, 'objet', `Objet ${i}`, '{}', t, t);
  const r = await P.gm.post(`${B}/library`, { kind: 'objet', id: ids.objet });
  assert.equal(r.status, 413);
  assert.equal(r.body.error.code, 'library_full');
  // un élément déjà gardé se met encore à jour
  ok(await P.gm.post(`${B}/library`, { kind: 'monstre', id: ids.monstre }));
  srv.ctx.db.prepare("DELETE FROM gm_library WHERE id LIKE 'fill%'").run();
});

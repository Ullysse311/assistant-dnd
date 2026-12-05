// Versions de règles par campagne (settings.ruleset) : choix à la création, validation, données de référence de la
// version choisie dans l'API (/api/srd, recherche de campagne) et dans le connecteur Claude, attribution de sa licence.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';
import { RULESETS } from '../../shared/rulesets.js';

let srv, P, old;
before(async () => {
  srv = await startServer();
  P = await party(srv); // « Mages de Toulouse » : créée sans choix → SRD 5.2.1
  old = P.cid;
});
after(async () => { await srv.close(); });

test('une campagne créée sans choix est en SRD 5.2.1 ; une version inconnue est refusée', async () => {
  const c = (await P.gm.get(`/api/campaigns/${old}`)).body;
  assert.equal(c.settings.ruleset, 'srd52');
  const bad = await P.gm.post('/api/campaigns', { name: 'Table pirate', settings: { ruleset: '5e-tools' } });
  assert.equal(bad.status, 400);
  const badAdmin = await P.gm.post('/api/admin/campaigns', { name: 'Table pirate', settings: { ruleset: 'ad&d' }, confirm: true });
  assert.equal(badAdmin.status, 400);
});

test('création en SRD 5.1 (administration), changement par le MJ seulement', async () => {
  const r = await P.gm.post('/api/admin/campaigns', { name: 'Table 2014', settings: { ruleset: 'srd51' }, confirm: true });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.settings.ruleset, 'srd51');
  const cid = r.body.id;
  const list = (await P.gm.get('/api/campaigns')).body.items;
  assert.equal(list.find((c) => c.id === cid).settings.ruleset, 'srd51');
  // le MJ change de version ; une valeur inconnue est refusée sans rien changer
  assert.equal((await P.gm.patch(`/api/campaigns/${cid}`, { settings: { ruleset: 'srd52' } })).body.settings.ruleset, 'srd52');
  assert.equal((await P.gm.patch(`/api/campaigns/${cid}`, { settings: { ruleset: 'pathfinder' } })).status, 400);
  assert.equal((await P.gm.get(`/api/campaigns/${cid}`)).body.settings.ruleset, 'srd52');
  // un joueur ne change pas la version de sa campagne
  assert.equal((await P.julien.patch(`/api/campaigns/${old}`, { settings: { ruleset: 'srd51' } })).status, 403);
  // les autres réglages ne touchent pas à la version
  await P.gm.patch(`/api/campaigns/${cid}`, { settings: { ruleset: 'srd51' } });
  assert.equal((await P.gm.patch(`/api/campaigns/${cid}`, { settings: { srdStats: 'always' } })).body.settings.ruleset, 'srd51');
});

test('API de référence : ?ruleset choisit les données et l’attribution', async () => {
  const s52 = (await P.julien.get('/api/srd/search?q=goblin&kind=monstre')).body.items.map((h) => h.id);
  assert.ok(s52.includes('goblin-warrior'), s52.join(' '));
  const s51 = (await P.julien.get('/api/srd/search?q=goblin&kind=monstre&ruleset=srd51')).body.items.map((h) => h.id);
  assert.ok(s51.includes('goblin') && !s51.includes('goblin-warrior'), s51.join(' '));
  const g = (await P.julien.get('/api/srd/monstre/goblin?ruleset=srd51')).body;
  assert.equal(g.ruleset, 'srd51');
  assert.equal(g.item.hp, 7);
  assert.match(g.item.ac_[0][1], /Melee Weapon Attack/, 'texte de 2014');
  assert.equal(g.attribution, RULESETS.srd51.attribution);
  assert.equal((await P.julien.get('/api/srd/monstre/goblin')).status, 404, 'pas de « Goblin » dans le SRD 5.2.1');
  assert.equal((await P.julien.get('/api/srd/search?q=x&ruleset=inconnu')).status, 400);
  // contenu propre au SRD 5.1 : historique, don, sous-classe
  assert.equal((await P.julien.get('/api/srd/historique/acolyte?ruleset=srd51')).status, 200);
  assert.equal((await P.julien.get('/api/srd/don/grappler?ruleset=srd51')).status, 200);
});

test('recherche de campagne et connecteur Claude : la version de la campagne', async () => {
  // la campagne de la table passe en 2014
  await P.gm.patch(`/api/campaigns/${old}`, { settings: { ruleset: 'srd51', srdStats: 'always' } });
  const r = (await P.julien.get(`/api/campaigns/${old}/search?q=goblin`)).body;
  assert.ok(r.srd.some((h) => h.kind === 'monstre' && h.id === 'goblin'), JSON.stringify(r.srd));
  const { tokens } = await connectAs(srv, 'julien');
  const m = await mcpClient(srv.base, tokens.access_token);
  try {
    const look = await m.callTool({ name: 'srd_lookup', arguments: { q: 'goblin', kind: 'monstre', campaign: old } });
    assert.ok(!look.isError, textOf(look));
    assert.equal(look.structuredContent.ruleset, 'srd51');
    assert.ok(look.structuredContent.items.some((h) => h.id === 'goblin'));
    assert.match(textOf(look), /SRD 5\.1/);
    const get = await m.callTool({ name: 'srd_get', arguments: { kind: 'monstre', id: 'goblin', campaign: old } });
    assert.ok(!get.isError, textOf(get));
    assert.match(textOf(get), /System Reference Document 5\.1/);
    assert.match(textOf(get), /Nimble Escape/);
  } finally {
    await m.close().catch(() => {});
    await P.gm.patch(`/api/campaigns/${old}`, { settings: { ruleset: 'srd52' } });
  }
});

test('versions ouvertes : A5E et Black Flag dans l’API, la recherche de campagne et le connecteur', async () => {
  const a = (await P.julien.get('/api/srd/sort/accelerando?ruleset=a5e')).body;
  assert.equal(a.ruleset, 'a5e');
  assert.equal(a.attribution, RULESETS.a5e.attribution);
  assert.ok((await P.julien.get('/api/srd/search?q=mechanist&ruleset=bfrd')).body.items.some((h) => h.kind === 'aptitude' || h.kind === 'sousclasse'));
  assert.equal((await P.julien.get('/api/srd/sort/accelerando?ruleset=srd51')).status, 404);
  await P.gm.patch(`/api/campaigns/${old}`, { settings: { ruleset: 'a5e' } });
  try {
    const r = (await P.julien.get(`/api/campaigns/${old}/reference/search?q=accelerando`)).body;
    assert.ok(r.items.some((h) => h.kind === 'sort' && h.id === 'accelerando'), JSON.stringify(r));
    const { tokens } = await connectAs(srv, 'julien');
    const m = await mcpClient(srv.base, tokens.access_token);
    try {
      const get = await m.callTool({ name: 'srd_get', arguments: { kind: 'sort', id: 'accelerando', campaign: old } });
      assert.ok(!get.isError, textOf(get));
      assert.match(textOf(get), /A5E System Reference Document/);
    } finally { await m.close().catch(() => {}); }
    await P.gm.patch(`/api/campaigns/${old}`, { settings: { ruleset: 'bfrd' } });
    const b = (await P.julien.get(`/api/campaigns/${old}/reference/search?q=twilight&kind=sousclasse`)).body;
    assert.ok(b.items.length, JSON.stringify(b));
  } finally {
    await P.gm.patch(`/api/campaigns/${old}`, { settings: { ruleset: 'srd52' } });
  }
});

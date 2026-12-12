// 4.0 (table-joueurs-2) connecteur Claude : campaign_index, ce qui existe déjà dans la campagne (avant de la nourrir
// après une session) : fiches lisibles par le membre (jamais le privé d'un autre, ni une entrée « MJ » pour un joueur),
// quêtes ouvertes, dernière session, personnages hors Grimoire ; lecture seule, sortie conforme, anglais sans français.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';
import { connectAs, mcpClient, textOf, frenchLeaks } from './mcp-helpers.js';

let srv, B, U, M, secret, gmNote;

before(async () => {
  srv = await startServer();
  const mj = await srv.userClient('meneur', { isAdmin: true });
  const cid = (await mj.post('/api/campaigns', { name: 'Campagne du banc' })).body.id;
  B = `/api/campaigns/${cid}`;
  U = { mj };
  for (const [name, lang] of [['lyra', 'fr'], ['bram', 'fr'], ['sam', 'en']]) {
    const inv = (await mj.post(`${B}/invites`, { role: 'player' })).body;
    const c = srv.client();
    const r = await c.post(`/api/invites/${inv.token}/accept`, { username: name, password: 'motdepasse-solide', displayName: name, lang });
    assert.equal(r.status, 201, r.text);
    c.user = r.body.user;
    U[name] = c;
  }
  M = {};
  for (const k of ['lyra', 'sam']) M[k] = await mcpClient(srv.base, (await connectAs(srv, k)).tokens.access_token);
  await U.lyra.post(`${B}/entries`, { type: 'npc', title: 'Grimbold', visibility: 'group' });
  await U.lyra.post(`${B}/entries`, { type: 'place', title: 'Port-Lys', visibility: 'group' });
  await U.lyra.post(`${B}/entries`, { type: 'quest', title: 'Le Joyau Noir', visibility: 'group', data: { status: 'open' } });
  await U.lyra.post(`${B}/entries`, { type: 'quest', title: 'La vieille dette', visibility: 'group', data: { status: 'done' } });
  await U.lyra.post(`${B}/entries`, { type: 'npc', title: 'Mon contact', visibility: 'private' });
  secret = (await U.bram.post(`${B}/entries`, { type: 'npc', title: 'Agent double', visibility: 'private' })).body.id;
  gmNote = (await mj.post(`${B}/entries`, { type: 'faction', title: 'Le Culte caché', visibility: 'gm' })).body.id;
  assert.equal((await U.lyra.post(`${B}/hors-grimoire`, { name: 'Brindille', joueur: 'Une amie', classe: 'Druide', level: 2 })).status, 201);
  assert.equal((await U.lyra.post(`${B}/sessions`, {})).status, 201);
});
after(async () => { for (const c of Object.values(M || {})) await c.close().catch(() => {}); await srv.close(); });

test('campaign_index : lecture seule, en peu de mots, avec les droits du membre', async () => {
  const { tools } = await M.lyra.listTools();
  const t = tools.find((x) => x.name === 'campaign_index');
  assert.ok(t, 'outil offert');
  assert.equal(t.annotations.readOnlyHint, true);
  assert.equal(t._meta['grimoire/groupe'], 'campagne');
  const r = await M.lyra.callTool({ name: 'campaign_index', arguments: {} });
  assert.ok(!r.isError, textOf(r));
  const txt = textOf(r);
  for (const s of ['Grimbold', 'Port-Lys', 'Le Joyau Noir', 'Brindille', 'hors Grimoire', 'Dernière session']) assert.ok(txt.includes(s), s);
  assert.match(txt, /Mon contact `[A-Za-z0-9]{12}` \(privée\)/);
  assert.ok(!txt.includes('Agent double') && !txt.includes(secret), 'jamais le privé d’un autre');
  assert.ok(!txt.includes('Culte caché') && !txt.includes(gmNote), 'jamais une entrée « MJ » pour un joueur');
  assert.match(txt, /<member_content>Une amie<\/member_content>/, 'le texte libre d’un membre est balisé');
  const sc = r.structuredContent;
  assert.deepEqual(sc.openQuests.map((q) => q.title), ['Le Joyau Noir']);
  assert.ok(sc.entries.quest.some((q) => q.title === 'La vieille dette' && q.status === 'done'));
  assert.equal(sc.lastSession.status, 'live');
  assert.ok(sc.characters.some((c) => c.name === 'Brindille' && c.hors));
  // filtre par type, borne par type
  const r2 = await M.lyra.callTool({ name: 'campaign_index', arguments: { types: ['npc'], max: 1 } });
  assert.deepEqual(Object.keys(r2.structuredContent.entries), ['npc']);
  assert.equal(r2.structuredContent.entries.npc.length, 1);
  assert.equal(r2.structuredContent.totals.npc, 2);
  assert.match(textOf(r2), /1 montrées/);
  // peu de jetons : quelques centaines de caractères pour une petite campagne
  assert.ok(txt.length < 2000, `${txt.length} caractères`);
});

test('campaign_index en anglais : aucun mot français hors du texte des membres', async () => {
  const r = await M.sam.callTool({ name: 'campaign_index', arguments: {} });
  assert.ok(!r.isError, textOf(r));
  const txt = textOf(r);
  assert.match(txt, /Last session/);
  assert.match(txt, /off-Grimoire/);
  const leaks = frenchLeaks(txt.replace(/<member_content>[\s\S]*?<\/member_content>/g, '').replace(/Le Joyau Noir|La vieille dette|Mon contact|Port-Lys|Grimbold|Brindille|Campagne du banc|Session 1/g, ''));
  assert.deepEqual(leaks, []);
});

test('award_xp : dans une campagne tenue par les joueurs, un joueur donne l’XP par le connecteur ; ailleurs non', async () => {
  // bram organise une campagne entre joueurs ; lyra la rejoint comme simple joueuse (ni MJ, ni organisatrice)
  assert.equal((await U.mj.post(`/api/admin/campaign-rights/${U.bram.user.id}`, { confirm: true, maxCampaigns: 1 })).status, 200);
  const cj = (await U.bram.post('/api/campaigns/entre-joueurs', { name: 'Entre nous', mjHors: 'Max' })).body.id;
  const inv = (await U.bram.post(`/api/campaigns/${cj}/invites`, { role: 'player' })).body;
  assert.equal((await U.lyra.post(`/api/invites/${inv.token}/accept`, {})).status, 201);
  const perso = (await U.bram.post(`/api/campaigns/${cj}/characters`, { name: 'Tamsin', sheet: { name: 'Tamsin', xp: 0 } })).body.id;
  const r = await M.lyra.callTool({ name: 'award_xp', arguments: { character_ids: [perso], amount: 300, reason: 'Le gué tenu', campaign: cj } });
  assert.ok(!r.isError, textOf(r));
  assert.equal(r.structuredContent.items[0].amount, 300);
  assert.match(textOf(r), /Tamsin/);
  // campagne normale : un joueur reste refusé
  const own = (await U.lyra.post(`${B}/characters`, { name: 'Ilse', sheet: { name: 'Ilse', xp: 0 } })).body.id;
  const no = await M.lyra.callTool({ name: 'award_xp', arguments: { character_ids: [own], amount: 50 } });
  assert.ok(no.isError, 'refusé en campagne normale');
  assert.match(textOf(no), /Réservé au MJ/);
});

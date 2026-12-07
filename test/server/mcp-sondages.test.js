// 2.8 (J8) connecteur Claude : sondage éclair (get_poll, ask_poll, vote_poll, close_poll), avec les droits de l'appli
// (un invité ne pose ni ne vote ; fermer : l'auteur ou le MJ ; vote secret : jamais de nom, même pour le MJ).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf, frenchLeaks } from './mcp-helpers.js';

let srv, P, B, M;
before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  M = {};
  for (const u of ['julien', 'remy', 'noah', 'invite']) {
    const { tokens } = await connectAs(srv, u);
    M[u] = await mcpClient(srv.base, tokens.access_token);
  }
});
after(async () => { for (const c of Object.values(M || {})) await c.close().catch(() => {}); await srv.close(); });

const call = (who, name, args = {}) => M[who].callTool({ name, arguments: args });
async function okCall(who, name, args) { const r = await call(who, name, args); assert.ok(!r.isError, `${who} ${name} : ${textOf(r)}`); return r; }

test('outils offerts, annotés ; sans soirée : rien à voter, rien à poser', async () => {
  const { tools } = await M.julien.listTools();
  const by = Object.fromEntries(tools.map((x) => [x.name, x]));
  for (const n of ['get_poll', 'ask_poll', 'vote_poll', 'close_poll']) assert.ok(by[n], n);
  assert.equal(by.get_poll.annotations.readOnlyHint, true);
  assert.match(by.ask_poll.description, /ask the user first|demande d’abord/);
  assert.match(textOf(await okCall('julien', 'get_poll')), /Aucun sondage/);
  const r = await call('julien', 'ask_poll', { question: 'Le pont ou la forêt ?', options: ['Le pont', 'La forêt'] });
  assert.ok(r.isError);
  assert.match(textOf(r), /no_live_session/);
});

test('poser, voter par texte ou numéro, suivre, fermer ; invité refusé ; vote secret sans nom', async () => {
  await P.gm.post(`${B}/sessions`, { title: 'Soirée' });
  assert.ok((await call('invite', 'ask_poll', { question: 'Q ?', options: ['a', 'b'] })).isError);
  const a = await okCall('julien', 'ask_poll', { question: 'Le pont ou la forêt ?', options: ['Le pont', 'La forêt'], duration: 120 });
  const id = a.structuredContent.poll.id;
  assert.match(textOf(a), /<member_content>Le pont ou la forêt \?<\/member_content> — ouvert, encore 1\d\d s · vote secret/);
  const v = await okCall('remy', 'vote_poll', { choice: 'la foret' });
  assert.equal(v.structuredContent.poll.mine, 2);
  await okCall('noah', 'vote_poll', { choice: 1 });
  await okCall('julien', 'vote_poll', { poll_id: id, choice: '2' });
  const inv = await call('invite', 'vote_poll', { choice: 1 });
  assert.ok(inv.isError);
  assert.match(textOf(inv), /forbidden/);
  assert.ok((await call('remy', 'vote_poll', { choice: 'pas là' })).isError);
  const g = await okCall('noah', 'get_poll');
  assert.deepEqual(g.structuredContent.poll.options.map((o) => o.count), [1, 2]);
  assert.ok(g.structuredContent.poll.options.every((o) => o.voters === undefined), 'vote secret : aucun nom, même pour le MJ');
  assert.doesNotMatch(textOf(g), /remy|julien.*—/i);
  // fermer : pas un autre joueur ; l'auteur oui
  const no = await call('remy', 'close_poll', {});
  assert.ok(no.isError);
  const c = await okCall('julien', 'close_poll', {});
  assert.equal(c.structuredContent.poll.open, false);
  assert.match(textOf(c), /La forêt<\/member_content> : 2 \(67 %\) \(en tête\)/);
  assert.ok((await call('remy', 'vote_poll', { choice: 1 })).isError, 'plus d’ouvert');
  const all = await okCall('remy', 'get_poll', { all: true });
  assert.equal(all.structuredContent.polls.length, 1);
});

test('à main levée : les noms ; version anglaise sans mot français', async () => {
  // compte anglophone
  const inv = (await P.gm.post(`${B}/invites`, { role: 'player' })).body;
  const c = srv.client();
  await c.post(`/api/invites/${inv.token}/accept`, { username: 'sarah', password: 'motdepasse-solide', displayName: 'Sarah', lang: 'en' });
  const { tokens } = await connectAs(srv, 'sarah');
  M.sarah = await mcpClient(srv.base, tokens.access_token);
  const a = await okCall('sarah', 'ask_poll', { question: 'Who keeps watch?', options: ['Sarah', 'Remy'], secret: false, duration: 0 });
  await okCall('remy', 'vote_poll', { choice: 'Sarah' });
  await okCall('sarah', 'vote_poll', { choice: 1 });
  const g = await okCall('sarah', 'get_poll');
  assert.deepEqual(g.structuredContent.poll.options[0].voters, ['remy', 'Sarah']);
  const txt = textOf(g);
  assert.match(txt, /open, closed by hand · show of hands/);
  assert.deepEqual(frenchLeaks(txt, ['remy']), []);
  assert.deepEqual(frenchLeaks(textOf(a)), []);
});

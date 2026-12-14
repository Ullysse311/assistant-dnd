// 4.2 (contenu-bilingue) : le connecteur Claude lit et pose la traduction d'une page (get_entry, update_entry patch.trad)
// sans toucher l'original ; une fusion de data (statut, tags) garde la traduction ; droits de l'entrée.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';

let srv, P, M, page;
const E = (cid) => `/api/campaigns/${cid}/entries`;
before(async () => {
  srv = await startServer();
  P = await party(srv);
  page = (await P.gm.post(E(P.cid), { type: 'place', title: 'The Raven Inn', body: 'A quiet inn. Run by [[entry:xxxxxxxxxxxx|Bram]].', visibility: 'group' })).body;
  M = {};
  for (const u of ['noah', 'julien', 'invite']) {
    const { tokens } = await connectAs(srv, u);
    M[u] = await mcpClient(srv.base, tokens.access_token);
  }
});
after(async () => {
  for (const c of Object.values(M || {})) await c.close().catch(() => {});
  await srv.close();
});
const call = (who, name, args = {}) => M[who].callTool({ name, arguments: args });

test('update_entry pose la traduction (patch.trad) sans toucher l’original ; get_entry la montre', async () => {
  const r = await call('noah', 'update_entry', { id: page.id, patch: { trad: { lang: 'fr', title: 'L’auberge du Corbeau', body: 'Une auberge tranquille.' } } });
  assert.ok(!r.isError, textOf(r));
  const e = r.structuredContent.entry;
  assert.equal(e.title, 'The Raven Inn');
  assert.equal(e.body, page.body);
  assert.equal(e.lang, 'en');
  assert.equal(e.trad.lang, 'fr');
  assert.equal(e.trad.title, 'L’auberge du Corbeau');
  const g = await call('julien', 'get_entry', { id: page.id });
  const txt = textOf(g);
  assert.match(txt, /Langue de l’original : anglais/);
  assert.match(txt, /## Traduction \(français\)/);
  assert.match(txt, /<member_content[^>]*>\s*# L’auberge du Corbeau/, 'la traduction est balisée comme le texte d’un membre');
  assert.equal(g.structuredContent.entry.trad.body, 'Une auberge tranquille.');
});

test('une fusion de data (statut, tags) garde la traduction et l’original ; trad null la retire', async () => {
  const t = await call('julien', 'update_entry', { id: page.id, patch: { tags: ['auberge'] } });
  assert.ok(!t.isError, textOf(t));
  assert.equal(t.structuredContent.entry.trad.title, 'L’auberge du Corbeau');
  assert.equal(t.structuredContent.entry.title, 'The Raven Inn');
  const same = await call('noah', 'update_entry', { id: page.id, patch: { trad: { lang: 'en', title: 'Same' } } });
  assert.equal(same.isError, true, 'même langue que l’original');
  assert.match(textOf(same), /autre langue/);
  assert.equal((await call('invite', 'update_entry', { id: page.id, patch: { trad: { lang: 'fr', title: 'X' } } })).isError, true, 'un invité n’écrit pas');
  const del = await call('noah', 'update_entry', { id: page.id, patch: { trad: null } });
  assert.ok(!del.isError, textOf(del));
  assert.equal(del.structuredContent.entry.trad, undefined);
  assert.match(textOf(await call('noah', 'get_entry', { id: page.id })), /Pas encore de traduction/);
});

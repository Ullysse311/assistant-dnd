// 2.5 (J3) connecteur Claude : list_creatures (créatures du personnage) et les gestes par character_action, avec les
// droits de l'appli (le joueur ; le MJ pour les seules actions de créature ; un autre joueur voit ce qui est partagé).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf, frenchLeaks } from './mcp-helpers.js';
import * as R from '../../shared/rules/index.js';

let srv, P, M, B, mage, druid, catId, wolfId;
const act = (c, id, action, args = {}) => c.post(`${B}/characters/${id}/actions`, { action, args });

before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  mage = (await P.julien.post(`${B}/characters`, { name: 'Ysolde', shareGroup: 'status', sheet: R.newSheet({ name: 'Ysolde', classes: [{ id: 'wizard', level: 5 }] }) })).body.id;
  druid = (await P.remy.post(`${B}/characters`, { name: 'Brin', shareGroup: 'status', sheet: R.newSheet({ name: 'Brin', classes: [{ id: 'druid', level: 4 }] }) })).body.id;
  catId = (await act(P.julien, mage, 'creatureAdd', { kind: 'familiar', ref: 'cat', type: 'fey', name: 'Moustache' })).body.character.sheet.creatures[0].id;
  const w = await act(P.remy, druid, 'creatureAdd', { kind: 'wildshape', ref: 'wolf' });
  assert.equal(w.status, 200, w.text);
  wolfId = w.body.character.sheet.creatures[0].id;
  M = {};
  for (const u of ['julien', 'remy', 'noah']) {
    const { tokens } = await connectAs(srv, u);
    M[u] = await mcpClient(srv.base, tokens.access_token);
  }
});
after(async () => { for (const c of Object.values(M || {})) await c.close().catch(() => {}); await srv.close(); });

const call = (who, name, args = {}) => M[who].callTool({ name, arguments: args });
async function okCall(who, name, args) { const r = await call(who, name, args); assert.ok(!r.isError, `${who} ${name} : ${textOf(r)}`); return r; }

test('list_creatures : outil en lecture seule, mes créatures avec PV, CA et attaques prêtes pour roll_dice', async () => {
  const { tools } = await M.julien.listTools();
  const t = tools.find((x) => x.name === 'list_creatures');
  assert.ok(t, 'outil list_creatures');
  assert.equal(t.annotations.readOnlyHint, true);
  assert.match(t.description, /character_action/);
  const r = await okCall('julien', 'list_creatures');
  const txt = textOf(r);
  assert.match(txt, /### Ysolde/);
  assert.match(txt, /\*\*Moustache\*\* \(`[a-z0-9-]+`\) — Familiar \(Familier\) · Fey \(Fée\) · FP 0 · PV 2\/2 — indemne · CA 12/);
  assert.match(txt, /Scratch : `1d20\+4`, dégâts `1` Slashing \(Tranchant\)/);
  assert.match(txt, /ne peut pas attaquer/);
  const item = r.structuredContent.characters[0].creatures[0];
  assert.deepEqual([item.id, item.kind, item.hp.current, item.ac, item.attacks[0].attackRoll], [catId, 'familiar', 2, 12, '1d20+4']);
});

test('un autre joueur : seulement ce que le personnage partage ; le MJ voit tout et agit, pas l’autre joueur', async () => {
  const other = textOf(await okCall('julien', 'list_creatures', { character_id: druid }));
  assert.match(other, /### Brin/);
  assert.doesNotMatch(other, /PV \d+\/\d+|CA \d+|Bite|1d20/, other);
  const gm = await okCall('noah', 'list_creatures', { character_id: mage });
  assert.match(textOf(gm), /Moustache/);
  assert.match(textOf(gm), /HP 2\/2|PV 2\/2/);
  // le MJ inflige 1 dégât au familier de julien (action de créature) ; remy ne peut pas
  const hit = await okCall('noah', 'character_action', { character_id: mage, action: 'creatureHp', args: { id: catId, op: 'damage', amount: 1 } });
  assert.equal(hit.structuredContent.character.id, mage);
  assert.equal((await P.julien.get(`${B}/characters/${mage}`)).body.sheet.creatures[0].hp.current, 1);
  const no = await call('remy', 'character_action', { character_id: mage, action: 'creatureHp', args: { id: catId, op: 'damage', amount: 1 } });
  assert.equal(no.isError, true, textOf(no));
  // le MJ ne fait pas d'autre action sur la fiche d'un joueur
  const no2 = await call('noah', 'character_action', { character_id: mage, action: 'damage', args: { amount: 1 } });
  assert.equal(no2.isError, true, textOf(no2));
});

test('compte anglais : la Forme sauvage prise par character_action, signalée par list_creatures, sans mot français', async () => {
  await P.remy.patch('/api/me', { lang: 'en' });
  const { tokens } = await connectAs(srv, 'remy');
  const en = await mcpClient(srv.base, tokens.access_token);
  try {
    const take = await en.callTool({ name: 'character_action', arguments: { character_id: druid, action: 'feature', args: { id: 'wild-shape', creature: wolfId } } });
    assert.ok(!take.isError, textOf(take));
    const r = await en.callTool({ name: 'list_creatures', arguments: { character_id: druid } });
    assert.ok(!r.isError, textOf(r));
    const txt = textOf(r);
    assert.match(txt, /\*\*Wolf\*\* \(`[a-z0-9-]+`\) — Wild Shape form · CR 1\/4 · AC 12 · 40 ft — form assumed/); // la forme garde les PV du druide (pas de PV propres)
    assert.match(txt, /Bite: `1d20\+4`, damage `1d6\+2` Piercing/);
    assert.equal(r.structuredContent.characters[0].creatures[0].wildShapeActive, true);
    const leaks = frenchLeaks(txt, ['Brin']);
    assert.deepEqual(leaks, [], leaks.join(' | '));
  } finally {
    await en.close();
    await P.remy.patch('/api/me', { lang: 'fr' });
  }
});

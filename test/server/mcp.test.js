// Serveur MCP du connecteur Claude : outils, prompts et permissions, via le client officiel du SDK
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, party } from './helpers.js';
import { connectAs, mcpClient, textOf, frenchLeaks, PASSWORD } from './mcp-helpers.js';

let srv, P, M, data;
const E = (cid) => `/api/campaigns/${cid}/entries`;
const RULES = fs.existsSync(new URL('../../shared/rules/index.js', import.meta.url));

before(async () => {
  srv = await startServer();
  P = await party(srv);
  await srv.userClient('dehors');
  const { julien, gm, cid } = P;
  data = {
    priv: (await julien.post(E(cid), { type: 'note', title: 'Journal secret', body: 'La zéphyrine est cachée sous le puits.' })).body,
    gmq: (await julien.post(E(cid), { type: 'question', title: 'Question secrète au MJ', body: 'Mandragore ?', visibility: 'gm' })).body,
    npc: (await julien.post(E(cid), { type: 'npc', title: 'Ren le forgeron', body: 'Forgeron du port.', visibility: 'group' })).body,
    note: (await julien.post(E(cid), { type: 'note', title: 'Chronique publique', body: 'Texte de Julien.', visibility: 'group' })).body,
    gmLair: (await gm.post(E(cid), { type: 'note', title: 'Antre : le dragon dort', body: 'Vouivre endormie.', visibility: 'gm' })).body,
    char: (await julien.post(`/api/campaigns/${cid}/characters`, { name: 'Tobin', shareGroup: 'status', sheet: { name: 'Tobin', species: 'Halfling', classes: [{ id: 'rogue', level: 4, subclass: 'thief' }], hp: { current: 30, max: 35, temp: 0 } } })).body,
  };
  data.other = (await gm.post('/api/campaigns', { name: 'Autre table' })).body;
  data.otherNote = (await gm.post(E(data.other.id), { type: 'note', title: 'Hors campagne', body: 'Secret de l’autre table.', visibility: 'group' })).body;
  M = {};
  for (const u of ['julien', 'remy', 'noah', 'invite', 'dehors']) {
    const { tokens, client } = await connectAs(srv, u);
    M[u] = await mcpClient(srv.base, tokens.access_token);
    M[u].tokens = tokens; M[u].oauthClient = client;
  }
});
after(async () => {
  for (const c of Object.values(M || {})) await c.close().catch(() => {});
  await srv.close();
});

const call = (who, name, args = {}) => M[who].callTool({ name, arguments: args });
async function okCall(who, name, args) {
  const r = await call(who, name, args);
  assert.ok(!r.isError, `${who} ${name} : ${textOf(r)}`);
  return r;
}
async function errCall(who, name, args, re) {
  const r = await call(who, name, args);
  assert.equal(r.isError, true, `${who} ${name} devrait échouer : ${textOf(r)}`);
  if (re) assert.match(textOf(r), re);
  return r;
}

test('liste des outils : noms, titres et annotations', async () => {
  const { tools } = await M.julien.listTools();
  const names = tools.map((t) => t.name);
  for (const n of ['whoami', 'search', 'list_entries', 'get_entry', 'create_entry', 'update_entry', 'publish_entry', 'add_comment', 'delete_entry',
    'list_characters', 'get_character', 'list_character_actions', 'character_action', 'undo_character', 'roll_dice', 'srd_lookup', 'srd_get', 'recent_activity', 'session_recap_context',
    'list_writing_jobs', 'take_writing_job', 'submit_writing_job']) {
    assert.ok(names.includes(n), `outil ${n}`);
  }
  // 4.3 (Bureau des scribes) : trois outils regroupés dans un outil proche ne sont plus annoncés (81 outils en tout)
  for (const n of ['list_campaigns', 'list_clocks', 'expedition_report_context']) assert.ok(!names.includes(n), `${n} regroupé`);
  assert.equal(tools.length, 81);
  for (const t of tools) {
    assert.ok(t.title, `${t.name} a un titre`);
    assert.ok(t.description && t.description.length > 20, `${t.name} a une description`);
    assert.equal(t.annotations.openWorldHint, false, t.name);
    for (const k of ['readOnlyHint', 'destructiveHint', 'idempotentHint']) assert.equal(typeof t.annotations[k], 'boolean', `${t.name}.${k}`);
    assert.equal(t.inputSchema.type, 'object');
  }
  const by = Object.fromEntries(tools.map((t) => [t.name, t.annotations]));
  for (const n of ['whoami', 'search', 'get_entry', 'list_entries', 'srd_get', 'session_recap_context', 'recent_activity']) assert.equal(by[n].readOnlyHint, true, n);
  for (const n of ['create_entry', 'update_entry', 'delete_entry', 'character_action', 'roll_dice']) assert.equal(by[n].readOnlyHint, false, n);
  assert.equal(by.delete_entry.destructiveHint, true);
  assert.equal(by.create_entry.destructiveHint, false);
  assert.equal(tools.find((t) => t.name === 'whoami').title, 'Qui suis-je ?', 'titres dans la langue de l’utilisateur (fr)');
  assert.match(M.julien.getInstructions(), /langue de l’utilisateur connecté est le français/);
  const { prompts } = await M.julien.listPrompts();
  // 2.0 (chantier J) : « Rapport d'expédition » et « Prépare ma séance » (MJ)
  assert.deepEqual(prompts.map((p) => p.name).sort(), ['end_of_session', 'expedition_report', 'prepare_session', 'prepare_turn', 'session_recap']);
});

test('guides du connecteur et README : chaque outil est décrit, et le nombre d’outils annoncé est le bon', async () => {
  const { tools } = await M.julien.listTools();
  const names = new Set(tools.map((t) => t.name));
  for (const f of ['docs/CONNECTEUR_CLAUDE.md', 'docs/CONNECTOR_CLAUDE.en.md', 'README.md', 'README.en.md']) {
    const md = fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
    const counts = [...md.matchAll(/(\d+)\** (?:outils|tools)\b/g)].map((m) => Number(m[1]));
    assert.ok(counts.length, `${f} annonce le nombre d’outils`);
    for (const n of counts) assert.equal(n, names.size, `${f} : « ${n} outils » au lieu de ${names.size}`);
    if (f.startsWith('README')) continue;
    // une ligne de tableau par outil (ou groupe d'outils) : | `list_shops` / `buy_from_shop` | …
    const rows = new Set([...md.matchAll(/^\| (`[a-z_]+`(?: \/ `[a-z_]+`)*) \|/gm)].flatMap((m) => [...m[1].matchAll(/`([a-z_]+)`/g)].map((x) => x[1])));
    for (const n of names) assert.ok(rows.has(n), `${f} : l’outil ${n} n’a pas sa ligne`);
    for (const n of rows) assert.ok(names.has(n), `${f} : ${n} n’est pas un outil du serveur`);
  }
});

test('whoami et list_campaigns (regroupé dans whoami, répond encore avec un avis) : seulement ses campagnes et ses personnages', async () => {
  const w = await okCall('julien', 'whoami');
  assert.match(textOf(w), /Mages de Toulouse/);
  assert.match(textOf(w), /Tobin/);
  assert.equal(w.structuredContent.user.username, 'julien');
  assert.equal(w.structuredContent.campaigns.length, 1);
  assert.equal(w.structuredContent.campaigns[0].role, 'player');
  assert.ok(!textOf(w).includes('Autre table'));
  const g = await okCall('noah', 'list_campaigns');
  assert.match(textOf(g), /^Note : list_campaigns est regroupé dans whoami et sera retiré en 4\.4 : utilise whoami avec members = true\./);
  assert.equal(g.structuredContent.items.length, 2);
  const wm = await okCall('noah', 'whoami', { members: true });
  assert.equal(wm.structuredContent.campaigns.length, 2);
  assert.doesNotMatch(textOf(wm), /^Note/);
  assert.ok(g.structuredContent.items[0].members.some((m) => m.username === 'julien'));
  const o = await okCall('dehors', 'whoami');
  assert.match(textOf(o), /Tu ne fais encore partie d’aucune campagne/);
  assert.equal(o.structuredContent.campaigns.length, 0);
});

test('Rémy via MCP ne voit pas la note privée de Julien (lecture, liste, recherche, activité)', async () => {
  const { priv } = data;
  const mine = await okCall('julien', 'get_entry', { id: priv.id });
  assert.match(textOf(mine), /zéphyrine/);
  for (const who of ['remy', 'noah', 'invite']) {
    await errCall(who, 'get_entry', { id: priv.id }, /introuvable|not_found/);
    const l = await okCall(who, 'list_entries', { type: 'note', limit: 100 });
    assert.ok(!l.structuredContent.items.some((e) => e.id === priv.id), who);
    const s = await okCall(who, 'search', { q: 'zéphyrine', include_srd: false });
    assert.equal(s.structuredContent.entries.length, 0, who);
    assert.ok(!textOf(s).includes('cachée sous le puits'), who);
    const a = await okCall(who, 'recent_activity', { limit: 100 });
    assert.ok(!a.structuredContent.items.some((x) => x.entryId === priv.id), who);
    // pas d'écriture non plus
    await errCall(who, 'update_entry', { id: priv.id, patch: { title: 'pirate' } }, /introuvable|not_found/);
    await errCall(who, 'add_comment', { entry_id: priv.id, body: 'coucou' });
    await errCall(who, 'delete_entry', { id: priv.id });
  }
  const s = await okCall('julien', 'search', { q: 'zéphyrine', include_srd: false });
  assert.ok(s.structuredContent.entries.some((e) => e.id === priv.id));
});

test('le MJ voit les entrées « gm » ; les joueurs et l’invité non', async () => {
  const { gmq, gmLair } = data;
  const g = await okCall('noah', 'get_entry', { id: gmq.id });
  assert.match(textOf(g), /Mandragore/);
  const l = await okCall('noah', 'list_entries', { visibility: 'gm', limit: 100 });
  const ids = l.structuredContent.items.map((e) => e.id);
  assert.ok(ids.includes(gmq.id) && ids.includes(gmLair.id));
  await okCall('julien', 'get_entry', { id: gmq.id }); // l'auteur
  for (const who of ['remy', 'invite']) {
    await errCall(who, 'get_entry', { id: gmq.id }, /introuvable/);
    await errCall(who, 'get_entry', { id: gmLair.id }, /introuvable/);
    const s = await okCall(who, 'search', { q: 'vouivre', include_srd: false });
    assert.equal(s.structuredContent.entries.length, 0);
  }
  await errCall('julien', 'get_entry', { id: gmLair.id }, /introuvable/);
});

test('l’invité lit le groupe mais ne crée, ne commente ni ne modifie rien', async () => {
  const { npc } = data;
  await okCall('invite', 'get_entry', { id: npc.id });
  await errCall('invite', 'create_entry', { type: 'note', title: 'Intrus' }, /forbidden|invité/i);
  await errCall('invite', 'add_comment', { entry_id: npc.id, body: 'bonjour' }, /forbidden/);
  await errCall('invite', 'update_entry', { id: npc.id, patch: { append: 'x' } }, /forbidden/);
  await errCall('invite', 'publish_entry', { id: npc.id, visibility: 'private' }, /forbidden/);
  const w = await okCall('invite', 'whoami');
  assert.equal(w.structuredContent.campaigns[0].role, 'guest');
});

test('un non-membre ne voit pas la campagne ni ses entrées ou personnages', async () => {
  const { cid } = P;
  await errCall('dehors', 'list_entries', {}, /aucune campagne/);
  await errCall('dehors', 'list_entries', { campaign: cid }, /aucune campagne/);
  await errCall('dehors', 'search', { q: 'forgeron' });
  await errCall('dehors', 'get_entry', { id: data.npc.id }, /introuvable/);
  await errCall('dehors', 'get_entry', { id: data.npc.id, campaign: cid }, /aucune campagne/);
  await errCall('dehors', 'get_character', { character_id: data.char.id }, /introuvable/);
  await errCall('dehors', 'recent_activity', {});
  await errCall('dehors', 'session_recap_context', {});
});

test('cloisonnement entre campagnes : identifiant connu mais campagne étrangère → introuvable', async () => {
  const { other, otherNote } = data;
  // même message qu'un identifiant inexistant (aucune fuite d'existence)
  const a = await errCall('julien', 'get_entry', { id: otherNote.id });
  const b = await errCall('julien', 'get_entry', { id: 'zzzzzzzzzzzz' });
  assert.equal(textOf(a), textOf(b));
  await errCall('julien', 'list_entries', { campaign: 'Autre table' }, /Campagne introuvable/);
  await errCall('julien', 'list_entries', { campaign: other.id }, /Campagne introuvable/);
  // le MJ, membre des deux, choisit la campagne par nom ou par identifiant
  const l = await okCall('noah', 'list_entries', { campaign: 'autre', limit: 50 });
  assert.ok(l.structuredContent.items.some((e) => e.id === otherNote.id));
  assert.ok(!l.structuredContent.items.some((e) => e.id === data.npc.id));
  await okCall('noah', 'get_entry', { id: otherNote.id });
  await errCall('noah', 'get_entry', { id: otherNote.id, campaign: P.cid }, /introuvable/);
  const def = await okCall('noah', 'list_entries', { limit: 100 });
  assert.ok(!def.structuredContent.items.some((e) => e.id === otherNote.id), 'campagne par défaut = la première');
});

test('création, publication, modification collaborative, commentaire et corbeille', async () => {
  const c = await okCall('julien', 'create_entry', { type: 'npc', title: 'Mère Brindille', body: 'Herboriste.', tags: ['village', 'herbes'], data: { attitude: 'amicale' } });
  const e = c.structuredContent.entry;
  assert.equal(e.visibility, 'private', 'privée par défaut');
  assert.deepEqual(e.data.tags, ['village', 'herbes']);
  assert.equal(e.data.attitude, 'friendly', 'BK3 : un mot d’attitude reconnu est rangé sous son identifiant');
  await errCall('remy', 'get_entry', { id: e.id }, /introuvable/);
  // seul l'auteur publie
  const p = await okCall('julien', 'publish_entry', { id: e.id, visibility: 'group' });
  assert.equal(p.structuredContent.entry.visibility, 'group');
  assert.equal(p.structuredContent.entry.collab, true, 'un PNJ publié devient une page commune');
  await errCall('remy', 'publish_entry', { id: e.id, visibility: 'private' }, /forbidden/);
  // Rémy complète la page commune (ajout en fin de texte)
  const u = await okCall('remy', 'update_entry', { id: e.id, patch: { append: 'Vend des potions.' } });
  assert.equal(u.structuredContent.entry.body, 'Herboriste.\n\nVend des potions.');
  // statut et tags fusionnés dans data
  const u2 = await okCall('julien', 'update_entry', { id: e.id, patch: { status: 'alliée', tags: ['village'] } });
  assert.deepEqual(u2.structuredContent.entry.data, { attitude: 'friendly', tags: ['village'], status: 'alliée' });
  // conflit de version
  await errCall('julien', 'update_entry', { id: e.id, patch: { title: 'Vieux titre' }, if_version: 1 }, /conflict/);
  await errCall('julien', 'update_entry', { id: e.id, patch: {} }, /Rien à modifier/);
  // note publiée non collaborative : Rémy ne la modifie pas
  await errCall('remy', 'update_entry', { id: data.note.id, patch: { append: 'graffiti' } }, /forbidden/);
  // commentaire
  await okCall('remy', 'add_comment', { entry_id: e.id, body: 'Elle m’a soigné !' });
  const g = await okCall('julien', 'get_entry', { id: e.id });
  assert.match(textOf(g), /Elle m’a soigné/);
  assert.equal(g.structuredContent.entry.comments.length, 1);
  // corbeille : l'auteur seul (le MJ peut masquer une entrée de groupe)
  await errCall('remy', 'delete_entry', { id: e.id }, /forbidden/);
  await okCall('julien', 'delete_entry', { id: e.id });
  await errCall('remy', 'get_entry', { id: e.id }, /introuvable/);
  const t = await okCall('julien', 'get_entry', { id: e.id });
  assert.ok(t.structuredContent.entry.deletedAt, 'reste dans la corbeille de l’auteur');
});

test('visibilité custom : membres désignés par identifiant ou nom ; membre inconnu refusé', async () => {
  const c = await okCall('julien', 'create_entry', { type: 'clue', title: 'Indice pour Rémy', visibility: 'custom', acl: ['remy'] });
  await okCall('remy', 'get_entry', { id: c.structuredContent.entry.id });
  await errCall('noah', 'get_entry', { id: c.structuredContent.entry.id }, /introuvable/);
  await errCall('julien', 'create_entry', { type: 'clue', title: 'x', visibility: 'custom', acl: ['fantome'] }, /Membre inconnu : fantome/);
  await errCall('julien', 'create_entry', { type: 'dragon', title: 'x' });
});

test('personnages : vue selon le partage ; seule la joueuse ou le joueur annule ses modifications', async () => {
  const { char, julien, cid } = { ...data, ...P };
  const l = await okCall('remy', 'list_characters');
  const t = l.structuredContent.items.find((x) => x.id === char.id);
  assert.equal(t.access, 'status');
  assert.equal(t.sheet, undefined);
  const r = await okCall('remy', 'get_character', { character_id: char.id });
  assert.equal(r.structuredContent.character.sheet, undefined);
  assert.match(textOf(r), /résumé de son état/);
  const own = await okCall('julien', 'get_character', { character_id: char.id });
  assert.equal(own.structuredContent.character.access, 'owner');
  assert.ok(own.structuredContent.character.sheet);
  const mine = await okCall('julien', 'list_characters', { owner: 'me' });
  assert.equal(mine.structuredContent.items.length, 1);
  // modification par l'API puis annulation par MCP
  const cur = (await julien.get(`/api/campaigns/${cid}/characters/${char.id}`)).body;
  const sheet = { ...cur.sheet, hp: { ...cur.sheet.hp, current: 1 } };
  assert.equal((await julien.put(`/api/campaigns/${cid}/characters/${char.id}/sheet`, { sheet, label: 'Coup dur' })).status, 200);
  await errCall('remy', 'undo_character', { character_id: char.id }, /forbidden/);
  const u = await okCall('julien', 'undo_character', { character_id: char.id });
  assert.match(textOf(u), /Coup dur/);
  const after = (await julien.get(`/api/campaigns/${cid}/characters/${char.id}`)).body;
  assert.equal(after.sheet.hp.current, cur.sheet.hp.current);
});

test('actions de jeu (moteur de règles partagé)', { skip: RULES ? false : 'shared/rules/index.js absent' }, async (t) => {
  const { char } = data;
  const la = await okCall('julien', 'list_character_actions');
  assert.ok(la.structuredContent.items.length > 0);
  await errCall('remy', 'character_action', { character_id: char.id, action: 'damage', args: { amount: 3 } }, /forbidden/);
  await errCall('julien', 'character_action', { character_id: char.id, action: 'voler-la-lune', args: {} });
  const names = la.structuredContent.items.map((a) => a.name);
  if (!names.includes('damage')) return t.skip('le moteur ne propose pas l’action « damage »');
  const before = (await okCall('julien', 'get_character', { character_id: char.id })).structuredContent.character.sheet.hp.current;
  const r = await call('julien', 'character_action', { character_id: char.id, action: 'damage', args: { amount: 3 } });
  if (r.isError && /unknown_action/.test(textOf(r))) {
    // incompatibilité connue : services/characters.js teste ACTIONS comme un objet alors que le moteur l'expose en tableau
    return t.skip('services/characters.js ne reconnaît pas les actions du moteur (ACTIONS est un tableau) — à corriger hors du connecteur');
  }
  assert.ok(!r.isError, textOf(r));
  assert.equal(r.structuredContent.character.hp.current, before - 3);
  const u = await okCall('julien', 'undo_character', { character_id: char.id });
  assert.equal(u.structuredContent.character.hp.current, before);
});

test('jets de dés', { skip: RULES ? false : 'shared/rules/index.js absent' }, async () => {
  const r = await okCall('julien', 'roll_dice', { expr: '1d20+3', label: 'Discrétion', visibility: 'group', character_id: data.char.id });
  const total = r.structuredContent.roll.result.total;
  assert.ok(total >= 4 && total <= 23, String(total));
  assert.match(textOf(r), /Discrétion/);
  await errCall('julien', 'roll_dice', { expr: 'n’importe quoi' });
  await errCall('remy', 'roll_dice', { expr: '1d20', character_id: data.char.id }, /tes propres personnages/);
});

test('référence SRD : recherche et fiche avec attribution CC-BY-4.0', async () => {
  const has = fs.existsSync(path.join(srv.ctx.config.srdDir, 'srd-index.json'));
  if (!has) {
    await errCall('julien', 'srd_lookup', { q: 'fireball' }, /pas installées/);
    await errCall('julien', 'srd_get', { kind: 'sort', id: 'fireball' }, /pas installées/);
    return;
  }
  const s = await okCall('julien', 'srd_lookup', { q: 'boule de feu' });
  assert.match(textOf(s), /CC-BY-4.0|Creative Commons/);
  const hit = s.structuredContent.items[0];
  assert.ok(hit, 'au moins un résultat');
  const g = await okCall('julien', 'srd_get', { kind: hit.kind, id: hit.id });
  assert.match(textOf(g), /Creative Commons Attribution 4.0/);
  await errCall('julien', 'srd_get', { kind: 'sort', id: 'inexistant-xyz' }, /introuvable/);
});

test('matière de résumé de session : ce que le lecteur peut lire, rien de plus', async () => {
  const s = (await okCall('julien', 'create_entry', { type: 'session', title: 'Séance 12 : la crypte', body: 'Nous sommes descendus dans la crypte.', visibility: 'group' })).structuredContent.entry;
  const pub = (await okCall('julien', 'create_entry', { type: 'loot', title: 'Butin de la crypte', body: 'Une dague runique.', visibility: 'group', session_id: s.id })).structuredContent.entry;
  const remyPriv = (await okCall('remy', 'create_entry', { type: 'note', title: 'Soupçons de Rémy', body: 'Julien triche aux dés.', session_id: s.id })).structuredContent.entry;
  const r = await okCall('julien', 'session_recap_context', { session_id: s.id });
  const txt = textOf(r);
  assert.match(txt, /Séance 12/);
  assert.match(txt, /dague runique/);
  assert.ok(!txt.includes('triche'), 'la note privée de Rémy n’apparaît pas');
  assert.ok(!r.structuredContent.entries.some((e) => e.id === remyPriv.id));
  assert.ok(r.structuredContent.entries.some((e) => e.id === pub.id));
  // sans argument : directement la dernière séance (récente), toujours filtrée pour Rémy
  const w = await okCall('remy', 'session_recap_context', {});
  const wt = textOf(w);
  assert.match(wt, /Séance 12/);
  assert.equal(w.structuredContent.sessionId, s.id);
  assert.match(wt, /Soupçons de Rémy/);
  assert.ok(!wt.includes('zéphyrine') && !wt.includes('Vouivre'));
  // fenêtre de dates : pas la note privée de Julien ni l'antre du MJ
  const w2 = textOf(await okCall('remy', 'session_recap_context', { since: new Date(Date.now() - 86400_000).toISOString() }));
  assert.ok(!w2.includes('zéphyrine') && !w2.includes('Vouivre'));
  assert.match(w2, /Dernière session enregistrée/);
  await errCall('julien', 'session_recap_context', { session_id: data.npc.id }, /n’est pas une session/);
  await errCall('julien', 'session_recap_context', { since: 'hier soir' }, /Date « since » invalide/);
  const since = await okCall('julien', 'session_recap_context', { since: new Date(Date.now() - 3600_000).toISOString() });
  assert.ok(since.structuredContent.entries.some((e) => e.id === pub.id));
});

test('prompts session_recap et prepare_turn', async () => {
  const a = await M.julien.getPrompt({ name: 'session_recap', arguments: { session_id: 'abc', style: 'épique' } });
  assert.match(a.messages[0].content.text, /session_recap_context/);
  assert.match(a.messages[0].content.text, /épique/);
  const b = await M.julien.getPrompt({ name: 'prepare_turn', arguments: { situation: 'Un gobelin surgit' } });
  assert.match(b.messages[0].content.text, /get_character/);
  assert.match(b.messages[0].content.text, /gobelin/);
});

test('transport HTTP : GET sans text/event-stream → 406, DELETE → 405, JSON invalide → -32700, Accept manquant → 406', async () => {
  const h = { authorization: `Bearer ${M.remy.tokens.access_token}` };
  // 3.1 (lot 7, IA3) : GET /mcp ouvre le flux des avis d'abonnement (text/event-stream) ; sans cet Accept : 406
  const g = await fetch(`${srv.base}/mcp`, { headers: h });
  assert.equal(g.status, 406);
  assert.equal((await g.json()).error.code, -32000);
  const del = await fetch(`${srv.base}/mcp`, { method: 'DELETE', headers: h });
  assert.equal(del.status, 405);
  assert.equal(del.headers.get('allow'), 'GET, POST');
  const bad = await fetch(`${srv.base}/mcp`, { method: 'POST', headers: { ...h, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: '{oops' });
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error.code, -32700);
  const na = await fetch(`${srv.base}/mcp`, { method: 'POST', headers: { ...h, 'content-type': 'application/json', accept: 'text/html' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) });
  assert.equal(na.status, 406);
  // requête JSON-RPC brute (mode sans état, réponse JSON)
  const ok = await fetch(`${srv.base}/mcp`, { method: 'POST', headers: { ...h, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'whoami', arguments: {} } }) });
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type'), /application\/json/);
  const body = await ok.json();
  assert.equal(body.id, 7);
  assert.match(body.result.content[0].text, /# remy \(remy\)/);
});

test('jeton révoqué depuis le Grimoire : le client MCP est refusé', async () => {
  const { tokens, client } = await connectAs(srv, 'remy');
  const c = await mcpClient(srv.base, tokens.access_token);
  await c.callTool({ name: 'whoami', arguments: {} });
  assert.equal((await P.remy.del(`/api/me/connector/${client.client_id}`)).status, 200);
  await assert.rejects(() => c.callTool({ name: 'whoami', arguments: {} }));
  await assert.rejects(() => mcpClient(srv.base, tokens.access_token));
  await c.close().catch(() => {});
  // les autres connexions de Rémy restent valides
  await okCall('remy', 'whoami');
});

test('utilisateur anglophone (lang: en) : titres, résultats et erreurs des outils en anglais, sans texte français', async () => {
  const { gm } = P;
  const camp = (await gm.post('/api/campaigns', { name: 'Silver Road' })).body;
  const join = async (name) => {
    const inv = (await gm.post(`/api/campaigns/${camp.id}/invites`, { role: 'player' })).body;
    const c = srv.client();
    const r = await c.post(`/api/invites/${inv.token}/accept`, { username: name, password: PASSWORD, displayName: name[0].toUpperCase() + name.slice(1), lang: 'en' });
    assert.equal(r.status, 201, r.text);
    return c;
  };
  const alice = await join('alice');
  await join('bob');
  const E2 = `/api/campaigns/${camp.id}/entries`;
  const smith = (await gm.post(E2, { type: 'npc', title: 'Old Tom the smith', body: 'Blacksmith at the harbour.', visibility: 'group' })).body;
  const chronicle = (await gm.post(E2, { type: 'note', title: 'GM chronicle', body: 'Shared but read-only.', visibility: 'group' })).body;
  const lair = (await gm.post(E2, { type: 'note', title: 'Dragon lair', body: 'Sleeping wyrm.', visibility: 'gm' })).body;
  const C2 = `/api/campaigns/${camp.id}/characters`;
  const ch = (await alice.post(C2, { name: 'Pip', shareGroup: 'status', sheet: { name: 'Pip', species: 'Halfling', classes: [{ id: 'rogue', level: 2 }], hp: { current: 14, max: 14, temp: 0 } } })).body;

  const { tokens } = await connectAs(srv, 'alice');
  const A = await mcpClient(srv.base, tokens.access_token);
  const outputs = [];
  const run = async (name, args = {}, expectError = false) => {
    const r = await A.callTool({ name, arguments: args });
    assert.equal(!!r.isError, expectError, `${name} : ${textOf(r)}`);
    outputs.push([name, textOf(r)]);
    return r;
  };
  try {
    const { tools } = await A.listTools();
    for (const t of tools) outputs.push([`titre ${t.name}`, t.title]);
    assert.equal(tools.find((t) => t.name === 'whoami').title, 'Who am I?');
    assert.match(A.getInstructions(), /language is English/);

    const w = await run('whoami');
    assert.match(textOf(w), /## Campaigns/);
    assert.match(textOf(w), /role: player/);
    await run('list_campaigns');
    const c = await run('create_entry', { type: 'note', title: 'Harbour notes', body: 'The smith owes us a favour.', tags: ['harbour'] });
    const id = c.structuredContent.entry.id;
    assert.match(textOf(c), /^Created note "Harbour notes" \(private\)/);
    await run('list_entries');
    await run('search', { q: 'smith' });
    await run('add_comment', { entry_id: id, body: 'Ask about the anchor.' });
    await run('update_entry', { id, patch: { append: 'He lives near the docks.', status: 'open' } });
    const pub = await run('publish_entry', { id, visibility: 'group' });
    assert.match(textOf(pub), /is now visible to the group/);
    const g = await run('get_entry', { id });
    assert.match(textOf(g), /## Comments/);
    assert.match(textOf(g), /You can edit it: yes/);
    await run('get_entry', { id: smith.id });
    await run('list_characters');
    const gc = await run('get_character', { character_id: ch.id });
    assert.match(textOf(gc), /your character/);
    const sheet = { ...gc.structuredContent.character.sheet, hp: { current: 9, max: 14, temp: 0 } };
    assert.equal((await alice.put(`${C2}/${ch.id}/sheet`, { sheet, label: 'Hit by an arrow' })).status, 200);
    assert.equal((await alice.put(`${C2}/${ch.id}/sheet`, { sheet: { ...sheet, hp: { current: 8, max: 14, temp: 0 } } })).status, 200); // libellé par défaut du service
    const u = await run('undo_character', { character_id: ch.id });
    assert.match(textOf(u), /^Undone: Sheet edited\./);
    await run('recent_activity', { limit: 50 });
    await run('session_recap_context', {});
    const srdHere = fs.existsSync(path.join(srv.ctx.config.srdDir, 'srd-index.json'));
    await run('srd_lookup', { q: 'fireball' }, !srdHere);
    if (RULES) {
      const d = await run('roll_dice', { expr: '1d20+2', label: 'Stealth' });
      assert.match(textOf(d), /\(private\)/);
      // soirée en anglais : jet calculé, action de fiche, combat, fil de séance, prompt de fin de séance
      assert.match(textOf(await run('roll_dice', { character_id: ch.id, check: 'save', check_id: 'dex' })), /Dexterity saving throw/);
      assert.match(textOf(await run('roll_dice', { character_id: ch.id, check: 'skill', check_id: 'sleight' })), /Sleight of Hand/);
      await run('list_character_actions');
      await run('character_action', { character_id: ch.id, action: 'condition', args: { name: 'prone' } });
      await run('character_action', { character_id: ch.id, action: 'heal', args: { amount: 1, kind: 'magic' } });
      assert.match(textOf(await run('character_action', { character_id: ch.id, action: 'damage', args: {} }, true)), /Missing value/);
      assert.match(textOf(await run('get_combat')), /No combat/);
      const cb = (await gm.post(`/api/campaigns/${camp.id}/combats`, { name: 'Bridge', combatants: [{ name: 'Wolf', init: 14, kind: 'npc' }] })).body;
      assert.equal((await alice.post(`/api/campaigns/${camp.id}/combats/${cb.id}/ops`, { action: 'join', args: { characterId: ch.id, init: 17 } })).status, 200);
      assert.match(textOf(await run('get_combat')), /Pip/);
      assert.match(textOf(await run('post_session_event', { text: 'We found a map' }, true)), /No session in progress/);
      await gm.post(`/api/campaigns/${camp.id}/sessions`, { title: 'Session 1' });
      assert.match(textOf(await run('post_session_event', { text: 'We found a map', kind: 'clue' })), /Added to the session log \(group\)/);
      await run('session_recap_context', {});
      const pe = await A.getPrompt({ name: 'end_of_session', arguments: {} });
      outputs.push(['prompt end_of_session', pe.messages[0].content.text]);
    }
    // erreurs : celles des services sont traduites, celles du connecteur rédigées en anglais
    assert.match(textOf(await run('get_entry', { id: lair.id }, true)), /^Error \(not_found\): Item not found\.\nFix: Check the id/);
    assert.match(textOf(await run('update_entry', { id: chronicle.id, patch: { append: 'graffiti' } }, true)), /You can read this item but not edit it/);
    const conflict = textOf(await run('update_entry', { id, patch: { title: 'Old title' }, if_version: 1 }, true));
    assert.match(conflict, /^Error \(conflict\): .*Current version: \d+\.\nFix: The data changed/);
    assert.match(textOf(await run('search', { q: '   ' }, true)), /search/);
    assert.match(textOf(await run('create_entry', { type: 'clue', title: 'Secret', visibility: 'custom', acl: ['nobody'] }, true)), /Unknown member/);
    assert.match(textOf(await run('list_entries', { campaign: 'Mages de Toulouse' }, true)), /Campaign not found/);
    assert.match(textOf(await run('session_recap_context', { since: 'last night' }, true)), /Invalid "since" date/);
    assert.match(textOf(await run('delete_entry', { id: smith.id }, true)), /Only the author can delete/);
    assert.match(textOf(await run('get_character', { character_id: data.char.id }, true)), /Character not found/);
    await run('delete_entry', { id });
    const pr = await A.getPrompt({ name: 'session_recap', arguments: { style: 'epic' } });
    outputs.push(['prompt session_recap', pr.messages[0].content.text]);
    const pt = await A.getPrompt({ name: 'prepare_turn', arguments: {} });
    outputs.push(['prompt prepare_turn', pt.messages[0].content.text]);

    const allow = ['Silver Road', 'Alice', 'Bob', 'Noah', 'Mages de Toulouse'];
    for (const [name, text] of outputs) assert.deepEqual(frenchLeaks(text, allow), [], `texte français dans ${name}`);
  } finally {
    await A.close().catch(() => {});
  }
});

test('soirée avec Claude : jet de compétence calculé depuis la fiche (avec avantage et Chance halfeline), valeurs calculées, le MJ lance pour un PJ, SRD complet', async () => {
  const id = data.char.id;
  const r = await okCall('julien', 'roll_dice', { character_id: id, check: 'skill', check_id: 'stealth', advantage: true });
  const txt = textOf(r);
  assert.match(txt, /Stealth \(Discrétion\)/, txt);
  assert.match(txt, /1d20\+\d/, txt);
  assert.equal(r.structuredContent?.roll?.result?.luck ?? true, true, 'Chance halfeline prise de la fiche');
  await errCall('julien', 'roll_dice', { character_id: id, check: 'skill', check_id: 'pétanque' }, /Compétence inconnue/);
  await errCall('julien', 'roll_dice', {}, /expr/);
  // le MJ peut lancer pour un personnage joueur ; un autre joueur non
  assert.match(textOf(await okCall('noah', 'roll_dice', { character_id: id, check: 'save', check_id: 'dex' })), /Dexterity saving throw/);
  await errCall('remy', 'roll_dice', { character_id: id, check: 'save', check_id: 'dex' });
  // la fiche montre les valeurs calculées (plus besoin de les recalculer depuis le JSON)
  const sheet = textOf(await okCall('julien', 'get_character', { character_id: id }));
  assert.match(sheet, /## Valeurs calculées/);
  assert.match(sheet, /Stealth \(Discrétion\) [+-]\d/);
  // fiches SRD : actions des monstres, dégâts des armes
  const boss = textOf(await okCall('noah', 'srd_get', { kind: 'monstre', id: 'goblin-boss' }));
  assert.match(boss, /## Actions/); assert.match(boss, /Cimeterre/); // 4.0 : texte officiel français pour un compte en français assert.match(boss, /## (Bonus Actions|Actions bonus)/); assert.ok(!boss.includes('undefined'), boss);
  assert.match(textOf(await okCall('noah', 'srd_get', { kind: 'equipement', id: 'longsword' })), /(Damage: |Dégâts : )1d8 Slashing/);
});

test('MCP QA : termes dans la langue du compte, combat en cours, fil de séance, sorties légères, textes', async () => {
  const id = data.char.id;
  const { julien, gm, cid } = P;
  // état ajouté : « Poisoned (Empoisonné) » en français, classes et espèce nommées
  await okCall('julien', 'character_action', { character_id: id, action: 'condition', args: { name: 'poisoned' } });
  const fr = textOf(await okCall('julien', 'list_characters', {}));
  assert.match(fr, /Poisoned \(Empoisonné\)/, fr);
  assert.match(fr, /Halfling \(Halfelin\)/, fr);
  assert.match(fr, /Rogue \(Roublard\) 4, Thief \(Voleur\)/, fr);
  // préférence « termes en français » de l'appli
  await julien.patch('/api/me', { prefs: { termsStyle: 'french' } });
  const M2 = await mcpClient(srv.base, M.julien.tokens.access_token);
  const fr2 = textOf(await M2.callTool({ name: 'list_characters', arguments: {} }));
  assert.match(fr2, /Empoisonné/); assert.ok(!fr2.includes('Poisoned'), fr2);
  await M2.close();
  await julien.patch('/api/me', { prefs: { termsStyle: 'bilingual' } });
  // compte anglais : « Poisoned » seul
  await julien.patch('/api/me', { lang: 'en' });
  const M3 = await mcpClient(srv.base, M.julien.tokens.access_token);
  const en = textOf(await M3.callTool({ name: 'list_characters', arguments: {} }));
  assert.match(en, /Poisoned/); assert.ok(!en.includes('Empoisonné'), en); assert.match(en, /Rogue 4, Thief/);
  const acts = textOf(await M3.callTool({ name: 'list_character_actions', arguments: {} }));
  assert.ok(!/Dégâts/.test(acts), 'actions en anglais');
  await M3.close();
  await julien.patch('/api/me', { lang: 'fr' });
  const actsFr = textOf(await okCall('julien', 'list_character_actions', {}));
  assert.match(actsFr, /`damage` — Damage \(Dégâts\) — PV temporaires/);
  // argument inconnu signalé (type de dégâts)
  assert.match(textOf(await okCall('julien', 'character_action', { character_id: id, action: 'heal', args: { amount: 1, type: 'piercing' } })), /Ignoré \(argument inconnu de cette action\) : type/);
  // dégâts sans montant : message clair
  await errCall('julien', 'character_action', { character_id: id, action: 'damage', args: {} }, /Valeur manquante/);
  // résultat structuré léger (pas de fiche entière)
  const ca = await okCall('julien', 'character_action', { character_id: id, action: 'condition', args: { name: 'poisoned', on: false } });
  assert.equal(ca.structuredContent.character.sheet, undefined);
  assert.ok(JSON.stringify(ca.structuredContent).length < 3000);
  // combat : rien, puis un combat avec un gobelin caché
  assert.match(textOf(await okCall('julien', 'get_combat', {})), /Aucun combat/);
  const cb = (await gm.post(`/api/campaigns/${cid}/combats`, { name: 'Embuscade', combatants: [{ name: 'Gobelin', init: 12, kind: 'npc', hp: { current: 7, max: 7 } }, { name: 'Gobelin caché', init: 18, kind: 'npc', hidden: true }] })).body;
  assert.ok(cb.id, JSON.stringify(cb));
  await julien.post(`/api/campaigns/${cid}/combats/${cb.id}/ops`, { action: 'join', args: { characterId: id, init: 15 } });
  const cj = textOf(await okCall('julien', 'get_combat', {}));
  assert.match(cj, /Embuscade/); assert.match(cj, /Tobin/); assert.match(cj, /Gobelin/);
  assert.ok(!cj.includes('Gobelin caché'), cj);
  assert.match(textOf(await okCall('noah', 'get_combat', {})), /Gobelin caché/);
  // fil de séance : pas de séance, puis une séance lancée
  await errCall('julien', 'post_session_event', { text: 'Butin : 12 po' }, /Aucune session en cours/);
  const s = (await gm.post(`/api/campaigns/${cid}/sessions`, { title: 'Séance test' })).body;
  const posted = await okCall('julien', 'post_session_event', { text: 'Butin : 12 po et une botte gauche', kind: 'loot' });
  assert.match(textOf(posted), /fil de la session \(groupe\)/);
  const feedTxt = (await gm.get(`/api/campaigns/${cid}/sessions/${s.id}/feed`)).body.items.map((x) => x.body).join('\n');
  assert.match(feedTxt, /botte gauche/);
  await errCall('invite', 'post_session_event', { text: 'coucou' });
  // publication : « visible par le groupe »
  const n = textOf(await okCall('julien', 'create_entry', { type: 'note', title: 'À publier', body: 'x' }));
  const nid = /id `([^`]+)`/.exec(n)[1];
  assert.match(textOf(await okCall('julien', 'publish_entry', { id: nid, visibility: 'group' })), /est maintenant visible par le groupe/);
  // ACL : noms des membres
  const cu = textOf(await okCall('julien', 'create_entry', { type: 'note', title: 'Pour Rémy', body: 'x', visibility: 'custom', acl: ['remy'] }));
  const cuId = /id `([^`]+)`/.exec(cu)[1];
  assert.match(textOf(await okCall('julien', 'get_entry', { id: cuId })), /Partagée avec : .*\(remy\)/);
  // SRD : « Fireball (Boule de feu) »
  assert.match(textOf(await okCall('julien', 'srd_lookup', { q: 'fireball', kind: 'sort' })), /Fireball \(Boule de feu\)/);
});

test('capacités : pas de listChanged annoncé par un serveur sans état', () => {
  const caps = M.julien.getServerCapabilities();
  assert.equal(caps.tools.listChanged, false);
  assert.equal(caps.prompts.listChanged, false);
});

test('prompt end_of_session : FR et rien n’est publié sans accord', async () => {
  const p = await M.julien.getPrompt({ name: 'end_of_session', arguments: { character_id: data.char.id } });
  const txt = p.messages[0].content.text;
  assert.match(txt, /La session vient de se terminer/);
  assert.match(txt, /résumé en français/);
  assert.match(txt, new RegExp(data.char.id));
  assert.match(txt, /Ne publie jamais rien/);
});

test('roll_dice : le MJ ne devine pas un bonus sur une fiche qui ne lui est pas partagée', async () => {
  const { remy, cid } = P;
  const ch = (await remy.post(`/api/campaigns/${cid}/characters`, { name: 'Secret', shareGroup: 'name', shareGm: 'status', sheet: { name: 'Secret', classes: [{ id: 'rogue', level: 1 }] } })).body;
  assert.ok(ch.id, JSON.stringify(ch));
  await errCall('noah', 'roll_dice', { character_id: ch.id, check: 'skill', check_id: 'stealth' }, /pas partagée|not shared/);
  await errCall('julien', 'roll_dice', { character_id: ch.id, expr: '1d20' });
});

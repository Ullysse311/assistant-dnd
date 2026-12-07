// Combat partagé, fichiers, secrets, IA (client simulé), exports, import Tobin HQ, Slack
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, party } from './helpers.js';

let srv, P, tobinId, remyCharId;
before(async () => {
  srv = await startServer(); P = await party(srv);
  const C = `/api/campaigns/${P.cid}/characters`;
  tobinId = (await P.julien.post(C, { name: 'Tobin', sheet: { name: 'Tobin', hp: { current: 35, max: 35, temp: 0 }, ac: 16 }, shareGroup: 'status' })).body.id;
  remyCharId = (await P.remy.post(C, { name: 'Mass Baf’', sheet: { name: 'Mass Baf’', hp: { current: 20, max: 40, temp: 0 } }, shareGroup: 'full' })).body.id;
});
after(async () => { await srv.close(); });
const B = () => `/api/campaigns/${P.cid}`;

test('combat : lancement par le MJ, inscriptions, ordre, tours, cachés, c’est à toi', async () => {
  const { gm, julien, remy, guest } = P;
  assert.equal((await guest.post(`${B()}/combats`, {})).status, 403);
  const c = (await gm.post(`${B()}/combats`, { name: 'Embuscade', combatants: [{ name: 'Gobelin A', init: 12, hp: 7, ac: 15 }, { name: 'Chef caché', init: 25, hp: 30, hidden: true }] })).body;
  assert.equal(c.canDrive, true);
  assert.equal((await julien.post(`${B()}/combats`, {})).status, 409, 'un seul combat actif');
  const j = (await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'join', args: { characterId: tobinId, init: 18 } })).body;
  assert.equal(j.canDrive, false);
  assert.equal(j.order.some((x) => x.name === 'Chef caché'), false, 'combattant caché invisible pour un joueur');
  assert.equal(j.order.find((x) => x.name === 'Gobelin A').hp, undefined, 'PV des monstres cachés aux joueurs');
  assert.equal((await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'join', args: { characterId: remyCharId, init: 3 } })).status, 403, 'on n’inscrit que son perso');
  await remy.post(`${B()}/combats/${c.id}/ops`, { action: 'join', args: { characterId: remyCharId, init: 15 } });
  let g = (await gm.get(`${B()}/combat`)).body.current;
  assert.deepEqual(g.order.map((x) => x.name), ['Chef caché', 'Tobin', 'Mass Baf’', 'Gobelin A']);
  assert.equal(g.order.find((x) => x.name === 'Tobin').hpState, 'unhurt');
  assert.equal(g.order.find((x) => x.name === 'Mass Baf’').hp.current, 20, 'partage complet → PV chiffrés');
  // Tobin partage seulement son état : Rémy voit l'état, pas les PV
  const asRemy = (await remy.get(`${B()}/combat`)).body.current;
  assert.equal(asRemy.order.find((x) => x.name === 'Tobin').hp, undefined);
  assert.equal(asRemy.order.find((x) => x.name === 'Tobin').hpState, 'unhurt');
  assert.equal(asRemy.turnId, null, 'le tour du combattant caché n’est pas révélé');
  // Julien ne peut pas passer le tour d'un autre
  assert.equal((await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'next' })).status, 403);
  // SSE de Julien : il reçoit « your_turn »
  const ctl = new AbortController();
  const res = await fetch(`${srv.base}${B()}/events`, { headers: { cookie: julien.cookie }, signal: ctl.signal });
  const reader = res.body.getReader(); const got = [];
  const pump = (async () => { const dec = new TextDecoder(); try { for (;;) { const { value, done } = await reader.read(); if (done) break; got.push(dec.decode(value)); } } catch { /* */ } })();
  await new Promise((r) => setTimeout(r, 80));
  g = (await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'next', ifVersion: g.version })).body;
  assert.equal(g.order.find((x) => x.id === g.turnId).name, 'Tobin');
  await new Promise((r) => setTimeout(r, 120)); ctl.abort(); await pump;
  assert.ok(got.join('').includes('your_turn'));
  // Julien termine son tour lui-même
  g = (await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'next' })).body;
  assert.equal(g.order.find((x) => x.id === g.turnId).name, 'Mass Baf’');
  // version périmée
  assert.equal((await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'next', ifVersion: 1 })).status, 409);
  // dégâts au gobelin, révélation du chef, fin
  const gob = g.order.find((x) => x.name === 'Gobelin A');
  let gg = (await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'update', args: { id: gob.id, damage: 5 } })).body;
  assert.equal(gg.order.find((x) => x.id === gob.id).hp.current, 2);
  const chef = gg.order.find((x) => x.name === 'Chef caché');
  await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'update', args: { id: chef.id, hidden: false } });
  assert.ok((await remy.get(`${B()}/combat`)).body.current.order.some((x) => x.name === 'Chef caché'));
  // tour complet : le round augmente
  for (let i = 0; i < 4; i++) gg = (await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'next' })).body;
  assert.equal(gg.round, 2);
  assert.equal((await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'end' })).status, 403);
  assert.equal((await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'end' })).status, 200);
  assert.equal((await gm.get(`${B()}/combat`)).body.current, null);
  assert.equal((await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'next' })).status, 400);
});

test('combat lancé par un joueur (sans MJ) : il le pilote', async () => {
  const { julien, remy } = P;
  const c = (await julien.post(`${B()}/combats`, { combatants: [{ kind: 'pc', characterId: tobinId, init: 10 }, { name: 'Loup', init: 12, hp: 11 }] })).body;
  assert.equal(c.canDrive, true);
  assert.equal(c.order.find((x) => x.name === 'Loup').hp.current, 11);
  assert.equal((await remy.post(`${B()}/combats/${c.id}/ops`, { action: 'end' })).status, 403);
  assert.equal((await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'end' })).status, 200);
});

// Petites images valides (signatures réelles)
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function upload(client, buf, fields = {}) {
  const fd = new FormData();
  fd.append('file', new Blob([buf]), 'portrait.png');
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const r = await fetch(`${srv.base}${B()}/assets`, { method: 'POST', body: fd, headers: { cookie: client.cookie, 'x-grimoire': '1' } });
  return { status: r.status, body: await r.json() };
}

test('fichiers : signature vérifiée, visibilité, suppression', async () => {
  const { julien, remy, gm, guest } = P;
  assert.equal((await upload(julien, Buffer.from('<script>alert(1)</script>'))).status, 400, 'contenu non image refusé');
  const priv = (await upload(julien, PNG)).body;
  assert.equal(priv.mime, 'image/png');
  const pub = (await upload(julien, PNG, { visibility: 'group' })).body;
  const get = (c, a) => fetch(`${srv.base}${a.url}`, { headers: { cookie: c.cookie } });
  assert.equal((await get(julien, priv)).status, 200);
  assert.equal((await get(remy, priv)).status, 404);
  assert.equal((await get(gm, priv)).status, 404);
  const r = await get(guest, pub);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'image/png');
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
  assert.equal((await upload(guest, PNG)).status, 403);
  assert.equal((await remy.del(`${B()}/assets/${pub.id}`)).status, 403);
  assert.equal((await julien.del(`${B()}/assets/${pub.id}`)).status, 200);
  assert.equal((await get(guest, pub)).status, 404);
});

test('secrets : jamais renvoyés en clair, validation, portée', async () => {
  const { julien, remy, gm } = P;
  assert.equal((await julien.put('/api/me/secrets/anthropic', { value: 'pas-une-cle' })).status, 400);
  const s = (await julien.put('/api/me/secrets/anthropic', { value: 'sk-ant-api03-ABCDEFGHIJKLMNOPQRSTUVWXYZ1234' })).body;
  assert.deepEqual(Object.keys(s).sort(), ['hint', 'kind', 'set', 'updatedAt']);
  assert.equal(s.hint, '…1234');
  const raw = srv.ctx.db.prepare("SELECT enc_value FROM secrets WHERE scope='user'").get().enc_value;
  assert.ok(!raw.includes('ABCDEFGH'), 'chiffré en base');
  assert.equal((await remy.get('/api/me/secrets')).body.anthropic.set, false);
  assert.equal((await julien.get(`${B()}/secrets`)).status, 403, 'secrets de campagne : MJ seulement');
  assert.equal((await gm.put(`${B()}/secrets/slack_webhook`, { value: 'https://exemple.com/hook' })).status, 400);
  assert.equal((await gm.put(`${B()}/secrets/slack_webhook`, { value: 'https://hooks.slack.com/services/T000/B000/XXXX' })).status, 200);
  assert.equal((await julien.get(`${B()}/slack`)).body.configured, true);
});

test('IA : clé requise, contexte limité aux droits du joueur, flux SSE', async () => {
  const { julien, remy, guest, gm } = P;
  // Rémy n'a pas de clé (ni la campagne, ni le serveur)
  assert.equal((await remy.post(`${B()}/ai`, { mode: 'ask', input: 'Bonjour' })).status, 412);
  const calls = [];
  srv.ctx.aiFactory = () => ({
    messages: {
      create: async (p) => { calls.push(p); return { content: [{ type: 'text', text: p.system.includes('clean note') ? '{"title":"Propre","body":"Texte","newEntities":[]}' : 'Réponse' }], model: p.model, usage: { input_tokens: 1, output_tokens: 1 }, stop_reason: 'end_turn' }; },
      stream: (p) => { calls.push(p); const handlers = {}; return { on: (ev, fn) => { handlers[ev] = fn; }, finalMessage: async () => { handlers.text?.('Bon'); handlers.text?.('jour'); return { usage: {}, stop_reason: 'end_turn' }; }, controller: new AbortController() }; },
    },
  });
  await remy.post(`${B()}/entries`, { type: 'note', title: 'Secret de Rémy', body: 'La baguette magique est cachée sous le four' });
  await remy.post(`${B()}/entries`, { type: 'place', title: 'Boulangerie', body: 'La baguette du groupe vient d’ici', visibility: 'group' });
  const r = await julien.post(`${B()}/ai`, { mode: 'memory', input: 'Où est la baguette ?' });
  assert.equal(r.status, 200);
  assert.equal(r.body.text, 'Réponse');
  const sys = calls.at(-1).system;
  assert.ok(sys.includes('Boulangerie'), 'le contexte contient la page commune');
  assert.ok(!sys.includes('sous le four'), 'jamais la note privée d’un autre joueur');
  assert.ok(sys.includes('Do not suggest in-character roleplay lines'), 'pas de répliques RP par défaut');
  // modes : MJ seulement, invité limité
  assert.equal((await julien.post(`${B()}/ai`, { mode: 'generator', input: 'Une taverne' })).status, 403);
  assert.equal((await julien.post(`${B()}/ai`, { mode: 'inconnu', input: 'x' })).status, 400);
  const cl = (await julien.post(`${B()}/ai`, { mode: 'cleanup', input: 'euh le forgeron ren il a dit que' })).body;
  assert.equal(cl.json.title, 'Propre');
  assert.equal(calls.at(-1).model, srv.ctx.config.aiModelFast);
  // flux
  const s = await fetch(`${srv.base}${B()}/ai?stream=1`, { method: 'POST', headers: { cookie: julien.cookie, 'x-grimoire': '1', 'content-type': 'application/json' }, body: JSON.stringify({ mode: 'ask', input: 'Salut' }) });
  const txt = await s.text();
  assert.match(txt, /event: text/); assert.match(txt, /event: done/); assert.match(txt, /"text":"Bonjour"/);
  // la clé de campagne (MJ) sert à tout le monde
  await gm.put(`${B()}/secrets/anthropic`, { value: 'sk-ant-api03-CAMPAGNEKEY0000000000' });
  assert.equal((await guest.post(`${B()}/ai`, { mode: 'rules', input: 'Sneak Attack ?' })).status, 403, 'clé de campagne : pas pour les invités par défaut');
  await gm.patch(`${B()}`, { settings: { aiGuests: true } });
  assert.equal((await guest.post(`${B()}/ai`, { mode: 'rules', input: 'Sneak Attack ?' })).status, 200, 'sauf si le MJ l’autorise');
  // quota horaire sur une clé partagée
  srv.ctx.config.aiPerHour = 2; srv.ctx.aiCalls = new Map();
  assert.equal((await remy.post(`${B()}/ai`, { mode: 'ask', input: 'a' })).status, 200);
  assert.equal((await remy.post(`${B()}/ai`, { mode: 'ask', input: 'b' })).status, 200);
  const q = await remy.post(`${B()}/ai`, { mode: 'ask', input: 'c' });
  assert.equal(q.status, 429); assert.equal(q.body.error.code, 'ai_quota');
  delete srv.ctx.config.aiPerHour;
  assert.equal((await guest.post(`${B()}/ai`, { mode: 'turn', input: 'Mon tour' })).status, 403);
  assert.equal((await remy.get(`${B()}/ai`)).body.source, 'campaign');
  delete srv.ctx.aiFactory;
});

test('exports : JSON, coffre Markdown (zip), ICS, livre de campagne', async () => {
  const { julien, remy } = P;
  const a = (await julien.post(`${B()}/entries`, { type: 'npc', title: 'Ren/le forgeron', body: 'Ami' })).body;
  await julien.post(`${B()}/entries`, { type: 'note', title: 'Note', body: `Voir [[entry:${a.id}]]` });
  await julien.post(`${B()}/entries`, { type: 'session', title: 'Session 2', visibility: 'group', data: { date: '2026-12-08', time: '20:00' } });
  const j = (await julien.get(`${B()}/export?format=json`)).body;
  assert.equal(j.app, 'Grimoire de la Guilde');
  assert.ok(j.entries.every((e) => e.mine));
  assert.ok(j.characters.some((c) => c.name === 'Tobin'));
  const z = await fetch(`${srv.base}${B()}/export?format=md`, { headers: { cookie: julien.cookie } });
  assert.equal(z.headers.get('content-type'), 'application/zip');
  const buf = Buffer.from(await z.arrayBuffer());
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  const s = buf.toString('utf8');
  assert.ok(s.includes('Grimoire/PNJ/Ren-le forgeron.md'), 'nom de fichier assaini');
  assert.ok(s.includes('Voir [[Ren-le forgeron]]'), 'liens Obsidian');
  // vérifie l'archive avec unzip si présent
  const tmp = `${srv.dir}/x.zip`; fs.writeFileSync(tmp, buf);
  const { spawnSync } = await import('node:child_process');
  const u = spawnSync('unzip', ['-t', tmp]);
  if (!u.error) assert.equal(u.status, 0, u.stdout.toString());
  const ics = await (await fetch(`${srv.base}${B()}/export?format=ics`, { headers: { cookie: remy.cookie } })).text();
  assert.match(ics, /BEGIN:VEVENT[\s\S]*SUMMARY:Session : Session 2/);
  const book = (await remy.get(`${B()}/book`)).body;
  assert.ok(book.sessions.some((x) => x.title === 'Session 2'));
  assert.ok(!book.wiki.some((x) => x.title === 'Ren/le forgeron'), 'le livre ne contient que le public');
});

test('import Tobin HQ : aperçu, import privé, sans doublon au second passage', async () => {
  const { julien, remy } = P;
  const backup = JSON.parse(fs.readFileSync(new URL('../fixtures/tobinhq-backup.json', import.meta.url)));
  assert.equal((await julien.post(`${B()}/import/tobinhq/preview`, { app: 'Autre' })).status, 400);
  const pv = (await julien.post(`${B()}/import/tobinhq/preview`, backup)).body;
  assert.equal(pv.character, 'Tobin « Lefty » Sinistrel');
  assert.equal(pv.journal.npcs, 8);
  const r = (await julien.post(`${B()}/import/tobinhq`, { backup })).body;
  assert.ok(r.created > 40, `créés : ${r.created}`);
  assert.ok(r.linked > 0);
  assert.ok(r.character?.id);
  const quests = (await julien.get(`${B()}/entries?type=quest&owner=me&limit=100`)).body.items;
  assert.ok(quests.some((q) => q.title.startsWith('Retrouver la Left Sock')));
  assert.ok(quests.every((q) => q.visibility === 'private'), 'tout arrive en privé');
  assert.equal((await remy.get(`${B()}/entries?type=quest&limit=100`)).body.items.filter((q) => q.title.startsWith('Retrouver la Left Sock')).length, 0);
  const reg = (await julien.get(`${B()}/entries?type=collection&owner=me`)).body.items.find((c) => c.title === 'Registre des chaussures gauches');
  const regFull = (await julien.get(`${B()}/entries/${reg.id}`)).body;
  assert.equal(regFull.children.length, 1);
  assert.equal(regFull.children[0].data.odeur, 'Soufre');
  const again = (await julien.post(`${B()}/import/tobinhq`, { backup })).body;
  assert.equal(again.created, 0);
  assert.ok(again.character.skipped);
});

test('Slack : confirmation obligatoire, envoi par webhook', async () => {
  const { julien, guest } = P;
  const sent = [];
  srv.ctx.slackFetch = async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return { ok: true, status: 200 }; };
  assert.equal((await julien.post(`${B()}/slack`, { text: 'Résumé' })).status, 400, 'sans confirm: true');
  assert.equal((await guest.post(`${B()}/slack`, { text: 'x', confirm: true })).status, 403);
  assert.equal((await julien.post(`${B()}/slack`, { text: 'Résumé de session', confirm: true })).status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.text, 'Résumé de session');
  srv.ctx.slackFetch = async () => ({ ok: false, status: 404 });
  assert.equal((await julien.post(`${B()}/slack`, { text: 'x', confirm: true })).status, 502);
  delete srv.ctx.slackFetch;
});

test('soirée de jeu : lancer, rejoindre, fil commun privé/public, terminer', async () => {
  const { julien, remy, guest, gm } = P;
  assert.equal((await guest.post(`${B()}/sessions`, {})).status, 403);
  const s = (await julien.post(`${B()}/sessions`, { title: 'Session plage' })).body;
  assert.equal(s.data.status, 'live');
  assert.equal(s.visibility, 'group');
  assert.ok((await remy.get(`${B()}/sessions/live`)).body.items.some((x) => x.id === s.id));
  const j = (await remy.post(`${B()}/sessions/${s.id}/join`, { characterId: remyCharId })).body;
  assert.deepEqual(j.data.present.sort(), [julien.user.id, remy.user.id].sort());
  await remy.post(`${B()}/sessions/${s.id}/feed`, { body: 'Le chef gobelin est mort', kind: 'kill' });
  await julien.post(`${B()}/sessions/${s.id}/feed`, { body: 'Je garde la bague pour moi', visibility: 'private' });
  assert.equal((await remy.post(`${B()}/sessions/${s.id}/feed`, { body: '' })).status, 400);
  const fr = (await remy.get(`${B()}/sessions/${s.id}/feed`)).body.items;
  assert.deepEqual(fr.map((x) => x.body), ['Le chef gobelin est mort'], 'la ligne privée de Julien reste privée');
  assert.equal((await julien.get(`${B()}/sessions/${s.id}/feed`)).body.items.length, 2);
  assert.equal((await guest.post(`${B()}/sessions/${s.id}/end`)).status, 403);
  const ended = (await remy.post(`${B()}/sessions/${s.id}/end`, { summary: '## Résumé\n- Le chef gobelin est mort' })).body;
  assert.equal(ended.data.status, 'ended');
  assert.match(ended.body, /chef gobelin/);
  assert.equal((await gm.post(`${B()}/sessions/${s.id}/end`)).status, 400);
  // 2.11 : notes d'une soirée passée corrigées après coup
  const fixed = await remy.patch(`${B()}/entries/${s.id}`, { body: '## Résumé\n- Le chef gobelin est mort, et son loup aussi', ifVersion: ended.version });
  assert.equal(fixed.status, 200);
  assert.equal(fixed.body.data.recap, '## Résumé\n- Le chef gobelin est mort, et son loup aussi', 'le résumé affiché suit la correction');
  assert.equal(fixed.body.data.status, 'ended', 'la soirée reste terminée');
  const listed = (await julien.get(`${B()}/entries?type=session&full=1&limit=50`)).body.items.find((x) => x.id === s.id);
  assert.match(listed.data.recap, /son loup aussi/);
  const revs = (await remy.get(`${B()}/entries/${s.id}/revisions`)).body.items;
  assert.ok(revs.some((r) => r.body === '## Résumé\n- Le chef gobelin est mort'), 'l’ancien texte reste dans l’historique');
  const line = fr[0];
  assert.equal((await remy.patch(`${B()}/entries/${line.id}`, { title: 'Le chef gobelin est mort (flèche de Remy)', body: 'Le chef gobelin est mort (flèche de Remy)', ifVersion: line.version })).status, 200, 'chacun corrige ses lignes');
  assert.equal((await julien.patch(`${B()}/entries/${line.id}`, { body: 'Non, c’est moi' })).status, 403, 'pas celles des autres');
  assert.equal((await gm.patch(`${B()}/entries/${line.id}`, { body: 'Le chef gobelin est mort (flèche de Remy, coup critique)' })).status, 200, 'le MJ corrige les lignes du groupe');
  const priv = (await julien.get(`${B()}/sessions/${s.id}/feed`)).body.items.find((x) => x.visibility === 'private');
  assert.equal((await gm.patch(`${B()}/entries/${priv.id}`, { body: 'lu' })).status, 404, 'une ligne privée reste privée, même pour le MJ');
  assert.equal((await guest.patch(`${B()}/entries/${line.id}`, { body: 'x' })).status, 403);
  const after = (await remy.get(`${B()}/sessions/${s.id}/feed`)).body.items.find((x) => x.id === line.id);
  assert.match(after.body, /coup critique/);
  assert.equal(after.data.kind, 'kill', 'le type de la ligne ne change pas');
});

test('succès et panthéon', async () => {
  const { julien, remy } = P;
  const a = (await julien.get(`${B()}/achievements`)).body.items;
  const first = a.find((x) => x.id === 'sessions-1');
  assert.equal(first.earned, true, 'une session a été jouée plus haut');
  assert.equal(a.find((x) => x.id === 'first-dragon').earned, false);
  await remy.post(`${B()}/entries`, { type: 'creature', title: 'Jeune dragon bleu', visibility: 'group', data: { status: 'vaincu' } });
  assert.equal((await julien.get(`${B()}/achievements`)).body.items.find((x) => x.id === 'first-dragon').earned, true);
  await remy.patch(`${B()}/characters/${remyCharId}`, { status: 'dead', epitaph: 'Il a giflé un dragon. Une fois.' });
  const p = (await julien.get(`${B()}/pantheon`)).body.items;
  assert.equal(p[0].name, 'Mass Baf’');
  assert.equal(p[0].epitaph, 'Il a giflé un dragon. Une fois.');
  assert.equal((await julien.patch(`${B()}/characters/${remyCharId}`, { epitaph: 'x' })).status, 403);
});

test('statistiques de dés : consentement et jets publics seulement', async () => {
  const { julien, remy, cid } = P;
  const ins = srv.ctx.db.prepare('INSERT INTO dice_rolls (id, campaign_id, user_id, label, expr, result, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const t = new Date().toISOString();
  for (let i = 0; i < 12; i++) ins.run(`rj${i}`, cid, julien.user.id, '', '1d20', JSON.stringify({ total: 3, nat: i < 2 ? 20 : 3 }), 'group', t);
  for (let i = 0; i < 12; i++) ins.run(`rr${i}`, cid, remy.user.id, '', '1d20', JSON.stringify({ total: 15, nat: 15 }), i < 6 ? 'group' : 'private', t);
  let s = (await julien.get(`${B()}/dice/stats`)).body;
  assert.equal(s.items.length, 1, 'Rémy n’a pas accepté : invisible');
  assert.equal(s.items[0].nat20, 2);
  await remy.patch('/api/me', { prefs: { diceStats: true } });
  s = (await julien.get(`${B()}/dice/stats`)).body;
  const r = s.items.find((x) => x.name === 'remy');
  assert.equal(r.d20, 6, 'seulement ses jets publics');
  assert.equal(s.cursed, null, 'moins de 10 jets publics pour Rémy : pas de comparaison');
  assert.equal((await remy.get(`${B()}/dice/stats`)).body.items.find((x) => x.me).d20, 12, 'je vois tous mes jets');
});

test('push : clés VAPID créées au premier démarrage, module chargé sans erreur', async () => {
  assert.ok(srv.ctx.config.vapidPublic && srv.ctx.config.vapidPrivate);
  assert.equal((await P.julien.get('/api/me')).body.features.push, true);
  const warns = [];
  const orig = srv.ctx.log.warn;
  srv.ctx.log.warn = (...a) => warns.push(a.join(' '));
  try {
    const { notifyUser } = await import('../../server/services/notifications.js');
    srv.ctx.db.prepare('INSERT OR REPLACE INTO push_subscriptions (endpoint, user_id, keys, created_at) VALUES (?, ?, ?, ?)').run('https://127.0.0.1:9/push/x', P.julien.user.id, JSON.stringify({ p256dh: 'BOr3m5a7Xz1kQf2s9W9h5n7x4Yb0cR2t6Lq8w3E1u5I7o9P2a4S6d8F0g2H4j6K8l0Z2x4C6v8B0n2M4q6W8e0', auth: 'abcdefghijklmnopqrstuv' }), new Date().toISOString());
    notifyUser(srv.ctx, P.julien.user.id, P.cid, 'comment', { title: 'x', by: 'Rémy' });
    await new Promise((r) => setTimeout(r, 400));
  } finally { srv.ctx.log.warn = orig; }
  assert.ok(!warns.some((w) => /setVapidDetails|is not a function|undefined/.test(w)), warns.join('\n'));
});

test('révéler un document : le fichier suit en un seul geste ; agenda à l’heure de la campagne', async () => {
  const { gm, remy } = P;
  const a = (await upload(gm, PNG, { visibility: 'gm' })).body;
  const h = (await gm.post(`${B()}/entries`, { type: 'handout', title: 'Lettre', visibility: 'gm', data: { assetId: a.id } })).body;
  const get = () => fetch(`${srv.base}${a.url}`, { headers: { cookie: remy.cookie } });
  assert.equal((await get()).status, 404);
  await gm.post(`${B()}/entries/${h.id}/visibility`, { visibility: 'group' });
  assert.equal((await get()).status, 200);
  await gm.post(`${B()}/entries`, { type: 'session', title: 'Heure locale', visibility: 'group', data: { date: '2026-12-16', time: '19:30' } });
  const ics = await (await fetch(`${srv.base}${B()}/export?format=ics`, { headers: { cookie: remy.cookie } })).text();
  assert.match(ics, /DTSTART;TZID=Europe\/Paris:20261216T193000/);
  assert.match(ics, /DTEND;TZID=Europe\/Paris:20261216T223000/);
});

test('combat : journal rédigé dans la langue du lecteur, secrets du meneur filtrés, soins plafonnés', async () => {
  const { gm, julien } = P;
  const cur = (await gm.get(`${B()}/combat`)).body.current;
  if (cur) await (cur.canDrive ? gm : julien).post(`${B()}/combats/${cur.id}/ops`, { action: 'end' });
  const c = (await gm.post(`${B()}/combats`, { combatants: [{ name: 'Loup caché', init: 30, hp: 10, hidden: true }, { name: 'Gobelin', init: 5, hp: { current: 4, max: 7 } }] })).body;
  await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'join', args: { characterId: tobinId, init: 12 } });
  let g = (await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'next' })).body;
  const gob = g.order.find((x) => x.name === 'Gobelin');
  g = (await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'update', args: { id: gob.id, damage: -50 } })).body;
  assert.equal(g.order.find((x) => x.id === gob.id).hp.current, 7, 'soins plafonnés');
  const asJulien = (await julien.get(`${B()}/combat`)).body.current;
  assert.ok(!JSON.stringify(asJulien).includes('Loup caché'), 'le nom du combattant caché ne fuit pas');
  assert.ok(asJulien.log.some((l) => l.code === 'join' && /rejoint/.test(l.q)));
  assert.ok(g.log.some((l) => l.code === 'turn' && l.p.name === 'Loup caché' || l.code === 'turn'));
  await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'end' });
});

test('audit : un joueur qui lance le combat ne voit pas les secrets du MJ ; un MJ rétrogradé non plus', async () => {
  const { gm, remy, julien, cid } = P;
  const cur = (await gm.get(`${B()}/combat`)).body.current;
  if (cur) await gm.post(`${B()}/combats/${cur.id}/ops`, { action: 'end' });
  const c = (await remy.post(`${B()}/combats`, { combatants: [{ name: 'Rat', init: 3, hp: 4, hidden: true }] })).body;
  assert.equal(c.order.find((x) => x.name === 'Rat').hidden, false, 'un joueur ne cache rien');
  await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'add', args: { combatants: [{ name: 'Doppelganger', init: 20, hp: 52, ac: 14, hidden: true, note: 'attaque au round 2' }] } });
  const asRemy = (await remy.get(`${B()}/combat`)).body.current;
  assert.ok(!JSON.stringify(asRemy).includes('Doppelganger'), 'aucune trace du combattant caché pour le joueur meneur');
  assert.ok(!JSON.stringify(asRemy).includes('round 2'));
  const asGm = (await gm.get(`${B()}/combat`)).body.current;
  const dop = asGm.order.find((x) => x.name === 'Doppelganger');
  assert.equal(dop.hp.current, 52);
  assert.equal((await remy.post(`${B()}/combats/${c.id}/ops`, { action: 'update', args: { id: dop.id, damage: 10 } })).status, 403);
  assert.equal((await remy.post(`${B()}/combats/${c.id}/ops`, { action: 'remove', args: { id: dop.id } })).status, 403);
  // le joueur meneur gère ses propres monstres
  const rat = asRemy.order.find((x) => x.name === 'Rat');
  assert.equal((await remy.post(`${B()}/combats/${c.id}/ops`, { action: 'update', args: { id: rat.id, damage: 1 } })).status, 200);
  // trop de combattants d'un coup
  assert.equal((await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'add', args: { combatants: Array.from({ length: 70 }, (_, i) => ({ name: `G${i}`, init: 1 })) } })).status, 400);
  await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'end' });
  void julien; void cid;
});

test('audit : révisions et commentaires d’une note « choisis » ne fuient pas au nouveau destinataire', async () => {
  const { julien, remy, cid } = P;
  const sarahLike = julien; // l'auteur
  const n = (await sarahLike.post(`${B()}/entries`, { type: 'note', title: 'Plan', body: 'SECRET pour Rémy', visibility: 'custom', acl: [remy.user.id] })).body;
  await remy.post(`${B()}/entries/${n.id}/comments`, { body: 'Je couvre' });
  const gmUser = P.gm;
  await sarahLike.patch(`${B()}/entries/${n.id}`, { body: 'Texte anodin', acl: [gmUser.user.id] });
  const revs = (await gmUser.get(`${B()}/entries/${n.id}/revisions`)).body.items;
  assert.equal(revs.length, 0, 'l’ancienne version (réservée à Rémy) reste invisible');
  const full = (await gmUser.get(`${B()}/entries/${n.id}`)).body;
  assert.equal(full.comments.length, 0, 'le commentaire écrit pour Rémy reste invisible');
  assert.equal(full.revisionCount, 0);
  assert.equal((await sarahLike.get(`${B()}/entries/${n.id}/revisions`)).body.items.length, 1, 'l’auteur voit tout son historique');
  void cid;
});

test('audit : purger ne détruit jamais les éléments des autres, même en profondeur', async () => {
  const { julien, remy } = P;
  const y = (await remy.post(`${B()}/entries`, { type: 'npc', title: 'Page Y', visibility: 'group' })).body;
  const z = (await julien.post(`${B()}/entries`, { type: 'note', title: 'Note Z de Julien', parentId: y.id })).body;
  const x = (await remy.post(`${B()}/entries`, { type: 'note', title: 'X' })).body;
  await remy.patch(`${B()}/entries/${y.id}`, { parentId: x.id });
  await remy.del(`${B()}/entries/${x.id}`);
  assert.equal((await remy.del(`${B()}/entries/${x.id}/purge`)).status, 200);
  assert.equal((await julien.get(`${B()}/entries/${z.id}`)).status, 200, 'la note de Julien survit');
});

test('audit : décisions du MJ et réponses personnelles protégées côté serveur', async () => {
  const { julien, remy, gm } = P;
  const r = (await remy.post(`${B()}/entries`, { type: 'rumor', title: 'R', visibility: 'group', data: { status: 'open' } })).body;
  assert.equal((await julien.patch(`${B()}/entries/${r.id}`, { data: { status: 'confirmed' } })).status, 403);
  assert.equal((await remy.patch(`${B()}/entries/${r.id}`, { data: { status: 'confirmed' } })).status, 403, 'même l’auteur ne tranche pas');
  assert.equal((await gm.patch(`${B()}/entries/${r.id}`, { data: { status: 'confirmed' } })).status, 200);
  const ex = (await remy.post(`${B()}/entries`, { type: 'expedition', title: 'Mine', visibility: 'group', collab: true, data: { status: 'proposed', signups: [] } })).body;
  assert.equal((await julien.patch(`${B()}/entries/${ex.id}`, { data: { status: 'proposed', signups: [{ userId: julien.user.id }] } })).status, 200, 's’inscrire soi-même');
  assert.equal((await julien.patch(`${B()}/entries/${ex.id}`, { data: { status: 'scheduled', gmApproved: true, signups: [{ userId: julien.user.id }] } })).status, 403);
  assert.equal((await julien.patch(`${B()}/entries/${ex.id}`, { data: { status: 'proposed', signups: [{ userId: julien.user.id }, { userId: gm.user.id }] } })).status, 403, 'pas d’inscription au nom d’un autre');
  const cal = (await gm.post(`${B()}/entries`, { type: 'calendar', title: 'Créneaux', visibility: 'group', collab: true, data: { slots: [{ date: '2026-12-20' }], answers: {} } })).body;
  assert.equal((await julien.patch(`${B()}/entries/${cal.id}`, { data: { slots: [{ date: '2026-12-20' }], answers: { [julien.user.id]: { 0: 'yes' } } } })).status, 200);
  assert.equal((await julien.patch(`${B()}/entries/${cal.id}`, { data: { slots: [{ date: '2026-12-20' }], answers: { [julien.user.id]: { 0: 'yes' }, [remy.user.id]: { 0: 'no' } } } })).status, 403);
});

test('audit : panthéon selon le partage ; personnage et dés rattachés seulement aux siens', async () => {
  const { remy, julien } = P;
  const C = `${B()}/characters`;
  const s = (await remy.post(C, { name: 'Secret', sheet: { name: 'Secret', classes: [{ id: 'warlock', level: 7, subclass: 'fiend', patron: 'Asmodée (secret)' }], deeds: ['A tué le roi en secret'] }, shareGroup: 'name', shareGm: 'status' })).body;
  await remy.patch(`${C}/${s.id}`, { status: 'retired', epitaph: 'Parti en mer' });
  const p = (await julien.get(`${B()}/pantheon`)).body.items.find((x) => x.id === s.id);
  assert.ok(p, 'présent au panthéon');
  assert.ok(!JSON.stringify(p).includes('Asmodée') && !JSON.stringify(p).includes('roi'), JSON.stringify(p));
  assert.equal(p.epitaph, 'Parti en mer');
  assert.equal((await julien.post(`${B()}/entries`, { type: 'note', title: 'x', characterId: s.id })).status, 400);
  assert.equal((await julien.post(`${B()}/dice`, { expr: '1d20', characterId: s.id })).status, 400);
});

// ------------------------------------------------------------ équipe « Table de jeu »
test('table : les états d’un PJ au combat sont ceux de sa fiche (une seule vérité), le MJ reçoit un refus clair', async () => {
  const { gm, julien, remy } = P;
  const C = `${B()}/characters`;
  const cur = (await gm.get(`${B()}/combat`)).body.current;
  if (cur) await (cur.canDrive ? gm : julien).post(`${B()}/combats/${cur.id}/ops`, { action: 'end' });
  const t = (await julien.post(C, { name: 'Tobin T', sheet: { name: 'Tobin T', hp: { current: 35, max: 35, temp: 0 }, conditions: [], exhaustion: 0 }, shareGroup: 'status' })).body;
  const c = (await gm.post(`${B()}/combats`, { name: 'Vérité', combatants: [{ name: 'Gobelin', init: 5, hp: 7 }] })).body;
  await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'join', args: { characterId: t.id, init: 18 } });
  const me = (v) => v.order.find((x) => x.characterId === t.id);
  // depuis le combat : appliqué à la fiche par le moteur (annulable depuis la fiche)
  let v = (await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'conditions', args: { id: me((await julien.get(`${B()}/combat`)).body.current).id, conditions: ['poisoned', 'Prone'] } })).body;
  assert.deepEqual(me(v).conditions.sort(), ['poisoned', 'prone']);
  let sheet = (await julien.get(`${C}/${t.id}`)).body.sheet;
  assert.deepEqual(sheet.conditions.map((x) => x.id).sort(), ['poisoned', 'prone'], 'la fiche porte les états posés dans le combat');
  // depuis la fiche : le combat suit (le MJ et un joueur qui voit l'état)
  await julien.post(`${C}/${t.id}/actions`, { action: 'condition', args: { id: 'prone', on: false } });
  await julien.post(`${C}/${t.id}/actions`, { action: 'exhaustion', args: { value: 2 } });
  const asGm = me((await gm.get(`${B()}/combat`)).body.current);
  assert.deepEqual(asGm.conditions, ['poisoned', 'exhaustion']);
  assert.equal(asGm.exhaustion, 2);
  assert.deepEqual(me((await remy.get(`${B()}/combat`)).body.current).conditions, ['poisoned', 'exhaustion'], 'partage « état » : les états restent visibles');
  // le MJ ne modifie pas la fiche d'un joueur : refus explicite, rien n'a changé
  const refused = await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'conditions', args: { id: asGm.id, conditions: [] } });
  assert.equal(refused.status, 403);
  assert.equal(refused.body.error.code, 'pc_owner_only');
  assert.equal((await remy.post(`${B()}/combats/${c.id}/ops`, { action: 'conditions', args: { id: asGm.id, conditions: [] } })).status, 403);
  assert.equal((await julien.get(`${C}/${t.id}`)).body.sheet.conditions.length, 1);
  // épuisement depuis le combat, état libre ajouté puis retiré par son nom ; annulation par la fiche
  v = (await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'conditions', args: { id: asGm.id, conditions: ['poisoned', 'Marqué'], exhaustion: 1 } })).body;
  assert.deepEqual(me(v).conditions, ['poisoned', 'Marqué', 'exhaustion']);
  assert.equal(me(v).exhaustion, 1);
  v = (await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'conditions', args: { id: asGm.id, conditions: ['poisoned'], exhaustion: 0 } })).body;
  assert.deepEqual(me(v).conditions, ['poisoned']);
  await julien.post(`${C}/${t.id}/undo`, {});
  sheet = (await julien.get(`${C}/${t.id}`)).body.sheet;
  assert.equal(sheet.exhaustion, 1, 'chaque changement est annulable depuis la fiche');
  // les monstres gardent leurs états dans le combat (Exhaustion compris)
  const gob = v.order.find((x) => x.name === 'Gobelin');
  v = (await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'conditions', args: { id: gob.id, conditions: ['prone', 'exhaustion'] } })).body;
  assert.deepEqual(v.order.find((x) => x.id === gob.id).conditions, ['prone', 'exhaustion']);
  await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'end' });
});

test('table : « tu es le prochain » (on_deck) au joueur qui suit, en temps réel seulement', async () => {
  const { gm, julien, remy } = P;
  const cur = (await gm.get(`${B()}/combat`)).body.current;
  if (cur) await (cur.canDrive ? gm : julien).post(`${B()}/combats/${cur.id}/ops`, { action: 'end' });
  const c = (await gm.post(`${B()}/combats`, { combatants: [{ name: 'Ogre', init: 20, hp: 50 }, { name: 'Caché', init: 12, hp: 5, hidden: true }] })).body;
  await julien.post(`${B()}/combats/${c.id}/ops`, { action: 'join', args: { characterId: tobinId, init: 10 } });
  await remy.post(`${B()}/combats/${c.id}/ops`, { action: 'join', args: { characterId: remyCharId, init: 15 } });
  const ctl = new AbortController();
  const res = await fetch(`${srv.base}${B()}/events`, { headers: { cookie: julien.cookie }, signal: ctl.signal });
  const reader = res.body.getReader(); const got = [];
  const pump = (async () => { const dec = new TextDecoder(); try { for (;;) { const { value, done } = await reader.read(); if (done) break; got.push(dec.decode(value)); } } catch { /* */ } })();
  await new Promise((r) => setTimeout(r, 80));
  // Ogre → Mass Baf’ : le suivant visible est Tobin (le combattant caché est sauté)
  await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'next' });
  await new Promise((r) => setTimeout(r, 120)); ctl.abort(); await pump;
  const txt = got.join('');
  assert.ok(txt.includes('"on_deck"'), txt.slice(-600));
  assert.ok(!txt.includes('Caché'), 'rien ne fuit du combattant caché');
  const n = (await julien.get(`/api/notifications?campaign=${P.cid}`)).body.items;
  assert.ok(!n.some((x) => x.kind === 'on_deck'), 'pas enregistrée dans la cloche');
  await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'end' });
});

test('table : la notification de réponse du MJ montre le début de la réponse', async () => {
  const { gm, julien } = P;
  const q = (await julien.post(`${B()}/entries`, { type: 'question', title: 'Relance d’inspiration ?', visibility: 'gm' })).body;
  await gm.post(`${B()}/entries/${q.id}/comments`, { body: '**Oui** : tu relances un dé de ton choix, puis tu gardes le nouveau résultat même s’il est pire, c’est la règle 2024 et elle est stricte, même pour un halfelin chanceux qui a déjà relancé ses 1.' });
  let n = (await julien.get(`/api/notifications?campaign=${P.cid}`)).body.items.find((x) => x.kind === 'gm_answer' && x.payload.entryId === q.id);
  assert.ok(n, 'notification reçue');
  assert.ok(n.payload.answer.startsWith('Oui : tu relances'), n.payload.answer);
  assert.ok(n.payload.answer.length <= 140 && n.payload.answer.endsWith('…'));
  const { render } = await import('../../server/services/notifications.js');
  assert.equal(render('gm_answer', n.payload, 'en').body.startsWith('“Oui'), true);
  assert.equal(render('on_deck', { name: 'Tobin', round: 2 }, 'en').title, 'You’re up next');
  await gm.post(`${B()}/entries/${q.id}/resolve`, { resolved: true, answer: 'Non, finalement.' });
  n = (await julien.get(`/api/notifications?campaign=${P.cid}`)).body.items.filter((x) => x.kind === 'gm_answer' && x.payload.entryId === q.id);
  assert.equal(n[0].payload.answer, 'Non, finalement.');
});

test('table : bilan de la soirée (combats, monstres vaincus, dégâts subis visibles, butin de la session, documents révélés)', async () => {
  const { gm, julien, remy } = P;
  for (const s of (await gm.get(`${B()}/sessions/live`)).body.items) await gm.post(`${B()}/sessions/${s.id}/end`, {});
  const cur = (await gm.get(`${B()}/combat`)).body.current;
  if (cur) await (cur.canDrive ? gm : julien).post(`${B()}/combats/${cur.id}/ops`, { action: 'end' });
  const s = (await gm.post(`${B()}/sessions`, { title: 'Bilan' })).body;
  const h = (await gm.post(`${B()}/entries`, { type: 'handout', title: 'Carte du marais', visibility: 'gm' })).body;
  const c = (await gm.post(`${B()}/combats`, { name: 'Marais', combatants: [{ name: 'Gobelin 1', init: 9, hp: 7 }, { name: 'Gobelin 2', init: 9, hp: 7 }, { name: 'Loup', init: 3, hp: 11, hidden: true }] })).body;
  const g1 = c.order.find((x) => x.name === 'Gobelin 1');
  await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'update', args: { id: g1.id, damage: 9 } });
  const wolf = c.order.find((x) => x.name === 'Loup');
  await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'update', args: { id: wolf.id, damage: 20 } });
  await julien.post(`${B()}/characters/${tobinId}/actions`, { action: 'damage', args: { amount: 6 } });
  await julien.post(`${B()}/characters/${tobinId}/actions`, { action: 'damage', args: { amount: 2 } });
  await julien.post(`${B()}/characters/${tobinId}/undo`, {});
  await julien.post(`${B()}/entries`, { type: 'loot', title: '40 po et une clé', sessionId: s.id, data: { coins: { gp: 40 }, items: [{ name: 'clé', qty: 1 }], sessionId: s.id } });
  await gm.post(`${B()}/entries/${h.id}/visibility`, { visibility: 'group' });
  const asJ = (await julien.get(`${B()}/sessions/${s.id}/digest`)).body;
  const m = asJ.combats.find((x) => x.id === c.id);
  assert.ok(m, JSON.stringify(asJ));
  assert.deepEqual(m.defeated, [{ name: 'Gobelin', n: 1, of: 2 }], 'le loup caché ne fuit pas (QA B-17 : « 1 sur 2 », le loup caché n’est pas compté)');
  assert.equal(m.dealt, 0, 'les PV des monstres cachés aux joueurs : dégâts infligés invisibles');
  assert.deepEqual(asJ.damage.map((x) => [x.name, x.taken]), [['Tobin', 6]], 'dégâts subis (annulation déduite)');
  assert.equal(asJ.loot[0].title, '40 po et une clé');
  assert.deepEqual(asJ.revealed.map((x) => x.title), ['Carte du marais']);
  const asGm = (await gm.get(`${B()}/sessions/${s.id}/digest`)).body;
  const mg = asGm.combats.find((x) => x.id === c.id);
  assert.deepEqual(mg.defeated.map((x) => x.name).sort(), ['Gobelin', 'Loup']);
  assert.equal(mg.dealt, 29, 'dégâts annoncés par le meneur (9 + 20)');
  assert.equal(asGm.loot.length, 0, 'le butin privé de Julien reste privé');
  assert.deepEqual((await remy.get(`${B()}/sessions/${s.id}/digest`)).body.damage, [], 'Tobin ne partage que son état : pas de chiffres pour Rémy');
  await gm.post(`${B()}/combats/${c.id}/ops`, { action: 'end' });
  await gm.post(`${B()}/sessions/${s.id}/end`, {});
});

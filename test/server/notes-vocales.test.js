// 3.2 (lot 9, JO9) : notes vocales de session. Un membre (pas un invité) enregistre un mémo pendant la session ; la note
// est PRIVÉE à son auteur : jamais listée ni écoutée par un autre membre, MJ compris, tant qu'il ne la partage pas ; une
// fois partagée, les MJ seuls l'écoutent ; elle part à la corbeille unique ; le fichier d'une note effacée pour de bon
// est retiré par le ménage. Bornes : son reconnu, taille, durée, nombre par session. Les routes communes des entrées
// ne fabriquent ni ne partagent une note vocale.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, party } from './helpers.js';
import { VOICE, sniffVoice, voiceTitle, fmtDuration } from '../../shared/notesvocales.js';
import { menage } from '../../server/services/notesvocales.js';

let srv, P, B, V, sessionId;
// premiers octets d'un WebM (EBML), d'un OGG et d'un PNG
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('\x9fB\x86\x81\x01webm'), Buffer.alloc(400, 7)]);
const OGG = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(300, 1)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 0)]);

async function record(client, buf, fields = {}) {
  const fd = new FormData();
  fd.append('file', new Blob([buf]), 'note.webm');
  for (const [k, v] of Object.entries({ durationS: '12.4', ...fields })) fd.append(k, String(v));
  const r = await fetch(`${srv.base}${V}`, { method: 'POST', body: fd, headers: { cookie: client.cookie, 'x-grimoire': '1' } });
  let body = null; try { body = await r.json(); } catch { /* */ }
  return { status: r.status, body };
}
const listen = (client, url) => fetch(`${srv.base}${url}`, { headers: { cookie: client.cookie, 'x-grimoire': '1' } });

before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  V = `${B}/voice-notes`;
});
after(async () => { await srv.close(); });

test('logique pure : son reconnu par ses octets, titre, durée lisible', () => {
  assert.equal(sniffVoice(WEBM), 'audio/webm');
  assert.equal(sniffVoice(OGG), 'audio/ogg');
  assert.equal(sniffVoice(PNG), null);
  assert.equal(sniffVoice(Buffer.from('fLaC' + 'x'.repeat(20))), null, 'FLAC : pas une note vocale');
  assert.equal(sniffVoice(null), null);
  assert.match(voiceTitle('2026-12-09T21:14:00', 'fr'), /^Note vocale du 9 déc\.? à 21:14$/);
  assert.match(voiceTitle('2026-12-09T21:14:00', 'en'), /^Voice note, 9 Dec at 21:14$/);
  assert.equal(voiceTitle('nimporte', 'fr'), 'Note vocale');
  assert.equal(fmtDuration(65), '1:05');
  assert.equal(fmtDuration(-3), '0:00');
});

test('sans session en cours : refusé (409) ; un invité n’enregistre rien', async () => {
  assert.equal((await record(P.julien, WEBM)).body.error.code, 'no_live_session');
  sessionId = (await P.gm.post(`${B}/sessions`, { title: 'Session des ponts' })).body.id;
  assert.ok(sessionId);
  assert.equal((await record(P.guest, WEBM)).status, 403);
  const lg = await P.guest.get(V);
  assert.equal(lg.status, 200);
  assert.deepEqual(lg.body.items, []);
});

test('bornes : son reconnu, taille, durée, nombre par session', async () => {
  assert.equal((await record(P.julien, PNG)).body.error.code, 'voice_format');
  assert.equal((await record(P.julien, Buffer.alloc(0))).status, 400);
  assert.equal((await record(P.julien, WEBM, { durationS: VOICE.maxS + 30 })).body.error.code, 'voice_duration');
  assert.equal((await record(P.julien, WEBM, { durationS: 'abc' })).body.error.code, 'voice_duration');
  assert.equal((await record(P.julien, WEBM, { durationS: 0 })).body.error.code, 'voice_duration');
  const big = Buffer.concat([WEBM, Buffer.alloc(VOICE.maxBytes, 1)]);
  assert.equal((await record(P.julien, big)).status, 413);
  // nombre par session : le serveur compte les notes non supprimées de l'auteur
  const db = srv.ctx.db;
  const before0 = db.prepare("SELECT COUNT(*) AS n FROM entries WHERE data_kind = 'voice'").get().n;
  assert.equal(before0, 0, 'aucune note créée par un envoi refusé');
});

let mine, hers;
test('enregistrer : privée à l’auteur ; ni le MJ ni un autre joueur ne la listent ni ne l’écoutent', async () => {
  const r = await record(P.julien, WEBM, { durationS: '12.44' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  mine = r.body;
  assert.equal(mine.sessionId, sessionId);
  assert.equal(mine.shared, false);
  assert.equal(mine.mime, 'audio/webm');
  assert.equal(mine.durationS, 12.4);
  assert.equal(mine.size, WEBM.length);
  assert.match(mine.title, /^Note vocale du /);
  hers = (await record(P.remy, OGG, { sessionId })).body;
  assert.equal(hers.mime, 'audio/ogg');
  // l'auteur la liste et l'écoute
  const lj = (await P.julien.get(V)).body;
  assert.deepEqual(lj.items.map((x) => x.id), [mine.id]);
  assert.equal(lj.limits.maxS, VOICE.maxS);
  const a = await listen(P.julien, mine.url);
  assert.equal(a.status, 200);
  assert.equal(Buffer.from(await a.arrayBuffer()).length, WEBM.length);
  // personne d'autre, MJ compris : ni dans la liste, ni le son, ni l'entrée, ni la recherche, ni le fil de la session
  for (const c of [P.gm, P.remy, P.guest]) {
    assert.ok(!(await c.get(V)).body.items.some((x) => x.id === mine.id));
    assert.equal((await listen(c, mine.url)).status, 404);
    assert.equal((await c.get(`${B}/entries/${mine.id}`)).status, 404);
    assert.ok(!((await c.get(`${B}/entries?type=note`)).body.items || []).some((x) => x.id === mine.id));
  }
  assert.ok(!(await P.gm.get(`${B}/entries?session=${sessionId}`)).body.items.some((x) => x.id === mine.id));
  // ni partager ni supprimer la note d'un autre (404 : elle n'existe pas pour lui)
  assert.equal((await P.gm.post(`${V}/${mine.id}/share`, { to: 'gm' })).status, 404);
  assert.equal((await P.remy.del(`${V}/${mine.id}`)).status, 404);
  // une session donnée doit exister et être lisible
  assert.equal((await record(P.julien, WEBM, { sessionId: 'Inconnu12345' })).status, 404);
});

test('le son d’une note n’entre jamais dans l’ambiance du MJ ni sur l’écran de table', async () => {
  const oggAsset = hers.url.split('/').pop(); // OGG : un type audio que l'ambiance connaît
  const lib = await P.gm.get(`${B}/ambiance`);
  assert.equal(lib.status, 200, lib.text);
  assert.ok(!JSON.stringify(lib.body).includes(oggAsset), 'absente de la bibliothèque audio du MJ');
  assert.equal((await P.gm.post(`${B}/ambiance/items`, { name: 'Espion', tracks: [{ asset: oggAsset, role: 'bed' }] })).status, 400);
  assert.equal((await P.gm.patch(`${B}/ambiance/files/${oggAsset}`, { name: 'Renommée' })).status, 404);
  assert.equal((await P.gm.del(`${B}/ambiance/files/${oggAsset}`)).status, 404);
  // l'auteur ne la renomme ni ne la supprime par la route des fichiers ; le préfixe est réservé
  assert.equal((await P.remy.del(`${B}/assets/${oggAsset}`)).status, 403);
  assert.equal((await P.remy.patch(`${B}/assets/${oggAsset}`, { name: 'autre' })).status, 403);
  assert.equal(srv.ctx.db.prepare('SELECT name FROM assets WHERE id = ?').get(oggAsset).name, `voice:${hers.id}`);
});

test('partager au MJ : le MJ seul l’écoute ; reprendre le partage la rend privée', async () => {
  assert.equal((await P.julien.post(`${V}/${mine.id}/share`, { to: 'group' })).body.error.code, 'voice_share');
  const s = await P.julien.post(`${V}/${mine.id}/share`, { to: 'gm' });
  assert.equal(s.status, 200, s.text);
  assert.equal(s.body.shared, true);
  const lg = (await P.gm.get(V)).body.items.find((x) => x.id === mine.id);
  assert.ok(lg, 'le MJ la voit une fois partagée');
  assert.equal(lg.mine, false);
  assert.equal(lg.by.name, 'julien');
  assert.equal((await listen(P.gm, mine.url)).status, 200);
  assert.equal((await listen(P.remy, mine.url)).status, 404, 'un autre joueur ne l’écoute toujours pas');
  assert.ok(!(await P.remy.get(V)).body.items.some((x) => x.id === mine.id));
  // le MJ ne la partage ni ne la supprime à la place de l'auteur
  assert.equal((await P.gm.post(`${V}/${mine.id}/share`, { to: 'private' })).status, 403);
  assert.equal((await P.gm.del(`${V}/${mine.id}`)).status, 403);
  const back = await P.julien.post(`${V}/${mine.id}/share`, { to: 'private' });
  assert.equal(back.body.shared, false);
  assert.equal((await listen(P.gm, mine.url)).status, 404);
  assert.ok(!(await P.gm.get(V)).body.items.some((x) => x.id === mine.id));
});

test('routes communes des entrées : ni fabriquer ni partager une note vocale ; le titre reste libre', async () => {
  assert.equal((await P.julien.post(`${B}/entries`, { type: 'note', title: 'Faux', data: { kind: 'voice', asset: hers.url.split('/').pop() } })).status, 403);
  assert.equal((await P.julien.patch(`${B}/entries/${mine.id}`, { visibility: 'group' })).status, 403);
  assert.equal((await P.julien.patch(`${B}/entries/${mine.id}`, { visibility: 'gm' })).status, 403);
  assert.equal((await P.julien.patch(`${B}/entries/${mine.id}`, { type: 'npc' })).status, 403);
  const t = await P.julien.patch(`${B}/entries/${mine.id}`, { title: 'Indice du pont', data: { kind: 'voice', asset: 'Autre1234567' } });
  assert.equal(t.status, 200, t.text);
  assert.equal(t.body.title, 'Indice du pont');
  assert.equal(t.body.data.asset, mine.url.split('/').pop(), 'son et fichier gardés');
  const n = (await P.julien.post(`${B}/entries`, { type: 'note', title: 'Normale' })).body;
  assert.equal((await P.julien.patch(`${B}/entries/${n.id}`, { data: { kind: 'voice' } })).status, 403);
  // le fichier d'une note n'est jamais rendu public par la route des fichiers (son réservé)
  assert.equal((await P.julien.patch(`${B}/assets/${mine.url.split('/').pop()}`, { visibility: 'group' })).status, 403);
});

test('supprimer : corbeille unique (restaurable) ; effacée pour de bon, son fichier part au ménage', async () => {
  const d = await P.julien.del(`${V}/${mine.id}`);
  assert.equal(d.status, 200, d.text);
  assert.deepEqual((await P.julien.get(V)).body.items, []);
  const trash = (await P.julien.get(`${B}/trash`)).body.items;
  assert.ok(trash.some((x) => x.id === mine.id));
  assert.ok(!(await P.gm.get(`${B}/trash`)).body.items.some((x) => x.id === mine.id), 'le MJ ne la voit pas dans la corbeille');
  assert.equal((await P.julien.post(`${B}/trash/${mine.id}/restore`, {})).status, 200);
  assert.equal((await P.julien.get(V)).body.items.length, 1);
  assert.equal((await listen(P.julien, mine.url)).status, 200);
  // effacée pour de bon : l'entrée part, le fichier reste orphelin jusqu'au ménage
  await P.julien.del(`${V}/${mine.id}`);
  assert.equal((await P.julien.del(`${B}/trash/${mine.id}`)).status, 200);
  const assetId = mine.url.split('/').pop();
  const file = path.join(srv.ctx.config.uploadsDir, assetId);
  assert.ok(fs.existsSync(file));
  assert.equal(menage(srv.ctx, P.cid), 1);
  assert.equal(fs.existsSync(file), false);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) AS n FROM assets WHERE id = ?').get(assetId).n, 0);
  assert.equal(menage(srv.ctx), 0, 'idempotent');
  // la note de remy n'a pas bougé
  assert.equal((await P.remy.get(V)).body.items.length, 1);
});

test('nombre par session borné ; filtre par session', async () => {
  const db = srv.ctx.db;
  // remplit jusqu'à la borne sans passer par 30 envois (copie de la note de remy)
  const row = db.prepare('SELECT * FROM entries WHERE id = ?').get(hers.id);
  const ins = db.prepare('INSERT INTO entries (id, campaign_id, owner_id, type, title, body, data, visibility, session_id, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)');
  for (let i = 1; i < VOICE.perSession; i++) ins.run(`vx${String(i).padStart(10, '0')}`, row.campaign_id, row.owner_id, 'note', `n${i}`, '', row.data, 'private', row.session_id, row.created_at, row.created_at);
  assert.equal((await record(P.remy, OGG)).body.error.code, 'voice_limit');
  assert.equal((await P.remy.get(`${V}?sessionId=${sessionId}`)).body.items.length, VOICE.perSession);
  assert.equal((await P.remy.get(`${V}?sessionId=Autre1234567`)).body.items.length, 0);
});

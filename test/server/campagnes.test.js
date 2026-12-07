// Campagnes : MJ autonomes, quotas et cycle de vie (2.6, lot 5, A13 + A8). Chaque refus est testé côté serveur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, party } from './helpers.js';
import { readTarGz } from '../../server/lib/tar.js';
import { aiReserve, usage } from '../../server/services/quotas.js';
import { runReminders, zonedToUtc } from '../../server/services/reminders.js';
import { notifyUser } from '../../server/services/notifications.js';
import { connectAs, mcpClient, textOf } from './mcp-helpers.js';

const PW = 'motdepasse-solide';
const C = (cid, p = '') => `/api/campaigns/${cid}${p}`;
const ok = (b = {}) => ({ confirm: true, ...b });
let srv, P, sarah, A, F;

before(async () => { srv = await startServer(); P = await party(srv); sarah = await srv.userClient('sarah'); });
after(async () => { await srv.close(); });

/** Un nouveau compte rejoint la campagne par une invitation du MJ. */
async function join(gm, cid, username, role = 'player') {
  const inv = (await gm.post(C(cid, '/invites'), { role })).body;
  const c = srv.client();
  const r = await c.post(`/api/invites/${inv.token}/accept`, { username, password: PW, displayName: username });
  assert.equal(r.status, 201, r.text);
  c.user = r.body.user;
  return c;
}
/** Envoi d'une image PNG (taille choisie) dans la campagne. */
async function upload(client, cid, bytes, visibility = 'group') {
  const buf = Buffer.alloc(bytes, 7);
  buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: 'image/png' }), 'carte.png');
  fd.append('visibility', visibility);
  const r = await fetch(srv.base + C(cid, '/assets'), { method: 'POST', headers: { cookie: client.cookie, 'x-grimoire': '1' }, body: fd });
  return { status: r.status, body: await r.json().catch(() => null) };
}
/** Export : réponse brute (archive ou erreur JSON). */
async function download(client, url, body) {
  const r = await fetch(srv.base + url, { method: 'POST', headers: { cookie: client.cookie, 'x-grimoire': '1', 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer());
  let json = null; try { json = JSON.parse(buf.toString('utf8')); } catch { /* archive */ }
  return { status: r.status, buf, json, headers: r.headers };
}
async function untar(buf) {
  const f = path.join(srv.dir, `lecture-${Date.now()}-${Math.random().toString(36).slice(2)}.tar.gz`);
  fs.writeFileSync(f, buf);
  const out = {};
  await readTarGz(f, ({ name }) => { const parts = []; return { push: (b) => parts.push(Buffer.from(b)), done: () => { out[name] = Buffer.concat(parts); } }; });
  fs.unlinkSync(f);
  return out;
}
/** Envoi par morceaux d'une archive à importer ; rend le jeton. */
async function sendImport(admin, buf, chunk = 4096) {
  const s = await admin.post('/api/admin/campaign-imports', ok({ size: buf.length }));
  assert.equal(s.status, 201, s.text);
  for (let off = 0; off < buf.length; off += chunk) {
    const r = await putChunk(admin, s.body.token, off, buf.subarray(off, off + chunk));
    assert.equal(r.status, 200, r.text);
  }
  return s.body.token;
}
const putChunk = async (client, token, offset, part) => {
  const r = await fetch(`${srv.base}/api/admin/campaign-imports/${token}?offset=${offset}`, { method: 'PUT', headers: { cookie: client.cookie, 'x-grimoire': '1', 'content-type': 'application/octet-stream' }, body: part });
  return { status: r.status, text: await r.text() };
};
const audit = async () => (await P.gm.get('/api/admin/audit?limit=200')).body.items.map((x) => x.action);
const setLang = (client, lang) => srv.ctx.db.prepare('UPDATE users SET lang = ? WHERE id = ?').run(lang, client.user.id);

test('droit de créer des campagnes : refusé sans droit, donné par l’administrateur, limite, retrait', async () => {
  assert.equal((await sarah.get('/api/me/campaign-rights')).body.can, false);
  const no = await sarah.post('/api/campaigns', { name: 'Sans droit' });
  assert.equal(no.status, 403);
  assert.equal(no.body.error.message, 'Seul l’administrateur crée une campagne.');
  const R = `/api/admin/campaign-rights/${sarah.user.id}`;
  assert.equal((await P.julien.post(R, ok({ maxCampaigns: 2 }))).status, 403, 'réservé à l’administrateur');
  assert.equal((await P.julien.get('/api/admin/campaign-rights')).status, 403);
  assert.equal((await P.gm.post(R, { maxCampaigns: 2 })).body.error.code, 'confirm_required');
  assert.equal((await P.gm.post(R, ok({ maxCampaigns: 0 }))).status, 400);
  assert.equal((await P.gm.post(R, ok({ aiPeriod: 'week' }))).status, 400);
  assert.equal((await P.gm.post('/api/admin/campaign-rights/inconnu12345', ok({}))).status, 404);
  const g = await P.gm.post(R, ok({ maxCampaigns: 2, storageMb: 1, aiCalls: 2, aiPeriod: 'day' }));
  assert.equal(g.status, 200, g.text);
  assert.deepEqual([g.body.maxCampaigns, g.body.storageMb, g.body.aiCalls, g.body.aiPeriod], [2, 1, 2, 'day']);
  const rights = (await sarah.get('/api/me/campaign-rights')).body;
  assert.deepEqual([rights.can, rights.max, rights.left], [true, 2, 2]);

  const a = await sarah.post('/api/campaigns', { name: 'Les Brumes' });
  assert.equal(a.status, 201, a.text);
  assert.equal(a.body.role, 'gm', 'le créateur en est le MJ');
  A = a.body.id;
  const ov = (await sarah.get(C(A, '/lifecycle'))).body;
  assert.equal(ov.usage.storage.maxMb, 1, 'quotas du droit appliqués à la campagne');
  assert.deepEqual([ov.usage.ai.max, ov.usage.ai.period], [2, 'day']);
  const b = (await sarah.post('/api/campaigns', { name: 'Deuxième' })).body;
  const third = await sarah.post('/api/campaigns', { name: 'Troisième' });
  assert.equal(third.status, 403);
  assert.equal(third.body.error.code, 'campaign_limit');
  // une campagne archivée libère une place ; la désarchiver ne dépasse pas la limite (sauf l'administrateur)
  assert.equal((await sarah.post(C(b.id, '/lifecycle/archive'))).status, 200);
  const c = await sarah.post('/api/campaigns', { name: 'Troisième' });
  assert.equal(c.status, 201);
  const un = await sarah.post(C(b.id, '/lifecycle/unarchive'));
  assert.equal(un.status, 403);
  assert.equal(un.body.error.code, 'campaign_limit');
  const list = (await P.gm.get('/api/admin/campaign-rights')).body;
  assert.equal(list.items.find((x) => x.userId === sarah.user.id).active, 2);
  assert.equal(list.defaults.maxCampaigns, 1);
  // retrait : plus de création, les campagnes restent
  assert.equal((await P.julien.post(`${R}/remove`, ok())).status, 403);
  assert.equal((await P.gm.post(`${R}/remove`, {})).status, 400);
  assert.equal((await P.gm.post(`${R}/remove`, ok())).body.removed, 1);
  assert.equal((await sarah.post('/api/campaigns', { name: 'Après retrait' })).status, 403);
  assert.equal((await sarah.get(C(A))).body.role, 'gm');
  const acts = await audit();
  for (const x of ['campaign_right_granted', 'campaign_right_revoked', 'campaign_archived']) assert.ok(acts.includes(x), x);
  // l'administrateur crée sans limite
  assert.equal((await P.gm.get('/api/me/campaign-rights')).body.admin, true);
});

test('quotas : place des fichiers vérifiée à l’envoi, IA comptée par jour, réglés par l’administrateur seulement', async () => {
  assert.equal((await upload(sarah, A, 600 * 1024)).status, 201);
  const full = await upload(sarah, A, 600 * 1024);
  assert.equal(full.status, 413);
  assert.equal(full.body.error.code, 'quota_storage');
  assert.match(full.body.error.message, /^Place de la campagne épuisée : 0,6 Mo utilisés sur 1 Mo\./);
  setLang(sarah, 'en');
  assert.match((await upload(sarah, A, 600 * 1024)).body.error.message, /^Campaign storage full: 0\.6 MB used out of 1 MB\./);
  setLang(sarah, 'fr');
  // le MJ voit sa consommation ; un joueur non
  const julien = await join(sarah, A, 'lea');
  assert.equal((await julien.get(C(A, '/lifecycle'))).status, 403);
  assert.equal((await sarah.get(C(A, '/lifecycle'))).body.usage.storage.used, 600 * 1024);
  // seul l'administrateur règle les quotas
  const Q = `/api/admin/campaigns/${A}/quota`;
  assert.equal((await sarah.post(Q, ok({ storageMb: 50 }))).status, 403);
  assert.equal((await P.gm.post(Q, { storageMb: 2 })).status, 400);
  assert.equal((await P.gm.post(Q, ok({ storageMb: -1 }))).status, 400);
  assert.equal((await P.gm.post('/api/admin/campaigns/inconnu12345/quota', ok({ storageMb: 2 }))).status, 404);
  const q = await P.gm.post(Q, ok({ storageMb: 2, aiCalls: 2, aiPeriod: 'day' }));
  assert.equal(q.status, 200, q.text);
  assert.equal(q.body.storage.maxMb, 2);
  assert.equal((await upload(sarah, A, 600 * 1024)).status, 201);
  // requêtes IA : deux par jour ; une requête échouée est rendue
  const r1 = aiReserve(srv.ctx, A); aiReserve(srv.ctx, A);
  assert.throws(() => aiReserve(srv.ctx, A), (e) => e.status === 429 && e.code === 'quota_ai' && /2 requêtes sur 2 aujourd’hui/.test(e.message));
  r1();
  assert.equal(usage(srv.ctx, A).ai.used, 1);
  aiReserve(srv.ctx, A);
  // par l'API : la clé du serveur est refusée avant tout appel réseau quand le quota est atteint
  srv.ctx.config.anthropicKey = 'sk-ant-test-sans-reseau';
  try {
    const ai = await sarah.post(C(A, '/ai'), { mode: 'ask', input: 'Bonjour ?' });
    assert.equal(ai.status, 429, ai.text);
    assert.equal(ai.body.error.code, 'quota_ai');
    assert.equal((await P.gm.post(Q, ok({ storageMb: 2, aiCalls: 0 }))).status, 200);
    const zero = await sarah.post(C(A, '/ai'), { mode: 'ask', input: 'Bonjour ?' });
    assert.match(zero.body.error.message, /n’est pas ouverte à cette campagne/);
  } finally { srv.ctx.config.anthropicKey = ''; }
  // sans limite
  const none = await P.gm.post(Q, ok({ storageMb: '', aiCalls: null }));
  assert.equal(none.body.storage.maxMb, null);
  assert.equal(none.body.ai.max, null);
  // l'administrateur voit la consommation de toutes les campagnes
  const all = (await P.gm.get('/api/admin/campaigns')).body.items;
  const mine = all.find((x) => x.id === A);
  assert.equal(mine.usage.storage.used, 1200 * 1024);
  assert.equal(mine.createdByName, 'Sarah');
  assert.ok((await audit()).includes('campaign_quota'));
});

test('archiver : lecture seule pour tous, sans notifications ni rappels ; désarchiver (MJ ou administrateur)', async () => {
  F = (await P.gm.post('/api/campaigns', { name: 'Campagne finie' })).body.id;
  const julien = await join(P.gm, F, 'tom');
  const remy = await join(P.gm, F, 'zoe', 'guest');
  const inv = (await P.gm.post(C(F, '/invites'), { role: 'player' })).body;
  const note = (await julien.post(C(F, '/entries'), { type: 'note', title: 'Carnet de Tom' })).body;
  const start = zonedToUtc('2027-03-10', '19:00', 'Europe/Paris');
  await P.gm.post(C(F, '/entries'), { type: 'expedition', title: 'Dernière expédition', visibility: 'group', data: { status: 'scheduled', gmApproved: true, date: '2027-03-10', time: '19:00', signups: [{ userId: julien.user.id }] } });
  // refus : joueur, invité, non-membre, anonyme
  assert.equal((await julien.post(C(F, '/lifecycle/archive'))).status, 403);
  assert.equal((await remy.post(C(F, '/lifecycle/archive'))).status, 403);
  assert.equal((await sarah.post(C(F, '/lifecycle/archive'))).status, 404);
  assert.equal((await srv.client().post(C(F, '/lifecycle/archive'))).status, 401);
  const ar = await P.gm.post(C(F, '/lifecycle/archive'));
  assert.equal(ar.status, 200);
  assert.ok(ar.body.archivedAt);
  assert.equal((await P.gm.post(C(F, '/lifecycle/archive'))).status, 200, 'déjà archivée : sans effet');
  // rien ne s'écrit
  const refused = [
    await julien.post(C(F, '/entries'), { type: 'note', title: 'Encore' }),
    await julien.patch(C(F, `/entries/${note.id}`), { title: 'Modifié' }),
    await julien.post(C(F, '/dice'), { expr: '1d20' }),
    await julien.post(C(F, '/characters'), { name: 'Nouveau', options: { name: 'Nouveau', class: 'fighter', level: 1 } }),
    await P.gm.patch(C(F), { name: 'Renommée' }),
    await P.gm.post(C(F, '/invites'), { role: 'player' }),
    await P.gm.post('/api/admin/invites', { campaignId: F, role: 'player' }),
    await upload(julien, F, 2000),
  ];
  for (const r of refused) { assert.equal(r.status, 403); assert.equal(r.body.error.code, 'campaign_archived'); }
  assert.equal((await srv.client().get(`/api/invites/${inv.token}`)).body.error.code, 'campaign_archived', 'on ne rejoint pas une campagne archivée');
  // tout reste lisible
  assert.equal((await julien.get(C(F, `/entries/${note.id}`))).status, 200);
  assert.ok((await julien.get(C(F))).body.archivedAt);
  assert.ok((await julien.get('/api/campaigns')).body.items.find((c) => c.id === F).archivedAt);
  // permis : préférences d'affichage, accord pour l'export, départ d'un membre
  assert.equal((await julien.patch(C(F, '/prefs'), { pinned: [] })).status, 200);
  assert.equal((await julien.put(C(F, '/lifecycle/consent'), { consent: true })).status, 200);
  assert.equal((await remy.del(C(F, `/members/${remy.user.id}`))).status, 200);
  // ni notifications ni rappels
  assert.equal(notifyUser(srv.ctx, julien.user.id, F, 'mention', { title: 'x' }), null);
  assert.equal(runReminders(srv.ctx, start - 20 * 3600e3), 0);
  // connecteur Claude : les outils qui écrivent sont refusés, la lecture reste
  const { tokens } = await connectAs(srv, 'tom');
  const mcp = await mcpClient(srv.base, tokens.access_token);
  const w = await mcp.callTool({ name: 'create_entry', arguments: { type: 'note', title: 'Par Claude', campaign: F } });
  assert.ok(w.isError);
  assert.match(textOf(w), /campaign_archived/);
  const rd = await mcp.callTool({ name: 'list_entries', arguments: { campaign: F } });
  assert.ok(!rd.isError, textOf(rd));
  assert.match(textOf(rd), /Carnet de Tom/);
  await mcp.close();
  // désarchiver : le MJ (pas un joueur)
  assert.equal((await julien.post(C(F, '/lifecycle/unarchive'))).status, 403);
  assert.equal((await P.gm.post(C(F, '/lifecycle/unarchive'))).body.archivedAt, null);
  assert.equal((await julien.post(C(F, '/entries'), { type: 'note', title: 'Encore' })).status, 201);
  assert.ok(runReminders(srv.ctx, start - 20 * 3600e3) > 0, 'les rappels reprennent');
  // administrateur : confirmation exigée, et seulement lui
  assert.equal((await P.gm.post(`/api/admin/campaigns/${F}/archive`, {})).status, 400);
  assert.equal((await sarah.post(`/api/admin/campaigns/${A}/archive`, ok())).status, 403);
  assert.ok((await P.gm.post(`/api/admin/campaigns/${F}/archive`, ok())).body.archivedAt);
  assert.equal((await P.gm.post(`/api/admin/campaigns/${F}/unarchive`, ok())).body.archivedAt, null);
  assert.ok((await audit()).includes('campaign_unarchived'));
  // anglais
  await P.gm.post(C(F, '/lifecycle/archive'));
  setLang(julien, 'en');
  assert.equal((await julien.post(C(F, '/entries'), { type: 'note', title: 'x' })).body.error.message, 'Archived campaign: read-only. The GM or the administrator can unarchive it.');
  setLang(julien, 'fr');
  await P.gm.post(C(F, '/lifecycle/unarchive'));
  F = { id: F, tom: julien };
});

test('transmettre : un autre membre devient MJ ; l’ancien reste MJ ou devient joueur', async () => {
  const { id, tom } = F;
  const lea = await join(P.gm, id, 'lea2');
  const T = C(id, '/lifecycle/transfer');
  assert.equal((await tom.post(T, { userId: lea.user.id })).status, 403, 'un joueur ne transmet pas');
  assert.equal((await sarah.post(T, { userId: lea.user.id })).status, 404, 'non-membre');
  assert.equal((await P.gm.post(T, { userId: sarah.user.id })).status, 404, 'la cible doit être membre');
  assert.equal((await P.gm.post(T, { userId: P.gm.user.id })).status, 400, 'pas à soi-même');
  // reste MJ
  const t1 = await P.gm.post(T, { userId: tom.user.id, keepGm: true });
  assert.equal(t1.status, 200, t1.text);
  const role = async (c) => (await c.get(C(id))).body.role;
  assert.equal(await role(tom), 'gm');
  assert.equal(await role(P.gm), 'gm');
  const notes = (await tom.get('/api/notifications')).body.items.filter((n) => n.kind === 'campaign_transferred');
  assert.equal(notes.length, 1);
  assert.equal((await P.gm.post(T, { userId: tom.user.id })).status, 400, 'déjà MJ');
  // l'ancien devient joueur
  const t2 = await tom.post(T, { userId: lea.user.id, keepGm: false });
  assert.equal(t2.status, 200, t2.text);
  assert.equal(await role(lea), 'gm');
  assert.equal(await role(tom), 'player');
  // compte bloqué : refusé
  await P.gm.post(`/api/admin/users/${tom.user.id}/disable`, ok());
  assert.equal((await lea.post(T, { userId: tom.user.id })).status, 400);
  await P.gm.post(`/api/admin/users/${tom.user.id}/enable`, ok());
  await tom.post('/api/auth/login', { username: 'tom', password: PW }); // le blocage a fermé ses sessions
  // administrateur : confirmation, et peut retirer le rôle de MJ aux autres
  const AT = `/api/admin/campaigns/${id}/transfer`;
  assert.equal((await lea.post(AT, ok({ userId: tom.user.id }))).status, 403);
  assert.equal((await P.gm.post(AT, { userId: tom.user.id })).status, 400);
  const t3 = await P.gm.post(AT, ok({ userId: tom.user.id, demoteOthers: true }));
  assert.equal(t3.status, 200, t3.text);
  assert.equal(await role(tom), 'gm');
  assert.equal(await role(lea), 'player');
  assert.equal(await role(P.gm), 'player');
  assert.ok((await audit()).includes('campaign_transferred'));
});

test('cloner comme modèle : réglages, contenu maison, outils du MJ et squelette du wiki, sans rien de privé ni de partie', async () => {
  const B = (p) => C(P.cid, p);
  const gm = P.gm;
  const secret = (await P.julien.post(B('/entries'), { type: 'note', title: 'Mon journal', body: 'Rien à voir.' })).body;
  const img = await upload(gm, P.cid, 3000, 'group');
  assert.equal(img.status, 201);
  const priv = await upload(P.julien, P.cid, 3000, 'private');
  assert.equal(priv.status, 201);
  const npc = (await gm.post(B('/entries'), { type: 'npc', title: 'Bourgmestre', visibility: 'group', body: `Voir [[entry:${secret.id}|le secret]].`, data: { portrait: img.body.id } })).body;
  await gm.post(B('/entries'), { type: 'npc', title: 'Espion', visibility: 'gm' });
  await P.julien.post(B('/entries'), { type: 'place', title: 'Taverne du Pont', visibility: 'group' });
  await P.julien.post(B('/entries'), { type: 'npc', title: 'PNJ privé' });
  await gm.post(B('/entries'), { type: 'session', title: 'Soirée 1', visibility: 'group' });
  await gm.post(B('/entries'), { type: 'quest', title: 'La relique', visibility: 'group', data: { status: 'done' } });
  const map = (await gm.post(B('/entries'), { type: 'map', title: 'Région', visibility: 'group', data: { board: { tokens: [] } } })).body;
  await gm.post(B('/entries'), { type: 'pin', title: 'Moulin', visibility: 'group', parentId: map.id });
  const tbl = await gm.post(B('/entries'), { type: 'table', title: 'Rencontres de route', visibility: 'gm' });
  assert.equal(tbl.status, 201, tbl.text);
  await P.julien.post(B('/characters'), { name: 'Tobin', options: { name: 'Tobin', class: 'rogue', level: 3 } });
  const hb = await gm.post(B('/homebrew'), { kind: 'don', data: { n: 'Meunier robuste', ty: 'general', d: '+2 PV par niveau.' } });
  assert.equal(hb.status, 201, hb.text);
  // refus
  assert.equal((await P.julien.post(B('/lifecycle/clone'), { name: 'Copie' })).status, 403, 'un joueur ne clone pas');
  assert.equal((await sarah.post(B('/lifecycle/clone'), { name: 'Copie' })).status, 404, 'non-membre');
  const noRight = await sarah.post(C(A, '/lifecycle/clone'), { name: 'Copie' });
  assert.equal(noRight.status, 403, 'MJ sans droit de créer des campagnes');
  // aperçu du MJ, puis clone
  const ov = (await gm.get(B('/lifecycle'))).body;
  assert.ok(ov.clone.entries >= 7);
  const r = await gm.post(B('/lifecycle/clone'), { name: 'Modèle de Toulouse' });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.homebrew, 1);
  assert.equal(r.body.files, 1, 'seul le fichier cité par une page reprise');
  const N = r.body.id;
  const camp = (await gm.get(C(N))).body;
  assert.equal(camp.role, 'gm');
  assert.equal(camp.members.length, 1, 'aucun joueur');
  const items = (await gm.get(C(N, '/entries?limit=200&withChildren=1'))).body.items;
  const titles = items.map((e) => e.title).sort();
  assert.deepEqual(titles, ['Bourgmestre', 'Espion', 'La relique', 'Moulin', 'Rencontres de route', 'Région', 'Taverne du Pont'].sort());
  const bm = (await gm.get(C(N, `/entries/${items.find((e) => e.title === 'Bourgmestre').id}`))).body;
  assert.ok(!bm.body.includes(secret.id) && bm.body.includes('le secret'), 'lien vers une fiche privée retiré');
  assert.notEqual(bm.data.portrait, img.body.id, 'fichier copié sous un nouvel identifiant');
  assert.equal((await fetch(`${srv.base}${C(N, `/assets/${bm.data.portrait}`)}`, { headers: { cookie: gm.cookie } })).status, 200);
  assert.ok(!items.some((e) => e.id === npc.id));
  assert.equal(items.find((e) => e.title === 'La relique').data.status, 'open');
  const pin = items.find((e) => e.title === 'Moulin');
  assert.equal(pin.parentId, items.find((e) => e.title === 'Région').id, 'repère rattaché à la carte copiée');
  assert.equal((await gm.get(C(N, `/entries/${pin.parentId}`))).body.data.board, undefined, 'plateau de jeu non repris');
  assert.equal((await gm.get(C(N, '/characters'))).body.items.length, 0);
  assert.equal((await gm.get(C(N, '/homebrew'))).body.items.length, 1);
  assert.ok((await audit()).includes('campaign_cloned'));
});

test('cloner (revue serveur, 2.10) : ambiances avec leurs fichiers audio, plans pas encore joués remis à neuf ; rien d’autre de la partie', async () => {
  const B = (p) => C(P.cid, p);
  const gm = P.gm;
  // fichier audio du MJ et ambiance qui le cite
  const wav = Buffer.alloc(844, 0x80);
  wav.write('RIFF', 0); wav.writeUInt32LE(836, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28); wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34); wav.write('data', 36); wav.writeUInt32LE(800, 40);
  const fd = new FormData(); fd.append('file', new Blob([wav]), 'pluie.wav');
  const audio = await (await fetch(srv.base + B('/ambiance/files'), { method: 'POST', body: fd, headers: { cookie: gm.cookie, 'x-grimoire': '1' } })).json();
  assert.ok(audio.id, JSON.stringify(audio));
  const amb = await gm.post(B('/ambiance/items'), { name: 'Orage sur la lande', tracks: [{ asset: audio.id, role: 'bed' }] });
  assert.equal(amb.status, 201, amb.text);
  // plan pas encore joué (relié à une soirée, à des fiches reprises et à un indice qui ne part pas) et plan déjà joué
  const place = (await gm.post(B('/entries'), { type: 'place', title: 'Lande grise', visibility: 'group' })).body;
  const enc = (await gm.post(B('/entries'), { type: 'encounter', title: 'Loups de la lande', visibility: 'gm' })).body;
  const clue = (await gm.post(B('/entries'), { type: 'clue', title: 'Empreinte', visibility: 'gm' })).body;
  const ses = (await gm.post(B('/entries'), { type: 'session', title: 'Soirée de la lande', visibility: 'group', data: { status: 'planned', date: '2030-01-01' } })).body;
  const draft = await gm.post(B('/scenes'), { title: 'Soirée de la lande', body: `Voir [[entry:${clue.id}|l’empreinte]].`, sessionId: ses.id, scenes: [{ title: 'La lande', place: place.id, encounters: [enc.id], clues: [clue.id], minutes: 30 }], clues: [clue.id] });
  assert.equal(draft.status, 201, draft.text);
  const played = (await gm.post(B('/scenes'), { title: 'Soirée passée', scenes: [{ title: 'Déjà jouée' }] })).body;
  const raw = JSON.parse(srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(played.id).data);
  raw.status = 'closed'; raw.scenes[0].status = 'played';
  srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(JSON.stringify(raw), played.id);
  // état de la partie : ne part pas
  await gm.post(B('/entries'), { type: 'clock', title: 'Rituel', visibility: 'group' });

  const r = await gm.post(B('/lifecycle/clone'), { name: 'Modèle de la lande' });
  assert.equal(r.status, 201, r.text);
  const N = r.body.id;
  const items = (await gm.get(C(N, '/entries?limit=200&withChildren=1'))).body.items;
  assert.ok(!items.some((e) => e.type === 'clock' || e.type === 'clue' || e.type === 'session'), 'ni horloge, ni indice, ni soirée');
  // ambiance : son fichier audio copié sous un nouvel identifiant, lisible dans la nouvelle campagne
  const lib = (await gm.get(C(N, '/ambiance'))).body;
  const orage = lib.items.find((x) => x.name === 'Orage sur la lande');
  assert.ok(orage, 'ambiance reprise');
  assert.notEqual(orage.tracks[0].asset, audio.id);
  assert.equal(orage.tracks[0].missing, false, 'fichier audio copié');
  // plans : seul celui qui n'a pas été joué, en brouillon, sans soirée ni lien vers l'indice
  const plans = (await gm.get(C(N, '/scenes'))).body.items;
  assert.deepEqual(plans.map((x) => x.title), ['Soirée de la lande']);
  const pl = (await gm.get(C(N, `/scenes/${plans[0].id}`))).body;
  assert.equal(pl.status, 'draft');
  assert.equal(pl.session, null);
  assert.equal(pl.scenes[0].status, 'todo');
  assert.equal(pl.scenes[0].place.title, 'Lande grise');
  assert.equal(pl.scenes[0].encounters[0].title, 'Loups de la lande');
  assert.deepEqual(pl.scenes[0].clues, [], 'indice non repris : lien retiré');
  assert.deepEqual(pl.clues, []);
  const rawN = JSON.parse(srv.ctx.db.prepare('SELECT data, body FROM entries WHERE id = ?').get(plans[0].id).data);
  assert.equal(rawN.sessionId, null);
  assert.ok(!JSON.stringify(rawN).includes(place.id), 'identifiants renouvelés');
  assert.ok(!srv.ctx.db.prepare('SELECT body FROM entries WHERE id = ?').get(plans[0].id).body.includes(clue.id));
});

let exported;
test('exporter : MJ ou administrateur, mot de passe redemandé ; données privées seulement avec l’accord de chacun', async () => {
  const B = (p) => C(P.cid, p);
  await P.remy.post(B('/entries'), { type: 'note', title: 'Carnet de Rémy' });
  await P.remy.post(B('/characters'), { name: 'Brindille', options: { name: 'Brindille', class: 'wizard', level: 2 } });
  assert.equal((await P.remy.get(B('/lifecycle/consent'))).body.consent, false);
  assert.equal((await P.remy.put(B('/lifecycle/consent'), { consent: true })).body.consent, true);
  assert.equal((await srv.client().put(B('/lifecycle/consent'), { consent: true })).status, 401);
  assert.equal((await sarah.put(B('/lifecycle/consent'), { consent: true })).status, 404);
  // le MJ voit qui a donné son accord, sans rien de leurs données
  const members = (await P.gm.get(B('/lifecycle'))).body.members;
  assert.equal(members.find((m) => m.id === P.remy.user.id).consent, true);
  assert.equal(members.find((m) => m.id === P.julien.user.id).consent, false);
  // refus
  assert.equal((await download(P.julien, B('/lifecycle/export'), { password: PW })).status, 403);
  assert.equal((await download(sarah, B('/lifecycle/export'), { password: PW })).status, 404);
  const bad = await download(P.gm, B('/lifecycle/export'), { password: 'faux' });
  assert.equal(bad.status, 403);
  assert.equal(bad.json.error.code, 'bad_password');
  // archive
  const r = await download(P.gm, B('/lifecycle/export'), { password: PW });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-disposition'), /grimoire-campagne-mages-de-toulouse-\d{4}-\d\d-\d\d\.tar\.gz/);
  const files = await untar(r.buf);
  const data = JSON.parse(files['campaign.json'].toString('utf8'));
  const manifest = JSON.parse(files['manifest.json'].toString('utf8'));
  const titles = data.entries.map((e) => e.title);
  assert.ok(titles.includes('Carnet de Rémy'), 'accord donné');
  assert.ok(titles.includes('Bourgmestre'), 'page publiée');
  assert.ok(!titles.includes('Mon journal'), 'note privée sans accord');
  assert.ok(!titles.includes('PNJ privé'));
  assert.deepEqual(data.characters.map((h) => h.name), ['Brindille']);
  assert.ok(manifest.consent.missing.includes('julien'));
  assert.ok(!manifest.consent.missing.includes('Noah'), 'celui qui exporte vaut accord');
  const text = files['campaign.json'].toString('utf8');
  assert.doesNotMatch(text, /password|email|\$scrypt|argon/i, 'ni mot de passe ni adresse');
  assert.ok(data.people.every((p) => Object.keys(p).sort().join() === 'consent,displayName,lang,ref,role,username'));
  // fichiers : publiés, et privés seulement avec accord (celui de julien reste)
  const fileIds = Object.keys(files).filter((n) => n.startsWith('files/')).map((n) => n.slice(6));
  assert.equal(fileIds.length, data.assets.length);
  assert.ok(data.assets.every((a) => a.visibility !== 'private' || a.owner_id !== P.julien.user.id));
  // administrateur : confirmation et mot de passe
  assert.equal((await download(P.gm, `/api/admin/campaigns/${P.cid}/export`, { password: PW })).status, 400);
  assert.equal((await download(sarah, `/api/admin/campaigns/${P.cid}/export`, ok({ password: PW }))).status, 403);
  assert.equal((await download(P.gm, `/api/admin/campaigns/${P.cid}/export`, ok({ password: PW }))).status, 200);
  assert.ok((await audit()).includes('campaign_exported'));
  // l'archive est effacée à la fermeture de la réponse (« close »), qui peut suivre de peu la fin du téléchargement
  const restantes = () => fs.readdirSync(path.join(srv.dir, 'tmp')).filter((f) => f.startsWith('export-')).length;
  for (let i = 0; i < 50 && restantes(); i++) await new Promise((res) => setTimeout(res, 20));
  assert.equal(restantes(), 0, 'archive temporaire effacée');
  exported = { buf: r.buf, data };
});

test('importer : administrateur seulement, envoi par morceaux, aperçu, comptes rattachés ou créés, identifiants renouvelés', async () => {
  const { buf, data } = exported;
  assert.equal((await P.julien.post('/api/admin/campaign-imports', ok({ size: buf.length }))).status, 403);
  assert.equal((await P.gm.post('/api/admin/campaign-imports', { size: buf.length })).status, 400);
  assert.equal((await P.gm.post('/api/admin/campaign-imports', ok({ size: 0 }))).status, 400);
  srv.ctx.config.campaignImportMaxMb = 1;
  assert.equal((await P.gm.post('/api/admin/campaign-imports', ok({ size: 2 * 1024 * 1024 }))).status, 413);
  srv.ctx.config.campaignImportMaxMb = 2048;
  // morceaux : à leur place seulement
  const s = (await P.gm.post('/api/admin/campaign-imports', ok({ size: buf.length }))).body;
  assert.equal((await putChunk(P.gm, s.token, 10, buf.subarray(0, 10))).status, 409);
  assert.equal((await putChunk(P.julien, s.token, 0, buf.subarray(0, 10))).status, 403);
  await putChunk(P.gm, s.token, 0, buf.subarray(0, 100));
  assert.equal((await P.gm.post(`/api/admin/campaign-imports/${s.token}/preview`, ok())).status, 400, 'archive incomplète');
  assert.equal((await P.gm.post(`/api/admin/campaign-imports/${s.token}/cancel`)).body.ok, true);
  assert.equal((await P.gm.post(`/api/admin/campaign-imports/${s.token}/preview`, ok())).status, 404);
  // un autre administrateur ne voit pas l'import
  const token = await sendImport(P.gm, buf);
  const other = await srv.userClient('admin2', { isAdmin: true });
  assert.equal((await other.post(`/api/admin/campaign-imports/${token}/preview`, ok())).status, 404);
  assert.equal((await P.gm.post(`/api/admin/campaign-imports/${token}/apply`, ok())).status, 400, 'aperçu d’abord');
  const pv = await P.gm.post(`/api/admin/campaign-imports/${token}/preview`, ok());
  assert.equal(pv.status, 200, pv.text);
  assert.equal(pv.body.campaign.name, 'Mages de Toulouse');
  assert.equal(pv.body.counts.entries, data.entries.length);
  const remy = pv.body.people.find((p) => p.username === 'remy');
  assert.equal(remy.match.id, P.remy.user.id, 'même identifiant : compte proposé');
  const julien = pv.body.people.find((p) => p.username === 'julien');
  // remy → nouveau compte ; julien → sarah ; les autres : même identifiant
  const r = await P.gm.post(`/api/admin/campaign-imports/${token}/apply`, ok({ name: 'Mages (importée)', people: { [remy.ref]: 'new', [julien.ref]: sarah.user.id } }));
  assert.equal(r.status, 201, r.text);
  assert.deepEqual(r.body.created.map((u) => u.username), ['remy-2']);
  const N = r.body.id;
  const camp = (await P.gm.get(C(N))).body;
  assert.equal(camp.name, 'Mages (importée)');
  assert.equal(camp.role, 'gm');
  const roles = Object.fromEntries(camp.members.map((m) => [m.username, m.role]));
  assert.equal(roles.sarah, 'player');
  assert.equal(roles['remy-2'], 'player');
  assert.equal(roles.remy, undefined);
  const items = (await P.gm.get(C(N, '/entries?limit=500&withChildren=1'))).body.items;
  assert.ok(items.some((e) => e.title === 'Bourgmestre'));
  assert.ok(!items.some((e) => data.entries.some((d) => d.id === e.id)), 'identifiants renouvelés');
  const carnet = srv.ctx.db.prepare("SELECT e.owner_id, u.username FROM entries e JOIN users u ON u.id = e.owner_id WHERE e.campaign_id = ? AND e.title = 'Carnet de Rémy'").get(N);
  assert.equal(carnet.username, 'remy-2');
  const bm = items.find((e) => e.title === 'Bourgmestre');
  const full = (await P.gm.get(C(N, `/entries/${bm.id}`))).body;
  assert.equal((await fetch(`${srv.base}${C(N, `/assets/${full.data.portrait}`)}`, { headers: { cookie: P.gm.cookie } })).status, 200, 'fichier repris et lien suivi');
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM characters WHERE campaign_id = ?').get(N).n, 1);
  assert.ok((await audit()).includes('campaign_imported'));
  // archive invalide
  const junk = await sendImport(P.gm, Buffer.from('ceci n’est pas une archive'.repeat(10)));
  const bad = await P.gm.post(`/api/admin/campaign-imports/${junk}/preview`, ok());
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'bad_archive');
});

test('anglais : messages des refus traduits', async () => {
  setLang(sarah, 'en');
  try {
    assert.equal((await sarah.post('/api/campaigns', { name: 'x' })).body.error.message, 'Only the administrator can create a campaign.');
    assert.equal((await sarah.post(C(P.cid, '/lifecycle/archive'))).body.error.message, 'Campaign not found.');
  } finally { setLang(sarah, 'fr'); }
});

test('documentation : chaque route du cycle de vie est dans API.md ; guides du MJ et des joueurs en français et en anglais', () => {
  const read = (f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8');
  const api = read('docs/API.md');
  const routes = [...read('server/routes/lifecycle.js').matchAll(/router\.(?:get|post|put|delete)\('([^']+)'/g)].map((m) => m[1]);
  assert.ok(routes.length >= 20, `${routes.length} routes`);
  for (const r of routes) {
    // « /campaigns/:cid/lifecycle/unarchive » peut être écrit « …/unarchive » après sa route sœur
    const tail = r.split('/').slice(-1)[0];
    assert.ok(api.includes(`\`${r}`) || api.includes(`\`…/${tail}\``), `API.md : ${r}`);
  }
  assert.match(read('docs/ARCHITECTURE.md'), /migration 013/);
  assert.match(read('docs/ARCHITECTURE.md'), /MAX_CAMPAIGN_IMPORT_MB/);
  for (const [f, key, title] of [['docs/GUIDE_MJ.md', 'cycle-campagne', /Ta campagne de bout en bout/], ['docs/GM_GUIDE.en.md', 'cycle-campagne', /Your campaign from start to finish/],
    ['docs/GUIDE_MJ.md', 'campagnes-serveur', /MJ autonomes, quotas/], ['docs/GM_GUIDE.en.md', 'campagnes-serveur', /Self-service GMs, quotas/]]) {
    const md = read(f);
    const at = md.indexOf(`<!-- aide: ${key} -->`);
    assert.ok(at > 0, `${f} : section ${key}`);
    assert.match(md.slice(Math.max(0, at - 200), at), title, f);
  }
  assert.match(read('docs/GUIDE_JOUEUR.md'), /\*\*Export de la campagne\*\* \(2\.6\)/);
  assert.match(read('docs/PLAYER_GUIDE.en.md'), /\*\*Campaign export\*\* \(2\.6\)/);
  for (const f of ['docs/GUIDE_DEPLOIEMENT.md', 'docs/DEPLOYMENT_GUIDE.en.md']) assert.match(read(f), /MAX_CAMPAIGN_IMPORT_MB/, f);
});

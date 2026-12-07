// « Tes données » et suppression d'un compte (2.8, lot 7, A10) : droits, effacement, anonymisation, journal, anglais
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, party } from './helpers.js';
import { totp, base32Decode } from '../../server/lib/totp.js';
import { save as saveAsset } from '../../server/services/assets.js';
import { record } from '../../server/services/aiusage.js';
import { actorFor } from '../../server/lib/perms.js';

let srv, P, B, hugo;
const PW = 'motdepasse-solide';
const db = () => srv.ctx.db;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32, 1)]);

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  const inv = (await P.gm.post(`${B}/invites`, { role: 'player' })).body;
  hugo = srv.client();
  const r = await hugo.post(`/api/invites/${inv.token}/accept`, { username: 'hugo', password: PW, displayName: 'Hugo', lang: 'en' });
  hugo.user = r.body.user;
});
after(async () => { await srv.close(); });

test('« Tes données » : ce que le Grimoire garde, en chiffres, et ce qui empêcherait la suppression', async () => {
  const { julien } = P;
  await julien.post(`${B}/entries`, { type: 'note', title: 'Journal intime', body: 'Secret de Julien' });
  await julien.post(`${B}/entries`, { type: 'place', title: 'Taverne du Pendu', body: 'Pour tout le groupe', visibility: 'group' });
  await julien.post(`${B}/dice`, { expr: '1d20', visibility: 'private' });
  await julien.post(`${B}/dice`, { expr: '1d6', visibility: 'group' });
  const d = (await julien.get('/api/me/data')).body;
  assert.equal(d.account.username, 'julien');
  assert.deepEqual(d.counts.entries, { private: 1, shared: 1 });
  assert.deepEqual(d.counts.rolls, { private: 1, shared: 1 });
  assert.equal(d.counts.campaigns, 1);
  assert.ok(d.counts.sessions >= 1);
  assert.equal(d.campaigns[0].name, 'Mages de Toulouse');
  assert.equal(d.retention.aiMonths, 13);
  assert.deepEqual(d.deletion, { allowed: true, blockers: [], mfa: { enabled: false, totp: false, backup: false, passkeys: false }, username: 'julien' });
  // Noah : seul MJ d'une campagne active, et seul administrateur
  const n = (await P.gm.get('/api/me/data')).body.deletion;
  assert.equal(n.allowed, false);
  assert.deepEqual(n.blockers.map((b) => b.kind), ['only_gm', 'last_admin']);
  assert.equal(n.blockers[0].name, 'Mages de Toulouse');
  assert.equal((await srv.client().get('/api/me/data')).status, 401);
});

test('suppression refusée : seul MJ d’une campagne active, dernier administrateur, identifiant non recopié, mauvais mot de passe', async () => {
  const r = await P.gm.post('/api/me/delete', { password: PW, confirmText: 'noah' });
  assert.equal(r.status, 409);
  assert.equal(r.body.error.code, 'only_gm');
  assert.equal(r.body.error.message, 'Tu es le seul MJ de « Mages de Toulouse » : transmets d’abord la campagne à un autre membre (Réglages → Campagne) ou archive-la.');
  await P.gm.patch('/api/me', { lang: 'en' });
  assert.equal((await P.gm.post('/api/me/delete', { password: PW, confirmText: 'noah' })).body.error.message, 'You are the only GM of “Mages de Toulouse”: hand the campaign over to another member first (Settings → Campaign) or archive it.');
  await P.gm.patch('/api/me', { lang: 'fr' });
  // une fois la campagne archivée, reste : dernier administrateur
  await P.gm.post(`${B}/lifecycle/archive`, {});
  const l = await P.gm.post('/api/me/delete', { password: PW, confirmText: 'noah' });
  assert.equal(l.body.error.code, 'last_admin');
  await P.gm.post(`${B}/lifecycle/unarchive`, {});
  assert.equal((await P.julien.post('/api/me/delete', { password: PW, confirmText: 'julie' })).body.error.code, 'confirm_mismatch');
  const w = await P.julien.post('/api/me/delete', { password: 'faux', confirmText: 'julien' });
  assert.equal(w.status, 403);
  assert.equal(w.body.error.code, 'bad_password');
  assert.equal((await P.julien.get('/api/me')).status, 200, 'rien n’a changé');
});

test('suppression de son compte : le privé effacé, le commun gardé sous « Ancien membre », journal, connexion impossible', async () => {
  const { julien, gm } = P;
  const uid = julien.user.id;
  const shared = (await julien.get(`${B}/entries?q=Taverne`)).body.items[0];
  const priv = db().prepare("SELECT id FROM entries WHERE owner_id = ? AND visibility = 'private'").get(uid).id;
  // une note de Noah rattachée à la note privée de Julien : détachée, jamais effacée
  const child = (await gm.post(`${B}/entries`, { type: 'note', title: 'Note du MJ', visibility: 'group' })).body;
  db().prepare('UPDATE entries SET parent_id = ? WHERE id = ?').run(priv, child.id);
  const npc = (await gm.post(`${B}/entries`, { type: 'npc', title: 'Ren', visibility: 'group' })).body;
  assert.equal((await julien.post(`${B}/entries/${npc.id}/comments`, { body: 'Il ment !' })).status, 201);
  const ch = (await julien.post(`${B}/characters`, { name: 'Tobin', options: { name: 'Tobin', class: 'rogue', level: 3 } })).body;
  assert.ok(ch.id);
  await julien.put('/api/me/secrets/anthropic', { value: 'sk-ant-api03-JULIENKEY0000000000000' });
  const actor = actorFor(srv.ctx, { id: uid }, P.cid);
  const a1 = saveAsset(srv.ctx, actor, { buffer: PNG, name: 'privee.png', visibility: 'private' });
  const a2 = saveAsset(srv.ctx, actor, { buffer: PNG, name: 'carte.png', visibility: 'group' });
  record(srv.ctx, actor, { source: 'user', model: 'claude-haiku-5-5', usage: { input_tokens: 10 } });
  record(srv.ctx, actor, { source: 'server', model: 'claude-haiku-5-5', usage: { input_tokens: 10 } });
  // un don en attente adressé à Julien : refusé ; un don qu'il avait fait : annulé
  const gift = (id, from, to) => db().prepare("INSERT INTO gifts (id, campaign_id, from_user, from_character, to_user, to_character, kind, payload, status, created_at) VALUES (?, ?, ?, 'x', ?, 'y', 'money', '{}', 'pending', ?)").run(id, P.cid, from, to, new Date().toISOString());
  gift('giftToJulien', P.remy.user.id, uid);
  gift('giftOfJulien', uid, P.remy.user.id);
  // revue serveur (2.10) : un suivant que Julien contrôle, une demande de paiement en attente et une réglée
  const fdata = { ctrl: uid, dues: [{ id: 'due1', cp: 200, charId: ch.id, userId: uid, reason: 'wage', status: 'pending', at: new Date().toISOString(), by: gm.user.id }, { id: 'due2', cp: 100, charId: ch.id, userId: uid, reason: 'advance', status: 'paid', at: new Date().toISOString(), by: gm.user.id }] };
  db().prepare("INSERT INTO entries (id, campaign_id, owner_id, type, title, body, data, visibility, created_at, updated_at) VALUES ('suivantJul01', ?, ?, 'follower', 'Porteur', '', ?, 'gm', ?, ?)").run(P.cid, gm.user.id, JSON.stringify(fdata), new Date().toISOString(), new Date().toISOString());

  const r = await julien.post('/api/me/delete', { password: PW, confirmText: ' Julien ' });
  assert.equal(r.status, 200, r.text);
  assert.ok((r.headers.getSetCookie?.() || []).some((c) => c.startsWith('gdg_session=;')), 'cookie de session effacé');
  assert.equal((await julien.get('/api/me')).status, 401);
  assert.equal((await srv.client().post('/api/auth/login', { username: 'julien', password: PW })).status, 401);

  const u = db().prepare('SELECT * FROM users WHERE id = ?').get(uid);
  assert.match(u.username, /^ancien-[a-z2-9]{10}$/);
  assert.equal(u.display_name, 'Ancien membre');
  assert.deepEqual([u.email, u.is_admin, u.disabled, u.prefs, !!u.deleted_at], [null, 0, 1, '{}', true]);
  const count = (sql, ...p) => db().prepare(sql).get(...p).n;
  for (const [t, col] of [['auth_sessions', 'user_id'], ['memberships', 'user_id'], ['notifications', 'user_id'], ['characters', 'owner_id']]) assert.equal(count(`SELECT COUNT(*) n FROM ${t} WHERE ${col} = ?`, uid), 0, t);
  assert.equal(count("SELECT COUNT(*) n FROM secrets WHERE scope = 'user' AND scope_id = ?", uid), 0);
  assert.equal(count('SELECT COUNT(*) n FROM entries WHERE id = ?', priv), 0, 'note privée effacée');
  assert.equal(db().prepare('SELECT parent_id FROM entries WHERE id = ?').get(child.id).parent_id, null, 'note du MJ détachée');
  assert.equal(count("SELECT COUNT(*) n FROM dice_rolls WHERE user_id = ? AND visibility = 'private'", uid), 0);
  assert.equal(count("SELECT COUNT(*) n FROM dice_rolls WHERE user_id = ? AND visibility = 'group'", uid), 1, 'jet montré gardé');
  assert.equal(count('SELECT COUNT(*) n FROM assets WHERE id = ?', a1.id), 0);
  assert.ok(!fs.existsSync(path.join(srv.ctx.config.uploadsDir, a1.id)), 'fichier privé effacé du disque');
  assert.equal(count('SELECT COUNT(*) n FROM assets WHERE id = ?', a2.id), 1, 'fichier partagé gardé');
  assert.deepEqual(db().prepare('SELECT key_source FROM ai_calls WHERE user_id = ?').all(uid).map((x) => x.key_source), ['server']);
  assert.equal(db().prepare("SELECT status FROM gifts WHERE id = 'giftToJulien'").get().status, 'declined');
  assert.equal(db().prepare("SELECT status FROM gifts WHERE id = 'giftOfJulien'").get().status, 'cancelled');
  const fl = JSON.parse(db().prepare("SELECT data FROM entries WHERE id = 'suivantJul01'").get().data);
  assert.equal(fl.ctrl, null, 'le suivant revient au MJ');
  assert.deepEqual(fl.dues.map((x) => x.status), ['cancelled', 'paid'], 'demande en attente annulée, la réglée reste');

  // le commun reste, avec un auteur anonyme ; traduit pour un lecteur anglophone
  const e = (await gm.get(`${B}/entries/${shared.id}`)).body;
  assert.equal(e.ownerName, 'Ancien membre');
  assert.equal(e.title, 'Taverne du Pendu');
  const com = (await gm.get(`${B}/entries/${npc.id}`)).body.comments.find((x) => x.body === 'Il ment !');
  assert.equal(com.authorName, 'Ancien membre');
  assert.equal((await hugo.get(`${B}/entries/${shared.id}`)).body.ownerName, 'Former member');
  assert.equal((await hugo.get(`${B}/entries/${npc.id}`)).body.comments.find((x) => x.body === 'Il ment !').authorName, 'Former member');
  // plus dans les listes de l'administrateur ; journal avec le nom d'alors
  assert.ok(!(await gm.get('/api/admin/users')).body.items.some((x) => x.id === uid));
  assert.equal((await gm.get(`/api/admin/users/${uid}`)).status, 404);
  const j = (await gm.get('/api/admin/audit')).body.items.find((x) => x.action === 'user_deleted_self');
  assert.equal(j.targetName, 'julien');
  assert.equal(j.actorName, 'julien');
  assert.ok(!JSON.stringify(j).includes(PW), 'jamais de mot de passe au journal');
});

test('l’administrateur supprime le compte d’un autre : son mot de passe, l’identifiant recopié, { confirm: true }, journal', async () => {
  const { gm, remy } = P;
  const url = `/api/admin/users/${remy.user.id}/delete`;
  assert.equal((await hugo.post(url, { password: PW, confirmText: 'remy', confirm: true })).status, 403);
  assert.equal((await gm.post(url, { password: PW, confirmText: 'remy' })).body.error.code, 'confirm_required');
  assert.equal((await gm.post(`/api/admin/users/${gm.user.id}/delete`, { password: PW, confirmText: 'noah', confirm: true })).status, 403);
  assert.equal((await gm.post(url, { password: 'faux', confirmText: 'remy', confirm: true })).body.error.code, 'bad_password');
  // revue serveur (2.10) : Rémy, devenu MJ, montre une invitation sur l'écran de table ; elle part avec son compte
  assert.equal((await gm.patch(`${B}/members/${remy.user.id}`, { role: 'gm' })).status, 200);
  const inv = (await remy.post(`${B}/invites`, { role: 'player' })).body;
  const shown = await remy.put(`${B}/display/invite`, { token: inv.token });
  assert.equal(shown.status, 200, shown.text);
  assert.ok(srv.ctx.tvInvites.get(P.cid));
  const info = (await gm.get(`/api/admin/users/${remy.user.id}/deletion`)).body;
  assert.equal(info.allowed, true);
  assert.equal(info.self, false);
  const ok = await gm.post(url, { password: PW, confirmText: 'remy', confirm: true });
  assert.equal(ok.status, 200, ok.text);
  assert.equal((await remy.get('/api/me')).status, 401, 'connexions coupées');
  assert.equal(srv.ctx.tvInvites.get(P.cid), undefined, 'QR code retiré de l’écran de table');
  const j = (await gm.get('/api/admin/audit')).body.items.find((x) => x.action === 'user_deleted');
  assert.equal(j.targetName, 'remy');
  assert.equal(j.actorName, 'Noah');
  assert.equal((await gm.post(url, { password: PW, confirmText: 'remy', confirm: true })).status, 404);
});

test('double authentification active : un code (appli ou secours) est demandé en plus du mot de passe', async () => {
  const c = await srv.userClient('zoe');
  const s = (await c.post('/api/me/2fa/totp/start', { password: PW })).body;
  const conf = (await c.post('/api/me/2fa/totp/confirm', { code: totp(base32Decode(s.secret)) })).body;
  assert.ok(conf.backupCodes.length);
  const d = (await c.get('/api/me/data')).body.deletion;
  assert.equal(d.mfa.enabled, true);
  assert.equal((await c.post('/api/me/delete', { password: PW, confirmText: 'zoe' })).body.error.code, 'mfa_code_required');
  assert.equal((await c.post('/api/me/delete', { password: PW, confirmText: 'zoe', code: '000000' })).body.error.code, 'bad_code');
  const r = await c.post('/api/me/delete', { password: PW, confirmText: 'zoe', code: conf.backupCodes[0] });
  assert.equal(r.status, 200, r.text);
  assert.equal(db().prepare('SELECT COUNT(*) n FROM user_totp WHERE user_id = ?').get(c.user.id).n, 0);
  assert.equal(db().prepare('SELECT COUNT(*) n FROM user_backup_codes WHERE user_id = ?').get(c.user.id).n, 0);
});

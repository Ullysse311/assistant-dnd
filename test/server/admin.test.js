// 2.0 (chantier C) : gestion des comptes par les administrateurs — permissions, confirmations, journal, cas limites
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P;
before(async () => {
  srv = await startServer(); P = await party(srv);
  // noah (P.gm) : administrateur et MJ ; julien, remy : joueurs ; invite : invité ; zoe : MJ d'une autre campagne, non admin
});
after(async () => { await srv.close(); });
const uid = (name) => srv.ctx.db.prepare('SELECT id FROM users WHERE username = ?').get(name).id;
const Y = { confirm: true };

test('permissions : toute route d’administration refuse joueur, MJ non admin, invité et non connecté', async () => {
  const zoe = await srv.userClient('zoe');
  const camp = (await P.gm.post('/api/campaigns', { name: 'Autre table' })).body;
  const inv = (await P.gm.post(`/api/campaigns/${camp.id}/invites`, { role: 'gm' })).body;
  assert.equal((await zoe.post(`/api/invites/${inv.token}/accept`, {})).status, 201);
  const anon = srv.client();
  const target = uid('remy');
  const routes = [
    ['get', '/api/admin/users'], ['get', `/api/admin/users/${target}`], ['get', '/api/admin/invites'], ['get', '/api/admin/campaigns'], ['get', '/api/admin/audit'],
    ['post', `/api/admin/users/${target}/reset-link`, Y], ['post', `/api/admin/users/${target}/reset-link/revoke`, Y], ['post', `/api/admin/users/${target}/disable`, Y],
    ['post', `/api/admin/users/${target}/enable`, Y], ['post', `/api/admin/users/${target}/signout`, Y], ['post', `/api/admin/users/${target}/admin`, { ...Y, isAdmin: true }],
    ['post', `/api/admin/campaigns/${P.cid}/members/${target}/role`, { ...Y, role: 'guest' }], ['post', `/api/admin/campaigns/${P.cid}/members/${target}/remove`, Y],
    ['post', '/api/admin/invites/0123456789ab/revoke', Y], ['post', '/api/admin/campaigns', { ...Y, name: 'Pirate' }], ['post', '/api/admin/invites', { makeAdmin: true }],
  ];
  for (const [m, url, body] of routes) {
    for (const [who, c, code] of [['joueur', P.julien, 403], ['MJ non admin', zoe, 403], ['invité', P.guest, 403], ['non connecté', anon, 401]]) {
      const r = m === 'get' ? await c.get(url) : await c.post(url, body);
      assert.equal(r.status, code, `${who} ${m} ${url} → ${r.status}`);
    }
  }
  // rien n'a changé
  const u = srv.ctx.db.prepare('SELECT is_admin, disabled FROM users WHERE id = ?').get(target);
  assert.deepEqual(u, { is_admin: 0, disabled: 0 });
  assert.equal(srv.ctx.db.prepare("SELECT COUNT(*) n FROM campaigns WHERE name = 'Pirate'").get().n, 0);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM password_resets').get().n, 0);
});

test('liste des comptes : campagnes et rôles, dernière activité, connexions Claude, recherche ; jamais de secret', async () => {
  const r = await P.gm.get('/api/admin/users');
  assert.equal(r.status, 200);
  const items = r.body.items;
  const julien = items.find((x) => x.username === 'julien');
  assert.ok(julien.campaigns.some((c) => c.id === P.cid && c.role === 'player'));
  assert.equal(julien.isAdmin, false); assert.equal(julien.disabled, false);
  assert.ok(julien.lastSeenAt, 'dernière activité');
  assert.equal(typeof julien.sessions, 'number');
  assert.deepEqual(Object.keys(julien.claude).sort(), ['apps', 'lastUsedAt']);
  assert.equal(items[0].isAdmin, true, 'administrateurs d’abord');
  const raw = JSON.stringify(r.body);
  assert.ok(!/pass_hash|scrypt\$|token/i.test(raw), 'aucun secret dans la liste');
  const q = (await P.gm.get('/api/admin/users?q=rem')).body.items;
  assert.deepEqual(q.map((x) => x.username), ['remy']);
  assert.equal((await P.gm.get('/api/admin/users?q=%25')).body.items.length, 0, 'joker SQL neutralisé');
  const d = (await P.gm.get(`/api/admin/users/${uid('julien')}`)).body.user;
  assert.ok(Array.isArray(d.devices) && d.devices.length >= 1);
  assert.ok(!('id_hash' in d.devices[0]));
  assert.equal((await P.gm.get('/api/admin/users/inconnu12345')).status, 404);
});

test('confirmation obligatoire pour chaque écriture', async () => {
  const t = uid('remy');
  for (const url of [`/api/admin/users/${t}/reset-link`, `/api/admin/users/${t}/disable`, `/api/admin/users/${t}/signout`, `/api/admin/users/${t}/admin`, `/api/admin/campaigns/${P.cid}/members/${t}/remove`, '/api/admin/campaigns']) {
    const r = await P.gm.post(url, { isAdmin: true, name: 'X', confirm: 'yes' });
    assert.equal(r.status, 400, url); assert.equal(r.body.error.code, 'confirm_required', url);
  }
  assert.equal(srv.ctx.db.prepare('SELECT disabled FROM users WHERE id = ?').get(t).disabled, 0);
});

test('lien de réinitialisation : affiché une fois, usage unique, coupe toutes les connexions, remplace le précédent', async () => {
  const t = uid('remy');
  // Rémy a une session et un jeton Claude actifs
  const now = new Date().toISOString(), later = new Date(Date.now() + 3600e3).toISOString();
  srv.ctx.db.prepare("INSERT OR IGNORE INTO oauth_clients (client_id, name, redirect_uris, created_at) VALUES ('cli-r', 'Claude', '[\"https://claude.ai/api/mcp/auth_callback\"]', ?)").run(now);
  srv.ctx.db.prepare("INSERT INTO oauth_tokens (token_hash, kind, client_id, user_id, family, expires_at, created_at) VALUES ('h-remy', 'access', 'cli-r', ?, 'f1', ?, ?)").run(t, later, now);
  assert.equal((await P.gm.get(`/api/admin/users/${t}`)).body.user.claude.apps, 1, 'connexion Claude comptée');
  const first = (await P.gm.post(`/api/admin/users/${t}/reset-link`, { ...Y, hours: 24 })).body;
  const link = await P.gm.post(`/api/admin/users/${t}/reset-link`, Y);
  assert.equal(link.status, 201);
  assert.match(link.body.url, /\/#\/reset\/[A-Za-z0-9_-]{20,}$/);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM password_resets WHERE user_id = ? AND used_at IS NULL').get(t).n, 1, 'un seul lien valable');
  assert.ok(!JSON.stringify(srv.ctx.db.prepare('SELECT * FROM password_resets').all()).includes(link.body.token), 'seul le hachage est gardé');
  // l'ancien lien ne sert plus ; le lien n'est jamais relisible par l'administrateur
  assert.equal((await srv.client().get(`/api/reset/${first.token}`)).status, 404);
  assert.ok(!JSON.stringify((await P.gm.get(`/api/admin/users/${t}`)).body).includes(link.body.token));
  assert.ok((await P.gm.get(`/api/admin/users/${t}`)).body.user.resetPendingUntil);
  const anon = srv.client();
  const peek = await anon.get(`/api/reset/${link.body.token}`);
  assert.equal(peek.status, 200); assert.equal(peek.body.username, 'remy');
  assert.equal((await anon.post(`/api/reset/${link.body.token}`, { password: 'court' })).status, 400);
  const done = await anon.post(`/api/reset/${link.body.token}`, { password: 'nouveau-mot-de-passe' });
  assert.equal(done.status, 200); assert.equal(done.body.user.username, 'remy');
  assert.equal((await anon.get('/api/me')).status, 200, 'l’appareil est connecté');
  assert.equal((await P.remy.get('/api/me')).status, 401, 'anciennes sessions coupées');
  assert.ok(srv.ctx.db.prepare("SELECT revoked_at FROM oauth_tokens WHERE token_hash = 'h-remy'").get().revoked_at, 'jetons Claude révoqués');
  assert.equal((await anon.post(`/api/reset/${link.body.token}`, { password: 'encore-un-autre' })).status, 404, 'usage unique');
  assert.equal((await srv.client().post('/api/auth/login', { username: 'remy', password: 'nouveau-mot-de-passe' })).status, 200);
  P.remy = anon;
  const log = (await P.gm.get(`/api/admin/audit?user=${t}`)).body.items.map((x) => x.action);
  assert.ok(log.includes('user_reset_link') && log.includes('user_reset_used'), log.join());
});

test('bloquer : jamais soi-même, jamais le dernier administrateur ; coupe tout ; débloquer', async () => {
  const me = uid('noah');
  const self = await P.gm.post(`/api/admin/users/${me}/disable`, Y);
  assert.equal(self.status, 403);
  const t = uid('julien');
  const before = await P.julien.get('/api/me');
  assert.equal(before.status, 200);
  const r = await P.gm.post(`/api/admin/users/${t}/disable`, Y);
  assert.equal(r.status, 200); assert.equal(r.body.user.disabled, true);
  assert.equal((await P.julien.get('/api/me')).status, 401, 'session coupée');
  // connexion refusée ; avec le bon mot de passe, le message dit que le compte est bloqué (QA MJ-25)
  const refused = await srv.client().post('/api/auth/login', { username: 'julien', password: 'motdepasse-solide' });
  assert.equal(refused.status, 403, 'connexion refusée');
  assert.equal(refused.body.error.code, 'account_disabled');
  assert.equal((await srv.client().post('/api/auth/login', { username: 'julien', password: 'mauvais' })).status, 401, 'mauvais mot de passe : rien n’est révélé');
  // un lien de réinitialisation ne contourne pas le blocage
  const link = (await P.gm.post(`/api/admin/users/${t}/reset-link`, Y)).body;
  assert.equal((await srv.client().get(`/api/reset/${link.token}`)).status, 404);
  assert.equal((await P.gm.post(`/api/admin/users/${t}/reset-link/revoke`, Y)).body.revoked, 1);
  assert.equal((await P.gm.post(`/api/admin/users/${t}/enable`, Y)).body.user.disabled, false);
  const j = srv.client();
  assert.equal((await j.post('/api/auth/login', { username: 'julien', password: 'motdepasse-solide' })).status, 200);
  P.julien = j;
  // dernier administrateur actif : un second admin bloqué ne compte pas
  const other = await srv.userClient('olga', { isAdmin: true });
  assert.equal((await P.gm.post(`/api/admin/users/${uid('olga')}/disable`, Y)).status, 200);
  assert.equal((await P.gm.post(`/api/admin/users/${me}/admin`, { ...Y, isAdmin: false, confirmUsername: 'noah' })).status, 403, 'olga bloquée : noah est le dernier actif');
  assert.equal((await P.gm.post(`/api/admin/users/${uid('olga')}/enable`, Y)).status, 200);
  assert.equal((await other.get('/api/me')).status, 401, 'olga a été déconnectée par le blocage');
  const log = (await P.gm.get('/api/admin/audit')).body.items.map((x) => x.action);
  for (const a of ['user_disabled', 'user_enabled', 'user_reset_revoked']) assert.ok(log.includes(a), a);
});

test('administration : donner, retirer, jamais le dernier ; se retirer soi-même demande l’identifiant retapé', async () => {
  const me = uid('noah'), t = uid('remy');
  const g = await P.gm.post(`/api/admin/users/${t}/admin`, { ...Y, isAdmin: true });
  assert.equal(g.status, 200); assert.equal(g.body.user.isAdmin, true);
  assert.equal((await P.remy.get('/api/admin/users')).status, 200, 'remy est admin');
  assert.equal((await P.gm.post(`/api/admin/users/${t}/admin`, { ...Y, isAdmin: false })).body.user.isAdmin, false);
  assert.equal((await P.remy.get('/api/admin/users')).status, 403);
  // olga (admin actif) existe : noah peut se retirer, mais avec son identifiant retapé
  const weak = await P.gm.post(`/api/admin/users/${me}/admin`, { ...Y, isAdmin: false });
  assert.equal(weak.status, 400); assert.equal(weak.body.error.code, 'strong_confirm_required');
  assert.equal((await P.gm.post(`/api/admin/users/${me}/admin`, { ...Y, isAdmin: false, confirmUsername: 'NOAH ' })).status, 200);
  assert.equal((await P.gm.get('/api/admin/users')).status, 403, 'noah n’est plus admin');
  // olga, dernière admin active, ne peut pas se retirer ni être retirée
  const olga = srv.client();
  await olga.post('/api/auth/login', { username: 'olga', password: 'motdepasse-solide' });
  const last = await olga.post(`/api/admin/users/${uid('olga')}/admin`, { ...Y, isAdmin: false, confirmUsername: 'olga' });
  assert.equal(last.status, 403);
  assert.equal((await olga.post(`/api/admin/users/${me}/admin`, { ...Y, isAdmin: true })).status, 200);
  const log = (await olga.get('/api/admin/audit?limit=5')).body;
  assert.equal(log.items[0].action, 'user_admin_granted');
  assert.equal(log.items[0].actorUsername, 'olga');
  assert.equal(log.items[0].targetUsername, 'noah');
});

test('déconnecter partout : site et Claude ; pour soi-même, l’appareil en cours reste connecté', async () => {
  const t = uid('julien');
  const second = srv.client();
  await second.post('/api/auth/login', { username: 'julien', password: 'motdepasse-solide' });
  const r = await P.gm.post(`/api/admin/users/${t}/signout`, Y);
  assert.equal(r.status, 200); assert.ok(r.body.sessions >= 2);
  assert.equal((await P.julien.get('/api/me')).status, 401);
  assert.equal((await second.get('/api/me')).status, 401);
  const other = srv.client();
  await other.post('/api/auth/login', { username: 'noah', password: 'motdepasse-solide' });
  assert.equal((await P.gm.post(`/api/admin/users/${uid('noah')}/signout`, Y)).status, 200);
  assert.equal((await P.gm.get('/api/me')).status, 200, 'l’appareil qui le demande reste connecté');
  assert.equal((await other.get('/api/me')).status, 401, 'les autres appareils sont coupés');
  const j = srv.client();
  await j.post('/api/auth/login', { username: 'julien', password: 'motdepasse-solide' });
  P.julien = j;
});

test('adhésions : changer le rôle et retirer d’une campagne dont l’admin n’est pas membre ; au moins un MJ', async () => {
  // campagne de zoe (MJ, non admin) : noah n'en est pas membre
  const camp = srv.ctx.db.prepare("SELECT id FROM campaigns WHERE name = 'Autre table'").get().id;
  srv.ctx.db.prepare("DELETE FROM memberships WHERE campaign_id = ? AND user_id = ?").run(camp, uid('noah'));
  const zid = uid('zoe');
  const last = await P.gm.post(`/api/admin/campaigns/${camp}/members/${zid}/role`, { ...Y, role: 'player' });
  assert.equal(last.status, 400, 'dernier MJ');
  assert.equal((await P.gm.post(`/api/admin/campaigns/${camp}/members/${zid}/remove`, Y)).status, 400, 'dernier MJ');
  const inv = (await P.gm.post('/api/admin/invites', { campaignId: camp, role: 'player' })).body;
  assert.equal((await P.julien.post(`/api/invites/${inv.token}/accept`, {})).status, 201);
  const jid = uid('julien');
  assert.equal((await P.gm.post(`/api/admin/campaigns/${camp}/members/${jid}/role`, { ...Y, role: 'gm' })).status, 200);
  assert.equal((await P.gm.post(`/api/admin/campaigns/${camp}/members/${zid}/role`, { ...Y, role: 'guest' })).status, 200, 'julien est MJ : zoe peut descendre');
  assert.equal((await P.gm.post(`/api/admin/campaigns/${camp}/members/${zid}/role`, { ...Y, role: 'roi' })).status, 400);
  assert.equal((await P.gm.post(`/api/admin/campaigns/${camp}/members/${zid}/remove`, Y)).status, 200);
  assert.equal((await P.gm.post(`/api/admin/campaigns/${camp}/members/${zid}/remove`, Y)).status, 404);
  assert.equal((await P.gm.post(`/api/admin/campaigns/inconnue1234/members/${zid}/remove`, Y)).status, 404);
  const users = (await P.gm.get('/api/admin/users')).body.items;
  assert.ok(!users.find((u) => u.username === 'zoe').campaigns.some((c) => c.id === camp));
  const log = (await P.gm.get('/api/admin/audit?limit=10')).body.items;
  const rm = log.find((x) => x.action === 'member_removed');
  assert.equal(rm.campaignName, 'Autre table'); assert.equal(rm.detail.role, 'guest');
});

test('invitations en attente : liste (toutes campagnes) et révocation ; créer une campagne pour un autre MJ', async () => {
  const a = (await P.gm.post(`/api/campaigns/${P.cid}/invites`, { role: 'player', note: 'Pour Chloé' })).body;
  assert.equal((await P.gm.post('/api/admin/invites', { makeAdmin: true, days: 3 })).body.error.code, 'confirm_required', 'lien administrateur : confirmé');
  const b = (await P.gm.post('/api/admin/invites', { makeAdmin: true, days: 3, confirm: true })).body;
  assert.match(a.ref, /^[0-9a-f]{12}$/, 'la création renvoie la référence');
  const list = (await P.gm.get('/api/admin/invites')).body.items;
  const ia = list.find((x) => x.ref === a.ref), ib = list.find((x) => x.ref === b.ref);
  assert.equal(ia.campaignName, 'Mages de Toulouse'); assert.equal(ia.note, 'Pour Chloé');
  assert.equal(ib.campaignId, null); assert.equal(ib.makeAdmin, true);
  assert.ok(!JSON.stringify(list).includes(a.token), 'jamais le jeton');
  assert.equal((await P.gm.post(`/api/admin/invites/${b.ref}/revoke`, Y)).status, 200);
  assert.equal((await srv.client().get(`/api/invites/${b.token}`)).status, 404, 'révoquée');
  assert.equal((await P.gm.post(`/api/admin/invites/${b.ref}/revoke`, Y)).status, 404);
  assert.equal((await P.gm.post('/api/admin/invites/pas-une-ref/revoke', Y)).status, 404);
  // une invitation utilisée n'est plus en attente
  const c = srv.client();
  assert.equal((await c.post(`/api/invites/${a.token}/accept`, { username: 'chloe', password: 'motdepasse-solide', displayName: 'Chloé' })).status, 201);
  assert.ok(!(await P.gm.get('/api/admin/invites')).body.items.some((x) => x.ref === a.ref));
  // campagne créée pour zoe : elle en est MJ, l'admin n'en est pas membre
  const made = await P.gm.post('/api/admin/campaigns', { ...Y, name: 'Les Marches du Nord', gmUserId: uid('zoe'), settings: { lang: 'en' } });
  assert.equal(made.status, 201);
  const zm = srv.ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(made.body.id, uid('zoe'));
  assert.equal(zm.role, 'gm');
  assert.equal(srv.ctx.db.prepare('SELECT 1 FROM memberships WHERE campaign_id = ? AND user_id = ?').get(made.body.id, uid('noah')), undefined);
  assert.ok((await P.gm.get('/api/admin/campaigns')).body.items.some((x) => x.name === 'Les Marches du Nord' && x.gms === 1));
  const log = (await P.gm.get('/api/admin/audit?limit=20')).body.items.map((x) => x.action);
  for (const k of ['invite_created', 'invite_revoked', 'campaign_created']) assert.ok(log.includes(k), k);
});

test('journal d’administration : pagination, réservé aux admins, survit à une campagne supprimée', async () => {
  const p1 = (await P.gm.get('/api/admin/audit?limit=2')).body;
  assert.equal(p1.items.length, 2); assert.ok(p1.next);
  const p2 = (await P.gm.get(`/api/admin/audit?limit=2&before=${p1.next}`)).body;
  assert.ok(p2.items.every((x) => Number(x.id) < Number(p1.next)));
  const camp = srv.ctx.db.prepare("SELECT id FROM campaigns WHERE name = 'Les Marches du Nord'").get().id;
  srv.ctx.db.prepare('DELETE FROM campaigns WHERE id = ?').run(camp);
  const row = (await P.gm.get('/api/admin/audit?limit=100')).body.items.find((x) => x.action === 'campaign_created' && x.campaignId === camp);
  assert.equal(row.campaignName, 'Les Marches du Nord', 'nom recopié dans le journal');
  assert.equal((await P.gm.get('/api/admin/audit?limit=999')).status, 400);
});

test('migration 005 additive et idempotente : rejouer le SQL ne casse rien et ne perd rien', async () => {
  const fs = await import('node:fs');
  const sql = fs.readFileSync(new URL('../../server/db/migrations/005_admin_display.sql', import.meta.url), 'utf8');
  const n = srv.ctx.db.prepare('SELECT COUNT(*) n FROM admin_audit').get().n;
  srv.ctx.db.exec(sql);
  srv.ctx.db.exec(sql);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM admin_audit').get().n, n);
  assert.ok(!/\b(DROP\s|DELETE\s+FROM|UPDATE\s+\w+\s+SET|ALTER\s+TABLE)/i.test(sql.replace(/--.*$/gm, '')), 'aucune instruction destructrice');
  assert.ok(sql.replace(/--.*$/gm, '').match(/CREATE (TABLE|INDEX) (?!IF NOT EXISTS)/) === null, 'tout est IF NOT EXISTS');
});

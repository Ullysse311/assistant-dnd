// 3.2 (lot 8, AD4) : rôles délégués de l'administration. Matrice : CHAQUE route /admin déclarée par server/routes ×
// chaque rôle délégué (co-administrateur comptes, campagnes, sauvegardes, surveillance, modérateur d'une campagne),
// comparée à une table d'attendus écrite ici (indépendante de server/lib/roles-admin.js) ; puis les garde-fous :
// jamais un administrateur visé, jamais d'invitation « administrateur », modérateur borné à sa campagne, rôles gérés
// par l'administrateur complet seul, liens et invitations qui tombent avec le rôle.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from './helpers.js';
import { routesDeclarees } from '../forge/lib/api-routes.mjs';
import { createUser } from '../../server/services/users.js';
import { regleDe } from '../../server/lib/roles-admin.js';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const Y = { confirm: true };
let srv, admin, cid, autreCid;
const comptes = {};
const clients = {};

/** Routes que chaque rôle délégué atteint (clé « MÉTHODE /chemin ») ; toute autre route /admin lui est refusée. */
const ATTENDUS = {
  comptes: [
    'GET /admin/users', 'GET /admin/users/:uid', 'POST /admin/users/:uid/reset-link', 'POST /admin/users/:uid/reset-link/revoke',
    'POST /admin/users/:uid/disable', 'POST /admin/users/:uid/enable', 'POST /admin/users/:uid/signout',
    'GET /admin/users/:uid/deletion', 'POST /admin/users/:uid/delete/passkey-options', 'POST /admin/users/:uid/delete',
    'GET /admin/invites', 'POST /admin/invites', 'POST /admin/invites/:ref/revoke',
    'GET /admin/mfa', 'POST /admin/users/:uid/2fa/reset', 'GET /admin/api-tokens', 'POST /admin/api-tokens/:id/revoke',
    'GET /admin/accounts/health', 'POST /admin/accounts/bulk', // lot 8, supervision-usage : santé des comptes
  ],
  campagnes: [
    'GET /admin/campaigns', 'POST /admin/campaigns', 'POST /admin/campaigns/:cid/members/:uid/role', 'POST /admin/campaigns/:cid/members/:uid/remove',
    'GET /admin/campaign-rights', 'POST /admin/campaign-rights/:uid', 'POST /admin/campaign-rights/:uid/remove',
    'POST /admin/campaigns/:cid/quota', 'POST /admin/campaigns/:cid/archive', 'POST /admin/campaigns/:cid/unarchive', 'POST /admin/campaigns/:cid/transfer',
    'GET /admin/ai-usage', 'GET /admin/campaigns/:cid/ai-usage', 'GET /admin/ai-prices', 'PUT /admin/ai-prices/:model', 'POST /admin/ai-prices/:model/reset',
    'POST /admin/announcements', 'POST /admin/announcements/:id/remove',
    'GET /admin/access-requests', 'POST /admin/access-requests/:id/accept', 'POST /admin/access-requests/:id/refuse',
  ],
  sauvegardes: [
    'GET /admin/backups', 'POST /admin/backups', 'POST /admin/backups/:name/download', 'POST /admin/campaigns/:cid/export',
    'POST /admin/campaign-imports', 'PUT /admin/campaign-imports/:token', 'POST /admin/campaign-imports/:token/preview',
    'POST /admin/campaign-imports/:token/apply', 'POST /admin/campaign-imports/:token/cancel',
    'POST /admin/restore/preview', 'POST /admin/restore/apply', 'GET /admin/restore/:name',
  ],
  surveillance: [
    'GET /admin/audit', 'GET /admin/dashboard', 'GET /admin/health', 'GET /admin/errors', 'POST /admin/errors/seen',
    'GET /admin/alerts', 'POST /admin/alerts/run', 'POST /admin/alerts/test', 'POST /admin/mail/test',
    // lot 8, supervision-usage : mesures, usage, journal filtré (les réglages du serveur restent à l'administrateur complet)
    'GET /admin/metrics', 'GET /admin/metrics/history', 'GET /admin/usage', 'GET /admin/audit/search', 'GET /admin/audit/csv',
  ],
  // modérateur de la campagne `cid` : ses membres, ses invitations et la liste (filtrée) des campagnes
  moderation: [
    'GET /admin/campaigns', 'POST /admin/campaigns/:cid/members/:uid/role', 'POST /admin/campaigns/:cid/members/:uid/remove',
    'GET /admin/invites', 'POST /admin/invites', 'POST /admin/invites/:ref/revoke',
  ],
};
/** Jamais pour un délégué, quel qu'il soit. */
const JAMAIS = ['POST /admin/users/:uid/admin', 'GET /admin/roles', 'POST /admin/roles/:uid', 'PUT /admin/mfa/policy', 'PUT /admin/api-tokens/policy'];

const uid = (name) => srv.ctx.db.prepare('SELECT id FROM users WHERE username = ?').get(name).id;
let n = 0;
const compteNeuf = () => createUser(srv.ctx, { username: `vise${++n}`, password: 'motdepasse-solide' }).id;

async function connecte(username) {
  const c = srv.client();
  const r = await c.post('/api/auth/login', { username, password: 'motdepasse-solide' });
  assert.equal(r.status, 200, `connexion ${username}`);
  return c;
}

before(async () => {
  // courriels « configurés » vers un port fermé : les routes des courriels sont montées (rien ne part)
  srv = await startServer({ SMTP_URL: 'smtp://u:p@127.0.0.1:1' });
  admin = await srv.userClient('chef', { isAdmin: true });
  cid = (await admin.post('/api/admin/campaigns', { ...Y, name: 'Table modérée' })).body.id;
  autreCid = (await admin.post('/api/admin/campaigns', { ...Y, name: 'Autre table' })).body.id;
  for (const r of ['comptes', 'campagnes', 'sauvegardes', 'surveillance', 'moderation']) {
    comptes[r] = createUser(srv.ctx, { username: `co-${r}`, password: 'motdepasse-solide' });
    const body = r === 'moderation' ? { ...Y, portees: [], campagnes: [cid] } : { ...Y, portees: [r], campagnes: [] };
    const res = await admin.post(`/api/admin/roles/${comptes[r].id}`, body);
    assert.equal(res.status, 200, `rôle ${r} : ${res.text}`);
    clients[r] = await connecte(`co-${r}`);
  }
});
after(async () => { await srv.close(); });

test('chaque route /admin × chaque rôle délégué : atteinte seulement dans sa portée, refusée (403 admin_scope) ailleurs', async () => {
  const routes = (await routesDeclarees(racine)).filter((r) => r.chemin.startsWith('/admin'));
  assert.ok(routes.length >= 55, `routes /admin : ${routes.length}`);
  const problemes = [];
  for (const route of routes) {
    for (const role of Object.keys(ATTENDUS)) {
      const membre = compteNeuf();
      srv.ctx.db.prepare("INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'player', ?)").run(cid, membre, new Date().toISOString());
      const url = '/api' + route.chemin.replace(':cid', cid).replace(':uid', membre).replace(/:[a-z]+/g, 'zzzzzzzzzzzz');
      const corps = { ...Y, campaignId: cid, role: 'guest', name: 'Essai', portees: [], campagnes: [] };
      const c = clients[role];
      const r = route.methode === 'GET' ? await c.get(url) : route.methode === 'PUT' ? await c.put(url, corps) : await c.post(url, corps);
      const refuse = r.status === 403 && ['admin_scope', 'forbidden'].includes(r.body?.error?.code) && /administrateur/.test(r.body?.error?.message || '');
      const attendu = ATTENDUS[role].includes(route.cle) && !JAMAIS.includes(route.cle);
      if (attendu && refuse) problemes.push(`${role} refusé sur ${route.cle}`);
      if (!attendu && !refuse) problemes.push(`${role} atteint ${route.cle} (${r.status} ${r.body?.error?.code || ''})`);
      if (r.status >= 500) problemes.push(`${role} ${route.cle} → ${r.status}`);
    }
  }
  assert.deepEqual(problemes, []);
});

test('la table du serveur rattache chaque route attendue à la bonne portée ; une route inconnue reste à l’administrateur complet', () => {
  assert.equal(regleDe('GET', '/admin/une-route-de-demain'), null);
  assert.equal(regleDe('POST', '/admin/roles/abc')?.portee, null);
  assert.equal(regleDe('POST', '/admin/users/abc/admin')?.portee, null);
  assert.equal(regleDe('GET', '/admin/backups')?.portee, 'sauvegardes');
  assert.equal(regleDe('POST', '/admin/campaigns/c1/members/u1/role')?.cid, 'c1');
  assert.equal(regleDe('POST', '/admin/campaigns')?.moderation, undefined, 'créer une campagne : pas pour un modérateur');
});

test('un co-administrateur « comptes » ne touche jamais un administrateur ni un autre délégué, ni ne crée d’administrateur', async () => {
  const c = clients.comptes;
  for (const cible of [uid('chef'), comptes.sauvegardes.id]) {
    for (const geste of ['disable', 'signout', 'reset-link', '2fa/reset']) {
      const r = await c.post(`/api/admin/users/${cible}/${geste}`, Y);
      assert.equal(r.status, 403, `${geste} sur ${cible}`);
      assert.equal(r.body.error.code, 'admin_target');
    }
  }
  assert.equal(srv.ctx.db.prepare('SELECT disabled FROM users WHERE id = ?').get(uid('chef')).disabled, 0);
  const r = await c.post('/api/admin/invites', { ...Y, makeAdmin: true });
  assert.equal(r.status, 403);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM invites WHERE make_admin = 1').get().n, 0);
  assert.equal((await c.post(`/api/admin/users/${comptes.campagnes.id}/admin`, { ...Y, isAdmin: true })).status, 403);
  // sur un compte ordinaire : bloquer marche, et le journal nomme le co-administrateur
  const ordinaire = compteNeuf();
  assert.equal((await c.post(`/api/admin/users/${ordinaire}/disable`, Y)).status, 200);
  const ligne = srv.ctx.db.prepare("SELECT actor_id FROM admin_audit WHERE action = 'user_disabled' AND target_user_id = ?").get(ordinaire);
  assert.equal(ligne.actor_id, comptes.comptes.id);
});

test('lien de réinitialisation et invitation d’un co-administrateur : valables, puis sans valeur une fois le rôle retiré', async () => {
  const c = clients.comptes;
  const cible = compteNeuf();
  const lien = (await c.post(`/api/admin/users/${cible}/reset-link`, Y)).body;
  const inv = (await c.post('/api/admin/invites', { note: 'compte seul' })).body;
  assert.ok(lien.token && inv.token);
  const anon = srv.client();
  assert.equal((await anon.get(`/api/reset/${lien.token}`)).status, 200);
  assert.equal((await anon.get(`/api/invites/${inv.token}`)).status, 200);
  assert.equal((await admin.post(`/api/admin/roles/${comptes.comptes.id}`, { ...Y, portees: [], campagnes: [] })).status, 200);
  assert.equal((await anon.get(`/api/reset/${lien.token}`)).status, 404);
  assert.equal((await anon.get(`/api/invites/${inv.token}`)).status, 404);
  assert.equal((await c.get('/api/admin/users')).status, 403, 'plus de rôle : plus d’accès');
  assert.equal((await admin.post(`/api/admin/roles/${comptes.comptes.id}`, { ...Y, portees: ['comptes'] })).status, 200);
  assert.equal((await c.get('/api/admin/users')).status, 200);
});

test('modérateur : sa campagne seulement (liste filtrée, membres, invitations) ; jamais une autre', async () => {
  const c = clients.moderation;
  const liste = (await c.get('/api/admin/campaigns')).body.items;
  assert.deepEqual(liste.map((x) => x.id), [cid]);
  const membre = compteNeuf();
  srv.ctx.db.prepare("INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'player', ?)").run(autreCid, membre, new Date().toISOString());
  assert.equal((await c.post(`/api/admin/campaigns/${autreCid}/members/${membre}/role`, { ...Y, role: 'guest' })).status, 403);
  assert.equal(srv.ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(autreCid, membre).role, 'player');
  // invitations : dans sa campagne oui, ailleurs ou sans campagne non
  const ok = await c.post('/api/admin/invites', { campaignId: cid, role: 'player' });
  assert.equal(ok.status, 201);
  assert.equal((await c.post('/api/admin/invites', { campaignId: autreCid, role: 'player' })).status, 404);
  assert.equal((await c.post('/api/admin/invites', {})).status, 404);
  const autreInv = (await admin.post('/api/admin/invites', { campaignId: autreCid, role: 'player' })).body;
  const vues = (await c.get('/api/admin/invites')).body.items;
  assert.ok(vues.every((i) => i.campaignId === cid), 'seulement ses invitations');
  assert.equal((await c.post(`/api/admin/invites/${autreInv.ref}/revoke`, Y)).status, 404);
  // l'invitation qu'il a créée vaut (il modère la campagne), et tombe s'il ne la modère plus
  const anon = srv.client();
  assert.equal((await anon.get(`/api/invites/${ok.body.token}`)).status, 200);
  assert.equal((await admin.post(`/api/admin/roles/${comptes.moderation.id}`, { ...Y, campagnes: [autreCid] })).status, 200);
  assert.equal((await anon.get(`/api/invites/${ok.body.token}`)).status, 404);
  assert.equal((await admin.post(`/api/admin/roles/${comptes.moderation.id}`, { ...Y, campagnes: [cid] })).status, 200);
});

test('rôles : administrateur complet seul, jamais pour soi ni pour un administrateur ; /me les annonce ; journalisés', async () => {
  assert.equal((await clients.comptes.post(`/api/admin/roles/${comptes.surveillance.id}`, { ...Y, portees: ['sauvegardes'] })).status, 403);
  assert.equal((await admin.post(`/api/admin/roles/${uid('chef')}`, { ...Y, portees: ['comptes'] })).status, 403);
  const autreAdmin = createUser(srv.ctx, { username: 'chef2', password: 'motdepasse-solide', isAdmin: true });
  assert.equal((await admin.post(`/api/admin/roles/${autreAdmin.id}`, { ...Y, portees: ['comptes'] })).status, 400);
  assert.equal((await admin.post(`/api/admin/roles/${comptes.surveillance.id}`, { portees: ['comptes'] })).status, 400, 'confirmation exigée');
  assert.equal((await admin.post(`/api/admin/roles/${comptes.surveillance.id}`, { ...Y, portees: ['inconnue'] })).status, 400);
  const me = (await clients.moderation.get('/api/me')).body.user;
  assert.deepEqual(me.adminRoles, { portees: [], campagnes: [{ id: cid, name: 'Table modérée' }] });
  assert.equal((await admin.get('/api/me')).body.user.adminRoles, null);
  const liste = (await admin.get('/api/admin/roles')).body.items;
  assert.ok(liste.some((x) => x.username === 'co-surveillance' && x.portees.includes('surveillance')));
  assert.ok(srv.ctx.db.prepare("SELECT COUNT(*) n FROM admin_audit WHERE action LIKE 'admin_roles_%'").get().n >= 5);
});

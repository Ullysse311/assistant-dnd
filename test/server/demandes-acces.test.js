// 3.2 (lot 8, AD7) : demandes d'accès des MJ — états (en attente, acceptée, refusée, retirée), acceptation avec quotas
// en un geste, refus avec un mot, avis dans l'appli, courriel seulement à une adresse vérifiée, droits de l'administration.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from './helpers.js';
import { createUser } from '../../server/services/users.js';

const Y = { confirm: true };
let srv, admin, coCampagnes, coComptes;
before(async () => {
  srv = await startServer();
  admin = await srv.userClient('chef', { isAdmin: true });
  coCampagnes = await srv.userClient('cocamp');
  coComptes = await srv.userClient('cocomptes');
  assert.equal((await admin.post(`/api/admin/roles/${coCampagnes.user.id}`, { ...Y, portees: ['campagnes'] })).status, 200);
  assert.equal((await admin.post(`/api/admin/roles/${coComptes.user.id}`, { ...Y, portees: ['comptes'] })).status, 200);
});
after(async () => { await srv.close(); });

const notifs = (uid, kind) => srv.ctx.db.prepare('SELECT payload FROM notifications WHERE user_id = ? AND kind = ? ORDER BY created_at').all(uid, kind).map((r) => JSON.parse(r.payload));

test('demande → acceptée en un geste : droit de créer des campagnes avec les quotas, avis au demandeur, journal', async () => {
  const mj = await srv.userClient('aspirant');
  let st = (await mj.get('/api/me/access-request')).body;
  assert.equal(st.canAsk, true); assert.equal(st.request, null);
  assert.equal((await mj.post('/api/me/access-request', {})).status, 400, 'nom de la campagne obligatoire');
  const r = await mj.post('/api/me/access-request', { campaignName: 'Les Marches du Nord', players: 5, message: 'Une table du jeudi.' });
  assert.equal(r.status, 201);
  assert.equal(r.body.request.status, 'pending');
  assert.equal((await mj.post('/api/me/access-request', { campaignName: 'Encore' })).status, 409, 'une seule en attente');
  // les administrateurs et co-administrateurs « campagnes » sont prévenus, pas les autres
  assert.equal(notifs(admin.user.id, 'access_request').length, 1);
  assert.equal(notifs(coCampagnes.user.id, 'access_request').length, 1);
  assert.equal(notifs(coComptes.user.id, 'access_request').length, 0);
  // l'administration voit la demande ; un co-administrateur « comptes » non (403)
  assert.equal((await coComptes.get('/api/admin/access-requests')).status, 403);
  const liste = (await coCampagnes.get('/api/admin/access-requests')).body;
  const d = liste.pending.find((x) => x.username === 'aspirant');
  assert.ok(d); assert.equal(d.players, 5); assert.equal(d.campaignName, 'Les Marches du Nord');
  assert.ok(liste.defaults.maxCampaigns >= 1);
  // pas de création avant l'acceptation
  assert.equal((await mj.get('/api/me/campaign-rights')).body.can, false);
  assert.equal((await coCampagnes.post(`/api/admin/access-requests/${d.id}/accept`, { maxCampaigns: 2 })).status, 400, 'confirmation exigée');
  const ok = await coCampagnes.post(`/api/admin/access-requests/${d.id}/accept`, { ...Y, maxCampaigns: 2, storageMb: 300, aiCalls: 0, reply: 'Bienvenue !' });
  assert.equal(ok.status, 200, ok.text);
  const rights = (await mj.get('/api/me/campaign-rights')).body;
  assert.equal(rights.can, true); assert.equal(rights.max, 2); assert.equal(rights.quota.storageMb, 300);
  st = (await mj.get('/api/me/access-request')).body;
  assert.equal(st.request.status, 'accepted'); assert.equal(st.request.reply, 'Bienvenue !'); assert.equal(st.canAsk, false); assert.equal(st.granted, true);
  const n = notifs(mj.user.id, 'access_answer');
  assert.equal(n.length, 1); assert.equal(n[0].accepted, true); assert.equal(n[0].max, 2);
  assert.equal((await coCampagnes.post(`/api/admin/access-requests/${d.id}/refuse`, { ...Y, reply: 'trop tard' })).status, 409, 'déjà traitée');
  const actions = srv.ctx.db.prepare("SELECT action, actor_id FROM admin_audit WHERE action LIKE 'access_%' OR action LIKE 'campaign_right_%' ORDER BY id").all();
  assert.deepEqual(actions.map((a) => a.action), ['access_requested', 'campaign_right_granted', 'access_accepted']);
  assert.equal(actions.at(-1).actor_id, coCampagnes.user.id);
  // il peut maintenant créer sa campagne
  assert.equal((await mj.post('/api/campaigns', { name: 'Les Marches du Nord' })).status, 201);
  assert.equal((await mj.post('/api/me/access-request', { campaignName: 'Une autre' })).status, 409, 'déjà le droit');
});

test('refus avec un mot obligatoire ; retrait par le demandeur ; au plus 3 demandes par mois', async () => {
  const mj = await srv.userClient('refuse');
  const id = (await mj.post('/api/me/access-request', { campaignName: 'Table A' })).body.request.id;
  assert.equal((await admin.post(`/api/admin/access-requests/${id}/refuse`, Y)).status, 400, 'un mot pour dire pourquoi');
  assert.equal((await admin.post(`/api/admin/access-requests/${id}/refuse`, { ...Y, reply: 'Serveur plein pour l’instant.' })).status, 200);
  let st = (await mj.get('/api/me/access-request')).body;
  assert.equal(st.request.status, 'refused'); assert.equal(st.request.reply, 'Serveur plein pour l’instant.'); assert.equal(st.canAsk, true);
  assert.equal(notifs(mj.user.id, 'access_answer')[0].accepted, false);
  assert.equal((await mj.get('/api/me/campaign-rights')).body.can, false);
  const id2 = (await mj.post('/api/me/access-request', { campaignName: 'Table B' })).body.request.id;
  assert.equal((await mj.post(`/api/me/access-request/${id2}/cancel`, {})).status, 200);
  assert.equal((await mj.post(`/api/me/access-request/${id2}/cancel`, {})).status, 404);
  assert.equal((await mj.post('/api/me/access-request', { campaignName: 'Table C' })).status, 201);
  const id3 = (await mj.get('/api/me/access-request')).body.request.id;
  await mj.post(`/api/me/access-request/${id3}/cancel`, {});
  st = (await mj.get('/api/me/access-request')).body;
  assert.equal(st.canAsk, false, 'trois demandes en 30 jours');
  assert.equal((await mj.post('/api/me/access-request', { campaignName: 'Table D' })).status, 400);
  // le demandeur ne voit jamais les demandes des autres, ni la liste de l'administration
  assert.equal((await mj.get('/api/admin/access-requests')).status, 403);
  assert.equal((await mj.post(`/api/me/access-request/${id}/cancel`, {})).status, 404);
});

test('un administrateur n’a rien à demander ; une demande disparaît avec le compte supprimé', async () => {
  assert.equal((await admin.post('/api/me/access-request', { campaignName: 'X' })).status, 409);
  const u = createUser(srv.ctx, { username: 'parti', password: 'motdepasse-solide' });
  srv.ctx.db.prepare("INSERT INTO access_requests (id, user_id, campaign_name, status, created_at, updated_at) VALUES ('rqparti00001', ?, 'Y', 'pending', ?, ?)").run(u.id, new Date().toISOString(), new Date().toISOString());
  const { deleteByAdmin } = await import('../../server/services/account.js');
  await deleteByAdmin(srv.ctx, { id: admin.user.id, username: 'chef', isAdmin: true }, u.id, { confirmText: 'parti', password: 'motdepasse-solide' });
  const left = srv.ctx.db.prepare("SELECT COUNT(*) n FROM access_requests WHERE id = 'rqparti00001'").get().n;
  assert.equal(left, 0);
});

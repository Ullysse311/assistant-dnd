// Message à tous et nouveautés par rôle (2.7, A7) : bandeau de l'administrateur (tout le serveur) ou du MJ (sa
// campagne), confirmé et journalisé pour l'administrateur, avis temps réel sans donnée, date de fin, remplacement et
// retrait ; nouveautés du journal des versions selon les rôles du compte et la dernière version vue.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { checkAnnouncement } from '../../server/services/announcements.js';

let srv, P, solo;
const published = [];
before(async () => {
  srv = await startServer();
  P = await party(srv); // noah : MJ et administrateur ; julien, remy : joueurs ; invite : invité
  solo = await srv.userClient('solo'); // membre d'aucune campagne
  const hub = srv.ctx.hub;
  const pub = hub.publish.bind(hub);
  const all = hub.publishAll.bind(hub);
  hub.publish = (cid, payload, allow) => { published.push({ cid, payload }); return pub(cid, payload, allow); };
  hub.publishAll = (payload, allow) => { published.push({ cid: '*', payload, everyone: !!allow?.({ userId: 'x', campaignId: 'y' }) }); return all(payload, allow); };
});
after(async () => { await srv.close(); });

const items = async (c, cid) => (await c.get(`/api/announcements${cid ? `?campaign=${cid}` : ''}`)).body.items;

test('vérification : texte sur une ligne, 280 caractères, niveau info ou alerte, fin dans le futur (30 jours au plus)', () => {
  const t0 = Date.parse('2026-12-06T12:00:00Z');
  assert.deepEqual(checkAnnouncement({ text: '  Coupure ce soir\n à 23 h  ' }, t0), { text: 'Coupure ce soir à 23 h', level: 'info', endsAt: null });
  assert.equal(checkAnnouncement({ text: 'x', level: 'warn', endsAt: '2026-12-06T23:30:00+01:00' }, t0).endsAt, '2026-12-06T22:30:00.000Z');
  assert.throws(() => checkAnnouncement({ text: ' ' }, t0), /Écris le message/);
  assert.throws(() => checkAnnouncement({ text: 'a'.repeat(281) }, t0), /280 caractères au plus/);
  assert.throws(() => checkAnnouncement({ text: 'x', level: 'rouge' }, t0), /niveau/);
  assert.throws(() => checkAnnouncement({ text: 'x', endsAt: 'demain' }, t0), /Date de fin invalide/);
  assert.throws(() => checkAnnouncement({ text: 'x', endsAt: '2026-12-06T11:00:00Z' }, t0), /déjà passée/);
  assert.throws(() => checkAnnouncement({ text: 'x', endsAt: '2027-01-30T11:00:00Z' }, t0), /30 jours au plus/);
});

test('message du serveur : administrateur seul, confirmé, journalisé, vu de tous les comptes, avis temps réel sans donnée', async () => {
  const { gm, julien, guest, cid } = P;
  assert.equal((await julien.post('/api/admin/announcements', { text: 'Coupure', confirm: true })).status, 403);
  assert.equal((await gm.post('/api/admin/announcements', { text: 'Coupure' })).status, 400, 'confirm: true exigé');
  published.length = 0;
  const r = await gm.post('/api/admin/announcements', { text: 'Coupure ce soir à 23 h', level: 'warn', confirm: true });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.scope, 'all');
  assert.equal(r.body.level, 'warn');
  assert.deepEqual(published.filter((x) => x.payload.kind === 'announcement'), [{ cid: '*', payload: { kind: 'announcement' }, everyone: true }], 'un avis sans le texte, à toutes les connexions');
  for (const c of [julien, guest, solo]) {
    const list = await items(c, c === solo ? null : cid);
    assert.equal(list.length, 1);
    assert.equal(list[0].text, 'Coupure ce soir à 23 h');
    assert.equal(list[0].byName, 'Noah');
  }
  assert.equal((await srv.client().get('/api/announcements')).status, 401, 'connecté seulement');
  // un nouveau message remplace l'ancien
  const r2 = await gm.post('/api/admin/announcements', { text: 'Coupure reportée à demain', confirm: true });
  const list = await items(julien);
  assert.deepEqual(list.map((x) => x.id), [r2.body.id]);
  assert.equal(srv.ctx.db.prepare('SELECT removed_by FROM announcements WHERE id = ?').get(r.body.id).removed_by, gm.user.id);
  // retrait (confirmé), puis plus rien ; un MJ ne retire pas le message du serveur par sa campagne
  assert.equal((await gm.del(`/api/campaigns/${cid}/announcements/${r2.body.id}`)).status, 404);
  assert.equal((await gm.post(`/api/admin/announcements/${r2.body.id}/remove`, {})).status, 400);
  assert.equal((await gm.post(`/api/admin/announcements/${r2.body.id}/remove`, { confirm: true })).status, 200);
  assert.deepEqual(await items(julien), []);
  const actions = srv.ctx.db.prepare("SELECT action, detail FROM admin_audit WHERE action LIKE 'announcement_%' ORDER BY created_at").all();
  assert.deepEqual(actions.map((a) => a.action), ['announcement_posted', 'announcement_posted', 'announcement_removed']);
  assert.match(actions[0].detail, /Coupure ce soir/);
});

test('date de fin : le message disparaît une fois la date passée', async () => {
  const { gm, julien } = P;
  const r = await gm.post('/api/admin/announcements', { text: 'Bientôt fini', endsAt: new Date(Date.now() + 3600e3).toISOString(), confirm: true });
  assert.equal(r.status, 201);
  assert.equal((await items(julien)).length, 1);
  srv.ctx.db.prepare('UPDATE announcements SET ends_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), r.body.id);
  assert.deepEqual(await items(julien), []);
});

test('message de campagne : le MJ seul, vu des seuls membres, avis à la campagne, rien dans une campagne archivée', async () => {
  const { gm, julien, guest, cid } = P;
  assert.equal((await julien.post(`/api/campaigns/${cid}/announcements`, { text: 'Séance annulée' })).status, 403);
  assert.equal((await guest.post(`/api/campaigns/${cid}/announcements`, { text: 'Séance annulée' })).status, 403);
  published.length = 0;
  const r = await gm.post(`/api/campaigns/${cid}/announcements`, { text: 'Séance annulée jeudi' });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.scope, 'campaign');
  assert.deepEqual(published.filter((x) => x.payload.kind === 'announcement'), [{ cid, payload: { kind: 'announcement' } }]);
  assert.deepEqual((await items(julien, cid)).map((x) => x.text), ['Séance annulée jeudi']);
  assert.deepEqual(await items(julien), [], 'sans ?campaign : le seul message du serveur');
  assert.deepEqual(await items(solo, cid), [], 'pas membre : rien');
  assert.equal(srv.ctx.db.prepare("SELECT COUNT(*) n FROM admin_audit WHERE action = 'announcement_posted' AND detail LIKE '%Séance%'").get().n, 0, 'geste du MJ dans sa campagne : pas au journal d’administration');
  // retrait par le MJ
  assert.equal((await julien.del(`/api/campaigns/${cid}/announcements/${r.body.id}`)).status, 403);
  assert.equal((await gm.del(`/api/campaigns/${cid}/announcements/${r.body.id}`)).status, 200);
  assert.deepEqual(await items(julien, cid), []);
  // campagne archivée : lecture seule (pas de nouveau message) et l'ancien n'est plus montré
  await gm.post(`/api/campaigns/${cid}/announcements`, { text: 'Avant l’archive' });
  srv.ctx.db.prepare('UPDATE campaigns SET archived_at = ? WHERE id = ?').run(new Date().toISOString(), cid);
  try {
    assert.equal((await gm.post(`/api/campaigns/${cid}/announcements`, { text: 'Après' })).body.error.code, 'campaign_archived');
    assert.deepEqual(await items(julien, cid), []);
  } finally { srv.ctx.db.prepare('UPDATE campaigns SET archived_at = NULL WHERE id = ?').run(cid); }
});

test('nouveautés par rôle : version en service depuis la dernière vue, rôles du compte, rien une fois vue', async () => {
  const { gm, julien } = P;
  const v = srv.ctx.version;
  const pl = (await julien.get('/api/help/news?since=0.1.0')).body;
  assert.equal(pl.version, v);
  assert.deepEqual(pl.roles, ['player']);
  assert.ok(pl.news, 'la version en service a sa section dans le journal');
  assert.equal(pl.news.version, v);
  assert.equal(pl.news.short, v.split('.').slice(0, 2).join('.'));
  assert.ok(pl.news.groups.length && pl.news.groups.every((g) => ['all', 'player'].includes(g.role)), 'un joueur ne reçoit ni le MJ ni l’administrateur');
  assert.ok(pl.news.versions.length <= 6);
  const adm = (await gm.get('/api/help/news?since=0.1.0')).body;
  assert.deepEqual(adm.roles, ['gm', 'admin']);
  assert.ok(adm.news.groups.every((g) => ['all', 'gm', 'admin'].includes(g.role)));
  // déjà vue : rien ; sans ?since, la préférence seenVersion du compte fait foi
  assert.equal((await julien.get(`/api/help/news?since=${v}`)).body.news, null);
  await julien.patch('/api/me', { prefs: { seenVersion: v } });
  assert.equal((await julien.get('/api/help/news')).body.news, null);
  await julien.patch('/api/me', { prefs: { seenVersion: '0.1.0' } });
  assert.ok((await julien.get('/api/help/news')).body.news);
  // ?since= vide : la version en service seule, même déjà vue (Aide → Quoi de neuf)
  await julien.patch('/api/me', { prefs: { seenVersion: v } });
  assert.deepEqual((await julien.get('/api/help/news?since=')).body.news.versions, [v]);
  // en anglais : le journal anglais, sans mot français dans les titres de groupes (les textes viennent du journal)
  const en = (await julien.get('/api/help/news?since=0.1.0&lang=en')).body;
  assert.equal(en.news.lang, 'en');
  assert.equal((await srv.client().get('/api/help/news')).status, 401);
});

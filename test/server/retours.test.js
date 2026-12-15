// 4.3 (rail, boucle de retours) : deux questions sur l'appli après une session (présents, MJ compris, une réponse),
// « Signaler un souci » (tout compte, erreurs du navigateur jointes par le serveur, 5 par heure), lecture réservée à
// l'administrateur complet (ni le MJ, ni un administrateur délégué), avis aux administrateurs, effacé avec le compte.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { render } from '../../server/services/notifications.js';
import { topicOf } from '../../shared/notifs.js';
import { tr } from '../../server/lib/i18n.js';

let srv, P, B, S;
const F = (c) => `/api/campaigns/${c}/app-feedback`;
before(async () => {
  srv = await startServer(); P = await party(srv); B = `/api/campaigns/${P.cid}`;
  // une session terminée : le MJ (qui l'a lancée), Julien et Rémy présents ; l'invité la rejoint aussi
  S = (await P.gm.post(`${B}/sessions`, { title: 'Soirée des retours', present: [P.gm.user.id] })).body;
  await P.julien.post(`${B}/sessions/${S.id}/join`, {});
  await P.remy.post(`${B}/sessions/${S.id}/join`, {});
  await P.gm.post(`${B}/sessions/${S.id}/end`, {});
});
after(async () => { await srv.close(); });

test('après une session : les présents (MJ compris) reçoivent les deux questions ; une réponse ; l’invité et l’absent non', async () => {
  const ask = (await P.julien.get(F(P.cid))).body.ask;
  assert.equal(ask?.sessionId, S.id); assert.equal(ask.title, 'Soirée des retours');
  assert.equal((await P.gm.get(F(P.cid))).body.ask?.sessionId, S.id, 'le MJ aussi (le bilan de la sécurité, lui, ne le lui demande pas)');
  assert.equal((await P.guest.get(F(P.cid))).body.ask, null);
  // validations
  assert.equal((await P.julien.post(F(P.cid), { sessionId: S.id })).status, 400, 'au moins une réponse');
  const vide = await P.julien.post(F(P.cid), { sessionId: S.id, helped: '   ', bothered: '' });
  assert.equal(vide.status, 400); assert.equal(tr(vide.body.error.message, 'en'), 'Write at least one of the two answers.');
  const long = await P.julien.post(F(P.cid), { sessionId: S.id, helped: 'x'.repeat(1001) });
  assert.equal(long.status, 400); assert.equal(tr(long.body.error.message, 'en'), 'The what helped is too long (at most 1000 characters).');
  assert.equal((await P.julien.post(F(P.cid), { sessionId: 'inconnue000', helped: 'x' })).status, 404);
  assert.equal((await P.guest.post(F(P.cid), { sessionId: S.id, helped: 'x' })).status, 403);
  // réponse
  const r = await P.julien.post(F(P.cid), { sessionId: S.id, helped: 'La fiche en jeu, les dés partagés.', bothered: 'Le plan était lent sur mon téléphone.' });
  assert.equal(r.status, 201, r.text);
  assert.equal((await P.julien.get(F(P.cid))).body.ask, null, 'plus de question une fois répondu');
  const deux = await P.julien.post(F(P.cid), { sessionId: S.id, helped: 'encore' });
  assert.equal(deux.status, 409); assert.equal(tr(deux.body.error.message, 'en'), 'You’ve already answered for this session.');
  assert.equal((await P.gm.post(F(P.cid), { sessionId: S.id, bothered: 'Rien.' })).status, 201);
  // rien n'en est montré à la table : la sécurité ne change pas, aucune notification aux membres
  assert.ok(!JSON.stringify((await P.remy.get(`${B}/safety`)).body).includes('téléphone'));
});

test('un absent ne répond pas ; une session ouverte n’est pas proposée', async () => {
  const s2 = (await P.gm.post(`${B}/sessions`, { title: 'Soirée sans Rémy', present: [P.gm.user.id] })).body;
  assert.equal((await P.remy.post(F(P.cid), { sessionId: s2.id, helped: 'x' })).status, 404, 'session en cours : introuvable');
  await P.gm.post(`${B}/sessions/${s2.id}/end`, {});
  assert.equal((await P.remy.get(F(P.cid))).body.ask, null, 'Rémy n’était pas à la dernière session');
  const r = await P.remy.post(F(P.cid), { sessionId: s2.id, helped: 'x' });
  assert.equal(r.status, 403); assert.equal(tr(r.body.error.message, 'en'), 'You weren’t at this session.');
  // la précédente reste ouverte à la réponse (7 jours)
  assert.equal((await P.remy.post(F(P.cid), { sessionId: S.id, helped: 'Le résumé.' })).status, 201);
});

test('« Signaler un souci » : erreurs du navigateur jointes par le serveur, écran sans identifiant, avis aux administrateurs ; 5 par heure', async () => {
  await P.remy.post('/api/client-errors', { message: 'TypeError: carte is undefined', place: '#/c/AbCdEf1234567890xyz/carte', version: 'b1' });
  const before = srv.ctx.db.prepare("SELECT COUNT(*) n FROM notifications WHERE kind = 'app_feedback'").get().n;
  const r = await P.remy.post('/api/app-feedback/report', { text: 'La carte reste blanche quand je l’ouvre.', place: '#/c/AbCdEf1234567890xyz/carte?x=1', version: 'b1', campaignId: P.cid });
  assert.equal(r.status, 201, r.text);
  assert.equal(r.body.errors, 1, 'l’erreur de ce compte, des 30 dernières minutes');
  const row = srv.ctx.db.prepare('SELECT * FROM app_feedback WHERE id = ?').get(r.body.id);
  assert.equal(row.kind, 'report'); assert.equal(row.user_id, P.remy.user.id); assert.equal(row.campaign_id, P.cid);
  assert.equal(row.place, '#/c/:id/carte', 'écran sans identifiant ni paramètre');
  assert.match(row.version, /· b1$/);
  assert.match(JSON.parse(row.errors)[0].message, /carte is undefined/);
  // avis à l'administrateur complet (Noah), pas aux autres
  const notes = srv.ctx.db.prepare("SELECT user_id, payload FROM notifications WHERE kind = 'app_feedback'").all().slice(before);
  assert.deepEqual(notes.map((n) => n.user_id), [P.gm.user.id]);
  assert.match(notes[0].payload, /carte reste blanche/);
  assert.equal(topicOf('app_feedback'), 'compte', 'sujet « compte » : ne se coupe pas');
  assert.equal(render('app_feedback', { by: 'Rémy', text: 'La carte…' }, 'fr').title, 'Souci signalé par Rémy');
  assert.equal(render('app_feedback', { by: 'Rémy', text: 'La carte…' }, 'en').title, 'Problem reported by Rémy');
  // une campagne dont on n'est pas membre n'est pas notée ; les erreurs d'un autre compte non plus
  const solo = await srv.userClient('solitaire');
  const r2 = await solo.post('/api/app-feedback/report', { text: 'Je ne trouve pas mes campagnes.', campaignId: P.cid });
  assert.equal(r2.status, 201); assert.equal(r2.body.errors, 0);
  assert.equal(srv.ctx.db.prepare('SELECT campaign_id FROM app_feedback WHERE id = ?').get(r2.body.id).campaign_id, null);
  // validations et plafond
  assert.equal((await solo.post('/api/app-feedback/report', { text: '  ' })).status, 400);
  assert.equal((await solo.post('/api/app-feedback/report', { text: 'x'.repeat(1001) })).status, 400);
  for (let i = 0; i < 4; i++) assert.equal((await solo.post('/api/app-feedback/report', { text: `souci ${i}` })).status, 201);
  const trop = await solo.post('/api/app-feedback/report', { text: 'un de trop' });
  assert.equal(trop.status, 429);
  assert.equal(tr(trop.body.error.message, 'en'), 'You’ve already reported several problems this hour: try again a little later.');
  assert.equal((await srv.client().post('/api/app-feedback/report', { text: 'anonyme' })).status, 401);
});

test('lecture : administrateur complet seulement (ni MJ, ni joueur, ni délégué « surveillance ») ; lu, tout lu, supprimer', async () => {
  const co = await srv.userClient('cosurv');
  assert.equal((await P.gm.post(`/api/admin/roles/${co.user.id}`, { confirm: true, portees: ['surveillance'] })).status, 200);
  for (const c of [P.julien, P.guest, co]) assert.equal((await c.get('/api/admin/app-feedback')).status, 403);
  const l = (await P.gm.get('/api/admin/app-feedback')).body;
  assert.ok(l.items.length >= 9);
  const s = l.items.find((x) => x.kind === 'session' && x.helped?.startsWith('La fiche en jeu'));
  assert.match(s.userName, /^julien$/i); assert.equal(s.campaignName, 'Mages de Toulouse'); assert.equal(s.sessionTitle, 'Soirée des retours');
  const rep = l.items.find((x) => x.kind === 'report' && x.body?.startsWith('La carte reste blanche'));
  assert.equal(rep.errors.length, 1); assert.equal(rep.place, '#/c/:id/carte');
  assert.equal(l.unseen, l.items.length);
  // lu, tout lu
  assert.equal((await co.post('/api/admin/app-feedback/seen', { ids: [s.id] })).status, 403);
  assert.equal((await P.gm.post('/api/admin/app-feedback/seen', { ids: [s.id] })).body.n, 1);
  assert.equal((await P.gm.get('/api/admin/app-feedback')).body.unseen, l.items.length - 1);
  assert.equal((await P.gm.post('/api/admin/app-feedback/seen', { ids: 'all' })).body.n, l.items.length - 1);
  // supprimer
  assert.equal((await P.julien.post(`/api/admin/app-feedback/${rep.id}/remove`, {})).status, 403);
  assert.equal((await P.gm.post(`/api/admin/app-feedback/${rep.id}/remove`, {})).status, 200);
  const r404 = await P.gm.post(`/api/admin/app-feedback/${rep.id}/remove`, {});
  assert.equal(r404.status, 404); assert.equal(tr(r404.body.error.message, 'en'), 'Feedback not found.');
});

test('un compte supprimé emporte ses retours ; ceux de plus d’un an partent', async () => {
  const p = await srv.userClient('partant3');
  assert.equal((await p.post('/api/app-feedback/report', { text: 'Avant de partir.' })).status, 201);
  const ex = (await p.get('/api/me/export')).body;
  assert.deepEqual(ex.appFeedback.map((x) => [x.kind, x.body]), [['report', 'Avant de partir.']], 'dans « Tes données »');
  assert.equal((await p.post('/api/me/delete', { password: 'motdepasse-solide', confirmText: 'partant3' })).status, 200);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM app_feedback WHERE user_id = ?').get(p.user.id).n, 0);
  const vieux = new Date(Date.now() - 400 * 864e5).toISOString();
  srv.ctx.db.prepare("INSERT INTO app_feedback (id, kind, user_id, body, created_at) VALUES ('vieuxretour1', 'report', ?, 'ancien', ?)").run(P.julien.user.id, vieux);
  assert.equal((await P.julien.post('/api/app-feedback/report', { text: 'Un nouveau.' })).status, 201);
  assert.equal(srv.ctx.db.prepare("SELECT COUNT(*) n FROM app_feedback WHERE id = 'vieuxretour1'").get().n, 0);
});

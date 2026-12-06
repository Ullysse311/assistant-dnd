// 2.3 (lot « Soirée de jeu », M4) : outils de sécurité à la table. Lignes et voiles privés (synthèse sans nom), carte X
// anonyme (avis au MJ, pause sans auteur, aucune trace en base), bilan de fin de séance anonyme (une réponse par
// présent, totaux à partir de deux réponses, rien qui relie une réponse à son auteur).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { URGENT } from '../../server/services/notifications.js';
import * as safety from '../../server/services/safety.js';
import { tr } from '../../server/lib/i18n.js';

let srv, P, B;
before(async () => { srv = await startServer(); P = await party(srv); B = `/api/campaigns/${P.cid}`; });
after(async () => { await srv.close(); });

test('lignes et voiles : chacun relit les siens ; la table (MJ compris) ne lit qu’une synthèse sans nom ; invité exclu', async () => {
  const a = await P.julien.put(`${B}/safety`, { lines: ['#spiders', 'Noyade'], veils: ['#torture'] });
  assert.equal(a.status, 200, a.text);
  assert.deepEqual(a.body.mine, { lines: ['#spiders', 'Noyade'], veils: ['#torture'] });
  await P.remy.put(`${B}/safety`, { lines: ['#spiders'], veils: ['noyade'] });
  const gm = (await P.gm.get(`${B}/safety`)).body;
  assert.deepEqual(gm.mine, { lines: [], veils: [] }, 'le MJ ne voit pas les listes des joueurs');
  assert.deepEqual(gm.table.lines, [{ text: '#spiders', n: 2 }, { text: 'Noyade', n: 2 }]);
  assert.deepEqual(gm.table.veils, [{ text: '#torture', n: 1 }]);
  assert.equal(gm.table.members, 2);
  const raw = JSON.stringify(gm);
  for (const u of [P.julien.user, P.remy.user]) assert.ok(!raw.includes(u.id) && !raw.includes(u.username), 'aucun compte dans la vue du MJ');
  const remy = (await P.remy.get(`${B}/safety`)).body;
  assert.deepEqual(remy.mine, { lines: ['#spiders'], veils: ['noyade'] });
  assert.deepEqual(remy.table, gm.table, 'les joueurs lisent la même synthèse');
  // validations
  assert.equal((await P.julien.put(`${B}/safety`, { lines: 'araignées' })).status, 400);
  assert.equal((await P.julien.put(`${B}/safety`, { lines: ['x'.repeat(81)] })).status, 400);
  const many = await P.julien.put(`${B}/safety`, { lines: Array.from({ length: 21 }, (_, i) => `s${i}`) });
  assert.equal(many.status, 400);
  assert.equal(tr(many.body.error.message, 'en'), 'At most 20 topics of 80 characters per list.');
  // l'invité : rien à écrire, pas de liste à lui
  assert.equal((await P.guest.put(`${B}/safety`, { lines: ['x'] })).status, 403);
  const g = (await P.guest.get(`${B}/safety`)).body;
  assert.equal(g.mine, null); assert.equal(g.x, undefined); assert.equal(g.feedback, undefined);
  // vider ses deux listes efface sa ligne en base
  await P.remy.put(`${B}/safety`, { lines: [], veils: [] });
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM safety_limits WHERE user_id = ?').get(P.remy.user.id).n, 0);
  assert.equal((await P.gm.get(`${B}/safety`)).body.table.members, 1);
});

test('un membre qui quitte la campagne emporte ses lignes et voiles', async () => {
  const inv = (await P.gm.post(`${B}/invites`, { role: 'player' })).body;
  const cl = srv.client();
  await cl.post(`/api/invites/${inv.token}/accept`, { username: 'partant2', password: 'motdepasse-solide', displayName: 'Partant' });
  const me = (await cl.get('/api/me')).body;
  await cl.put(`${B}/safety`, { lines: ['Rats'] });
  assert.ok((await P.gm.get(`${B}/safety`)).body.table.lines.some((x) => x.text === 'Rats'));
  assert.equal((await P.gm.del(`${B}/members/${me.user?.id || me.id}`)).status, 200);
  assert.ok(!(await P.gm.get(`${B}/safety`)).body.table.lines.some((x) => x.text === 'Rats'));
});

test('carte X : le MJ est prévenu sans savoir qui ; pause sans auteur ; aucune trace en base ; anti-rebond', async () => {
  safety._reset();
  assert.ok(URGENT.includes('safety_x'), 'avis urgent : il passe même en plein jeu');
  const s = (await P.gm.post(`${B}/sessions`, { title: 'Séance sûre', present: [P.gm.user.id] })).body;
  await P.julien.post(`${B}/sessions/${s.id}/join`, {});
  await P.remy.post(`${B}/sessions/${s.id}/join`, {});
  const got = [];
  const offGm = srv.ctx.hub.add({ campaignId: P.cid, userId: P.gm.user.id, role: 'gm' }, { write: (d) => got.push(['gm', d]), end() {} });
  const offRemy = srv.ctx.hub.add({ campaignId: P.cid, userId: P.remy.user.id, role: 'player' }, { write: (d) => got.push(['remy', d]), end() {} });
  const idemBefore = srv.ctx.db.prepare('SELECT COUNT(*) n FROM idempotency').get().n;
  try {
    const r = await P.julien.post(`${B}/safety/x`, { pause: true }, { 'idempotency-key': 'k-xcard-1' });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.body, { ok: true, paused: true });
    const toGm = got.filter(([w, d]) => w === 'gm' && d.includes('"safety_x"'));
    assert.equal(toGm.length, 1, 'un avis au MJ');
    assert.ok(!toGm[0][1].includes(P.julien.user.id) && !toGm[0][1].toLowerCase().includes('julien'), 'l’avis ne dit pas qui');
    assert.ok(!got.some(([w, d]) => w === 'remy' && d.includes('safety_x')), 'les joueurs ne reçoivent pas la carte X');
    assert.ok(got.some(([w, d]) => w === 'remy' && d.includes('"pause"')), 'mais ils voient la pause');
  } finally { offGm(); offRemy(); }
  // la pause est posée sans auteur
  const live = (await P.gm.get(`${B}/sessions/live`)).body.items[0];
  assert.equal(live.data.pause.by, null); assert.equal(live.data.pause.x, true);
  // aucune trace : ni rejeu (Idempotency-Key ignorée), ni journal, ni notification gardée
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM idempotency').get().n, idemBefore, 'pas de rejeu gardé');
  assert.equal(srv.ctx.db.prepare("SELECT COUNT(*) n FROM notifications WHERE kind = 'safety_x'").get().n, 0);
  const d = JSON.parse(srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(s.id).data);
  assert.ok(!JSON.stringify(d.pause).includes(P.julien.user.id), 'la pause ne garde pas le compte');
  // le MJ voit la carte X jusqu'à « Vu » ; les joueurs non
  const gmView = (await P.gm.get(`${B}/safety`)).body;
  assert.equal(gmView.x.n, 1);
  assert.equal((await P.remy.get(`${B}/safety`)).body.x, undefined);
  // anti-rebond : une seconde carte du même joueur dans les 20 s est refusée (le MJ est déjà prévenu)
  const again = await P.julien.post(`${B}/safety/x`, {});
  assert.equal(again.status, 429);
  // un autre joueur : le compteur monte ; la soirée était déjà en pause
  const r2 = await P.remy.post(`${B}/safety/x`, { pause: true });
  assert.equal(r2.body.paused, true);
  assert.equal((await P.gm.get(`${B}/safety`)).body.x.n, 2);
  // « Vu » : MJ seulement
  assert.equal((await P.julien.post(`${B}/safety/x/seen`, {})).status, 403);
  assert.equal((await P.gm.post(`${B}/safety/x/seen`, {})).status, 200);
  assert.equal((await P.gm.get(`${B}/safety`)).body.x, null);
  // le MJ reprend comme d'habitude
  const res = (await P.gm.post(`${B}/sessions/${s.id}/pause`, { on: false })).body;
  assert.equal(res.data.pause, null);
  // l'invité ne touche pas la carte X
  assert.equal((await P.guest.post(`${B}/safety/x`, {})).status, 403);
  await P.gm.post(`${B}/sessions/${s.id}/end`, {});
});

test('bilan de fin de séance : présents seulement, une fois, anonyme, totaux à partir de deux réponses', async () => {
  const s = (await P.gm.post(`${B}/sessions`, { title: 'Séance bilan', present: [P.gm.user.id] })).body;
  await P.julien.post(`${B}/sessions/${s.id}/join`, {});
  await P.remy.post(`${B}/sessions/${s.id}/join`, {});
  // pas de bilan tant que la séance n'est pas terminée (la précédente, sans réponse, peut encore être proposée)
  assert.notEqual((await P.julien.get(`${B}/safety`)).body.ask?.sessionId, s.id);
  await P.gm.post(`${B}/sessions/${s.id}/end`, {});
  const ask = (await P.julien.get(`${B}/safety`)).body.ask;
  assert.equal(ask.sessionId, s.id);
  assert.equal((await P.gm.get(`${B}/safety`)).body.ask, null, 'pas de bilan à remplir pour le MJ');
  // validations
  assert.equal((await P.julien.post(`${B}/safety/feedback`, { sessionId: s.id, mood: 'super' })).status, 400);
  assert.equal((await P.julien.post(`${B}/safety/feedback`, { sessionId: 'inconnue', mood: 'good' })).status, 404);
  assert.equal((await P.guest.post(`${B}/safety/feedback`, { sessionId: s.id, mood: 'good' })).status, 403);
  // première réponse : le MJ ne voit encore ni le total par réponse ni les mots
  const idemBefore = srv.ctx.db.prepare('SELECT COUNT(*) n FROM idempotency').get().n;
  const a = await P.julien.post(`${B}/safety/feedback`, { sessionId: s.id, mood: 'uneasy', note: 'La scène de la crypte était trop longue.' }, { 'idempotency-key': 'k-fb-1' });
  assert.equal(a.status, 200, a.text);
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM idempotency').get().n, idemBefore, 'pas de rejeu gardé');
  assert.equal((await P.julien.post(`${B}/safety/feedback`, { sessionId: s.id, mood: 'good' })).status, 409, 'une seule réponse');
  assert.equal((await P.julien.get(`${B}/safety`)).body.ask, null, 'plus de bilan proposé');
  let fb = (await P.gm.get(`${B}/safety`)).body.feedback.find((x) => x.sessionId === s.id);
  assert.equal(fb.total, 1); assert.equal(fb.counts, null); assert.deepEqual(fb.notes, []);
  // deuxième réponse : totaux et mots, triés
  await P.remy.post(`${B}/safety/feedback`, { sessionId: s.id, mood: 'good', note: 'Bravo pour le dragon !' });
  fb = (await P.gm.get(`${B}/safety`)).body.feedback.find((x) => x.sessionId === s.id);
  assert.deepEqual(fb.counts, { good: 1, mixed: 0, uneasy: 1 });
  assert.deepEqual(fb.notes, ['Bravo pour le dragon !', 'La scène de la crypte était trop longue.']);
  // rien ne relie une réponse à son auteur : réponses sans compte, date du jour seulement ; votants à part
  const cols = srv.ctx.db.prepare('PRAGMA table_info(safety_feedback)').all().map((c) => c.name);
  assert.deepEqual(cols.sort(), ['campaign_id', 'created_on', 'id', 'mood', 'note', 'session_id']);
  const rows = srv.ctx.db.prepare('SELECT * FROM safety_feedback WHERE session_id = ?').all(s.id);
  for (const r of rows) { assert.match(r.created_on, /^\d{4}-\d{2}-\d{2}$/); assert.ok(!JSON.stringify(r).includes(P.julien.user.id)); }
  assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM safety_voters WHERE session_id = ?').get(s.id).n, 2);
  // un joueur absent ne répond pas
  const s2 = (await P.gm.post(`${B}/sessions`, { title: 'Sans Rémy', present: [P.gm.user.id] })).body;
  await P.julien.post(`${B}/sessions/${s2.id}/join`, {});
  await P.gm.post(`${B}/sessions/${s2.id}/end`, {});
  assert.equal((await P.remy.get(`${B}/safety`)).body.ask, null, 'absent : rien à remplir');
  assert.equal((await P.remy.post(`${B}/safety/feedback`, { sessionId: s2.id, mood: 'good' })).status, 403);
  assert.equal((await P.julien.get(`${B}/safety`)).body.ask.sessionId, s2.id);
});

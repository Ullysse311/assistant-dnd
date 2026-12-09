// 3.2 (lot 9, JO10) : sondage entre deux soirées. Posé sans soirée en cours avec une date de fin (10 minutes à 30 jours),
// au plus BETWEEN.maxOpen ouverts par campagne, annoncé dans les notifications (ouverture, puis résultat sans nom),
// montré sur l'accueil (GET …/polls?scope=between), fermé par la tâche durable « sondage.fermer » à la date choisie ;
// vote secret respecté (aucun nom, même pour le MJ) ; l'invité ne pose ni ne vote ; outil du connecteur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { parseJson, toJson } from '../../server/db/index.js';
import { passer } from '../../server/lib/taches.js';
import { cleanEndsAt, betweenRecent, BETWEEN } from '../../shared/polls.js';

let srv, P, B, S;
const inH = (h) => new Date(Date.now() + h * 3600000).toISOString();
const notifs = (c) => c.get(`/api/notifications?campaign=${P.cid}`).then((r) => r.body.items || []);

before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  S = `${B}/polls`;
});
after(async () => { await srv.close(); });

test('logique pure : date de fin bornée (10 minutes à 30 jours), sondage récent', () => {
  const t0 = Date.parse('2026-12-01T12:00:00Z');
  assert.equal(cleanEndsAt('2026-12-01T12:05:00Z', t0).error, 'poll_ends');
  assert.equal(cleanEndsAt('2026-12-01T12:10:00Z', t0).endsAt, '2026-12-01T12:10:00.000Z');
  assert.equal(cleanEndsAt('2026-12-31T12:00:00Z', t0).endsAt, '2026-12-31T12:00:00.000Z');
  assert.equal(cleanEndsAt('2027-01-01T12:00:01Z', t0).error, 'poll_ends');
  for (const v of ['', 'demain', null, {}, [], '2026-02-30T99:00']) assert.equal(cleanEndsAt(v, t0).error, 'poll_ends', String(v));
  const closed = { endsAt: '2026-12-01T10:00:00Z', openedAt: '2026-11-30T10:00:00Z' };
  assert.equal(betweenRecent(closed, t0), true);
  assert.equal(betweenRecent(closed, t0 + BETWEEN.recentDays * 86400000), false);
});

let pid;
test('poser sans soirée : date de fin obligatoire, aucune soirée rattachée, invité refusé, notification aux membres', async () => {
  // sans date de fin et sans soirée : le contrat d'avant (409)
  assert.equal((await P.julien.post(S, { question: 'Où va-t-on ?', options: ['Le marais', 'La tour'] })).body.error.code, 'no_live_session');
  const bad = await P.julien.post(S, { question: 'Où va-t-on ?', options: ['Le marais', 'La tour'], endsAt: inH(0.05) });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'poll_ends');
  assert.equal((await P.guest.post(S, { question: 'Où va-t-on ?', options: ['Le marais', 'La tour'], endsAt: inH(48) })).status, 403);
  const r = await P.julien.post(S, { question: 'Où va-t-on la prochaine fois ?', options: ['Le marais', 'La tour', 'La forêt'], endsAt: inH(48) });
  assert.equal(r.status, 201, r.text);
  pid = r.body.id;
  assert.equal(r.body.between, true);
  assert.equal(r.body.sessionId, null);
  assert.equal(r.body.open, true);
  assert.equal(r.body.secret, true);
  assert.equal(r.body.duration, null);
  const task = srv.ctx.db.prepare('SELECT * FROM tasks WHERE cle = ?').get(`sondage:${pid}`);
  assert.equal(task.kind, 'sondage.fermer');
  assert.equal(Date.parse(task.run_at), Date.parse(r.body.endsAt) + 250);
  // notification d'ouverture : au MJ et à l'autre joueur, ni à l'auteur ni à l'invité
  const n = (await notifs(P.remy)).find((x) => x.kind === 'poll');
  assert.ok(n, 'notification au joueur');
  assert.equal(n.payload.action, 'opened');
  assert.equal(n.payload.entryId, pid);
  assert.ok((await notifs(P.gm)).some((x) => x.kind === 'poll'));
  assert.equal((await notifs(P.julien)).some((x) => x.kind === 'poll'), false);
  assert.equal((await notifs(P.guest)).some((x) => x.kind === 'poll'), false);
  // accueil : visible de tous les membres, invité compris (sans geste)
  const home = await P.guest.get(`${S}?scope=between`);
  assert.equal(home.status, 200);
  assert.deepEqual(home.body.items.map((p) => p.id), [pid]);
  assert.equal(home.body.items[0].canVote, false);
  // pas dans le sondage du moment (aucune soirée)
  assert.equal((await P.julien.get(`${S}/current`)).body.poll, null);
});

test('voter : secret pour tous (MJ compris), l’invité ne vote pas ; limite des sondages ouverts', async () => {
  assert.equal((await P.remy.post(`${S}/${pid}/vote`, { choice: 2 })).status, 200);
  assert.equal((await P.gm.post(`${S}/${pid}/vote`, { choice: 2 })).status, 200);
  assert.equal((await P.julien.post(`${S}/${pid}/vote`, { choice: 1 })).status, 200);
  assert.equal((await P.guest.post(`${S}/${pid}/vote`, { choice: 1 })).status, 403);
  const gm = (await P.gm.get(`${S}?scope=between`)).body.items[0];
  assert.equal(gm.total, 3);
  assert.equal(gm.mine, 2);
  assert.ok(gm.options.every((o) => !('voters' in o)), 'aucun nom pour un vote secret, même au MJ');
  assert.doesNotMatch(JSON.stringify(gm), /remy/i, "aucun nom de votant (seul l’auteur est nommé)");
  // au plus BETWEEN.maxOpen ouverts à la fois
  const extra = [];
  for (let i = 1; i < BETWEEN.maxOpen; i++) extra.push((await P.remy.post(S, { question: `Question ${i} ?`, options: ['Oui', 'Non'], endsAt: inH(24 + i) })).body.id);
  const over = await P.remy.post(S, { question: 'Une de trop ?', options: ['Oui', 'Non'], endsAt: inH(30) });
  assert.equal(over.status, 409);
  assert.equal(over.body.error.code, 'poll_limit');
  for (const id of extra) assert.equal((await P.remy.del(`${S}/${id}`)).status, 200);
});

test('fermeture à la date par la tâche durable : résultat dans les notifications, sans nom ; reste 3 jours sur l’accueil', async () => {
  const back = (iso, s) => (iso ? new Date(Date.parse(iso) - s * 1000).toISOString() : iso);
  const row = srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(pid);
  const d = parseJson(row.data);
  const s = 49 * 3600;
  srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(toJson({ ...d, openedAt: back(d.openedAt, s), endsAt: back(d.endsAt, s) }), pid);
  srv.ctx.db.prepare("UPDATE tasks SET run_at = ? WHERE cle = ? AND status = 'pending'").run(new Date(Date.now() - 1000).toISOString(), `sondage:${pid}`);
  const out = await passer(srv.ctx);
  assert.ok(out.faites >= 1, JSON.stringify(out));
  const after = parseJson(srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(pid).data);
  assert.ok(after.closedAt, 'fermé par la tâche');
  const n = (await notifs(P.julien)).find((x) => x.kind === 'poll' && x.payload.action === 'closed');
  assert.ok(n, 'résultat annoncé (à l’auteur aussi)');
  assert.deepEqual(n.payload.winners, ['La tour']);
  assert.equal(n.payload.total, 3);
  assert.doesNotMatch(JSON.stringify(n.payload), /remy|noah/i);
  assert.equal((await notifs(P.guest)).some((x) => x.kind === 'poll'), false);
  // une seule annonce de résultat, même relu plusieurs fois
  await P.julien.get(`${S}/${pid}`);
  await P.julien.get(`${S}?scope=between`);
  assert.equal((await notifs(P.remy)).filter((x) => x.kind === 'poll' && x.payload.action === 'closed').length, 1);
  const home = (await P.julien.get(`${S}?scope=between`)).body.items;
  assert.equal(home[0].id, pid);
  assert.equal(home[0].open, false);
  assert.equal((await P.julien.post(`${S}/${pid}/vote`, { choice: 1 })).body.error.code, 'poll_closed');
  // texte de notification dans les deux langues
  const { render } = await import('../../server/services/notifications.js');
  assert.match(render('poll', n.payload, 'fr').body, /La tour/);
  assert.match(render('poll', n.payload, 'en').body, /wins/);
});

test('fermer avant la date (auteur ou MJ) : résultat annoncé une fois ; un autre joueur ne ferme pas', async () => {
  const r = await P.julien.post(S, { question: 'Taverne ou camp ?', options: ['Taverne', 'Camp'], endsAt: inH(5), secret: false });
  assert.equal(r.status, 201);
  assert.equal((await P.remy.post(`${S}/${r.body.id}/close`, {})).status, 403);
  await P.remy.post(`${S}/${r.body.id}/vote`, { choice: 1 });
  const c = await P.gm.post(`${S}/${r.body.id}/close`, {});
  assert.equal(c.status, 200);
  assert.equal(c.body.open, false);
  assert.deepEqual(c.body.options[0].voters, ['remy'], 'à main levée : les noms par réponse');
  const closed = (await notifs(P.julien)).filter((x) => x.kind === 'poll' && x.payload.action === 'closed' && x.payload.entryId === r.body.id);
  assert.equal(closed.length, 1);
  assert.equal(srv.ctx.db.prepare("SELECT status FROM tasks WHERE cle = ? ORDER BY created_at DESC LIMIT 1").get(`sondage:${r.body.id}`).status, 'cancelled');
});

test('connecteur : ask_poll avec ends_at, get_poll montre les sondages entre deux soirées, vote_poll vise le seul ouvert', async () => {
  const { connectAs, mcpClient, textOf } = await import('./mcp-helpers.js');
  const M = {};
  for (const u of ['remy', 'julien', 'invite']) M[u] = await mcpClient(srv.base, (await connectAs(srv, u)).tokens.access_token);
  try {
    const call = (who, name, args = {}) => M[who].callTool({ name, arguments: args });
    const a = await call('remy', 'ask_poll', { question: 'Prochaine date ?', options: ['Vendredi', 'Samedi'], ends_at: inH(20) });
    assert.ok(!a.isError, textOf(a));
    assert.equal(a.structuredContent.poll.between, true);
    assert.ok((await call('invite', 'ask_poll', { question: 'Q ?', options: ['a', 'b'], ends_at: inH(20) })).isError);
    const g = await call('julien', 'get_poll', {});
    assert.match(textOf(g), /Prochaine date/);
    const v = await call('julien', 'vote_poll', { choice: 'Samedi' });
    assert.ok(!v.isError, textOf(v));
    assert.equal(v.structuredContent.poll.mine, 2);
    assert.ok((await call('invite', 'vote_poll', { choice: 1 })).isError);
    const c = await call('remy', 'close_poll', {});
    assert.ok(!c.isError, textOf(c));
    assert.equal(c.structuredContent.poll.open, false);
  } finally { for (const c of Object.values(M)) await c.close().catch(() => {}); }
});

// Tableau de bord de l'administrateur (2.8, lot 7, A12) : chiffres des comptes, de la place, des campagnes, tendances
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { createUser } from '../../server/services/users.js';
import { record } from '../../server/services/aiusage.js';

let srv, P, B;
const DAY = 86400000;
const iso = (daysAgo) => new Date(Date.now() - daysAgo * DAY).toISOString();
const day = (daysAgo) => iso(daysAgo).slice(0, 10);

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  // soirées : une le mois dernier (ou avant), une aujourd'hui, une à venir, une privée, une annulée
  const S = (data, visibility = 'group') => P.gm.post(`${B}/entries`, { type: 'session', title: 'Soirée', visibility, data });
  await S({ date: day(40) });
  await S({ date: day(0) });
  await S({ date: day(-10) });
  await S({ date: day(3) }, 'private');
  await S({ date: day(5), status: 'cancelled' });
  // une campagne sans rien : en sommeil
  const old = (await P.gm.post('/api/campaigns', { name: 'Campagne oubliée' })).body;
  srv.ctx.db.prepare('UPDATE campaigns SET created_at = ? WHERE id = ?').run(iso(200), old.id);
  // une campagne toute neuve n'est pas en sommeil
  await P.gm.post('/api/campaigns', { name: 'Campagne neuve' });
  record(srv.ctx, { campaignId: P.cid, userId: P.julien.user.id }, { source: 'server', model: 'claude-haiku-5-5', usage: { input_tokens: 1_000_000 } });
  // activité des comptes (après leurs dernières requêtes) : Julien actif, Rémy entre deux, l'invité dormant, Nina jamais
  const seen = (id, v) => srv.ctx.db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(v, id);
  seen(P.julien.user.id, iso(10));
  seen(P.remy.user.id, iso(60));
  seen(P.guest.user.id, iso(200));
  createUser(srv.ctx, { username: 'nina', displayName: 'Nina', password: 'motdepasse-solide' });
  const b = createUser(srv.ctx, { username: 'bloque', displayName: 'Bloqué', password: 'motdepasse-solide' });
  srv.ctx.db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(b.id);
});
after(async () => { await srv.close(); });

test('tableau de bord : réservé à l’administrateur, en lecture seule', async () => {
  assert.equal((await P.julien.get('/api/admin/dashboard')).status, 403);
  assert.equal((await srv.client().get('/api/admin/dashboard')).status, 401);
  assert.equal((await P.gm.post('/api/admin/dashboard', {})).status, 404);
});

test('comptes par activité, place, campagnes actives / en sommeil / archivées', async () => {
  const d = (await P.gm.get('/api/admin/dashboard')).body;
  assert.deepEqual(d.accounts, { total: 6, admins: 1, blocked: 1, deleted: 0, active: 2, quiet: 1, dormant: 1, never: 1 });
  assert.ok(d.storage.db > 0);
  assert.equal(typeof d.storage.uploads, 'number');
  assert.equal(typeof d.storage.backups, 'number');
  assert.deepEqual(d.campaigns, { total: 3, active: 2, asleep: 1, archived: 0 });
});

test('tendances : soirées tenues par mois (ni à venir, ni privées, ni annulées), coût estimé de l’IA par mois', async () => {
  const d = (await P.gm.get('/api/admin/dashboard')).body;
  assert.equal(d.trends.sessions.length, 12);
  const cur = d.trends.sessions.at(-1);
  assert.equal(cur.month, day(0).slice(0, 7));
  const total = d.trends.sessions.reduce((a, x) => a + x.n, 0);
  assert.equal(total, 2);
  assert.equal(cur.n, day(40).slice(0, 7) === cur.month ? 2 : 1);
  assert.equal(cur.pct, 100);
  // un million de jetons d'entrée de Haiku 5.5 : 0,10 $ estimé
  assert.equal(d.trends.aiCents.at(-1).n, 10);
  assert.equal(d.trends.aiCalls.at(-1).n, 1);
});

test('« Campagnes du serveur » : dernière soirée, dernière activité, en sommeil, IA du mois', async () => {
  const items = (await P.gm.get('/api/admin/campaigns')).body.items;
  const c = items.find((x) => x.id === P.cid);
  assert.equal(c.lastSessionDay, day(0));
  assert.equal(c.sessions, 2);
  assert.ok(c.lastActivityAt);
  assert.equal(c.asleep, false);
  assert.equal(c.ai.calls, 1);
  assert.equal(c.ai.cents, 10);
  const o = items.find((x) => x.name === 'Campagne oubliée');
  assert.equal(o.lastSessionDay, null);
  assert.equal(o.asleep, true);
  assert.equal(o.ai.calls, 0);
  assert.equal(items.find((x) => x.name === 'Campagne neuve').asleep, false);
});

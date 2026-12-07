// 2.2.1 (lot « Serveur serein ») : alertes automatiques aux administrateurs et journal des erreurs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, party } from './helpers.js';
import { runAlerts, REMIND_MS } from '../../server/services/alerts.js';
import { normalizePlace, cleanStack, record, trim, MAX_ROWS, clientLimiter } from '../../server/services/errorlog.js';
import { errorHandler } from '../../server/lib/http.js';
import { render } from '../../server/services/notifications.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

const alertsOf = async (c, q = '') => ((await c.get(`/api/notifications?limit=200${q}`)).body.items || []).filter((n) => n.kind === 'admin_alert');
const marker = (date) => fs.writeFileSync(path.join(srv.ctx.config.backupsDir, 'last-backup.json'), JSON.stringify({ date, type: 'quotidienne', archive: '/var/backups/grimoire/quotidienne/grimoire-x.tar.gz', offsite: null }));

test('migration 009 : seulement des tables et index nouveaux (IF NOT EXISTS)', () => {
  const sql = fs.readFileSync(new URL('../../server/db/migrations/009_surveillance.sql', import.meta.url), 'utf8').replace(/--.*$/gm, '');
  const statements = sql.split(';').map((s) => s.trim()).filter(Boolean);
  assert.ok(statements.length >= 3);
  for (const s of statements) assert.match(s, /^CREATE (TABLE|INDEX) IF NOT EXISTS /, s.slice(0, 60));
});

test('alertes : un point surveillé en défaut prévient les administrateurs, une fois, puis rappel à 24 h et « réglé »', async () => {
  fs.mkdirSync(srv.ctx.config.backupsDir, { recursive: true });
  fs.rmSync(path.join(srv.ctx.config.backupsDir, 'last-backup.json'), { force: true });
  const t0 = Date.now();
  const first = runAlerts(srv.ctx, { at: t0 });
  assert.ok(first.open.includes('backup'), 'aucune sauvegarde connue : point « backup » en défaut');
  assert.ok(first.sent.some((s) => s.check === 'backup' && s.action === 'raised'));
  let mine = await alertsOf(P.gm);
  const raised = mine.find((n) => n.payload.check === 'backup' && n.payload.action === 'raised');
  assert.ok(raised, 'l’administrateur a son alerte');
  assert.equal(raised.campaignId, null, 'hors campagne');
  assert.equal(raised.payload.level, 'warn');
  assert.match(raised.payload.label, /Sauvegardes/);
  assert.match(raised.payload.text, /sauvegarde/i);
  assert.ok(raised.payload.fix, 'avec la marche à suivre');
  // un joueur (non administrateur) ne reçoit rien
  assert.equal((await alertsOf(P.julien)).length, 0);
  // la cloche d'une campagne montre aussi les alertes hors campagne, et le compteur les compte
  const inCamp = await P.gm.get(`/api/notifications?campaign=${P.cid}&limit=50`);
  assert.ok(inCamp.body.items.some((n) => n.id === raised.id));
  assert.ok(inCamp.body.unread >= 1);

  // second passage dans l'heure : rien de nouveau
  const again = runAlerts(srv.ctx, { at: t0 + 3600e3 });
  assert.ok(!again.sent.some((s) => s.check === 'backup'));
  // 24 h plus tard, toujours en défaut : un rappel
  const later = runAlerts(srv.ctx, { at: t0 + REMIND_MS + 1000 });
  assert.ok(later.sent.some((s) => s.check === 'backup' && s.action === 'ongoing'));
  // une sauvegarde passe : « réglé », et l'état est vidé
  marker(new Date().toISOString());
  const fixed = runAlerts(srv.ctx, { at: t0 + REMIND_MS + 2000 });
  assert.ok(fixed.sent.some((s) => s.check === 'backup' && s.action === 'resolved'));
  assert.equal(srv.ctx.db.prepare("SELECT COUNT(*) n FROM alert_state WHERE check_id = 'backup'").get().n, 0);
  mine = await alertsOf(P.gm);
  const resolved = mine.find((n) => n.payload.check === 'backup' && n.payload.action === 'resolved');
  assert.ok(resolved);
  assert.equal(resolved.payload.fix, '');
  assert.match(render('admin_alert', resolved.payload, 'fr').title, /^Réglé : Sauvegardes/);
});

test('alertes : texte anglais pour un administrateur anglophone, et aggravation warn → error', async () => {
  assert.equal((await P.gm.patch('/api/me', { lang: 'en' })).status, 200);
  try {
    marker(new Date(Date.now() - 72 * 3600e3).toISOString()); // sauvegarde en retard
    const r = runAlerts(srv.ctx);
    assert.ok(r.sent.some((s) => s.check === 'backup' && s.action === 'raised'));
    const n = (await alertsOf(P.gm)).find((x) => x.payload.check === 'backup' && x.payload.action === 'raised' && /Backups/.test(x.payload.label));
    assert.ok(n, 'libellé anglais');
    assert.doesNotMatch(`${n.payload.text} ${n.payload.fix}`, /sauvegarde|Réglages/);
    assert.match(render('admin_alert', n.payload, 'en').title, /^Alert: Backups/);
    // aggravation simulée : l'état garde « warn », le point passe en « error » (base illisible, simulée par l'état)
    srv.ctx.db.prepare("INSERT OR REPLACE INTO alert_state (check_id, level, since, notified_at) VALUES ('backup', 'ok', ?, ?)").run(new Date().toISOString(), new Date().toISOString());
    const worse = runAlerts(srv.ctx);
    assert.ok(worse.sent.some((s) => s.check === 'backup' && s.action === 'worse'));
  } finally {
    await P.gm.patch('/api/me', { lang: 'fr' });
    marker(new Date().toISOString());
    runAlerts(srv.ctx);
  }
});

test('alertes : temps réel vers toutes les connexions de l’administrateur, quelle que soit la campagne ouverte', async () => {
  const got = [];
  const off = srv.ctx.hub.add({ campaignId: P.cid, userId: P.gm.user.id, role: 'gm' }, { write: (d) => got.push(d), end() {} });
  const offOther = srv.ctx.hub.add({ campaignId: P.cid, userId: P.julien.user.id, role: 'player' }, { write: (d) => got.push(`julien:${d}`), end() {} });
  try {
    assert.equal((await P.gm.post('/api/admin/alerts/test', {})).status, 200);
    const evt = got.find((d) => d.includes('"admin_alert"'));
    assert.ok(evt, 'événement reçu');
    assert.ok(!evt.startsWith('julien:'), 'seul le destinataire le reçoit');
    assert.ok(!got.some((d) => d.startsWith('julien:') && d.includes('admin_alert')));
    const n = (await alertsOf(P.gm)).find((x) => x.payload.action === 'test');
    assert.ok(n && n.payload.text);
  } finally { off(); offOther(); }
});

test('alertes : état et gestes réservés aux administrateurs', async () => {
  assert.equal((await P.julien.get('/api/admin/alerts')).status, 403);
  assert.equal((await P.julien.post('/api/admin/alerts/test', {})).status, 403);
  assert.equal((await P.julien.post('/api/admin/alerts/run', {})).status, 403);
  const r = await P.gm.get('/api/admin/alerts');
  assert.equal(r.status, 200);
  assert.equal(r.body.enabled, true);
  assert.equal(r.body.everyMin, 60);
  assert.ok(Array.isArray(r.body.items));
  const run = await P.gm.post('/api/admin/alerts/run', {});
  assert.equal(run.status, 200);
  assert.ok(run.body.lastRun);
});

test('journal des erreurs : endroits sans identifiant, piles sans adresse du site', () => {
  assert.equal(normalizePlace('/api/campaigns/Ab3kTz9QmWx2/entries/Xy9pQ2rT7uVw?x=1'), '/api/campaigns/:id/entries/:id');
  assert.equal(normalizePlace('#/c/Ab3kTz9QmWx2/wiki/Xy9pQ2rT7uVw?q=secret'), '#/c/:id/wiki/:id');
  assert.equal(normalizePlace('#/c/Ab3kTz9QmWx2/compendium/fireball'), '#/c/:id/compendium/fireball', 'les noms en minuscules restent');
  assert.equal(normalizePlace('/api/invites/' + 'a'.repeat(43) + '/accept'), '/api/invites/:id/accept', 'les jetons disparaissent');
  assert.equal(normalizePlace('GET /campaigns/:cid/entries/12'), 'GET /campaigns/:cid/entries/:n');
  assert.equal(cleanStack('TypeError: x\n    at f (https://grimoire.exemple.fr/dist/app.js:1:234)'), 'TypeError: x\n    at f (/dist/app.js:1:234)');
});

test('journal des erreurs : erreurs du navigateur, regroupées, lues et marquées vues par l’administrateur', async () => {
  // anti-CSRF et compte exigés
  assert.equal((await P.julien.post('/api/client-errors', { message: 'x' }, { 'x-grimoire': null })).status, 403);
  assert.equal((await srv.client().post('/api/client-errors', { message: 'x' })).status, 401);
  const body = { message: "TypeError: Cannot read properties of undefined (reading 'hp')", stack: 'TypeError: …\n    at sheet (https://exemple.fr/dist/app.js:1:999)', place: `#/c/${P.cid}/fiche/Ab3kTz9QmWx2`, version: '2.2.1' };
  const r1 = await P.julien.post('/api/client-errors', body);
  assert.equal(r1.status, 202);
  assert.equal(r1.body.kept, true);
  await P.remy.post('/api/client-errors', body);
  assert.equal((await P.julien.post('/api/client-errors', { message: '' })).body.kept, false, 'message vide ignoré');
  // lecture : administrateur seulement
  assert.equal((await P.julien.get('/api/admin/errors')).status, 403);
  const list = await P.gm.get('/api/admin/errors');
  assert.equal(list.status, 200);
  const e = list.body.items.find((x) => x.message.includes("reading 'hp'"));
  assert.ok(e);
  assert.equal(e.source, 'client');
  assert.equal(e.count, 2, 'même erreur, même endroit : regroupée');
  assert.equal(e.place, '#/c/:id/fiche/:id', 'aucun identifiant de campagne ni d’entrée');
  assert.ok(!JSON.stringify(e).includes(P.cid));
  assert.match(e.stack, /\/dist\/app\.js/);
  assert.doesNotMatch(e.stack, /exemple\.fr/);
  assert.equal(e.version, `${srv.ctx.version} · 2.2.1`, 'version du serveur et empreinte du client');
  assert.ok(e.userName, 'dernier compte touché');
  assert.ok(list.body.fresh >= 1);
  // bilan de santé : point « errors » à regarder, puis bon une fois tout vu
  let h = (await P.gm.get('/api/admin/health')).body.checks.find((c) => c.id === 'errors');
  assert.equal(h.level, 'warn');
  assert.ok(h.fix);
  assert.equal((await P.julien.post('/api/admin/errors/seen', { ids: 'all' })).status, 403);
  assert.equal((await P.gm.post('/api/admin/errors/seen', { ids: 'all' })).status, 200);
  h = (await P.gm.get('/api/admin/health')).body.checks.find((c) => c.id === 'errors');
  assert.equal(h.level, 'ok');
  // une nouvelle occurrence la fait revenir
  await P.julien.post('/api/client-errors', body);
  const again = (await P.gm.get('/api/admin/errors')).body.items.find((x) => x.id === e.id);
  assert.equal(again.seenAt, null);
  assert.equal(again.count, 3);
  await P.gm.post('/api/admin/errors/seen', { ids: [e.id] });
});

test('journal des erreurs : erreurs internes du serveur (500) enregistrées avec la route, sans identifiant', () => {
  const handler = errorHandler(srv.ctx);
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, set() { return this; } };
  const req = { method: 'GET', baseUrl: '', path: `/campaigns/${P.cid}/entries`, route: { path: '/campaigns/:cid/entries' }, user: { id: P.julien.user.id }, get: () => 'navigateur de test', originalUrl: `/api/campaigns/${P.cid}/entries` };
  handler(new Error('boum 42'), req, res, () => {});
  assert.equal(res.statusCode, 500);
  const row = srv.ctx.db.prepare("SELECT * FROM error_log WHERE message = 'boum 42'").get();
  assert.ok(row);
  assert.equal(row.source, 'server');
  assert.equal(row.place, 'GET /campaigns/:cid/entries');
  assert.ok(!String(row.stack).includes(srv.ctx.config.root), 'chemins du serveur raccourcis');
});

test('disque plein (2.13, QA10) : 507 disk_full traduit, sans pile ni ligne au journal des erreurs (la base n’a plus de place)', () => {
  const handler = errorHandler(srv.ctx);
  for (const [code, lang, motif] of [['SQLITE_FULL', 'fr', /disque du serveur est plein/], ['ENOSPC', 'en', /disk is full/]]) {
    const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; }, set() { return this; } };
    const req = { method: 'POST', baseUrl: '', path: `/campaigns/${P.cid}/entries`, route: { path: '/campaigns/:cid/entries' }, user: { id: P.julien.user.id, lang }, get: () => '', originalUrl: `/api/campaigns/${P.cid}/entries` };
    const avant = srv.ctx.db.prepare('SELECT COUNT(*) n FROM error_log').get().n;
    handler(Object.assign(new Error('database or disk is full'), { code }), req, res, () => {});
    assert.equal(res.statusCode, 507);
    assert.equal(res.body.error.code, 'disk_full');
    assert.match(res.body.error.message, motif);
    assert.equal(srv.ctx.db.prepare('SELECT COUNT(*) n FROM error_log').get().n, avant, 'rien d’écrit au journal');
  }
});

test('journal des erreurs : plafonds (par compte, taille du journal)', () => {
  const allow = clientLimiter();
  let ok = 0;
  for (let i = 0; i < 40; i++) if (allow('u1', 1000)) ok++;
  assert.equal(ok, 30, '30 signalements par compte et par 10 minutes');
  assert.equal(allow('u1', 1000 + 11 * 60_000), true, 'à nouveau après 10 minutes');
  for (let i = 0; i < MAX_ROWS + 20; i++) record(srv.ctx, { source: 'client', message: `erreur unique ${'x'.repeat(i % 7)} ${String.fromCharCode(97 + (i % 26))}${i}`, place: `/p${String.fromCharCode(97 + (i % 26))}` });
  trim(srv.ctx);
  assert.ok(srv.ctx.db.prepare('SELECT COUNT(*) n FROM error_log').get().n <= MAX_ROWS);
  srv.ctx.db.prepare('UPDATE error_log SET seen_at = ?').run(new Date().toISOString());
});

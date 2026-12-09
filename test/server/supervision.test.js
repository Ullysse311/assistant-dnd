// 3.2 (lot 8, chantier supervision-usage) : SV3 mesures et Prometheus local, alertes nouvelles ; SV10 limites ; AD1
// historique ; AD5 journal d'audit filtré et CSV ; AD6 santé des comptes ; AD9 mesures d'usage anonymes ; QA11 sonde ;
// QA4 (routes refusées hors rôle) ; QA5 (un canari d'une note privée ne sort jamais par le journal, les mesures ou la sonde).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, party } from './helpers.js';
import { histoNeuf, ajouter, percentile, fusionner, noterRequete, etiquette, serieJours, enregistrerJour, BORNES_MS } from '../../server/services/mesures.js';
import { genreRoute, verifierPlaceMembre, LIMITES } from '../../server/services/limites.js';
import { celluleCsv } from '../../server/services/journal-admin.js';
import { nettoyerLot, percentileTranches } from '../../server/services/usage.js';
import { drapeaux, texteRappel } from '../../server/services/comptes-sante.js';
import { jugerCertificat, verifierCertificat } from '../../server/services/certificat.js';
import { healthReport } from '../../server/services/health.js';
import { passerSonde } from '../../server/services/sonde.js';
import { newId, now } from '../../server/lib/ids.js';

const CANARI = 'CANARI-SUPERVISION-7f3a9c';
let srv, P;
before(async () => {
  srv = await startServer();
  P = await party(srv);
  srv.ctx.adresseLocale = srv.base;
  // QA5 : un texte unique dans une note privée de julien
  const r = await P.julien.post(`/api/campaigns/${P.cid}/entries`, { type: 'note', title: `Secret ${CANARI}`, body: `Ne doit jamais sortir : ${CANARI}`, visibility: 'private' });
  assert.equal(r.status, 201, r.text);
});
after(async () => { await srv.close(); });

// ------------------------------------------------------------------------------------------------ logique pure

test('SV3 : histogramme et percentiles (interpolés dans la tranche, jamais au-dessus du maximum)', () => {
  const h = histoNeuf();
  assert.equal(percentile(h, 0.5), null);
  for (let i = 0; i < 90; i++) ajouter(h, 8);
  for (let i = 0; i < 10; i++) ajouter(h, 700);
  assert.equal(h.n, 100);
  const p50 = percentile(h, 0.5);
  assert.ok(p50 > 5 && p50 <= 8, `p50 ${p50}`);
  const p95 = percentile(h, 0.95);
  assert.ok(p95 > 400 && p95 <= 700, `p95 ${p95}`);
  assert.equal(percentile(h, 1), 700);
  const g = fusionner(h, h);
  assert.equal(g.n, 200); assert.equal(g.b.length, BORNES_MS.length + 1);
  const lent = histoNeuf(); ajouter(lent, 20000);
  assert.equal(percentile(lent, 1), 20000);
  assert.ok(percentile(lent, 0.99) > 6400 && percentile(lent, 0.99) <= 20000);
});

test('SV3 : étiquettes Prometheus échappées ; série de 30 jours avec les jours manquants', () => {
  assert.equal(etiquette('a"b\\c\nd'), 'a\\"b\\\\c\\nd');
  const s = serieJours([{ day: '2026-12-08', requests: 10, errors: 1, p50_ms: 5, p95_ms: 40, live_max: 3, users_max: 2, sessions_max: 1, db_bytes: 100, disk_free: 5, disk_total: 10, mem_rss: 7 }], 30, '2026-12-09');
  assert.equal(s.length, 30);
  assert.equal(s.at(-1).day, '2026-12-09'); assert.equal(s.at(-1).requests, null);
  assert.equal(s.at(-2).requests, 10); assert.equal(s.at(-2).p95, 40);
  assert.equal(s[0].day, '2026-11-10');
});

test('SV10 : genre de chaque route', () => {
  assert.equal(genreRoute('GET', '/campaigns/x/entries'), 'lecture');
  assert.equal(genreRoute('POST', '/campaigns/x/dice'), 'ecriture');
  assert.equal(genreRoute('GET', '/campaigns/x/search'), 'recherche');
  assert.equal(genreRoute('POST', '/admin/campaigns/x/export'), 'export');
  assert.equal(genreRoute('POST', '/admin/backups/a.tar.gz/download'), 'export');
  assert.equal(genreRoute('GET', '/admin/audit/csv'), 'lecture');
  assert.equal(genreRoute('POST', '/usage'), 'usage');
  // une vraie soirée : un joueur agit au plus toutes les demi-secondes (120 par minute), rafales comprises
  assert.ok(LIMITES.ecriture >= 240 && LIMITES.lecture >= 1200);
});

test('AD5 : cellule CSV sûre (guillemets, séparateurs, formules neutralisées)', () => {
  assert.equal(celluleCsv('simple'), 'simple');
  assert.equal(celluleCsv('a,b'), '"a,b"');
  assert.equal(celluleCsv('a;b', ';'), '"a;b"');
  assert.equal(celluleCsv('il a dit "non"'), '"il a dit ""non"""');
  assert.equal(celluleCsv('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(celluleCsv('+1'), "'+1");
  assert.equal(celluleCsv('-2'), "'-2");
  assert.equal(celluleCsv('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(celluleCsv('ligne\nsuivante'), '"ligne\nsuivante"');
  assert.equal(celluleCsv(null), '');
  assert.equal(celluleCsv({ a: 1 }), '"{""a"":1}"');
});

test('AD9 : lot du navigateur nettoyé (forme d’un identifiant de vue, bornes) ; percentile des tranches', () => {
  const l = nettoyerLot({ v: '3.2.0 · abc123', screens: { wiki: 3, 'Note secrète': 1, 'c/abc/wiki': 2, settings: 0, fiche: 9999, ['x'.repeat(41)]: 1 }, loads: [{ k: 'boot', ms: 900 }, { k: 'autre', ms: 3 }, { k: 'view', ms: -4 }, { k: 'view', ms: 300000 }, { k: 'view', ms: 120 }] });
  assert.equal(l.version, '3.2.0 · abc123');
  assert.deepEqual(l.screens, [['wiki', 3], ['fiche', 500]]);
  assert.deepEqual(l.loads, [{ k: 'boot', ms: 900 }, { k: 'view', ms: 120 }]);
  assert.deepEqual(nettoyerLot(null), { version: '', screens: [], loads: [] });
  assert.equal(nettoyerLot({ v: '<script>' }).version, '');
  assert.equal(percentileTranches([0, 0, 10, 0, 0, 0, 0], 0.5), 1000);
  assert.equal(percentileTranches([], 0.5), null);
});

test('AD6 : drapeaux d’un compte et texte du rappel dans la langue du membre', () => {
  const t = Date.parse('2026-12-09T12:00:00Z');
  assert.deepEqual(drapeaux({ lastSeenAt: '2026-01-01T00:00:00Z', createdAt: '2025-01-01T00:00:00Z', mfa: false, emailVerified: false, oldSessions: 2 }, t), ['inactive', 'no2fa', 'unverified', 'oldSessions']);
  assert.deepEqual(drapeaux({ lastSeenAt: '2026-12-01T00:00:00Z', mfa: true, emailVerified: true }, t), []);
  // vu par le connecteur Claude seulement : pas inactif
  assert.deepEqual(drapeaux({ lastSeenAt: null, claudeAt: '2026-12-08T00:00:00Z', createdAt: '2025-01-01T00:00:00Z', mfa: true, emailVerified: true }, t), []);
  const en = texteRappel(['no2fa'], 'en', 'https://exemple.test', 'Sam');
  assert.match(en.text, /two-step sign-in/); assert.doesNotMatch(en.text + en.subject, /[éèàù]|Bonjour/);
  assert.match(texteRappel(['inactive'], 'fr', 'https://exemple.test').text, /Ton groupe est toujours là/);
});

test('SV3 : jugement du certificat (15 jours : à regarder ; 3 jours : à corriger)', () => {
  const t = Date.parse('2026-12-09T00:00:00Z');
  assert.equal(jugerCertificat(null, t), null);
  assert.equal(jugerCertificat({ validTo: '2027-02-01T00:00:00Z' }, t).level, 'ok');
  assert.equal(jugerCertificat({ validTo: '2026-12-20T00:00:00Z' }, t).level, 'warn');
  assert.equal(jugerCertificat({ validTo: '2026-12-11T00:00:00Z' }, t).level, 'error');
  assert.equal(jugerCertificat({ validTo: '2026-12-01T00:00:00Z' }, t).level, 'error');
});

// ------------------------------------------------------------------------------------------------ serveur

test('QA4 : chaque route de la supervision est refusée hors administration (joueur, invité, anonyme)', async () => {
  const routes = [
    ['get', '/api/admin/metrics'], ['get', '/api/admin/metrics/history'], ['get', '/api/admin/usage'], ['put', '/api/admin/usage/policy'],
    ['get', '/api/admin/audit/search'], ['get', '/api/admin/audit/csv'], ['put', '/api/admin/audit/retention'],
    ['get', '/api/admin/accounts/health'], ['post', '/api/admin/accounts/bulk'], ['get', '/api/admin/limits'], ['put', '/api/admin/limits'],
    ['get', '/api/admin/probe'], ['post', '/api/admin/probe/enable'], ['post', '/api/admin/probe/disable'], ['post', '/api/admin/probe/run'],
  ];
  const anon = srv.client();
  for (const [m, u] of routes) {
    for (const [who, c, want] of [['joueur', P.julien, 403], ['invité', P.guest, 403], ['anonyme', anon, 401]]) {
      const r = m === 'get' ? await c.get(u) : await c[m](u, { confirm: true, enabled: false, keepDays: 30, userStorageMb: 1, action: 'signout', ids: [P.gm.user.id] });
      assert.equal(r.status, want, `${who} ${m} ${u} → ${r.status}`);
    }
  }
  // Prometheus : pas en local (derrière un mandataire), ni anonyme ni joueur
  assert.equal((await anon.get('/api/metrics', { 'x-forwarded-for': '203.0.113.9' })).status, 401);
  assert.equal((await P.julien.get('/api/metrics', { 'x-forwarded-for': '203.0.113.9' })).status, 403);
});

test('SV3 : Prometheus en local, par un administrateur connecté ou par le jeton d’API d’un administrateur ; sans identifiant', async () => {
  const local = await srv.client().get('/api/metrics');
  assert.equal(local.status, 200);
  assert.match(local.headers.get('content-type'), /text\/plain; version=0\.0\.4/);
  assert.match(local.text, /# TYPE grimoire_http_request_duration_seconds histogram/);
  assert.match(local.text, /grimoire_http_request_duration_seconds_bucket\{route="GET \/campaigns\/:cid\/entries\/:id"|route="POST \/campaigns\/:cid\/entries"/);
  assert.match(local.text, /grimoire_sse_connections \d+/);
  assert.ok(!local.text.includes(P.cid), 'aucun identifiant de campagne dans les mesures');
  assert.ok(!local.text.includes(CANARI));
  const admin = await P.gm.get('/api/metrics', { 'x-forwarded-for': '203.0.113.9' });
  assert.equal(admin.status, 200);
  // jeton d'API personnel : celui d'un administrateur passe, celui d'un joueur non
  const tokAdmin = (await P.gm.post('/api/me/api-tokens', { name: 'Prometheus', scopes: ['read'], password: 'motdepasse-solide' })).body.token;
  const tokJoueur = (await P.julien.post('/api/me/api-tokens', { name: 'Script', scopes: ['read'], password: 'motdepasse-solide' })).body.token;
  const anon = srv.client();
  assert.equal((await anon.get('/api/metrics', { 'x-forwarded-for': '203.0.113.9', authorization: `Bearer ${tokAdmin}` })).status, 200);
  assert.equal((await anon.get('/api/metrics', { 'x-forwarded-for': '203.0.113.9', authorization: `Bearer ${tokJoueur}` })).status, 403);
  assert.equal((await anon.get('/api/metrics', { authorization: 'Bearer gdg_faux' })).status, 403);
});

test('AD1 : instantané du tableau de bord et historique (ligne du jour écrite par la tâche, percentiles justes)', async () => {
  const r = await P.gm.get('/api/admin/metrics');
  assert.equal(r.status, 200);
  assert.ok(r.body.http.n > 0 && r.body.http.p95 != null);
  assert.ok('connections' in r.body.live && 'sessions' in r.body.live);
  assert.ok(r.body.base.bytes > 0);
  assert.ok(Array.isArray(r.body.frequentes) && r.body.frequentes.every((x) => !x.route.includes(P.cid)));
  for (let i = 0; i < 5; i++) noterRequete(srv.ctx, 'GET /essai', 3000, 500);
  const jour = enregistrerJour(srv.ctx);
  assert.ok(jour.requests >= 5 && jour.errors >= 5);
  const deux = enregistrerJour(srv.ctx); // rien de neuf : rien ne double
  assert.equal(deux.requests, jour.requests);
  const h = await P.gm.get('/api/admin/metrics/history?days=30');
  assert.equal(h.status, 200);
  assert.equal(h.body.items.length, 30);
  assert.equal(h.body.items.at(-1).errors, jour.errors);
  assert.ok(h.body.items.at(-1).p95 > 0);
});

test('SV3 : alertes nouvelles du bilan (lenteur, certificat, sauvegarde de la nuit manquée) surveillées', async () => {
  const ctx = srv.ctx;
  for (let i = 0; i < 40; i++) noterRequete(ctx, 'GET /lent', 2500, 200);
  let rep = healthReport(ctx, { lang: 'fr' });
  const slow = rep.checks.find((c) => c.id === 'slow');
  assert.equal(slow.level, 'warn'); assert.match(slow.text, /Serveur lent/); assert.ok(slow.fix);
  // certificat : adresse publique en HTTPS, lecture simulée à 10 jours de l'échéance
  const base = ctx.config.baseUrl;
  ctx.config.baseUrl = 'https://grimoire.exemple.test';
  try {
    await verifierCertificat(ctx, { lire: async () => ({ validTo: new Date(Date.now() + 10 * 86400e3).toISOString(), issuer: 'Essai', subject: 'grimoire.exemple.test' }) });
    rep = healthReport(ctx, { lang: 'en' });
    const cert = rep.checks.find((c) => c.id === 'cert');
    assert.equal(cert.level, 'warn'); assert.match(cert.text, /expires on .* \(in (9|10) days\)/); assert.match(cert.fix, /Caddy/);
    await verifierCertificat(ctx, { lire: async () => { throw new Error('connexion refusée'); } });
    assert.equal(healthReport(ctx).checks.find((c) => c.id === 'cert').level, 'ok'); // lecture impossible : information, pas une alerte
  } finally { ctx.config.baseUrl = base; }
  // sauvegarde de la nuit manquée : repère de deploy/backup.sh vieux de 30 h
  fs.mkdirSync(ctx.config.backupsDir, { recursive: true });
  const marque = path.join(ctx.config.backupsDir, 'last-backup.json');
  fs.writeFileSync(marque, JSON.stringify({ date: new Date(Date.now() - 30 * 3600e3).toISOString(), archive: 'grimoire-essai.tar.gz', type: 'daily', offsite: null }));
  try {
    const m = healthReport(ctx).checks.find((c) => c.id === 'backup-missed');
    assert.equal(m?.level, 'warn'); assert.match(m.text, /Sauvegarde de la nuit manquée/);
  } finally { fs.rmSync(marque); }
  const { WATCHED } = await import('../../server/services/alerts.js');
  for (const id of ['slow', 'cert', 'backup-missed', 'probe']) assert.ok(WATCHED.includes(id), id);
  ctx.mesures.minutes.clear(); // la lenteur simulée ne doit pas gêner les tests suivants
});

test('SV10 : limite par compte et par genre de route (429 avec Retry-After), les autres comptes passent', async () => {
  const ctx = srv.ctx;
  ctx.config.limitesCompte = { ecriture: 3 };
  try {
    const roll = (c) => c.post(`/api/campaigns/${P.cid}/dice`, { expr: '1d20', label: 'Essai', visibility: 'group' });
    const st = [];
    for (let i = 0; i < 4; i++) st.push((await roll(P.remy)).status);
    // la fenêtre est d'une minute : si elle a tourné entre deux jets, le 4e peut passer ; on relance alors
    if (st[3] !== 429) for (let i = 0; i < 3; i++) st.push((await roll(P.remy)).status);
    assert.ok(st.includes(429), st.join(','));
    const refus = await roll(P.remy);
    assert.equal(refus.status, 429); assert.equal(refus.body.error.code, 'rate_limited'); assert.ok(Number(refus.headers.get('retry-after')) >= 1);
    // une lecture du même compte passe (autre genre), un autre compte écrit
    assert.equal((await P.remy.get(`/api/campaigns/${P.cid}/characters`)).status, 200);
    assert.equal((await roll(P.julien)).status, 201);
    // le rejeu d'une écriture (Idempotency-Key) ne contourne pas la limite
    assert.equal((await P.remy.post(`/api/campaigns/${P.cid}/dice`, { expr: '1d6', visibility: 'group' }, { 'idempotency-key': `k-${Date.now()}` })).status, 429);
    // bancs de la Forge seulement : limitesCompte = false coupe les limites par compte
    ctx.config.limitesCompte = false;
    assert.equal((await roll(P.remy)).status, 201);
  } finally { delete ctx.config.limitesCompte; ctx.limites.fenetres.clear(); }
});

test('SV10 : réponse bornée (413 response_too_large, notée au journal des erreurs)', async () => {
  const ctx = srv.ctx;
  ctx.config.maxReponseOctets = 200;
  try {
    const r = await P.julien.get('/api/me');
    assert.equal(r.status, 413); assert.equal(r.body.error.code, 'response_too_large');
  } finally { delete ctx.config.maxReponseOctets; }
  const e = ctx.db.prepare("SELECT message FROM error_log WHERE message LIKE 'Réponse trop grande%'").get();
  assert.ok(e);
  assert.equal((await P.julien.get('/api/me')).status, 200);
});

test('SV10 : lecture massive signalée à l’administrateur, sans bloquer le compte', async () => {
  const ctx = srv.ctx;
  ctx.config.lectureMassive = { pages: 6, requetes: 1000 };
  try {
    for (let i = 0; i < 8; i++) assert.equal((await P.remy.get(`/api/campaigns/${P.cid}/entries?limit=${i + 1}&page=${i}`)).status, 200);
    const pages = ['characters', 'entries', 'combats', 'dice', 'polls', 'members', 'sessions'];
    for (const p of pages) { const r = await P.remy.get(`/api/campaigns/${P.cid}/${p}`); assert.notEqual(r.status, 429, p); }
    const n = ctx.db.prepare("SELECT payload FROM notifications WHERE user_id = ? AND kind = 'admin_alert' AND payload LIKE '%mass-read%'").all(P.gm.user.id);
    assert.equal(n.length, 1, 'une seule alerte');
    assert.match(n[0].payload, /@remy/);
    assert.ok(!n[0].payload.includes(CANARI));
  } finally { delete ctx.config.lectureMassive; }
});

test('SV10 : place maximale par membre (réglage confirmé et journalisé, 413 au-delà)', async () => {
  const ctx = srv.ctx;
  assert.equal((await P.gm.put('/api/admin/limits', { userStorageMb: 1 })).status, 400); // sans confirmation
  const r = await P.gm.put('/api/admin/limits', { userStorageMb: 1, confirm: true });
  assert.equal(r.status, 200); assert.equal(r.body.userStorageMb, 1);
  ctx.db.prepare('INSERT INTO assets (id, campaign_id, owner_id, mime, size, sha256, name, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(newId(), P.cid, P.remy.user.id, 'image/png', 900 * 1024, 'x', 'a.png', 'private', now());
  assert.throws(() => verifierPlaceMembre(ctx, P.remy.user.id, 200 * 1024), (e) => e.status === 413 && e.code === 'quota_user_storage');
  verifierPlaceMembre(ctx, P.julien.user.id, 200 * 1024); // un autre membre a encore sa place
  assert.equal((await P.gm.put('/api/admin/limits', { userStorageMb: 0, confirm: true })).body.userStorageMb, null);
  verifierPlaceMembre(ctx, P.remy.user.id, 200 * 1024);
  const log = await P.gm.get('/api/admin/audit/search?action=limits_changed');
  assert.equal(log.body.items.length, 2);
});

test('AD5 : journal filtré (qui, quoi, quand, texte), export CSV échappé, conservation réglable ; jamais de contenu privé', async () => {
  const ctx = srv.ctx;
  const gm = P.gm;
  await gm.post(`/api/admin/users/${P.remy.user.id}/reset-link`, { confirm: true });
  const tous = (await gm.get('/api/admin/audit/search?limit=200')).body.items;
  assert.ok(tous.length >= 3);
  const parAction = (await gm.get('/api/admin/audit/search?action=user_reset_link')).body.items;
  assert.ok(parAction.length >= 1 && parAction.every((a) => a.action === 'user_reset_link'));
  const parPrefixe = (await gm.get('/api/admin/audit/search?action=user_')).body.items;
  assert.ok(parPrefixe.every((a) => a.action.startsWith('user_')));
  const parQui = (await gm.get('/api/admin/audit/search?who=remy')).body.items;
  assert.ok(parQui.length >= 1 && parQui.every((a) => a.targetUsername === 'remy' || a.actorUsername === 'remy' || JSON.stringify(a.detail).includes('remy')));
  const today = new Date().toISOString().slice(0, 10);
  assert.equal((await gm.get(`/api/admin/audit/search?from=${today}&to=${today}&limit=200`)).body.items.length, tous.length);
  assert.equal((await gm.get('/api/admin/audit/search?to=2000-01-01')).body.items.length, 0);
  assert.equal((await gm.get('/api/admin/audit/search?q=%25')).body.items.length, 0, 'le joker % est cherché tel quel');
  // CSV : BOM, en-tête, séparateur de la langue, formule neutralisée dans un nom recopié
  ctx.db.prepare('INSERT INTO admin_audit (actor_id, action, target_user_id, campaign_id, detail, created_at) VALUES (?, ?, NULL, NULL, ?, ?)').run(gm.user.id, 'campaign_created', JSON.stringify({ campaignName: '=CMD()' }), now());
  const csv = await gm.get('/api/admin/audit/csv?action=campaign_created');
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.match(csv.headers.get('content-disposition'), /attachment; filename="journal-administration-\d{4}-\d{2}-\d{2}\.csv"/);
  assert.ok(csv.text.replace(/^\ufeff/, '').startsWith('date;auteur;action;'), csv.text.slice(0, 40));
  const { auditCsv } = await import('../../server/services/journal-admin.js');
  assert.ok(auditCsv(ctx, {}, { lang: 'en' }).startsWith('\ufeffdate,by,action,'), 'BOM et en-tête anglais');
  assert.ok(csv.text.includes("\"{\"\"campaignName\"\":\"\"=CMD()\"\"}\"") || !csv.text.includes(';=CMD'), 'formule jamais en tête de cellule');
  assert.ok(!/(^|;)=/m.test(csv.text));
  for (const t of [JSON.stringify(tous), csv.text, (await gm.get('/api/admin/audit/csv')).text]) assert.ok(!t.includes(CANARI), 'canari dans le journal');
  // conservation : 30 jours ; une ligne vieille de 40 jours est oubliée, et l'oubli est noté (combien, pas lesquelles)
  ctx.db.prepare('INSERT INTO admin_audit (actor_id, action, created_at) VALUES (?, ?, ?)').run(gm.user.id, 'user_enabled', new Date(Date.now() - 40 * 86400e3).toISOString());
  assert.equal((await gm.put('/api/admin/audit/retention', { keepDays: 10, confirm: true })).status, 400);
  const k = await gm.put('/api/admin/audit/retention', { keepDays: 30, confirm: true });
  assert.equal(k.status, 200); assert.equal(k.body.keepDays, 30); assert.equal(k.body.purged, 1);
  const s = (await gm.get('/api/admin/audit/search?action=audit_')).body;
  assert.equal(s.keepDays, 30);
  assert.deepEqual(s.items.map((a) => a.action).sort(), ['audit_purged', 'audit_retention']);
  assert.equal((await gm.put('/api/admin/audit/retention', { keepDays: 0, confirm: true })).body.keepDays, null);
});

test('AD9 : mesures d’usage anonymes (aucun compte gardé), refus du membre, coupure par l’administrateur, erreurs par version', async () => {
  const ctx = srv.ctx;
  ctx.db.prepare('DELETE FROM usage_days').run();
  assert.equal((await P.julien.post('/api/usage', { v: '3.2.0', screens: { wiki: 2, settings: 1, [P.cid]: 4 }, loads: [{ k: 'boot', ms: 1200 }, { k: 'view', ms: 90 }] })).body.kept, true);
  assert.equal((await P.remy.post('/api/usage', { v: '3.2.0', screens: { wiki: 1 } })).status, 202);
  // une erreur du navigateur compte par version
  await P.remy.post('/api/client-errors', { message: 'Erreur de test AD9', version: 'abc123' });
  const rows = ctx.db.prepare('SELECT * FROM usage_days').all();
  const cols = Object.keys(rows[0]);
  assert.deepEqual(cols.sort(), ['buckets', 'day', 'key', 'kind', 'n', 'sum_ms', 'version'].sort());
  const dump = JSON.stringify(rows);
  for (const id of [P.julien.user.id, P.remy.user.id, P.cid, CANARI, 'julien', 'remy']) assert.ok(!dump.includes(id), `aucun identifiant : ${id}`);
  const rep = (await P.gm.get('/api/admin/usage?days=30')).body;
  assert.deepEqual(rep.screens.slice(0, 2), [{ key: 'wiki', n: 3 }, { key: 'settings', n: 1 }]);
  assert.equal(rep.loads.boot.n, 1); assert.equal(rep.loads.boot.p50, 2000);
  assert.ok(rep.errors.some((e) => e.version === ctx.version && e.client >= 1));
  // le membre refuse : son navigateur n'envoie rien et le serveur ignore ce qui viendrait de lui
  await P.remy.patch('/api/me', { prefs: { usageOptOut: true } });
  assert.equal((await P.remy.post('/api/usage', { v: '3.2.0', screens: { journal: 5 } })).body.kept, false);
  assert.ok(!(await P.gm.get('/api/admin/usage')).body.screens.some((s) => s.key === 'journal'));
  await P.remy.patch('/api/me', { prefs: { usageOptOut: false } });
  // l'administrateur coupe : rien n'est plus noté, features.usage faux
  assert.equal((await P.gm.put('/api/admin/usage/policy', { enabled: false })).status, 400);
  assert.equal((await P.gm.put('/api/admin/usage/policy', { enabled: false, confirm: true })).body.enabled, false);
  assert.equal((await P.julien.get('/api/me')).body.features.usage, false);
  assert.equal((await P.julien.post('/api/usage', { v: '3.2.0', screens: { carte: 5 } })).body.kept, false);
  assert.equal((await P.gm.get('/api/admin/usage')).body.enabled, false);
  await P.gm.put('/api/admin/usage/policy', { enabled: true, confirm: true });
  assert.equal((await P.julien.get('/api/me')).body.features.usage, true);
  assert.ok((await P.gm.get('/api/admin/audit/search?action=usage_policy')).body.items.length === 2);
});

test('AD6 : santé des comptes et gestes groupés (confirmés ; déconnexion réelle ; rappel seulement avec les courriels)', async () => {
  const gm = P.gm;
  const s = (await gm.get('/api/admin/accounts/health')).body;
  assert.ok(s.counts.total >= 4);
  const remy = s.items.find((u) => u.username === 'remy');
  assert.deepEqual(remy.flags.filter((f) => f !== 'inactive'), ['no2fa', 'unverified']);
  assert.ok(!JSON.stringify(s).includes(CANARI));
  // une session ancienne
  srv.ctx.db.prepare("UPDATE auth_sessions SET created_at = '2020-01-01T00:00:00.000Z' WHERE user_id = ?").run(P.guest.user.id);
  assert.ok((await gm.get('/api/admin/accounts/health')).body.items.find((u) => u.username === 'invite').flags.includes('oldSessions'));
  assert.equal((await gm.post('/api/admin/accounts/bulk', { action: 'signout', ids: [P.guest.user.id] })).status, 400);
  assert.equal((await gm.post('/api/admin/accounts/bulk', { action: 'efface', ids: [P.guest.user.id], confirm: true })).status, 400);
  const r = await gm.post('/api/admin/accounts/bulk', { action: 'signout', ids: [P.guest.user.id, 'inconnu'], confirm: true });
  assert.equal(r.status, 200); assert.equal(r.body.done, 1); assert.equal(r.body.skipped, 1);
  assert.equal((await P.guest.get('/api/me')).status, 401);
  const log = (await gm.get(`/api/admin/audit/search?action=user_signed_out&user=${P.guest.user.id}`)).body.items;
  assert.equal(log.length, 1);
  // rappel : courriels non réglés sur ce serveur de test
  const m = await gm.post('/api/admin/accounts/bulk', { action: 'remind', ids: [P.remy.user.id], confirm: true });
  assert.equal(m.status, 409); assert.equal(m.body.error.code, 'mail_off');
});

test('QA11 : sonde coupée par défaut, allumée (compte et campagne cachée), parcours complet sans toucher aux joueurs, résultat au bilan', async () => {
  const ctx = srv.ctx;
  const gm = P.gm;
  let e = (await gm.get('/api/admin/probe')).body;
  assert.equal(e.enabled, false); assert.equal(e.account, null);
  assert.equal((await gm.post('/api/admin/probe/run', {})).status, 409);
  assert.ok(!healthReport(ctx).checks.some((c) => c.id === 'probe'));
  const avant = { entries: ctx.db.prepare('SELECT COUNT(*) n, MAX(updated_at) m FROM entries WHERE campaign_id = ?').get(P.cid), dice: ctx.db.prepare('SELECT COUNT(*) n FROM dice_rolls WHERE campaign_id = ?').get(P.cid).n };
  assert.equal((await gm.post('/api/admin/probe/enable', {})).status, 400);
  e = (await gm.post('/api/admin/probe/enable', { confirm: true })).body;
  assert.equal(e.enabled, true); assert.match(e.account.username, /^sonde-/);
  const compte = ctx.db.prepare("SELECT value FROM durable_state WHERE scope = 'sonde' AND key = 'compte'").get();
  const c = JSON.parse(compte.value);
  assert.ok(!compte.value.includes('motdepasse'), 'mot de passe chiffré');
  // la sonde n'est membre que de sa campagne, comme joueur, sans MJ
  assert.deepEqual(ctx.db.prepare('SELECT campaign_id, role FROM memberships WHERE user_id = ?').all(c.userId), [{ campaign_id: c.campaignId, role: 'player' }]);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM memberships WHERE campaign_id = ?').get(c.campaignId).n, 1);
  // un passage : chaque adresse ne porte que la campagne de la sonde
  const urls = [];
  const out = await passerSonde(ctx, { urls });
  assert.equal(out.ok, true, JSON.stringify(out.steps));
  assert.deepEqual(out.steps.map((s) => s.id), ['login', 'sheet', 'realtime', 'dice', 'connector', 'logout']);
  const ids = urls.flatMap((u) => [...u.matchAll(/\/campaigns\/([^/?]+)/g)].map((m) => m[1]));
  assert.ok(ids.length >= 4 && ids.every((x) => x === c.campaignId), urls.join(' '));
  assert.ok(!urls.some((u) => u.includes(P.cid)));
  const apres = { entries: ctx.db.prepare('SELECT COUNT(*) n, MAX(updated_at) m FROM entries WHERE campaign_id = ?').get(P.cid), dice: ctx.db.prepare('SELECT COUNT(*) n FROM dice_rolls WHERE campaign_id = ?').get(P.cid).n };
  assert.deepEqual(apres, avant, 'les données des joueurs n’ont pas bougé');
  assert.ok(!JSON.stringify(out).includes(CANARI));
  const chk = healthReport(ctx).checks.find((x) => x.id === 'probe');
  assert.equal(chk.level, 'ok'); assert.match(chk.text, /tous les parcours passent/);
  // résumé en local pour serveur.mjs etat ; jamais derrière un mandataire
  assert.equal((await srv.client().get('/api/health')).body.probe.state, 'ok');
  assert.equal((await srv.client().get('/api/health', { 'x-forwarded-for': '203.0.113.9' })).body.probe, undefined);
  // échec simulé : le bilan passe en erreur avec l'étape
  const ko = await passerSonde(ctx, { fetchImpl: async (u, o) => (String(u).includes('/dice') ? new Response('{}', { status: 500 }) : fetch(u, o)) });
  assert.equal(ko.ok, false);
  const bad = healthReport(ctx).checks.find((x) => x.id === 'probe');
  assert.equal(bad.level, 'error'); assert.match(bad.text, /dice \(500/);
  // éteinte : plus de passage, compte bloqué ; rallumée : même compte
  e = (await gm.post('/api/admin/probe/disable', { confirm: true })).body;
  assert.equal(e.enabled, false);
  assert.equal(ctx.db.prepare('SELECT disabled FROM users WHERE id = ?').get(c.userId).disabled, 1);
  assert.equal(await passerSonde(ctx), null);
  e = (await gm.post('/api/admin/probe/enable', { confirm: true })).body;
  assert.equal(e.account.username, c.username);
  assert.equal(ctx.db.prepare('SELECT disabled FROM users WHERE id = ?').get(c.userId).disabled, 0);
  // la santé des comptes n'affiche pas la sonde
  assert.ok(!(await gm.get('/api/admin/accounts/health')).body.items.some((u) => u.username === c.username));
  const log = (await gm.get('/api/admin/audit/search?action=probe_')).body.items.map((a) => a.action);
  assert.deepEqual(log, ['probe_enabled', 'probe_disabled', 'probe_enabled']);
  await gm.post('/api/admin/probe/disable', { confirm: true });
});

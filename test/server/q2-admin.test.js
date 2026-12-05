// QA 2.0 de l'administrateur (chantier Q2, MJ-25) : message clair pour un compte bloqué (après vérification du mot de
// passe seulement, site et page /authorize du connecteur), compte créé par invitation journalisé, page d'administration
// prévenue en temps réel, sauvegardes depuis l'appli (archive au format de deploy/backup.sh, rotation, liste,
// téléchargement avec mot de passe redemandé, droits, journal) et bilan de santé qui les reconnaît.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { startServer, party } from './helpers.js';
import { browser, hiddenFields, registerClient, authorizePath, pkce, PASSWORD } from './mcp-helpers.js';
import { verify } from '../../scripts/backup.mjs';
import { listTarGz } from '../../server/lib/tar.js';
import { healthReport, lastBackup } from '../../server/services/health.js';

let srv, P, admin;
before(async () => {
  srv = await startServer();
  srv.ctx.config.appBackupsGapMs = 0; // pas d'attente de 30 s entre deux sauvegardes dans les tests
  P = await party(srv); // noah : administrateur et MJ
  admin = P.gm;
});
after(async () => { await srv.close(); });

const confirm = { confirm: true };
const auditOf = async (action) => (await admin.get('/api/admin/audit?limit=200')).body.items.filter((a) => a.action === action);

test('compte bloqué : « bloqué » seulement avec le bon mot de passe (site et /authorize), sinon « incorrect »', async () => {
  const uid = P.remy.user.id;
  assert.equal((await admin.post(`/api/admin/users/${uid}/disable`, confirm)).status, 200);
  const anon = srv.client();
  const wrong = await anon.post('/api/auth/login', { username: 'remy', password: 'pas-le-bon-mot' });
  assert.equal(wrong.status, 401);
  assert.equal(wrong.body.error.message, 'Identifiant ou mot de passe incorrect.');
  const right = await anon.post('/api/auth/login', { username: 'remy', password: PASSWORD });
  assert.equal(right.status, 403);
  assert.equal(right.body.error.code, 'account_disabled');
  assert.equal(right.body.error.message, 'Ce compte est bloqué : contacte l’administrateur.');
  assert.ok(!right.headers.get('set-cookie')?.includes('gdg_session='), 'aucune session');
  const en = await anon.post('/api/auth/login', { username: 'remy', password: PASSWORD }, { 'accept-language': 'en-US' });
  assert.equal(en.body.error.message, 'This account is blocked: contact the administrator.');
  // page /authorize du connecteur Claude
  const client = await registerClient(srv.base);
  const b = browser(srv.base);
  const p = pkce();
  let r = await b.go(authorizePath({ clientId: client.client_id, challenge: p.challenge, resource: `${srv.base}/mcp` }));
  assert.equal(r.status, 200);
  const form = hiddenFields(r.text);
  r = await b.go('/authorize', { method: 'POST', form: { ...form, action: 'login', username: 'remy', password: 'pas-le-bon-mot' } });
  assert.equal(r.status, 401);
  assert.match(r.text, /Identifiant ou mot de passe incorrect/);
  r = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(r.text), action: 'login', username: 'remy', password: PASSWORD } });
  assert.equal(r.status, 403);
  assert.match(r.text, /Ce compte est bloqué/);
  // débloqué : connexion normale
  assert.equal((await admin.post(`/api/admin/users/${uid}/enable`, confirm)).status, 200);
  assert.equal((await srv.client().post('/api/auth/login', { username: 'remy', password: PASSWORD })).status, 200);
});

test('journal : compte créé avec une invitation (de l’administrateur ou d’un MJ), administration reçue par invitation', async () => {
  // invitation « compte seul » de l'administrateur
  const inv = (await admin.post('/api/admin/invites', { days: 7 })).body;
  const lea = srv.client();
  assert.equal((await lea.post(`/api/invites/${inv.token}/accept`, { username: 'lea', password: PASSWORD, displayName: 'Léa' })).status, 201);
  // invitation de campagne
  const inv2 = (await admin.post(`/api/campaigns/${P.cid}/invites`, { role: 'player' })).body;
  assert.equal((await srv.client().post(`/api/invites/${inv2.token}/accept`, { username: 'marc', password: PASSWORD, displayName: 'Marc' })).status, 201);
  const joined = await auditOf('user_joined_invite');
  const l = joined.find((a) => a.targetUsername === 'lea');
  assert.ok(l, JSON.stringify(joined));
  assert.equal(l.actorUsername, 'noah');
  assert.equal(l.campaignName, null);
  const m = joined.find((a) => a.targetUsername === 'marc');
  assert.equal(m.campaignName, 'Mages de Toulouse');
  assert.equal(m.detail.role, 'player');
  // un compte existant qui accepte une invitation « administrateur » : user_admin_granted (audit 2.0, I-3)
  const invA = (await admin.post('/api/admin/invites', { makeAdmin: true, confirm: true })).body;
  const julien = P.julien;
  assert.equal((await julien.post(`/api/invites/${invA.token}/accept`, {})).status, 201);
  const granted = (await auditOf('user_admin_granted')).find((a) => a.targetUsername === 'julien');
  assert.ok(granted && granted.actorUsername === 'noah');
  // rendu le droit pour la suite
  assert.equal((await admin.post(`/api/admin/users/${julien.user.id}/admin`, { confirm: true, isAdmin: false })).status, 200);
});

test('temps réel : un administrateur connecté est prévenu d’une action venue d’ailleurs (lien de réinitialisation utilisé), un joueur non', async () => {
  const sarahLike = P.remy;
  const ctl = new AbortController();
  const open = async (c) => {
    const res = await fetch(`${srv.base}/api/campaigns/${P.cid}/events`, { headers: { cookie: c.cookie }, signal: ctl.signal });
    const reader = res.body.getReader();
    let buf = '';
    const dec = new TextDecoder();
    return { async waitAdmin(ms = 1500) {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const r = await Promise.race([reader.read(), new Promise((res2) => setTimeout(() => res2({ timeout: true }), Math.max(1, end - Date.now())))]);
        if (r.timeout || r.done) break;
        buf += dec.decode(r.value);
        if (/"kind":"admin"/.test(buf)) return true;
      }
      return false;
    } };
  };
  const a = await open(admin);
  const j = await open(P.julien);
  const link = (await admin.post(`/api/admin/users/${sarahLike.user.id}/reset-link`, confirm)).body;
  assert.equal(await a.waitAdmin(), true, 'l’administrateur est prévenu de sa propre action (autres onglets)');
  const anon = srv.client();
  assert.equal((await anon.post(`/api/reset/${link.token}`, { password: 'nouveau-mot-de-passe' })).status, 200);
  assert.equal(await a.waitAdmin(), true, 'prévenu quand le lien est utilisé');
  assert.equal(await j.waitAdmin(500), false, 'un joueur ne reçoit rien');
  ctl.abort();
  // remy retrouve son mot de passe d'origine (tests suivants)
  const back = (await admin.post(`/api/admin/users/${sarahLike.user.id}/reset-link`, confirm)).body;
  assert.equal((await srv.client().post(`/api/reset/${back.token}`, { password: PASSWORD })).status, 200);
});

test('sauvegardes : « Sauvegarder maintenant » (archive lisible par tar et deploy/restore.sh), liste, rotation, droits, journal', async () => {
  const { ctx } = srv;
  // un fichier envoyé, pour vérifier qu'il part dans l'archive
  fs.writeFileSync(path.join(ctx.config.uploadsDir, 'AbCdEfGhIjKl'), 'image de test');
  // (remy a changé de mot de passe au test précédent : ses sessions sont fermées, on le reconnecte)
  const remy = srv.client();
  assert.equal((await remy.post('/api/auth/login', { username: 'remy', password: PASSWORD })).status, 200);
  for (const c of [P.julien, remy, P.guest]) {
    assert.equal((await c.get('/api/admin/backups')).status, 403);
    assert.equal((await c.post('/api/admin/backups', confirm)).status, 403);
  }
  assert.equal((await srv.client().get('/api/admin/backups')).status, 401);
  assert.equal((await admin.post('/api/admin/backups', {})).body.error.code, 'confirm_required');
  const r = await admin.post('/api/admin/backups', confirm);
  assert.equal(r.status, 201, r.text);
  assert.match(r.body.name, /^grimoire-\d{8}-\d{6}(-\d+)?\.tar\.gz$/);
  assert.equal(r.body.integrity, 'ok');
  const file = path.join(ctx.config.backupsDir, r.body.name);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600, 'archive lisible du seul propriétaire'); // pas de droits POSIX sous Windows
  // contenu : celui de deploy/backup.sh (sans .env, que l'appli ne lit pas)
  const names = listTarGz(file).map((e) => e.name);
  for (const n of ['MANIFEST.txt', 'grimoire.db', 'uploads/', 'uploads/AbCdEfGhIjKl', 'secret']) assert.ok(names.includes(n), `${n} dans ${names.join(', ')}`);
  // GNU tar (deploy/restore.sh : tar --extract --gzip) la lit, et la base extraite est intègre et complète
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'q2-restore-'));
  try {
    execFileSync('tar', ['--extract', '--gzip', '--file', file, '--directory', out, '--no-same-owner']);
    const v = verify(path.join(out, 'grimoire.db'));
    assert.equal(v.integrity, 'ok');
    assert.ok(v.counts.users >= 5 && v.counts.campaigns >= 1, JSON.stringify(v.counts));
    assert.equal(fs.readFileSync(path.join(out, 'uploads', 'AbCdEfGhIjKl'), 'utf8'), 'image de test');
    const manifest = fs.readFileSync(path.join(out, 'MANIFEST.txt'), 'utf8');
    assert.match(manifest, /^Grimoire de la Guilde : sauvegarde\ndate=.+\ntype=appli\n/);
    assert.match(manifest, /\nversion=.+\n/);
    assert.equal(fs.readFileSync(path.join(out, 'secret'), 'utf8'), fs.readFileSync(path.join(ctx.config.dataDir, 'secret'), 'utf8'));
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
  // rien d'autre n'est resté dans le dossier (pas de copie .db, pas de dossier de préparation, pas de .part)
  assert.deepEqual(fs.readdirSync(ctx.config.backupsDir).filter((f) => f !== r.body.name && f !== 'last-backup.json'), []);
  // liste
  const list = (await admin.get('/api/admin/backups')).body;
  assert.equal(list.items[0].name, r.body.name);
  assert.equal(list.items[0].bytes, fs.statSync(file).size);
  assert.ok(list.items[0].createdAt);
  assert.equal(list.keep, 5);
  assert.equal(list.server, null, 'deploy/backup.sh n’est jamais passé');
  // rotation : seules les N plus récentes archives de l'appli restent ; un autre fichier du dossier n'est jamais touché
  fs.writeFileSync(path.join(ctx.config.backupsDir, 'grimoire-20200101-000000.db'), 'copie de backup.sh');
  ctx.config.appBackupsKeep = 2;
  const r2 = await admin.post('/api/admin/backups', confirm);
  const r3 = await admin.post('/api/admin/backups', confirm);
  assert.equal(r3.status, 201, r3.text);
  assert.ok(r3.body.removed.includes(r.body.name), JSON.stringify(r3.body));
  const left = (await admin.get('/api/admin/backups')).body.items.map((x) => x.name);
  assert.deepEqual(left.sort(), [r2.body.name, r3.body.name].sort());
  assert.ok(fs.existsSync(path.join(ctx.config.backupsDir, 'grimoire-20200101-000000.db')));
  fs.rmSync(path.join(ctx.config.backupsDir, 'grimoire-20200101-000000.db'));
  ctx.config.appBackupsKeep = 5;
  // une à la fois, et pas deux de suite en moins de 30 s
  ctx.config.appBackupsGapMs = 30000;
  const tooSoon = await admin.post('/api/admin/backups', confirm);
  assert.equal(tooSoon.status, 429);
  assert.ok(Number(tooSoon.headers.get('retry-after')) > 0);
  ctx.config.appBackupsGapMs = 0;
  const [x1, x2] = await Promise.all([admin.post('/api/admin/backups', confirm), admin.post('/api/admin/backups', confirm)]);
  assert.deepEqual([x1.status, x2.status].sort(), [201, 409]);
  // journal
  const made = await auditOf('backup_created');
  assert.ok(made.length >= 4 && made[0].actorUsername === 'noah' && made[0].detail.name && made[0].detail.bytes > 0, JSON.stringify(made[0]));
});

test('sauvegardes : téléchargement avec le mot de passe de l’administrateur (refusé sinon), noms de fichiers stricts, journal', async () => {
  const name = (await admin.get('/api/admin/backups')).body.items[0].name;
  const url = `/api/admin/backups/${name}/download`;
  for (const c of [P.julien, P.guest]) assert.equal((await c.post(url, { confirm: true, password: PASSWORD })).status, 403);
  assert.equal((await admin.post(url, { password: PASSWORD })).body.error.code, 'confirm_required');
  const bad = await admin.post(url, { confirm: true, password: 'mauvais' });
  assert.equal(bad.status, 403);
  assert.equal(bad.body.error.code, 'bad_password');
  assert.equal((await admin.post(url, { confirm: true, password: 'mauvais' }, { 'accept-language': 'en' })).body.error.message, 'Mot de passe incorrect.', 'langue du compte (noah : français)');
  // sans l'en-tête anti-CSRF : refusé
  assert.equal((await admin.post(url, { confirm: true, password: PASSWORD }, { 'x-grimoire': null })).status, 403);
  for (const evil of ['..%2Fgrimoire.db', 'grimoire.db', 'last-backup.json', 'grimoire-20261204-120000.tar.gz.part', '..%2F..%2Fsecret']) {
    assert.equal((await admin.post(`/api/admin/backups/${evil}/download`, { confirm: true, password: PASSWORD })).status, 404, evil);
  }
  const res = await fetch(srv.base + url, { method: 'POST', headers: { cookie: admin.cookie, 'content-type': 'application/json', 'x-grimoire': '1' }, body: JSON.stringify({ confirm: true, password: PASSWORD }) });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/gzip');
  assert.equal(res.headers.get('content-disposition'), `attachment; filename="${name}"`);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  const body = Buffer.from(await res.arrayBuffer());
  assert.deepEqual(body, fs.readFileSync(path.join(srv.ctx.config.backupsDir, name)));
  const dl = await auditOf('backup_downloaded');
  assert.equal(dl[0].detail.name, name);
  assert.equal(dl[0].actorUsername, 'noah');
});

test('bilan de santé : reconnaît les sauvegardes de l’appli, sans cacher une sauvegarde quotidienne arrêtée', async () => {
  const { ctx } = srv;
  const cfg = ctx.config;
  const lb = lastBackup(cfg);
  assert.equal(lb.source, 'app');
  assert.ok(lb.appCount >= 1);
  let rep = healthReport({ ...ctx, version: 'test' }, { lang: 'fr' });
  let b = rep.checks.find((c) => c.id === 'backup');
  assert.equal(b.level, 'ok');
  assert.match(b.text, /Dernière sauvegarde : .+ — grimoire-.+\.tar\.gz \(faite depuis l’appli\) ; sauvegardes de l’appli gardées : \d/);
  assert.match(rep.checks.find((c) => c.id === 'backup-daily').text, /jamais passée/);
  // repère de deploy/backup.sh vieux de 3 jours : signalé à part
  const old = new Date(Date.now() - 72 * 3600e3).toISOString();
  fs.writeFileSync(path.join(cfg.backupsDir, 'last-backup.json'), JSON.stringify({ date: old, type: 'quotidienne', archive: '/var/backups/grimoire/quotidienne/grimoire-x.tar.gz', bytes: 10, offsite: null }));
  rep = healthReport({ ...ctx, version: 'test' }, { lang: 'en' });
  b = rep.checks.find((c) => c.id === 'backup');
  assert.equal(b.level, 'ok');
  assert.match(b.text, /\(made from the app\)/);
  const daily = rep.checks.find((c) => c.id === 'backup-daily');
  assert.equal(daily.level, 'warn');
  assert.match(daily.text, /Daily server backup \(deploy\/backup\.sh\): latest on .+ \(72 h ago\)/);
  // repère récent : c'est lui la dernière sauvegarde, rien à signaler
  fs.writeFileSync(path.join(cfg.backupsDir, 'last-backup.json'), JSON.stringify({ date: new Date(Date.now() + 1000).toISOString(), type: 'quotidienne', archive: '/var/backups/grimoire/quotidienne/grimoire-y.tar.gz', bytes: 10, offsite: true }));
  rep = healthReport({ ...ctx, version: 'test' }, { lang: 'fr' });
  assert.match(rep.checks.find((c) => c.id === 'backup').text, /grimoire-y\.tar\.gz/);
  assert.ok(!rep.checks.some((c) => c.id === 'backup-daily'));
  const ov = (await admin.get('/api/admin/backups')).body;
  assert.equal(ov.server.archive, 'grimoire-y.tar.gz', 'chemin de l’hôte jamais renvoyé, seulement le nom');
  fs.rmSync(path.join(cfg.backupsDir, 'last-backup.json'));
});

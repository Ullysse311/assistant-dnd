// CLI d'administration (scripts/admin.mjs) lancée comme sur le serveur, sur un DATA_DIR temporaire
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../../server/config.js';
import { createContext, ensureBootstrap } from '../../server/app.js';
import { createCampaign, acceptInvite } from '../../server/services/campaigns.js';
import { checkLogin } from '../../server/services/users.js';
import { sha256, now, addSeconds } from '../../server/lib/ids.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(ROOT, 'scripts', 'admin.mjs');
const BASE = 'https://grimoire.test';
let dir, ctx;

/** Lance la CLI ; `input` est envoyé sur l'entrée standard (pas de terminal). */
function cli(args, input = '') {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT, input, encoding: 'utf8', timeout: 30_000,
    env: { ...process.env, DATA_DIR: dir, BASE_URL: BASE, LOG_LEVEL: 'silent' },
  });
  return { code: r.status, out: r.stdout, err: r.stderr, json: (() => { try { return JSON.parse(r.stdout); } catch { return null; } })() };
}
const user = (name) => ctx.db.prepare('SELECT * FROM users WHERE username = ?').get(name);

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-cli-'));
  ctx = createContext(loadConfig({ DATA_DIR: dir, BASE_URL: BASE, LOG_LEVEL: 'silent' }));
});
after(() => { ctx.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('sans argument : aide et code 2 ; --help : code 0 ; commande ou option inconnue : code 2', () => {
  const r = cli([]);
  assert.equal(r.code, 2);
  assert.match(r.err, /create-admin/);
  assert.equal(cli(['--help']).code, 0);
  const u = cli(['frobnicate']);
  assert.equal(u.code, 2);
  assert.match(u.err, /Commande inconnue/);
  const o = cli(['list-users', '--pas-une-option']);
  assert.equal(o.code, 2);
  assert.match(o.err, /Option inconnue/);
});

test('create-admin : mot de passe par --password-stdin, compte administrateur utilisable', () => {
  const r = cli(['create-admin', 'julien', '--name', 'Julien le Grand', '--password-stdin', '--json'], 'motdepasse-solide\n');
  assert.equal(r.code, 0, r.err);
  assert.equal(r.json.user.username, 'julien');
  assert.equal(r.json.user.isAdmin, true);
  assert.equal(user('julien').display_name, 'Julien le Grand');
  assert.equal(checkLogin(ctx, 'julien', 'motdepasse-solide').isAdmin, true);
  // déjà pris (insensible à la casse)
  const again = cli(['create-admin', 'JULIEN', '--password-stdin'], 'motdepasse-solide\n');
  assert.equal(again.code, 1);
  assert.match(again.err, /existe déjà/);
});

test('create-admin refuse un mot de passe trop court et exige --password-stdin hors terminal', () => {
  const short = cli(['create-admin', 'court', '--password-stdin'], 'abc\n');
  assert.equal(short.code, 1);
  assert.match(short.err, /trop court/);
  assert.equal(user('court'), undefined);
  const notty = cli(['create-admin', 'sanstty'], '');
  assert.equal(notty.code, 1);
  assert.match(notty.err, /--password-stdin/);
  assert.equal(user('sanstty'), undefined);
});

test('reset-password : nouveau mot de passe, sessions fermées', () => {
  const u = user('julien');
  const t = now();
  ctx.db.prepare('INSERT INTO auth_sessions (id_hash, user_id, created_at, expires_at, ua) VALUES (?, ?, ?, ?, ?)').run(sha256('s1'), u.id, t, addSeconds(t, 3600), 'test');
  const r = cli(['reset-password', 'julien', '--password-stdin', '--json'], 'nouveau-mot-de-passe\n');
  assert.equal(r.code, 0, r.err);
  assert.equal(r.json.sessionsClosed, 1);
  assert.throws(() => checkLogin(ctx, 'julien', 'motdepasse-solide'));
  assert.equal(checkLogin(ctx, 'julien', 'nouveau-mot-de-passe').username, 'julien');
  assert.equal(cli(['reset-password', 'personne', '--password-stdin'], 'nouveau-mot-de-passe\n').code, 1);
});

test('invite : lien administrateur sans campagne, utilisable pour créer un compte admin', () => {
  const r = cli(['invite', '--admin', '--days', '7', '--json']);
  assert.equal(r.code, 0, r.err);
  assert.ok(r.json.url.startsWith(`${BASE}/#/invite/`), r.json.url);
  const token = r.json.url.split('/#/invite/')[1];
  const row = ctx.db.prepare('SELECT * FROM invites WHERE token_hash = ?').get(sha256(token));
  assert.equal(row.make_admin, 1);
  assert.equal(row.campaign_id, null);
  const days = (Date.parse(row.expires_at) - Date.parse(row.created_at)) / 86400e3;
  assert.equal(Math.round(days), 7);
  // un redémarrage de l'appli (ensureBootstrap) ne supprime pas un lien créé à la main
  ensureBootstrap(ctx);
  assert.ok(ctx.db.prepare('SELECT 1 FROM invites WHERE token_hash = ?').get(sha256(token)), 'le lien survit au redémarrage');
  const out = acceptInvite(ctx, token, { account: { username: 'noah', password: 'motdepasse-solide', displayName: 'Noah' } });
  assert.equal(out.user.isAdmin, true);
});

test('invite dans une campagne avec un rôle ; campagne inconnue, rôle ou durée invalides refusés', () => {
  const admin = checkLogin(ctx, 'noah', 'motdepasse-solide');
  const camp = createCampaign(ctx, admin, { name: 'Mages de Toulouse' });
  const r = cli(['invite', '--campaign', camp.id, '--role', 'gm', '--json']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.json.campaignName, 'Mages de Toulouse');
  const token = r.json.url.split('/#/invite/')[1];
  const out = acceptInvite(ctx, token, { account: { username: 'remy', password: 'motdepasse-solide' } });
  assert.equal(out.campaignId, camp.id);
  assert.equal(ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(camp.id, out.user.id).role, 'gm');
  // texte lisible avec l'adresse
  const txt = cli(['invite', '--campaign', camp.id]);
  assert.equal(txt.code, 0);
  assert.match(txt.out, /https:\/\/grimoire\.test\/#\/invite\/[A-Za-z0-9_-]+/);
  const bad = cli(['invite', '--campaign', 'inexistante']);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /introuvable/);
  assert.match(bad.err, /Mages de Toulouse/, 'liste les campagnes existantes');
  assert.equal(cli(['invite', '--role', 'roi']).code, 2);
  assert.equal(cli(['invite', '--days', '500']).code, 1);
  const lc = cli(['list-campaigns', '--json']);
  assert.equal(lc.json.items[0].id, camp.id);
  assert.equal(lc.json.items[0].gms, 2);
});

test('list-users : comptes, rôles et campagnes', () => {
  const r = cli(['list-users', '--json']);
  assert.equal(r.code, 0, r.err);
  const names = r.json.items.map((i) => i.username).sort();
  assert.deepEqual(names, ['julien', 'noah', 'remy']);
  assert.match(r.json.items.find((i) => i.username === 'remy').campaigns, /Mages de Toulouse \(gm\)/);
  const txt = cli(['list-users']);
  assert.match(txt.out, /Identifiant/);
  assert.match(txt.out, /julien/);
});

test('revoke-sessions, disable et enable : sessions supprimées, jetons OAuth révoqués, connexion bloquée', () => {
  const u = user('remy');
  const t = now();
  ctx.db.prepare("INSERT INTO oauth_clients (client_id, name, redirect_uris, created_at) VALUES ('cli-test', 'Claude', '[]', ?)").run(t);
  const addTokens = () => {
    ctx.db.prepare('INSERT INTO auth_sessions (id_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(sha256(Math.random()), u.id, t, addSeconds(t, 3600));
    for (const kind of ['access', 'refresh']) {
      ctx.db.prepare('INSERT INTO oauth_tokens (token_hash, kind, client_id, user_id, family, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(sha256(Math.random()), kind, 'cli-test', u.id, 'fam', addSeconds(t, 3600), t);
    }
  };
  const live = () => ({
    sessions: ctx.db.prepare('SELECT COUNT(*) n FROM auth_sessions WHERE user_id = ?').get(u.id).n,
    tokens: ctx.db.prepare('SELECT COUNT(*) n FROM oauth_tokens WHERE user_id = ? AND revoked_at IS NULL').get(u.id).n,
  });
  addTokens();
  const r = cli(['revoke-sessions', 'remy', '--json']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.json.sessions, 1);
  assert.equal(r.json.oauthTokens, 2);
  assert.deepEqual(live(), { sessions: 0, tokens: 0 });

  addTokens();
  const d = cli(['disable', 'remy', '--json']);
  assert.equal(d.code, 0, d.err);
  assert.equal(user('remy').disabled, 1);
  assert.deepEqual(live(), { sessions: 0, tokens: 0 });
  assert.throws(() => checkLogin(ctx, 'remy', 'motdepasse-solide'));
  assert.equal(cli(['enable', 'remy']).code, 0);
  assert.equal(user('remy').disabled, 0);
  assert.equal(checkLogin(ctx, 'remy', 'motdepasse-solide').username, 'remy');
});

test('disable protège le dernier administrateur actif (sauf --force)', () => {
  assert.equal(cli(['disable', 'julien']).code, 0, 'un autre admin (noah) reste actif');
  const last = cli(['disable', 'noah']);
  assert.equal(last.code, 1);
  assert.match(last.err, /dernier administrateur/);
  assert.equal(user('noah').disabled, 0);
  assert.equal(cli(['enable', 'julien']).code, 0);
});

test('stats : chiffres cohérents', () => {
  const r = cli(['stats', '--json']);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.json.users.total, 3);
  assert.equal(r.json.users.admins, 2);
  assert.equal(r.json.campaigns, 1);
  assert.equal(r.json.journalMode, 'wal');
  assert.ok(r.json.storage.dbBytes > 0);
  assert.match(cli(['stats']).out, /Comptes\s+: 3/);
});

test('doctor : bilan par points, code 1 seulement pour un vrai problème ; repère de sauvegarde lu', () => {
  // client assemblé factice (le vrai web/dist n'existe pas forcément dans l'environnement de test)
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-dist-'));
  const run = (extraEnv = {}) => {
    const r = spawnSync(process.execPath, [CLI, 'doctor', '--json'], {
      cwd: ROOT, encoding: 'utf8', timeout: 30_000,
      env: { ...process.env, DATA_DIR: dir, BASE_URL: BASE, LOG_LEVEL: 'silent', WEB_DIST: dist, TRUST_PROXY: '1', ...extraEnv },
    });
    return { code: r.status, json: JSON.parse(r.stdout), err: r.stderr };
  };
  const by = (r, id) => r.json.checks.find((c) => c.id === id);
  try {
    // client incomplet : problème bloquant, code 1, avec la marche à suivre
    let r = run();
    assert.equal(r.code, 1, r.err);
    assert.equal(by(r, 'client').level, 'error');
    assert.match(by(r, 'client').fix, /update\.sh/);
    for (const f of ['app.js', 'app.css', 'i18n-fr.json', 'i18n-en.json']) fs.writeFileSync(path.join(dist, f), '{}');
    fs.writeFileSync(path.join(dist, 'build.json'), JSON.stringify({ version: 'abc123' }));
    // sans sauvegarde : simple avertissement
    r = run();
    assert.equal(by(r, 'client').level, 'ok');
    assert.equal(by(r, 'db').level, 'ok');
    assert.equal(by(r, 'migrations').level, 'ok');
    assert.equal(by(r, 'admin').level, 'ok');
    assert.equal(by(r, 'backup').level, 'warn');
    assert.equal(r.json.errors, 0);
    assert.equal(r.code, 0);
    // repère écrit par deploy/backup.sh : récent → ok ; copie hors serveur ratée → avertissement
    const marker = path.join(dir, 'backups', 'last-backup.json');
    fs.writeFileSync(marker, JSON.stringify({ date: new Date().toISOString(), type: 'quotidienne', archive: '/var/backups/grimoire/quotidienne/grimoire-20261202-031500.tar.gz', offsite: true }));
    r = run();
    assert.equal(by(r, 'backup').level, 'ok');
    assert.match(by(r, 'backup').text, /grimoire-20261202-031500/);
    fs.writeFileSync(marker, JSON.stringify({ date: new Date(Date.now() - 4 * 86400e3).toISOString(), offsite: null }));
    assert.equal(by(run(), 'backup').level, 'warn');
    assert.match(cli(['stats']).out, /Dernière copie\s+: \d{4}-/);
    fs.rmSync(marker);
    // HTTPS sans proxy de confiance : avertissement ; HTTP hors machine locale : problème
    assert.equal(by(run({ TRUST_PROXY: 'false' }), 'trust-proxy').level, 'warn');
    const http = run({ BASE_URL: 'http://grimoire.exemple.fr' });
    assert.equal(by(http, 'base-url').level, 'error');
    assert.equal(http.code, 1);
    // sortie texte lisible
    const txt = spawnSync(process.execPath, [CLI, 'doctor'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, DATA_DIR: dir, BASE_URL: BASE, LOG_LEVEL: 'silent', WEB_DIST: dist, TRUST_PROXY: '1' } });
    assert.match(txt.stdout, /Bilan de santé/);
    assert.match(txt.stdout, /✓ Schéma à jour/);
  } finally {
    fs.rmSync(dist, { recursive: true, force: true });
  }
});

test('2.0 : reset-link (usage unique, même service que l’appli) et journal d’administration des commandes', async () => {
  const r = cli(['reset-link', 'remy', '--hours', '2', '--json']);
  assert.equal(r.code, 0, r.err);
  assert.match(r.json.url, /^https:\/\/grimoire\.test\/#\/reset\/[A-Za-z0-9_-]{20,}$/);
  assert.equal(cli(['reset-link', 'remy', '--hours', '0']).code, 2);
  assert.equal(cli(['reset-link', 'personne']).code, 1);
  const { peekReset, useReset } = await import('../../server/services/admin.js');
  const token = r.json.url.split('#/reset/')[1];
  assert.equal(peekReset(ctx, token).username, 'remy');
  ctx.log = { warn: () => {}, info: () => {}, error: () => {} };
  useReset(ctx, token, 'un-nouveau-mot-de-passe');
  assert.throws(() => useReset(ctx, token, 'encore-un-autre'), /invalide|expiré/);
  assert.equal(checkLogin(ctx, 'remy', 'un-nouveau-mot-de-passe').username, 'remy');
  // reset-password coupe aussi les jetons Claude et annule un lien en attente
  cli(['reset-link', 'remy']);
  const rp = cli(['reset-password', 'remy', '--password-stdin', '--json'], 'motdepasse-solide\n');
  assert.equal(rp.code, 0, rp.err);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM password_resets WHERE used_at IS NULL').get().n, 0);
  const a = cli(['audit', '--json', '--limit', '50']);
  assert.equal(a.code, 0, a.err);
  const acts = a.json.items.map((x) => x.action);
  for (const k of ['user_reset_link', 'user_reset_used', 'user_password_set', 'user_disabled', 'user_enabled', 'user_signed_out', 'invite_created']) assert.ok(acts.includes(k), `${k} : ${acts.join()}`);
  assert.ok(a.json.items.filter((x) => x.action !== 'user_reset_used').every((x) => x.cli), 'acteur : ligne de commande');
  assert.match(cli(['audit']).out, /\(ligne de commande\)\s+user_password_set\s+remy/);
  assert.equal(cli(['audit', '--limit', '500']).code, 2);
});

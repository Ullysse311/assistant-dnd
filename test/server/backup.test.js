// Sauvegarde en ligne (scripts/backup.mjs) : copie cohérente pendant que la base est ouverte, vérification d'intégrité
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { loadConfig } from '../../server/config.js';
import { createContext } from '../../server/app.js';
import { createUser } from '../../server/services/users.js';
import { backup, verify, stamp } from '../../scripts/backup.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'scripts', 'backup.mjs');
let dir, ctx;

function run(args = [], env = {}) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: ROOT, encoding: 'utf8', timeout: 30_000,
    env: { ...process.env, DATA_DIR: dir, LOG_LEVEL: 'silent', ...env },
  });
  const last = r.stdout.trim().split('\n').pop();
  return { code: r.status, out: r.stdout, err: r.stderr, json: (() => { try { return JSON.parse(last); } catch { return null; } })() };
}

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-backup-'));
  // le « serveur » garde la base ouverte pendant toute la durée des tests (comme en production)
  ctx = createContext(loadConfig({ DATA_DIR: dir, LOG_LEVEL: 'silent' }));
  createUser(ctx, { username: 'julien', password: 'motdepasse-solide' });
});
after(() => { ctx.db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('nom horodaté AAAAMMJJ-HHMMSS', () => {
  assert.equal(stamp(new Date(2026, 0, 5, 3, 4, 9)), '20260105-030409');
});

test('sauvegarde à chaud : fichier dans DATA_DIR/backups, intègre, autonome, y compris les écritures encore dans le WAL', () => {
  // écriture non encore recopiée dans le fichier principal (WAL non checkpointé)
  createUser(ctx, { username: 'remy', password: 'motdepasse-solide' });
  assert.ok(fs.statSync(path.join(dir, 'grimoire.db-wal')).size > 0, 'le WAL contient des écritures');
  const r = run();
  assert.equal(r.code, 0, r.err);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.integrity, 'ok');
  assert.match(path.basename(r.json.file), /^grimoire-\d{8}-\d{6}(-\d+)?\.db$/);
  assert.equal(path.dirname(r.json.file), path.join(dir, 'backups'));
  assert.ok(r.json.bytes > 0);
  assert.equal(r.json.counts.users, 2);
  assert.ok(r.json.migrations.includes('001_init.sql'));
  // fichier unique : pas de -wal/-shm à côté, mode 600, journal classique
  assert.ok(!fs.existsSync(`${r.json.file}-wal`));
  assert.ok(!fs.existsSync(`${r.json.file}-shm`));
  if (process.platform !== 'win32') assert.equal(fs.statSync(r.json.file).mode & 0o777, 0o600); // pas de droits POSIX sous Windows
  const copy = new Database(r.json.file, { readonly: true });
  try {
    assert.equal(copy.pragma('journal_mode', { simple: true }), 'delete');
    assert.deepEqual(copy.prepare('SELECT username FROM users ORDER BY username').all().map((x) => x.username), ['julien', 'remy']);
  } finally { copy.close(); }
  // le serveur continue d'écrire normalement après la sauvegarde
  createUser(ctx, { username: 'noah', password: 'motdepasse-solide' });
  assert.equal(ctx.db.prepare('SELECT COUNT(*) n FROM users').get().n, 3);
});

test('deux sauvegardes dans la même seconde ne s’écrasent pas ; --dest choisit le dossier', async () => {
  const dest = path.join(dir, 'ailleurs');
  const a = await backup({ dbFile: ctx.config.dbFile, destDir: dest });
  const b = await backup({ dbFile: ctx.config.dbFile, destDir: dest });
  assert.notEqual(a.file, b.file);
  assert.equal(fs.readdirSync(dest).filter((f) => f.endsWith('.db')).length, 2);
  const r = run(['--dest', path.join(dir, 'autre')]);
  assert.equal(r.code, 0, r.err);
  assert.equal(path.dirname(r.json.file), path.join(dir, 'autre'));
});

test('--verify : copie saine acceptée, fichier corrompu refusé (code 1)', () => {
  const good = run();
  const v = run(['--verify', good.json.file]);
  assert.equal(v.code, 0, v.err);
  assert.equal(v.json.ok, true);
  assert.equal(v.json.counts.users, 3);
  const bad = path.join(dir, 'abime.db');
  fs.writeFileSync(bad, 'ceci n’est pas une base SQLite'.repeat(200));
  const r = run(['--verify', bad]);
  assert.equal(r.code, 1);
  assert.equal(r.json.ok, false);
  assert.match(r.err, /Échec de la vérification/);
  // base tronquée : en-tête valide mais pages manquantes
  const trunc = path.join(dir, 'tronquee.db');
  const buf = fs.readFileSync(good.json.file);
  fs.writeFileSync(trunc, buf.subarray(0, Math.floor(buf.length / 2)));
  const t = run(['--verify', trunc]);
  assert.equal(t.code, 1);
  assert.equal(verify(good.json.file).integrity, 'ok');
});

test('base absente ou option inconnue : message clair et code 1', () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-vide-'));
  try {
    const r = run([], { DATA_DIR: empty });
    assert.equal(r.code, 1);
    assert.match(r.err, /Base introuvable/);
    assert.equal(r.json.ok, false);
  } finally { fs.rmSync(empty, { recursive: true, force: true }); }
  const o = run(['--inconnue']);
  assert.equal(o.code, 1);
  assert.match(o.err, /Option invalide/);
});

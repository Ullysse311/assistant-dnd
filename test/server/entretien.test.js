// Entretien du serveur par le planificateur (2.13, BK2 + SV5) : tâches récurrentes du serveur, contrôle d'intégrité
// de la nuit, ANALYZE / optimize, VACUUM quand il le vaut, requêtes lentes, points du bilan de santé.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { loadConfig } from '../../server/config.js';
import { createContext } from '../../server/app.js';
import { passer, arreterTaches, ecrireEtat } from '../../server/lib/taches.js';
import { planifierEntretien, controleBase, analyserBase, vacuumBase, placePerdue, entretienBase } from '../../server/services/entretien.js';
import { surveillerLentes, lentesResume, sqlCourt } from '../../server/db/lentes.js';
import { healthReport } from '../../server/services/health.js';
import { WATCHED, LABELS } from '../../server/services/alerts.js';

const dirs = [];
const ctxs = [];
function ctxDe(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-entretien-'));
  dirs.push(dir);
  const ctx = createContext(loadConfig({ DATA_DIR: dir, LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', VAPID_AUTO: '0', ...env }));
  ctx.tachesManuel = true;
  ctxs.push(ctx);
  return ctx;
}
after(() => {
  for (const c of ctxs) { arreterTaches(c); if (c.db.open) c.db.close(); }
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});
const check = (ctx, id, lang = 'fr') => healthReport(ctx, { lang }).checks.find((c) => c.id === id);

test('tâches récurrentes du serveur : posées une fois (idempotent), alertes retirées par ALERTS=0, rien d’envoyé dans un essai', async () => {
  const ctx = ctxDe();
  planifierEntretien(ctx);
  planifierEntretien(ctx);
  const rows = ctx.db.prepare("SELECT kind, every_sec, run_at FROM tasks WHERE status = 'pending' ORDER BY kind").all();
  assert.deepEqual(rows.map((r) => r.kind), ['alertes', 'base.analyser', 'base.controle', 'base.vacuum', 'courriels.lots', 'menage', 'rappels']);
  const of = (k) => rows.find((r) => r.kind === k);
  assert.equal(of('menage').every_sec, 6 * 3600);
  assert.equal(of('rappels').every_sec, 300);
  assert.equal(of('alertes').every_sec, 3600);
  assert.equal(of('base.vacuum').every_sec, 7 * 86400);
  assert.equal(new Date(of('base.controle').run_at).getHours(), 2, 'contrôle de nuit, heure locale du serveur');
  assert.equal(new Date(of('base.analyser').run_at).getHours(), 4);
  assert.equal(new Date(of('base.vacuum').run_at).getHours(), 5);
  // ALERTS=0 : la tâche des alertes est retirée
  ctx.config.alerts = false;
  planifierEntretien(ctx);
  assert.equal(ctx.db.prepare("SELECT status FROM tasks WHERE kind = 'alertes'").get().status, 'cancelled');
  // passage : le ménage et les rappels tournent (rien à envoyer ici), la base est entretenue
  const t = Date.now() + 8 * 24 * 3600e3;
  ctx.horloge = () => t;
  const r = await passer(ctx);
  assert.equal(r.echecs, 0);
  assert.ok(r.faites >= 6, `faites : ${r.faites}`);
  const e = entretienBase(ctx);
  assert.equal(e.controle.ok, true);
  assert.ok(e.analyse.at && e.vacuum.at);
  // essai : rappels et courriels repoussés sans tourner
  const essai = ctxDe({ GRIMOIRE_ESSAI: '1' });
  planifierEntretien(essai);
  assert.equal(essai.db.prepare("SELECT COUNT(*) n FROM tasks WHERE kind = 'alertes' AND status = 'pending'").get().n, 0, 'pas d’alertes dans un essai');
  essai.horloge = () => Date.now() + 3600e3;
  await passer(essai);
  const rap = essai.db.prepare("SELECT finished_at FROM tasks WHERE kind = 'rappels'").get();
  assert.equal(rap.finished_at, null, 'jamais exécutée dans un essai');
});

test('contrôle d’intégrité de la nuit : noté pour le bilan de santé ; en défaut → erreur surveillée par les alertes', () => {
  const ctx = ctxDe();
  assert.equal(check(ctx, 'db-check').level, 'ok');
  assert.match(check(ctx, 'db-check').text, /pas encore passé/);
  assert.match(check(ctx, 'db-check', 'en').text, /not run yet/);
  const c = controleBase(ctx);
  assert.equal(c.ok, true);
  assert.equal(c.result, 'ok');
  analyserBase(ctx);
  let h = check(ctx, 'db-check');
  assert.equal(h.level, 'ok');
  assert.match(h.text, /Contrôle d’intégrité de la nuit : bon .* statistiques : \d{4}-\d\d-\d\d \d\d:\d\d ; compactage : jamais/);
  ecrireEtat(ctx, 'base', 'controle', { at: new Date().toISOString(), ok: false, result: '*** in database main *** Page 12: btreeInitPage() returns error code 11', ms: 3 });
  h = check(ctx, 'db-check');
  assert.equal(h.level, 'error');
  assert.match(h.text, /en défaut .* Page 12/);
  assert.match(h.fix, /restaure/);
  ecrireEtat(ctx, 'base', 'controle', { at: new Date(Date.now() - 3 * 86400e3).toISOString(), ok: true, result: 'ok', ms: 3 });
  h = check(ctx, 'db-check');
  assert.equal(h.level, 'warn', 'en retard : le planificateur ne tourne plus');
  assert.ok(WATCHED.includes('db-check') && WATCHED.includes('tasks'), 'surveillés par les alertes');
  for (const L of ['fr', 'en']) { assert.ok(LABELS[L]['db-check']); assert.ok(LABELS[L].tasks); }
});

test('VACUUM seulement quand la place perdue le vaut, puis repli du journal ; ANALYZE et optimize', () => {
  const ctx = ctxDe();
  let v = vacuumBase(ctx);
  assert.equal(v.done, false, 'rien à gagner : pas de VACUUM');
  ctx.db.exec('CREATE TABLE IF NOT EXISTS t_gros (x TEXT)');
  const ins = ctx.db.prepare('INSERT INTO t_gros (x) VALUES (?)');
  ctx.db.transaction(() => { for (let i = 0; i < 3000; i++) ins.run('x'.repeat(4000)); })();
  ctx.db.exec('DELETE FROM t_gros');
  const before = placePerdue(ctx);
  assert.ok(before.freeBytes > 8 * 1024 * 1024, `place perdue : ${before.freeBytes}`);
  v = vacuumBase(ctx);
  assert.equal(v.done, true);
  assert.ok(v.after < before.freeBytes / 10);
  assert.ok(fs.statSync(`${ctx.config.dbFile}-wal`).size < 1024 * 1024, 'journal WAL replié après le VACUUM');
  const a = analyserBase(ctx);
  assert.ok(a.ms >= 0);
  assert.ok(ctx.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'sqlite_stat1'").get(), 'statistiques écrites');
});

test('requêtes lentes : comptées par texte SQL (jamais les valeurs), échantillon, journal au plus une fois par heure ; point du bilan', () => {
  const db = new Database(':memory:');
  const lines = [];
  const etat = surveillerLentes(db, { seuilMs: 0.000001, log: { warn: (...a) => lines.push(a.join(' ')) } });
  db.exec('CREATE TABLE t (x TEXT)');
  const ins = db.prepare('INSERT INTO t (x) VALUES (?)');
  for (let i = 0; i < 5; i++) ins.run(`secret-${i}`);
  db.prepare('SELECT   *\n FROM t WHERE x = ?').all('secret-1');
  const r = lentesResume(etat);
  assert.equal(r.actif, true);
  assert.ok(r.total >= 6);
  assert.ok(r.requetes.some((q) => q.sql === 'INSERT INTO t (x) VALUES (?)' && q.count === 5));
  assert.ok(r.requetes.some((q) => q.sql === 'SELECT * FROM t WHERE x = ?'));
  assert.equal(lines.length, 2, 'une ligne par requête et par heure');
  assert.ok(!lines.join('\n').includes('secret-'), 'aucune valeur liée dans le journal');
  // chaînage (pluck, raw) : la mesure reste branchée
  assert.equal(db.prepare('SELECT COUNT(*) FROM t').pluck().get(), 5);
  // échantillon 0,5 : seule une part des exécutions est mesurée
  const db2 = new Database(':memory:');
  let k = 0;
  const e2 = surveillerLentes(db2, { seuilMs: 0.000001, echantillon: 0.5, alea: () => (k++ % 2 ? 0.9 : 0.1) });
  for (let i = 0; i < 10; i++) db2.prepare('SELECT 1').get();
  assert.equal(e2.total, 5);
  // coupé (seuil 0) : rien n'est branché
  const db3 = new Database(':memory:');
  const p3 = db3.prepare;
  assert.equal(surveillerLentes(db3, { seuilMs: 0 }).actif, false);
  assert.equal(db3.prepare, p3);
  assert.equal(sqlCourt('a\n  b', 10), 'a b');
  // bilan de santé : point « db-slow » (informatif, jamais une alerte)
  const ctx = ctxDe({ SLOW_QUERY_MS: '0' });
  assert.match(check(ctx, 'db-slow').text, /coupé \(SLOW_QUERY_MS=0\)/);
  const ctx2 = ctxDe();
  assert.equal(ctx2.config.slowQueryMs, 50);
  assert.equal(check(ctx2, 'db-slow').level, 'ok');
  assert.ok(!WATCHED.includes('db-slow'));
  const ctx3 = ctxDe({ SLOW_QUERY_MS: '0.000001', SLOW_QUERY_SAMPLE: '1' });
  ctx3.db.prepare('SELECT COUNT(*) FROM entries').get();
  assert.match(check(ctx3, 'db-slow').text, /Requêtes lentes \(plus de 0\.000001 ms\) depuis le démarrage : \d+ ; la plus lente/);
  assert.equal(check(ctx3, 'tasks').level, 'ok');
});

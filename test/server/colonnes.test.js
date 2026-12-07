// Colonnes indexées tirées du JSON (2.13, BK11 ; migration 019) : montée depuis une base 2.12, idempotence des
// ALTER TABLE, garde-fous (JSON invalide, cartes), mêmes lignes qu'avant, index pris par les requêtes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { openDb, migrate, sansColonnesPresentes } from '../../server/db/index.js';
import { REQUETES, remplir, mesurer } from '../../scripts/mesure-colonnes.mjs';
import { startServer, party } from './helpers.js';

const MIG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'server', 'db', 'migrations');

/** Base telle qu'une 2.12 l'a laissée : migrations 001 à 016 seulement, enregistrées comme le fait migrate(). */
function base212(file) {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  for (const f of fs.readdirSync(MIG).filter((x) => x.endsWith('.sql') && x < '017').sort()) {
    db.exec(fs.readFileSync(path.join(MIG, f), 'utf8'));
    db.prepare('INSERT INTO _migrations VALUES (?, ?)').run(f, '2026-01-01T00:00:00.000Z');
  }
  return db;
}

test('montée depuis une base 2.12 : colonnes générées et index ajoutés, aucune donnée touchée, JSON invalide et cartes sans erreur', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-bk11-'));
  try {
    const file = path.join(dir, 'g.db');
    const old = base212(file);
    old.exec("INSERT INTO users (id, username, display_name, pass_hash, created_at) VALUES ('u1', 'u1', 'U1', 'x', '2026-01-01')");
    old.exec("INSERT INTO campaigns (id, name, settings, created_at) VALUES ('c1', 'C', '{}', '2026-01-01')");
    const ins = old.prepare("INSERT INTO entries (id, campaign_id, owner_id, type, title, body, data, visibility, created_at, updated_at) VALUES (?, 'c1', 'u1', ?, ?, '', ?, 'group', '2026-01-01', '2026-01-01')");
    ins.run('s1', 'session', 'Soirée', JSON.stringify({ status: 'live', date: '2026-02-03' }));
    ins.run('e1', 'event', 'Citation', JSON.stringify({ kind: 'quote' }));
    ins.run('m1', 'map', 'Carte', JSON.stringify({ status: 'drôle', board: { tokens: [] } }));
    ins.run('x1', 'note', 'Abîmée', '{pas du json');
    ins.run('x2', 'note', 'Vide', '');
    const before = old.prepare('SELECT id, data, version, updated_at FROM entries ORDER BY id').all();
    old.close();
    const db = openDb(file);
    const cols = db.prepare('PRAGMA table_xinfo(entries)').all().filter((c) => c.name.startsWith('data_'));
    assert.deepEqual(cols.map((c) => [c.name, c.hidden]), [['data_status', 2], ['data_date', 2], ['data_kind', 2]], 'colonnes générées virtuelles');
    const idx = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'entries' AND name IN ('idx_entries_status', 'idx_entries_date', 'idx_entries_kind')").all();
    assert.equal(idx.length, 3);
    assert.deepEqual(db.prepare('SELECT id, data, version, updated_at FROM entries ORDER BY id').all(), before, 'aucune donnée touchée');
    const v = Object.fromEntries(db.prepare('SELECT id, data_status, data_date, data_kind FROM entries').all().map((r) => [r.id, r]));
    assert.equal(v.s1.data_status, 'live');
    assert.equal(v.s1.data_date, '2026-02-03');
    assert.equal(v.e1.data_kind, 'quote');
    assert.equal(v.m1.data_status, null, 'carte : non calculée (JSON lourd)');
    assert.equal(v.x1.data_status, null, 'JSON invalide : NULL, pas d’erreur');
    assert.equal(v.x2.data_status, null);
    assert.equal(db.prepare('SELECT COUNT(*) n FROM entries').get().n, 5, 'SELECT sur toute la table sans erreur');
    assert.ok(db.prepare("SELECT 1 FROM _migrations WHERE name = '019_colonnes_indexees.sql'").get());
    assert.ok(db.prepare("SELECT 1 FROM _migrations WHERE name = '017_taches.sql'").get());
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('idempotence : un ALTER TABLE … ADD dont la colonne existe est sauté ; migration rejouée sans erreur', () => {
  const db = openDb(':memory:');
  const sql = fs.readFileSync(path.join(MIG, '019_colonnes_indexees.sql'), 'utf8');
  const cleaned = sansColonnesPresentes(db, sql);
  assert.doesNotMatch(cleaned, /^\s*ALTER TABLE/m, 'les trois ALTER sont retirés');
  assert.match(cleaned, /-- déjà présente : entries\.data_status/);
  assert.match(cleaned, /CREATE INDEX IF NOT EXISTS idx_entries_status/, 'le reste est gardé');
  db.exec(cleaned);
  // migration oubliée de _migrations (copie restaurée, deux processus) : rejouée sans erreur
  db.prepare("DELETE FROM _migrations WHERE name IN ('019_colonnes_indexees.sql', '016_compte_admin.sql', '013_campagnes.sql')").run();
  migrate(db);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM _migrations WHERE name IN ('019_colonnes_indexees.sql', '016_compte_admin.sql', '013_campagnes.sql')").get().n, 3);
  // une colonne absente est bien ajoutée ; commentaire ou texte sans ALTER intact
  const db2 = new Database(':memory:');
  db2.exec('CREATE TABLE t (a TEXT)');
  const out = sansColonnesPresentes(db2, '-- ALTER TABLE t ADD COLUMN a TEXT;\nALTER TABLE t ADD COLUMN a TEXT;\nALTER TABLE t ADD COLUMN b TEXT;\n  alter table "t" add "c" INTEGER DEFAULT 0;');
  assert.equal(out, '-- ALTER TABLE t ADD COLUMN a TEXT;\n-- déjà présente : t.a\nALTER TABLE t ADD COLUMN b TEXT;\n  alter table "t" add "c" INTEGER DEFAULT 0;');
  db2.exec(out);
  assert.deepEqual(db2.prepare('PRAGMA table_info(t)').all().map((c) => c.name), ['a', 'b', 'c']);
});

test('requêtes fréquentes : mêmes lignes qu’avec json_extract, et index pris (base remplie)', () => {
  const db = openDb(':memory:');
  const { cids } = remplir(db, { campagnes: 3, entrees: 400 });
  const res = mesurer(db, cids, { tours: 3 });
  assert.equal(res.length, REQUETES.length);
  for (const r of res) {
    assert.equal(r.memes, true, `mêmes lignes : ${r.nom}`);
    assert.match(r.plan, /idx_entries_(status|date|kind)/, `index pris : ${r.nom} (${r.plan})`);
  }
});

test('API : filtre « status » des listes (colonne indexée) et soirée en cours, comme avant', async () => {
  const srv = await startServer();
  try {
    const P = await party(srv);
    const B = `/api/campaigns/${P.cid}`;
    const mk = (title, data, type = 'session') => P.gm.post(`${B}/entries`, { type, title, visibility: 'group', data });
    await mk('Prévue', { status: 'planned', date: '2027-01-02' });
    await mk('Finie', { status: 'ended', date: '2026-01-02' });
    await mk('Quête ouverte', { status: 'open' }, 'quest');
    const planned = await P.gm.get(`${B}/entries?type=session&status=planned`);
    assert.deepEqual(planned.body.items.map((x) => x.title), ['Prévue']);
    const quests = await P.gm.get(`${B}/entries?type=quest,session&status=open`);
    assert.deepEqual(quests.body.items.map((x) => x.title), ['Quête ouverte']);
    const any = await P.gm.get(`${B}/entries?status=ended`);
    assert.deepEqual(any.body.items.map((x) => x.title), ['Finie'], 'sans type : expression d’avant, même résultat');
    const live = await P.gm.post(`${B}/sessions`, { title: 'Ce soir' });
    assert.ok([200, 201].includes(live.status), live.text);
    const poll = await P.julien.post(`${B}/polls`, { question: 'Q ?', options: ['a', 'b'] });
    assert.equal(poll.status, 201, 'la soirée en cours est trouvée par data_status');
  } finally {
    await srv.close();
  }
});

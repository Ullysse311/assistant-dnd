// Ouverture de la base SQLite et migrations
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const MIGRATIONS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

export function openDb(file = ':memory:') {
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  db.pragma('synchronous = NORMAL');
  migrate(db);
  return db;
}

export function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const done = new Set(db.prepare('SELECT name FROM _migrations').all().map((r) => r.name));
  const files = fs.readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(MIGRATIONS, f), 'utf8');
    // 2.13 (BK11) : transaction IMMEDIATE (verrou d'écriture pris d'abord) et nouvelle lecture de _migrations : deux
    // processus qui démarrent ensemble (mise à jour bleu/vert) n'appliquent jamais deux fois la même migration
    db.transaction(() => {
      if (db.prepare('SELECT 1 FROM _migrations WHERE name = ?').get(f)) return;
      db.exec(sansColonnesPresentes(db, sql));
      db.prepare('INSERT INTO _migrations (name, applied_at) VALUES (?, ?)').run(f, new Date().toISOString());
    }).immediate();
  }
}

/**
 * Migration idempotente (2.13, BK11) : SQLite n'a pas « ADD COLUMN IF NOT EXISTS » ; chaque instruction
 * « ALTER TABLE t ADD [COLUMN] c … ; » dont la colonne existe déjà (colonnes générées comprises : table_xinfo) est
 * retirée avant l'exécution. Rend le SQL à exécuter.
 */
export function sansColonnesPresentes(db, sql) {
  return String(sql).replace(/^[ \t]*ALTER\s+TABLE\s+"?(\w+)"?\s+ADD\s+(?:COLUMN\s+)?"?(\w+)"?[^;]*;/gim, (stmt, table, col) => {
    const cols = db.prepare(`PRAGMA table_xinfo("${table.replace(/"/g, '')}")`).all();
    return cols.some((c) => String(c.name).toLowerCase() === col.toLowerCase()) ? `-- déjà présente : ${table}.${col}` : stmt;
  });
}

/** JSON sûr : texte → objet. */
/**
 * Requête préparée gardée par base et par texte SQL (3.2) : pour les chemins chauds (chaque requête HTTP, chaque
 * connexion temps réel servie), au lieu de préparer le même texte à chaque appel. Seulement pour `get`, `all` et `run` :
 * jamais avec `pluck()`, `raw()`, `expand()`, `bind()` ni `iterate()`, qui changent ou occupent la requête partagée.
 * @param {any} db base better-sqlite3 @param {string} sql
 */
export function prep(db, sql) {
  let m = PREPAREES.get(db);
  if (!m) { m = new Map(); PREPAREES.set(db, m); }
  let s = m.get(sql);
  if (!s) { s = db.prepare(sql); m.set(sql, s); }
  return s;
}
const PREPAREES = new WeakMap();

export const parseJson = (s, def = {}) => { if (s == null || s === '') return def; try { return JSON.parse(s); } catch { return def; } };
export const toJson = (o) => JSON.stringify(o ?? {});

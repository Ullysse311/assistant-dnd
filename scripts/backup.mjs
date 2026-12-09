#!/usr/bin/env node
// Sauvegarde en ligne de la base SQLite (API backup de better-sqlite3), sûre pendant que le serveur tourne.
//
//   node scripts/backup.mjs                      copie DATA_DIR/grimoire.db vers DATA_DIR/backups/grimoire-AAAAMMJJ-HHMMSS.db
//   node scripts/backup.mjs --dest /chemin       écrit la copie dans un autre dossier
//   node scripts/backup.mjs --verify fichier.db  vérifie une copie (PRAGMA integrity_check) sans rien écrire
//   node scripts/backup.mjs --mark-offsite '<json>'  note la dernière copie rapatriée sur l'ordinateur de l'administrateur
//                                                (DATA_DIR/backups/offsite-copy.json ; écrit par scripts/serveur-distant.sh)
//   node scripts/backup.mjs --mark-hote '<json>'    note la dernière vérification de l'hôte (3.2 : deploy/durcir.sh --verifier ;
//                                                DATA_DIR/backups/hote.json, lu par le bilan de santé)
//   node scripts/backup.mjs --mark-maj '<json>'     note où en est une mise à jour (3.2 : deploy/update.sh ; DATA_DIR/backups/
//                                                maj-etat.json, lu par Réglages → Administration → Mise à jour)
//
// Sortie : une ligne JSON sur la sortie standard, par exemple
//   {"ok":true,"file":"/data/backups/grimoire-20261202-031500.db","bytes":1234567,"integrity":"ok",...}
// Code de sortie : 0 si tout va bien, 1 en cas d'erreur (message en français sur la sortie d'erreur et dans le JSON).
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';
import { loadConfig } from '../server/config.js';
import { writeOffsite } from '../server/services/offsite.js';
import { writeHote } from '../server/services/hote.js';
import { writeMajEtat } from '../server/services/maj.js';

const pad = (n) => String(n).padStart(2, '0');
/** Horodatage local (fuseau TZ du serveur) : AAAAMMJJ-HHMMSS */
export function stamp(d = new Date()) {
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

/** Vérifie un fichier de base : intégrité + quelques compteurs. Ne modifie rien. */
export function verify(file) {
  if (!fs.existsSync(file)) throw new Error(`Fichier introuvable : ${file}`);
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const rows = db.pragma('integrity_check');
    const integrity = rows.map((r) => r.integrity_check).join('; ');
    const hasTable = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
    const count = (t) => (hasTable(t) ? db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n : null);
    const migrations = hasTable('_migrations') ? db.prepare('SELECT name FROM _migrations ORDER BY name').all().map((r) => r.name) : [];
    return {
      integrity,
      migrations,
      counts: { users: count('users'), campaigns: count('campaigns'), characters: count('characters'), entries: count('entries'), assets: count('assets') },
    };
  } finally {
    db.close();
  }
}

/** Copie cohérente de la base, même pendant les écritures (WAL compris), puis vérification. */
export async function backup({ dbFile, destDir }) {
  if (!fs.existsSync(dbFile)) throw new Error(`Base introuvable : ${dbFile} (le serveur a-t-il déjà démarré une fois ?)`);
  fs.mkdirSync(destDir, { recursive: true });
  let dest = path.join(destDir, `grimoire-${stamp()}.db`);
  for (let i = 1; fs.existsSync(dest); i++) dest = path.join(destDir, `grimoire-${stamp()}-${i}.db`);
  const started = Date.now();
  const src = new Database(dbFile, { fileMustExist: true });
  try {
    src.pragma('busy_timeout = 10000');
    await src.backup(dest);
  } finally {
    src.close();
  }
  try {
    // La copie hérite du mode WAL : on la remet en journal classique pour obtenir un fichier unique et autonome.
    const copy = new Database(dest, { fileMustExist: true });
    try { copy.pragma('journal_mode = DELETE'); } finally { copy.close(); }
    fs.chmodSync(dest, 0o600);
    const check = verify(dest);
    if (check.integrity !== 'ok') throw new Error(`La copie est corrompue (integrity_check : ${check.integrity})`);
    return { ok: true, file: dest, bytes: fs.statSync(dest).size, durationMs: Date.now() - started, createdAt: new Date().toISOString(), ...check };
  } catch (e) {
    for (const f of [dest, `${dest}-wal`, `${dest}-shm`]) fs.rmSync(f, { force: true });
    throw e;
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      dest: { type: 'string' },
      verify: { type: 'string' },
      mark: { type: 'string' },
      'mark-offsite': { type: 'string' },
      'mark-hote': { type: 'string' },
      'mark-maj': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
    strict: true,
  });
  if (values.help) {
    process.stdout.write(`Utilisation :
  node scripts/backup.mjs [--dest <dossier>]   sauvegarde la base (par défaut dans DATA_DIR/backups)
  node scripts/backup.mjs --verify <fichier>   vérifie l'intégrité d'une copie
  node scripts/backup.mjs --mark '<json>'      note la dernière sauvegarde (DATA_DIR/backups/last-backup.json)
  node scripts/backup.mjs --mark-offsite '<json>'  note la dernière copie hors serveur (DATA_DIR/backups/offsite-copy.json)
`);
    return;
  }
  if (values.verify) {
    const file = path.resolve(values.verify);
    /** @type {Record<string, any>} */
    const out = { file, ...verify(file) };
    out.ok = out.integrity === 'ok';
    process.stdout.write(JSON.stringify(out) + '\n');
    if (!out.ok) { process.stderr.write(`Base corrompue : ${out.integrity}\n`); process.exitCode = 1; }
    return;
  }
  if (values.mark !== undefined) {
    // repère de la dernière sauvegarde, écrit par l'application elle-même (jamais par root dans son dossier)
    const config = loadConfig();
    let m;
    try { m = JSON.parse(values.mark); } catch { throw new Error('Repère illisible (JSON attendu).'); }
    const safe = {
      date: typeof m.date === 'string' && !Number.isNaN(Date.parse(m.date)) ? m.date : new Date().toISOString(),
      type: ['quotidienne', 'hebdomadaire', 'manuelle'].includes(m.type) ? m.type : null,
      archive: typeof m.archive === 'string' ? m.archive.slice(0, 500) : null,
      bytes: Number.isFinite(Number(m.bytes)) ? Number(m.bytes) : null,
      offsite: m.offsite === true || m.offsite === false ? m.offsite : null,
    };
    const file = path.join(config.backupsDir, 'last-backup.json');
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(safe) + '\n', { mode: 0o644, flag: 'wx' });
    fs.renameSync(tmp, file);
    process.stdout.write(JSON.stringify({ ok: true, file }) + '\n');
    return;
  }
  if (values['mark-offsite'] !== undefined) {
    // repère de la copie rapatriée sur l'ordinateur (scripts/serveur.mjs copie), écrit par l'application elle-même
    let m;
    try { m = JSON.parse(values['mark-offsite']); } catch { throw new Error('Repère illisible (JSON attendu).'); }
    const { file } = writeOffsite(loadConfig(), m);
    process.stdout.write(JSON.stringify({ ok: true, file }) + '\n');
    return;
  }
  /** @type {Array<[string, (cfg: any, m: any) => { file: string }]>} */
  const reperes = [['mark-hote', writeHote], ['mark-maj', writeMajEtat]];
  for (const [opt, write] of reperes) {
    const texte = /** @type {string | undefined} */ (values[opt]);
    if (texte === undefined) continue;
    // repères de deploy/durcir.sh et deploy/update.sh (3.2), écrits par l'application elle-même (jamais par root)
    let m;
    try { m = JSON.parse(texte); } catch { throw new Error('Repère illisible (JSON attendu).'); }
    const { file } = write(loadConfig(), m);
    process.stdout.write(JSON.stringify({ ok: true, file }) + '\n');
    return;
  }
  const config = loadConfig();
  const out = await backup({ dbFile: config.dbFile, destDir: values.dest ? path.resolve(values.dest) : config.backupsDir });
  process.stdout.write(JSON.stringify(out) + '\n');
}

const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  main().catch((e) => {
    const message = e?.code?.startsWith?.('ERR_PARSE_ARGS') ? `Option invalide (${e.message}). Voir --help.` : e?.message || String(e);
    const what = process.argv.includes('--verify') ? 'la vérification' : 'la sauvegarde';
    process.stderr.write(`Échec de ${what} : ${message}\n`);
    process.stdout.write(JSON.stringify({ ok: false, error: message }) + '\n');
    process.exitCode = 1;
  });
}

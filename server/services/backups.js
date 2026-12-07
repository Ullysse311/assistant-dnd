// Sauvegardes depuis l'appli (Réglages → Administration → Sauvegardes, QA 2.0 MJ-25) : réservées aux administrateurs.
//
// « Sauvegarder maintenant » produit, dans DATA_DIR/backups (le dossier où deploy/backup.sh fait sa copie de la base
// et laisse son repère last-backup.json), une archive grimoire-AAAAMMJJ-HHMMSS.tar.gz au MÊME format que les archives
// de deploy/backup.sh : MANIFEST.txt, grimoire.db (copie cohérente à chaud par l'API de sauvegarde de SQLite, intégrité
// vérifiée : scripts/backup.mjs), uploads/, secret et vapid.json. Seul deploy/.env manque (l'appli ne le lit pas) :
// deploy/restore.sh restaure donc une de ces archives telle quelle, en gardant le .env actuel. Les N plus récentes sont
// gardées (KEEP_APP_BACKUPS, 5 par défaut). Ces archives ne partent pas dans celles de backup.sh (dossier exclu).
// La restauration reste en ligne de commande (l'appli doit être arrêtée) : voir deploy/restore.sh.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppError, bad, conflict, notFound } from '../lib/errors.js';
import { logAdmin } from '../lib/audit.js';
import { writeTarGz } from '../lib/tar.js';
import { backup as copyDatabase, stamp } from '../../scripts/backup.mjs';
import { readOffsite } from './offsite.js';

/** Nom d'une archive de l'appli (aucun chemin, aucun autre fichier du dossier n'est jamais servi ni effacé). */
export const ARCHIVE_RE = /^grimoire-\d{8}-\d{6}(?:-\d{1,3})?\.tar\.gz$/;
const MIN_GAP_MS = 30_000;
let running = null;
let lastStart = 0;

const keepOf = (cfg) => { const n = Number(cfg.appBackupsKeep); return Number.isInteger(n) && n >= 1 ? Math.min(n, 50) : 5; };

/** Clé de tri chronologique : horodatage du nom, puis numéro d'ordre dans la même seconde (« -1 », « -2 »…). */
const sortKey = (name) => { const m = /^grimoire-(\d{8}-\d{6})(?:-(\d{1,3}))?\.tar\.gz$/.exec(name); return m ? `${m[1]}-${String(m[2] || 0).padStart(3, '0')}` : name; };

/** Archives de l'appli, les plus récentes d'abord : { name, bytes, createdAt }. */
export function listArchives(cfg) {
  if (!fs.existsSync(cfg.backupsDir)) return [];
  return fs.readdirSync(cfg.backupsDir).filter((f) => ARCHIVE_RE.test(f)).map((name) => {
    try {
      const st = fs.statSync(path.join(cfg.backupsDir, name));
      return st.isFile() ? { name, bytes: st.size, createdAt: st.mtime.toISOString() } : null;
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => sortKey(b.name).localeCompare(sortKey(a.name)));
}

/** Chemin d'une archive de l'appli, ou 404 (nom validé, fichier ordinaire, dans DATA_DIR/backups). */
export function archivePath(cfg, name) {
  const n = String(name || '');
  if (!ARCHIVE_RE.test(n)) throw notFound('Sauvegarde introuvable.');
  const file = path.join(cfg.backupsDir, n);
  if (path.dirname(file) !== path.resolve(cfg.backupsDir)) throw notFound('Sauvegarde introuvable.');
  let st;
  try { st = fs.lstatSync(file); } catch { throw notFound('Sauvegarde introuvable.'); }
  if (!st.isFile()) throw notFound('Sauvegarde introuvable.');
  return { file, bytes: st.size, mtime: st.mtime };
}

/** Fichiers envoyés (récursif), chemins relatifs à uploads/. */
function uploadsList(dir, rel = '') {
  const out = [];
  let list = [];
  try { list = fs.readdirSync(path.join(dir, rel), { withFileTypes: true }); } catch { return out; }
  for (const e of list) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push({ dir: true, rel: r }, ...uploadsList(dir, r));
    else if (e.isFile()) out.push({ rel: r });
  }
  return out;
}
const sizeOf = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };

/** Ce que contient la liste et l'écran : archives, rétention, dernier passage de deploy/backup.sh (repère). */
export function overview(ctx) {
  const cfg = ctx.config;
  let marker = null;
  try {
    const m = JSON.parse(fs.readFileSync(path.join(cfg.backupsDir, 'last-backup.json'), 'utf8'));
    if (m?.date && !Number.isNaN(Date.parse(m.date))) marker = { date: m.date, type: m.type || null, archive: m.archive ? path.basename(String(m.archive)) : null, bytes: Number(m.bytes) || null, offsite: m.offsite ?? null };
  } catch { /* deploy/backup.sh n'est jamais passé (ou installation de développement) */ }
  // copie rapatriée sur l'ordinateur de l'administrateur (scripts/serveur.mjs copie) et dernier test de restauration
  return { items: listArchives(cfg), keep: keepOf(cfg), running: !!running, server: marker, offsite: readOffsite(cfg) };
}

/**
 * « Sauvegarder maintenant » : copie cohérente de la base, archive au format de deploy/backup.sh, rotation, journal.
 * Une seule à la fois, et au plus une toutes les 30 s ; place libre vérifiée d'abord (au moins deux fois les données).
 */
export async function createBackup(ctx, admin) {
  const cfg = ctx.config;
  if (running) throw conflict('Une sauvegarde est déjà en cours.');
  const gap = Number.isFinite(Number(cfg.appBackupsGapMs)) ? Number(cfg.appBackupsGapMs) : MIN_GAP_MS; // 0 dans les tests
  const wait = lastStart + gap - Date.now();
  if (wait > 0) throw new AppError(429, 'rate_limited', 'Une sauvegarde vient d’être faite : réessaie dans quelques secondes.', { retryAfter: Math.ceil(wait / 1000) });
  lastStart = Date.now();
  running = (async () => {
    const started = Date.now();
    fs.mkdirSync(cfg.backupsDir, { recursive: true });
    const uploads = uploadsList(cfg.uploadsDir);
    const need = sizeOf(cfg.dbFile) + sizeOf(`${cfg.dbFile}-wal`) + uploads.filter((u) => !u.dir).reduce((n, u) => n + sizeOf(path.join(cfg.uploadsDir, u.rel)), 0);
    try {
      const st = fs.statfsSync(cfg.backupsDir);
      if (st.bavail * st.bsize < need * 2) throw new AppError(507, 'insufficient_storage', 'Place insuffisante pour une sauvegarde : libère de la place sur le serveur.');
    } catch (e) { if (e instanceof AppError) throw e; /* statfs indisponible : on tente */ }
    // dossier de préparation dans DATA_DIR/backups (même disque) : la copie de la base n'y est jamais vue comme une sauvegarde
    const stage = fs.mkdtempSync(path.join(cfg.backupsDir, '.preparation-'));
    let part = '';
    try {
      const db = await copyDatabase({ dbFile: cfg.dbFile, destDir: stage });
      let name = `grimoire-${stamp()}.tar.gz`;
      for (let i = 1; fs.existsSync(path.join(cfg.backupsDir, name)); i++) name = `grimoire-${stamp()}-${i}.tar.gz`;
      const dest = path.join(cfg.backupsDir, name);
      part = `${dest}.part`;
      const copie = JSON.stringify({ ok: true, bytes: db.bytes, integrity: db.integrity, migrations: db.migrations?.length ?? null, counts: db.counts });
      const manifest = ['Grimoire de la Guilde : sauvegarde', `date=${new Date().toISOString()}`, 'type=appli', `serveur=${os.hostname()}`, 'mode=appli',
        `version=${ctx.version || '-'}`, 'commit=-', `domaine=${(() => { try { return new URL(cfg.baseUrl).host; } catch { return '-'; } })()}`, `copie=${copie}`, ''].join('\n');
      /** @type {{ name: string, data?: string, file?: string, mode?: number, dir?: boolean }[]} */
      const entries = [{ name: 'MANIFEST.txt', data: manifest, mode: 0o600 }, { name: 'grimoire.db', file: db.file, mode: 0o600 }];
      if (fs.existsSync(cfg.uploadsDir)) {
        entries.push({ name: 'uploads', dir: true });
        for (const u of uploads) entries.push(u.dir ? { name: `uploads/${u.rel}`, dir: true } : { name: `uploads/${u.rel}`, file: path.join(cfg.uploadsDir, u.rel) });
      }
      for (const f of ['secret', 'vapid.json']) if (fs.existsSync(path.join(cfg.dataDir, f))) entries.push({ name: f, file: path.join(cfg.dataDir, f), mode: 0o600 });
      const out = await writeTarGz(part, entries);
      fs.renameSync(part, dest);
      part = '';
      fs.chmodSync(dest, 0o600);
      // rotation : seules les archives de l'appli (nom strict) sont concernées
      const keep = keepOf(cfg);
      const removed = listArchives(cfg).slice(keep).map((x) => x.name);
      for (const old of removed) fs.rmSync(path.join(cfg.backupsDir, old), { force: true });
      const result = { name, bytes: out.bytes, files: out.files, createdAt: new Date().toISOString(), durationMs: Date.now() - started, integrity: db.integrity, counts: db.counts, removed };
      logAdmin(ctx, admin?.id, 'backup_created', { detail: { name, bytes: out.bytes, removed: removed.length } });
      return result;
    } finally {
      if (part) fs.rmSync(part, { force: true });
      fs.rmSync(stage, { recursive: true, force: true });
    }
  })();
  try { return await running; } catch (e) {
    if (e instanceof AppError) throw e;
    ctx.log?.error?.('sauvegarde depuis l’appli', e?.message);
    throw bad(`La sauvegarde a échoué : ${e?.message || e}`, 'backup_failed');
  } finally { running = null; }
}

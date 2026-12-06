// Copie des sauvegardes hors du serveur (2.2.1, lot « Serveur serein ») : repère de la dernière copie rapatriée sur
// l'ordinateur de l'administrateur par « node scripts/serveur.mjs copie », avec le résultat du dernier test de
// restauration fait sur cette copie. Écrit par scripts/backup.mjs --mark-offsite (lancé sur le serveur par
// serveur-distant.sh, sous le compte de l'appli), lu par le bilan de santé et l'écran Sauvegardes.
// Fichier : DATA_DIR/backups/offsite-copy.json. Aucun secret : nom de l'archive, taille, empreinte, compteurs.
import fs from 'node:fs';
import path from 'node:path';

export const OFFSITE_FILE = 'offsite-copy.json';
/** Une copie est en retard au-delà de 72 h ; un test de restauration réussi vaut 45 jours. */
export const OFFSITE_LATE_H = 72;
export const RESTORE_LATE_D = 45;

const isDate = (d) => typeof d === 'string' && d.length <= 40 && !Number.isNaN(Date.parse(d));
const str = (s, n) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f]/g, ' ').slice(0, n) : null); // eslint-disable-line no-control-regex
const num = (n) => (Number.isFinite(Number(n)) && Number(n) >= 0 ? Math.round(Number(n)) : null);

/** Résultat de test de restauration nettoyé (ou null). */
export function cleanRestore(t) {
  if (!t || typeof t !== 'object' || !isDate(t.date)) return null;
  const counts = {};
  for (const k of ['users', 'campaigns', 'characters', 'entries', 'assets']) if (num(t.counts?.[k]) != null) counts[k] = num(t.counts[k]);
  return {
    date: t.date, ok: t.ok === true, archive: str(t.archive && path.posix.basename(String(t.archive)), 120), version: str(t.version, 40),
    counts, migrations: num(t.migrations), uploads: num(t.uploads), app: str(t.app, 40), error: t.ok === true ? null : str(t.error, 300),
  };
}

/**
 * Repère nettoyé d'une copie rapatriée. prev : repère précédent (son test de restauration est gardé si le nouveau
 * repère n'en apporte pas). Lève si la date manque.
 */
export function cleanOffsite(m, prev = null) {
  if (!m || typeof m !== 'object' || !isDate(m.date)) throw new Error('Repère de copie illisible (date attendue).');
  return {
    date: m.date,
    archive: str(m.archive && path.posix.basename(String(m.archive)), 120),
    bytes: num(m.bytes),
    sha256: typeof m.sha256 === 'string' && /^[0-9a-f]{64}$/.test(m.sha256) ? m.sha256 : null,
    dest: str(m.dest, 60) || null,
    restoreTest: cleanRestore(m.restoreTest) || prev?.restoreTest || null,
  };
}

/** Dernier repère de copie hors serveur, ou null. */
export function readOffsite(cfg) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(cfg.backupsDir, OFFSITE_FILE), 'utf8'));
    return cleanOffsite(m);
  } catch { return null; }
}

/** Écrit le repère (fichier remplacé d'un coup). Rend le chemin. */
export function writeOffsite(cfg, m) {
  fs.mkdirSync(cfg.backupsDir, { recursive: true });
  const safe = cleanOffsite(m, readOffsite(cfg));
  const file = path.join(cfg.backupsDir, OFFSITE_FILE);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(safe) + '\n', { mode: 0o644, flag: 'wx' });
  fs.renameSync(tmp, file);
  return { file, marker: safe };
}

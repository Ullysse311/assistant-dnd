// 3.2 (lot 8, AD3) : restauration ciblée depuis une sauvegarde, sans toucher au reste.
// Ce qui peut revenir :
//   - une ENTRÉE (supprimée, vidée de la corbeille, ou abîmée) : elle reprend son état de la sauvegarde, avec ses
//     lecteurs (`custom`), ses commentaires et les entrées qui y étaient rattachées et qui manquent aujourd'hui ;
//   - une FICHE de personnage : à la date d'une sauvegarde (même supprimée depuis), ou à une date du journal de la fiche
//     (BK4, sans sauvegarde : `source: 'journal'`) ; le geste passe par la fiche (révision, journal, annulable) ;
//   - une CAMPAGNE : rendue comme une NOUVELLE campagne « Nom (sauvegarde du …) » par l'export et l'import d'archive de
//     campagne déjà éprouvés (services/campaignarchive.js) : la campagne actuelle n'est pas touchée, l'administrateur
//     garde ou archive celle qu'il veut.
// Chaque restauration : aperçu des différences d'abord (rien n'est écrit), puis, confirmée, une sauvegarde automatique
// juste avant (services/backups.js createBackup), l'écriture en une transaction, et une ligne au journal d'administration.
// Lecture d'une sauvegarde : l'archive de l'appli (DATA_DIR/backups, format de deploy/backup.sh) est lue SANS modifier
// backups.js : la base qu'elle contient est extraite dans DATA_DIR/tmp/restauration/<nom>/ (gardée une heure, effacée
// ensuite) et ouverte à part ; la base en service n'est jamais remplacée.
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { AppError, bad, notFound } from '../lib/errors.js';
import { str, oneOf } from '../lib/validate.js';
import { now } from '../lib/ids.js';
import { logAdmin } from '../lib/audit.js';
import { readTarGz } from '../lib/tar.js';
import { parseJson, toJson } from '../db/index.js';
import { archivePath, listArchives, createBackup } from './backups.js';
import { buildArchive, startImport, appendChunk, previewImport, applyImport, CHUNK } from './campaignarchive.js';
import { saveSheetAs } from './characters.js';
import { etatApres, evenementA } from './journal-fiche.js';
import { invalidateNames } from './entries.js';

export const GENRES = Object.freeze(['entry', 'character', 'campaign']);
const GARDE_MS = 3600_000;
const MAX_DB = 4 * 1024 * 1024 * 1024;

const cacheDir = (cfg) => path.join(cfg.dataDir, 'tmp', 'restauration');

/** Efface les bases extraites depuis plus d'une heure. */
export function purgerExtraits(cfg) {
  let list = [];
  try { list = fs.readdirSync(cacheDir(cfg)); } catch { return; }
  for (const d of list) {
    try { if (Date.now() - fs.statSync(path.join(cacheDir(cfg), d)).mtimeMs > GARDE_MS) fs.rmSync(path.join(cacheDir(cfg), d), { recursive: true, force: true }); } catch { /* */ }
  }
}

/** Extrait d'une archive les fichiers dont le nom passe `garder(nom)` vers `dest/<nom>`. */
async function extraire(file, dest, garder) {
  const pris = [];
  await readTarGz(file, ({ name }) => {
    if (name.includes('..') || name.startsWith('/') || !garder(name)) return null;
    const out = path.join(dest, name);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    const fd = fs.openSync(out, 'w', 0o600);
    pris.push(name);
    return { push: (b) => fs.writeSync(fd, b), done: () => fs.closeSync(fd) };
  }, { maxBytes: MAX_DB * 2 });
  return pris;
}

/**
 * Ouvre la base d'une sauvegarde de l'appli (lecture seule par défaut) : { db, dir, file, name, at, close() }.
 * Lecture locale propre au chantier (archives de l'appli en clair). À l'intégration du lot 8, le corps passera par
 * `ouvrirSauvegarde(fichier, { cle, dossierTemp })` de `backups.js` (chantier sauvegarde-hote : .tar.gz, .db.gz, .db et
 * copies `.chiffre`, base en lecture seule, `fermer()`) ; `ecriture` copiera alors `s.db` (`db.backup(cible)`) avant
 * `fermer()`. Nom distinct pour que les deux puissent cohabiter dans ce fichier.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} name
 * @param {{ ecriture?: boolean }} [o]
 */
export async function ouvrirBaseSauvegarde(ctx, name, { ecriture = false } = {}) {
  const { file, mtime } = archivePath(ctx.config, name);
  purgerExtraits(ctx.config);
  const dir = path.join(cacheDir(ctx.config), `${name.replace(/\.tar\.gz$/, '')}-${Math.round(mtime.getTime() / 1000)}`);
  const base = path.join(dir, 'grimoire.db');
  if (!fs.existsSync(base)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
      const pris = await extraire(file, dir, (n) => n === 'grimoire.db');
      if (!pris.length) throw bad('Cette sauvegarde ne contient pas de base de données.', 'backup_no_db');
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      if (e instanceof AppError) throw e;
      throw bad(`Sauvegarde illisible : ${e?.message || e}`, 'backup_unreadable');
    }
  }
  fs.utimesSync(dir, new Date(), new Date());
  // une copie en écriture (campagne : accords d'export posés) ; sinon la base extraite, en lecture seule
  let cible = base;
  if (ecriture) { cible = path.join(dir, `travail-${process.pid}-${Date.now()}.db`); fs.copyFileSync(base, cible); }
  const db = new Database(cible, { readonly: !ecriture, fileMustExist: true });
  // horodatage du nom : heure locale du serveur (scripts/backup.mjs stamp())
  const at = (() => { const m = /^grimoire-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(name); return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString() : mtime.toISOString(); })();
  return { db, dir, file, name, at, close: () => { try { db.close(); } catch { /* */ } if (ecriture) fs.rmSync(cible, { force: true }); } };
}

const colonnes = (db, table) => { try { return db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name); } catch { return []; } };
/** Colonnes communes à la table de la sauvegarde et à celle d'aujourd'hui (une sauvegarde plus ancienne en a moins). */
const communes = (a, b, table) => { const x = new Set(colonnes(a, table)); return colonnes(b, table).filter((c) => x.has(c)); };
const tableExiste = (db, t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);

// ------------------------------------------------------------ inventaire

/**
 * Ce qu'une sauvegarde permet de rendre : campagnes (présentes ou non aujourd'hui), entrées absentes ou à la corbeille
 * aujourd'hui, personnages supprimés depuis ou modifiés depuis. Jamais le contenu des entrées : titres, types, auteurs.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} name
 * @param {{ campaignId?: string }} [q]
 */
export async function inventaire(ctx, name, { campaignId } = {}) {
  const s = await ouvrirBaseSauvegarde(ctx, name);
  try {
    const b = s.db;
    const campaigns = b.prepare('SELECT id, name, created_at AS createdAt, archived_at AS archivedAt, (SELECT COUNT(*) FROM entries e WHERE e.campaign_id = c.id) AS entries, (SELECT COUNT(*) FROM characters h WHERE h.campaign_id = c.id) AS characters FROM campaigns c ORDER BY name COLLATE NOCASE').all()
      .map((c) => ({ ...c, archivedAt: c.archivedAt || null, existsNow: !!ctx.db.prepare('SELECT 1 FROM campaigns WHERE id = ?').get(c.id) }));
    const cid = campaignId ? String(campaignId) : null;
    const where = cid ? 'WHERE e.campaign_id = ?' : '';
    const args = cid ? [cid] : [];
    const curEntry = ctx.db.prepare('SELECT deleted_at, updated_at FROM entries WHERE id = ?');
    const entries = [];
    for (const e of b.prepare(`SELECT e.id, e.campaign_id AS campaignId, e.type, e.title, e.visibility, e.owner_id AS ownerId, u.display_name AS ownerName, e.updated_at AS updatedAt, e.deleted_at AS deletedAt
        FROM entries e LEFT JOIN users u ON u.id = e.owner_id ${where} ORDER BY e.updated_at DESC`).iterate(...args)) {
      if (e.deletedAt) continue; // déjà à la corbeille dans la sauvegarde : rien à rendre
      const cur = curEntry.get(e.id);
      const etatNow = !cur ? 'missing' : cur.deleted_at ? 'trashed' : cur.updated_at !== e.updatedAt ? 'changed' : null;
      if (etatNow !== 'missing' && etatNow !== 'trashed') continue;
      entries.push({ ...e, now: etatNow });
      if (entries.length >= 300) break;
    }
    const curChar = ctx.db.prepare('SELECT updated_at FROM characters WHERE id = ?');
    const characters = b.prepare(`SELECT h.id, h.campaign_id AS campaignId, h.name, h.owner_id AS ownerId, u.display_name AS ownerName, h.updated_at AS updatedAt FROM characters h LEFT JOIN users u ON u.id = h.owner_id ${cid ? 'WHERE h.campaign_id = ?' : ''} ORDER BY h.name COLLATE NOCASE`).all(...args)
      .map((h) => { const cur = curChar.get(h.id); return { ...h, now: !cur ? 'missing' : cur.updated_at !== h.updatedAt ? 'changed' : 'same' }; })
      .filter((h) => h.now !== 'same');
    return { name: s.name, at: s.at, campaigns, entries, characters };
  } finally { s.close(); }
}

// ------------------------------------------------------------ entrée

const CHAMPS_ENTREE = ['type', 'title', 'body', 'data', 'visibility', 'collab', 'parent_id', 'pinned'];
function diffLignes(avant, apres, champs) {
  const out = [];
  for (const k of champs) {
    const a = avant ? avant[k] ?? null : null, b = apres ? apres[k] ?? null : null;
    if (String(a) !== String(b)) out.push({ field: k, before: a === null ? null : String(a).slice(0, 400), after: b === null ? null : String(b).slice(0, 400) });
  }
  return out;
}
/** Entrées rattachées (descendants) dans la sauvegarde, la racine comprise, 500 au plus. */
const famille = (b, id) => b.prepare(`WITH RECURSIVE d(id, n) AS (SELECT ?, 0 UNION SELECT e.id, d.n + 1 FROM entries e JOIN d ON e.parent_id = d.id WHERE d.n < 20)
  SELECT e.* FROM entries e JOIN d ON d.id = e.id LIMIT 500`).all(id);

function planEntree(ctx, b, id) {
  const racine = b.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
  if (!racine) throw notFound('Cette entrée n’est pas dans la sauvegarde.');
  if (!ctx.db.prepare('SELECT 1 FROM campaigns WHERE id = ?').get(racine.campaign_id)) throw bad('La campagne de cette entrée n’existe plus : rends d’abord la campagne.', 'campaign_missing');
  const rows = famille(b, racine.id);
  const cur = ctx.db.prepare('SELECT * FROM entries WHERE id = ?');
  const user = ctx.db.prepare('SELECT 1 FROM users WHERE id = ?');
  // la racine revient toujours (remise en état) ; un descendant seulement s'il manque aujourd'hui
  const lignes = rows.filter((r) => r.id === racine.id || !cur.get(r.id)).filter((r) => user.get(r.owner_id));
  const actuelle = cur.get(racine.id) || null;
  return { racine, lignes, actuelle, changes: diffLignes(actuelle && !actuelle.deleted_at ? actuelle : null, racine, CHAMPS_ENTREE), trashed: !!actuelle?.deleted_at };
}

function appliquerEntree(ctx, b, plan) {
  const cols = communes(b, ctx.db, 'entries').filter((c) => !['data_status', 'data_date', 'data_kind'].includes(c));
  const ids = new Set(plan.lignes.map((r) => r.id));
  // INSERT ou UPDATE séparés, jamais « INSERT … ON CONFLICT DO UPDATE » : la clause de conflit d'une instruction
  // s'impose aux déclencheurs, et celui de l'index de recherche (022, « INSERT OR IGNORE INTO search_docs ») échouait
  // alors pour une entrée encore à la corbeille (vu par le scénario e2e)
  const insert = ctx.db.prepare(`INSERT INTO entries (${cols.join(', ')}) VALUES (${cols.map((c) => '@' + c).join(', ')})`);
  const update = ctx.db.prepare(`UPDATE entries SET ${cols.filter((c) => c !== 'id').map((c) => `${c} = @${c}`).join(', ')} WHERE id = @id`);
  const ins = { run: (row) => (update.run(row).changes ? null : insert.run(row)) };
  const parents = ctx.db.prepare('SELECT 1 FROM entries WHERE id = ?');
  let n = 0;
  // parents d'abord (famille() rend la racine puis les niveaux suivants)
  for (const r of plan.lignes) {
    const row = Object.fromEntries(cols.map((c) => [c, r[c] ?? null]));
    row.deleted_at = null; if ('deleted_by' in row) row.deleted_by = null;
    if (row.parent_id && !ids.has(row.parent_id) && !parents.get(row.parent_id)) row.parent_id = null;
    row.version = Number(ctx.db.prepare('SELECT version FROM entries WHERE id = ?').get(r.id)?.version ?? r.version ?? 1) + 1;
    row.updated_at = now();
    ins.run(row); n++;
  }
  const users = new Set(ctx.db.prepare('SELECT id FROM users').all().map((u) => u.id));
  const copie = (table, cle) => {
    if (!tableExiste(b, table)) return 0;
    const c = communes(b, ctx.db, table);
    if (!c.length) return 0;
    const st = ctx.db.prepare(`INSERT OR IGNORE INTO ${table} (${c.join(', ')}) VALUES (${c.map((x) => '@' + x).join(', ')})`);
    let k = 0;
    for (const id of ids) for (const r of b.prepare(`SELECT * FROM ${table} WHERE ${cle} = ?`).all(id)) {
      if (r.user_id && !users.has(r.user_id)) continue;
      if (r.author_id && !users.has(r.author_id)) continue;
      k += st.run(Object.fromEntries(c.map((x) => [x, r[x] ?? null]))).changes;
    }
    return k;
  };
  const acl = copie('entry_acl', 'entry_id');
  const comments = copie('comments', 'entry_id');
  // liens dont les deux bouts existent
  let links = 0;
  if (tableExiste(b, 'entry_links')) {
    const st = ctx.db.prepare('INSERT OR IGNORE INTO entry_links (from_id, to_id, kind) VALUES (?, ?, ?)');
    for (const id of ids) for (const l of b.prepare('SELECT from_id, to_id, kind FROM entry_links WHERE from_id = ? OR to_id = ?').all(id, id)) {
      if (parents.get(l.from_id) && parents.get(l.to_id)) links += st.run(l.from_id, l.to_id, l.kind).changes;
    }
  }
  return { entries: n, acl, comments, links };
}

// ------------------------------------------------------------ fiche

const ficheActuelle = (ctx, id) => ctx.db.prepare('SELECT * FROM characters WHERE id = ?').get(String(id || ''));
/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} b base de la sauvegarde (null : source « journal »)
 * @param {any} id
 * @param {{ source: string, at?: any }} o
 */
function planFiche(ctx, b, id, { source, at }) {
  const actuelle = ficheActuelle(ctx, id) || null;
  let cible, quand;
  if (source === 'journal') {
    if (!actuelle) throw notFound('Personnage introuvable.');
    const iso = str(at, { name: 'date', min: 10, max: 40 });
    if (Number.isNaN(Date.parse(iso))) throw bad('Date invalide.', 'bad_date');
    const ev = evenementA(ctx, actuelle.id, new Date(iso).toISOString());
    if (!ev) throw bad('Le journal de la fiche ne remonte pas jusqu’à cette date.', 'journal_too_old');
    const st = etatApres(ctx, actuelle.id, ev.id);
    if (!st || st.approx) throw bad('Ce moment n’est plus gardé en détail : choisis-en un plus récent.', 'journal_compacted');
    cible = { ...actuelle, sheet: toJson(st.sheet) };
    quand = ev.created_at;
  } else {
    const r = b.prepare('SELECT * FROM characters WHERE id = ?').get(String(id || ''));
    if (!r) throw notFound('Ce personnage n’est pas dans la sauvegarde.');
    if (!ctx.db.prepare('SELECT 1 FROM campaigns WHERE id = ?').get(r.campaign_id)) throw bad('La campagne de ce personnage n’existe plus : rends d’abord la campagne.', 'campaign_missing');
    if (!ctx.db.prepare('SELECT 1 FROM users WHERE id = ?').get(r.owner_id)) throw bad('Le joueur de ce personnage n’existe plus.', 'owner_missing');
    cible = r; quand = null;
  }
  const a = actuelle ? parseJson(actuelle.sheet) : null, c = parseJson(cible.sheet);
  const champs = ['name', 'level', 'hp', 'ac', 'xp', 'gold'];
  const val = (s, k) => (s == null ? null : k === 'level' ? (Array.isArray(s.classes) ? s.classes.reduce((n, x) => n + (Number(x.level) || 0), 0) : s.level ?? null) : k === 'hp' ? s.hp?.current ?? s.hp ?? null : k === 'gold' ? s.money?.gp ?? s.gold ?? null : s[k] ?? null);
  const changes = champs.map((k) => ({ field: k, before: val(a, k), after: val(c, k) })).filter((x) => JSON.stringify(x.before) !== JSON.stringify(x.after));
  const total = a ? Object.keys({ ...a, ...c }).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(c[k])).length : Object.keys(c).length;
  return { actuelle, cible, quand, changes, total };
}

function appliquerFiche(ctx, b, plan, admin) {
  if (plan.actuelle) {
    const actor = { userId: admin.id, user: admin, campaignId: plan.actuelle.campaign_id, role: 'gm', isGm: false };
    const i18n = { fr: { q: 'Restaurée par l’administration', d: plan.quand ? `état du ${plan.quand.slice(0, 16).replace('T', ' ')}` : 'depuis une sauvegarde' }, en: { q: 'Restored by the administration', d: plan.quand ? `state of ${plan.quand.slice(0, 16).replace('T', ' ')}` : 'from a backup' } };
    const lang = admin.lang === 'en' ? 'en' : 'fr';
    saveSheetAs(ctx, actor, plan.actuelle, parseJson(plan.cible.sheet), { q: i18n[lang].q, d: i18n[lang].d, i18n, kind: 'revert' });
    return { characters: 1, created: 0 };
  }
  const cols = communes(b, ctx.db, 'characters');
  const row = Object.fromEntries(cols.map((c) => [c, plan.cible[c] ?? null]));
  row.updated_at = now();
  ctx.db.prepare(`INSERT INTO characters (${cols.join(', ')}) VALUES (${cols.map((c) => '@' + c).join(', ')})`).run(row);
  ctx.hub?.publish(plan.cible.campaign_id, { kind: 'character', id: plan.cible.id, action: 'created' });
  return { characters: 1, created: 1 };
}

// ------------------------------------------------------------ campagne

/**
 * Campagne de la sauvegarde → archive de campagne → import préparé (aperçu) ; appliquée seulement si `avantEcriture`
 * est donnée : elle est appelée juste avant l'écriture (sauvegarde automatique), quand tout ce qui se lit dans la
 * sauvegarde a déjà été lu (la rotation des sauvegardes peut effacer celle d'où l'on restaure).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {any} name
 * @param {any} cid
 * @param {{ avantEcriture?: null | (() => Promise<string | null>), nom?: any }} [o]
 */
async function campagneDepuis(ctx, admin, name, cid, { avantEcriture = null, nom } = {}) {
  const s = await ouvrirBaseSauvegarde(ctx, name, { ecriture: true });
  let archive = null, token = null;
  try {
    const c = s.db.prepare('SELECT id, name FROM campaigns WHERE id = ?').get(String(cid || ''));
    if (!c) throw notFound('Cette campagne n’est pas dans la sauvegarde.');
    // restauration sur le même serveur : tout le contenu revient (accords d'export posés dans la COPIE de travail)
    if (tableExiste(s.db, 'export_consents')) s.db.prepare('INSERT OR IGNORE INTO export_consents (campaign_id, user_id, granted_at) SELECT ?, id, ? FROM users').run(c.id, now());
    // fichiers de la campagne : extraits de l'archive à côté de la base
    const assets = tableExiste(s.db, 'assets') ? new Set(s.db.prepare('SELECT id FROM assets WHERE campaign_id = ?').all(c.id).map((a) => a.id)) : new Set();
    const up = path.join(s.dir, `uploads-${process.pid}-${Date.now()}`);
    fs.mkdirSync(up, { recursive: true });
    if (assets.size) await extraire(s.file, up, (n) => n.startsWith('uploads/') && assets.has(n.slice(8)));
    const bctx = { db: s.db, config: { ...ctx.config, uploadsDir: path.join(up, 'uploads') }, version: ctx.version, log: ctx.log };
    archive = await buildArchive(/** @type {any} */ (bctx), { id: admin.id, username: admin.username, displayName: admin.displayName, isAdmin: true }, c.id);
    fs.rmSync(up, { recursive: true, force: true });
    const actuelle = ctx.db.prepare('SELECT id, name, (SELECT COUNT(*) FROM entries WHERE campaign_id = campaigns.id) AS entries, (SELECT COUNT(*) FROM characters WHERE campaign_id = campaigns.id) AS characters FROM campaigns WHERE id = ?').get(c.id) || null;
    const size = fs.statSync(archive.file).size;
    token = startImport(ctx, admin, { size }).token;
    const fd = fs.openSync(archive.file, 'r');
    try {
      const buf = Buffer.alloc(CHUNK);
      for (let off = 0; off < size;) { const n = fs.readSync(fd, buf, 0, CHUNK, off); appendChunk(ctx, admin, token, off, Buffer.from(buf.subarray(0, n))); off += n; }
    } finally { fs.closeSync(fd); }
    const apercu = await previewImport(ctx, admin, token);
    const nomFinal = str(nom || `${c.name} (sauvegarde du ${s.at.slice(0, 10)})`, { name: 'nom', min: 1, max: 120 });
    if (!avantEcriture) return { campaign: { id: c.id, name: c.name }, current: actuelle, counts: apercu.counts, people: apercu.people.map((p) => ({ username: p.username, displayName: p.displayName, matched: !!p.match })), warnings: apercu.warnings, newName: nomFinal };
    const backupBefore = await avantEcriture();
    const people = Object.fromEntries(apercu.people.filter((p) => p.match).map((p) => [p.ref, p.match.id]));
    const out = applyImport(ctx, admin, token, { people, name: nomFinal });
    token = null;
    return { campaign: { id: c.id, name: c.name }, restored: out, backupBefore };
  } finally {
    archive?.remove?.();
    if (token) { try { fs.rmSync(path.join(ctx.config.dataDir, 'tmp', 'campaign-imports', token), { recursive: true, force: true }); } catch { /* */ } }
    s.close();
  }
}

// ------------------------------------------------------------ aperçu et application

/**
 * Aperçu (rien n'est écrit) : { kind, id, name, …, changes } selon le genre.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {{ name?: any, kind?: any, id?: any, source?: any, at?: any, newName?: any }} input
 */
export async function apercu(ctx, admin, input = {}) {
  const kind = oneOf(input.kind, GENRES, { name: 'genre' });
  const source = input.source === 'journal' && kind === 'character' ? 'journal' : 'backup';
  if (kind === 'campaign') return { kind, name: String(input.name || ''), ...(await campagneDepuis(ctx, admin, input.name, input.id, { nom: input.newName })) };
  if (source === 'journal') {
    const p = planFiche(ctx, null, input.id, { source, at: input.at });
    return { kind, source, id: p.actuelle.id, title: p.actuelle.name, at: p.quand, exists: true, changes: p.changes, changed: p.total };
  }
  const s = await ouvrirBaseSauvegarde(ctx, input.name);
  try {
    if (kind === 'entry') {
      const p = planEntree(ctx, s.db, input.id);
      return { kind, source, name: s.name, at: s.at, id: p.racine.id, title: p.racine.title, type: p.racine.type, exists: !!p.actuelle, trashed: p.trashed, changes: p.changes, attached: p.lignes.length - 1 };
    }
    const p = planFiche(ctx, s.db, input.id, { source });
    return { kind, source, name: s.name, at: s.at, id: p.cible.id, title: p.cible.name, exists: !!p.actuelle, changes: p.changes, changed: p.total };
  } finally { s.close(); }
}

/** Sauvegarde automatique juste avant : faite, ou une sauvegarde de moins de 30 s existe déjà (429 : on la garde). */
async function sauvegardeAvant(ctx, admin) {
  try { return (await createBackup(ctx, admin)).name; } catch (e) {
    if (e?.status === 429) return listArchives(ctx.config)[0]?.name || null;
    throw new AppError(409, 'restore_backup_failed', `Restauration annulée : la sauvegarde automatique a échoué (${e?.message || e}).`);
  }
}

/**
 * Restaure (confirmé) : sauvegarde automatique, écriture en une transaction, journal.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {{ name?: any, kind?: any, id?: any, source?: any, at?: any, newName?: any }} input
 */
export async function restaurer(ctx, admin, input = {}) {
  const kind = oneOf(input.kind, GENRES, { name: 'genre' });
  const source = input.source === 'journal' && kind === 'character' ? 'journal' : 'backup';
  if (source === 'backup') archivePath(ctx.config, input.name); // 404 avant toute sauvegarde automatique
  if (kind === 'campaign') {
    const r = await campagneDepuis(ctx, admin, input.name, input.id, { avantEcriture: () => sauvegardeAvant(ctx, admin), nom: input.newName });
    logAdmin(ctx, admin.id, 'restore_campaign', { campaignId: r.restored.id, detail: { from: String(input.name), source: r.campaign.id, campaignName: r.restored.name, backupBefore: r.backupBefore } });
    return { ok: true, kind, backupBefore: r.backupBefore, campaign: r.restored };
  }
  if (source === 'journal') {
    const p = planFiche(ctx, null, input.id, { source, at: input.at });
    const avant = await sauvegardeAvant(ctx, admin);
    const out = ctx.db.transaction(() => appliquerFiche(ctx, null, p, admin))();
    logAdmin(ctx, admin.id, 'restore_character', { targetUserId: p.actuelle.owner_id, campaignId: p.actuelle.campaign_id, detail: { characterName: p.actuelle.name, source: 'journal', at: p.quand, backupBefore: avant } });
    return { ok: true, kind, source, backupBefore: avant, ...out };
  }
  // la base de la sauvegarde est extraite AVANT la sauvegarde automatique : la rotation peut effacer l'archive source
  const s = await ouvrirBaseSauvegarde(ctx, input.name);
  try {
    if (kind === 'entry') {
      planEntree(ctx, s.db, input.id); // erreurs (absente, campagne disparue) avant toute sauvegarde automatique
      const avant = await sauvegardeAvant(ctx, admin);
      const p = planEntree(ctx, s.db, input.id);
      const out = ctx.db.transaction(() => appliquerEntree(ctx, s.db, p))();
      invalidateNames(ctx);
      ctx.hub?.publish(p.racine.campaign_id, { kind: 'entry', id: p.racine.id, type: p.racine.type, action: p.actuelle ? 'updated' : 'created' });
      logAdmin(ctx, admin.id, 'restore_entry', { targetUserId: p.racine.owner_id, campaignId: p.racine.campaign_id, detail: { from: s.name, title: p.racine.title, type: p.racine.type, ...out, backupBefore: avant } });
      return { ok: true, kind, backupBefore: avant, ...out };
    }
    planFiche(ctx, s.db, input.id, { source });
    const avant = await sauvegardeAvant(ctx, admin);
    const p = planFiche(ctx, s.db, input.id, { source });
    const out = ctx.db.transaction(() => appliquerFiche(ctx, s.db, p, admin))();
    logAdmin(ctx, admin.id, 'restore_character', { targetUserId: p.cible.owner_id, campaignId: p.cible.campaign_id, detail: { from: s.name, characterName: p.cible.name, ...out, backupBefore: avant } });
    return { ok: true, kind, backupBefore: avant, ...out };
  } finally { s.close(); }
}

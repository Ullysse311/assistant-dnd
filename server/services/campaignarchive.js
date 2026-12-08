// Exporter une campagne vers un autre serveur, l'importer sur un autre Grimoire (2.6, lot 5, A8).
//
// L'archive est un .tar.gz (lib/tar.js) : manifest.json (résumé lisible), campaign.json (toutes les données) et
// files/<identifiant> (fichiers envoyés). Elle est faite par le MJ ou l'administrateur, mot de passe redemandé.
//
// Vie privée : ce que la table ou les MJ voient déjà part toujours (pages publiées, entrées montrées au MJ, jets
// publics ou « au MJ », combats, contenu maison, XP) ; ce qui est privé à un membre (notes privées ou partagées à une
// liste, personnages, jets privés, lignes et voiles, fichiers privés, préférences d'affichage) ne part qu'avec son
// accord, donné dans ses réglages de la campagne (table export_consents, shared/campagnes.js). Celui qui exporte vaut
// accord pour ses propres données. Jamais : clés et webhook de la campagne, invitations, écrans de table, notifications,
// journal d'activité, historique des versions, demandes de jet en cours, bilans anonymes, quotas et compteurs d'IA,
// votes d'un sondage secret (2.10 : le sondage part sans décompte), ni adresse électronique ni mot de passe des comptes.
//
// Import (administrateur du serveur d'arrivée) : envoi par morceaux (aucun réglage du mandataire HTTP à toucher),
// aperçu (campagne, nombres, personnes et compte proposé pour chacune), puis import : chaque personne de l'archive est
// rattachée à un compte existant ou à un compte créé (l'administrateur lui donne ensuite un lien de réinitialisation).
// Tous les identifiants sont renouvelés ; tout est validé avant la moindre écriture.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { newId, newToken, now } from '../lib/ids.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { str } from '../lib/validate.js';
import { logAdmin } from '../lib/audit.js';
import { writeTarGz, readTarGz } from '../lib/tar.js';
import { parseJson, toJson } from '../db/index.js';
import { ROLES, VISIBILITIES } from '../lib/perms.js';
import { checkSettings } from './campaigns.js';
import { TYPES, invalidateNames } from './entries.js';
import { jsonDonneesPret } from '../schemas/index.js';
import { normalize as hbNormalize, HB_KINDS } from './homebrew.js';
import { sniff, MIMES } from './assets.js';
import { createUser } from './users.js';
import { exportEntry, exportRoll, exportAsset, exportComment, archiveName, remapIds, freeUsername } from '../../shared/campagnes.js';
import { pourArchive, depuisArchive } from './journal-fiche.js'; // 3.1 (BK4) : journal des fiches et des combats

export const FORMAT = 'grimoire-campaign';
export const FORMAT_V = 1;

/** Colonnes reprises par table (rien d'autre ne part : une colonne ajoutée plus tard reste sur le serveur). */
const COLS = {
  entries: ['id', 'owner_id', 'type', 'title', 'body', 'data', 'visibility', 'collab', 'parent_id', 'session_id', 'character_id', 'pinned', 'version', 'created_at', 'updated_at', 'revealed_at'],
  acl: ['entry_id', 'user_id'],
  links: ['from_id', 'to_id', 'kind'],
  comments: ['id', 'entry_id', 'author_id', 'body', 'created_at', 'updated_at', 'vis', 'acl'],
  votes: ['entry_id', 'user_id', 'value', 'created_at'],
  characters: ['id', 'owner_id', 'name', 'sheet', 'status', 'share_group', 'share_gm', 'theme', 'version', 'created_at', 'updated_at'],
  dice: ['id', 'user_id', 'character_id', 'label', 'expr', 'result', 'visibility', 'created_at'],
  combats: ['id', 'state', 'status', 'version', 'created_by', 'created_at', 'updated_at'],
  homebrew: ['id', 'kind', 'slug', 'data', 'published', 'version', 'created_by', 'created_at', 'updated_at'],
  xp: ['id', 'batch_id', 'character_id', 'character_name', 'owner_id', 'actor_id', 'actor_name', 'amount', 'reason', 'session_id', 'expedition_id', 'log_id', 'created_at', 'removed_at', 'removed_by'],
  safety: ['user_id', 'lines', 'veils', 'updated_at'],
  gifts: ['id', 'from_user', 'from_character', 'to_user', 'to_character', 'kind', 'payload', 'note', 'debt_id', 'debt_before', 'status', 'received_character', 'received_item', 'created_at', 'answered_at'],
  assets: ['id', 'owner_id', 'mime', 'size', 'sha256', 'name', 'visibility', 'entry_id', 'created_at'],
  members: ['user_id', 'role', 'joined_at', 'prefs'],
};
const pick = (row, cols) => Object.fromEntries(cols.map((c) => [c, row[c] ?? null]));
const tmpDir = (cfg) => path.join(cfg.dataDir, 'tmp');

// ------------------------------------------------------------ export

/** Qui peut exporter : un MJ de la campagne ou un administrateur. */
function exporterOf(ctx, user, cid) {
  const c = ctx.db.prepare('SELECT * FROM campaigns WHERE id = ?').get(String(cid || ''));
  if (!c) throw notFound('Campagne introuvable.');
  const role = ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(c.id, user.id)?.role || null;
  if (!user.isAdmin) {
    if (!role) throw notFound('Campagne introuvable.');
    if (role !== 'gm') throw forbidden('Réservé au MJ.');
  }
  return { c, member: !!role };
}

/** Données de l'archive (sans les fichiers) : ce qui part, selon les accords. */
export function collect(ctx, user, cid) {
  const { c, member } = exporterOf(ctx, user, cid);
  const consent = new Set(ctx.db.prepare('SELECT user_id FROM export_consents WHERE campaign_id = ?').all(c.id).map((r) => r.user_id));
  if (member) consent.add(user.id); // celui qui exporte vaut accord pour ses propres données
  const all = (sql, ...p) => ctx.db.prepare(sql).all(...p);
  const entries = all('SELECT * FROM entries WHERE campaign_id = ? ORDER BY created_at', c.id).filter((e) => exportEntry(e, consent));
  const eids = new Set(entries.map((e) => e.id));
  // une entrée dont le parent ne part pas est détachée (le lien de parenté resterait vide)
  const entryRows = entries.map((e) => ({ ...pick(e, COLS.entries), parent_id: e.parent_id && eids.has(e.parent_id) ? e.parent_id : null }));
  const inE = (id) => eids.has(id);
  // revue serveur (2.10) : un vote secret ne dit le choix de personne, même au MJ qui exporte ; ses votes restent ici
  // (le sondage part, sans décompte)
  const secretPolls = new Set(entries.filter((e) => e.type === 'poll' && parseJson(e.data).secret !== false).map((e) => e.id));
  const members = all('SELECT * FROM memberships WHERE campaign_id = ?', c.id);
  const characters = all('SELECT * FROM characters WHERE campaign_id = ?', c.id).filter((h) => consent.has(h.owner_id));
  const cids = new Set(characters.map((h) => h.id));
  const data = {
    format: FORMAT, v: FORMAT_V, exportedAt: now(), version: ctx.version || null,
    campaign: { id: c.id, name: c.name, settings: (({ secret: _s, ...rest }) => rest)(parseJson(c.settings)), createdAt: c.created_at, archivedAt: c.archived_at || null },
    members: members.map((m) => ({ ...pick(m, COLS.members), prefs: consent.has(m.user_id) ? m.prefs : '{}' })),
    entries: entryRows.map((e) => ({ ...e, character_id: e.character_id && cids.has(e.character_id) ? e.character_id : null })),
    acl: all('SELECT a.* FROM entry_acl a JOIN entries e ON e.id = a.entry_id WHERE e.campaign_id = ?', c.id).filter((a) => inE(a.entry_id)).map((a) => pick(a, COLS.acl)),
    links: all('SELECT l.* FROM entry_links l JOIN entries e ON e.id = l.from_id WHERE e.campaign_id = ?', c.id).filter((l) => inE(l.from_id) && inE(l.to_id)).map((l) => pick(l, COLS.links)),
    comments: all('SELECT k.* FROM comments k JOIN entries e ON e.id = k.entry_id WHERE e.campaign_id = ?', c.id).filter((k) => inE(k.entry_id) && exportComment(k, consent)).map((k) => pick(k, COLS.comments)),
    votes: all('SELECT v.* FROM votes v JOIN entries e ON e.id = v.entry_id WHERE e.campaign_id = ?', c.id).filter((v) => inE(v.entry_id) && !secretPolls.has(v.entry_id)).map((v) => pick(v, COLS.votes)),
    characters: characters.map((h) => pick(h, COLS.characters)),
    dice: all('SELECT * FROM dice_rolls WHERE campaign_id = ?', c.id).filter((d) => exportRoll(d, consent)).map((d) => ({ ...pick(d, COLS.dice), character_id: d.character_id && cids.has(d.character_id) ? d.character_id : null })),
    combats: all('SELECT * FROM combats WHERE campaign_id = ?', c.id).map((x) => pick(x, COLS.combats)),
    homebrew: all('SELECT * FROM homebrew WHERE campaign_id = ?', c.id).map((x) => pick(x, COLS.homebrew)),
    xp: all('SELECT * FROM xp_awards WHERE campaign_id = ?', c.id).map((x) => pick(x, COLS.xp)),
    safety: all('SELECT * FROM safety_limits WHERE campaign_id = ?', c.id).filter((x) => consent.has(x.user_id)).map((x) => pick(x, COLS.safety)),
    gifts: all('SELECT * FROM gifts WHERE campaign_id = ?', c.id).filter((g) => consent.has(g.from_user)).map((x) => pick(x, COLS.gifts)),
    assets: all('SELECT * FROM assets WHERE campaign_id = ?', c.id).filter((a) => exportAsset(a, consent)).map((a) => ({ ...pick(a, COLS.assets), entry_id: a.entry_id && eids.has(a.entry_id) ? a.entry_id : null })),
    // 3.1 (BK4, JO11) : journal des personnages exportés et des combats, objets non identifiés donnés par le MJ
    journal: pourArchive(ctx, c.id, cids),
  };
  // personnes citées (auteurs, membres, propriétaires) : identifiant, nom affiché, langue, rôle ; ni adresse ni mot de passe
  const refs = new Set();
  const add = (x) => { if (x) refs.add(x); };
  for (const m of data.members) add(m.user_id);
  for (const e of data.entries) add(e.owner_id);
  for (const a of data.acl) add(a.user_id);
  for (const k of data.comments) add(k.author_id);
  for (const v of data.votes) add(v.user_id);
  for (const h of data.characters) add(h.owner_id);
  for (const d of data.dice) add(d.user_id);
  for (const x of data.combats) add(x.created_by);
  for (const x of data.homebrew) add(x.created_by);
  for (const x of data.xp) { add(x.owner_id); add(x.actor_id); add(x.removed_by); }
  for (const x of data.safety) add(x.user_id);
  for (const g of data.gifts) { add(g.from_user); add(g.to_user); }
  for (const a of data.assets) add(a.owner_id);
  const roles = new Map(members.map((m) => [m.user_id, m.role]));
  data.people = [...refs].map((id) => ctx.db.prepare('SELECT id, username, display_name, lang FROM users WHERE id = ?').get(id)).filter(Boolean)
    .map((u) => ({ ref: u.id, username: u.username, displayName: u.display_name, lang: u.lang, role: roles.get(u.id) || null, consent: consent.has(u.id) }));
  const known = new Set(data.people.map((p) => p.ref));
  // une ligne qui citerait un compte disparu ne part pas (elle ne pourrait pas être rattachée)
  data.votes = data.votes.filter((v) => known.has(v.user_id));
  data.acl = data.acl.filter((a) => known.has(a.user_id));
  return { c, data, consent };
}

/** Résumé lisible de l'archive (manifest.json et aperçu). */
function counts(data) {
  return { entries: data.entries.length, characters: data.characters.length, homebrew: data.homebrew.length, files: data.assets.length, dice: data.dice.length, combats: data.combats.length, members: data.members.length };
}

/**
 * Fait l'archive dans DATA_DIR/tmp et rend { file, name, bytes } ; à effacer après l'envoi (remove()). Journalisée
 * (qui, quelle campagne, accords donnés et manquants).
 */
export async function buildArchive(ctx, user, cid) {
  const { c, data } = collect(ctx, user, cid);
  fs.mkdirSync(tmpDir(ctx.config), { recursive: true });
  const file = path.join(tmpDir(ctx.config), `export-${newId()}.tar.gz`);
  const consentGiven = data.people.filter((p) => p.role && p.consent).map((p) => p.displayName);
  const consentMissing = data.people.filter((p) => p.role && !p.consent).map((p) => p.displayName);
  const manifest = { format: FORMAT, v: FORMAT_V, exportedAt: data.exportedAt, version: data.version, exportedBy: { username: user.username, displayName: user.displayName }, campaign: { name: c.name }, counts: counts(data), consent: { given: consentGiven, missing: consentMissing } };
  const entries = [
    { name: 'manifest.json', data: JSON.stringify(manifest, null, 2) },
    { name: 'campaign.json', data: JSON.stringify(data) },
    ...data.assets.map((a) => ({ name: `files/${a.id}`, file: path.join(ctx.config.uploadsDir, a.id), mode: 0o640 })),
  ];
  const out = await writeTarGz(file, entries);
  logAdmin(ctx, user.id, 'campaign_exported', { campaignId: c.id, detail: { campaignName: c.name, bytes: out.bytes, ...manifest.counts, consentMissing } });
  return { file, name: archiveName(c.name), bytes: out.bytes, remove: () => { try { fs.unlinkSync(file); } catch { /* déjà effacée */ } } };
}

// ------------------------------------------------------------ import : envoi par morceaux

export const CHUNK = 4 * 1024 * 1024;
const TOKEN_RE = /^[A-Za-z0-9_-]{20,64}$/;
const importsDir = (cfg) => path.join(tmpDir(cfg), 'campaign-imports');
const KEEP_MS = 6 * 3600 * 1000;
const maxBytesOf = (cfg) => (Number(cfg.campaignImportMaxMb) > 0 ? Number(cfg.campaignImportMaxMb) : 2048) * 1024 * 1024;

/** Imports abandonnés depuis plus de 6 h : effacés. */
export function purgeImports(cfg) {
  const dir = importsDir(cfg);
  let list = [];
  try { list = fs.readdirSync(dir); } catch { return; }
  for (const d of list) {
    try { if (Date.now() - fs.statSync(path.join(dir, d)).mtimeMs > KEEP_MS) fs.rmSync(path.join(dir, d), { recursive: true, force: true }); } catch { /* */ }
  }
}
function slot(ctx, admin, token) {
  if (!TOKEN_RE.test(String(token || ''))) throw notFound('Import introuvable ou expiré.');
  const dir = path.join(importsDir(ctx.config), token);
  let meta;
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')); } catch { throw notFound('Import introuvable ou expiré.'); }
  if (meta.owner !== admin.id) throw notFound('Import introuvable ou expiré.');
  return { dir, meta, archive: path.join(dir, 'archive.tar.gz') };
}
const saveMeta = (s) => fs.writeFileSync(path.join(s.dir, 'meta.json'), JSON.stringify(s.meta));

/**
 * Commence un import : taille annoncée (bornée par MAX_CAMPAIGN_IMPORT_MB), jeton de l'envoi.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {{ size?: number }} [options]
 */
export function startImport(ctx, admin, { size } = {}) {
  purgeImports(ctx.config);
  const n = Number(size);
  const max = maxBytesOf(ctx.config);
  if (!Number.isInteger(n) || n <= 0) throw bad('Taille de l’archive invalide.');
  if (n > max) throw new AppError(413, 'too_large', `Archive trop grosse : ${Math.round(max / 1024 / 1024)} Mo au plus (réglage MAX_CAMPAIGN_IMPORT_MB du serveur).`);
  const token = newToken(24);
  const dir = path.join(importsDir(ctx.config), token);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(dir, 'archive.tar.gz'), '', { mode: 0o600 });
  saveMeta({ dir, meta: { owner: admin.id, size: n, received: 0, createdAt: now() } });
  return { token, chunk: CHUNK, size: n };
}
/** Un morceau, à sa place (offset = octets déjà reçus) ; rend le total reçu. */
export function appendChunk(ctx, admin, token, offset, buf) {
  const s = slot(ctx, admin, token);
  if (!Buffer.isBuffer(buf) || !buf.length) throw bad('Morceau vide.');
  if (buf.length > CHUNK) throw new AppError(413, 'too_large', 'Morceau trop gros.');
  if (Number(offset) !== s.meta.received) throw new AppError(409, 'conflict', 'Morceau inattendu : reprends l’envoi.', { received: s.meta.received });
  if (s.meta.received + buf.length > s.meta.size) throw bad('L’archive dépasse la taille annoncée.');
  fs.appendFileSync(s.archive, buf);
  s.meta.received += buf.length;
  saveMeta(s);
  return { received: s.meta.received, size: s.meta.size };
}
export function cancelImport(ctx, admin, token) {
  const s = slot(ctx, admin, token);
  fs.rmSync(s.dir, { recursive: true, force: true });
  return { ok: true };
}

// ------------------------------------------------------------ import : lecture et validation

const LIMITS = { journal: 2000000, entries: 100000, characters: 2000, comments: 200000, dice: 500000, combats: 20000, homebrew: 5000, xp: 100000, assets: 20000, members: 1000, people: 2000, json: 512 * 1024 * 1024, file: 512 * 1024 * 1024 };
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const ID = /^[A-Za-z0-9]{12}$/;
const archiveError = (msg) => new AppError(400, 'bad_archive', msg);

/** Lit l'archive reçue : campaign.json en mémoire, fichiers dans le dossier de l'import (vérifiés : format, empreinte). */
async function readArchive(ctx, s) {
  if (s.meta.received !== s.meta.size) throw bad('Archive incomplète : l’envoi n’est pas terminé.');
  const filesDir = path.join(s.dir, 'files');
  fs.rmSync(filesDir, { recursive: true, force: true });
  fs.mkdirSync(filesDir, { recursive: true });
  let json = null, manifest = null;
  const got = new Map(); // identifiant → { size, sha256, mime }
  try {
    await readTarGz(s.archive, ({ name, size }) => {
      if (name === 'campaign.json' || name === 'manifest.json') {
        if (size > LIMITS.json) throw archiveError('Archive de campagne trop volumineuse.');
        const parts = [];
        return { push: (b) => parts.push(Buffer.from(b)), done: () => { const t = Buffer.concat(parts).toString('utf8'); if (name === 'campaign.json') json = t; else manifest = t; } };
      }
      const m = /^files\/([A-Za-z0-9]{12})$/.exec(name);
      if (!m) return null;
      if (size > LIMITS.file) throw archiveError('Fichier trop volumineux dans l’archive.');
      const fd = fs.openSync(path.join(filesDir, m[1]), 'w', 0o640);
      const h = crypto.createHash('sha256');
      let head = Buffer.alloc(0);
      return {
        push: (b) => { fs.writeSync(fd, b); h.update(b); if (head.length < 16) head = Buffer.concat([head, b.subarray(0, 16)]); },
        done: () => { fs.closeSync(fd); got.set(m[1], { size, sha256: h.digest('hex'), mime: sniff(head.length >= 12 ? head : Buffer.concat([head, Buffer.alloc(12)])) }); },
      };
    }, { maxBytes: maxBytesOf(ctx.config) * 4 });
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw archiveError(e?.message || 'Archive illisible.');
  }
  if (!json) throw archiveError('Ce fichier n’est pas une archive de campagne du Grimoire.');
  let data;
  try { data = JSON.parse(json); } catch { throw archiveError('Archive de campagne illisible (campaign.json).'); }
  if (!isObj(data) || data.format !== FORMAT) throw archiveError('Ce fichier n’est pas une archive de campagne du Grimoire.');
  if (data.v !== FORMAT_V) throw archiveError('Archive faite par une version plus récente du Grimoire : mets d’abord ce serveur à jour.');
  return { data, manifest: parseJson(manifest, null), got, filesDir };
}

/** Vérifie la forme de l'archive (listes, tailles, identifiants) avant toute écriture ; rend des messages d'alerte. */
function checkData(data, got) {
  const lists = ['people', 'members', 'entries', 'acl', 'links', 'comments', 'votes', 'characters', 'dice', 'combats', 'homebrew', 'xp', 'safety', 'gifts', 'assets'];
  for (const k of lists) {
    if (data[k] === undefined) data[k] = [];
    if (!Array.isArray(data[k]) || !data[k].every(isObj)) throw archiveError(`Archive de campagne abîmée (${k}).`);
    if (LIMITS[k] && data[k].length > LIMITS[k]) throw archiveError(`Archive de campagne trop volumineuse (${k}).`);
  }
  if (!isObj(data.campaign) || typeof data.campaign.name !== 'string') throw archiveError('Archive de campagne abîmée (campaign).');
  // 3.1 (BK4) : journal facultatif (archives d'avant la 3.1 : absent)
  if (data.journal !== undefined) {
    if (!isObj(data.journal)) throw archiveError('Archive de campagne abîmée (journal).');
    for (const k of ['evenements', 'instantanes', 'inconnus']) {
      const v = data.journal[k];
      if (v !== undefined && (!Array.isArray(v) || !v.every(isObj) || v.length > LIMITS.journal)) throw archiveError(`Archive de campagne abîmée (journal.${k}).`);
    }
  }
  const people = new Set();
  for (const p of data.people) {
    if (!ID.test(String(p.ref)) || typeof p.username !== 'string') throw archiveError('Archive de campagne abîmée (people).');
    people.add(p.ref);
  }
  const who = (id, k) => { if (id != null && !people.has(id)) throw archiveError(`Archive de campagne abîmée (${k} : compte inconnu).`); };
  for (const m of data.members) { who(m.user_id, 'members'); if (!ROLES.includes(m.role)) throw archiveError('Archive de campagne abîmée (members).'); }
  if (!data.members.some((m) => m.role === 'gm')) throw archiveError('Archive de campagne abîmée : aucun MJ.');
  for (const e of data.entries) {
    who(e.owner_id, 'entries');
    if (!ID.test(String(e.id)) || !TYPES.includes(e.type) || !VISIBILITIES.includes(e.visibility)) throw archiveError('Archive de campagne abîmée (entries).');
  }
  for (const h of data.characters) { who(h.owner_id, 'characters'); if (!ID.test(String(h.id)) || !['active', 'retired', 'dead'].includes(h.status)) throw archiveError('Archive de campagne abîmée (characters).'); }
  for (const k of data.comments) who(k.author_id, 'comments');
  for (const v of data.votes) who(v.user_id, 'votes');
  for (const a of data.acl) who(a.user_id, 'acl');
  for (const d of data.dice) who(d.user_id, 'dice');
  for (const x of data.safety) who(x.user_id, 'safety');
  for (const g of data.gifts) { who(g.from_user, 'gifts'); who(g.to_user, 'gifts'); }
  for (const h of data.homebrew) if (!HB_KINDS.includes(h.kind)) throw archiveError('Archive de campagne abîmée (homebrew).');
  const warnings = [];
  for (const a of data.assets) {
    who(a.owner_id, 'assets');
    const f = got.get(a.id);
    if (!f) { warnings.push({ code: 'file_missing', id: a.id, name: a.name || a.id }); continue; }
    if (f.sha256 !== a.sha256 || !f.mime || !MIMES[f.mime]) warnings.push({ code: 'file_bad', id: a.id, name: a.name || a.id });
  }
  return warnings;
}

/** Aperçu : ce que contient l'archive et le compte proposé pour chaque personne (même identifiant, sinon nouveau compte). */
export async function previewImport(ctx, admin, token) {
  const s = slot(ctx, admin, token);
  const { data, manifest, got } = await readArchive(ctx, s);
  const warnings = checkData(data, got);
  fs.writeFileSync(path.join(s.dir, 'campaign.json'), JSON.stringify(data));
  s.meta.read = true; s.meta.warnings = warnings;
  saveMeta(s);
  const people = data.people.map((p) => {
    const u = ctx.db.prepare('SELECT id, username, display_name, disabled FROM users WHERE username = ?').get(String(p.username));
    return { ref: p.ref, username: p.username, displayName: String(p.displayName || p.username).slice(0, 60), role: ROLES.includes(p.role) ? p.role : null, consent: !!p.consent, match: u ? { id: u.id, username: u.username, displayName: u.display_name, disabled: !!u.disabled } : null };
  });
  return {
    token, campaign: { name: data.campaign.name.slice(0, 120), archivedAt: data.campaign.archivedAt || null, ruleset: isObj(data.campaign.settings) ? data.campaign.settings.ruleset || null : null },
    exportedAt: data.exportedAt || null, exportedBy: manifest?.exportedBy?.displayName || null, version: data.version || null,
    counts: counts(data), people, warnings, consentMissing: Array.isArray(manifest?.consent?.missing) ? manifest.consent.missing.map(String).slice(0, 100) : [],
  };
}

/** Texte JSON d'une colonne : objet ou liste re-sérialisé (sinon la valeur par défaut). */
const jsonCol = (v, def = '{}', max = 5 * 1024 * 1024) => {
  const o = typeof v === 'string' ? parseJson(v, null) : v;
  if (o == null || typeof o !== 'object') return def;
  const t = JSON.stringify(o);
  if (t.length > max) throw archiveError('Archive de campagne abîmée (donnée trop volumineuse).');
  return t;
};
const text = (v, max) => (v == null ? null : String(v).slice(0, max));
const intOr = (v, d = 0) => (Number.isInteger(Number(v)) ? Number(v) : d);
const isoOr = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : now());
const isoOrNull = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);

/**
 * Importe la campagne lue à l'aperçu. people : { ref: identifiant d'un compte existant | 'new' } (sans choix : le
 * compte du même identifiant, sinon un nouveau compte). Rend la campagne créée et les comptes créés.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {string} token
 * @param {{ people?: Record<string, any>, name?: string }} [options]
 */
export function applyImport(ctx, admin, token, { people: choice = {}, name } = {}) {
  const s = slot(ctx, admin, token);
  if (!s.meta.read) throw bad('Fais d’abord l’aperçu de l’archive.');
  const data = JSON.parse(fs.readFileSync(path.join(s.dir, 'campaign.json'), 'utf8'));
  const filesDir = path.join(s.dir, 'files');
  const nm = str(name || data.campaign.name, { name: 'nom', min: 1, max: 120 });
  const settings = checkSettings(isObj(data.campaign.settings) ? data.campaign.settings : {}, { creating: true });
  // contenu maison validé d'abord (aucune écriture si une fiche est invalide)
  const hb = data.homebrew.map((h, i) => {
    try { return { ...h, data: hbNormalize(h.kind, parseJson(typeof h.data === 'string' ? h.data : JSON.stringify(h.data))) }; } catch (e) { throw archiveError(`Fiche maison n° ${i + 1} : ${e.message}`); }
  });
  // personnes → comptes
  const users = new Map(); // ref → id
  const toCreate = [];
  const taken = new Set(ctx.db.prepare('SELECT username FROM users').all().map((r) => r.username));
  for (const p of data.people) {
    const c = choice[p.ref];
    if (c && c !== 'new') {
      const u = ctx.db.prepare('SELECT id FROM users WHERE id = ?').get(String(c));
      if (!u) throw notFound('Utilisateur introuvable.');
      users.set(p.ref, u.id);
    } else if (!c && ctx.db.prepare('SELECT id FROM users WHERE username = ?').get(String(p.username))) {
      users.set(p.ref, ctx.db.prepare('SELECT id FROM users WHERE username = ?').get(String(p.username)).id);
    } else {
      const username = freeUsername(p.username, taken);
      taken.add(username);
      toCreate.push({ ref: p.ref, username, displayName: String(p.displayName || p.username).slice(0, 60) || username, lang: p.lang === 'en' ? 'en' : 'fr' });
    }
  }
  // deux personnes de l'archive sur un même compte : leurs adhésions fusionnent (le rôle le plus fort reste)
  const cid = newId();
  const map = new Map([[String(data.campaign.id || ''), cid]]);
  const fresh = (old) => { if (!map.has(old)) map.set(old, newId()); return map.get(old); };
  for (const k of ['entries', 'characters', 'comments', 'dice', 'combats', 'homebrew', 'xp', 'gifts', 'assets']) for (const r of data[k]) if (r.id) fresh(String(r.id));
  const okFiles = data.assets.filter((a) => !(s.meta.warnings || []).some((w) => w.id === a.id) && fs.existsSync(path.join(filesDir, String(a.id))));
  const created = [];
  const moved = [];
  /** @type {import('../schemas/index.js').Ecart[]} */
  const ecarts = []; // data d'entrées hors schéma (BK3) : importées telles quelles (mises à niveau), seulement rapportées
  try {
    ctx.db.transaction(() => {
      // une entrée peut citer une soirée écrite après elle : clés étrangères vérifiées à la fin de la transaction
      ctx.db.pragma('defer_foreign_keys = ON');
      for (const p of toCreate) {
        const u = createUser(ctx, { username: p.username, displayName: p.displayName, password: newToken(24), lang: p.lang });
        users.set(p.ref, u.id);
        created.push({ id: u.id, username: u.username, displayName: u.displayName });
      }
      for (const [ref, id] of users) map.set(ref, id);
      const R = (v) => remapIds(v, map);
      const U = (ref) => (ref ? users.get(ref) ?? null : null);
      ctx.db.prepare('INSERT INTO campaigns (id, name, settings, created_at, created_by, archived_at, archived_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(cid, nm, R(toJson(settings)), isoOr(data.campaign.createdAt), admin.id, isoOrNull(data.campaign.archivedAt), data.campaign.archivedAt ? admin.id : null);
      const rank = { gm: 0, player: 1, guest: 2 };
      const roles = new Map();
      for (const m of data.members) {
        const uid = U(m.user_id);
        const cur = roles.get(uid);
        if (!cur || rank[m.role] < rank[cur.role]) roles.set(uid, { role: m.role, joined: isoOr(m.joined_at), prefs: R(jsonCol(m.prefs)) });
      }
      for (const [uid, m] of roles) ctx.db.prepare('INSERT INTO memberships (campaign_id, user_id, role, joined_at, prefs) VALUES (?, ?, ?, ?, ?)').run(cid, uid, m.role, m.joined, m.prefs);
      for (const h of data.characters) {
        ctx.db.prepare('INSERT INTO characters (id, campaign_id, owner_id, name, sheet, status, share_group, share_gm, theme, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(map.get(h.id), cid, U(h.owner_id), text(h.name, 120) || '?', R(jsonCol(h.sheet)), h.status, ['full', 'status', 'name'].includes(h.share_group) ? h.share_group : 'status', ['full', 'status'].includes(h.share_gm) ? h.share_gm : 'full', text(h.theme, 60), Math.max(1, intOr(h.version, 1)), isoOr(h.created_at), isoOr(h.updated_at));
      }
      const eids = new Set(data.entries.map((e) => e.id));
      const insE = ctx.db.prepare(`INSERT INTO entries (id, campaign_id, owner_id, type, title, body, data, visibility, collab, parent_id, session_id, character_id, pinned, version, created_at, updated_at, revealed_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const e of parentsFirst(data.entries, eids)) {
        const ref = (id) => (id && map.has(id) && eids.has(id) ? map.get(id) : null);
        insE.run(map.get(e.id), cid, U(e.owner_id), e.type, text(e.title, 300) || '', R(text(e.body, 200000) || ''), jsonDonneesPret(e.type, R(jsonCol(e.data)), ecarts), e.visibility, e.collab ? 1 : 0, ref(e.parent_id), ref(e.session_id),
          e.character_id && map.has(e.character_id) && data.characters.some((h) => h.id === e.character_id) ? map.get(e.character_id) : null, e.pinned ? 1 : 0, Math.max(1, intOr(e.version, 1)), isoOr(e.created_at), isoOr(e.updated_at), isoOrNull(e.revealed_at));
      }
      for (const a of data.acl) if (eids.has(a.entry_id)) ctx.db.prepare('INSERT OR IGNORE INTO entry_acl (entry_id, user_id) VALUES (?, ?)').run(map.get(a.entry_id), U(a.user_id));
      for (const l of data.links) if (eids.has(l.from_id) && eids.has(l.to_id)) ctx.db.prepare('INSERT OR IGNORE INTO entry_links (from_id, to_id, kind) VALUES (?, ?, ?)').run(map.get(l.from_id), map.get(l.to_id), text(l.kind, 40) || 'mention');
      for (const k of data.comments) {
        if (!eids.has(k.entry_id)) continue;
        ctx.db.prepare('INSERT INTO comments (id, entry_id, author_id, body, created_at, updated_at, vis, acl) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(map.get(k.id), map.get(k.entry_id), U(k.author_id), text(k.body, 5000) || '', isoOr(k.created_at), isoOrNull(k.updated_at), VISIBILITIES.includes(k.vis) ? k.vis : null, k.acl ? R(jsonCol(k.acl, null)) : null);
      }
      // vote d'une rumeur : +1 ou -1 ; vote d'un sondage (2.8, J8) : numéro de la réponse, 1 à 6
      const polls = new Set(data.entries.filter((e) => e.type === 'poll').map((e) => e.id));
      const voteOf = (v) => (polls.has(v.entry_id) ? Math.min(6, Math.max(1, intOr(v.value, 1))) : Math.sign(intOr(v.value)) || 1);
      for (const v of data.votes) if (eids.has(v.entry_id)) ctx.db.prepare('INSERT OR IGNORE INTO votes (entry_id, user_id, value, created_at) VALUES (?, ?, ?, ?)').run(map.get(v.entry_id), U(v.user_id), voteOf(v), isoOr(v.created_at));
      for (const d of data.dice) {
        ctx.db.prepare('INSERT INTO dice_rolls (id, campaign_id, user_id, character_id, label, expr, result, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(map.get(d.id), cid, U(d.user_id), d.character_id ? R(String(d.character_id)) : null, text(d.label, 200), text(d.expr, 200) || '?', R(jsonCol(d.result)), ['private', 'gm', 'group'].includes(d.visibility) ? d.visibility : 'private', isoOr(d.created_at));
      }
      for (const x of data.combats) {
        ctx.db.prepare('INSERT INTO combats (id, campaign_id, state, status, version, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(map.get(x.id), cid, R(jsonCol(x.state)), x.status === 'active' ? 'active' : 'ended', Math.max(1, intOr(x.version, 1)), U(x.created_by), isoOr(x.created_at), isoOr(x.updated_at));
      }
      // 3.1 (BK4, JO11) : journal des personnages et des combats importés, identifiants remplacés comme le reste
      if (data.journal) {
        const importes = new Set([...data.characters.map((h) => String(h.id)), ...data.combats.map((x) => String(x.id))]);
        depuisArchive(ctx, cid, data.journal, (id) => (importes.has(id) ? map.get(id) : undefined), (ref) => U(ref), R);
      }
      for (const h of hb) {
        ctx.db.prepare('INSERT INTO homebrew (id, campaign_id, kind, slug, data, published, version, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(campaign_id, kind, slug) DO NOTHING')
          .run(map.get(h.id), cid, h.kind, text(h.slug, 80) || newId(), toJson(h.data), h.published ? 1 : 0, Math.max(1, intOr(h.version, 1)), U(h.created_by), isoOr(h.created_at), isoOr(h.updated_at));
      }
      for (const x of data.xp) {
        ctx.db.prepare(`INSERT INTO xp_awards (id, campaign_id, batch_id, character_id, character_name, owner_id, actor_id, actor_name, amount, reason, session_id, expedition_id, log_id, created_at, removed_at, removed_by)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(map.get(x.id), cid, R(String(x.batch_id || newId())), x.character_id && data.characters.some((h) => h.id === x.character_id) ? map.get(x.character_id) : null, text(x.character_name, 120) || '', U(x.owner_id), U(x.actor_id), text(x.actor_name, 60) || '', intOr(x.amount), text(x.reason, 300) || '', x.session_id ? R(String(x.session_id)) : null, x.expedition_id ? R(String(x.expedition_id)) : null, x.log_id ? R(String(x.log_id)) : null, isoOr(x.created_at), isoOrNull(x.removed_at), U(x.removed_by));
      }
      for (const x of data.safety) ctx.db.prepare('INSERT OR IGNORE INTO safety_limits (campaign_id, user_id, lines, veils, updated_at) VALUES (?, ?, ?, ?, ?)').run(cid, U(x.user_id), jsonCol(x.lines, '[]'), jsonCol(x.veils, '[]'), isoOr(x.updated_at));
      for (const g of data.gifts) {
        ctx.db.prepare(`INSERT INTO gifts (id, campaign_id, from_user, from_character, to_user, to_character, kind, payload, note, debt_id, debt_before, status, received_character, received_item, created_at, answered_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(map.get(g.id), cid, U(g.from_user), R(String(g.from_character || '')), U(g.to_user), R(String(g.to_character || '')), text(g.kind, 20) || 'item', R(jsonCol(g.payload)), text(g.note, 300), g.debt_id ? R(String(g.debt_id)) : null, g.debt_before ? R(jsonCol(g.debt_before, null)) : null,
            ['pending', 'accepted', 'declined', 'cancelled', 'returned'].includes(g.status) ? g.status : 'cancelled', g.received_character ? R(String(g.received_character)) : null, g.received_item ? text(g.received_item, 60) : null, isoOr(g.created_at), isoOrNull(g.answered_at));
      }
      // fichiers : déplacés à leur nouveau nom, puis inscrits (un fichier manquant ou altéré ne part pas)
      for (const a of okFiles) {
        const f = path.join(filesDir, String(a.id));
        const st = fs.statSync(f);
        const head = Buffer.alloc(16);
        const fd = fs.openSync(f, 'r'); fs.readSync(fd, head, 0, 16, 0); fs.closeSync(fd);
        const mime = sniff(head) || a.mime;
        const to = path.join(ctx.config.uploadsDir, map.get(a.id));
        fs.copyFileSync(f, to);
        moved.push(to);
        ctx.db.prepare('INSERT INTO assets (id, campaign_id, owner_id, mime, size, sha256, name, visibility, entry_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(map.get(a.id), cid, U(a.owner_id), MIMES[mime] ? mime : a.mime, st.size, String(a.sha256), text(a.name, 200), ['private', 'group', 'gm'].includes(a.visibility) ? a.visibility : 'private', a.entry_id && eids.has(a.entry_id) ? map.get(a.entry_id) : null, isoOr(a.created_at));
      }
    })();
  } catch (e) {
    for (const f of moved) { try { fs.unlinkSync(f); } catch { /* */ } }
    if (e instanceof AppError) throw e;
    ctx.log?.warn?.('import de campagne', e?.message);
    throw archiveError(`Import impossible : ${e?.message || e}`);
  }
  fs.rmSync(s.dir, { recursive: true, force: true });
  invalidateNames(ctx);
  if (ecarts.length) ctx.log?.info?.(`import de campagne : ${ecarts.length} valeur(s) hors schéma gardée(s) telle(s) quelle(s)`, ecarts.slice(0, 5).map((x) => `${x.chemin} : ${x.raison}`).join(' ; '));
  const out = { id: cid, name: nm, created, counts: { ...counts(data), files: okFiles.length } };
  logAdmin(ctx, admin.id, 'campaign_imported', { campaignId: cid, detail: { campaignName: nm, accounts: created.length, ...out.counts, exportedAt: data.exportedAt || null } });
  return out;
}

/** Entrées rangées pour l'écriture : chaque parent avant ses enfants. */
function parentsFirst(list, ids) {
  const out = []; const done = new Set(); let rest = [...list];
  while (rest.length) {
    const ready = rest.filter((e) => !e.parent_id || !ids.has(e.parent_id) || done.has(e.parent_id));
    const batch = ready.length ? ready : rest.map((e) => ({ ...e, parent_id: null }));
    for (const e of batch) { out.push(e); done.add(e.id); }
    const taken = new Set(batch.map((e) => e.id));
    rest = rest.filter((e) => !taken.has(e.id));
  }
  return out;
}

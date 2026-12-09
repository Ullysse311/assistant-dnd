// Bibliothèque personnelle du MJ (3.2, lot 10, MJ6 ; migration 028, tables gm_library et gm_library_files).
// Un compte garde hors de toute campagne ses monstres et objets maison, ses PNJ, ses pièges maison et ses cartes, et les
// reprend d'un geste dans n'importe laquelle de ses campagnes. Rien n'est partagé : chaque reprise est une COPIE neuve
// dans la campagne, faite avec les droits du MJ de cette campagne et rangée avec la version de règles de la campagne
// (contenu maison, piège maison, entrée) ; la bibliothèque garde la version de règles d'origine pour le dire.
//
// Droits (vérifiés ici, jamais seulement par le client) :
//   - lire, renommer, retirer : le PROPRIÉTAIRE seul (un autre compte, même administrateur ou MJ de la même campagne,
//     reçoit 404 : il ne sait même pas que l'élément existe) ;
//   - envoyer depuis une campagne : MJ de cette campagne, d'un élément qu'il lit (contenu maison, PNJ, piège maison, carte
//     en vue complète) ; une campagne archivée se lit encore : on peut en sauver le contenu ;
//   - reprendre dans une campagne : MJ de cette campagne (campagne non archivée), quotas de la campagne compris
//     (contenu maison, pièges, place des fichiers).
// Le texte copié reste une donnée (échappé à l'affichage, comme toute saisie).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { newId, now } from '../lib/ids.js';
import { bad, forbidden, notFound, conflict, AppError } from '../lib/errors.js';
import { str, oneOf } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { stripUnsafeKeys } from '../lib/safekeys.js';
import * as homebrew from './homebrew.js';
import * as entries from './entries.js';
import * as assets from './assets.js';
import * as srd from './srd.js';
import * as dungeon from './dungeon.js';
import { normalizeTrap } from '../../shared/traps.js';
import { LIB_KINDS, LIB_LIMITS, libraryMapData, librarySummary, mapForCampaign } from '../../shared/bibliotheque.js';

export { LIB_KINDS, LIB_LIMITS };
const HB = new Set(['monstre', 'objet']);

const rowOf = (ctx, ownerId, id) => ctx.db.prepare('SELECT * FROM gm_library WHERE id = ? AND owner_id = ?').get(String(id || ''), String(ownerId || ''));
const filesOf = (ctx, itemId) => ctx.db.prepare('SELECT id, role, mime, size, sha256, created_at FROM gm_library_files WHERE item_id = ? ORDER BY role').all(itemId);
const campaignName = (ctx, cid, userId) => (cid ? ctx.db.prepare('SELECT c.name FROM campaigns c JOIN memberships m ON m.campaign_id = c.id AND m.user_id = ? WHERE c.id = ?').get(userId, cid)?.name || null : null);
const usedBytes = (ctx, ownerId) => ctx.db.prepare('SELECT COALESCE(SUM(f.size), 0) AS n FROM gm_library_files f JOIN gm_library l ON l.id = f.item_id WHERE l.owner_id = ?').get(ownerId).n;

/** Élément pour son propriétaire (sans les octets des fichiers). */
function out(ctx, row, { full = false } = {}) {
  const data = parseJson(row.data) || {};
  const files = filesOf(ctx, row.id).map((f) => ({ id: f.id, role: f.role, mime: f.mime, size: f.size }));
  const base = {
    id: row.id, kind: row.kind, title: row.title, ruleset: row.ruleset || null, version: row.version,
    source: { campaignId: row.source_campaign || null, name: campaignName(ctx, row.source_campaign, row.owner_id) },
    files, createdAt: row.created_at, updatedAt: row.updated_at, ...librarySummary(row.kind, data),
  };
  return full ? { ...base, data } : base;
}

/**
 * Ce que contient la bibliothèque du compte (récents d'abord), avec la place prise.
 * @param {any} ctx @param {any} user @param {{ kind?: string }} [q]
 */
export function list(ctx, user, { kind } = {}) {
  if (kind !== undefined && kind !== '') oneOf(kind, LIB_KINDS, { name: 'genre' });
  const rows = ctx.db.prepare(`SELECT * FROM gm_library WHERE owner_id = ? ${kind ? 'AND kind = ?' : ''} ORDER BY updated_at DESC LIMIT ${LIB_LIMITS.items}`).all(...[user.id, kind].filter(Boolean));
  return { items: rows.map((r) => out(ctx, r)), used: { items: rows.length, bytes: usedBytes(ctx, user.id) }, limits: { items: LIB_LIMITS.items, bytes: LIB_LIMITS.bytes } };
}
/** Un élément (avec son contenu) ; 404 pour tout autre compte que le propriétaire. */
export function get(ctx, user, id) {
  const row = rowOf(ctx, user.id, id);
  if (!row) throw notFound('Élément de bibliothèque introuvable.');
  return out(ctx, row, { full: true });
}
/**
 * Renommer (propriétaire).
 * @param {any} ctx @param {any} user @param {string} id @param {{ title?: string, ifVersion?: number }} [body]
 */
export function rename(ctx, user, id, { title, ifVersion } = {}) {
  const row = rowOf(ctx, user.id, id);
  if (!row) throw notFound('Élément de bibliothèque introuvable.');
  if (ifVersion != null && Number(ifVersion) !== row.version) throw conflict(undefined, { current: out(ctx, row) });
  const t = str(title, { name: 'titre', min: 1, max: LIB_LIMITS.title });
  ctx.db.prepare('UPDATE gm_library SET title = ?, version = version + 1, updated_at = ? WHERE id = ?').run(t, now(), row.id);
  return out(ctx, rowOf(ctx, user.id, row.id));
}
/** Retirer de la bibliothèque (propriétaire) : l'élément et ses fichiers ; les copies déjà reprises restent. */
export function remove(ctx, user, id) {
  const row = rowOf(ctx, user.id, id);
  if (!row) throw notFound('Élément de bibliothèque introuvable.');
  ctx.db.transaction(() => {
    ctx.db.prepare('DELETE FROM gm_library_files WHERE item_id = ?').run(row.id);
    ctx.db.prepare('DELETE FROM gm_library WHERE id = ?').run(row.id);
  })();
  return { ok: true };
}

// ------------------------------------------------------------ envoyer depuis une campagne
const gmOnly = (actor) => { if (!actor?.isGm || actor.readOnly || actor.display) throw forbidden('Réservé au MJ.'); };

/** Fichier de la campagne lu avec les droits du MJ ({ mime, bytes }), ou null s'il ne le lit pas. */
function readAsset(ctx, actor, id) {
  if (!id || typeof id !== 'string') return null;
  try {
    const a = assets.open(ctx, actor, id);
    if (!a.mime?.startsWith('image/')) return null;
    const bytes = fs.readFileSync(a.file);
    return { mime: a.mime, bytes, sha256: a.sha256 || crypto.createHash('sha256').update(bytes).digest('hex') };
  } catch { return null; }
}

/** Ce que le MJ peut envoyer depuis cette campagne (et ce qui y est déjà), pour « Envoyer à ma bibliothèque ». */
export function sources(ctx, actor) {
  gmOnly(actor);
  const kept = new Map(ctx.db.prepare('SELECT id, source_ref FROM gm_library WHERE owner_id = ? AND source_campaign = ?').all(actor.userId, actor.campaignId).map((r) => [r.source_ref, r.id]));
  const items = [];
  for (const kind of ['monstre', 'objet']) {
    for (const h of homebrew.list(ctx, actor, { kind })) items.push({ kind, id: h.id, title: h.data?.n || h.slug, sub: h.data?.fr || '', published: h.published, inLibrary: kept.get(h.id) || null });
  }
  const typeOf = { npc: 'npc', trap: 'trap', map: 'map' };
  for (const [kind, type] of Object.entries(typeOf)) {
    const rows = entries.list(ctx, actor, { type, limit: 300, sort: 'title' }).items;
    for (const e of rows) items.push({ kind, id: e.id, title: e.title, sub: '', visibility: e.visibility, mine: e.ownerId === actor.userId, inLibrary: kept.get(e.id) || null });
  }
  return { ruleset: srd.rulesetFor(ctx, actor.campaignId), items };
}

/** Contenu copié d'un élément de la campagne : { title, data, files: [{ role, mime, bytes, sha256 }] }. */
function captureFrom(ctx, actor, kind, id) {
  if (HB.has(kind)) {
    let h;
    try { h = homebrew.get(ctx, actor, id); } catch { h = null; }
    if (!h || h.kind !== kind) throw notFound('Fiche maison introuvable.');
    const { id: _ref, hb: _hb, ...data } = h.data || {};
    return { title: String(data.n || h.slug), data: homebrew.normalize(kind, data), files: [], ref: h.id };
  }
  let e;
  try { e = entries.get(ctx, actor, id, { withContext: false }); } catch { e = null; }
  const type = { npc: 'npc', trap: 'trap', map: 'map' }[kind];
  if (!e || e.type !== type) throw notFound('Élément introuvable.');
  const d = e.data && typeof e.data === 'object' ? { ...e.data } : {};
  if (kind === 'trap') {
    let trap;
    try { trap = normalizeTrap({ name: e.title, ...d }); } catch { throw bad('Piège maison illisible.', 'bad_trap'); }
    const { name, ...rest } = trap;
    return { title: name, data: rest, files: [], ref: e.id };
  }
  if (kind === 'npc') {
    const files = [];
    const portrait = readAsset(ctx, actor, d.portrait);
    if (portrait) files.push({ role: 'portrait', ...portrait });
    delete d.portrait;
    return { title: e.title, data: { body: String(e.body || ''), fields: stripUnsafeKeys(d) }, files, ref: e.id };
  }
  // carte : le MJ la voit en entier (services/cartes.js fullMapView) ; plateau, carte de région, donjon et révélations
  // ne partent pas (shared/bibliotheque.js libraryMapData)
  const { data, imageId } = libraryMapData(d);
  const files = [];
  const img = readAsset(ctx, actor, imageId);
  if (img) files.push({ role: 'image', ...img });
  return { title: e.title, data: { body: String(e.body || ''), fields: stripUnsafeKeys(data), imageMissing: !!imageId && !img }, files, ref: e.id };
}

/**
 * « Envoyer à ma bibliothèque » : copie de l'élément (contenu maison, PNJ, piège maison, carte) dans la bibliothèque du
 * MJ. Un élément déjà envoyé depuis cette campagne est mis à jour (version suivante), pas doublé.
 * @param {any} ctx @param {any} actor @param {{ kind?: string, id?: string }} [body]
 * @returns {{ item: any, created: boolean }}
 */
export function send(ctx, actor, { kind, id } = {}) {
  gmOnly(actor);
  const k = oneOf(kind, LIB_KINDS, { name: 'genre' });
  const cap = captureFrom(ctx, actor, k, String(id || ''));
  const json = toJson(cap.data);
  if (json.length > LIB_LIMITS.data) throw new AppError(413, 'too_large', 'Élément trop gros pour la bibliothèque.');
  const prev = ctx.db.prepare('SELECT * FROM gm_library WHERE owner_id = ? AND source_campaign = ? AND source_ref = ? AND kind = ?').get(actor.userId, actor.campaignId, cap.ref, k);
  if (!prev && ctx.db.prepare('SELECT COUNT(*) AS n FROM gm_library WHERE owner_id = ?').get(actor.userId).n >= LIB_LIMITS.items) {
    throw new AppError(413, 'library_full', `Ta bibliothèque garde ${LIB_LIMITS.items} éléments au plus : retires-en d'abord.`);
  }
  const add = cap.files.reduce((n, f) => n + f.bytes.length, 0);
  const had = prev ? ctx.db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM gm_library_files WHERE item_id = ?').get(prev.id).n : 0;
  if (usedBytes(ctx, actor.userId) - had + add > LIB_LIMITS.bytes) throw new AppError(413, 'library_full', 'Ta bibliothèque est pleine (images) : retires-en une carte ou un portrait d’abord.');
  const t = now();
  const ruleset = srd.rulesetFor(ctx, actor.campaignId);
  const title = str(cap.title, { name: 'titre', min: 1, max: LIB_LIMITS.title });
  let itemId;
  ctx.db.transaction(() => {
    if (prev) {
      itemId = prev.id;
      ctx.db.prepare('UPDATE gm_library SET title = ?, ruleset = ?, data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(title, ruleset, json, t, prev.id);
      ctx.db.prepare('DELETE FROM gm_library_files WHERE item_id = ?').run(prev.id);
    } else {
      itemId = newId();
      ctx.db.prepare('INSERT INTO gm_library (id, owner_id, kind, title, ruleset, data, source_campaign, source_ref, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)')
        .run(itemId, actor.userId, k, title, ruleset, json, actor.campaignId, cap.ref, t, t);
    }
    for (const f of cap.files) {
      ctx.db.prepare('INSERT INTO gm_library_files (id, item_id, role, mime, size, sha256, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(newId(), itemId, f.role, f.mime, f.bytes.length, f.sha256, f.bytes, t);
    }
  })();
  return { item: out(ctx, rowOf(ctx, actor.userId, itemId)), created: !prev };
}

// ------------------------------------------------------------ reprendre dans une campagne
/** Fichier de la bibliothèque recopié dans la campagne (fichier privé du MJ), ou null. */
function fileToCampaign(ctx, actor, itemId, role, name) {
  const f = ctx.db.prepare('SELECT * FROM gm_library_files WHERE item_id = ? AND role = ?').get(itemId, role);
  if (!f?.bytes) return null;
  return assets.save(ctx, actor, { buffer: Buffer.from(f.bytes), name: String(name || '').slice(0, 200), visibility: 'private' }).id;
}

/**
 * « Reprendre ici » : copie neuve de l'élément dans la campagne de l'acteur (MJ). Contenu maison repris en brouillon,
 * PNJ et carte en « moi seul » (privé par défaut : le MJ publie quand il veut), piège maison en visibilité MJ.
 * @returns {{ kind: string, created: { id: string, title: string, type: string }, ruleset: { from: string|null, to: string, same: boolean } }}
 */
export function take(ctx, actor, id) {
  gmOnly(actor);
  const row = rowOf(ctx, actor.userId, id);
  if (!row) throw notFound('Élément de bibliothèque introuvable.');
  const data = stripUnsafeKeys(parseJson(row.data) || {});
  const to = srd.rulesetFor(ctx, actor.campaignId);
  const ruleset = { from: row.ruleset || null, to, same: !row.ruleset || row.ruleset === to };
  let created;
  if (HB.has(row.kind)) {
    const h = homebrew.create(ctx, actor, { kind: row.kind, data, published: false });
    created = { id: h.id, title: h.data?.n || row.title, type: 'homebrew', ref: h.ref };
  } else if (row.kind === 'trap') {
    const tr = dungeon.createTrap(ctx, actor, { ...data, name: row.title });
    created = { id: tr.entryId, title: tr.name, type: 'trap' };
  } else {
    let fields = data.fields && typeof data.fields === 'object' && !Array.isArray(data.fields) ? { ...data.fields } : {};
    const body = typeof data.body === 'string' ? data.body : '';
    if (row.kind === 'npc') {
      delete fields.portrait;
      const p = fileToCampaign(ctx, actor, row.id, 'portrait', row.title);
      if (p) fields.portrait = p;
    } else fields = mapForCampaign(fields, fileToCampaign(ctx, actor, row.id, 'image', row.title));
    const e = entries.create(ctx, actor, { type: row.kind, title: row.title, body, visibility: 'private', data: fields }, { importe: true });
    created = { id: e.id, title: e.title, type: row.kind };
  }
  return { kind: row.kind, created, ruleset };
}

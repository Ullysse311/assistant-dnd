// Fichiers (portraits, photo de fiche papier, documents révélés) : stockés sur disque, servis avec contrôle d'accès
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { newId, now } from '../lib/ids.js';
import { bad, forbidden, notFound } from '../lib/errors.js';
import { oneOf, str } from '../lib/validate.js';
import { assertCanCreate } from '../lib/perms.js';
import { checkStorage } from './quotas.js';

export const MIMES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'application/pdf': 'pdf' };
// Signatures de fichiers : on ne fait pas confiance au type annoncé
const MAGIC = [
  ['image/png', (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', (b) => b.slice(0, 4).toString('ascii') === 'GIF8'],
  ['image/webp', (b) => b.slice(0, 4).toString('ascii') === 'RIFF' && b.slice(8, 12).toString('ascii') === 'WEBP'],
  ['image/avif', (b) => b.slice(4, 12).toString('ascii').startsWith('ftypavi')],
  ['application/pdf', (b) => b.slice(0, 5).toString('ascii') === '%PDF-'],
];
export function sniff(buf) { for (const [m, f] of MAGIC) if (buf.length >= 12 && f(buf)) return m; return null; }

export function save(ctx, actor, { buffer, name = '', visibility = 'private' }) {
  assertCanCreate(actor);
  if (!buffer?.length) throw bad('Fichier vide.');
  if (buffer.length > ctx.config.maxUploadMb * 1024 * 1024) throw bad(`Fichier trop gros (${ctx.config.maxUploadMb} Mo maximum).`);
  const mime = sniff(buffer);
  if (!mime) throw bad('Format non pris en charge (PNG, JPEG, WebP, GIF, AVIF ou PDF).');
  checkStorage(ctx, actor.campaignId, buffer.length); // 2.6 (A13) : place de la campagne réglée par l'administrateur
  const id = newId();
  fs.writeFileSync(path.join(ctx.config.uploadsDir, id), buffer, { mode: 0o640 });
  ctx.db.prepare('INSERT INTO assets (id, campaign_id, owner_id, mime, size, sha256, name, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, actor.campaignId, actor.userId, mime, buffer.length, crypto.createHash('sha256').update(buffer).digest('hex'), str(name, { max: 200 }), oneOf(visibility, ['private', 'group', 'gm'], { name: 'visibilité' }), now());
  return meta(ctx, id);
}
export function meta(ctx, id) {
  const a = ctx.db.prepare('SELECT id, campaign_id AS campaignId, owner_id AS ownerId, mime, size, name, visibility, created_at AS createdAt FROM assets WHERE id = ?').get(id);
  if (!a) throw notFound('Fichier introuvable.');
  return { ...a, url: `/api/campaigns/${a.campaignId}/assets/${a.id}` };
}
function canRead(actor, a) {
  if (a.campaign_id !== actor.campaignId) return false;
  return a.owner_id === actor.userId || a.visibility === 'group' || (a.visibility === 'gm' && actor.isGm);
}
export function open(ctx, actor, id) {
  const a = ctx.db.prepare('SELECT * FROM assets WHERE id = ?').get(id);
  if (!a || !canRead(actor, a)) throw notFound('Fichier introuvable.');
  return { file: path.join(ctx.config.uploadsDir, a.id), mime: a.mime, name: a.name, size: a.size, sha256: a.sha256 };
}
export function update(ctx, actor, id, { visibility, name }) {
  const a = ctx.db.prepare('SELECT * FROM assets WHERE id = ?').get(id);
  if (!a || !canRead(actor, a)) throw notFound('Fichier introuvable.');
  if (a.owner_id !== actor.userId) throw forbidden('Seul l’auteur peut modifier ce fichier.');
  // cartes : l'image d'origine d'une carte sous brouillard n'est jamais publiée (les joueurs reçoivent l'image masquée)
  if (visibility === 'group' && ctx.db.prepare("SELECT 1 FROM entries WHERE campaign_id = ? AND type = 'map' AND deleted_at IS NULL AND json_extract(data, '$.fog.on') = 1 AND json_extract(data, '$.image') = ?").get(a.campaign_id, id)) throw forbidden('Cette image est couverte par le brouillard de la carte.');
  ctx.db.prepare('UPDATE assets SET visibility = ?, name = ? WHERE id = ?').run(visibility ? oneOf(visibility, ['private', 'group', 'gm'], { name: 'visibilité' }) : a.visibility, name !== undefined ? str(name, { max: 200 }) : a.name, id);
  return meta(ctx, id);
}
export function remove(ctx, actor, id) {
  const a = ctx.db.prepare('SELECT * FROM assets WHERE id = ?').get(id);
  if (!a || !canRead(actor, a)) throw notFound('Fichier introuvable.');
  if (a.owner_id !== actor.userId && !actor.isGm) throw forbidden('Seul l’auteur peut supprimer ce fichier.');
  ctx.db.prepare('DELETE FROM assets WHERE id = ?').run(id);
  try { fs.unlinkSync(path.join(ctx.config.uploadsDir, id)); } catch { /* déjà absent */ }
  return { ok: true };
}
export function listMine(ctx, actor) {
  return ctx.db.prepare('SELECT id FROM assets WHERE campaign_id = ? AND owner_id = ? ORDER BY created_at DESC').all(actor.campaignId, actor.userId).map((r) => meta(ctx, r.id));
}

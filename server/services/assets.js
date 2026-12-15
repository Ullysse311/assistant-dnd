// Fichiers (portraits, photo de fiche papier, documents révélés ; 2.9 : fichiers audio du MJ pour l'ambiance sonore) :
// stockés sur disque, servis avec contrôle d'accès
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { newId, now } from '../lib/ids.js';
import { bad, forbidden, notFound } from '../lib/errors.js';
import { oneOf, str } from '../lib/validate.js';
import { assertCanCreate } from '../lib/perms.js';
import { checkStorage } from './quotas.js';
import { verifierPlaceMembre } from './limites.js';
import { AUDIO_TYPES, isAudioMime, sniffAudio } from '../../shared/ambiance.js';
import { lireFlou, svgFlou } from '../../shared/flou.js';
import { isVoiceAsset } from '../../shared/notesvocales.js';

// 3.2 (JO9) : le fichier d'une note vocale suit sa note (services/notesvocales.js) ; préfixe « voice: » réservé
const sansVoix = (n) => String(n ?? '').replace(/^voice:/i, '');
const voixRefusee = () => forbidden('Le fichier d’une note vocale suit sa note : partage-la ou supprime-la depuis tes notes vocales.');

export const MIMES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'application/pdf': 'pdf', ...AUDIO_TYPES };
// Signatures de fichiers : on ne fait pas confiance au type annoncé
/** @type {[string, (b: Buffer) => boolean][]} */
const MAGIC = [
  ['image/png', (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/gif', (b) => b.slice(0, 4).toString('ascii') === 'GIF8'],
  ['image/webp', (b) => b.slice(0, 4).toString('ascii') === 'RIFF' && b.slice(8, 12).toString('ascii') === 'WEBP'],
  ['image/avif', (b) => b.slice(4, 12).toString('ascii').startsWith('ftypavi')],
  ['application/pdf', (b) => b.slice(0, 5).toString('ascii') === '%PDF-'],
];
export function sniff(buf) { for (const [m, f] of MAGIC) if (buf.length >= 12 && f(buf)) return m; return buf?.length >= 12 ? sniffAudio(buf) : null; }
export const isAudio = isAudioMime;

/**
 * Enregistre un fichier. Fichiers audio (2.9, M11) : seulement par l'écran Ambiance (`audio: true`, services/ambiance.js,
 * MJ seulement), toujours réservés aux MJ (visibilité « gm »), taille bornée par MAX_AUDIO_MB ; les joueurs ne les
 * entendent que diffusés par l'écran de table. Les autres fichiers : MAX_UPLOAD_MB.
 * 4.3 (table-joueurs-complete) : `table: true` (posé seulement par services/ambiance.js, après le contrôle du geste
 * `son` d'un organisateur d'une campagne tenue par les joueurs) : fichier audio de la table, publié au groupe.
 */
export function save(ctx, actor, { buffer, name = '', visibility = 'private', audio = false, flou = null, table = false }) {
  assertCanCreate(actor);
  if (!buffer?.length) throw bad('Fichier vide.');
  const mime = sniff(buffer);
  const sound = isAudioMime(mime);
  const maxMb = sound ? ctx.config.maxAudioMb : ctx.config.maxUploadMb;
  if (buffer.length > maxMb * 1024 * 1024) throw bad(`Fichier trop gros (${maxMb} Mo maximum).`);
  if (audio && !sound) throw bad('Fichier audio non reconnu (MP3, OGG/Opus, M4A/AAC, WAV ou FLAC).');
  if (!mime) throw bad('Format non pris en charge (PNG, JPEG, WebP, GIF, AVIF ou PDF).');
  if (sound && !audio) throw bad('Un fichier audio s’envoie depuis l’écran Ambiance (MJ).');
  if (sound) { if (!actor.isGm && !table) throw forbidden('Seul le MJ envoie des fichiers audio.'); visibility = actor.isGm ? 'gm' : 'group'; }
  checkStorage(ctx, actor.campaignId, buffer.length); // 2.6 (A13) : place de la campagne réglée par l'administrateur
  verifierPlaceMembre(ctx, actor.userId, buffer.length); // 3.2 (SV10) : place maximale par membre, toutes campagnes
  const id = newId();
  fs.writeFileSync(path.join(ctx.config.uploadsDir, id), buffer, { mode: 0o640 });
  ctx.db.prepare('INSERT INTO assets (id, campaign_id, owner_id, mime, size, sha256, name, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, actor.campaignId, actor.userId, mime, buffer.length, crypto.createHash('sha256').update(buffer).digest('hex'), sansVoix(str(name, { max: 200 })), oneOf(visibility, ['private', 'group', 'gm'], { name: 'visibilité' }), now());
  // 3.0 (VP11) : empreinte de flou calculée par le navigateur à l'envoi (shared/flou.js), rangée à côté du fichier
  // (« <id>.flou », sans migration) ; une empreinte mal formée est ignorée (l'image s'affiche alors sans flou)
  if (mime.startsWith('image/') && lireFlou(flou)) { try { fs.writeFileSync(flouPath(ctx, id), flou, { mode: 0o640 }); } catch { /* sans flou */ } }
  return meta(ctx, id);
}
/** Chemin de l'empreinte de flou d'un fichier (3.0, VP11). */
export const flouPath = (ctx, id) => path.join(ctx.config.uploadsDir, `${id}.flou`);
/** Retire un fichier envoyé et son empreinte de flou (absents : rien). */
export function unlinkUpload(ctx, id) {
  for (const f of [path.join(ctx.config.uploadsDir, id), flouPath(ctx, id)]) { try { fs.unlinkSync(f); } catch { /* déjà absent */ } }
}
/**
 * Image de remplacement d'un fichier (3.0, VP11) : SVG flou d'après son empreinte, affiché pendant que l'image arrive.
 * Mêmes droits que la lecture du fichier ; sans empreinte (image envoyée avant la 3.0, PDF) : SVG transparent.
 */
export function flouOf(ctx, actor, id) {
  const a = ctx.db.prepare('SELECT * FROM assets WHERE id = ?').get(id);
  if (!a || !canRead(actor, a)) throw notFound('Fichier introuvable.');
  let s = null;
  try { s = fs.readFileSync(flouPath(ctx, a.id), 'utf8'); } catch { /* sans empreinte */ }
  return { svg: svgFlou(s), etag: crypto.createHash('sha256').update(`${a.sha256}:${s || ''}`).digest('hex').slice(0, 24) };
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
  if (isVoiceAsset(a.name)) throw voixRefusee();
  // fichier audio (2.9, M11) : réservé aux MJ, entendu à la table seulement quand il est diffusé
  if (isAudioMime(a.mime) && visibility && visibility !== 'gm') throw forbidden('Un fichier audio reste réservé aux MJ : la table ne l’entend que diffusé par l’écran de table.');
  // cartes : l'image d'origine d'une carte sous brouillard n'est jamais publiée (les joueurs reçoivent l'image masquée)
  if (visibility === 'group' && ctx.db.prepare("SELECT 1 FROM entries WHERE campaign_id = ? AND type = 'map' AND deleted_at IS NULL AND json_extract(data, '$.fog.on') = 1 AND json_extract(data, '$.image') = ?").get(a.campaign_id, id)) throw forbidden('Cette image est couverte par le brouillard de la carte.');
  ctx.db.prepare('UPDATE assets SET visibility = ?, name = ? WHERE id = ?').run(visibility ? oneOf(visibility, ['private', 'group', 'gm'], { name: 'visibilité' }) : a.visibility, name !== undefined ? sansVoix(str(name, { max: 200 })) : a.name, id);
  return meta(ctx, id);
}
export function remove(ctx, actor, id) {
  const a = ctx.db.prepare('SELECT * FROM assets WHERE id = ?').get(id);
  if (!a || !canRead(actor, a)) throw notFound('Fichier introuvable.');
  if (a.owner_id !== actor.userId && !actor.isGm) throw forbidden('Seul l’auteur peut supprimer ce fichier.');
  if (isVoiceAsset(a.name)) throw voixRefusee();
  ctx.db.prepare('DELETE FROM assets WHERE id = ?').run(id);
  unlinkUpload(ctx, id);
  return { ok: true };
}
export function listMine(ctx, actor) {
  return ctx.db.prepare('SELECT id FROM assets WHERE campaign_id = ? AND owner_id = ? ORDER BY created_at DESC').all(actor.campaignId, actor.userId).map((r) => meta(ctx, r.id));
}

// Notes vocales de session (3.2, lot 9, JO9) : un mémo vocal enregistré pendant la session (MediaRecorder du navigateur),
// gardé sur le serveur de la campagne, rattaché à la session, PRIVÉ à son auteur tant qu'il ne le partage pas.
//
// Aucune migration : une note vocale est une entrée `note` privée (data.kind = 'voice', session_id = la session,
// data = { kind, asset, durationS, mime, size }) et son son un fichier de la campagne (`assets`, nom `voice:<entrée>`,
// entry_id = l'entrée), compté dans la place de la campagne et du membre (quotas existants). Bornes : VOICE (durée,
// taille, nombre par session). Jamais transcrite, ni envoyée à un service extérieur.
// Droits (vérifiés ici, jamais seulement dans l'interface) :
//   - enregistrer : un membre qui n'est pas invité, pendant une session (celle donnée, sinon la session en cours) ;
//   - lire et écouter : l'auteur ; le MJ seulement si l'auteur l'a partagée au MJ (un geste) ; personne d'autre, jamais ;
//   - partager au MJ, reprendre le partage, supprimer (corbeille unique des entrées) : l'auteur seul.
// Le fichier suit la note : `private` (l'auteur seul), `gm` une fois partagée ; jamais `group`. Une note effacée pour de
// bon (corbeille vidée) laisse un fichier orphelin, effacé par `menage` (à chaque liste et chaque nuit).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { newId, now } from '../lib/ids.js';
import { parseJson } from '../db/index.js';
import { canReadEntry } from '../lib/perms.js';
import { checkStorage } from './quotas.js';
import { verifierPlaceMembre } from './limites.js';
import { unlinkUpload } from './assets.js';
import * as entries from './entries.js';
import { definirTache, recurrente } from '../lib/taches.js';
import { VOICE, sniffVoice, voiceTitle } from '../../shared/notesvocales.js';

export { VOICE };

const isVoice = (row) => !!row && row.type === 'note' && parseJson(row.data)?.kind === 'voice';
const rowOf = (ctx, id) => ctx.db.prepare('SELECT e.*, u.display_name AS owner_name FROM entries e LEFT JOIN users u ON u.id = e.owner_id WHERE e.id = ?').get(String(id || ''));
const assetVis = (row) => (row.visibility === 'gm' ? 'gm' : 'private');

/** Session visée : celle donnée (lisible), sinon la session en cours ; 409 sans session. */
function sessionFor(ctx, actor, sessionId) {
  if (sessionId) {
    const s = rowOf(ctx, sessionId);
    if (!s || s.type !== 'session' || s.deleted_at || s.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, s)) throw notFound('Session introuvable.');
    return s;
  }
  const s = ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND data_status = 'live' ORDER BY created_at DESC LIMIT 5").all(actor.campaignId).find((r) => canReadEntry(ctx, actor, r));
  if (!s) throw new AppError(409, 'no_live_session', 'Aucune session en cours : une note vocale se rattache à une session.');
  return s;
}

/** Vue d'une note vocale pour son lecteur (auteur, ou MJ si elle lui est partagée). */
function view(ctx, actor, row) {
  const d = parseJson(row.data);
  const mine = row.owner_id === actor.userId;
  return {
    id: row.id, sessionId: row.session_id || null, title: row.title, createdAt: row.created_at,
    durationS: Number(d.durationS) || 0, size: Number(d.size) || 0, mime: d.mime || null,
    url: `/api/campaigns/${row.campaign_id}/assets/${d.asset}`, shared: row.visibility === 'gm',
    by: { id: row.owner_id, name: row.owner_name || '?' }, mine,
  };
}

/** Le fichier suit la note (privé, ou réservé aux MJ une fois partagée). */
function syncAsset(ctx, row) {
  const a = parseJson(row.data).asset;
  // seulement le fichier de CETTE note, de son auteur (une note qui citerait le fichier d'un autre ne le touche pas)
  if (a) ctx.db.prepare("UPDATE assets SET visibility = ? WHERE id = ? AND entry_id = ? AND owner_id = ? AND visibility <> ?").run(assetVis(row), a, row.id, row.owner_id, assetVis(row));
}

/**
 * Enregistre une note vocale : { buffer (son enregistré), durationS, sessionId? }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ buffer?: Buffer, durationS?: any, sessionId?: string }} input
 */
export function create(ctx, actor, { buffer, durationS, sessionId } = {}) {
  if (actor.role === 'guest' || actor.display || actor.readOnly) throw forbidden('Un invité n’enregistre pas de note vocale.');
  const s = sessionFor(ctx, actor, sessionId);
  if (!buffer?.length) throw bad('Enregistrement vide.', 'voice_empty');
  const maxBytes = Math.min(VOICE.maxBytes, (Number(ctx.config.maxAudioMb) || 20) * 1024 * 1024);
  if (buffer.length > maxBytes) throw bad(`Note vocale trop lourde (${Math.round(maxBytes / 1024 / 1024)} Mo au plus).`, 'voice_too_big');
  const dur = Number(durationS);
  if (!Number.isFinite(dur) || dur <= 0 || dur > VOICE.maxS + 2) throw bad(`Durée invalide : ${VOICE.maxS / 60} minutes au plus.`, 'voice_duration');
  const mime = sniffVoice(buffer);
  if (!mime) throw bad('Son non reconnu (WebM/Opus, OGG/Opus, M4A, MP3 ou WAV).', 'voice_format');
  const n = ctx.db.prepare("SELECT COUNT(*) AS n FROM entries WHERE campaign_id = ? AND owner_id = ? AND session_id = ? AND type = 'note' AND data_kind = 'voice' AND deleted_at IS NULL").get(actor.campaignId, actor.userId, s.id).n;
  if (n >= VOICE.perSession) throw new AppError(409, 'voice_limit', `Déjà ${VOICE.perSession} notes vocales pour cette session : supprimes-en une.`);
  checkStorage(ctx, actor.campaignId, buffer.length); // place de la campagne (2.6, A13)
  verifierPlaceMembre(ctx, actor.userId, buffer.length); // place du membre (3.2, SV10)
  const assetId = newId();
  const t = now();
  const lang = actor.user?.lang === 'en' ? 'en' : 'fr';
  fs.writeFileSync(path.join(ctx.config.uploadsDir, assetId), buffer, { mode: 0o640 });
  try {
    const data = { kind: 'voice', asset: assetId, durationS: Math.round(Math.min(dur, VOICE.maxS) * 10) / 10, mime, size: buffer.length };
    const e = ctx.db.transaction(() => {
      ctx.db.prepare('INSERT INTO assets (id, campaign_id, owner_id, mime, size, sha256, name, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(assetId, actor.campaignId, actor.userId, mime, buffer.length, crypto.createHash('sha256').update(buffer).digest('hex'), 'voice:', 'private', t);
      const created = entries.create(ctx, actor, { type: 'note', title: voiceTitle(t, lang), body: '', visibility: 'private', sessionId: s.id, data }, { trusted: true });
      ctx.db.prepare('UPDATE assets SET name = ?, entry_id = ? WHERE id = ?').run(`voice:${created.id}`, created.id, assetId);
      return created;
    })();
    return view(ctx, actor, rowOf(ctx, e.id));
  } catch (err) {
    unlinkUpload(ctx, assetId);
    throw err;
  }
}

/** Note vocale lisible par l'acteur (auteur, ou MJ si partagée), non supprimée ; sinon 404. */
function mustRead(ctx, actor, id) {
  const row = rowOf(ctx, id);
  if (!isVoice(row) || row.campaign_id !== actor.campaignId || row.deleted_at) throw notFound('Note vocale introuvable.');
  if (row.owner_id !== actor.userId && !(actor.isGm && row.visibility === 'gm')) throw notFound('Note vocale introuvable.');
  return row;
}

/**
 * Notes vocales vues par l'acteur : les siennes, et pour un MJ celles qu'on lui a partagées ; d'une session ou toutes.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ sessionId?: string }} [q]
 */
export function list(ctx, actor, { sessionId } = {}) {
  menage(ctx, actor.campaignId);
  if (actor.role === 'guest' || actor.display) return { items: [], limits: VOICE };
  const where = ["e.campaign_id = @cid", "e.type = 'note'", "e.data_kind = 'voice'", 'e.deleted_at IS NULL',
    actor.isGm ? "(e.owner_id = @uid OR e.visibility = 'gm')" : 'e.owner_id = @uid'];
  if (sessionId) where.push('e.session_id = @sid');
  const rows = ctx.db.prepare(`SELECT e.*, u.display_name AS owner_name FROM entries e LEFT JOIN users u ON u.id = e.owner_id WHERE ${where.join(' AND ')} ORDER BY e.created_at DESC LIMIT 200`)
    .all({ cid: actor.campaignId, uid: actor.userId, sid: sessionId ? String(sessionId) : null });
  for (const r of rows) syncAsset(ctx, r); // une note revenue de la corbeille retrouve le partage de son fichier
  return { items: rows.map((r) => view(ctx, actor, r)), limits: VOICE };
}

/**
 * Partage la note au MJ (`to: 'gm'`) ou la reprend (`to: 'private'`) : un geste de son auteur seul.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ to?: string }} body
 */
export function share(ctx, actor, id, body = {}) {
  const row = mustRead(ctx, actor, id);
  if (row.owner_id !== actor.userId) throw forbidden('Seul l’auteur partage sa note vocale.');
  const to = body.to === 'gm' ? 'gm' : body.to === 'private' ? 'private' : null;
  if (!to) throw bad('Partage : « gm » ou « private ».', 'voice_share');
  if (row.visibility !== to) {
    ctx.db.prepare('UPDATE entries SET visibility = ?, version = version + 1, updated_at = ? WHERE id = ?').run(to, now(), row.id);
    const after = rowOf(ctx, row.id);
    syncAsset(ctx, after);
    entries.notify(ctx, after, 'updated');
  }
  return view(ctx, actor, rowOf(ctx, row.id));
}

/**
 * Supprime la note (corbeille unique : restaurable 30 jours) ; son fichier redevient privé.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 */
export function remove(ctx, actor, id) {
  const row = mustRead(ctx, actor, id);
  if (row.owner_id !== actor.userId) throw forbidden('Seul l’auteur supprime sa note vocale.');
  const a = parseJson(row.data).asset;
  if (a) ctx.db.prepare("UPDATE assets SET visibility = 'private' WHERE id = ? AND entry_id = ? AND owner_id = ?").run(a, row.id, row.owner_id);
  return entries.remove(ctx, actor, row.id);
}

/**
 * Efface les fichiers des notes vocales effacées pour de bon (corbeille vidée : entry_id remis à NULL par la base).
 * Une campagne, ou toutes. Rend le nombre de fichiers effacés.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} [campaignId]
 */
export function menage(ctx, campaignId) {
  const rows = ctx.db.prepare(`SELECT id FROM assets WHERE name LIKE 'voice:%' AND entry_id IS NULL AND name <> 'voice:'${campaignId ? ' AND campaign_id = ?' : ''} LIMIT 500`).all(...(campaignId ? [campaignId] : []));
  for (const r of rows) { ctx.db.prepare('DELETE FROM assets WHERE id = ?').run(r.id); unlinkUpload(ctx, r.id); }
  return rows.length;
}
definirTache('notesvocales.menage', { run(ctx) { menage(ctx); } });
/** Ménage de nuit (server/index.js, au démarrage du planificateur), à 3 h 30. Idempotent. */
export function planifierMenage(ctx) { recurrente(ctx, 'notesvocales.menage', 24 * 3600, { heure: 3 }); }


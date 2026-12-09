// Ambiance sonore sur l'écran de table (2.9, M11) : fichiers audio du MJ, ambiances (listes nommées de pistes),
// commandes de diffusion et lecture par l'écran de table.
//
// - Fichiers : table `assets` (types audio reconnus par leurs premiers octets, services/assets.js), envoyés par un MJ,
//   toujours en visibilité « gm » : un joueur ne les lit jamais par l'API ; l'écran de table ne lit que ceux de ce qui
//   est diffusé (couche de fond, bruitages de l'ambiance en cours, bruitages récents). Quotas de place de la campagne.
// - Ambiances : entrées `ambiance` (visibilité « gm ») écrites seulement ici (`entries.create(…, { trusted })`, mise à
//   jour directe avec révision, comme les pièges maison) ; `data = { tracks: [{ id, asset, role, vol, loop, fadeIn,
//   fadeOut }] }` (shared/ambiance.js). Une scène pourra les référencer par leur identifiant d'entrée.
// - Diffusion : état par campagne (`ctx.ambianceLive`, recopié dans l'état durable depuis la 2.13 : il survit à un
//   redémarrage), changé par les commandes du MJ (lancer, fondu enchaîné, pause, volume général, bruitage, arrêter,
//   tout couper), oublié après six heures sans geste. Avis temps réel `{ kind: 'ambiance' }` aux seuls écrans de table
//   et MJ : rien n'est joué chez les joueurs.
// - Son de l'écran : les navigateurs bloquent le son sans geste ; l'écran de table signale s'il est activé
//   (`POST /display/:token/sound`, en mémoire, `ctx.ambianceScreens`) et le MJ le voit. Seule écriture d'un écran de
//   table : son propre état de son, jamais une donnée de la campagne.
// L'état du son des écrans et la carte X restent en mémoire (le QR code d'invitation aussi).
import fs from 'node:fs';
import path from 'node:path';
import { now, sha256 } from '../lib/ids.js';
import { AppError, bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { int, oneOf, str } from '../lib/validate.js';
import { toJson, parseJson } from '../db/index.js';
import { assertModule, moduleOn } from '../lib/modules.js';
import { isArchived } from '../lib/archived.js';
import * as entries from './entries.js';
import * as assets from './assets.js';
import { logActivity } from './activity.js';
import { lireEtat, ecrireEtat, effacerEtat } from '../lib/taches.js';
import { resolve as resolveDisplay, actorOf as displayActor, list as listDisplays } from './display.js';
import {
  AMB, cleanName, cleanTracks, cleanVol, emptyLive, bedTracks, fxAssets, pruneFx, allowedAssets, liveExpired, fileLabel, isAudioMime,
} from '../../shared/ambiance.js';
import { AMB_TRIGGERS, autoFades } from '../../shared/cinema.js';
import { isVoiceAsset, notVoiceSql } from '../../shared/notesvocales.js'; // 3.2 (JO9) : fichiers des notes vocales tenus à l'écart

const gmOnly = (actor) => { if (!actor.isGm) throw forbidden('Réservé au MJ.'); };
const guard = (ctx, actor) => { gmOnly(actor); assertModule(ctx, actor, 'ambiance'); };

// ------------------------------------------------------------ fichiers audio
const fileRows = (ctx, cid) => ctx.db.prepare(`SELECT a.id, a.name, a.mime, a.size, a.owner_id AS ownerId, a.created_at AS createdAt, u.display_name AS ownerName
  FROM assets a LEFT JOIN users u ON u.id = a.owner_id WHERE a.campaign_id = ? AND a.mime LIKE 'audio/%' AND ${notVoiceSql('a')} ORDER BY a.created_at DESC`).all(cid);
const fileOut = (r, cid) => ({ id: r.id, name: r.name || '', mime: r.mime, size: r.size, ownerName: r.ownerName || null, createdAt: r.createdAt, url: `/api/campaigns/${cid}/assets/${r.id}` });
function audioRow(ctx, actor, id) {
  const a = ctx.db.prepare('SELECT * FROM assets WHERE id = ? AND campaign_id = ?').get(String(id || ''), actor.campaignId);
  if (!a || !isAudioMime(a.mime) || isVoiceAsset(a.name)) throw notFound('Fichier audio introuvable.'); // 3.2 (JO9) : jamais une note vocale
  return a;
}
/** Fichiers audio de la campagne (tous les MJ les partagent). */
export function files(ctx, actor) {
  guard(ctx, actor);
  return fileRows(ctx, actor.campaignId).map((r) => fileOut(r, actor.campaignId));
}
/**
 * Envoie un fichier audio (MJ) : reconnu par ses premiers octets, borné par MAX_AUDIO_MB et la place de la campagne.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ buffer?: any, name?: string }} [options]
 */
export function upload(ctx, actor, { buffer, name = '' } = {}) {
  guard(ctx, actor);
  const meta = assets.save(ctx, actor, { buffer, name: fileLabel(name) || 'audio', visibility: 'gm', audio: true });
  ctx.hub?.publish(actor.campaignId, { kind: 'ambiance', action: 'files' }, (a) => !!a.isGm);
  return { id: meta.id, name: meta.name, mime: meta.mime, size: meta.size, createdAt: meta.createdAt, url: meta.url };
}
/**
 * Renomme un fichier audio (tout MJ de la campagne).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ name?: string }} [options]
 */
export function renameFile(ctx, actor, id, { name } = {}) {
  guard(ctx, actor);
  const a = audioRow(ctx, actor, id);
  const n = cleanName(str(name, { name: 'nom', min: 1, max: AMB.fileName }), AMB.fileName).replace(/^voice:/i, '').trim();
  if (!n) throw bad('Champ « nom » obligatoire.', 'missing_field', { field: 'nom' });
  ctx.db.prepare('UPDATE assets SET name = ? WHERE id = ?').run(n, a.id);
  ctx.hub?.publish(actor.campaignId, { kind: 'ambiance', action: 'files' }, (x) => !!x.isGm);
  return fileOut({ ...a, name: n, createdAt: a.created_at }, actor.campaignId);
}
/** Supprime un fichier audio (tout MJ) ; les pistes qui le citaient sont marquées « fichier manquant ». */
export function removeFile(ctx, actor, id) {
  guard(ctx, actor);
  const a = audioRow(ctx, actor, id);
  ctx.db.prepare('DELETE FROM assets WHERE id = ?').run(a.id);
  try { fs.unlinkSync(path.join(ctx.config.uploadsDir, a.id)); } catch { /* déjà absent */ }
  ctx.hub?.publish(actor.campaignId, { kind: 'ambiance', action: 'files' }, (x) => !!x.isGm);
  return { ok: true };
}

// ------------------------------------------------------------ ambiances
// 3.2 (JO9) : le fichier d'une note vocale (privée à son auteur, ou partagée aux MJ) n'est jamais une piste
const audioIds = (ctx, cid) => new Set(ctx.db.prepare(`SELECT id FROM assets WHERE campaign_id = ? AND mime LIKE 'audio/%' AND ${notVoiceSql()}`).all(cid).map((r) => r.id));
function out(row, have) {
  const d = parseJson(row.data);
  const tracks = (Array.isArray(d.tracks) ? d.tracks : []).map((t) => ({ ...t, missing: !have.has(t.asset) }));
  return { id: row.id, name: row.title, tracks, trigger: AMB_TRIGGERS.includes(d.trigger) ? d.trigger : null, version: row.version, ownerId: row.owner_id, createdAt: row.created_at, updatedAt: row.updated_at };
}
/** Déclencheur d'une ambiance (3.0, lot 4, MJ11) : 'opening' (ouverture de la soirée), 'combat' (début d'un combat) ou null. */
function cleanTrigger(v) {
  if (v === null || v === '' || v === undefined) return null;
  if (!AMB_TRIGGERS.includes(v)) throw bad(`Déclencheur : ${AMB_TRIGGERS.join(', ')} ou rien.`);
  return v;
}
function ambRow(ctx, actor, id) {
  const row = ctx.db.prepare("SELECT * FROM entries WHERE id = ? AND campaign_id = ? AND type = 'ambiance' AND deleted_at IS NULL").get(String(id || ''), actor.campaignId);
  if (!row) throw notFound('Ambiance introuvable.');
  return row;
}
const listRows = (ctx, cid) => ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'ambiance' AND deleted_at IS NULL ORDER BY title COLLATE NOCASE, created_at").all(cid);
/** Pistes validées : fichiers audio de la campagne seulement. */
function checkTracks(ctx, actor, list) {
  if (list !== undefined && !Array.isArray(list)) throw bad('Pistes : liste attendue.');
  if (Array.isArray(list) && list.length > AMB.tracks) throw bad(`Ambiance : ${AMB.tracks} pistes au plus.`);
  const tracks = cleanTracks(list || []);
  const have = audioIds(ctx, actor.campaignId);
  if (tracks.some((t) => !have.has(t.asset))) throw bad('Piste : fichier audio introuvable dans cette campagne.');
  return tracks;
}
const cleanAmbName = (v) => {
  const n = cleanName(str(v, { name: 'nom', min: 1, max: AMB.name }));
  if (!n) throw bad('Champ « nom » obligatoire.', 'missing_field', { field: 'nom' });
  return n;
};
const announce = (ctx, cid) => ctx.hub?.publish(cid, { kind: 'ambiance', action: 'list' }, (a) => !!a.isGm || !!a.display); // l'écran : « Activer le son » dès la première ambiance

/** Ambiances, fichiers audio et bornes (écran Ambiance du MJ). */
export function library(ctx, actor) {
  guard(ctx, actor);
  const have = audioIds(ctx, actor.campaignId);
  const used = ctx.db.prepare(`SELECT COALESCE(SUM(size), 0) AS n FROM assets WHERE campaign_id = ? AND mime LIKE 'audio/%' AND ${notVoiceSql()}`).get(actor.campaignId).n;
  return {
    items: listRows(ctx, actor.campaignId).map((r) => out(r, have)),
    files: files(ctx, actor),
    limits: { maxMb: ctx.config.maxAudioMb, tracks: AMB.tracks, ambiances: AMB.max, name: AMB.name },
    audioBytes: used,
  };
}
export function get(ctx, actor, id) {
  guard(ctx, actor);
  return out(ambRow(ctx, actor, id), audioIds(ctx, actor.campaignId));
}
/** Nouvelle ambiance (MJ) : { name, tracks? }. */
export function create(ctx, actor, body = {}) {
  guard(ctx, actor);
  const name = cleanAmbName(body.name);
  const n = ctx.db.prepare("SELECT COUNT(*) AS n FROM entries WHERE campaign_id = ? AND type = 'ambiance' AND deleted_at IS NULL").get(actor.campaignId).n;
  if (n >= AMB.max) throw bad(`Ambiances : ${AMB.max} au plus par campagne.`, 'too_many');
  const tracks = checkTracks(ctx, actor, body.tracks);
  const trigger = cleanTrigger(body.trigger);
  const e = entries.create(ctx, actor, { type: 'ambiance', title: name, visibility: 'gm', data: { tracks, ...(trigger ? { trigger } : {}) } }, { trusted: true });
  announce(ctx, actor.campaignId);
  return get(ctx, actor, e.id);
}
/** Ambiance modifiée (tout MJ) : { name?, tracks?, trigger?, ifVersion? } ; conflit 409 si quelqu'un l'a changée entre-temps. */
export function update(ctx, actor, id, body = {}) {
  guard(ctx, actor);
  const row = ambRow(ctx, actor, id);
  if (body.ifVersion != null && Number(body.ifVersion) !== row.version) throw conflict('Quelqu’un a modifié cet élément entre-temps. Recharge pour voir sa version.', { current: out(row, audioIds(ctx, actor.campaignId)) });
  const name = body.name !== undefined ? cleanAmbName(body.name) : row.title;
  const data = parseJson(row.data);
  if (body.tracks !== undefined) data.tracks = checkTracks(ctx, actor, body.tracks);
  if (body.trigger !== undefined) { const tg = cleanTrigger(body.trigger); if (tg) data.trigger = tg; else delete data.trigger; }
  const t = now();
  ctx.db.transaction(() => {
    ctx.db.prepare('INSERT INTO entry_revisions (entry_id, editor_id, title, body, data, visibility, acl, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, actor.userId, row.title, row.body, row.data, row.visibility, null, t);
    ctx.db.prepare('DELETE FROM entry_revisions WHERE entry_id = ? AND id NOT IN (SELECT id FROM entry_revisions WHERE entry_id = ? ORDER BY id DESC LIMIT 50)').run(row.id, row.id);
    ctx.db.prepare('UPDATE entries SET title = ?, data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(name, toJson(data), t, row.id);
    logActivity(ctx, actor, 'updated', { entryId: row.id });
  })();
  entries.notify(ctx, ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(row.id), 'updated');
  announce(ctx, actor.campaignId);
  return get(ctx, actor, row.id);
}
/** Ambiance supprimée (tout MJ ; corbeille de son auteur). Si elle joue, le son s'arrête en fondu. */
export function remove(ctx, actor, id) {
  guard(ctx, actor);
  const row = ambRow(ctx, actor, id);
  const t = now();
  ctx.db.prepare('UPDATE entries SET deleted_at = ?, deleted_by = ?, updated_at = ?, version = version + 1 WHERE id = ?').run(t, actor.userId, t, row.id);
  logActivity(ctx, actor, 'deleted', { entryId: row.id });
  entries.notify(ctx, { ...row, deleted_at: t }, 'deleted', row);
  const cur = liveOf(ctx, actor.campaignId);
  if (cur.current === row.id) apply(ctx, actor, cur, { action: 'stop' });
  announce(ctx, actor.campaignId);
  return { ok: true };
}

// ------------------------------------------------------------ diffusion (état durable, 2.13 BK2)
// L'état diffusé est gardé en mémoire et recopié dans l'état durable (server/lib/taches.js, scope « ambiance », clé =
// campagne, échéance = dernier geste + AMB.idleH heures) : un redémarrage ou une mise à jour du serveur pendant la
// soirée ne coupe plus le son de l'écran de table.
const lives = (ctx) => { if (!ctx.ambianceLive) ctx.ambianceLive = new Map(); return ctx.ambianceLive; };
const SCOPE = 'ambiance';
/** État diffusé d'une campagne (oublié après AMB.idleH heures sans geste, ou si le module est éteint). */
function liveOf(ctx, cid) {
  const m = lives(ctx);
  let s = m.get(cid);
  if (!s) {
    try { s = lireEtat(ctx, SCOPE, cid); } catch { s = null; /* table absente : ancienne base de test */ }
    if (s) m.set(cid, s);
  }
  if (s && liveExpired(s, Date.now())) { m.delete(cid); s = null; try { effacerEtat(ctx, SCOPE, cid); } catch { /* */ } }
  return s || emptyLive();
}
function saveLive(ctx, cid, s) {
  lives(ctx).set(cid, s);
  try { ecrireEtat(ctx, SCOPE, cid, s, { expiresAt: Date.parse(s.at || now()) + AMB.idleH * 3600e3 }); } catch (e) { ctx.log?.warn?.('ambiance', e?.message); }
}
const publishLive = (ctx, cid) => ctx.hub?.publish(cid, { kind: 'ambiance', action: 'live' }, (a) => !!a.display || !!a.isGm);

export const ACTIONS = ['play', 'stop', 'cut', 'pause', 'resume', 'volume', 'fx'];
function apply(ctx, actor, cur, body) {
  const action = oneOf(body.action, ACTIONS, { name: 'action' });
  const t = now();
  const s = { ...cur, fx: pruneFx(cur.fx, Date.now()), seq: (cur.seq || 0) + 1, at: t, by: actor.userId };
  // 3.0 (lot 4, MJ11) : un geste du MJ sur ce qui joue reprend la main sur l'ambiance lancée toute seule
  if (['play', 'stop', 'cut'].includes(action) && !body.auto) s.auto = null;
  const have = audioIds(ctx, actor.campaignId);
  const exists = (a) => have.has(a);
  if (action === 'play') {
    const row = ambRow(ctx, actor, body.ambianceId);
    const raw = parseJson(row.data).tracks || [];
    // lancée toute seule (MJ11) : toujours en fondu, jamais de coupure nette
    const tracks = body.auto ? autoFades(raw) : raw;
    const bed = bedTracks(tracks, exists);
    // « relancer » la même ambiance repart du début (nouvelle clé) ; une autre ambiance : fondu enchaîné
    s.bed = bed.length ? { key: `b${s.seq}`, tracks: bed } : null;
    s.current = row.id;
    s.currentName = row.title;
    s.pool = fxAssets(tracks, exists);
    s.paused = false;
    s.stop = s.bed ? null : { at: t, cut: false };
    if (body.auto) s.auto = { reason: String(body.auto), at: t, ...(body.resume !== undefined ? { resume: body.resume || null } : {}) };
  } else if (action === 'stop' || action === 'cut') {
    s.bed = null; s.current = null; s.currentName = null; s.pool = []; s.paused = false;
    s.stop = { at: t, cut: action === 'cut' };
    if (action === 'cut') s.fx = [];
  } else if (action === 'pause') s.paused = true;
  else if (action === 'resume') s.paused = false;
  else if (action === 'volume') s.master = cleanVol(int(body.master, { name: 'volume', min: 0, max: 100 }));
  else if (action === 'fx') {
    const row = ambRow(ctx, actor, body.ambianceId);
    const tr = (parseJson(row.data).tracks || []).find((x) => x.id === String(body.trackId || ''));
    if (!tr) throw notFound('Piste introuvable.');
    if (!exists(tr.asset)) throw notFound('Fichier audio introuvable.');
    s.fx = [...s.fx, { n: s.seq, asset: tr.asset, vol: tr.vol, at: t, name: '' }].slice(-AMB.fxKeep);
    s.lastFx = { ambianceId: row.id, trackId: tr.id, at: t };
  }
  saveLive(ctx, actor.campaignId, s);
  publishLive(ctx, actor.campaignId);
  return s;
}
/** Commande du MJ : { action: play|stop|cut|pause|resume|volume|fx, ambianceId?, trackId?, master? }. */
export function command(ctx, actor, body = {}) {
  guard(ctx, actor);
  const { auto: _a, resume: _r, ...rest } = body || {};
  apply(ctx, actor, liveOf(ctx, actor.campaignId), rest);
  return live(ctx, actor);
}

// ------------------------------------------------------------ ambiance qui suit la soirée et qui réagit (3.0, lot 4)
/** Acteur « régie » d'une campagne (gestes automatiques : aucun compte ne les fait). */
const systemActor = (cid) => ({ user: { id: 'regie', displayName: '', lang: 'fr' }, userId: null, campaignId: cid, role: 'gm', isGm: true, system: true });
const ambianceAllowed = (ctx, cid) => moduleOn(ctx, cid, 'ambiance') && !isArchived(ctx, cid);
/** Ambiance qui porte ce déclencheur (la plus récemment modifiée), ou null. @param {any} ctx @param {string} cid @param {string} trigger */
export function triggered(ctx, cid, trigger) {
  const rows = listRows(ctx, cid).filter((r) => parseJson(r.data).trigger === trigger);
  rows.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  return rows[0]?.id || null;
}
/** Ambiance en cours (identifiant) et marque de l'automatique : { current, auto }. @param {any} ctx @param {string} cid */
export function currentOf(ctx, cid) {
  const s = liveOf(ctx, cid);
  return { current: s.current || null, auto: s.auto || null };
}
/**
 * Lance une ambiance toute seule (MJ11 : scène, ouverture, combat), en fondu ; ou l'arrête ({ stop: true }). Rien si le
 * module est éteint, la campagne archivée ou l'ambiance supprimée. Rend true si quelque chose a changé.
 * @param {any} ctx @param {string} cid @param {{ play?: string, stop?: boolean, reason: string, resume?: string|null }} d
 */
export function autoPlay(ctx, cid, d) {
  if (!ambianceAllowed(ctx, cid)) return false;
  const actor = systemActor(cid);
  try {
    if (d.stop) apply(ctx, actor, liveOf(ctx, cid), { action: 'stop', auto: d.reason });
    else apply(ctx, actor, liveOf(ctx, cid), { action: 'play', ambianceId: d.play, auto: d.reason, resume: d.resume });
    return true;
  } catch (e) { ctx.log?.warn?.('ambiance', `automatique : ${e?.message || e}`); return false; }
}
/**
 * Tension du combat (VP35, 0 à 2) : les couches « tension » de l'ambiance en cours montent, puis retombent. Seul le niveau
 * part vers l'écran de table (jamais un PV). Rend true si le niveau a changé.
 * @param {any} ctx @param {string} cid @param {number} level
 */
export function setTension(ctx, cid, level) {
  const l = Math.max(0, Math.min(2, Math.round(Number(level) || 0)));
  const cur = liveOf(ctx, cid);
  if ((cur.tension || 0) === l) return false;
  saveLive(ctx, cid, { ...cur, tension: l, seq: (cur.seq || 0) + 1, at: cur.at || now() });
  publishLive(ctx, cid);
  return true;
}

// ------------------------------------------------------------ son des écrans de table (en mémoire)
const SCREEN_ONLINE_MS = 75000; // l'écran redit son état toutes les 30 s
const SCREEN_LIMIT = 30;        // signalements par minute et par écran
const screensMap = (ctx) => { if (!ctx.ambianceScreens) ctx.ambianceScreens = new Map(); return ctx.ambianceScreens; };
/** État des écrans de table vu par le MJ : [{ ref, label, sound: 'on'|'blocked'|null, playing, online, at }]. */
function screens(ctx, actor) {
  const m = screensMap(ctx).get(actor.campaignId) || new Map();
  const t = Date.now();
  return listDisplays(ctx, actor).map((d) => {
    const x = m.get(d.ref);
    const online = !!x && t - x.ms < SCREEN_ONLINE_MS;
    return { ref: d.ref, label: d.label || '', sound: x && online ? (x.unlocked ? 'on' : 'blocked') : null, playing: !!(x && online && x.playing), online, at: x ? new Date(x.ms).toISOString() : null };
  });
}
/** L'écran de table dit si son son est activé (et s'il joue) ; le MJ est prévenu quand cela change. */
export function reportSound(ctx, token, body = {}) {
  const row = resolveDisplay(ctx, token);
  const ref = row.token_hash.slice(0, 12);
  const cid = row.campaign_id;
  const all = screensMap(ctx);
  if (!all.has(cid)) all.set(cid, new Map());
  const m = all.get(cid);
  const prev = m.get(ref);
  const t = Date.now();
  // limite de fréquence par écran (en plus de la limite générale de l'API)
  const win = prev && t - prev.win < 60000 ? prev.win : t;
  const hits = prev && win === prev.win ? prev.hits + 1 : 1;
  if (hits > SCREEN_LIMIT) throw new AppError(429, 'rate_limited', 'Trop de requêtes. Patiente un instant.');
  const next = { unlocked: body.unlocked === true, playing: body.playing === true, ms: t, win, hits };
  m.set(ref, next);
  const wasOnline = !!prev && t - prev.ms < SCREEN_ONLINE_MS;
  if (!wasOnline || prev.unlocked !== next.unlocked || prev.playing !== next.playing) ctx.hub?.publish(cid, { kind: 'ambiance', action: 'screen' }, (a) => !!a.isGm);
  return { ok: true };
}

// ------------------------------------------------------------ vues
/** État diffusé vu par le MJ (noms compris) et son des écrans de table. */
export function live(ctx, actor) {
  guard(ctx, actor);
  const s = liveOf(ctx, actor.campaignId);
  const nowMs = Date.now();
  return {
    seq: s.seq, at: s.at, master: s.master, paused: !!s.paused,
    current: s.current ? { id: s.current, name: s.currentName || '' } : null,
    playing: !!s.bed && !s.paused,
    bed: s.bed ? { key: s.bed.key, tracks: s.bed.tracks.map((x) => ({ ...x, src: `/api/campaigns/${actor.campaignId}/assets/${x.asset}` })) } : null,
    pool: (s.pool || []).map((a) => ({ asset: a, src: `/api/campaigns/${actor.campaignId}/assets/${a}` })),
    fx: pruneFx(s.fx, nowMs).map((x) => ({ n: x.n, asset: x.asset, vol: x.vol, age: Math.max(0, nowMs - Date.parse(x.at)), src: `/api/campaigns/${actor.campaignId}/assets/${x.asset}` })),
    lastFx: s.lastFx || null,
    stop: s.stop || null,
    tension: s.tension || 0,
    auto: s.auto ? { reason: s.auto.reason, at: s.auto.at } : null,
    screens: screens(ctx, actor),
  };
}

const offState = (extra = {}) => ({ off: true, ready: false, seq: 0, master: 80, paused: false, bed: null, fx: [], preload: [], stop: null, ...extra });
/** Lecture de l'écran de table : rien que des fichiers et des volumes (ni nom d'ambiance ni de fichier). */
export function displayAudio(ctx, token) {
  const row = resolveDisplay(ctx, token);
  const actor = displayActor(row);
  const cid = actor.campaignId;
  if (!moduleOn(ctx, cid, 'ambiance') || isArchived(ctx, cid)) return offState();
  const s = liveOf(ctx, cid);
  const nowMs = Date.now();
  const src = (a) => `/api/display/${encodeURIComponent(token)}/audio/${encodeURIComponent(a)}`;
  const ready = !!ctx.db.prepare("SELECT 1 FROM entries WHERE campaign_id = ? AND type = 'ambiance' AND deleted_at IS NULL LIMIT 1").get(cid);
  return {
    off: false, ready, seq: s.seq, master: s.master, paused: !!s.paused,
    bed: s.bed ? { key: s.bed.key, tracks: s.bed.tracks.map((x) => ({ id: x.id, src: src(x.asset), vol: x.vol, loop: !!x.loop, fadeIn: x.fadeIn, fadeOut: x.fadeOut, ...(x.tension ? { tension: true } : {}) })) } : null,
    fx: pruneFx(s.fx, nowMs).map((x) => ({ n: x.n, src: src(x.asset), vol: x.vol, age: Math.max(0, nowMs - Date.parse(x.at)) })),
    preload: (s.pool || []).map(src),
    stop: s.stop ? { cut: !!s.stop.cut } : null,
    // 3.0 (lot 4, VP35) : niveau de tension du combat (0 à 2) ; jamais un PV ni un nom
    tension: s.tension || 0,
  };
}
/** Fichier audio lu par l'écran de table : seulement s'il fait partie de ce qui est diffusé. */
export function displayAudioFile(ctx, token, assetId) {
  const row = resolveDisplay(ctx, token);
  const cid = row.campaign_id;
  const want = String(assetId || '');
  const ok = moduleOn(ctx, cid, 'ambiance') && !isArchived(ctx, cid) && allowedAssets(liveOf(ctx, cid), Date.now()).has(want);
  const a = ok ? ctx.db.prepare('SELECT * FROM assets WHERE id = ? AND campaign_id = ?').get(want, cid) : null;
  if (!a || !isAudioMime(a.mime) || isVoiceAsset(a.name)) throw notFound('Fichier introuvable.');
  return { file: path.join(ctx.config.uploadsDir, a.id), mime: a.mime, size: a.size, etag: sha256(`${a.id}:${a.sha256}`).slice(0, 24) };
}

/** Oublie l'état d'une campagne (module éteint : services/campaigns.js updateCampaign). */
export function forget(ctx, cid) { lives(ctx).delete(cid); screensMap(ctx).delete(cid); try { effacerEtat(ctx, SCOPE, cid); } catch { /* */ } }

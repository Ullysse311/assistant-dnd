// Chuchotements à la table (3.0, lot 4, JO4) : pendant une soirée en cours, un échange privé et éphémère entre deux à
// quatre membres (deux ou trois joueurs, ou avec le MJ ; jamais un invité ni l'écran de table). Migration 020 (tables
// whispers, whisper_members, whisper_messages) : rien ne passe par les entrées, donc ni recherche, ni activité, ni
// corbeille, ni export, ni droit de lecture du MJ.
// Droits (vérifiés ici, jamais seulement dans l'interface) :
//   - lire, écrire, quitter : les participants SEULEMENT (un autre membre, MJ compris, reçoit 404 : il n'apprend même
//     pas que le chuchotement existe) ;
//   - commencer : un joueur ou un MJ de la campagne, pendant une soirée en cours (409 no_live_session sinon), avec des
//     participants joueurs ou MJ de la campagne ;
//   - temps réel : l'avis { kind: 'whisper' } ne part qu'aux participants (audience du journal : leurs comptes), avec
//     le chuchotement tel que chacun le lit.
// Effacement : la tâche durable « chuchotements.effacer » (clé chuchotements:<soirée>) efface tout à la fin de la
// soirée (sessions.end la replanifie tout de suite) ; filet : 18 h après le dernier message, même si la soirée reste
// ouverte. Une soirée terminée ne montre plus ses chuchotements, même avant le passage de la tâche.
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { str } from '../lib/validate.js';
import { newId, now } from '../lib/ids.js';
import { parseJson } from '../db/index.js';
import { canReadEntry } from '../lib/perms.js';
import { definirTache, planifier } from '../lib/taches.js';
import { CHUCHO } from '../../shared/emojisfil.js';

const MSG = {
  whisper_members: 'Un chuchotement réunit de 2 à 4 membres, toi compris.',
  whisper_member: 'Participant inconnu : seuls les joueurs et les MJ de la campagne chuchotent.',
  whisper_limit: 'Trop de chuchotements pendant cette session.',
  whisper_full: 'Ce chuchotement est plein : commences-en un autre.',
};
const horloge = (ctx) => (typeof ctx.horloge === 'function' ? Number(ctx.horloge()) : Date.now());
const cleOf = (sessionId) => `chuchotements:${sessionId}`;

/** Soirée en cours lisible par l'acteur : celle demandée, sinon la plus récente ; null s'il n'y en a pas. */
function liveSession(ctx, actor, sessionId) {
  if (sessionId) {
    const s = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(sessionId));
    if (!s || s.type !== 'session' || s.deleted_at || s.campaign_id !== actor.campaignId || !canReadEntry(ctx, actor, s)) throw notFound('Session introuvable.');
    return parseJson(s.data).status === 'live' ? s : null;
  }
  return ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND data_status = 'live' ORDER BY created_at DESC LIMIT 5")
    .all(actor.campaignId).find((s) => canReadEntry(ctx, actor, s)) || null;
}
const isLive = (ctx, sessionId) => {
  const s = ctx.db.prepare('SELECT type, deleted_at, data FROM entries WHERE id = ?').get(sessionId);
  return !!s && s.type === 'session' && !s.deleted_at && parseJson(s.data).status === 'live';
};
const membersOf = (ctx, id) => ctx.db.prepare('SELECT user_id FROM whisper_members WHERE whisper_id = ? ORDER BY user_id').all(id).map((r) => r.user_id);
/** Membres de la campagne qui peuvent chuchoter (joueurs et MJ), avec leur nom. */
function tableOf(ctx, campaignId) {
  return ctx.db.prepare(`SELECT m.user_id AS id, m.role, u.display_name AS name FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.campaign_id = ? AND m.role IN ('gm', 'player') AND u.deleted_at IS NULL ORDER BY u.display_name COLLATE NOCASE`).all(campaignId);
}
/** Chuchotement lu par un participant, sinon 404 (aucun indice pour les autres, MJ compris). */
function rowFor(ctx, actor, id) {
  const w = ctx.db.prepare('SELECT * FROM whispers WHERE id = ?').get(String(id || ''));
  if (!w || w.campaign_id !== actor.campaignId || actor.display || !membersOf(ctx, w.id).includes(actor.userId) || !isLive(ctx, w.session_id)) throw notFound('Chuchotement introuvable.');
  return w;
}

/**
 * Vue d'un chuchotement pour un de ses participants.
 * @returns {{ id: string, sessionId: string, createdBy: string, createdAt: string, lastAt: string, members: { id: string, name: string, gm: boolean }[], messages: { id: string, by: string, name: string, body: string, at: string, mine: boolean }[] }}
 */
function view(ctx, actor, w) {
  const table = new Map(tableOf(ctx, w.campaign_id).map((m) => [m.id, m]));
  const name = (uid) => table.get(uid)?.name ?? ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(uid)?.display_name ?? '?';
  const members = membersOf(ctx, w.id).map((uid) => ({ id: uid, name: name(uid), gm: table.get(uid)?.role === 'gm' }));
  const messages = ctx.db.prepare('SELECT * FROM (SELECT m.*, m.rowid AS rn FROM whisper_messages m WHERE m.whisper_id = ? ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?) ORDER BY created_at, rn')
    .all(w.id, CHUCHO.messages).map((m) => ({ id: m.id, by: m.user_id, name: name(m.user_id), body: m.body, at: m.created_at, mine: m.user_id === actor.userId }));
  return { id: w.id, sessionId: w.session_id, createdBy: w.created_by, createdAt: w.created_at, lastAt: w.last_at, members, messages };
}

/** Avis temps réel aux seuls participants (liste donnée : ceux d'avant un départ ou un effacement). */
function publish(ctx, w, action, participants = membersOf(ctx, w.id)) {
  const ids = new Set(participants);
  ctx.hub?.publish(w.campaign_id, { kind: 'whisper', id: w.id, action }, (a) => !a.display && ids.has(a.userId), {
    project: (a) => {
      const cur = ctx.db.prepare('SELECT * FROM whispers WHERE id = ?').get(w.id);
      return cur && membersOf(ctx, w.id).includes(a.userId) && isLive(ctx, cur.session_id) ? { item: view(ctx, a, cur) } : { gone: true };
    },
  });
}

// ------------------------------------------------------------ effacement (tâche durable)
/** Efface les chuchotements donnés (avis « deleted » à leurs participants) ; rend leur nombre. */
function effacer(ctx, rows) {
  for (const w of rows) {
    const who = membersOf(ctx, w.id);
    ctx.db.prepare('DELETE FROM whispers WHERE id = ?').run(w.id);
    publish(ctx, w, 'deleted', who);
  }
  return rows.length;
}
definirTache('chuchotements.effacer', {
  maxAttempts: 5,
  run(ctx, { sessionId }) {
    const sid = String(sessionId || '');
    const rows = ctx.db.prepare('SELECT * FROM whispers WHERE session_id = ?').all(sid);
    if (!rows.length) return { effaces: 0 };
    if (!isLive(ctx, sid)) return { effaces: effacer(ctx, rows) };
    // soirée encore ouverte : le filet efface ce qui dort depuis 18 h, et repasse pour le reste
    const limite = horloge(ctx) - CHUCHO.gardeH * 3600_000;
    const vieux = rows.filter((w) => Date.parse(w.last_at) <= limite);
    const restent = rows.filter((w) => Date.parse(w.last_at) > limite);
    if (restent.length) planifier(ctx, 'chuchotements.effacer', { sessionId: sid }, { at: Math.min(...restent.map((w) => Date.parse(w.last_at))) + CHUCHO.gardeH * 3600_000 + 1000, cle: cleOf(sid) });
    return { effaces: effacer(ctx, vieux) };
  },
});
/** Filet : le dernier message + 18 h (replanifié à chaque message). */
const filet = (ctx, sessionId) => planifier(ctx, 'chuchotements.effacer', { sessionId }, { at: horloge(ctx) + CHUCHO.gardeH * 3600_000 + 1000, cle: cleOf(sessionId) });

/**
 * Fin de la soirée (services/sessions.js end) : effacement tout de suite (tâche durable, clé de la soirée). Ses
 * chuchotements ne sont déjà plus lisibles (soirée terminée).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} sessionId
 */
export function finSoiree(ctx, sessionId) {
  if (!ctx.db.prepare('SELECT 1 FROM whispers WHERE session_id = ? LIMIT 1').get(String(sessionId))) return;
  planifier(ctx, 'chuchotements.effacer', { sessionId: String(sessionId) }, { delaiSec: 0, cle: cleOf(sessionId) });
}

// ------------------------------------------------------------ gestes
/**
 * Mes chuchotements de la soirée en cours (ou de celle donnée) et la table à qui chuchoter.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ sessionId?: string }} [options]
 */
export function list(ctx, actor, { sessionId } = {}) {
  if (actor.role === 'guest' || actor.display) return { items: [], sessionId: null, table: [], limits: CHUCHO };
  const s = liveSession(ctx, actor, sessionId);
  if (!s) return { items: [], sessionId: null, table: [], limits: CHUCHO };
  const rows = ctx.db.prepare(`SELECT w.* FROM whispers w JOIN whisper_members m ON m.whisper_id = w.id
    WHERE w.session_id = ? AND m.user_id = ? ORDER BY w.last_at DESC`).all(s.id, actor.userId);
  const table = tableOf(ctx, actor.campaignId).filter((m) => m.id !== actor.userId).map((m) => ({ id: m.id, name: m.name, gm: m.role === 'gm' }));
  return { items: rows.map((w) => view(ctx, actor, w)), sessionId: s.id, table, limits: CHUCHO };
}

/**
 * Commence un chuchotement (ou reprend celui qui réunit exactement les mêmes membres pendant cette soirée) :
 * { with: [userId…] (1 à 3 autres), body?, sessionId? }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ with?: string[], body?: string, sessionId?: string }} body
 */
export function create(ctx, actor, body = {}) {
  if (actor.role === 'guest' || actor.display) throw forbidden('Un invité ne chuchote pas.');
  const others = [...new Set((Array.isArray(body.with) ? body.with : []).map((x) => String(x || '')).filter((x) => x && x !== actor.userId))];
  if (others.length + 1 < CHUCHO.min || others.length + 1 > CHUCHO.max) throw bad(MSG.whisper_members, 'whisper_members');
  const table = new Set(tableOf(ctx, actor.campaignId).map((m) => m.id));
  if (!table.has(actor.userId) || others.some((u) => !table.has(u))) throw bad(MSG.whisper_member, 'whisper_member');
  const text = body.body != null && String(body.body).trim() ? str(body.body, { name: 'message', min: 1, max: CHUCHO.texte }) : null;
  const s = liveSession(ctx, actor, body.sessionId);
  if (!s) throw new AppError(409, 'no_live_session', 'Aucune session en cours : on chuchote pendant la session.');
  const all = [actor.userId, ...others].sort();
  const t = now();
  let w = ctx.db.prepare(`SELECT w.* FROM whispers w JOIN whisper_members m ON m.whisper_id = w.id WHERE w.session_id = ? AND m.user_id = ?`).all(s.id, actor.userId)
    .find((x) => membersOf(ctx, x.id).join(',') === all.join(','));
  const created = !w;
  ctx.db.transaction(() => {
    if (!w) {
      if (ctx.db.prepare('SELECT COUNT(*) n FROM whispers WHERE session_id = ?').get(s.id).n >= CHUCHO.parSoiree) throw new AppError(409, 'whisper_limit', MSG.whisper_limit);
      const id = newId();
      ctx.db.prepare('INSERT INTO whispers (id, campaign_id, session_id, created_by, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?)').run(id, actor.campaignId, s.id, actor.userId, t, t);
      const ins = ctx.db.prepare('INSERT INTO whisper_members (whisper_id, user_id) VALUES (?, ?)');
      for (const u of all) ins.run(id, u);
      w = ctx.db.prepare('SELECT * FROM whispers WHERE id = ?').get(id);
    }
    if (text) addMessage(ctx, actor, w, text, t);
  })();
  w = ctx.db.prepare('SELECT * FROM whispers WHERE id = ?').get(w.id);
  filet(ctx, s.id);
  publish(ctx, w, created ? 'created' : 'message');
  return view(ctx, actor, w);
}

function addMessage(ctx, actor, w, text, t) {
  if (ctx.db.prepare('SELECT COUNT(*) n FROM whisper_messages WHERE whisper_id = ?').get(w.id).n >= CHUCHO.messages) throw new AppError(409, 'whisper_full', MSG.whisper_full);
  ctx.db.prepare('INSERT INTO whisper_messages (id, whisper_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)').run(newId(), w.id, actor.userId, text, t);
  ctx.db.prepare('UPDATE whispers SET last_at = ? WHERE id = ?').run(t, w.id);
}

/**
 * Écrit dans un chuchotement (participant seulement).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {string} body
 */
export function say(ctx, actor, id, body) {
  if (actor.role === 'guest' || actor.display) throw forbidden('Un invité ne chuchote pas.');
  const w = rowFor(ctx, actor, id);
  const text = str(body, { name: 'message', min: 1, max: CHUCHO.texte });
  addMessage(ctx, actor, w, text, now());
  filet(ctx, w.session_id);
  const after = ctx.db.prepare('SELECT * FROM whispers WHERE id = ?').get(w.id);
  publish(ctx, after, 'message');
  return view(ctx, actor, after);
}

/**
 * Quitte un chuchotement ; s'il reste moins de deux participants, il est effacé.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 */
export function leave(ctx, actor, id) {
  const w = rowFor(ctx, actor, id);
  const before = membersOf(ctx, w.id);
  if (before.length - 1 < CHUCHO.min) {
    ctx.db.prepare('DELETE FROM whispers WHERE id = ?').run(w.id);
    publish(ctx, w, 'deleted', before);
    return { ok: true, deleted: true };
  }
  ctx.db.prepare('DELETE FROM whisper_members WHERE whisper_id = ? AND user_id = ?').run(w.id, actor.userId);
  publish(ctx, w, 'left', before);
  return { ok: true, deleted: false };
}

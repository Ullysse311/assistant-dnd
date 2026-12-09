// Carnet de bord du MJ (3.2, lot 10, MJ7) : chronomètre de la session, marques rapides (« à reprendre », « idée »,
// promesse faite à un joueur, « a brillé »), reprises dans le plan de la session suivante.
// Table gm_logbook (migration 028). Privé à l'équipe des MJ de la campagne : ni joueur, ni invité, ni écran de table
// (403) ; les avis temps réel ne partent qu'aux MJ. Une marque « a brillé » nourrit l'équilibre des projecteurs
// (services/projecteurs.js), le brouillon de session (services/brouillon.js) reprend les marques ouvertes.
import { bad, forbidden, notFound, AppError } from '../lib/errors.js';
import { newId, now } from '../lib/ids.js';
import { str, oneOf } from '../lib/validate.js';
import { parseJson } from '../db/index.js';
import { LOG_KINDS, LOG_STATUS, LOG_LIMITS, CARRIED_KINDS, sessionClock } from '../../shared/carnet-bord.js';

export { LOG_KINDS, LOG_LIMITS };

/** MJ de la campagne seulement (l'écran de table n'est pas un MJ, même ouvert par lui). */
export function assertGm(actor) {
  if (!actor?.isGm || actor.display) throw forbidden('Réservé au MJ.');
}

const sessionRow = (ctx, cid, id) => {
  const r = id ? ctx.db.prepare("SELECT * FROM entries WHERE id = ? AND campaign_id = ? AND type = 'session' AND deleted_at IS NULL").get(String(id), cid) : null;
  return r || null;
};
/** Session en cours la plus récente de la campagne (ou null). */
export function liveSession(ctx, cid) {
  return ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND json_extract(data, '$.status') = 'live' ORDER BY created_at DESC LIMIT 1").get(cid) || null;
}
/** Dernière session (en cours d'abord, sinon la plus récente) : celle que montre le carnet par défaut. */
function currentSession(ctx, cid) {
  return liveSession(ctx, cid) || ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1").get(cid) || null;
}

/** Joueurs de la campagne et leurs personnages actifs (pour choisir à qui une promesse est faite). */
export function players(ctx, cid) {
  const chars = ctx.db.prepare("SELECT id, owner_id, name FROM characters WHERE campaign_id = ? AND status = 'active' ORDER BY name").all(cid);
  return ctx.db.prepare("SELECT u.id, u.display_name, u.username FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ? AND m.role = 'player' ORDER BY u.display_name COLLATE NOCASE").all(cid)
    .map((u) => ({ id: u.id, name: u.display_name || u.username, characters: chars.filter((c) => c.owner_id === u.id).map((c) => ({ id: c.id, name: c.name })) }));
}

function itemOut(ctx, r, cache) {
  const name = (uid) => {
    if (!uid) return null;
    if (!cache.users.has(uid)) cache.users.set(uid, ctx.db.prepare('SELECT display_name, username FROM users WHERE id = ?').get(uid));
    const u = cache.users.get(uid);
    return u ? u.display_name || u.username : null;
  };
  const charName = (id) => {
    if (!id) return null;
    if (!cache.chars.has(id)) cache.chars.set(id, ctx.db.prepare('SELECT name FROM characters WHERE id = ? AND campaign_id = ?').get(id, r.campaign_id)?.name || null);
    return cache.chars.get(id);
  };
  const sess = (id) => {
    if (!id) return null;
    if (!cache.sessions.has(id)) {
      const s = ctx.db.prepare("SELECT title, data FROM entries WHERE id = ? AND type = 'session'").get(id);
      cache.sessions.set(id, s ? { title: s.title, number: parseJson(s.data).number ?? null } : null);
    }
    return cache.sessions.get(id);
  };
  const s = sess(r.session_id);
  return {
    id: r.id, kind: r.kind, text: r.text || '', status: r.status, elapsed: r.elapsed ?? null,
    userId: r.user_id || null, userName: name(r.user_id), characterId: r.character_id || null, characterName: charName(r.character_id),
    sessionId: r.session_id || null, sessionTitle: s?.title || null, sessionNumber: s?.number ?? null,
    authorId: r.author_id || null, authorName: name(r.author_id), planId: r.plan_id || null,
    doneAt: r.done_at || null, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
const newCache = () => ({ users: new Map(), chars: new Map(), sessions: new Map() });

/**
 * Le carnet : la session montrée (en cours, sinon la dernière, ou celle demandée), son chronomètre, ses marques
 * (récentes d'abord), les marques ouvertes reprises d'autres sessions et les joueurs.
 * @param {any} ctx @param {any} actor @param {{ session?: string }} [q]
 */
export function view(ctx, actor, { session } = {}) {
  assertGm(actor);
  const cid = actor.campaignId;
  const s = session ? sessionRow(ctx, cid, session) : currentSession(ctx, cid);
  if (session && !s) throw notFound('Session introuvable.');
  const cache = newCache();
  const items = s ? ctx.db.prepare(`SELECT * FROM gm_logbook WHERE campaign_id = ? AND session_id = ? ORDER BY created_at DESC LIMIT ${LOG_LIMITS.perSession}`).all(cid, s.id).map((r) => itemOut(ctx, r, cache)) : [];
  const d = s ? parseJson(s.data) : null;
  // Reprises : les marques ouvertes des autres sessions. Une session terminée montrée par défaut ne retient rien :
  // ses marques ouvertes sont justement celles à reprendre au plan suivant.
  const except = s && (session || d.status === 'live') ? s.id : '';
  const carried = ctx.db.prepare(`SELECT * FROM gm_logbook WHERE campaign_id = ? AND status = 'open' AND kind IN (${CARRIED_KINDS.map(() => '?').join(', ')}) AND (session_id IS NULL OR session_id != ?) ORDER BY created_at DESC LIMIT ${LOG_LIMITS.list}`)
    .all(cid, ...CARRIED_KINDS, except).map((r) => itemOut(ctx, r, cache));
  return {
    session: s ? { id: s.id, title: s.title, status: d.status || null, number: d.number ?? null, startedAt: d.startedAt || null, endedAt: d.endedAt || null } : null,
    clock: s ? sessionClock(d, now()) : null,
    now: now(),
    items, carried, players: players(ctx, cid),
  };
}

/**
 * Marques ouvertes reprises (pour le plan de session et le brouillon).
 * @param {any} ctx @param {any} actor @param {{ exceptSession?: string|null, limit?: number }} [q]
 */
export function carried(ctx, actor, { exceptSession = null, limit = LOG_LIMITS.list } = {}) {
  assertGm(actor);
  const cache = newCache();
  return ctx.db.prepare(`SELECT * FROM gm_logbook WHERE campaign_id = ? AND status = 'open' AND kind IN (${CARRIED_KINDS.map(() => '?').join(', ')}) AND (session_id IS NULL OR session_id != ?) ORDER BY created_at DESC LIMIT ?`)
    .all(actor.campaignId, ...CARRIED_KINDS, exceptSession || '', Math.min(LOG_LIMITS.list, Math.max(1, Number(limit) || LOG_LIMITS.list))).map((r) => itemOut(ctx, r, cache));
}

/** Marques « a brillé » d'une campagne (projecteurs) : { sessionId, userId, characterId }. */
export function shineMarks(ctx, cid, sessionIds) {
  if (!sessionIds.length) return [];
  return ctx.db.prepare(`SELECT session_id, user_id, character_id FROM gm_logbook WHERE campaign_id = ? AND kind = 'shine' AND status != 'dropped' AND session_id IN (${sessionIds.map(() => '?').join(', ')})`)
    .all(cid, ...sessionIds).map((r) => ({ sessionId: r.session_id, userId: r.user_id, characterId: r.character_id }));
}

const notice = (ctx, cid, id, action) => ctx.hub?.publish(cid, { kind: 'logbook', id, action }, (a) => !!a.isGm && !a.display);

/**
 * Joueur et personnage visés (facultatifs) : un joueur de la campagne, un personnage à lui.
 * @param {any} ctx @param {string} cid @param {{ userId?: string, characterId?: string }} who
 */
function target(ctx, cid, { userId, characterId }) {
  let uid = userId ? String(userId) : null;
  const chid = characterId ? String(characterId) : null;
  if (chid) {
    const c = ctx.db.prepare('SELECT owner_id FROM characters WHERE id = ? AND campaign_id = ?').get(chid, cid);
    if (!c) throw bad('Personnage introuvable.');
    if (uid && c.owner_id !== uid) throw bad('Ce personnage n’est pas à ce joueur.');
    uid = c.owner_id;
  }
  if (uid && !ctx.db.prepare("SELECT 1 FROM memberships WHERE campaign_id = ? AND user_id = ? AND role != 'guest'").get(cid, uid)) throw bad('Joueur introuvable dans cette campagne.');
  return { uid, chid };
}

/**
 * Nouvelle marque : { kind, text, userId?, characterId?, sessionId? }. Sans sessionId : la session en cours (sinon
 * aucune, une note de préparation). Le moment (elapsed) est celui du chronomètre de la session, calculé ici.
 * @param {any} ctx @param {any} actor @param {any} [body]
 */
export function add(ctx, actor, body = {}) {
  assertGm(actor);
  const cid = actor.campaignId;
  const kind = oneOf(body.kind, LOG_KINDS, { name: 'genre' });
  const text = str(body.text ?? '', { name: 'texte', max: LOG_LIMITS.text });
  const s = body.sessionId ? sessionRow(ctx, cid, body.sessionId) : liveSession(ctx, cid);
  if (body.sessionId && !s) throw notFound('Session introuvable.');
  const { uid, chid } = target(ctx, cid, body);
  if (kind === 'shine' && !uid) throw bad('Choisis le joueur qui a brillé.');
  if (!text && kind !== 'shine') throw bad('Écris quelques mots.');
  if (s && ctx.db.prepare('SELECT COUNT(*) n FROM gm_logbook WHERE campaign_id = ? AND session_id = ?').get(cid, s.id).n >= LOG_LIMITS.perSession) throw new AppError(413, 'logbook_full', `Le carnet garde ${LOG_LIMITS.perSession} marques par session au plus.`);
  if (ctx.db.prepare("SELECT COUNT(*) n FROM gm_logbook WHERE campaign_id = ? AND status = 'open'").get(cid).n >= LOG_LIMITS.open) throw new AppError(413, 'logbook_full', `Le carnet garde ${LOG_LIMITS.open} marques ouvertes au plus : marque-en d’abord comme faites.`);
  const clock = s ? sessionClock(parseJson(s.data), now()) : null;
  const id = newId();
  const t = now();
  // une marque « a brillé » ou une note n'attend rien : close d'emblée (elle ne sera pas reprise dans le plan)
  const status = CARRIED_KINDS.includes(kind) ? 'open' : 'done';
  ctx.db.prepare('INSERT INTO gm_logbook (id, campaign_id, session_id, author_id, kind, text, user_id, character_id, elapsed, status, done_at, done_by, plan_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)')
    .run(id, cid, s?.id || null, actor.userId, kind, text, uid, chid, clock && s && parseJson(s.data).status === 'live' ? clock.elapsed : null, status, status === 'done' ? t : null, status === 'done' ? actor.userId : null, t, t);
  notice(ctx, cid, id, 'created');
  return itemOut(ctx, ctx.db.prepare('SELECT * FROM gm_logbook WHERE id = ?').get(id), newCache());
}

const rowOf = (ctx, actor, id) => {
  const r = ctx.db.prepare('SELECT * FROM gm_logbook WHERE id = ? AND campaign_id = ?').get(String(id || ''), actor.campaignId);
  if (!r) throw notFound('Marque du carnet introuvable.');
  return r;
};

/** Modifier une marque : { text?, status?, planId? } (planId : le plan de session où elle a été reprise, ou null). */
export function update(ctx, actor, id, body = {}) {
  assertGm(actor);
  const r = rowOf(ctx, actor, id);
  const text = body.text !== undefined ? str(body.text, { name: 'texte', max: LOG_LIMITS.text }) : r.text;
  const status = body.status !== undefined ? oneOf(body.status, LOG_STATUS, { name: 'statut' }) : r.status;
  let planId = r.plan_id;
  if (body.planId !== undefined) {
    planId = body.planId ? String(body.planId) : null;
    if (planId && !ctx.db.prepare("SELECT 1 FROM entries WHERE id = ? AND campaign_id = ? AND type = 'plan' AND deleted_at IS NULL").get(planId, actor.campaignId)) throw notFound('Plan de session introuvable.');
  }
  const t = now();
  const closing = status !== 'open' && r.status === 'open';
  ctx.db.prepare('UPDATE gm_logbook SET text = ?, status = ?, plan_id = ?, done_at = ?, done_by = ?, updated_at = ? WHERE id = ?')
    .run(text, status, planId, status === 'open' ? null : closing ? t : r.done_at, status === 'open' ? null : closing ? actor.userId : r.done_by, t, r.id);
  notice(ctx, actor.campaignId, r.id, 'updated');
  return itemOut(ctx, ctx.db.prepare('SELECT * FROM gm_logbook WHERE id = ?').get(r.id), newCache());
}

export function remove(ctx, actor, id) {
  assertGm(actor);
  const r = rowOf(ctx, actor, id);
  ctx.db.prepare('DELETE FROM gm_logbook WHERE id = ?').run(r.id);
  notice(ctx, actor.campaignId, r.id, 'deleted');
  return { ok: true };
}

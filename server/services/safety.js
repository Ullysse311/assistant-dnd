// Outils de sécurité à la table (2.3, lot « Soirée de jeu », M4).
// - Lignes et voiles : chaque membre note les siens, en privé ; la table (MJ compris) n'en voit qu'une synthèse sans
//   nom, sujets regroupés et comptés (shared/safety.js). Seul le membre relit et modifie sa propre liste.
// - Carte X : un toucher prévient le ou les MJ « quelqu'un à la table », sans jamais dire qui (ni dans l'avis, ni en
//   base, ni dans la soirée) ; elle peut mettre la soirée (et l'écran de table) en pause. Gardée en mémoire seulement.
// - Bilan de fin de séance : une réponse par membre présent et par séance ; qui a répondu et ce qui a été répondu sont
//   rangés dans deux tables sans lien (migration 011). Le MJ voit les totaux et les mots, mélangés, à partir de deux
//   réponses.
import crypto from 'node:crypto';
import { AppError, bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { oneOf, str } from '../lib/validate.js';
import { now } from '../lib/ids.js';
import { parseJson, toJson } from '../db/index.js';
import { notifyUser } from './notifications.js';
import * as sessions from './sessions.js';
import { SAFETY_LIMITS, MOODS, cleanTopics, synthesis } from '../../shared/safety.js';

const X_KEEP = 3 * 3600e3; // la carte X reste signalée au MJ 3 h au plus (ou jusqu'à « Vu »)
const X_GAP = 20_000; // une carte X par membre toutes les 20 secondes au plus
const ASK_DAYS = 3; // le bilan est proposé 3 jours après la séance…
const ANSWER_DAYS = 7; // … et accepté 7 jours
const MIN_SHOWN = 2; // le MJ ne voit les réponses d'une séance qu'à partir de 2 (anonymat)

const xState = new Map(); // campagne → { at, n } (dernière carte X, mémoire seulement)
const xLast = new Map(); // `${campagne}:${compte}` → instant (anti-rebond, mémoire seulement)

const notGuest = (actor) => { if (actor.role === 'guest') throw forbidden('Un invité ne participe pas à la sécurité de la table.'); };
const gmIds = (ctx, cid) => ctx.db.prepare("SELECT user_id FROM memberships WHERE campaign_id = ? AND role = 'gm'").all(cid).map((r) => r.user_id);
const recentX = (cid) => { const x = xState.get(cid); return x && Date.now() - Date.parse(x.at) < X_KEEP ? x : null; };

/** Séances terminées récemment (les plus récentes d'abord). */
function endedSessions(ctx, cid, { days = 30, limit = 5 } = {}) {
  const rows = ctx.db.prepare("SELECT id, title, data FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND json_extract(data, '$.status') = 'ended' ORDER BY created_at DESC LIMIT 40").all(cid);
  const since = Date.now() - days * 864e5;
  return rows.map((r) => ({ id: r.id, title: r.title, d: parseJson(r.data) }))
    .filter((r) => r.d.endedAt && Date.parse(r.d.endedAt) >= since)
    .sort((a, b) => Date.parse(b.d.endedAt) - Date.parse(a.d.endedAt))
    .slice(0, limit);
}
const wasThere = (s, userId) => (Array.isArray(s.d.present) ? s.d.present : []).includes(userId);

/** Vue de la sécurité de la table pour un membre. */
export function get(ctx, actor) {
  const cid = actor.campaignId;
  // listes des membres actuels (un membre parti ne compte plus), invités exclus
  const rows = ctx.db.prepare(`SELECT s.user_id, s.lines, s.veils FROM safety_limits s JOIN memberships m ON m.campaign_id = s.campaign_id AND m.user_id = s.user_id
    WHERE s.campaign_id = ? AND m.role != 'guest'`).all(cid);
  const mineRow = rows.find((r) => r.user_id === actor.userId);
  const lists = rows.map((r) => ({ lines: parseJson(r.lines, []), veils: parseJson(r.veils, []) })).filter((l) => l.lines.length || l.veils.length);
  const out = {
    mine: actor.role === 'guest' ? null : { lines: parseJson(mineRow?.lines, []), veils: parseJson(mineRow?.veils, []) },
    table: { ...synthesis(lists), members: lists.length },
  };
  if (actor.isGm) {
    const x = recentX(cid);
    out.x = x ? { at: x.at, n: x.n } : null;
    out.feedback = endedSessions(ctx, cid).map((s) => {
      const fb = ctx.db.prepare('SELECT mood, note FROM safety_feedback WHERE session_id = ? AND campaign_id = ?').all(s.id, cid);
      const base = { sessionId: s.id, title: s.title, endedAt: s.d.endedAt.slice(0, 10), total: fb.length, minShown: MIN_SHOWN };
      if (fb.length < MIN_SHOWN) return { ...base, counts: null, notes: [] };
      const counts = Object.fromEntries(MOODS.map((m) => [m, fb.filter((f) => f.mood === m).length]));
      // mots triés (jamais dans l'ordre d'arrivée, qui trahirait qui a répondu quand)
      const notes = fb.map((f) => f.note).filter(Boolean).sort((a, b) => a.localeCompare(b));
      return { ...base, counts, notes };
    }).filter((s) => s.total);
  }
  if (actor.role !== 'guest') {
    // bilan à proposer : la dernière séance terminée depuis moins de 3 jours, où j'étais, à laquelle je n'ai pas répondu
    const last = endedSessions(ctx, cid, { days: ASK_DAYS, limit: 1 })[0];
    const done = last && ctx.db.prepare('SELECT 1 FROM safety_voters WHERE session_id = ? AND user_id = ?').get(last.id, actor.userId);
    out.ask = last && wasThere(last, actor.userId) && !done && !actor.isGm ? { sessionId: last.id, title: last.title, endedAt: last.d.endedAt } : null;
  }
  return out;
}

/** Mes lignes et voiles (remplace les deux listes). */
export function setMine(ctx, actor, body = {}) {
  notGuest(actor);
  const lines = cleanTopics(body.lines), veils = cleanTopics(body.veils);
  if (!lines || !veils) throw bad(`Au plus ${SAFETY_LIMITS.items} sujets de ${SAFETY_LIMITS.text} caractères par liste.`);
  const cid = actor.campaignId;
  if (!lines.length && !veils.length) ctx.db.prepare('DELETE FROM safety_limits WHERE campaign_id = ? AND user_id = ?').run(cid, actor.userId);
  else {
    ctx.db.prepare(`INSERT INTO safety_limits (campaign_id, user_id, lines, veils, updated_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(campaign_id, user_id) DO UPDATE SET lines = excluded.lines, veils = excluded.veils, updated_at = excluded.updated_at`).run(cid, actor.userId, toJson(lines), toJson(veils), now());
  }
  // la synthèse change pour toute la table : un signal sans contenu ni auteur
  ctx.hub?.publish(cid, { kind: 'safety', action: 'limits' });
  return get(ctx, actor);
}

/**
 * Carte X : prévient les MJ sans dire qui. pause : la soirée en cours passe en pause (comme le geste du MJ, mais sans
 * auteur), ce qui met aussi l'écran de table en pause.
 */
export function xCard(ctx, actor, { pause = false } = {}) {
  notGuest(actor);
  const cid = actor.campaignId;
  const k = `${cid}:${actor.userId}`;
  if (Date.now() - (xLast.get(k) || 0) < X_GAP) throw new AppError(429, 'rate_limited', 'Carte X déjà envoyée : le MJ est prévenu.');
  for (const [key, at] of xLast) if (Date.now() - at >= X_GAP) xLast.delete(key); // rien ne reste au-delà de 20 s
  xLast.set(k, Date.now());
  const cur = recentX(cid);
  xState.set(cid, { at: now(), n: (cur ? cur.n : 0) + 1 });
  let paused = false;
  if (pause === true) {
    // la soirée où je suis (la plus récente), comme le client (pickLive)
    const at = (x) => Date.parse(x.data?.startedAt || x.createdAt || '') || 0;
    const all = sessions.live(ctx, actor).sort((a, b) => at(b) - at(a));
    const live = all.find((x) => (x.data?.present || []).includes(actor.userId)) || all[0];
    if (live) paused = sessions.pauseAnonymous(ctx, actor, live.id);
  }
  for (const uid of gmIds(ctx, cid)) {
    if (uid !== actor.userId) notifyUser(ctx, uid, cid, 'safety_x', { paused }, { push: true, store: false });
  }
  ctx.hub?.publish(cid, { kind: 'safety', action: 'x' }, (a) => a.isGm);
  return { ok: true, paused };
}

/** Le MJ a vu la carte X : le bandeau disparaît pour tous les MJ. */
export function xSeen(ctx, actor) {
  if (!actor.isGm) throw forbidden('Seul le MJ peut faire ça.');
  xState.delete(actor.campaignId);
  ctx.hub?.publish(actor.campaignId, { kind: 'safety', action: 'x' }, (a) => a.isGm);
  return { ok: true };
}

/** Bilan de fin de séance : { sessionId, mood: good | mixed | uneasy, note? } ; une réponse par membre présent. */
export function feedback(ctx, actor, body = {}) {
  notGuest(actor);
  const cid = actor.campaignId;
  const s = endedSessions(ctx, cid, { days: ANSWER_DAYS, limit: 20 }).find((x) => x.id === body.sessionId);
  if (!s) throw notFound('Séance introuvable ou trop ancienne.');
  if (!wasThere(s, actor.userId)) throw forbidden('Tu n’étais pas à cette séance.');
  const mood = oneOf(body.mood, MOODS, { name: 'réponse' });
  const note = str(body.note ?? '', { max: SAFETY_LIMITS.note, name: 'mot' }) || null;
  ctx.db.transaction(() => {
    const r = ctx.db.prepare('INSERT OR IGNORE INTO safety_voters (session_id, campaign_id, user_id) VALUES (?, ?, ?)').run(s.id, cid, actor.userId);
    if (!r.changes) throw conflict('Tu as déjà répondu pour cette séance.');
    ctx.db.prepare('INSERT INTO safety_feedback (session_id, id, campaign_id, mood, note, created_on) VALUES (?, ?, ?, ?, ?, ?)')
      .run(s.id, crypto.randomBytes(12).toString('base64url'), cid, mood, note, now().slice(0, 10));
  })();
  ctx.hub?.publish(cid, { kind: 'safety', action: 'feedback' }, (a) => a.isGm);
  return { ok: true };
}

// pour les tests : oublie l'état en mémoire
export function _reset() { xState.clear(); xLast.clear(); }

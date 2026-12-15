// Retours de la table sur l'appli (4.3, rail : « boucle de retours », migration 031).
// - Après une session : deux questions (« Qu'est-ce qui t'a servi ce soir ? », « Qu'est-ce qui t'a gêné ? »),
//   proposées trois jours à qui était présent (MJ compris), acceptées sept jours, une réponse par compte et par session.
//   Elles sont à côté du bilan anonyme de la sécurité (services/safety.js) mais n'en font pas partie : elles sont
//   SIGNÉES, pour que l'administrateur puisse demander une précision, et rien n'en est montré à la table ni au MJ.
// - « Signaler un souci » (menu « … ») : un texte, l'écran ouvert (sans identifiant, errorlog.normalizePlace), les
//   versions du serveur et du client, et les dernières erreurs du navigateur de ce compte (journal des erreurs, 30 min,
//   5 au plus), copiées au moment du signalement. Les administrateurs complets en sont avisés (avis `app_feedback`).
// - Lecture : Réglages → Administration → Retours de la table, administrateur complet seulement (lib/roles-admin.js :
//   la route n'a aucune portée déléguée). Gestes « Lu » et « Supprimer ». Un retour part avec son compte et après un an.
import { AppError, bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str } from '../lib/validate.js';
import { newId, now, clock } from '../lib/ids.js';
import { parseJson } from '../db/index.js';
import { normalizePlace } from './errorlog.js';
import { notifyUser } from './notifications.js';
import { endedSessions, wasThere } from './safety.js';

export const LIMITES = Object.freeze({ texte: 1000, parHeure: 5, erreurs: 5, minutesErreurs: 30, joursGardes: 365 });
const ASK_DAYS = 3; // proposé 3 jours après la session…
const ANSWER_DAYS = 7; // … accepté 7 jours (comme le bilan de la sécurité)

const notGuest = (actor) => { if (actor.role === 'guest') throw forbidden('Un invité ne donne pas de retour sur une session.'); };
const answered = (ctx, sid, uid) => !!ctx.db.prepare("SELECT 1 FROM app_feedback WHERE kind = 'session' AND session_id = ? AND user_id = ?").get(sid, uid);

/** Les deux questions à proposer : la dernière session terminée depuis moins de 3 jours, où j'étais, sans réponse. */
export function demande(ctx, actor) {
  if (actor.role === 'guest') return { ask: null };
  const last = endedSessions(ctx, actor.campaignId, { days: ASK_DAYS, limit: 1 })[0];
  const ok = last && wasThere(last, actor.userId) && !answered(ctx, last.id, actor.userId);
  return { ask: ok ? { sessionId: last.id, title: last.title, endedAt: last.d.endedAt } : null };
}

/** Réponse aux deux questions : { sessionId, helped?, bothered? } (au moins l'une des deux). */
export function repondre(ctx, actor, body = {}) {
  notGuest(actor);
  const cid = actor.campaignId;
  const s = endedSessions(ctx, cid, { days: ANSWER_DAYS, limit: 20 }).find((x) => x.id === body.sessionId);
  if (!s) throw notFound('Session introuvable ou trop ancienne.');
  if (!wasThere(s, actor.userId)) throw forbidden('Tu n’étais pas à cette session.');
  const helped = str(body.helped ?? '', { max: LIMITES.texte, name: 'ce qui a servi', trim: false }).trim() || null;
  const bothered = str(body.bothered ?? '', { max: LIMITES.texte, name: 'ce qui a gêné', trim: false }).trim() || null;
  if (!helped && !bothered) throw bad('Écris au moins une des deux réponses.');
  try {
    ctx.db.prepare("INSERT INTO app_feedback (id, kind, user_id, campaign_id, session_id, helped, bothered, version, created_at) VALUES (?, 'session', ?, ?, ?, ?, ?, ?, ?)")
      .run(newId(), actor.userId, cid, s.id, helped, bothered, String(ctx.version || '').slice(0, 40) || null, now());
  } catch (e) {
    if (/UNIQUE/.test(String(e?.message))) throw conflict('Tu as déjà répondu pour cette session.');
    throw e;
  }
  trim(ctx);
  return { ok: true };
}

/**
 * « Signaler un souci » : { text, place?, version?, campaignId? }. Tout compte connecté ; 5 par heure au plus.
 * La campagne n'est notée que si le compte en est membre ; les erreurs viennent du journal (jamais du client).
 */
export function signaler(ctx, user, body = {}) {
  const text = str(body.text, { min: 1, max: LIMITES.texte, name: 'souci', trim: false }).trim();
  if (!text) throw bad('Champ « souci » obligatoire.', 'missing_field', { field: 'souci' });
  const heure = new Date(clock() - 3600e3).toISOString();
  const n = ctx.db.prepare("SELECT COUNT(*) n FROM app_feedback WHERE user_id = ? AND kind = 'report' AND created_at > ?").get(user.id, heure).n;
  if (n >= LIMITES.parHeure) throw new AppError(429, 'rate_limited', 'Tu as déjà signalé plusieurs soucis cette heure-ci : réessaie un peu plus tard.');
  const cid = typeof body.campaignId === 'string' && ctx.db.prepare('SELECT 1 FROM memberships WHERE campaign_id = ? AND user_id = ?').get(body.campaignId, user.id) ? body.campaignId : null;
  const depuis = new Date(clock() - LIMITES.minutesErreurs * 60e3).toISOString();
  const erreurs = ctx.db.prepare("SELECT message, place, count, last_at AS at FROM error_log WHERE user_id = ? AND source = 'client' AND last_at > ? ORDER BY last_at DESC LIMIT ?")
    .all(user.id, depuis, LIMITES.erreurs).map((e) => ({ message: String(e.message).slice(0, 300), place: e.place || '', count: e.count, at: e.at }));
  const client = typeof body.version === 'string' ? body.version.replace(/[^\w.:+ -]/g, '').slice(0, 20) : '';
  const version = (client ? `${ctx.version || ''} · ${client}` : String(ctx.version || '')).slice(0, 40) || null;
  const id = newId();
  ctx.db.prepare("INSERT INTO app_feedback (id, kind, user_id, campaign_id, body, place, version, errors, created_at) VALUES (?, 'report', ?, ?, ?, ?, ?, ?, ?)")
    .run(id, user.id, cid, text, normalizePlace(typeof body.place === 'string' ? body.place : '') || null, version, erreurs.length ? JSON.stringify(erreurs) : null, now());
  trim(ctx);
  // avis aux administrateurs complets (pas à soi-même) : qui, et le début du texte
  const admins = ctx.db.prepare('SELECT id FROM users WHERE is_admin = 1 AND disabled = 0 AND deleted_at IS NULL AND id <> ?').all(user.id);
  for (const a of admins) notifyUser(ctx, a.id, null, 'app_feedback', { by: user.displayName || user.username || '', text: text.slice(0, 140) });
  return { ok: true, id, errors: erreurs.length };
}

/** Retours, les plus récents d'abord (administrateur complet), avec le nombre de nouveaux. */
export function lister(ctx, { limit = 200 } = {}) {
  const n = Math.max(1, Math.min(500, Number(limit) || 200));
  const items = ctx.db.prepare(`SELECT f.id, f.kind, f.helped, f.bothered, f.body, f.place, f.version, f.errors, f.created_at AS createdAt, f.seen_at AS seenAt,
      u.display_name AS userName, c.name AS campaignName, e.title AS sessionTitle
    FROM app_feedback f LEFT JOIN users u ON u.id = f.user_id LEFT JOIN campaigns c ON c.id = f.campaign_id LEFT JOIN entries e ON e.id = f.session_id
    ORDER BY f.created_at DESC LIMIT ?`).all(n).map((r) => ({ ...r, errors: parseJson(r.errors, []) }));
  return { items, ...resume(ctx) };
}

/** Nombre de retours non lus. */
export function resume(ctx) {
  return { unseen: ctx.db.prepare('SELECT COUNT(*) n FROM app_feedback WHERE seen_at IS NULL').get().n };
}

/** Marque des retours lus (ids, ou 'all'). */
export function marquerLus(ctx, ids) {
  const t = now();
  if (ids === 'all') return { ok: true, n: ctx.db.prepare('UPDATE app_feedback SET seen_at = ? WHERE seen_at IS NULL').run(t).changes };
  let n = 0;
  for (const id of [].concat(ids || []).slice(0, 500)) n += ctx.db.prepare('UPDATE app_feedback SET seen_at = ? WHERE id = ? AND seen_at IS NULL').run(t, String(id)).changes;
  return { ok: true, n };
}

/** Supprime un retour (administrateur complet). */
export function supprimer(ctx, id) {
  if (!ctx.db.prepare('DELETE FROM app_feedback WHERE id = ?').run(String(id || '')).changes) throw notFound('Retour introuvable.');
  return { ok: true };
}

/** Retire les retours de plus d'un an. */
export function trim(ctx) {
  ctx.db.prepare('DELETE FROM app_feedback WHERE created_at < ?').run(new Date(clock() - LIMITES.joursGardes * 864e5).toISOString());
}

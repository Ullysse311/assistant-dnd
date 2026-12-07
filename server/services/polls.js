// Sondage éclair à la table (2.8, J8) : « Le pont ou la forêt ? », posé par un joueur ou le MJ pendant la soirée en
// cours, vote d'un toucher, résultats en direct (temps réel des entrées), fermeture à l'heure dite ou à la main, puis
// le sondage fermé reste dans le fil de la séance. Aucune migration : un sondage est une entrée `poll` publiée au
// groupe et rattachée à la soirée (session_id), ses votes vont dans la table `votes` des rumeurs (valeur = numéro de la
// réponse ; clé primaire (entrée, membre) : un vote par membre, modifiable tant que le sondage est ouvert).
// Droits (vérifiés ici, jamais seulement dans l'interface) :
//   - poser : tout membre sauf un invité, seulement pendant une soirée en cours, un seul sondage ouvert par soirée ;
//   - voter : tout membre sauf un invité (un invité n'écrit jamais), tant que le sondage est ouvert ;
//   - fermer avant l'heure : l'auteur ou un MJ ; retirer (corbeille de l'auteur) : l'auteur ou un MJ ;
//   - vote secret : aucun nom ne sort, pour personne (services/pollview.js).
// Toujours allumé (aucun module) : c'est un geste du mode Soirée, comme le fil commun.
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { int } from '../lib/validate.js';
import { now, addSeconds } from '../lib/ids.js';
import { parseJson, toJson } from '../db/index.js';
import { canReadEntry } from '../lib/perms.js';
import * as entries from './entries.js';
import { pollView } from './pollview.js';
import { cleanPoll, pollStatus, recentlyClosed } from '../../shared/polls.js';
import { definirTache, planifier, annuler } from '../lib/taches.js';

const MSG = {
  poll_question: 'Écris la question du sondage.',
  poll_question_long: 'Question trop longue (200 caractères au plus).',
  poll_options: 'Un sondage propose de 2 à 6 réponses différentes.',
  poll_option_long: 'Réponse trop longue (80 caractères au plus).',
  poll_duration: 'Durée invalide : 30 s, 1 min, 2 min ou fermé à la main.',
};

const rowOf = (ctx, id) => ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
/** Sondage lisible par l'acteur (non supprimé), sinon 404. */
function pollRow(ctx, actor, id) {
  const row = rowOf(ctx, id);
  if (!row || row.type !== 'poll' || row.deleted_at || !canReadEntry(ctx, actor, row)) throw notFound('Sondage introuvable.');
  return row;
}
/** Soirée en cours lisible par l'acteur : celle demandée, sinon la plus récente ; null s'il n'y en a pas. */
function liveSession(ctx, actor, sessionId) {
  if (sessionId) {
    const s = rowOf(ctx, sessionId);
    if (!s || s.type !== 'session' || s.deleted_at || !canReadEntry(ctx, actor, s)) throw notFound('Session introuvable.');
    return parseJson(s.data).status === 'live' ? s : null;
  }
  return ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND json_extract(data, '$.status') = 'live' ORDER BY created_at DESC LIMIT 5")
    .all(actor.campaignId).find((s) => canReadEntry(ctx, actor, s)) || null;
}
const pollsOfSession = (ctx, sessionId, limit = 50) => ctx.db.prepare("SELECT * FROM entries WHERE type = 'poll' AND session_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT ?").all(sessionId, limit);
/**
 * Sondage du moment d'une soirée : le DERNIER posé (un seul ouvert à la fois : s'il y en a un ouvert, c'est lui),
 * s'il est ouvert ou fermé depuis moins de deux minutes ; retiré, il ne laisse pas reparaître le précédent.
 */
function momentPoll(ctx, sessionId, t) {
  const r = ctx.db.prepare("SELECT * FROM entries WHERE type = 'poll' AND session_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(sessionId);
  if (!r || r.deleted_at || r.visibility !== 'group') return null;
  const row = settle(ctx, r);
  const d = parseJson(row.data);
  return pollStatus(d, t).open || recentlyClosed(d, t) ? row : null;
}

/** Écrit data d'un sondage (version suivante) et prévient ceux qui le lisent ; renvoie la ligne à jour. */
function writeData(ctx, row, data) {
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(data), now(), row.id);
  const after = rowOf(ctx, row.id);
  entries.notify(ctx, after, 'updated');
  return after;
}
/**
 * Fermeture à l'heure : un sondage dont l'heure de fin est passée (ou fermé à la main et oublié) reçoit closedAt
 * pour de bon. Renvoie la ligne (à jour si elle a changé).
 */
function settle(ctx, row) {
  const d = parseJson(row.data);
  const st = pollStatus(d, Date.now());
  if (st.open || d.closedAt) return row;
  return writeData(ctx, row, { ...d, closedAt: st.closedAt });
}

// ------------------------------------------------------------ fermeture à l'heure (tâche durable, 2.13 BK2)
// À l'heure de fin, la fermeture est écrite et annoncée en temps réel (téléphones, écran de table) par la tâche
// « sondage.fermer » du planificateur (server/lib/taches.js) : elle survit à un redémarrage (échue pendant l'arrêt,
// elle passe une fois à la reprise). settle reste le filet : un sondage échu est lu fermé et écrit au premier passage ;
// une fermeture déjà écrite rend la tâche sans effet (aucun double avis).
definirTache('sondage.fermer', {
  maxAttempts: 3,
  run(ctx, { id }) {
    const row = rowOf(ctx, id);
    if (row && row.type === 'poll' && !row.deleted_at) settle(ctx, row);
  },
});
const cleOf = (id) => `sondage:${id}`;
function schedule(ctx, id, endsAt) {
  if (!endsAt) return;
  // un quart de seconde après l'heure : pollStatus la lit déjà fermée
  planifier(ctx, 'sondage.fermer', { id }, { at: Date.parse(endsAt) + 250, cle: cleOf(id) });
}
function unschedule(ctx, id) { annuler(ctx, cleOf(id)); }

// ------------------------------------------------------------ gestes
/** Pose un sondage : { question, options: [2 à 6], duration?: 30|60|120|0, secret?: true|false, sessionId? }. */
export function create(ctx, actor, body = {}) {
  if (actor.role === 'guest') throw forbidden('Un invité ne pose pas de sondage.');
  const p = cleanPoll(body);
  if (p.error) throw bad(MSG[p.error], p.error);
  const s = liveSession(ctx, actor, body.sessionId);
  if (!s) throw new AppError(409, 'no_live_session', 'Aucune soirée en cours : un sondage se pose pendant la soirée.');
  for (const r of pollsOfSession(ctx, s.id, 10)) {
    if (pollStatus(parseJson(settle(ctx, r).data)).open) throw new AppError(409, 'poll_open', 'Un sondage est déjà ouvert : attends sa fin ou ferme-le.', { pollId: r.id });
  }
  const t = now();
  const data = { options: p.options, secret: p.secret, duration: p.duration, openedAt: t, endsAt: p.duration ? addSeconds(t, p.duration) : null, closedAt: null };
  const e = entries.create(ctx, actor, { type: 'poll', title: p.question, visibility: 'group', sessionId: s.id, data }, { trusted: true });
  schedule(ctx, e.id, data.endsAt);
  return pollView(ctx, actor, rowOf(ctx, e.id));
}

/** Vote (ou change son vote) : choice = numéro de la réponse (1 à 6). */
export function vote(ctx, actor, id, choice) {
  if (actor.role === 'guest') throw forbidden('Un invité ne vote pas.');
  const row = settle(ctx, pollRow(ctx, actor, id));
  const d = parseJson(row.data);
  if (!pollStatus(d).open) throw new AppError(409, 'poll_closed', 'Ce sondage est fermé.');
  const n = int(choice, { name: 'réponse', min: 1, max: Math.max(1, (d.options || []).length) });
  ctx.db.prepare('INSERT INTO votes (entry_id, user_id, value, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(entry_id, user_id) DO UPDATE SET value = excluded.value').run(row.id, actor.userId, n, now());
  entries.notify(ctx, row, 'updated');
  return pollView(ctx, actor, row);
}

/** Ferme le sondage avant l'heure (auteur ou MJ) ; déjà fermé : rien ne change. */
export function close(ctx, actor, id) {
  let row = settle(ctx, pollRow(ctx, actor, id));
  if (row.owner_id !== actor.userId && !actor.isGm) throw forbidden('Seuls l’auteur du sondage et le MJ le ferment.');
  const d = parseJson(row.data);
  if (pollStatus(d).open) { row = writeData(ctx, row, { ...d, closedAt: now(), closedBy: actor.userId }); unschedule(ctx, row.id); }
  return pollView(ctx, actor, row);
}

/** Retire le sondage (auteur ou MJ) : il quitte le fil et l'écran de table (corbeille de l'auteur). */
export function remove(ctx, actor, id) {
  const row = pollRow(ctx, actor, id);
  if (row.owner_id !== actor.userId && !actor.isGm) throw forbidden('Seuls l’auteur du sondage et le MJ le retirent.');
  const d = parseJson(row.data);
  if (pollStatus(d).open) writeData(ctx, row, { ...d, closedAt: now(), closedBy: actor.userId, withdrawn: true });
  unschedule(ctx, row.id);
  return entries.remove(ctx, actor, row.id);
}

/** Un sondage (vue de l'acteur). */
export function get(ctx, actor, id) {
  return pollView(ctx, actor, settle(ctx, pollRow(ctx, actor, id)));
}

/**
 * Sondage du moment pour une soirée (celle demandée, sinon la soirée en cours) : l'ouvert, sinon le dernier fermé il y
 * a moins de deux minutes. { poll, sessionId, now }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ sessionId?: string }} [options]
 */
export function current(ctx, actor, { sessionId } = {}) {
  const s = liveSession(ctx, actor, sessionId);
  if (!s) return { poll: null, sessionId: null, now: now() };
  const t = Date.now();
  const row = momentPoll(ctx, s.id, t);
  return { poll: row && canReadEntry(ctx, actor, row) ? pollView(ctx, actor, row, t) : null, sessionId: s.id, now: new Date(t).toISOString() };
}

/**
 * Sondages d'une soirée (du plus récent au plus ancien) ; sans soirée donnée : ceux de la soirée en cours.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ sessionId?: string }} [options]
 */
export function list(ctx, actor, { sessionId } = {}) {
  let sid = sessionId ? String(sessionId) : null;
  if (sid) { const s = rowOf(ctx, sid); if (!s || s.type !== 'session' || s.deleted_at || !canReadEntry(ctx, actor, s)) throw notFound('Session introuvable.'); }
  else sid = liveSession(ctx, actor)?.id || null;
  if (!sid) return [];
  return pollsOfSession(ctx, sid).filter((r) => canReadEntry(ctx, actor, r)).map((r) => pollView(ctx, actor, settle(ctx, r)));
}

/** Fin de la soirée (services/sessions.js end) : ses sondages encore ouverts se ferment. */
export function closeForSession(ctx, sessionId) {
  for (const r of pollsOfSession(ctx, sessionId, 50)) {
    const d = parseJson(r.data);
    if (!pollStatus(d).open) { if (!d.closedAt) settle(ctx, r); continue; }
    writeData(ctx, r, { ...d, closedAt: now() });
    unschedule(ctx, r.id);
  }
}

/**
 * Écran de table (services/display.js) : sondage de la soirée en cours vu par l'acteur fictif de l'écran (l'ouvert,
 * sinon le dernier fermé il y a moins de deux minutes), ou null. Jamais de nom pour un vote secret.
 */
export function forDisplay(ctx, actor, sessionId) {
  if (!sessionId) return null;
  const t = Date.now();
  const row = momentPoll(ctx, sessionId, t);
  return row ? pollView(ctx, actor, row, t) : null;
}

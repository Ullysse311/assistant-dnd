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
// 3.2 (lot 9, JO10) : sondage entre deux soirées (« Où va-t-on la prochaine fois ? ») : même entrée `poll`, sans soirée
// (session_id NULL), data.between = true et une date de fin choisie (shared/polls.js cleanEndsAt) ; posé à tout moment
// par un membre qui n'est pas invité, au plus BETWEEN.maxOpen ouverts par campagne ; annoncé dans les notifications
// (ouverture, puis résultat à la fermeture), montré sur l'accueil ; fermé par la même tâche durable « sondage.fermer ».
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { int } from '../lib/validate.js';
import { now, clock, addSeconds } from '../lib/ids.js';
import { parseJson, toJson } from '../db/index.js';
import { canReadEntry } from '../lib/perms.js';
import * as entries from './entries.js';
import { pollView } from './pollview.js';
import { cleanPoll, pollStatus, recentlyClosed, cleanEndsAt, betweenRecent, BETWEEN, tally } from '../../shared/polls.js';
import { definirTache, planifier, annuler } from '../lib/taches.js';
import { notifyMembers } from './notifications.js';

const MSG = {
  poll_question: 'Écris la question du sondage.',
  poll_question_long: 'Question trop longue (200 caractères au plus).',
  poll_options: 'Un sondage propose de 2 à 6 réponses différentes.',
  poll_option_long: 'Réponse trop longue (80 caractères au plus).',
  poll_duration: 'Durée invalide : 30 s, 1 min, 2 min ou fermé à la main.',
  poll_ends: 'Date de fin invalide : entre 10 minutes et 30 jours à partir de maintenant.',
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
  return ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND data_status = 'live' ORDER BY created_at DESC LIMIT 5")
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
  const st = pollStatus(d, clock());
  if (st.open || d.closedAt) return row;
  const after = writeData(ctx, row, { ...d, closedAt: st.closedAt });
  announceClosed(ctx, after);
  return after;
}

// ------------------------------------------------------------ entre deux soirées (3.2, JO10)
/** Membres prévenus d'un sondage entre deux soirées : tous sauf les invités (ils ne votent pas) et l'auteur. */
const voters = (m) => m.role !== 'guest';
/** Nom affiché d'un compte. */
const nameOf = (ctx, id) => ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(id)?.display_name || '?';
/**
 * Résultat d'un sondage entre deux soirées tout juste fermé (à l'heure ou à la main), dans les notifications des membres
 * (jamais de nom : seulement la ou les réponses en tête et le nombre de votes). Un sondage de soirée ou retiré : rien.
 */
function announceClosed(ctx, row) {
  const d = parseJson(row.data);
  if (!d.between || d.withdrawn || row.deleted_at) return;
  try {
    const options = Array.isArray(d.options) ? d.options.map(String) : [];
    const t = tally(options.length, ctx.db.prepare('SELECT value FROM votes WHERE entry_id = ?').all(row.id));
    notifyMembers(ctx, row.campaign_id, 'poll', { action: 'closed', title: row.title, entryId: row.id, type: 'poll', total: t.total, winners: t.winners.map((n) => options[n - 1]).filter(Boolean) }, { filter: voters });
  } catch (e) { ctx.log?.warn?.('sondage', e?.message); }
}
/** Sondages entre deux soirées de la campagne (du plus récent au plus ancien), fermés à l'heure au passage. */
const betweenRows = (ctx, campaignId, limit = 40) => ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'poll' AND session_id IS NULL AND deleted_at IS NULL ORDER BY created_at DESC, rowid DESC LIMIT ?").all(campaignId, limit);
/** Pose un sondage entre deux soirées : { question, options, secret?, endsAt }. */
function createBetween(ctx, actor, body) {
  const p = cleanPoll({ ...body, duration: 0 });
  if (p.error) throw bad(MSG[p.error], p.error);
  const end = cleanEndsAt(body.endsAt, clock());
  if (end.error) throw bad(MSG.poll_ends, 'poll_ends');
  const open = betweenRows(ctx, actor.campaignId, 60).filter((r) => pollStatus(parseJson(settle(ctx, r).data), clock()).open);
  if (open.length >= BETWEEN.maxOpen) throw new AppError(409, 'poll_limit', `Déjà ${BETWEEN.maxOpen} sondages ouverts entre deux sessions : attends la fin de l’un d’eux ou ferme-le.`, { max: BETWEEN.maxOpen });
  const data = { options: p.options, secret: p.secret, duration: null, between: true, openedAt: now(), endsAt: end.endsAt, closedAt: null };
  const e = entries.create(ctx, actor, { type: 'poll', title: p.question, visibility: 'group', data }, { trusted: true });
  schedule(ctx, e.id, data.endsAt);
  notifyMembers(ctx, actor.campaignId, 'poll', { action: 'opened', title: p.question, by: nameOf(ctx, actor.userId), entryId: e.id, type: 'poll', endsAt: data.endsAt }, { except: [actor.userId], filter: voters });
  return pollView(ctx, actor, rowOf(ctx, e.id));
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
/**
 * Pose un sondage : { question, options: [2 à 6], duration?: 30|60|120|0, secret?: true|false, sessionId? } pendant la
 * soirée en cours ; avec endsAt (3.2, JO10) : sondage entre deux soirées, à tout moment, jusqu'à cette date.
 */
export function create(ctx, actor, body = {}) {
  if (actor.role === 'guest') throw forbidden('Un invité ne pose pas de sondage.');
  if (body.endsAt !== undefined && body.endsAt !== null && body.endsAt !== '') return createBetween(ctx, actor, body);
  const p = cleanPoll(body);
  if (p.error) throw bad(MSG[p.error], p.error);
  const s = liveSession(ctx, actor, body.sessionId);
  if (!s) throw new AppError(409, 'no_live_session', 'Aucune session en cours : un sondage se pose pendant la session.');
  for (const r of pollsOfSession(ctx, s.id, 10)) {
    if (pollStatus(parseJson(settle(ctx, r).data), clock()).open) throw new AppError(409, 'poll_open', 'Un sondage est déjà ouvert : attends sa fin ou ferme-le.', { pollId: r.id });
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
  if (!pollStatus(d, clock()).open) throw new AppError(409, 'poll_closed', 'Ce sondage est fermé.');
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
  if (pollStatus(d, clock()).open) { row = writeData(ctx, row, { ...d, closedAt: now(), closedBy: actor.userId }); unschedule(ctx, row.id); announceClosed(ctx, row); }
  return pollView(ctx, actor, row);
}

/** Retire le sondage (auteur ou MJ) : il quitte le fil et l'écran de table (corbeille de l'auteur). */
export function remove(ctx, actor, id) {
  const row = pollRow(ctx, actor, id);
  if (row.owner_id !== actor.userId && !actor.isGm) throw forbidden('Seuls l’auteur du sondage et le MJ le retirent.');
  const d = parseJson(row.data);
  if (pollStatus(d, clock()).open) writeData(ctx, row, { ...d, closedAt: now(), closedBy: actor.userId, withdrawn: true });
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
  const t = clock();
  const row = momentPoll(ctx, s.id, t);
  return { poll: row && canReadEntry(ctx, actor, row) ? pollView(ctx, actor, row, t) : null, sessionId: s.id, now: new Date(t).toISOString() };
}

/**
 * Sondages d'une soirée (du plus récent au plus ancien) ; sans soirée donnée : ceux de la soirée en cours ;
 * `scope: 'between'` : les sondages entre deux sessions (3.2, JO10).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ sessionId?: string, scope?: string }} [options]
 */
export function list(ctx, actor, { sessionId, scope } = {}) {
  if (scope === 'between') return listBetween(ctx, actor);
  let sid = sessionId ? String(sessionId) : null;
  if (sid) { const s = rowOf(ctx, sid); if (!s || s.type !== 'session' || s.deleted_at || !canReadEntry(ctx, actor, s)) throw notFound('Session introuvable.'); }
  else sid = liveSession(ctx, actor)?.id || null;
  if (!sid) return [];
  return pollsOfSession(ctx, sid).filter((r) => canReadEntry(ctx, actor, r)).map((r) => pollView(ctx, actor, settle(ctx, r)));
}

/**
 * Sondages entre deux soirées montrés sur l'accueil (3.2, JO10) : les ouverts, puis ceux fermés depuis moins de
 * BETWEEN.recentDays jours, du plus récent au plus ancien.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 */
export function listBetween(ctx, actor) {
  const t = clock();
  const rows = betweenRows(ctx, actor.campaignId).filter((r) => canReadEntry(ctx, actor, r)).map((r) => settle(ctx, r)).filter((r) => betweenRecent(parseJson(r.data), t));
  const views = rows.map((r) => pollView(ctx, actor, r, t));
  return [...views.filter((p) => p.open), ...views.filter((p) => !p.open)];
}

/** Fin de la soirée (services/sessions.js end) : ses sondages encore ouverts se ferment. */
export function closeForSession(ctx, sessionId) {
  for (const r of pollsOfSession(ctx, sessionId, 50)) {
    const d = parseJson(r.data);
    if (!pollStatus(d, clock()).open) { if (!d.closedAt) settle(ctx, r); continue; }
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
  const t = clock();
  const row = momentPoll(ctx, sessionId, t);
  return row ? pollView(ctx, actor, row, t) : null;
}

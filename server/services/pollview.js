// Sondage éclair (2.8, J8) : vue d'un sondage pour un lecteur, partagée par services/polls.js, la représentation des
// entrées (services/entries.js present, pour le fil de la séance) et l'écran de table (services/display.js). Module à
// part pour éviter un cycle d'imports entre entries.js et polls.js.
// Vote secret : aucun nom ne sort, pour personne (ni le MJ, ni l'écran de table, ni le connecteur) ; seul le vote du
// lecteur lui est rendu (`mine`). À main levée : les noms de ceux qui ont choisi chaque réponse.
import { parseJson } from '../db/index.js';
import { pollStatus, tally } from '../../shared/polls.js';
import { isArchived } from '../lib/archived.js';
import { clock } from '../lib/ids.js';

/** Votes d'un sondage : [{ user_id, value, name }]. */
export function votesOf(ctx, id) {
  return ctx.db.prepare('SELECT v.user_id, v.value, u.display_name AS name FROM votes v LEFT JOIN users u ON u.id = v.user_id WHERE v.entry_id = ?').all(id);
}

/**
 * Vue d'un sondage (ligne d'entrée de type `poll`) pour un acteur. L'écran de table (actor.display) ne reçoit ni
 * identifiant de compte, ni `mine`, ni droits.
 */
export function pollView(ctx, actor, row, nowMs = clock()) {
  const d = parseJson(row.data);
  const options = Array.isArray(d.options) ? d.options.map((o) => String(o)) : [];
  const secret = d.secret !== false;
  const st = pollStatus(d, nowMs);
  const open = st.open && !row.deleted_at;
  const votes = votesOf(ctx, row.id);
  const t = tally(options.length, votes, { withNames: !secret });
  const display = !!actor.display;
  const name = row.owner_name ?? ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(row.owner_id)?.display_name ?? '?';
  const out = {
    id: row.id, sessionId: row.session_id || null, question: row.title, secret, duration: d.duration != null && Number.isFinite(Number(d.duration)) ? Number(d.duration) : null,
    between: !!d.between, // 3.2 (JO10) : sondage entre deux soirées (aucune soirée, date de fin choisie)
    openedAt: d.openedAt || row.created_at, endsAt: st.endsAt, closedAt: open ? null : (st.closedAt || row.deleted_at), open, withdrawn: !!d.withdrawn || !!row.deleted_at,
    options: options.map((label, i) => ({ n: i + 1, label, count: t.counts[i], pct: t.pct[i], ...(t.voters ? { voters: t.voters[i] } : {}) })),
    total: t.total, winners: t.winners,
    by: display ? { name } : { id: row.owner_id, name },
    now: new Date(nowMs).toISOString(),
  };
  if (display) return out;
  const mine = votes.find((v) => v.user_id === actor.userId)?.value ?? null;
  const author = row.owner_id === actor.userId;
  // campagne archivée : lecture seule (les écritures sont refusées) → aucun geste proposé (revue de l'interface, 2.10)
  const rw = !isArchived(ctx, row.campaign_id);
  return { ...out, mine, canVote: rw && open && actor.role !== 'guest', canClose: rw && open && (author || !!actor.isGm), canRemove: rw && !row.deleted_at && (author || !!actor.isGm) };
}

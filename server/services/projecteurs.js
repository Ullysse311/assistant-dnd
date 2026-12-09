// Équilibre des projecteurs (3.2, lot 10, MJ8) : qui a eu la lumière ces dernières sessions, et qui est resté dans
// l'ombre. Réservé au MJ de la campagne (jamais un joueur, un invité ni l'écran de table) : la route répond 403 à tous
// les autres et rien de ceci n'est écrit ailleurs. Les chiffres sont lus avec les droits du MJ : lignes du fil et jets
// qu'il peut lire (jamais un jet privé ni une ligne privée d'un joueur), demandes de jet, combats, marques « a brillé »
// de son carnet de bord, quêtes personnelles qu'il peut lire. Le calcul est dans shared/projecteurs.js (déterministe).
// Les demandes de jet closes sont effacées après 12 h (services/rollrequests.js) : pour une session plus ancienne, la
// colonne « demandés » ne compte que ce qui reste ; les jets lancés, eux, restent.
import { int } from '../lib/validate.js';
import { now } from '../lib/ids.js';
import { parseJson } from '../db/index.js';
import { canReadEntry } from '../lib/perms.js';
import { assertGm, players as playersOf, shineMarks } from './carnetbord.js';
import { spotlight, turnSeconds, sessionAt, SPOT } from '../../shared/projecteurs.js';

const IN = (n) => Array.from({ length: n }, () => '?').join(', ');

/**
 * Projecteurs des `sessions` dernières sessions (4 par défaut, de 2 à 12), les plus récentes d'abord.
 * @param {any} ctx @param {any} actor @param {{ sessions?: any }} [q]
 */
export function view(ctx, actor, { sessions: n } = {}) {
  assertGm(actor);
  const cid = actor.campaignId;
  const count = int(n === undefined || n === '' ? SPOT.sessionsDef : n, { name: 'nombre', min: 2, max: SPOT.sessionsMax });
  const t = now();
  const rows = ctx.db.prepare(`SELECT id, title, data, created_at FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND json_extract(data, '$.status') IN ('live', 'ended') ORDER BY created_at DESC LIMIT ${count}`).all(cid);
  const sessions = rows.map((r) => {
    const d = parseJson(r.data);
    const from = d.startedAt || r.created_at;
    const to = d.status === 'live' ? t : d.endedAt || from;
    return { id: r.id, title: r.title, number: d.number ?? null, status: d.status || 'ended', present: Array.isArray(d.present) ? d.present : [], from, to };
  });
  const players = playersOf(ctx, cid);
  const ids = sessions.map((s) => s.id);
  const input = { sessions, players, marks: shineMarks(ctx, cid, ids), feed: [], asked: [], rolls: [], turns: [], quests: [] };
  if (sessions.length) {
    const minFrom = sessions.reduce((a, s) => (s.from < a ? s.from : a), sessions[0].from);
    const maxTo = sessions.reduce((a, s) => (s.to > a ? s.to : a), sessions[0].to);
    // fil : lignes rattachées à ces sessions, lisibles du MJ
    for (const e of ctx.db.prepare(`SELECT * FROM entries WHERE campaign_id = ? AND type = 'event' AND deleted_at IS NULL AND session_id IN (${IN(ids.length)})`).all(cid, ...ids)) {
      if (canReadEntry(ctx, actor, e)) input.feed.push({ sessionId: e.session_id, ownerId: e.owner_id });
    }
    // demandes de jet (encore gardées) et jets lancés lisibles du MJ, rangés par fenêtre de session
    for (const r of ctx.db.prepare('SELECT targets, created_at FROM roll_requests WHERE campaign_id = ? AND created_at >= ? AND created_at <= ?').all(cid, minFrom, maxTo)) {
      const sid = sessionAt(sessions, r.created_at);
      if (sid) input.asked.push({ sessionId: sid, characterIds: (parseJson(r.targets, []) || []).map(String) });
    }
    for (const r of ctx.db.prepare("SELECT user_id, created_at FROM dice_rolls WHERE campaign_id = ? AND visibility IN ('group', 'gm') AND created_at >= ? AND created_at <= ?").all(cid, minFrom, maxTo)) {
      const sid = sessionAt(sessions, r.created_at);
      if (sid) input.rolls.push({ sessionId: sid, userId: r.user_id });
    }
    // tours de combat des personnages
    for (const c of ctx.db.prepare('SELECT state, created_at, updated_at FROM combats WHERE campaign_id = ? AND created_at <= ? AND updated_at >= ?').all(cid, maxTo, minFrom)) {
      const st = parseJson(c.state) || {};
      for (const x of turnSeconds(st.log, st.order)) {
        const sid = sessionAt(sessions, x.t);
        if (sid) input.turns.push({ sessionId: sid, characterId: x.characterId, sec: x.sec });
      }
    }
  }
  // quêtes personnelles en attente, lisibles du MJ (une quête gardée privée par son joueur n'est pas comptée)
  const isPlayer = new Set(players.map((p) => p.id));
  for (const q of ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'quest' AND deleted_at IS NULL").all(cid)) {
    const d = parseJson(q.data);
    const personal = d.personal === true || d.status === 'personal';
    if (!personal || d.status === 'done' || d.status === 'abandoned' || !canReadEntry(ctx, actor, q)) continue;
    const users = new Set([...(Array.isArray(d.participants) ? d.participants : []), q.owner_id].filter((u) => isPlayer.has(u)));
    if (users.size) input.quests.push({ id: q.id, title: q.title, userIds: [...users] });
  }
  return { ...spotlight(input), weights: { shine: SPOT.shineWeight, combatMinCap: SPOT.combatMinCap, ratio: SPOT.shadowRatio, streak: SPOT.streak } };
}

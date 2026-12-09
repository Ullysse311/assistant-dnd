// Tableau de bord de l'administrateur (2.8, lot 7, A12) : Réglages → Administration → Tableau de bord, lecture seule.
//  - comptes : actifs (vus depuis 30 jours, sur le site ou par le connecteur Claude), entre deux, dormants (plus de 90
//    jours), jamais connectés ; bloqués et supprimés à part ;
//  - place : base de données (et son journal WAL), fichiers envoyés, sauvegardes faites depuis l'appli ;
//  - campagnes : actives, en sommeil (ni soirée ni activité depuis 90 jours, création comprise), archivées ; le détail de chacune (MJ,
//    membres, dernière soirée, dernière activité, place, IA du mois) complète « Campagnes du serveur » (campaignFacts) ;
//  - tendances : soirées par mois, coût estimé de l'IA payée par les clés partagées par mois.
import { sqlHorsBac } from '../lib/bac.js'; // 3.2 (lot 10, UX7)
import fs from 'node:fs';
import { dirSize } from './health.js';
import { customPrices, campaignMonth, serverView } from './aiusage.js';
import { activityCounts, monthlySeries, campaignAsleep } from '../../shared/compte.js';
import { lastMonths, monthOf } from '../../shared/aicost.js';

const fileSize = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
const TREND_MONTHS = 12;

/** Soirées tenues (lancées, ou prévues à une date passée et non annulées) : jour de chaque soirée, par campagne. */
const SESSION_DAY = "substr(COALESCE(json_extract(e.data, '$.startedAt'), json_extract(e.data, '$.date')), 1, 10)";
const SESSION_WHERE = `e.type = 'session' AND e.deleted_at IS NULL AND e.visibility <> 'private' AND json_valid(e.data)
  AND COALESCE(e.data_status, '') <> 'cancelled' AND ${SESSION_DAY} IS NOT NULL AND ${SESSION_DAY} <= @today`;

/**
 * Faits de chaque campagne pour l'administrateur : dernière soirée, dernière activité, en sommeil, IA du mois (clés
 * partagées, coût estimé). { [campaignId]: { lastSessionDay, lastActivityAt, asleep, sessions, ai } }.
 */
export function campaignFacts(ctx, nowMs = Date.now()) {
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const custom = customPrices(ctx);
  const sessions = new Map(ctx.db.prepare(`SELECT e.campaign_id AS cid, MAX(${SESSION_DAY}) AS last, COUNT(*) AS n FROM entries e WHERE ${SESSION_WHERE} GROUP BY e.campaign_id`)
    .all({ today }).map((r) => [r.cid, r]));
  const acts = new Map(ctx.db.prepare(`SELECT cid, MAX(at) AS at FROM (
      SELECT campaign_id AS cid, MAX(created_at) AS at FROM activity GROUP BY campaign_id
      UNION ALL SELECT campaign_id, MAX(created_at) FROM dice_rolls GROUP BY campaign_id
      UNION ALL SELECT campaign_id, MAX(updated_at) FROM entries WHERE deleted_at IS NULL GROUP BY campaign_id
      UNION ALL SELECT id, created_at FROM campaigns
    ) GROUP BY cid`).all().map((r) => [r.cid, r.at]));
  const out = {};
  // 3.2 (lot 10, UX7) : les campagnes d'essai des comptes ne sont pas des campagnes du serveur
  for (const c of ctx.db.prepare(`SELECT id FROM campaigns c WHERE ${sqlHorsBac('c')}`).all()) {
    const s = sessions.get(c.id);
    const at = acts.get(c.id) || null;
    out[c.id] = { lastSessionDay: s?.last || null, sessions: s?.n || 0, lastActivityAt: at, asleep: campaignAsleep(s?.last, at, nowMs), ai: campaignMonth(ctx, c.id, custom) };
  }
  return out;
}

/** Le tableau de bord : comptes, place, campagnes, tendances (aucune écriture). */
export function dashboard(ctx, nowMs = Date.now()) {
  const cfg = ctx.config;
  const users = ctx.db.prepare(`SELECT u.is_admin AS admin, u.disabled, u.last_seen_at AS seen,
      (SELECT MAX(COALESCE(k.last_used_at, k.created_at)) FROM oauth_tokens k WHERE k.user_id = u.id) AS claude
    FROM users u WHERE u.deleted_at IS NULL`).all();
  const open = users.filter((u) => !u.disabled);
  const accounts = {
    total: users.length, admins: users.filter((u) => u.admin && !u.disabled).length, blocked: users.length - open.length,
    deleted: ctx.db.prepare('SELECT COUNT(*) n FROM users WHERE deleted_at IS NOT NULL').get().n,
    ...activityCounts(open.map((u) => [u.seen, u.claude].filter(Boolean).sort().at(-1) || null), nowMs),
  };
  const uploads = dirSize(cfg.uploadsDir);
  const backups = dirSize(cfg.backupsDir);
  const storage = {
    db: fileSize(cfg.dbFile), wal: fileSize(`${cfg.dbFile}-wal`), uploads: uploads.bytes, uploadsFiles: uploads.files, backups: backups.bytes, backupsFiles: backups.files,
  };
  const facts = campaignFacts(ctx, nowMs);
  const camps = ctx.db.prepare(`SELECT id, archived_at FROM campaigns c WHERE ${sqlHorsBac('c')}`).all();
  const live = camps.filter((c) => !c.archived_at);
  const campaigns = { total: camps.length, active: live.filter((c) => !facts[c.id].asleep).length, asleep: live.filter((c) => facts[c.id].asleep).length, archived: camps.length - live.length };
  // tendances sur 12 mois (mois en cours compris)
  const month = monthOf(new Date(nowMs).toISOString());
  const list = lastMonths(month, TREND_MONTHS);
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const perMonth = Object.fromEntries(ctx.db.prepare(`SELECT substr(${SESSION_DAY}, 1, 7) AS m, COUNT(*) AS n FROM entries e WHERE ${SESSION_WHERE} AND ${SESSION_DAY} >= @from GROUP BY m`)
    .all({ today, from: `${list.at(-1)}-01` }).map((r) => [r.m, r.n]));
  const ai = serverView(ctx, { months: TREND_MONTHS });
  const aiCents = Object.fromEntries(ai.months.map((m) => [m.month, Math.round(m.usd * 100)]));
  const aiCalls = Object.fromEntries(ai.months.map((m) => [m.month, m.calls]));
  return {
    at: new Date(nowMs).toISOString(), accounts, storage, campaigns,
    trends: {
      sessions: monthlySeries(list, perMonth),
      aiCents: monthlySeries(list, aiCents),
      aiCalls: monthlySeries(list, aiCalls),
    },
  };
}

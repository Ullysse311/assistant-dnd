// MJ autonomes et quotas par campagne (2.6, lot 5, A13) — tables campaign_creators, campaign_quotas, ai_usage
// (migration 013). L'administrateur donne (et retire) à un compte le droit de créer ses campagnes, avec un nombre
// maximal de campagnes actives et les quotas appliqués à chacune ; il règle aussi les quotas de n'importe quelle
// campagne. Les quotas sont vérifiés ici, côté serveur, au moment de l'envoi d'un fichier (assets.save) et d'un appel
// à l'IA payé par une clé partagée (ai.js) ; la clé personnelle d'un joueur ne compte pas.
import { sqlHorsBac } from '../lib/bac.js'; // 3.2 (lot 10, UX7)
import { now } from '../lib/ids.js';
import { AppError, forbidden, notFound } from '../lib/errors.js';
import { int, oneOf } from '../lib/validate.js';
import { logAdmin } from '../lib/audit.js';
import { parseJson } from '../db/index.js';
import { campaignTz, localDate } from '../lib/fuseau.js';
import { AI_PERIODS, QUOTA_LIMITS, mbOf, periodKey } from '../../shared/campagnes.js';
import { CAP_LIMITS } from '../../shared/aicost.js';

const MB = 1024 * 1024;
/** Nombre de mégaoctets écrit à la française (« 12,5 »), traduit à la sortie pour l'anglais (lib/i18n.js). */
const frMb = (bytes) => String(mbOf(bytes)).replace('.', ',');

function userRow(ctx, id) {
  const u = ctx.db.prepare('SELECT id, username, display_name, disabled FROM users WHERE id = ?').get(String(id || ''));
  if (!u) throw notFound('Utilisateur introuvable.');
  return u;
}
function campaignRow(ctx, cid) {
  const c = ctx.db.prepare('SELECT id, name, settings, archived_at, created_by FROM campaigns WHERE id = ?').get(String(cid || ''));
  if (!c) throw notFound('Campagne introuvable.');
  return c;
}
/** Nombre facultatif : vide ou null → sans limite (null). */
const optInt = (v, name, max) => (v === null || v === undefined || v === '' ? null : int(v, { name, min: 0, max }));

// ------------------------------------------------------------ droit de créer des campagnes

const shapeGrant = (r) => (r ? { userId: r.user_id, maxCampaigns: r.max_campaigns, storageMb: r.storage_mb, aiCalls: r.ai_calls, aiPeriod: r.ai_period, grantedAt: r.granted_at, grantedBy: r.granted_by } : null);
export function grantOf(ctx, userId) {
  return shapeGrant(ctx.db.prepare('SELECT * FROM campaign_creators WHERE user_id = ?').get(String(userId || '')));
}
/** Campagnes actives (non archivées) créées par ce compte. */
export function activeCreated(ctx, userId) {
  // 3.2 (lot 10, UX7) : la campagne d'essai ne consomme pas le droit de créer des campagnes
  return ctx.db.prepare(`SELECT COUNT(*) n FROM campaigns c WHERE c.created_by = ? AND c.archived_at IS NULL AND ${sqlHorsBac('c')}`).get(String(userId || '')).n;
}
/** Comptes qui ont le droit, avec leur nombre de campagnes actives (administration). */
export function listGrants(ctx) {
  return ctx.db.prepare(`SELECT g.*, u.username, u.display_name AS displayName, u.disabled, gb.display_name AS grantedByName,
      (SELECT COUNT(*) FROM campaigns c WHERE c.created_by = g.user_id AND c.archived_at IS NULL AND ${sqlHorsBac('c')}) AS active
    FROM campaign_creators g JOIN users u ON u.id = g.user_id LEFT JOIN users gb ON gb.id = g.granted_by ORDER BY u.display_name COLLATE NOCASE`).all()
    .map((r) => ({ ...shapeGrant(r), username: r.username, displayName: r.displayName, disabled: !!r.disabled, grantedByName: r.grantedByName || null, active: r.active }));
}
/** Donne (ou modifie) le droit de créer des campagnes : nombre maximal de campagnes actives et quotas de chacune. */
export function setGrant(ctx, admin, userId, input = {}) {
  const u = userRow(ctx, userId);
  const g = {
    maxCampaigns: int(input.maxCampaigns ?? 1, { name: 'campagnes', min: 1, max: QUOTA_LIMITS.maxCampaigns }),
    storageMb: optInt(input.storageMb, 'place', QUOTA_LIMITS.storageMb),
    aiCalls: optInt(input.aiCalls, 'requêtes IA', QUOTA_LIMITS.aiCalls),
    aiPeriod: oneOf(input.aiPeriod || 'month', AI_PERIODS, { name: 'période' }),
  };
  const before = grantOf(ctx, u.id);
  ctx.db.prepare(`INSERT INTO campaign_creators (user_id, max_campaigns, storage_mb, ai_calls, ai_period, granted_by, granted_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET max_campaigns = excluded.max_campaigns, storage_mb = excluded.storage_mb, ai_calls = excluded.ai_calls, ai_period = excluded.ai_period, granted_by = excluded.granted_by, granted_at = excluded.granted_at`)
    .run(u.id, g.maxCampaigns, g.storageMb, g.aiCalls, g.aiPeriod, admin?.id || null, now());
  logAdmin(ctx, admin?.id, before ? 'campaign_right_changed' : 'campaign_right_granted', { targetUserId: u.id, detail: { targetName: u.display_name, targetUsername: u.username, ...g } });
  return grantOf(ctx, u.id);
}
/** Retire le droit (les campagnes déjà créées restent, avec leurs quotas). */
export function removeGrant(ctx, admin, userId) {
  const u = userRow(ctx, userId);
  const n = ctx.db.prepare('DELETE FROM campaign_creators WHERE user_id = ?').run(u.id).changes;
  if (n) logAdmin(ctx, admin?.id, 'campaign_right_revoked', { targetUserId: u.id, detail: { targetName: u.display_name, targetUsername: u.username } });
  return { ok: true, removed: n };
}

/** Ce que le compte peut créer : administrateur (sans limite), droit donné (limite et quotas), ou rien. */
export function creationRights(ctx, user) {
  if (user?.isAdmin) return { can: true, admin: true, max: null, active: activeCreated(ctx, user.id), left: null, quota: null };
  const g = grantOf(ctx, user?.id);
  if (!g) return { can: false, admin: false, max: 0, active: 0, left: 0, quota: null };
  const active = activeCreated(ctx, user.id);
  return { can: active < g.maxCampaigns, admin: false, max: g.maxCampaigns, active, left: Math.max(0, g.maxCampaigns - active), quota: { storageMb: g.storageMb, aiCalls: g.aiCalls, aiPeriod: g.aiPeriod } };
}
/** Refuse la création si le compte n'en a pas le droit ou a atteint sa limite ; rend le droit (null : administrateur). */
export function assertMayCreate(ctx, user) {
  if (user?.isAdmin) return null;
  const g = grantOf(ctx, user?.id);
  if (!g) throw forbidden('Seul l’administrateur crée une campagne.');
  const active = activeCreated(ctx, user.id);
  if (active >= g.maxCampaigns) throw new AppError(403, 'campaign_limit', `Limite atteinte : ${g.maxCampaigns} campagne(s) active(s) au plus. Archive une campagne terminée ou demande à l’administrateur.`, { max: g.maxCampaigns, active });
  return g;
}

// ------------------------------------------------------------ quotas d'une campagne

/**
 * Quotas d'une campagne : { storageMb, aiCalls, aiPeriod, aiCostCents } (null : sans limite). aiCostCents (2.8, A9) :
 * plafond mensuel du coût estimé de l'IA sur les clés partagées, en centièmes de dollar (services/aiusage.js).
 */
export function quotaOf(ctx, cid) {
  const r = ctx.db.prepare('SELECT * FROM campaign_quotas WHERE campaign_id = ?').get(String(cid || ''));
  return { storageMb: r?.storage_mb ?? null, aiCalls: r?.ai_calls ?? null, aiPeriod: r?.ai_period || 'month', aiCostCents: r?.ai_cost_cents ?? null };
}
/** Écrit les quotas sans journal (création d'une campagne par un MJ autonome, clone, import). */
export function applyQuota(ctx, cid, q, by = null) {
  if (!q || (q.storageMb == null && q.aiCalls == null && q.aiCostCents == null)) { ctx.db.prepare('DELETE FROM campaign_quotas WHERE campaign_id = ?').run(cid); return; }
  ctx.db.prepare(`INSERT INTO campaign_quotas (campaign_id, storage_mb, ai_calls, ai_period, ai_cost_cents, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(campaign_id) DO UPDATE SET storage_mb = excluded.storage_mb, ai_calls = excluded.ai_calls, ai_period = excluded.ai_period, ai_cost_cents = excluded.ai_cost_cents, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(cid, q.storageMb ?? null, q.aiCalls ?? null, AI_PERIODS.includes(q.aiPeriod) ? q.aiPeriod : 'month', q.aiCostCents ?? null, by, now());
}
/** Quotas réglés par l'administrateur (vide = sans limite), journalisés. */
export function setQuota(ctx, admin, cid, input = {}) {
  const c = campaignRow(ctx, cid);
  const before = quotaOf(ctx, c.id);
  const q = {
    storageMb: optInt(input.storageMb, 'place', QUOTA_LIMITS.storageMb),
    aiCalls: optInt(input.aiCalls, 'requêtes IA', QUOTA_LIMITS.aiCalls),
    aiPeriod: oneOf(input.aiPeriod || 'month', AI_PERIODS, { name: 'période' }),
    // absent (ancien client, script) : le plafond de coût reste tel quel ; null : sans plafond
    aiCostCents: input.aiCostCents === undefined ? before.aiCostCents : optInt(input.aiCostCents, 'coût IA', CAP_LIMITS.costCents),
  };
  applyQuota(ctx, c.id, q, admin?.id || null);
  logAdmin(ctx, admin?.id, 'campaign_quota', { campaignId: c.id, detail: { campaignName: c.name, before, after: q } });
  ctx.hub?.publish(c.id, { kind: 'campaign', id: c.id, action: 'updated' });
  return usage(ctx, c.id);
}

// ------------------------------------------------------------ place des fichiers

export function storageUsed(ctx, cid) {
  return ctx.db.prepare('SELECT COALESCE(SUM(size), 0) n FROM assets WHERE campaign_id = ?').get(String(cid || '')).n;
}
/** Refuse un envoi qui dépasserait la place de la campagne (413, message clair avec les chiffres). */
export function checkStorage(ctx, cid, addBytes) {
  const { storageMb } = quotaOf(ctx, cid);
  if (storageMb == null) return;
  const used = storageUsed(ctx, cid);
  if (used + (Number(addBytes) || 0) > storageMb * MB) {
    throw new AppError(413, 'quota_storage', `Place de la campagne épuisée : ${frMb(used)} Mo utilisés sur ${storageMb} Mo. Supprime des fichiers ou demande plus de place à l’administrateur.`, { used, max: storageMb * MB });
  }
}

// ------------------------------------------------------------ requêtes IA

/** Jour local de la campagne (AAAA-MM-JJ, fuseau des réglages). */
export function campaignDay(ctx, cid, ms = Date.now()) {
  const s = parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(String(cid || ''))?.settings);
  return localDate(ms, campaignTz(s));
}
/** Requêtes IA comptées sur la période en cours (jour ou mois local). */
export function aiUsed(ctx, cid, period = 'month', ms = Date.now()) {
  const key = periodKey(campaignDay(ctx, cid, ms), period);
  return ctx.db.prepare("SELECT COALESCE(SUM(calls), 0) n FROM ai_usage WHERE campaign_id = ? AND substr(day, 1, ?) = ?").get(cid, key.length, key).n;
}
/**
 * Réserve une requête IA payée par une clé partagée (campagne ou serveur) : refus clair si le quota de la période est
 * atteint, sinon le compteur du jour avance. Rend release() : l'appel a échoué, la requête n'est pas comptée.
 */
export function aiReserve(ctx, cid, ms = Date.now()) {
  const q = quotaOf(ctx, cid);
  const day = campaignDay(ctx, cid, ms);
  if (q.aiCalls != null) {
    const used = aiUsed(ctx, cid, q.aiPeriod, ms);
    if (used >= q.aiCalls) {
      const msg = q.aiCalls === 0
        ? 'L’IA payée par la campagne ou le serveur n’est pas ouverte à cette campagne : ajoute ta propre clé Anthropic dans tes réglages.'
        : q.aiPeriod === 'day'
          ? `Quota d’IA de la campagne atteint : ${used} requêtes sur ${q.aiCalls} aujourd’hui. Réessaie demain, ajoute ta propre clé Anthropic ou demande à l’administrateur.`
          : `Quota d’IA de la campagne atteint : ${used} requêtes sur ${q.aiCalls} ce mois-ci. Réessaie le mois prochain, ajoute ta propre clé Anthropic ou demande à l’administrateur.`;
      throw new AppError(429, 'quota_ai', msg, { used, max: q.aiCalls, period: q.aiPeriod });
    }
  }
  ctx.db.prepare('INSERT INTO ai_usage (campaign_id, day, calls) VALUES (?, ?, 1) ON CONFLICT(campaign_id, day) DO UPDATE SET calls = calls + 1').run(cid, day);
  // au-delà de 13 mois, les compteurs ne servent plus à rien
  ctx.db.prepare('DELETE FROM ai_usage WHERE campaign_id = ? AND day < ?').run(cid, localDate(ms - 400 * 86400000, 'UTC'));
  let done = false;
  return () => { if (done) return; done = true; ctx.db.prepare('UPDATE ai_usage SET calls = MAX(0, calls - 1) WHERE campaign_id = ? AND day = ?').run(cid, day); };
}

/** Consommation d'une campagne : place (octets) et requêtes IA de la période, avec les limites. */
export function usage(ctx, cid) {
  const q = quotaOf(ctx, cid);
  return {
    storage: { used: storageUsed(ctx, cid), max: q.storageMb == null ? null : q.storageMb * MB, maxMb: q.storageMb },
    ai: { used: aiUsed(ctx, cid, q.aiPeriod), max: q.aiCalls, period: q.aiPeriod, costCents: q.aiCostCents },
  };
}

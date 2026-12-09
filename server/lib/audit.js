// Journal d'administration (table admin_audit, migration 005) : chaque action d'un administrateur sur les comptes,
// les adhésions, les invitations et les campagnes y laisse une ligne. Rien n'y est jamais effacé par l'appli.
import { now } from './ids.js';
import { int } from './validate.js';
import { parseJson } from '../db/index.js';

/** Codes d'action enregistrés (le client les rédige dans la langue du lecteur). */
export const AUDIT_ACTIONS = [
  'user_reset_link', 'user_reset_revoked', 'user_reset_used', 'user_disabled', 'user_enabled', 'user_signed_out', 'user_admin_granted', 'user_admin_revoked',
  'user_created', 'user_password_set', 'member_role', 'member_removed', 'invite_created', 'invite_revoked', 'campaign_created',
  // QA 2.0 (chantier Q2) : compte créé avec une invitation, sauvegardes depuis l'appli
  'user_joined_invite', 'backup_created', 'backup_downloaded',
  // 2.6 (lot 5, A13 + A8) : MJ autonomes, quotas et cycle de vie des campagnes
  'campaign_right_granted', 'campaign_right_changed', 'campaign_right_revoked', 'campaign_quota', 'campaign_archived', 'campaign_unarchived',
  'campaign_cloned', 'campaign_transferred', 'campaign_exported', 'campaign_imported',
  // 2.7 (lot 6, A4) : double authentification d'un membre réinitialisée, obligation changée
  'user_2fa_reset', 'mfa_policy',
  // 2.7 (lot 6, A6 + A7) : mot de passe oublié (demandé par le membre), courriel d'essai, message à tous
  'user_reset_requested', 'mail_test', 'announcement_posted', 'announcement_removed',
  // 2.8 (lot 7, A9 + A10) : table des prix de l'IA, compte supprimé (par l'administrateur, par le membre lui-même)
  'ai_price', 'ai_price_reset', 'user_deleted', 'user_deleted_self',
  // 3.1 (lot 7, BK6) : jeton d'API d'un membre révoqué par l'administrateur, jetons d'API coupés ou permis sur le serveur
  'api_token_revoked', 'api_tokens_policy',
  // 3.2 (lot 8, supervision-usage) : mesures d'usage permises ou coupées, conservation du journal, place par membre,
  // rappel groupé aux comptes, sonde de production allumée ou éteinte
  'usage_policy', 'audit_retention', 'audit_purged', 'limits_changed', 'accounts_reminded', 'probe_enabled', 'probe_disabled',
];

/**
 * Ajoute une ligne au journal. actorId NULL : ligne de commande du serveur. detail : objet court (noms recopiés pour
 * rester lisibles même si le compte ou la campagne disparaît). Ne lève jamais : le journal ne bloque pas l'action.
 */
export function logAdmin(ctx, actorId, action, { targetUserId = null, campaignId = null, detail = null } = {}) {
  try {
    ctx.db.prepare('INSERT INTO admin_audit (actor_id, action, target_user_id, campaign_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(actorId || null, String(action), targetUserId || null, campaignId || null, detail ? JSON.stringify(detail) : null, now());
  } catch (e) { ctx.log?.warn?.('journal d’administration', e?.message); }
  notifyAdmins(ctx);
}

/**
 * Avis temps réel aux administrateurs actifs connectés (QA MJ-25 : la page d'administration se met à jour quand une
 * action arrive d'ailleurs). L'événement ne porte aucune donnée : le client relit les listes d'administration, que
 * le serveur ne sert qu'aux administrateurs.
 */
export function notifyAdmins(ctx) {
  try {
    if (!ctx.hub?.publishAll) return;
    const ids = new Set(ctx.db.prepare('SELECT id FROM users WHERE is_admin = 1 AND disabled = 0').all().map((r) => r.id));
    if (ids.size) ctx.hub.publishAll({ kind: 'admin' }, (a) => ids.has(a.userId));
  } catch (e) { ctx.log?.warn?.('avis aux administrateurs', e?.message); }
}

/** Échappe les jokers d'un LIKE (% et _) ; le caractère d'échappement est « \\ ». */
const likeOf = (x) => `%${String(x).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * Lignes du journal, les plus récentes d'abord ; filtres facultatifs (3.2, lot 8, AD5 : journal consultable) :
 *  - user : la personne visée ou l'auteur (identifiant de compte) ;
 *  - who : texte cherché dans le nom ou l'identifiant de l'auteur ou de la personne visée (« qui ») ;
 *  - action : code exact, ou préfixe terminé par « _ » (« user_ », « campaign_ », « backup_ ») (« quoi ») ;
 *  - from, to : jours AAAA-MM-JJ compris (« quand ») ;
 *  - q : texte cherché partout (action, noms, campagne, détail).
 * @param {import('./types.js').Ctx} ctx
 * @param {{ limit?: number|string, before?: number|string, user?: string, who?: string, action?: string, from?: string, to?: string, q?: string, max?: number }} [options]
 */
export function listAdmin(ctx, { limit = 50, before, user, who, action, from, to, q, max = 200 } = {}) {
  const n = int(limit, { min: 1, max, name: 'limite' });
  const where = ['a.id < @before']; const p = { before: before ? Number(before) || 1e15 : 1e15 };
  if (user) { where.push('(a.target_user_id = @user OR a.actor_id = @user)'); p.user = String(user); }
  if (who && String(who).trim()) {
    where.push("(ua.username LIKE @who ESCAPE '\\' OR ua.display_name LIKE @who ESCAPE '\\' OR ut.username LIKE @who ESCAPE '\\' OR ut.display_name LIKE @who ESCAPE '\\' OR a.detail LIKE @who ESCAPE '\\')");
    p.who = likeOf(String(who).trim().replace(/^@/, '').slice(0, 80));
  }
  if (action && /^[a-z0-9_]{2,40}$/.test(String(action))) {
    if (String(action).endsWith('_')) { where.push("a.action LIKE @action ESCAPE '\\'"); p.action = `${String(action).replace(/_/g, '\\_')}%`; }
    else { where.push('a.action = @action'); p.action = String(action); }
  }
  if (from && /^\d{4}-\d{2}-\d{2}$/.test(String(from))) { where.push('a.created_at >= @from'); p.from = `${from}T00:00:00`; }
  if (to && /^\d{4}-\d{2}-\d{2}$/.test(String(to))) { where.push('a.created_at <= @to'); p.to = `${to}T23:59:59.999Z`; }
  if (q && String(q).trim()) {
    where.push("(a.action LIKE @q ESCAPE '\\' OR a.detail LIKE @q ESCAPE '\\' OR ua.username LIKE @q ESCAPE '\\' OR ua.display_name LIKE @q ESCAPE '\\' OR ut.username LIKE @q ESCAPE '\\' OR ut.display_name LIKE @q ESCAPE '\\' OR c.name LIKE @q ESCAPE '\\')");
    p.q = likeOf(String(q).trim().slice(0, 120));
  }
  const rows = ctx.db.prepare(`SELECT a.id, a.action, a.actor_id AS actorId, ua.display_name AS actorName, ua.username AS actorUsername, ua.deleted_at AS actorGone,
      a.target_user_id AS targetUserId, ut.display_name AS targetName, ut.username AS targetUsername, ut.deleted_at AS targetGone,
      a.campaign_id AS campaignId, c.name AS campaignName, a.detail, a.created_at AS createdAt
    FROM admin_audit a LEFT JOIN users ua ON ua.id = a.actor_id LEFT JOIN users ut ON ut.id = a.target_user_id LEFT JOIN campaigns c ON c.id = a.campaign_id
    WHERE ${where.join(' AND ')} ORDER BY a.id DESC LIMIT ${n + 1}`).all(p);
  const more = rows.length > n; if (more) rows.pop();
  const items = rows.map(({ actorGone, targetGone, ...r }) => {
    const detail = parseJson(r.detail, null);
    // noms recopiés au moment de l'action : utiles si le compte ou la campagne n'existe plus ; 2.8 (A10) : compte
    // supprimé depuis (« Ancien membre ») : le journal garde le nom qu'il avait au moment du geste
    const tName = targetGone ? detail?.targetName ?? r.targetName : r.targetName ?? detail?.targetName;
    const tUser = targetGone ? detail?.targetUsername ?? null : r.targetUsername ?? detail?.targetUsername;
    const actor = actorGone ? { actorName: detail?.actorName ?? r.actorName, actorUsername: detail?.actorUsername ?? null } : {};
    return { ...r, ...actor, detail, cli: !r.actorId, targetName: tName ?? null, targetUsername: tUser ?? null, campaignName: r.campaignName ?? detail?.campaignName ?? null, ...(targetGone || actorGone ? { deleted: true } : {}) };
  });
  return { items, next: more ? String(items.at(-1).id) : null };
}

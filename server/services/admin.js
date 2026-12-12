// Gestion des comptes par les administrateurs (Réglages → Administration) : liste, lien de réinitialisation du mot de
// passe, blocage, déconnexion partout, droits d'administration, adhésions, invitations en attente, campagnes.
// Règles : toute écriture exige confirm: true (confirmation dans l'interface), laisse une ligne au journal
// d'administration, ne retire jamais le dernier administrateur actif et ne laisse pas un administrateur se bloquer.
import { sqlHorsBac } from '../lib/bac.js'; // 3.2 (lot 10, UX7)
import { newId, newToken, sha256, now, addSeconds } from '../lib/ids.js';
import { bad, forbidden, notFound } from '../lib/errors.js';
import { str, int, oneOf, obj } from '../lib/validate.js';
import { ROLES } from '../lib/perms.js';
import { hashPassword } from '../lib/crypto.js';
import { logAdmin } from '../lib/audit.js';
import { parseJson, toJson } from '../db/index.js';
import { getUser } from './users.js';
import { invalidateNames } from './entries.js';
import { checkSettings } from './campaigns.js';
import { revokeByCreator as revokeDisplays } from './display.js';
import { usage } from './quotas.js';
import { campaignFacts } from './dashboard.js';
import { aPortee, rolesDe, estAdministration, PORTEES, MODERATION, ROLES_DELEGUES } from '../lib/roles-admin.js';
import { estJoueurs } from '../../shared/tenue.js'; // 4.0 (table-joueurs)

/** Toute écriture d'administration est confirmée dans l'interface : le serveur l'exige aussi. */
export function needConfirm(body) {
  if (body?.confirm !== true) throw bad('Confirmation requise.', 'confirm_required');
}

function userRow(ctx, id) {
  const u = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(String(id || ''));
  // 2.8 (A10) : un compte supprimé (« Ancien membre ») n'est plus un compte : aucun geste d'administration sur lui
  if (!u || u.deleted_at) throw notFound('Utilisateur introuvable.');
  return u;
}
const who = (u) => ({ targetName: u.display_name, targetUsername: u.username });
/** Administrateurs actifs (non bloqués), sauf `exceptId`. */
const otherActiveAdmins = (ctx, exceptId) => ctx.db.prepare('SELECT COUNT(*) n FROM users WHERE is_admin = 1 AND disabled = 0 AND id <> ?').get(exceptId).n;

/** Coupe toutes les connexions d'un compte : sessions du site (sauf `keepHash`), jetons et codes du connecteur Claude, flux temps réel. */
export function revokeEverywhere(ctx, userId, { keepHash = null } = {}) {
  const t = now();
  const out = ctx.db.transaction(() => ({
    sessions: keepHash ? ctx.db.prepare('DELETE FROM auth_sessions WHERE user_id = ? AND id_hash <> ?').run(userId, keepHash).changes
      : ctx.db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(userId).changes,
    oauthTokens: ctx.db.prepare('UPDATE oauth_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(t, userId).changes,
    oauthCodes: ctx.db.prepare('UPDATE oauth_codes SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(t, userId).changes,
  }))();
  // le flux temps réel de l'appareil gardé se reconnecte seul ; les autres n'ont plus de session valide
  ctx.hub?.dropUserEverywhere(userId);
  return out;
}

/**
 * Secrets encore utilisables ÉMIS par un compte (audit 2.0, M-3) : liens de réinitialisation qu'il a créés et
 * invitations qu'il a émises. adminOnly : seulement ce qui relève de l'administration (liens de réinitialisation,
 * invitations « administrateur » ou sans campagne) — pour une rétrogradation ; sinon tout (compte bloqué).
 */
export function revokeIssued(ctx, userId, { adminOnly = false } = {}) {
  return ctx.db.transaction(() => ({
    resetLinks: ctx.db.prepare('DELETE FROM password_resets WHERE created_by = ? AND used_at IS NULL').run(userId).changes,
    invites: adminOnly
      ? ctx.db.prepare('DELETE FROM invites WHERE created_by = ? AND used_at IS NULL AND (make_admin = 1 OR campaign_id IS NULL)').run(userId).changes
      : ctx.db.prepare('DELETE FROM invites WHERE created_by = ? AND used_at IS NULL').run(userId).changes,
  }))();
}
/**
 * Un secret émis par `createdBy` vaut-il encore ? (NULL : ligne de commande ou démarrage, toujours valable.)
 * 3.2 (AD4) : un co-administrateur « comptes » émet aussi des liens de réinitialisation ; le lien tombe avec son rôle.
 */
export function issuerStillAdmin(ctx, createdBy) {
  if (!createdBy) return true;
  return aPortee(ctx, createdBy, 'comptes');
}

// ------------------------------------------------------------ lecture

const USER_COLS = `u.id, u.username, u.display_name AS displayName, u.email, u.email_verified_at AS emailVerifiedAt, u.is_admin AS isAdmin, u.disabled, u.lang, u.created_at AS createdAt, u.last_seen_at AS lastSeenAt,
  (SELECT COUNT(*) FROM auth_sessions s WHERE s.user_id = u.id AND s.expires_at > @t) AS sessions,
  (SELECT COUNT(DISTINCT k.client_id) FROM oauth_tokens k WHERE k.user_id = u.id AND k.revoked_at IS NULL AND k.expires_at > @t) AS claudeApps,
  (SELECT MAX(COALESCE(k.last_used_at, k.created_at)) FROM oauth_tokens k WHERE k.user_id = u.id) AS claudeLastUsedAt,
  (SELECT MAX(r.expires_at) FROM password_resets r WHERE r.user_id = u.id AND r.used_at IS NULL AND r.expires_at > @t) AS resetUntil`;

function shapeUser(r, memberships) {
  return {
    id: r.id, username: r.username, displayName: r.displayName, email: r.email || null, emailVerified: !!(r.email && r.emailVerifiedAt), isAdmin: !!r.isAdmin, disabled: !!r.disabled, lang: r.lang,
    createdAt: r.createdAt, lastSeenAt: r.lastSeenAt || null,
    // dernière activité : sur le site, ou par le connecteur Claude
    lastActiveAt: [r.lastSeenAt, r.claudeLastUsedAt].filter(Boolean).sort().at(-1) || null,
    sessions: r.sessions, claude: { apps: r.claudeApps, lastUsedAt: r.claudeLastUsedAt || null },
    resetPendingUntil: r.resetUntil || null,
    campaigns: memberships.get(r.id) || [],
  };
}
function membershipsOf(ctx, ids) {
  const m = new Map();
  if (!ids.length) return m;
  // 3.2 (lot 10, UX7) : la campagne d'essai d'un compte n'est pas une de ses campagnes aux yeux de l'administration
  const rows = ctx.db.prepare(`SELECT m.user_id AS uid, c.id, c.name, m.role, m.joined_at AS joinedAt FROM memberships m JOIN campaigns c ON c.id = m.campaign_id
    WHERE m.user_id IN (${ids.map(() => '?').join(',')}) AND ${sqlHorsBac('c')} ORDER BY c.created_at`).all(...ids);
  for (const r of rows) { if (!m.has(r.uid)) m.set(r.uid, []); m.get(r.uid).push({ id: r.id, name: r.name, role: r.role, joinedAt: r.joinedAt }); }
  return m;
}

/**
 * Comptes (recherche sur l'identifiant, le nom affiché et l'adresse), administrateurs d'abord.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {{ q?: string }} [options]
 */
export function listUsers(ctx, { q } = {}) {
  const p = { t: now() };
  // 2.8 (A10) : les comptes supprimés n'apparaissent plus (leurs traces restent sous « Ancien membre »)
  let where = 'WHERE u.deleted_at IS NULL';
  const s = String(q ?? '').trim().slice(0, 100);
  if (s) { where += " AND (u.username LIKE @q ESCAPE '\\' OR u.display_name LIKE @q ESCAPE '\\' OR COALESCE(u.email, '') LIKE @q ESCAPE '\\')"; p.q = `%${s.replace(/[\\%_]/g, (c) => '\\' + c)}%`; }
  const rows = ctx.db.prepare(`SELECT ${USER_COLS} FROM users u ${where} ORDER BY u.is_admin DESC, u.disabled ASC, u.display_name COLLATE NOCASE LIMIT 500`).all(p);
  const ms = membershipsOf(ctx, rows.map((r) => r.id));
  return rows.map((r) => shapeUser(r, ms));
}

/** Un compte en détail : appareils connectés et applications Claude autorisées (sans aucun jeton). */
export function getUserDetail(ctx, id) {
  const t = now();
  const r = ctx.db.prepare(`SELECT ${USER_COLS} FROM users u WHERE u.id = @id AND u.deleted_at IS NULL`).get({ t, id: String(id || '') });
  if (!r) throw notFound('Utilisateur introuvable.');
  const out = shapeUser(r, membershipsOf(ctx, [r.id]));
  out.devices = ctx.db.prepare('SELECT created_at AS createdAt, expires_at AS expiresAt, ua FROM auth_sessions WHERE user_id = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 20').all(r.id, t);
  out.claudeApps = ctx.db.prepare(`SELECT c.client_id AS clientId, c.name, MAX(COALESCE(k.last_used_at, k.created_at)) AS lastUsedAt,
      MAX(CASE WHEN k.revoked_at IS NULL AND k.expires_at > @t THEN 1 ELSE 0 END) AS active
    FROM oauth_tokens k JOIN oauth_clients c ON c.client_id = k.client_id WHERE k.user_id = @id GROUP BY c.client_id ORDER BY active DESC, lastUsedAt DESC LIMIT 20`)
    .all({ t, id: r.id }).map((x) => ({ ...x, active: !!x.active }));
  return out;
}

/** Invitations encore utilisables (toutes campagnes, et comptes seuls). */
export function listPendingInvites(ctx) {
  return ctx.db.prepare(`SELECT substr(i.token_hash, 1, 12) AS ref, i.campaign_id AS campaignId, c.name AS campaignName, i.role, i.make_admin AS makeAdmin, i.note,
      i.created_by AS createdBy, u.display_name AS createdByName, i.created_at AS createdAt, i.expires_at AS expiresAt
    FROM invites i LEFT JOIN campaigns c ON c.id = i.campaign_id LEFT JOIN users u ON u.id = i.created_by
    WHERE i.used_at IS NULL AND i.expires_at > ? ORDER BY i.created_at DESC LIMIT 200`).all(now()).map((x) => ({ ...x, makeAdmin: !!x.makeAdmin }));
}

/**
 * Toutes les campagnes du serveur (l'administrateur n'en est pas forcément membre). 2.6 (A13, A8) : archivée ou non,
 * créateur, MJ, membres, et consommation (place des fichiers, requêtes IA de la période) avec les quotas. 2.8 (A12) :
 * dernière soirée, dernière activité, campagne en sommeil, IA du mois (services/dashboard.js campaignFacts).
 */
export function listAllCampaigns(ctx) {
  const rows = ctx.db.prepare(`SELECT c.id, c.name, c.created_at AS createdAt, c.archived_at AS archivedAt, c.created_by AS createdBy, uc.display_name AS createdByName,
      (SELECT COUNT(*) FROM memberships m WHERE m.campaign_id = c.id AND m.role = 'gm') AS gms,
      (SELECT COUNT(*) FROM memberships m WHERE m.campaign_id = c.id AND m.role = 'player') AS players,
      (SELECT COUNT(*) FROM memberships m WHERE m.campaign_id = c.id AND m.role = 'guest') AS guests,
      (SELECT COUNT(*) FROM characters h WHERE h.campaign_id = c.id) AS characters
    FROM campaigns c LEFT JOIN users uc ON uc.id = c.created_by
    WHERE COALESCE(json_extract(c.settings, '$.sonde'), 0) != 1 -- 3.2 (lot 8) : la campagne cachée de la sonde n'est pas une campagne du serveur
      AND ${sqlHorsBac('c')} -- 3.2 (lot 10, UX7) : ni les campagnes d'essai des comptes
    ORDER BY c.archived_at IS NOT NULL, c.created_at`).all();
  const members = ctx.db.prepare(`SELECT u.id, u.username, u.display_name AS displayName, u.disabled, m.role FROM memberships m JOIN users u ON u.id = m.user_id
    WHERE m.campaign_id = ? ORDER BY CASE m.role WHEN 'gm' THEN 0 WHEN 'player' THEN 1 ELSE 2 END, u.display_name COLLATE NOCASE`);
  // 2.8 (A12) : dernière soirée, dernière activité, en sommeil, IA du mois (clés partagées, coût estimé)
  const facts = campaignFacts(ctx);
  return rows.map((r) => ({ ...r, archivedAt: r.archivedAt || null, createdByName: r.createdByName || null, members: members.all(r.id).map((m) => ({ ...m, disabled: !!m.disabled })), usage: usage(ctx, r.id), ...facts[r.id] }));
}

// ------------------------------------------------------------ écritures (admin = req.user, déjà vérifié administrateur)

const RESET_HOURS = { def: 72, min: 1, max: 14 * 24 };
/**
 * Lien de réinitialisation à usage unique, affiché une seule fois ; remplace le lien précédent encore valable.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {string} userId
 * @param {{ hours?: number|string }} [options]
 */
export function createResetLink(ctx, admin, userId, { hours } = {}) {
  const u = userRow(ctx, userId);
  const h = hours == null || hours === '' ? RESET_HOURS.def : int(hours, { min: RESET_HOURS.min, max: RESET_HOURS.max, name: 'durée' });
  const token = newToken(24);
  const t = now();
  const expiresAt = addSeconds(t, h * 3600);
  ctx.db.transaction(() => {
    ctx.db.prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL').run(u.id);
    ctx.db.prepare('INSERT INTO password_resets (token_hash, user_id, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(sha256(token), u.id, admin?.id || null, t, expiresAt);
  })();
  logAdmin(ctx, admin?.id, 'user_reset_link', { targetUserId: u.id, detail: { ...who(u), hours: h } });
  return { url: `${ctx.config.baseUrl}/#/reset/${token}`, token, expiresAt, userId: u.id, username: u.username };
}
export function revokeResetLinks(ctx, admin, userId) {
  const u = userRow(ctx, userId);
  const n = ctx.db.prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL').run(u.id).changes;
  if (n) logAdmin(ctx, admin?.id, 'user_reset_revoked', { targetUserId: u.id, detail: who(u) });
  return { ok: true, revoked: n };
}

function resetRow(ctx, token) {
  const r = ctx.db.prepare('SELECT r.*, u.username, u.display_name, u.disabled, u.lang FROM password_resets r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ?').get(sha256(String(token || '')));
  // compte bloqué : le lien ne sert à rien (l'administrateur débloque d'abord) ; même réponse qu'un lien inconnu
  if (!r || r.used_at || r.expires_at < now() || r.disabled) throw notFound('Lien de réinitialisation invalide ou expiré.');
  // créé par un administrateur qui ne l'est plus (bloqué, rétrogradé, supprimé) : le lien ne vaut plus rien (M-3)
  if (!issuerStillAdmin(ctx, r.created_by)) throw notFound('Lien de réinitialisation invalide ou expiré.');
  return r;
}
/** Ce que montre la page publique du lien (avant de choisir le nouveau mot de passe). */
export function peekReset(ctx, token) {
  const r = resetRow(ctx, token);
  return { username: r.username, displayName: r.display_name, lang: r.lang, expiresAt: r.expires_at };
}
/** Utilise le lien : nouveau mot de passe, toutes les connexions coupées (site + Claude), lien consommé. */
export function useReset(ctx, token, password) {
  const r = resetRow(ctx, token);
  const pw = str(password, { name: 'mot de passe', min: 8, max: 200, trim: false });
  ctx.db.transaction(() => {
    // usage unique, même face à deux requêtes simultanées
    const claimed = ctx.db.prepare('UPDATE password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').run(now(), r.token_hash).changes;
    if (!claimed) throw notFound('Lien de réinitialisation invalide ou expiré.');
    ctx.db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(pw), r.user_id);
    ctx.db.prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL').run(r.user_id);
  })();
  revokeEverywhere(ctx, r.user_id);
  logAdmin(ctx, r.user_id, 'user_reset_used', { targetUserId: r.user_id, detail: { targetName: r.display_name, targetUsername: r.username } });
  return getUser(ctx, r.user_id);
}

/** Bloquer / débloquer. Bloquer coupe toutes les connexions ; jamais soi-même, jamais le dernier administrateur actif. */
export function setDisabled(ctx, admin, userId, disabled) {
  const u = userRow(ctx, userId);
  if (disabled) {
    if (u.id === admin.id) throw forbidden('Tu ne peux pas bloquer ton propre compte.');
    if (u.is_admin && !otherActiveAdmins(ctx, u.id)) throw forbidden('C’est le dernier administrateur actif : nomme d’abord un autre administrateur.');
  }
  if (!!u.disabled === !!disabled) return { ok: true, unchanged: true, user: getUserDetail(ctx, u.id) };
  ctx.db.prepare('UPDATE users SET disabled = ? WHERE id = ?').run(disabled ? 1 : 0, u.id);
  const revoked = disabled ? { ...revokeEverywhere(ctx, u.id), ...revokeIssued(ctx, u.id), ...revokeDisplays(ctx, u.id) } : null;
  // un lien de réinitialisation en attente POUR ce compte ne doit pas resservir au déblocage (I-4)
  if (disabled) ctx.db.prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL').run(u.id);
  logAdmin(ctx, admin.id, disabled ? 'user_disabled' : 'user_enabled', { targetUserId: u.id, detail: { ...who(u), ...(revoked || {}) } });
  return { ok: true, revoked, user: getUserDetail(ctx, u.id) };
}

/** Déconnecter partout (site + Claude). Pour soi-même, l'appareil en cours reste connecté. */
export function signOutEverywhere(ctx, admin, userId, { currentHash = null } = {}) {
  const u = userRow(ctx, userId);
  const r = revokeEverywhere(ctx, u.id, { keepHash: u.id === admin.id ? currentHash : null });
  logAdmin(ctx, admin.id, 'user_signed_out', { targetUserId: u.id, detail: { ...who(u), ...r } });
  return { ok: true, ...r };
}

/**
 * Donner ou retirer l'administration. Jamais le dernier administrateur actif ; se retirer soi-même demande une
 * confirmation forte (son propre identifiant retapé : confirmUsername).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {string} userId
 * @param {any} isAdmin
 * @param {{ confirmUsername?: string }} [options]
 */
export function setAdmin(ctx, admin, userId, isAdmin, { confirmUsername } = {}) {
  const u = userRow(ctx, userId);
  if (!!u.is_admin === !!isAdmin) return { ok: true, unchanged: true, user: getUserDetail(ctx, u.id) };
  if (!isAdmin) {
    if (!otherActiveAdmins(ctx, u.id)) throw forbidden('C’est le dernier administrateur actif : nomme d’abord un autre administrateur.');
    if (u.id === admin.id && String(confirmUsername ?? '').trim().toLowerCase() !== u.username.toLowerCase()) {
      throw bad('Pour te retirer l’administration, retape ton identifiant.', 'strong_confirm_required');
    }
  }
  ctx.db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(isAdmin ? 1 : 0, u.id);
  // rétrogradé : ses liens de réinitialisation et invitations d'administration en attente sont annulés (M-3)
  const issued = isAdmin ? null : revokeIssued(ctx, u.id, { adminOnly: true });
  logAdmin(ctx, admin.id, isAdmin ? 'user_admin_granted' : 'user_admin_revoked', { targetUserId: u.id, detail: { ...who(u), ...(issued || {}) } });
  return { ok: true, user: getUserDetail(ctx, u.id) };
}

function membership(ctx, campaignId, userId) {
  const c = ctx.db.prepare('SELECT id, name FROM campaigns WHERE id = ?').get(String(campaignId || ''));
  if (!c) throw notFound('Campagne introuvable.');
  const m = ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(c.id, String(userId || ''));
  if (!m) throw notFound('Membre introuvable.');
  return { c, m, u: userRow(ctx, userId) };
}
const gmCount = (ctx, cid) => ctx.db.prepare("SELECT COUNT(*) n FROM memberships WHERE campaign_id = ? AND role = 'gm'").get(cid).n;

/** Rôle dans une campagne (l'administrateur n'a pas besoin d'en être membre) ; la campagne garde au moins un MJ. */
export function setMemberRole(ctx, admin, campaignId, userId, role) {
  const { c, m, u } = membership(ctx, campaignId, userId);
  const next = oneOf(role, ROLES, { name: 'rôle' });
  if (m.role === next) return { ok: true, unchanged: true };
  // 4.0 (table-joueurs) : personne ne devient MJ d'une campagne tenue par les joueurs autrement que par la bascule
  if (next === 'gm' && estJoueurs(parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(c.id)?.settings))) throw bad('Campagne tenue par les joueurs : pour donner la direction à un MJ, passe-la en mode normal (Réglages → Campagne).', 'players_mode');
  if (m.role === 'gm' && gmCount(ctx, c.id) <= 1) throw bad('La campagne doit garder au moins un MJ.');
  ctx.db.prepare('UPDATE memberships SET role = ? WHERE campaign_id = ? AND user_id = ?').run(next, c.id, u.id);
  if (m.role === 'gm' && next !== 'gm') revokeDisplays(ctx, u.id, c.id); // B-1
  ctx.hub?.dropUser(c.id, u.id);
  ctx.hub?.publish(c.id, { kind: 'member', id: u.id, action: 'updated' });
  logAdmin(ctx, admin.id, 'member_role', { targetUserId: u.id, campaignId: c.id, detail: { ...who(u), campaignName: c.name, from: m.role, to: next } });
  return { ok: true };
}
/** Retirer d'une campagne : ses personnages et ses notes restent (rien n'est effacé), il n'y a plus accès. */
export function removeMember(ctx, admin, campaignId, userId) {
  const { c, m, u } = membership(ctx, campaignId, userId);
  if (m.role === 'gm' && gmCount(ctx, c.id) <= 1) throw bad('La campagne doit garder au moins un MJ.');
  ctx.db.prepare('DELETE FROM memberships WHERE campaign_id = ? AND user_id = ?').run(c.id, u.id);
  revokeDisplays(ctx, u.id, c.id); // B-1
  ctx.hub?.dropUser(c.id, u.id);
  ctx.hub?.publish(c.id, { kind: 'member', id: u.id, action: 'deleted' });
  logAdmin(ctx, admin.id, 'member_removed', { targetUserId: u.id, campaignId: c.id, detail: { ...who(u), campaignName: c.name, role: m.role } });
  return { ok: true };
}

/**
 * Révoque n'importe quelle invitation encore utilisable (référence = début du hachage).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {any} ref
 * @param {{ voit?: (campaignId: string | null) => boolean }} [o]
 */
export function revokeInvite(ctx, admin, ref, { voit = () => true } = {}) {
  const r = String(ref || '');
  if (!/^[0-9a-f]{12}$/.test(r)) throw notFound('Invitation introuvable ou déjà utilisée.');
  const i = ctx.db.prepare('SELECT i.*, c.name AS campaign_name FROM invites i LEFT JOIN campaigns c ON c.id = i.campaign_id WHERE substr(i.token_hash, 1, 12) = ? AND i.used_at IS NULL').get(r);
  // 3.2 (AD4) : un modérateur ne voit (et ne révoque) que les invitations de ses campagnes
  if (!i || !voit(i.campaign_id)) throw notFound('Invitation introuvable ou déjà utilisée.');
  ctx.db.prepare('DELETE FROM invites WHERE token_hash = ?').run(i.token_hash);
  logAdmin(ctx, admin.id, 'invite_revoked', { campaignId: i.campaign_id, detail: { ref: r, role: i.role, makeAdmin: !!i.make_admin, campaignName: i.campaign_name || null, note: i.note || '' } });
  return { ok: true };
}

/**
 * Nouvelle campagne. Sans gmUserId : l'administrateur en devient le MJ ; avec : ce compte en est le MJ (et
 * l'administrateur n'en devient membre que s'il est lui-même ce compte).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {{ name?: string, settings?: Record<string, any>, gmUserId?: string }} [options]
 */
export function createCampaign(ctx, admin, { name, settings = {}, gmUserId } = {}) {
  const gm = gmUserId ? userRow(ctx, gmUserId) : userRow(ctx, admin.id);
  if (gm.disabled) throw bad('Ce compte est bloqué.');
  const id = newId();
  const t = now();
  const nm = str(name, { name: 'nom', min: 1, max: 120 });
  ctx.db.transaction(() => {
    // créée par l'administrateur (created_by) : elle ne compte pas dans la limite du MJ désigné (2.6, A13)
    ctx.db.prepare('INSERT INTO campaigns (id, name, settings, created_at, created_by) VALUES (?, ?, ?, ?, ?)').run(id, nm, toJson(checkSettings(obj(settings, { name: 'réglages', maxBytes: 50000 }) || {}, { creating: true })), t, admin?.id || null);
    ctx.db.prepare("INSERT INTO memberships (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'gm', ?)").run(id, gm.id, t);
  })();
  invalidateNames(ctx);
  logAdmin(ctx, admin.id, 'campaign_created', { targetUserId: gm.id, campaignId: id, detail: { campaignName: nm, ...who(gm) } });
  return { id, name: nm, createdAt: t, gmUserId: gm.id, settings: parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(id).settings) };
}

// ------------------------------------------------------------ 3.2 (lot 8, AD4) : rôles délégués

/** Comptes qui ont un rôle délégué, avec leurs portées et les campagnes qu'ils modèrent (administrateur complet seulement). */
export function listRoles(ctx) {
  const rows = ctx.db.prepare(`SELECT r.user_id AS uid, r.role, r.campaign_id AS cid, c.name AS campaignName, r.granted_at AS grantedAt, g.display_name AS grantedByName,
      u.username, u.display_name AS displayName, u.disabled
    FROM admin_roles r JOIN users u ON u.id = r.user_id LEFT JOIN campaigns c ON c.id = r.campaign_id LEFT JOIN users g ON g.id = r.granted_by
    WHERE u.deleted_at IS NULL ORDER BY u.display_name COLLATE NOCASE, r.role`).all();
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.uid)) by.set(r.uid, { userId: r.uid, username: r.username, displayName: r.displayName, disabled: !!r.disabled, portees: [], campagnes: [], grantedAt: r.grantedAt, grantedByName: r.grantedByName || null });
    const x = by.get(r.uid);
    if (r.role === MODERATION && r.cid) x.campagnes.push({ id: r.cid, name: r.campaignName || '' });
    else if (PORTEES.includes(r.role) && !r.cid) x.portees.push(r.role);
    if (r.grantedAt > x.grantedAt) x.grantedAt = r.grantedAt;
  }
  for (const x of by.values()) x.portees = PORTEES.filter((p) => x.portees.includes(p));
  return { items: [...by.values()], portees: PORTEES, roles: ROLES_DELEGUES };
}

/**
 * Remplace les rôles délégués d'un compte : `portees` (parmi PORTEES) et `campagnes` (campagnes modérées). Listes
 * vides : plus aucun rôle. Jamais pour un administrateur complet (il a déjà tout) ni pour soi-même.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {string} userId
 * @param {{ portees?: any, campagnes?: any }} input
 */
export function setRoles(ctx, admin, userId, { portees = [], campagnes = [] } = {}) {
  const u = userRow(ctx, userId);
  if (u.id === admin.id) throw forbidden('Tu ne peux pas changer tes propres rôles.');
  if (u.is_admin) throw bad('Ce compte est déjà administrateur : il a tous les droits.', 'already_admin');
  if (u.disabled) throw bad('Ce compte est bloqué.');
  if (!Array.isArray(portees) || !Array.isArray(campagnes) || portees.length > 10 || campagnes.length > 50) throw bad('Rôles invalides.');
  const ps = [...new Set(portees.map((p) => oneOf(p, PORTEES, { name: 'portée' })))];
  const cs = [...new Set(campagnes.map((c) => String(c || '')))];
  const known = cs.length ? new Map(ctx.db.prepare(`SELECT id, name FROM campaigns WHERE id IN (${cs.map(() => '?').join(',')})`).all(...cs).map((c) => [c.id, c.name])) : new Map();
  for (const c of cs) if (!known.has(c)) throw notFound('Campagne introuvable.');
  const before = rolesDe(ctx, u.id);
  const t = now();
  ctx.db.transaction(() => {
    ctx.db.prepare('DELETE FROM admin_roles WHERE user_id = ?').run(u.id);
    const ins = ctx.db.prepare('INSERT INTO admin_roles (user_id, role, campaign_id, granted_by, granted_at) VALUES (?, ?, ?, ?, ?)');
    for (const p of ps) ins.run(u.id, p, null, admin?.id || null, t);
    for (const c of cs) ins.run(u.id, MODERATION, c, admin?.id || null, t);
  })();
  const after = rolesDe(ctx, u.id);
  // un rôle retiré : ses liens de réinitialisation et invitations en attente qui n'ont plus d'émetteur valable tombent
  // d'eux-mêmes (issuerStillAdmin, campaigns.inviteIssuerOk) ; ses connexions ne sont pas coupées (il reste membre)
  const action = !ps.length && !cs.length ? 'admin_roles_removed' : (before.portees.length || before.campagnes.length) ? 'admin_roles_changed' : 'admin_roles_granted';
  logAdmin(ctx, admin.id, action, { targetUserId: u.id, detail: { ...who(u), portees: after.portees, campagnes: cs.map((c) => known.get(c)), avant: before.portees } });
  ctx.hub?.dropUserEverywhere?.(u.id); // son menu se relit (le flux se reconnecte seul)
  return { ok: true, userId: u.id, ...after };
}

/** Rôles délégués d'un compte, pour son propre client (`/me`) : portées et campagnes modérées (identifiant, nom). */
export function myRoles(ctx, user) {
  if (!user || user.isAdmin) return null;
  const r = rolesDe(ctx, user.id);
  if (!r.portees.length && !r.campagnes.length) return null;
  const names = r.campagnes.length ? new Map(ctx.db.prepare(`SELECT id, name FROM campaigns WHERE id IN (${r.campagnes.map(() => '?').join(',')})`).all(...r.campagnes).map((c) => [c.id, c.name])) : new Map();
  return { portees: r.portees, campagnes: r.campagnes.map((id) => ({ id, name: names.get(id) || '' })) };
}
export { estAdministration };

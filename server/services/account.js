// Compte et données personnelles (2.8, lot 7, A10) : page « Tes données » (Réglages → Confidentialité) et suppression
// d'un compte, par le membre lui-même ou par l'administrateur.
//  - dataSummary : ce que le Grimoire garde sur le membre, en chiffres (le client dit pour chaque catégorie qui la voit,
//    combien de temps elle est gardée et ce qu'elle devient à la suppression : shared/compte.js DATA_CATEGORIES) ;
//  - suppression : identité confirmée de nouveau (mot de passe, et code ou clé d'accès si la double authentification est
//    active), identifiant recopié ; refusée si le compte est le seul MJ d'une campagne active (la transmettre ou
//    l'archiver d'abord) ou le dernier administrateur. Journal d'administration dans tous les cas.
//  - effacé : le compte (identifiant, nom, adresse, mot de passe, préférences), la double authentification, les appareils
//    et le connecteur Claude, les notifications et abonnements, la clé Anthropic personnelle, les adhésions, les fiches de
//    personnage, les notes privées et la corbeille, les jets privés, les fichiers privés, la consommation d'IA payée par sa
//    propre clé, les dons en attente (refusés ou annulés), les invitations et liens qu'il avait émis, ses demandes de
//    paiement de suivants en attente (annulées ; les suivants qu'il contrôlait reviennent au MJ, 2.10), ses chuchotements
//    (messages et participation, 3.0).
//  - gardé, avec l'auteur « Ancien membre » : ce qu'il avait montré aux autres (entrées communes ou partagées,
//    commentaires, votes, réactions du fil, jets montrés, fichiers partagés, réponses aux demandes de jet, historique), sa consommation
//    d'IA payée par la campagne ou le serveur, et le journal d'administration (qui garde le nom d'alors).
// La ligne du compte reste (vidée, bloquée, sans mot de passe utilisable) : toutes les clés étrangères restent valables
// et chaque nom affiché devient « Ancien membre » (traduit pour un lecteur anglophone : lib/former.js).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { now } from '../lib/ids.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { logAdmin } from '../lib/audit.js';
import { parseJson, toJson } from '../db/index.js';
import { noteFormer } from '../lib/former.js';
import { invalidateNames } from './entries.js';
import { revokeByCreator as revokeDisplays, dropDeadInvites } from './display.js';
import { KEEP_DAYS as ERROR_DAYS } from './errorlog.js';
import * as gifts from './gifts.js';
import * as mfa from './mfa.js';
import { FORMER_NAME, FORMER_PREFIX, confirmMatches } from '../../shared/compte.js';
import { KEEP_MONTHS } from '../../shared/aicost.js';

const BACKUP_ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789';

function liveUser(ctx, id) {
  const u = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(String(id || ''));
  if (!u || u.deleted_at) throw notFound('Utilisateur introuvable.');
  return u;
}

// ------------------------------------------------------------ « Tes données »

/** Ce que le Grimoire garde sur le compte connecté, en chiffres, avec les durées de conservation et l'état de la suppression. */
export function dataSummary(ctx, user) {
  const uid = user.id;
  const t = now();
  const u = liveUser(ctx, uid);
  const one = (sql, ...p) => ctx.db.prepare(sql).get(uid, ...p);
  const n = (sql, ...p) => one(sql, ...p).n;
  const split = (sql) => { const r = one(sql); return { private: r.priv || 0, shared: r.shared || 0 }; };
  const files = one("SELECT SUM(CASE WHEN visibility = 'private' THEN 1 ELSE 0 END) priv, SUM(CASE WHEN visibility <> 'private' THEN 1 ELSE 0 END) shared, COALESCE(SUM(size), 0) bytes FROM assets WHERE owner_id = ?");
  const ai = one("SELECT SUM(CASE WHEN key_source = 'user' THEN 1 ELSE 0 END) own, SUM(CASE WHEN key_source <> 'user' THEN 1 ELSE 0 END) shared FROM ai_calls WHERE user_id = ?");
  const m = mfa.reauthMethods(ctx, uid);
  const campaigns = ctx.db.prepare(`SELECT c.id, c.name, m.role, m.joined_at AS joinedAt, c.archived_at AS archivedAt FROM memberships m JOIN campaigns c ON c.id = m.campaign_id
    WHERE m.user_id = ? ORDER BY c.name COLLATE NOCASE`).all(uid).map((c) => ({ ...c, archived: !!c.archivedAt }));
  return {
    account: { username: u.username, displayName: u.display_name, email: u.email || null, emailVerified: !!(u.email && u.email_verified_at), lang: u.lang, createdAt: u.created_at, lastSeenAt: u.last_seen_at || null, isAdmin: !!u.is_admin },
    counts: {
      totp: m.totp, passkeys: n('SELECT COUNT(*) n FROM user_passkeys WHERE user_id = ?'), backupLeft: n('SELECT COUNT(*) n FROM user_backup_codes WHERE user_id = ? AND used_at IS NULL'),
      sessions: n('SELECT COUNT(*) n FROM auth_sessions WHERE user_id = ? AND expires_at > ?', t),
      connectorApps: n('SELECT COUNT(DISTINCT client_id) n FROM oauth_tokens WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?', t),
      notifications: n('SELECT COUNT(*) n FROM notifications WHERE user_id = ?'),
      push: n('SELECT COUNT(*) n FROM push_subscriptions WHERE user_id = ?'),
      ownKey: !!n("SELECT COUNT(*) n FROM secrets WHERE scope = 'user' AND scope_id = ?"),
      campaigns: campaigns.length,
      characters: n('SELECT COUNT(*) n FROM characters WHERE owner_id = ?'),
      entries: split("SELECT SUM(CASE WHEN visibility = 'private' OR deleted_at IS NOT NULL THEN 1 ELSE 0 END) priv, SUM(CASE WHEN visibility <> 'private' AND deleted_at IS NULL THEN 1 ELSE 0 END) shared FROM entries WHERE owner_id = ?"),
      comments: n('SELECT COUNT(*) n FROM comments WHERE author_id = ? AND deleted_at IS NULL'),
      rolls: split("SELECT SUM(CASE WHEN visibility = 'private' THEN 1 ELSE 0 END) priv, SUM(CASE WHEN visibility <> 'private' THEN 1 ELSE 0 END) shared FROM dice_rolls WHERE user_id = ?"),
      files: { private: files.priv || 0, shared: files.shared || 0, bytes: files.bytes },
      aiCalls: { own: ai.own || 0, shared: ai.shared || 0 },
      journal: n('SELECT COUNT(*) n FROM admin_audit WHERE target_user_id = ? OR actor_id = ?', uid),
    },
    campaigns,
    retention: { sessionDays: ctx.config.sessionDays, aiMonths: KEEP_MONTHS, errorDays: ERROR_DAYS, backups: ctx.config.appBackupsKeep ?? 5 },
    deletion: deletionInfo(ctx, u),
  };
}

// ------------------------------------------------------------ suppression : ce qui l'empêche

/**
 * Ce qui empêche de supprimer un compte : campagnes actives dont il est le seul MJ, dernier administrateur. Rend
 * { allowed, blockers: [{ kind: 'only_gm', campaignId, name, members } | { kind: 'last_admin' }], mfa, username }.
 */
export function deletionInfo(ctx, u) {
  const blockers = ctx.db.prepare(`SELECT c.id AS campaignId, c.name, (SELECT COUNT(*) FROM memberships x WHERE x.campaign_id = c.id AND x.user_id <> @u) AS members
    FROM memberships m JOIN campaigns c ON c.id = m.campaign_id
    WHERE m.user_id = @u AND m.role = 'gm' AND c.archived_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM memberships g WHERE g.campaign_id = c.id AND g.role = 'gm' AND g.user_id <> @u)
    ORDER BY c.name COLLATE NOCASE`).all({ u: u.id }).map((b) => ({ kind: 'only_gm', ...b }));
  if (u.is_admin && !ctx.db.prepare('SELECT COUNT(*) n FROM users WHERE is_admin = 1 AND disabled = 0 AND deleted_at IS NULL AND id <> ?').get(u.id).n) blockers.push({ kind: 'last_admin' });
  return { allowed: !blockers.length, blockers, mfa: mfa.reauthMethods(ctx, u.id), username: u.username };
}
function assertDeletable(ctx, u, { self }) {
  const info = deletionInfo(ctx, u);
  const b = info.blockers[0];
  if (!b) return;
  if (b.kind === 'last_admin') throw new AppError(409, 'last_admin', self ? 'Tu es le dernier administrateur du serveur : nomme d’abord un autre administrateur.' : 'Dernier administrateur du serveur : nomme d’abord un autre administrateur.', { blockers: info.blockers });
  const names = info.blockers.filter((x) => x.kind === 'only_gm').map((x) => `« ${x.name} »`).join(', ');
  throw new AppError(409, 'only_gm', self
    ? `Tu es le seul MJ de ${names} : transmets d’abord la campagne à un autre membre (Réglages → Campagne) ou archive-la.`
    : `Seul MJ de ${names} : transmets d’abord la campagne à un autre membre ou archive-la (Campagnes du serveur).`, { blockers: info.blockers });
}

// ------------------------------------------------------------ suppression : le geste

/** Identifiant de connexion d'un compte supprimé : jamais réutilisable, sans lien avec l'ancien. */
function formerUsername(ctx) {
  for (;;) {
    const u = FORMER_PREFIX + Array.from({ length: 10 }, () => BACKUP_ALPHA[crypto.randomInt(BACKUP_ALPHA.length)]).join('');
    if (!ctx.db.prepare('SELECT 1 FROM users WHERE username = ?').get(u)) return u;
  }
}

/** Noms recopiés ailleurs (bonus du MJ sur les fiches, vues proposées, XP, notifications) remplacés par « Ancien membre ». */
function scrubCopiedNames(ctx, uid, oldName, campaignIds) {
  const F = FORMER_NAME.fr;
  let n = ctx.db.prepare('UPDATE xp_awards SET actor_name = ? WHERE actor_id = ?').run(F, uid).changes;
  for (const cid of campaignIds) {
    const c = ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid);
    const s = parseJson(c?.settings);
    if (Array.isArray(s.layoutTemplates) && s.layoutTemplates.some((x) => x?.by === uid)) {
      s.layoutTemplates = s.layoutTemplates.map((x) => (x?.by === uid ? { ...x, byName: F } : x));
      ctx.db.prepare('UPDATE campaigns SET settings = ? WHERE id = ?').run(toJson(s), cid);
      n += 1;
    }
    for (const ch of ctx.db.prepare('SELECT id, sheet FROM characters WHERE campaign_id = ? AND instr(sheet, ?) > 0').all(cid, uid)) {
      const sheet = parseJson(ch.sheet);
      if (!Array.isArray(sheet.bonuses) || !sheet.bonuses.some((b) => b?.by === uid && b.byName)) continue;
      sheet.bonuses = sheet.bonuses.map((b) => (b?.by === uid && b.byName ? { ...b, byName: F } : b));
      ctx.db.prepare('UPDATE characters SET sheet = ?, version = version + 1 WHERE id = ?').run(toJson(sheet), ch.id);
      n += 1;
    }
    if (oldName) {
      n += ctx.db.prepare("UPDATE notifications SET payload = json_set(payload, '$.by', ?) WHERE campaign_id = ? AND json_valid(payload) AND json_extract(payload, '$.by') = ?").run(F, cid, oldName).changes;
    }
  }
  return n;
}

/** Efface le privé du compte, garde le commun sous « Ancien membre ». Rend les nombres de lignes touchées (pour le journal). */
async function erase(ctx, u) {
  const uid = u.id;
  const campaignIds = ctx.db.prepare('SELECT campaign_id FROM memberships WHERE user_id = ?').all(uid).map((r) => r.campaign_id);
  // dons en attente adressés au compte : refusés, l'objet revient sur la fiche du donneur (hors transaction : asynchrone)
  let declined = 0;
  for (const g of ctx.db.prepare("SELECT id, campaign_id FROM gifts WHERE to_user = ? AND status = 'pending'").all(uid)) {
    try {
      await gifts.decline(ctx, { user: { id: uid, username: u.username, displayName: u.display_name, lang: u.lang, isAdmin: false }, userId: uid, campaignId: g.campaign_id, role: 'player', isGm: false }, g.id);
      declined += 1;
    } catch (e) { ctx.log?.warn?.('don refusé à la suppression d’un compte', e?.message); }
  }
  const files = ctx.db.prepare("SELECT id FROM assets WHERE owner_id = ? AND visibility = 'private'").all(uid).map((r) => r.id);
  const out = ctx.db.transaction(() => {
    const c = { giftsDeclined: declined };
    const run = (k, sql, ...p) => { c[k] = (c[k] || 0) + ctx.db.prepare(sql).run(...p).changes; };
    const t = now();
    // notes privées et corbeille ; ce qui y est rattaché et reste montré à d'autres est détaché, jamais effacé
    const gone = JSON.stringify(ctx.db.prepare("SELECT id FROM entries WHERE owner_id = ? AND (visibility = 'private' OR deleted_at IS NOT NULL)").all(uid).map((r) => r.id));
    ctx.db.prepare('UPDATE entries SET parent_id = NULL WHERE parent_id IN (SELECT value FROM json_each(?)) AND id NOT IN (SELECT value FROM json_each(?))').run(gone, gone);
    run('entries', 'DELETE FROM entries WHERE id IN (SELECT value FROM json_each(?))', gone);
    run('characters', 'DELETE FROM characters WHERE owner_id = ?', uid);
    run('rolls', "DELETE FROM dice_rolls WHERE user_id = ? AND visibility = 'private'", uid);
    run('files', 'DELETE FROM assets WHERE id IN (SELECT value FROM json_each(?))', JSON.stringify(files));
    run('memberships', 'DELETE FROM memberships WHERE user_id = ?', uid);
    run('safety', 'DELETE FROM safety_limits WHERE user_id = ?', uid);
    run('safety', 'DELETE FROM safety_voters WHERE user_id = ?', uid);
    run('access', 'DELETE FROM entry_acl WHERE user_id = ?', uid);
    run('notifications', 'DELETE FROM notifications WHERE user_id = ?', uid);
    run('notifications', 'DELETE FROM reminders_sent WHERE user_id = ?', uid);
    run('notifications', 'DELETE FROM push_subscriptions WHERE user_id = ?', uid);
    run('sessions', 'DELETE FROM auth_sessions WHERE user_id = ?', uid);
    run('connector', 'DELETE FROM oauth_tokens WHERE user_id = ?', uid);
    run('connector', 'DELETE FROM oauth_codes WHERE user_id = ?', uid);
    run('security', 'DELETE FROM user_totp WHERE user_id = ?', uid);
    run('security', 'DELETE FROM user_backup_codes WHERE user_id = ?', uid);
    run('security', 'DELETE FROM user_passkeys WHERE user_id = ?', uid);
    run('account', 'DELETE FROM email_verifications WHERE user_id = ?', uid);
    run('account', 'DELETE FROM mail_prefs WHERE user_id = ?', uid);
    run('account', 'DELETE FROM password_resets WHERE user_id = ? OR (created_by = ? AND used_at IS NULL)', uid, uid);
    run('account', "DELETE FROM secrets WHERE scope = 'user' AND scope_id = ?", uid);
    run('account', 'DELETE FROM campaign_creators WHERE user_id = ?', uid);
    // 3.2 (lot 8) : rôles délégués (AD4) et demandes d'accès (AD7) partent avec le compte
    run('account', 'DELETE FROM admin_roles WHERE user_id = ?', uid);
    run('account', 'DELETE FROM access_requests WHERE user_id = ?', uid);
    run('account', 'DELETE FROM export_consents WHERE user_id = ?', uid);
    run('account', 'DELETE FROM idempotency WHERE user_id = ?', uid);
    run('invites', 'DELETE FROM invites WHERE created_by = ? AND used_at IS NULL', uid);
    run('ai', "DELETE FROM ai_calls WHERE user_id = ? AND key_source = 'user'", uid);
    // chuchotements (3.0, JO4 ; migration 020) : privés et éphémères, ses messages et sa place partent avec le compte
    run('whispers', 'DELETE FROM whisper_messages WHERE user_id = ?', uid);
    run('whispers', 'DELETE FROM whisper_members WHERE user_id = ?', uid);
    // bibliothèque personnelle du MJ (3.2, MJ6 ; migration 028) : propre au compte, elle part avec lui (fichiers compris)
    run('library', 'DELETE FROM gm_library_files WHERE item_id IN (SELECT id FROM gm_library WHERE owner_id = ?)', uid);
    run('library', 'DELETE FROM gm_library WHERE owner_id = ?', uid);
    // 4.0 (musique ; migration 030) : compte Spotify lié (jetons chiffrés) et playlists de campagne choisies
    run('account', 'DELETE FROM music_accounts WHERE user_id = ?', uid);
    run('account', 'DELETE FROM music_playlists WHERE user_id = ?', uid);
    // 4.3 (rail ; migration 031) : ses retours sur l'appli (signés) partent avec le compte
    run('account', 'DELETE FROM app_feedback WHERE user_id = ?', uid);
    ctx.db.prepare('UPDATE error_log SET user_id = NULL WHERE user_id = ?').run(uid);
    // dons qu'il avait faits et qui attendaient : annulés (ses fiches n'existent plus)
    run('giftsCancelled', "UPDATE gifts SET status = 'cancelled', answered_at = ? WHERE from_user = ? AND status = 'pending'", t, uid);
    // suivants (2.9, M12 ; revue serveur 2.10) : ceux qu'il contrôlait reviennent au MJ, ses demandes de paiement en
    // attente sont annulées (personne ne peut plus y répondre)
    c.followers = 0;
    for (const r of ctx.db.prepare("SELECT id, data FROM entries WHERE type = 'follower' AND campaign_id IN (SELECT value FROM json_each(?)) AND instr(data, ?) > 0").all(JSON.stringify(campaignIds), uid)) {
      const d = parseJson(r.data);
      let touched = false;
      if (d.ctrl === uid) { d.ctrl = null; touched = true; }
      if (Array.isArray(d.dues)) {
        d.dues = d.dues.map((x) => (x && x.userId === uid && x.status === 'pending' ? ((touched = true), { ...x, status: 'cancelled', answeredAt: t }) : x));
      }
      if (!touched) continue;
      ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(d), t, r.id);
      c.followers += 1;
    }
    c.names = scrubCopiedNames(ctx, uid, u.display_name, campaignIds);
    // la ligne du compte reste, vidée : les auteurs des contenus gardés deviennent « Ancien membre »
    ctx.db.prepare(`UPDATE users SET username = ?, display_name = ?, email = NULL, email_verified_at = NULL, pass_hash = '!supprime', is_admin = 0,
      lang = 'fr', prefs = '{}', disabled = 1, last_seen_at = NULL, deleted_at = ? WHERE id = ?`).run(formerUsername(ctx), FORMER_NAME.fr, t, uid);
    return c;
  })();
  // fichier et son empreinte de flou (3.0, « <id>.flou »)
  for (const id of files) for (const f of [id, `${id}.flou`]) { try { fs.unlinkSync(path.join(ctx.config.uploadsDir, f)); } catch { /* déjà absent */ } }
  revokeDisplays(ctx, uid);
  dropDeadInvites(ctx, campaignIds); // QR code d'une invitation qu'il avait émise : quitte l'écran de table
  ctx.hub?.dropUserEverywhere(uid);
  for (const cid of campaignIds) ctx.hub?.publish(cid, { kind: 'member', id: uid, action: 'deleted' });
  invalidateNames(ctx);
  noteFormer(ctx);
  return out;
}

const confirmText = (typed, username) => {
  if (!confirmMatches(typed, username)) throw bad('Recopie l’identifiant du compte pour confirmer la suppression.', 'confirm_mismatch');
};

/**
 * Le membre supprime son propre compte : { password, code? | credential?, confirmText }. L'identifiant recopié et les
 * empêchements sont vérifiés avant le mot de passe (aucun code de secours consommé pour rien).
 */
export async function deleteSelf(ctx, user, body = {}, lc = {}) {
  const u = liveUser(ctx, user.id);
  confirmText(body.confirmText, u.username);
  assertDeletable(ctx, u, { self: true });
  const factor = mfa.reauth(ctx, user, body, lc);
  const before = { targetName: u.display_name, targetUsername: u.username, actorName: u.display_name, actorUsername: u.username };
  const counts = await erase(ctx, u);
  logAdmin(ctx, u.id, 'user_deleted_self', { targetUserId: u.id, detail: { ...before, factor, counts } });
  return { ok: true };
}

/**
 * L'administrateur supprime le compte d'un autre : son propre mot de passe (et sa double authentification si elle est
 * active), l'identifiant du compte recopié. Journalisé.
 */
export async function deleteByAdmin(ctx, admin, userId, body = {}, lc = {}) {
  const u = liveUser(ctx, userId);
  if (u.id === admin.id) throw forbidden('Pour ton propre compte, passe par Réglages → Confidentialité et partage → Tes données.');
  confirmText(body.confirmText, u.username);
  assertDeletable(ctx, u, { self: false });
  const factor = mfa.reauth(ctx, admin, body, lc);
  const before = { targetName: u.display_name, targetUsername: u.username };
  const counts = await erase(ctx, u);
  logAdmin(ctx, admin.id, 'user_deleted', { targetUserId: u.id, detail: { ...before, factor, counts } });
  return { ok: true };
}

/** Ce qui empêcherait l'administrateur de supprimer un compte (formulaire de la fiche du compte). */
export function adminDeletionInfo(ctx, admin, userId) {
  const u = liveUser(ctx, userId);
  const info = deletionInfo(ctx, u);
  return { ...info, self: u.id === admin.id, adminMfa: mfa.reauthMethods(ctx, admin.id) };
}

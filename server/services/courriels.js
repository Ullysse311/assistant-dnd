// Courriels du membre (2.7, A6) : adresse vérifiée, préférences (résumé de la semaine, rappels), mot de passe oublié,
// invitation envoyée par le MJ, désinscription, courriel d'essai de l'administrateur.
// Règles :
//   - seule une adresse vérifiée (lien reçu à cette adresse, usage unique, haché, 48 h) reçoit des courriels ;
//     changer d'adresse redemande le mot de passe ; l'adresse n'est jamais montrée aux autres membres
//     (l'administrateur la voit dans l'administration) ;
//   - « Mot de passe oublié » répond toujours la même chose, que le compte existe ou non ; limites par adresse IP et
//     par compte ; le lien réutilise password_resets (même page #/reset/<jeton>), via = 'email', 60 minutes ;
//   - toute route qui envoie un courriel est limitée en fréquence (services/mail.js rateOk) ;
//   - aucun jeton, mot de passe ni contenu de courriel n'est écrit dans un journal.
import crypto from 'node:crypto';
import { newToken, sha256, now, addSeconds } from '../lib/ids.js';
import { AppError, bad, forbidden, notFound } from '../lib/errors.js';
import { verifyPassword } from '../lib/crypto.js';
import { logAdmin } from '../lib/audit.js';
import { validEmail } from '../lib/smtp.js';
import { parseJson } from '../db/index.js';
import { mailOn, queueMail, sendNow, rateOk } from './mail.js';
import { renderMail, whenText } from './mailtexts.js';
import { inviteIssuerOk } from './campaigns.js';
import { sortieCoupee } from '../lib/essai.js';

export const VERIFY_HOURS = 48;
export const RESET_MINUTES = 60;
const HOUR = 3600e3;
const tooMany = (msg) => new AppError(429, 'rate_limited', msg);

const userRow = (ctx, id) => ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(String(id || ''));
const prefsRow = (ctx, id) => ctx.db.prepare('SELECT digest, reminders, digest_sent_at FROM mail_prefs WHERE user_id = ?').get(id);
const sameAddress = (a, b) => !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const langOfRow = (u) => (u?.lang === 'en' ? 'en' : 'fr');

/** Adresse vérifiée d'un compte (ou null). */
export function verifiedEmail(ctx, userId) {
  const u = ctx.db.prepare('SELECT email, email_verified_at, disabled FROM users WHERE id = ?').get(userId);
  return u && !u.disabled && u.email && u.email_verified_at ? u.email : null;
}
/** Une notification push est-elle active pour ce compte (un appareil abonné, push non coupé dans ses réglages) ? */
export function pushActive(ctx, userId, kind = null) {
  const u = ctx.db.prepare('SELECT prefs FROM users WHERE id = ?').get(userId);
  const p = parseJson(u?.prefs);
  if (p.push === false || (kind && p.pushKinds?.[kind] === false)) return false;
  return !!(ctx.config.vapidPublic && ctx.config.vapidPrivate) && !!ctx.db.prepare('SELECT 1 FROM push_subscriptions WHERE user_id = ? LIMIT 1').get(userId);
}

// ------------------------------------------------------------ liens des courriels
const base = (ctx) => ctx.config.baseUrl;
export const prefsUrl = (ctx) => `${base(ctx)}/#/settings/notifications`;
const UNSUB = ['digest', 'reminders', 'notifs', 'all']; // 3.2 (UX8) : notifs = courriel des notifications
const unsubMac = (ctx, uid, what) => crypto.createHmac('sha256', String(ctx.config.secret)).update(`mail-unsub|${uid}|${what}`).digest('base64url').slice(0, 24);
/** Jeton de désinscription signé (sans date : un lien de désinscription ne périme pas). */
export function unsubToken(ctx, userId, what) { return `${userId}.${what}.${unsubMac(ctx, userId, what)}`; }
export const unsubUrl = (ctx, userId, what) => `${base(ctx)}/#/desinscription/${unsubToken(ctx, userId, what)}`;
function readUnsub(ctx, token) {
  const [uid, what, mac] = String(token || '').split('.');
  if (!uid || !UNSUB.includes(what) || !mac || uid.length > 40) return null;
  const want = unsubMac(ctx, uid, what);
  if (mac.length !== want.length || !crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(want))) return null;
  return userRow(ctx, uid) ? { uid, what } : null;
}
/** Pied de page et en-tête List-Unsubscribe d'un courriel adressé à un membre. */
export function memberFoot(ctx, userId, what = 'all') {
  const unsub = unsubUrl(ctx, userId, what);
  return { foot: { kind: 'member', prefsUrl: prefsUrl(ctx), unsubUrl: unsub }, headers: { 'List-Unsubscribe': `<${unsub}>`, 'Auto-Submitted': 'auto-generated' } };
}

// ------------------------------------------------------------ état et préférences
/** Ce que voit le membre dans son profil : adresse, vérifiée ou non, adresse en attente, préférences. */
export function mailInfo(ctx, userId) {
  const u = userRow(ctx, userId);
  if (!u) throw notFound('Utilisateur introuvable.');
  const pend = ctx.db.prepare('SELECT email, expires_at FROM email_verifications WHERE user_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1').get(u.id, now());
  const p = prefsRow(ctx, u.id) || {};
  const verified = !!(u.email && u.email_verified_at);
  return {
    email: u.email || null, verified, verifiedAt: u.email_verified_at || null,
    pending: pend ? { email: pend.email, expiresAt: pend.expires_at } : null,
    digest: verified && !!p.digest, reminders: verified && !!p.reminders,
    push: pushActive(ctx, u.id),
  };
}

/** Résumé de la semaine et rappels par courriel : seulement avec une adresse vérifiée. */
export function setPrefs(ctx, userId, input = {}) {
  const info = mailInfo(ctx, userId);
  const want = {
    digest: input.digest === undefined ? info.digest : !!input.digest,
    reminders: input.reminders === undefined ? info.reminders : !!input.reminders,
  };
  if ((want.digest || want.reminders) && !info.verified) throw bad('Vérifie d’abord ton adresse de courriel.', 'email_unverified');
  const t = now();
  const prev = prefsRow(ctx, userId);
  // premier résumé : le lundi qui suit (pas tout de suite pour une semaine passée sans abonnement)
  const sentAt = want.digest && !info.digest ? t : prev?.digest_sent_at || null;
  ctx.db.prepare(`INSERT INTO mail_prefs (user_id, digest, reminders, digest_sent_at, updated_at) VALUES (@id, @d, @r, @s, @t)
    ON CONFLICT(user_id) DO UPDATE SET digest = @d, reminders = @r, digest_sent_at = @s, updated_at = @t`).run({ id: userId, d: want.digest ? 1 : 0, r: want.reminders ? 1 : 0, s: sentAt, t });
  return mailInfo(ctx, userId);
}

// ------------------------------------------------------------ adresse et vérification
function sendVerification(ctx, u, email) {
  const token = newToken(24);
  const t = now();
  ctx.db.transaction(() => {
    ctx.db.prepare('DELETE FROM email_verifications WHERE user_id = ? AND used_at IS NULL').run(u.id);
    ctx.db.prepare('INSERT INTO email_verifications (token_hash, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(sha256(token), u.id, email, t, addSeconds(t, VERIFY_HOURS * 3600));
  })();
  const m = renderMail('verify', langOfRow(u), { name: u.display_name, url: `${base(ctx)}/#/courriel/${token}`, hours: VERIFY_HOURS }, { kind: 'asked', prefsUrl: prefsUrl(ctx) });
  queueMail(ctx, { to: email, ...m, headers: { 'Auto-Submitted': 'auto-generated' }, kind: 'verify' });
}
function limitSends(ctx, userId, ip) {
  if (!rateOk(ctx, `addr-user|${userId}`, 5, HOUR) || !rateOk(ctx, `addr-ip|${ip || 'local'}`, 20, HOUR)) throw tooMany('Trop de courriels demandés : réessaie dans une heure.');
}

/**
 * Nouvelle adresse (ou première) : mot de passe redemandé, lien de vérification envoyé à cette adresse. L'adresse du
 * compte ne change qu'à l'ouverture du lien (jusque-là, l'ancienne adresse vérifiée continue de servir).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} userId
 * @param {{ email?: string, password?: string }} [options]
 * @param {{ ip?: string }} [more]
 */
export function requestAddress(ctx, userId, { email, password } = {}, { ip } = {}) {
  const u = userRow(ctx, userId);
  if (!u) throw notFound('Utilisateur introuvable.');
  const addr = String(email ?? '').trim();
  if (!validEmail(addr)) throw bad('Adresse de courriel invalide.', 'bad_email');
  if (!verifyPassword(String(password ?? ''), u.pass_hash)) throw bad('Mot de passe actuel incorrect.', 'bad_password');
  if (sameAddress(addr, u.email) && u.email_verified_at) {
    ctx.db.prepare('DELETE FROM email_verifications WHERE user_id = ? AND used_at IS NULL').run(u.id);
    return mailInfo(ctx, u.id);
  }
  limitSends(ctx, u.id, ip);
  sendVerification(ctx, u, addr);
  return mailInfo(ctx, u.id);
}
/**
 * Renvoie le lien de vérification de l'adresse en attente (nouveau jeton, l'ancien ne sert plus).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} userId
 * @param {{ ip?: string }} [options]
 */
export function resendVerification(ctx, userId, { ip } = {}) {
  const u = userRow(ctx, userId);
  const pend = ctx.db.prepare('SELECT email FROM email_verifications WHERE user_id = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1').get(userId);
  // adresse saisie avant la 2.7 (jamais vérifiée) : on la vérifie
  const email = pend?.email || (u?.email && !u.email_verified_at ? u.email : null);
  if (!u || !email) throw bad('Aucune adresse à vérifier.');
  limitSends(ctx, u.id, ip);
  sendVerification(ctx, u, email);
  return mailInfo(ctx, u.id);
}
/** Retire l'adresse : plus aucun courriel (préférences coupées, lien en attente annulé). */
export function removeAddress(ctx, userId) {
  ctx.db.transaction(() => {
    ctx.db.prepare('UPDATE users SET email = NULL, email_verified_at = NULL WHERE id = ?').run(userId);
    ctx.db.prepare('DELETE FROM email_verifications WHERE user_id = ? AND used_at IS NULL').run(userId);
    ctx.db.prepare('UPDATE mail_prefs SET digest = 0, reminders = 0, updated_at = ? WHERE user_id = ?').run(now(), userId);
  })();
  return mailInfo(ctx, userId);
}
/** Ouvre un lien de vérification : l'adresse devient celle du compte, vérifiée. Usage unique. */
export function verifyAddress(ctx, token) {
  const r = ctx.db.prepare('SELECT v.*, u.disabled, u.username, u.display_name FROM email_verifications v JOIN users u ON u.id = v.user_id WHERE v.token_hash = ?').get(sha256(String(token || '')));
  if (!r || r.used_at || r.expires_at < now() || r.disabled) throw notFound('Lien de vérification invalide ou expiré.');
  ctx.db.transaction(() => {
    const claimed = ctx.db.prepare('UPDATE email_verifications SET used_at = ? WHERE token_hash = ? AND used_at IS NULL').run(now(), r.token_hash).changes;
    if (!claimed) throw notFound('Lien de vérification invalide ou expiré.');
    ctx.db.prepare('UPDATE users SET email = ?, email_verified_at = ? WHERE id = ?').run(r.email, now(), r.user_id);
    ctx.db.prepare('DELETE FROM email_verifications WHERE user_id = ? AND used_at IS NULL').run(r.user_id);
  })();
  return { ok: true, email: r.email, username: r.username, displayName: r.display_name };
}

// ------------------------------------------------------------ mot de passe oublié
/**
 * Demande d'un lien par identifiant ou par adresse vérifiée. Rend toujours { ok: true } (le compte existe ou non,
 * son adresse est vérifiée ou non) ; seule la limite par adresse IP répond autrement (429), pour tout le monde.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} login
 * @param {{ ip?: string }} [options]
 */
export function forgotPassword(ctx, login, { ip } = {}) {
  if (!rateOk(ctx, `forgot-ip|${ip || 'local'}`, 5, 15 * 60e3)) throw tooMany('Trop de demandes. Réessaie dans quelques minutes.');
  const q = String(login ?? '').trim().slice(0, 200);
  if (!q) throw bad('Écris ton identifiant ou ton adresse de courriel.');
  const rows = q.includes('@')
    ? ctx.db.prepare('SELECT * FROM users WHERE lower(email) = lower(?) AND email_verified_at IS NOT NULL AND disabled = 0 LIMIT 5').all(q)
    : ctx.db.prepare('SELECT * FROM users WHERE username = ? AND email IS NOT NULL AND email_verified_at IS NOT NULL AND disabled = 0').all(q);
  for (const u of rows) {
    // au plus 3 liens par heure et par compte : au-delà, rien n'est envoyé (et la réponse ne change pas)
    if (!rateOk(ctx, `forgot-user|${u.id}`, 3, HOUR)) continue;
    const token = newToken(24);
    const t = now();
    ctx.db.transaction(() => {
      // un nouveau lien demandé par courriel remplace le précédent demandé par courriel, jamais celui d'un administrateur
      ctx.db.prepare("DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL AND via = 'email'").run(u.id);
      ctx.db.prepare("INSERT INTO password_resets (token_hash, user_id, created_by, created_at, expires_at, via) VALUES (?, ?, NULL, ?, ?, 'email')").run(sha256(token), u.id, t, addSeconds(t, RESET_MINUTES * 60));
    })();
    const { foot, headers } = memberFoot(ctx, u.id);
    const m = renderMail('reset', langOfRow(u), { name: u.display_name, username: u.username, url: `${base(ctx)}/#/reset/${token}`, minutes: RESET_MINUTES }, { ...foot, kind: 'asked' });
    queueMail(ctx, { to: u.email, ...m, headers, kind: 'reset' });
    logAdmin(ctx, u.id, 'user_reset_requested', { targetUserId: u.id, detail: { targetName: u.display_name, targetUsername: u.username } });
  }
  return { ok: true };
}

// ------------------------------------------------------------ invitation par courriel
/**
 * Le MJ envoie un lien d'invitation qu'il vient de créer (il a le jeton) à une adresse. L'adresse n'est pas gardée.
 * Limites : 30 envois par jour et par MJ, 3 par jour vers une même adresse.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {{ token?: string, email?: string, message?: string }} [options]
 */
export function sendInvite(ctx, actor, { token, email, message } = {}) {
  if (!actor.user.isAdmin && !actor.isGm) throw forbidden('Seul le MJ ou l’administrateur invite dans cette campagne.');
  const i = ctx.db.prepare('SELECT * FROM invites WHERE token_hash = ? AND campaign_id = ?').get(sha256(String(token || '')), actor.campaignId);
  if (!i || i.used_at || i.expires_at < now() || !inviteIssuerOk(ctx, i)) throw notFound('Invitation invalide ou expirée.');
  const to = String(email ?? '').trim();
  if (!validEmail(to)) throw bad('Adresse de courriel invalide.', 'bad_email');
  const note = String(message ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  // environnement d'essai : refus clair (comme le courriel d'essai et Slack), pas « réessaie plus tard » (503) (Forge QA4)
  if (sortieCoupee(ctx, 'courriel')) throw new AppError(409, 'essai', 'Environnement d’essai : aucun courriel n’est envoyé.');
  if (!rateOk(ctx, `invite-user|${actor.userId}`, 30, 24 * HOUR) || !rateOk(ctx, `invite-to|${to.toLowerCase()}`, 3, 24 * HOUR)) throw tooMany('Trop d’invitations envoyées : réessaie demain.');
  const c = ctx.db.prepare('SELECT name, settings FROM campaigns WHERE id = ?').get(actor.campaignId);
  const settings = parseJson(c?.settings);
  const lang = settings.lang === 'en' ? 'en' : settings.lang === 'fr' ? 'fr' : langOfRow(actor.user);
  const tz = typeof settings.timezone === 'string' ? settings.timezone : 'Europe/Paris';
  let until;
  try { until = whenText(i.expires_at, lang, tz); } catch { until = i.expires_at; }
  const m = renderMail('invite', lang, { by: actor.user.displayName || actor.user.username, campaign: c?.name || '', role: i.role, url: `${base(ctx)}/#/invite/${token}`, until, message: note }, { kind: 'invite' });
  if (!queueMail(ctx, { to, ...m, headers: { 'Auto-Submitted': 'auto-generated' }, kind: 'invite' })) throw new AppError(503, 'mail_unavailable', 'Envoi impossible pour le moment : réessaie plus tard.');
  return { ok: true, to };
}

// ------------------------------------------------------------ désinscription
/** Ce que coupe un lien de désinscription (page publique, avant de confirmer). */
export function peekUnsubscribe(ctx, token) {
  const r = readUnsub(ctx, token);
  if (!r) throw notFound('Lien de désinscription invalide.');
  return { what: r.what };
}
/** Coupe le résumé, les rappels, le courriel des notifications, ou tout (sans connexion : le lien signé suffit). */
export function unsubscribe(ctx, token) {
  const r = readUnsub(ctx, token);
  if (!r) throw notFound('Lien de désinscription invalide.');
  const p = prefsRow(ctx, r.uid);
  if (p && r.what !== 'notifs') {
    const digest = r.what === 'reminders' ? p.digest : 0;
    const reminders = r.what === 'digest' ? p.reminders : 0;
    ctx.db.prepare('UPDATE mail_prefs SET digest = ?, reminders = ?, updated_at = ? WHERE user_id = ?').run(digest, reminders, now(), r.uid);
  }
  // 3.2 (UX8) : les sujets réglés « par courriel » reviennent « dans l'appli » (rien n'est coupé en plus)
  if (r.what === 'notifs' || r.what === 'all') {
    const u = userRow(ctx, r.uid);
    const prefs = parseJson(u?.prefs);
    if (prefs.notifTopics && Object.values(prefs.notifTopics).includes('mail')) {
      prefs.notifTopics = Object.fromEntries(Object.entries(prefs.notifTopics).filter(([, v]) => v !== 'mail'));
      ctx.db.prepare('UPDATE users SET prefs = ? WHERE id = ?').run(JSON.stringify(prefs), r.uid);
    }
  }
  return { ok: true, what: r.what };
}

// ------------------------------------------------------------ courriel d'essai (administration)
/** Courriel d'essai envoyé à l'administrateur lui-même (adresse vérifiée, sinon celle qu'il est en train de vérifier). */
export async function sendTest(ctx, admin, lang) {
  if (!mailOn(ctx)) throw notFound('Route inconnue.');
  const u = userRow(ctx, admin.id);
  const pend = ctx.db.prepare('SELECT email FROM email_verifications WHERE user_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1').get(admin.id, now());
  const to = u?.email && u.email_verified_at ? u.email : pend?.email || null;
  if (!to) throw bad('Ajoute d’abord ton adresse de courriel dans Réglages → Profil.', 'email_missing');
  if (!rateOk(ctx, `mail-test|${admin.id}`, 5, 10 * 60e3)) throw tooMany('Trop de courriels d’essai : réessaie dans quelques minutes.');
  const l = lang === 'en' ? 'en' : langOfRow(u);
  const m = renderMail('test', l, { name: u.display_name, base: base(ctx), at: whenText(now(), l) }, { kind: 'asked', prefsUrl: prefsUrl(ctx) });
  try {
    const r = await sendNow(ctx, { to, ...m, headers: { 'Auto-Submitted': 'auto-generated' }, kind: 'test' });
    logAdmin(ctx, admin.id, 'mail_test', { targetUserId: admin.id, detail: { ok: true } });
    return { ok: true, to, reply: r.reply };
  } catch (e) {
    logAdmin(ctx, admin.id, 'mail_test', { targetUserId: admin.id, detail: { ok: false } });
    throw e;
  }
}

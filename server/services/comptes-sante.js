// Santé des comptes (3.2, lot 8, AD6) : Réglages → Administration → Surveillance → Santé des comptes.
//  - Comptes à regarder : inactifs (pas vus depuis INACTIF_JOURS, ni sur le site ni par le connecteur), sans double
//    authentification (ni appli ni clé d'accès), sans adresse vérifiée, avec des sessions anciennes (ouvertes depuis
//    plus de SESSION_JOURS). Comptes supprimés, bloqués et compte de la sonde (QA11) à part : ils ne sont pas listés.
//  - Gestes groupés, toujours confirmés (confirm: true exigé par le serveur) et journalisés : déconnexion (sessions,
//    jetons du connecteur, flux temps réel : services/admin.js signOutEverywhere, une ligne au journal par compte) et
//    rappel par courriel (seulement si les courriels sont réglés, et seulement aux adresses vérifiées ; le texte dit au
//    membre quoi faire : activer la double authentification, vérifier son adresse, revenir). Rien d'autre ne change.
import { signOutEverywhere } from './admin.js';
import { mailOn, queueMail } from './mail.js';
import { logAdmin } from '../lib/audit.js';
import { AppError } from '../lib/errors.js';
import { lireEtat } from '../lib/taches.js';

export const INACTIF_JOURS = 90;
export const SESSION_JOURS = 30;
export const MAX_GESTE = 200;
const horloge = (ctx) => (typeof ctx?.horloge === 'function' ? Number(ctx.horloge()) : Date.now());

/** Identifiant du compte de la sonde (QA11), écarté des listes. @param {any} ctx */
const compteSonde = (ctx) => { try { return lireEtat(ctx, 'sonde', 'compte')?.userId || null; } catch { return null; } };

/**
 * Drapeaux d'un compte (logique pure) : inactive, no2fa, unverified, oldSessions.
 * @param {{ lastSeenAt?: string|null, claudeAt?: string|null, createdAt?: string, mfa?: boolean, emailVerified?: boolean, oldSessions?: number }} u
 * @param {number} nowMs
 */
export function drapeaux(u, nowMs, { inactifJours = INACTIF_JOURS } = {}) {
  const vu = [u.lastSeenAt, u.claudeAt].filter(Boolean).sort().at(-1) || null;
  const out = [];
  if (!vu ? Date.parse(u.createdAt || '') < nowMs - inactifJours * 86400e3 : Date.parse(vu) < nowMs - inactifJours * 86400e3) out.push('inactive');
  if (!u.mfa) out.push('no2fa');
  if (!u.emailVerified) out.push('unverified');
  if ((u.oldSessions || 0) > 0) out.push('oldSessions');
  return out;
}

/**
 * Comptes et leurs drapeaux, avec les totaux. Aucune donnée de jeu : identité, dates, état de sécurité.
 * @param {any} ctx
 */
export function santeComptes(ctx) {
  const t = horloge(ctx);
  const vieilles = new Date(t - SESSION_JOURS * 86400e3).toISOString();
  const sonde = compteSonde(ctx);
  const rows = ctx.db.prepare(`SELECT u.id, u.username, u.display_name AS displayName, u.is_admin AS isAdmin, u.created_at AS createdAt, u.last_seen_at AS lastSeenAt,
      u.email IS NOT NULL AND u.email <> '' AS hasEmail, u.email_verified_at IS NOT NULL AS emailVerified,
      (SELECT MAX(COALESCE(k.last_used_at, k.created_at)) FROM oauth_tokens k WHERE k.user_id = u.id) AS claudeAt,
      (EXISTS (SELECT 1 FROM user_totp x WHERE x.user_id = u.id AND x.enabled_at IS NOT NULL) OR EXISTS (SELECT 1 FROM user_passkeys k WHERE k.user_id = u.id)) AS mfa,
      (SELECT COUNT(*) FROM auth_sessions s WHERE s.user_id = u.id) AS sessions,
      (SELECT COUNT(*) FROM auth_sessions s WHERE s.user_id = u.id AND s.created_at < @vieilles) AS oldSessions
    FROM users u WHERE u.deleted_at IS NULL AND u.disabled = 0 ORDER BY u.display_name COLLATE NOCASE`).all({ vieilles });
  const items = rows.filter((r) => r.id !== sonde).map((r) => {
    const u = { ...r, isAdmin: !!r.isAdmin, hasEmail: !!r.hasEmail, emailVerified: !!r.emailVerified, mfa: !!r.mfa };
    return { ...u, flags: drapeaux(u, t) };
  });
  const count = (f) => items.filter((u) => u.flags.includes(f)).length;
  return {
    at: new Date(t).toISOString(), inactiveDays: INACTIF_JOURS, sessionDays: SESSION_JOURS, mail: mailOn(ctx),
    counts: { total: items.length, inactive: count('inactive'), no2fa: count('no2fa'), unverified: count('unverified'), oldSessions: count('oldSessions') },
    items,
  };
}

/** Texte du rappel par courriel, dans la langue du membre (logique pure). @param {string[]} flags @param {string} lang @param {string} url */
export function texteRappel(flags, lang, url, name = '') {
  const en = lang === 'en';
  const l = [];
  if (flags.includes('no2fa')) l.push(en ? '- Turn on two-step sign-in (Settings → Sign-in and security): an app code or a passkey protects your account even if your password leaks.' : '- Active la double authentification (Réglages → Connexion et sécurité) : un code d’appli ou une clé d’accès protège ton compte même si ton mot de passe fuit.');
  if (flags.includes('oldSessions')) l.push(en ? '- Check the devices still signed in to your account (Settings → Sign-in and security) and sign out the ones you no longer use.' : '- Regarde les appareils encore connectés à ton compte (Réglages → Connexion et sécurité) et déconnecte ceux dont tu ne te sers plus.');
  if (flags.includes('inactive')) l.push(en ? '- Your group is still here: come back and see what is new, or tell the administrator if you no longer need the account.' : '- Ton groupe est toujours là : reviens voir les nouveautés, ou dis à l’administrateur si tu n’as plus besoin du compte.');
  if (!l.length) l.push(en ? '- Nothing urgent: a quick look at your security settings is enough.' : '- Rien d’urgent : un coup d’œil à tes réglages de sécurité suffit.');
  const hi = en ? `Hello${name ? ` ${name}` : ''},` : `Bonjour${name ? ` ${name}` : ''},`;
  const intro = en ? 'The administrator of your Grimoire de la Guilde asks you to take a minute for your account:' : 'L’administrateur de ton Grimoire de la Guilde te demande de prendre une minute pour ton compte :';
  return {
    subject: en ? 'Grimoire de la Guilde: a minute for your account' : 'Grimoire de la Guilde : une minute pour ton compte',
    text: [hi, '', intro, '', ...l, '', url].join('\n'),
  };
}

/**
 * Geste groupé sur des comptes : { action: 'signout' | 'remind', ids: [...], confirm: true }. Rend { action, done, skipped }.
 * @param {any} ctx @param {any} admin @param {{ action?: unknown, ids?: unknown, confirm?: unknown }} body @param {{ currentHash?: string|null }} [o]
 */
export function gesteGroupe(ctx, admin, { action, ids, confirm } = {}, { currentHash = null } = {}) {
  if (confirm !== true) throw new AppError(400, 'confirm_required', 'Confirmation requise.');
  if (action !== 'signout' && action !== 'remind') throw new AppError(400, 'bad_request', 'Geste inconnu : déconnexion ou rappel.');
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_GESTE || ids.some((x) => typeof x !== 'string' || x.length > 40)) throw new AppError(400, 'bad_request', 'Liste de comptes invalide (200 au plus).');
  const sante = new Map(santeComptes(ctx).items.map((u) => [u.id, u]));
  const cibles = [...new Set(ids)].map((id) => sante.get(id)).filter(Boolean);
  if (action === 'signout') {
    let done = 0;
    for (const u of cibles) { signOutEverywhere(ctx, admin, u.id, { currentHash }); done++; }
    return { action, done, skipped: ids.length - done };
  }
  if (!mailOn(ctx)) throw new AppError(409, 'mail_off', 'Les courriels ne sont pas réglés sur ce serveur : aucun rappel ne peut partir.');
  let done = 0;
  for (const u of cibles) {
    if (!u.emailVerified) continue;
    const row = ctx.db.prepare('SELECT email, lang FROM users WHERE id = ?').get(u.id);
    const m = texteRappel(u.flags, row?.lang, ctx.config.baseUrl, u.displayName);
    if (queueMail(ctx, { to: row?.email, subject: m.subject, text: m.text, kind: 'rappel-compte' })) done++;
  }
  logAdmin(ctx, admin?.id || null, 'accounts_reminded', { detail: { n: done, asked: ids.length } });
  return { action, done, skipped: ids.length - done };
}

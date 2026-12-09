// Double authentification et clés d'accès (2.7, A4).
//
// - Appli d'authentification (TOTP, lib/totp.js) : secret chiffré avec la clé du serveur (lib/crypto.js), activation en
//   deux temps (mot de passe → QR code → premier code), dernier pas utilisé gardé (un code ne sert qu'une fois).
// - Codes de secours : 10, à usage unique, montrés une seule fois, hachés (HMAC-SHA256 avec la clé du serveur),
//   comparés en temps constant.
// - Clés d'accès (WebAuthn, lib/webauthn.js) : plusieurs par compte, nommées ; elles servent de second facteur après le
//   mot de passe, ou seules (« Se connecter avec une clé d'accès » : clé résidente + vérification de l'utilisateur, ce
//   qui vaut double authentification).
// - Connexion en deux temps : un mot de passe juste sur un compte protégé donne une ÉTAPE (jeton court, en mémoire, sans
//   session) ; la session ne s'ouvre qu'avec un code, un code de secours ou une clé d'accès. Même chose sur la page
//   /authorize du connecteur Claude et après un lien de réinitialisation du mot de passe.
// - Obligation (réglage de l'administrateur) : pour les administrateurs, pour les MJ. Un compte concerné sans double
//   authentification ne peut que l'activer (ou se déconnecter) : `gate`, appelé par requireUser (lib/auth.js).
// - Limites : compteur d'échecs par adresse partagé avec la connexion (routes), délai par couple (compte, adresse) et, pour
//   les appareils inconnus, par compte (codes devinés par quelqu'un qui connaît le mot de passe) ; 5 essais par étape.
// Jamais de code, de secret, de mot de passe ni de jeton dans le journal.
import crypto from 'node:crypto';
import { newId, newToken, sha256, now } from '../lib/ids.js';
import { AppError, bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { encrypt, decrypt, verifyPassword } from '../lib/crypto.js';
import { publicUser } from '../lib/auth.js';
import { logAdmin } from '../lib/audit.js';
import { str } from '../lib/validate.js';
import { loginGate, noteLoginFailure, noteLoginSuccess } from '../lib/login-limit.js';
import * as T from '../lib/totp.js';
import * as W from '../lib/webauthn.js';
import { notifyUser } from './notifications.js';
import { prep } from '../db/index.js';

export const ISSUER = 'Grimoire de la Guilde';
export const STEP_TTL = 300; // s : étape « code demandé » après le mot de passe
export const CHALLENGE_TTL = 300; // s : cérémonie WebAuthn
export const STEP_TRIES = 5;
export const BACKUP_COUNT = 10;
export const MAX_PASSKEYS = 20;
const PENDING_TTL = 30 * 60; // s : activation commencée (QR code affiché) et pas encore confirmée
const MAX_MEM = 5000;
const BACKUP_ALPHA = 'abcdefghjkmnpqrstuvwxyz23456789'; // sans i, l, o, 0, 1 (faciles à confondre)
const ACCOUNT_FREE = 10, ACCOUNT_WINDOW_MS = 3600_000, ACCOUNT_MAX_DELAY_S = 900;
const KEYS = { admins: 'mfa.require.admins', gms: 'mfa.require.gms' };
const TRANSPORTS = ['usb', 'nfc', 'ble', 'internal', 'hybrid', 'smart-card'];

// ------------------------------------------------------------ mémoire (un seul processus serveur)
function mem(ctx) {
  if (!ctx.mfaMem) ctx.mfaMem = { steps: new Map(), challenges: new Map(), fails: new Map() };
  return ctx.mfaMem;
}
/** Ajoute une entrée datée ; à saturation, les entrées échues puis les plus anciennes partent. */
function put(map, key, value) {
  const t = Date.now();
  if (map.size >= 100) for (const [k, v] of map) if (v.exp < t) map.delete(k);
  while (map.size >= MAX_MEM) map.delete(map.keys().next().value);
  map.set(key, value);
}

// ------------------------------------------------------------ site (relying party) des clés d'accès
/**
 * Identifiant du site et origines acceptées, tirés de l'adresse publique (BASE_URL). Les navigateurs n'acceptent les
 * clés d'accès qu'en HTTPS (ou sur la machine elle-même) et jamais sur une adresse IP : en local (localhost, 127.x,
 * [::1]) le site est « localhost » ; une adresse IP publique ou du HTTP simple : clés d'accès indisponibles (null).
 */
export function relyingParty(ctx) {
  let u;
  try { u = new URL(ctx.config.baseUrl); } catch { return null; }
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host === '::1' || /^127\.\d+\.\d+\.\d+$/.test(host)) {
    const port = u.port ? `:${u.port}` : '';
    return { id: 'localhost', name: ISSUER, origins: [...new Set([u.origin, `${u.protocol}//localhost${port}`])] };
  }
  if (/^[\d.]+$/.test(host) || host.includes(':') || u.protocol !== 'https:') return null;
  return { id: host, name: ISSUER, origins: [u.origin] };
}
function needRp(ctx) {
  const rp = relyingParty(ctx);
  if (!rp) throw bad('Clés d’accès indisponibles sur ce serveur : il faut une adresse en HTTPS avec un nom de domaine.', 'passkeys_unavailable');
  return rp;
}

// ------------------------------------------------------------ obligation (réglage de l'administrateur)
/** { admins, gms } : double authentification obligatoire pour les administrateurs, pour les MJ. Toujours relu (la ligne de commande peut l'avoir changé). */
export function policy(ctx) {
  const rows = prep(ctx.db, 'SELECT key, value FROM auth_policy WHERE key IN (?, ?)').all(KEYS.admins, KEYS.gms);
  const v = new Map(rows.map((r) => [r.key, r.value === '1']));
  return { admins: !!v.get(KEYS.admins), gms: !!v.get(KEYS.gms) };
}
/**
 * Change l'obligation (administrateur, ou ligne de commande avec admin = null) ; journalisé s'il y a un changement.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {{ admins?: boolean, gms?: boolean }} [options]
 */
export function setPolicy(ctx, admin, { admins, gms } = {}) {
  const before = policy(ctx);
  const next = { admins: admins === undefined ? before.admins : !!admins, gms: gms === undefined ? before.gms : !!gms };
  const t = now();
  const up = ctx.db.prepare(`INSERT INTO auth_policy (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`);
  ctx.db.transaction(() => { for (const k of ['admins', 'gms']) up.run(KEYS[k], next[k] ? '1' : '0', admin?.id || null, t); })();
  if (before.admins !== next.admins || before.gms !== next.gms) logAdmin(ctx, admin?.id || null, 'mfa_policy', { detail: { admins: next.admins, gms: next.gms } });
  return next;
}
const isGm = (ctx, uid) => !!ctx.db.prepare("SELECT 1 FROM memberships WHERE user_id = ? AND role = 'gm' LIMIT 1").get(uid);
/** Ce compte est-il tenu d'avoir la double authentification ? (user : compte public ou ligne de la base) */
export function requiredFor(ctx, user, p = policy(ctx)) {
  const admin = user.isAdmin ?? !!user.is_admin;
  return !!((p.admins && admin) || (p.gms && isGm(ctx, user.id)));
}

// ------------------------------------------------------------ état d'un compte
function factors(ctx, userId) {
  const r = ctx.db.prepare(`SELECT (SELECT enabled_at FROM user_totp WHERE user_id = @u) AS totpAt,
      (SELECT COUNT(*) FROM user_passkeys WHERE user_id = @u) AS passkeys,
      (SELECT COUNT(*) FROM user_backup_codes WHERE user_id = @u AND used_at IS NULL) AS backupLeft`).get({ u: userId });
  return { totp: !!r.totpAt, totpSince: r.totpAt || null, passkeys: r.passkeys, backupLeft: r.backupLeft };
}
const active = (f) => f.totp || f.passkeys > 0;
/** Résumé joint au compte (GET /api/me, connexion) : le client en déduit l'écran d'activation obligatoire. */
export function summary(ctx, user) {
  const f = factors(ctx, user.id);
  const required = requiredFor(ctx, user);
  return { enabled: active(f), totp: f.totp, passkeys: f.passkeys, backupLeft: f.backupLeft, required, mustEnroll: required && !active(f) };
}
export const withMfa = (ctx, user) => (user ? { ...user, mfa: summary(ctx, user) } : user);
/** Compte tenu d'activer la double authentification et qui ne l'a pas encore fait (réglage d'abord : une requête sans obligation). */
export function mustEnroll(ctx, user) {
  const p = policy(ctx);
  if (!p.admins && !p.gms) return false;
  return requiredFor(ctx, user, p) && !active(factors(ctx, user.id));
}

/** Réglages → Connexion et sécurité : tout l'état du compte (aucun secret). */
export function status(ctx, user) {
  const f = factors(ctx, user.id);
  const required = requiredFor(ctx, user);
  const pending = ctx.db.prepare('SELECT created_at FROM user_totp WHERE user_id = ? AND enabled_at IS NULL').get(user.id);
  const passkeys = ctx.db.prepare('SELECT id, name, created_at AS createdAt, last_used_at AS lastUsedAt, backed_up AS backedUp FROM user_passkeys WHERE user_id = ? ORDER BY created_at')
    .all(user.id).map((k) => ({ ...k, backedUp: !!k.backedUp }));
  return {
    enabled: active(f), required, mustEnroll: required && !active(f), policy: policy(ctx),
    totp: { enabled: f.totp, since: f.totpSince, pending: !!pending && Date.now() - Date.parse(pending.created_at) < PENDING_TTL * 1000 },
    backupLeft: f.backupLeft, passkeys, passkeysAvailable: !!relyingParty(ctx), rpId: relyingParty(ctx)?.id || null, limits: { passkeys: MAX_PASSKEYS, backupCodes: BACKUP_COUNT },
  };
}

// ------------------------------------------------------------ obligation appliquée à chaque requête (lib/auth.js requireUser)
/** Ce qu'un compte tenu d'activer la double authentification peut encore faire : se voir, l'activer, changer son mot de passe, gérer ses appareils. */
const OPEN = [/^GET \/api\/me$/, /^PATCH \/api\/me$/, /^[A-Z]+ \/api\/me\/2fa(?:\/|$)/, /^POST \/api\/me\/password$/, /^(?:GET|DELETE) \/api\/me\/sessions(?:\/|$)/, /^POST \/api\/client-errors$/];
export function gate(ctx, req, user) {
  const p = policy(ctx);
  if (!p.admins && !p.gms) return null;
  const where = `${req.method} ${req.baseUrl || ''}${req.path}`;
  if (OPEN.some((re) => re.test(where))) return null;
  if (!requiredFor(ctx, user, p) || active(factors(ctx, user.id))) return null;
  return new AppError(403, 'mfa_required', 'La double authentification est obligatoire pour ton compte : active-la pour continuer.');
}

// ------------------------------------------------------------ limites des essais de code et de mot de passe
const gateKey = (uid) => `mfa:${sha256(uid).slice(0, 32)}`;
const tooMany = (retryAfter) => new AppError(429, 'rate_limited', 'Trop d’essais. Réessaie dans quelques minutes.', { retryAfter });
/** Avant de vérifier un code : délai par couple (compte, adresse), puis, pour un appareil inconnu, par compte. */
function codeGate(ctx, userId, lc = {}) {
  const g = loginGate(ctx, gateKey(userId), { ip: lc.ip, known: true });
  if (!g.ok) throw tooMany(g.retryAfter);
  if (lc.device?.has?.(userId)) return;
  const e = mem(ctx).fails.get(userId);
  if (!e) return;
  const t = Date.now();
  e.list = e.list.filter((x) => t - x < ACCOUNT_WINDOW_MS);
  if (e.list.length < ACCOUNT_FREE) return;
  const wait = Math.min(ACCOUNT_MAX_DELAY_S, 2 ** (e.list.length - ACCOUNT_FREE)) * 1000;
  const since = t - e.list.at(-1);
  if (since < wait) throw tooMany(Math.ceil((wait - since) / 1000));
}
function noteFail(ctx, userId, lc = {}) {
  noteLoginFailure(ctx, gateKey(userId), { ip: lc.ip });
  const fails = mem(ctx).fails;
  const e = fails.get(userId) || { list: [], exp: 0 };
  e.list.push(Date.now()); e.list = e.list.slice(-64); e.exp = Date.now() + ACCOUNT_WINDOW_MS;
  put(fails, userId, e);
}
function noteOk(ctx, userId, lc = {}) {
  noteLoginSuccess(ctx, gateKey(userId), { ip: lc.ip });
  mem(ctx).fails.delete(userId);
}
function userRow(ctx, id) {
  const u = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(String(id || ''));
  if (!u) throw notFound('Utilisateur introuvable.');
  return u;
}
/** Mot de passe redemandé avant tout changement de la double authentification (session volée : rien ne change). */
function checkPassword(ctx, userId, password, lc = {}) {
  const row = userRow(ctx, userId);
  const g = loginGate(ctx, gateKey(userId), { ip: lc.ip, known: true });
  if (!g.ok) throw tooMany(g.retryAfter);
  if (!verifyPassword(String(password ?? ''), row.pass_hash)) {
    noteLoginFailure(ctx, gateKey(userId), { ip: lc.ip });
    throw new AppError(403, 'bad_password', 'Mot de passe incorrect.');
  }
  return row;
}

// ------------------------------------------------------------ codes : appli (TOTP) et codes de secours
const secretOf = (ctx, row) => T.base32Decode(decrypt(ctx.config.secret, row.enc_secret));
function useTotp(ctx, userId, code) {
  const row = ctx.db.prepare('SELECT enc_secret, last_step FROM user_totp WHERE user_id = ? AND enabled_at IS NOT NULL').get(userId);
  if (!row) return false;
  const s = T.verifyTotp(secretOf(ctx, row), code, { lastStep: row.last_step });
  if (s == null) return false;
  // atomique : deux requêtes simultanées avec le même code, une seule passe
  return ctx.db.prepare('UPDATE user_totp SET last_step = ? WHERE user_id = ? AND (last_step IS NULL OR last_step < ?)').run(s, userId, s).changes === 1;
}
const normBackup = (c) => String(c ?? '').toLowerCase().replace(/[\s-]/g, '');
const hashBackup = (ctx, uid, c) => crypto.createHmac('sha256', String(ctx.config.secret)).update(`gdg-backup|${uid}|${c}`).digest('hex');
function useBackup(ctx, userId, code) {
  const c = normBackup(code);
  if (!/^[a-z0-9]{10}$/.test(c)) return false;
  const h = Buffer.from(hashBackup(ctx, userId, c));
  let match = null;
  for (const r of ctx.db.prepare('SELECT code_hash FROM user_backup_codes WHERE user_id = ? AND used_at IS NULL').all(userId)) {
    const x = Buffer.from(r.code_hash);
    if (x.length === h.length && crypto.timingSafeEqual(x, h) && !match) match = r.code_hash; // pas d'arrêt au premier
  }
  if (!match) return false;
  return ctx.db.prepare('UPDATE user_backup_codes SET used_at = ? WHERE user_id = ? AND code_hash = ? AND used_at IS NULL').run(now(), userId, match).changes === 1;
}
/** Code saisi : six chiffres → appli ; sinon → code de secours. Renvoie 'totp', 'backup' ou null. */
function checkCode(ctx, userId, code) {
  if (T.normalizeCode(code)) return useTotp(ctx, userId, code) ? 'totp' : null;
  return useBackup(ctx, userId, code) ? 'backup' : null;
}
function newBackupCodes(ctx, userId) {
  const codes = Array.from({ length: BACKUP_COUNT }, () => Array.from({ length: 10 }, () => BACKUP_ALPHA[crypto.randomInt(BACKUP_ALPHA.length)]).join(''));
  const t = now();
  ctx.db.transaction(() => {
    ctx.db.prepare('DELETE FROM user_backup_codes WHERE user_id = ?').run(userId);
    const ins = ctx.db.prepare('INSERT INTO user_backup_codes (user_id, code_hash, created_at) VALUES (?, ?, ?)');
    for (const c of codes) ins.run(userId, hashBackup(ctx, userId, c), t);
  })();
  return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
}

/**
 * Activer l'appli, 1er temps : mot de passe → nouveau secret (pas encore actif), montré en QR code et en texte.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {{ password?: string }} [options]
 */
export function startTotp(ctx, user, { password } = {}, lc = {}) {
  checkPassword(ctx, user.id, password, lc);
  if (factors(ctx, user.id).totp) throw conflict('L’appli d’authentification est déjà activée.');
  const secret = T.base32Encode(T.newSecret());
  ctx.db.prepare(`INSERT INTO user_totp (user_id, enc_secret, enabled_at, last_step, created_at) VALUES (?, ?, NULL, NULL, ?)
    ON CONFLICT(user_id) DO UPDATE SET enc_secret = excluded.enc_secret, enabled_at = NULL, last_step = NULL, created_at = excluded.created_at`)
    .run(user.id, encrypt(ctx.config.secret, secret), now());
  return { secret, uri: T.otpauthUri({ secret, account: user.username, issuer: ISSUER }), issuer: ISSUER, account: user.username, digits: T.DIGITS, period: T.STEP };
}
/**
 * Activer l'appli, 2e temps : le premier code confirme ; 10 codes de secours neufs, montrés une seule fois.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {{ code?: string }} [options]
 */
export function confirmTotp(ctx, user, { code } = {}, lc = {}) {
  const row = ctx.db.prepare('SELECT enc_secret, created_at FROM user_totp WHERE user_id = ? AND enabled_at IS NULL').get(user.id);
  if (!row || Date.now() - Date.parse(row.created_at) > PENDING_TTL * 1000) throw bad('Aucune activation en cours (ou commencée il y a trop longtemps) : recommence avec « Activer ».', 'mfa_no_pending');
  codeGate(ctx, user.id, lc);
  const s = T.verifyTotp(secretOf(ctx, row), code);
  if (s == null) { noteFail(ctx, user.id, lc); throw bad('Code incorrect : vérifie que l’heure du téléphone est juste, puis recommence.', 'bad_code'); }
  noteOk(ctx, user.id, lc);
  const done = ctx.db.prepare('UPDATE user_totp SET enabled_at = ?, last_step = ? WHERE user_id = ? AND enabled_at IS NULL').run(now(), s, user.id).changes;
  if (!done) throw conflict('L’appli d’authentification est déjà activée.');
  forgetSteps(ctx, user.id);
  return { ok: true, backupCodes: newBackupCodes(ctx, user.id) };
}
/**
 * Désactiver l'appli : mot de passe + code (de l'appli ou de secours). Refusé s'il ne resterait rien alors que c'est obligatoire.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {{ password?: string, code?: string }} [options]
 */
export function disableTotp(ctx, user, { password, code } = {}, lc = {}) {
  checkPassword(ctx, user.id, password, lc);
  const f = factors(ctx, user.id);
  if (!f.totp) throw bad('L’appli d’authentification n’est pas activée.');
  if (!f.passkeys && requiredFor(ctx, user)) throw forbidden('La double authentification est obligatoire pour ton compte : ajoute d’abord une clé d’accès, ou garde l’appli.');
  codeGate(ctx, user.id, lc);
  if (!checkCode(ctx, user.id, code)) { noteFail(ctx, user.id, lc); throw bad('Code incorrect.', 'bad_code'); }
  noteOk(ctx, user.id, lc);
  ctx.db.transaction(() => {
    ctx.db.prepare('DELETE FROM user_totp WHERE user_id = ?').run(user.id);
    if (!f.passkeys) ctx.db.prepare('DELETE FROM user_backup_codes WHERE user_id = ?').run(user.id);
  })();
  forgetSteps(ctx, user.id);
  return { ok: true };
}
/**
 * Nouveaux codes de secours (les anciens ne valent plus rien) : mot de passe redemandé.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {{ password?: string }} [options]
 */
export function regenerateBackup(ctx, user, { password } = {}, lc = {}) {
  checkPassword(ctx, user.id, password, lc);
  if (!active(factors(ctx, user.id))) throw bad('Active d’abord la double authentification.');
  return { ok: true, backupCodes: newBackupCodes(ctx, user.id) };
}

// ------------------------------------------------------------ clés d'accès
function newChallenge(ctx, data) {
  const c = W.b64u(crypto.randomBytes(32));
  put(mem(ctx).challenges, c, { ...data, exp: Date.now() + CHALLENGE_TTL * 1000 });
  return c;
}
/** La cérémonie en cours qui correspond au challenge signé (usage unique). */
function takeChallenge(ctx, clientDataJSON, purpose) {
  const c = W.challengeOf(clientDataJSON);
  const ch = mem(ctx).challenges;
  const e = c ? ch.get(c) : null;
  if (e) ch.delete(c);
  if (!e || e.exp < Date.now() || e.purpose !== purpose) throw new W.WebAuthnError('bad_challenge');
  return { ...e, challenge: c };
}
const descriptor = (k) => ({ type: 'public-key', id: k.credential_id, ...(k.transports ? { transports: JSON.parse(k.transports) } : {}) });
const shapeKey = (k) => ({ id: k.id, name: k.name, createdAt: k.created_at, lastUsedAt: k.last_used_at || null, backedUp: !!k.backed_up });

/**
 * Ajouter une clé, 1er temps : mot de passe → options de navigator.credentials.create().
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {{ password?: string }} [options]
 */
export function passkeyOptions(ctx, user, { password } = {}, lc = {}) {
  const rp = needRp(ctx);
  checkPassword(ctx, user.id, password, lc);
  const list = ctx.db.prepare('SELECT credential_id, transports FROM user_passkeys WHERE user_id = ?').all(user.id);
  if (list.length >= MAX_PASSKEYS) throw bad('Clés d’accès : 20 au plus par compte. Retire-en une d’abord.');
  return {
    publicKey: {
      challenge: newChallenge(ctx, { purpose: 'register', userId: user.id }),
      rp: { id: rp.id, name: rp.name },
      user: { id: W.b64u(Buffer.from(user.id)), name: user.username, displayName: user.displayName || user.username },
      pubKeyCredParams: W.SUPPORTED_ALGS.map((alg) => ({ type: 'public-key', alg })),
      timeout: CHALLENGE_TTL * 1000, attestation: 'none',
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      excludeCredentials: list.map(descriptor),
    },
  };
}
/**
 * Ajouter une clé, 2e temps : réponse du navigateur vérifiée, clé publique gardée. Premiers codes de secours si besoin.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {{ credential?: any, name?: string }} [options]
 */
export function passkeyRegister(ctx, user, { credential, name } = {}) {
  const rp = needRp(ctx);
  const nm = str(name || 'Clé d’accès', { name: 'nom', min: 1, max: 60 });
  let v;
  try {
    const r = W.decodeResponse(credential, ['clientDataJSON', 'attestationObject']);
    const ch = takeChallenge(ctx, r.clientDataJSON, 'register');
    if (ch.userId !== user.id) throw new W.WebAuthnError('bad_challenge');
    v = W.verifyRegistration(r, { challenge: ch.challenge, origins: rp.origins, rpId: rp.id, requireUV: true });
  } catch (e) {
    if (e instanceof W.WebAuthnError) { ctx.log?.info?.(`Clé d’accès refusée à l’enregistrement (${user.username}) : ${e.code}`); throw bad('Clé d’accès refusée : recommence.', 'passkey_refused'); }
    throw e;
  }
  if (ctx.db.prepare('SELECT 1 FROM user_passkeys WHERE credential_id = ?').get(v.credentialId)) throw conflict('Cette clé d’accès est déjà enregistrée.');
  if (ctx.db.prepare('SELECT COUNT(*) n FROM user_passkeys WHERE user_id = ?').get(user.id).n >= MAX_PASSKEYS) throw bad('Clés d’accès : 20 au plus par compte. Retire-en une d’abord.');
  const tr = Array.isArray(credential?.response?.transports) ? credential.response.transports.filter((x) => TRANSPORTS.includes(x)).slice(0, 6) : [];
  const id = newId();
  const t = now();
  const hadBackup = factors(ctx, user.id).backupLeft > 0;
  ctx.db.prepare('INSERT INTO user_passkeys (id, user_id, credential_id, public_key, alg, sign_count, name, transports, aaguid, backed_up, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, user.id, v.credentialId, v.publicKey, v.alg, v.signCount, nm, tr.length ? JSON.stringify(tr) : null, v.aaguid, v.backedUp ? 1 : 0, t);
  forgetSteps(ctx, user.id);
  return { ok: true, passkey: shapeKey(ctx.db.prepare('SELECT * FROM user_passkeys WHERE id = ?').get(id)), backupCodes: hadBackup ? null : newBackupCodes(ctx, user.id) };
}
function ownKey(ctx, user, id) {
  const k = ctx.db.prepare('SELECT * FROM user_passkeys WHERE id = ? AND user_id = ?').get(String(id || ''), user.id);
  if (!k) throw notFound('Clé d’accès introuvable.');
  return k;
}
/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {string} id
 * @param {{ name?: string }} [options]
 */
export function renamePasskey(ctx, user, id, { name } = {}) {
  const k = ownKey(ctx, user, id);
  ctx.db.prepare('UPDATE user_passkeys SET name = ? WHERE id = ?').run(str(name, { name: 'nom', min: 1, max: 60 }), k.id);
  return { ok: true, passkey: shapeKey(ctx.db.prepare('SELECT * FROM user_passkeys WHERE id = ?').get(k.id)) };
}
/**
 * Retirer une clé : mot de passe redemandé ; refusé si c'était la dernière protection d'un compte qui doit en avoir une.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {string} id
 * @param {{ password?: string }} [options]
 */
export function removePasskey(ctx, user, id, { password } = {}, lc = {}) {
  checkPassword(ctx, user.id, password, lc);
  const k = ownKey(ctx, user, id);
  const f = factors(ctx, user.id);
  const last = !f.totp && f.passkeys <= 1;
  if (last && requiredFor(ctx, user)) throw forbidden('La double authentification est obligatoire pour ton compte : active d’abord l’appli d’authentification ou ajoute une autre clé.');
  ctx.db.transaction(() => {
    ctx.db.prepare('DELETE FROM user_passkeys WHERE id = ?').run(k.id);
    if (last) ctx.db.prepare('DELETE FROM user_backup_codes WHERE user_id = ?').run(user.id);
  })();
  return { ok: true };
}

/**
 * Options de navigator.credentials.get(). Avec le jeton d'une étape : clés de ce compte (second facteur après le mot
 * de passe). Sans : clé résidente choisie par le navigateur, sans identifiant (connexion avec une clé d'accès).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {{ token?: string }} [options]
 */
export function loginOptions(ctx, { token } = {}) {
  const rp = needRp(ctx);
  const base = { rpId: rp.id, timeout: CHALLENGE_TTL * 1000, userVerification: 'required' };
  if (token) {
    const { h, s } = getStep(ctx, token);
    const keys = ctx.db.prepare('SELECT credential_id, transports FROM user_passkeys WHERE user_id = ?').all(s.userId);
    if (!keys.length) throw bad('Aucune clé d’accès sur ce compte : saisis un code.');
    return { publicKey: { ...base, challenge: newChallenge(ctx, { purpose: 'step', stepHash: h, userId: s.userId }), allowCredentials: keys.map(descriptor) } };
  }
  return { publicKey: { ...base, challenge: newChallenge(ctx, { purpose: 'login' }), allowCredentials: [] } };
}
/**
 * Vérifie une réponse de navigator.credentials.get() ; renvoie l'identifiant du compte, ou null (refus, sans détail).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} credential
 * @param {any} purpose
 * @param {{ stepHash?: string, userId?: string }} [options]
 */
function assertPasskey(ctx, credential, purpose, { stepHash, userId } = {}) {
  const rp = needRp(ctx);
  try {
    const r = W.decodeResponse(credential, ['clientDataJSON', 'authenticatorData', 'signature', 'userHandle']);
    const ch = takeChallenge(ctx, r.clientDataJSON, purpose);
    if (purpose === 'step' && ch.stepHash !== stepHash) throw new W.WebAuthnError('bad_challenge');
    const k = ctx.db.prepare('SELECT * FROM user_passkeys WHERE credential_id = ?').get(r.id);
    if (!k) throw new W.WebAuthnError('unknown_credential');
    if (userId && k.user_id !== userId) throw new W.WebAuthnError('other_user');
    if (r.userHandle?.length && r.userHandle.toString('utf8') !== k.user_id) throw new W.WebAuthnError('user_handle');
    const v = W.verifyAssertion(r, { publicKey: k.public_key, alg: k.alg, signCount: k.sign_count }, { challenge: ch.challenge, origins: rp.origins, rpId: rp.id, requireUV: true });
    // compteur avancé atomiquement : deux usages simultanés de la même réponse, un seul passe
    const up = ctx.db.prepare('UPDATE user_passkeys SET sign_count = ?, last_used_at = ?, backed_up = ? WHERE id = ? AND sign_count = ?').run(v.signCount, now(), v.backedUp ? 1 : 0, k.id, k.sign_count);
    if (!up.changes) throw new W.WebAuthnError('counter');
    return k.user_id;
  } catch (e) {
    if (e instanceof W.WebAuthnError) { ctx.log?.info?.(`Clé d’accès refusée à la connexion : ${e.code}`); return null; }
    throw e;
  }
}
/** Connexion avec une clé d'accès seule (sans identifiant ni mot de passe) : la clé vaut double authentification. */
export function passkeyLogin(ctx, credential) {
  const uid = assertPasskey(ctx, credential, 'login');
  const row = uid ? ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(uid) : null;
  if (!row) throw new AppError(401, 'bad_passkey', 'Clé d’accès refusée : réessaie, ou connecte-toi avec ton mot de passe.');
  if (row.disabled) throw new AppError(403, 'account_disabled', 'Ce compte est bloqué : contacte l’administrateur.');
  return publicUser(row);
}

// ------------------------------------------------------------ connexion en deux temps
/** Après un mot de passe juste : null (pas de double authentification) ou l'étape { token, methods, expiresIn }. */
export function startStep(ctx, user, { via = 'app' } = {}) {
  const f = factors(ctx, user.id);
  if (!active(f)) return null;
  const token = newToken(24);
  put(mem(ctx).steps, sha256(token), { userId: user.id, exp: Date.now() + STEP_TTL * 1000, tries: 0, via });
  const methods = [f.totp && 'totp', f.backupLeft > 0 && 'backup', f.passkeys > 0 && relyingParty(ctx) && 'passkey'].filter(Boolean);
  return { token, methods, expiresIn: STEP_TTL };
}
function getStep(ctx, token) {
  const h = typeof token === 'string' && token.length >= 16 && token.length <= 64 ? sha256(token) : null;
  const steps = mem(ctx).steps;
  const s = h ? steps.get(h) : null;
  if (!s || s.exp < Date.now()) {
    if (h) steps.delete(h);
    throw new AppError(401, 'mfa_step_expired', 'Étape de connexion expirée : reconnecte-toi avec ton mot de passe.');
  }
  return { h, s };
}
function forgetSteps(ctx, userId) {
  for (const [k, s] of mem(ctx).steps) if (s.userId === userId) mem(ctx).steps.delete(k);
}
/**
 * 2e temps de la connexion : { code } (appli ou secours) ou { credential } (clé d'accès de ce compte). Renvoie le compte
 * (la route ouvre la session). 5 essais par étape, puis il faut redonner le mot de passe.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} token
 * @param {{ code?: string, credential?: any }} [options]
 */
export function completeStep(ctx, token, { code, credential } = {}, lc = {}) {
  const { h, s } = getStep(ctx, token);
  const steps = mem(ctx).steps;
  const row = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(s.userId);
  if (!row || row.disabled) { steps.delete(h); throw new AppError(403, 'account_disabled', 'Ce compte est bloqué : contacte l’administrateur.'); }
  let ok;
  if (credential) ok = !!assertPasskey(ctx, credential, 'step', { stepHash: h, userId: row.id });
  else {
    codeGate(ctx, row.id, lc);
    ok = !!checkCode(ctx, row.id, code);
    if (!ok) noteFail(ctx, row.id, lc);
  }
  if (!ok) {
    s.tries += 1;
    const over = s.tries >= STEP_TRIES;
    if (over) steps.delete(h);
    if (credential) throw new AppError(401, 'bad_passkey', over ? 'Clé d’accès refusée. Trop d’essais : reconnecte-toi avec ton mot de passe.' : 'Clé d’accès refusée : réessaie, ou saisis un code.', { triesLeft: STEP_TRIES - s.tries });
    throw new AppError(401, 'bad_code', over ? 'Code incorrect. Trop d’essais : reconnecte-toi avec ton mot de passe.' : 'Code incorrect.', { triesLeft: STEP_TRIES - s.tries });
  }
  steps.delete(h);
  noteOk(ctx, row.id, lc);
  return publicUser(row);
}

// ------------------------------------------------------------ identité confirmée avant un geste sans retour (2.8, A10)
/** Options de navigator.credentials.get() pour confirmer son identité avec une de ses clés d'accès (suppression du compte). */
export function reauthOptions(ctx, user) {
  const rp = needRp(ctx);
  const keys = ctx.db.prepare('SELECT credential_id, transports FROM user_passkeys WHERE user_id = ?').all(user.id);
  if (!keys.length) throw bad('Aucune clé d’accès sur ce compte : saisis un code.');
  return { publicKey: { rpId: rp.id, timeout: CHALLENGE_TTL * 1000, userVerification: 'required', challenge: newChallenge(ctx, { purpose: 'reauth', userId: user.id }), allowCredentials: keys.map(descriptor) } };
}
/**
 * Confirme l'identité du compte connecté avant un geste sans retour (suppression d'un compte) : mot de passe, puis, si
 * la double authentification est active, un code (appli ou secours) ou une clé d'accès de ce compte. Mêmes limites
 * d'essais que la connexion (par compte et par adresse). Rend le facteur utilisé : 'password', 'totp', 'backup' ou 'passkey'.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {{ password?: string, code?: string, credential?: any }} [options]
 */
export function reauth(ctx, user, { password, code, credential } = {}, lc = {}) {
  checkPassword(ctx, user.id, password, lc);
  if (!active(factors(ctx, user.id))) return 'password';
  if (credential) {
    if (assertPasskey(ctx, credential, 'reauth', { userId: user.id }) !== user.id) throw new AppError(403, 'bad_passkey', 'Clé d’accès refusée : réessaie, ou saisis un code.');
    return 'passkey';
  }
  if (!String(code ?? '').trim()) throw new AppError(403, 'mfa_code_required', 'Saisis un code de ton appli d’authentification (ou un code de secours), ou utilise ta clé d’accès.');
  codeGate(ctx, user.id, lc);
  const k = checkCode(ctx, user.id, code);
  if (!k) { noteFail(ctx, user.id, lc); throw new AppError(403, 'bad_code', 'Code incorrect.'); }
  noteOk(ctx, user.id, lc);
  return k;
}
/** 2FA d'un compte, pour le formulaire de suppression : { enabled, totp, backup, passkeys } (aucun secret). */
export function reauthMethods(ctx, userId) {
  const f = factors(ctx, userId);
  return { enabled: active(f), totp: f.totp, backup: f.backupLeft > 0, passkeys: f.passkeys > 0 && !!relyingParty(ctx) };
}

// ------------------------------------------------------------ administration
/**
 * État de chaque compte (Réglages → Administration) : appli, clés, codes de secours restants, obligation. Aucun secret :
 * seulement des nombres et des dates, triés par nom affiché.
 */
export function adminOverview(ctx) {
  const p = policy(ctx);
  const gms = new Set(ctx.db.prepare("SELECT DISTINCT user_id FROM memberships WHERE role = 'gm'").all().map((r) => r.user_id));
  const items = ctx.db.prepare(`SELECT u.id, u.username, u.display_name, u.is_admin, u.disabled, (SELECT enabled_at FROM user_totp t WHERE t.user_id = u.id) AS totpAt,
      (SELECT COUNT(*) FROM user_passkeys k WHERE k.user_id = u.id) AS passkeys,
      (SELECT COUNT(*) FROM user_backup_codes b WHERE b.user_id = u.id AND b.used_at IS NULL) AS backupLeft FROM users u WHERE u.deleted_at IS NULL ORDER BY u.display_name COLLATE NOCASE, u.username`).all()
    .map((r) => ({
      id: r.id, username: r.username, displayName: r.display_name, isAdmin: !!r.is_admin, isGm: gms.has(r.id), disabled: !!r.disabled,
      totp: !!r.totpAt, totpSince: r.totpAt || null, passkeys: r.passkeys, backupLeft: r.backupLeft, enabled: !!r.totpAt || r.passkeys > 0,
      required: !!((p.admins && r.is_admin) || (p.gms && gms.has(r.id))),
    }));
  return { policy: p, items };
}
/**
 * Réinitialiser la double authentification d'un membre (téléphone perdu, plus de codes de secours) : appli, codes de
 * secours et clés d'accès retirés ; journal d'administration et notification au membre. admin = null : ligne de commande
 * (seule voie pour son propre compte : un administrateur ne se retire pas sa protection depuis l'appli sans code).
 */
export function adminReset(ctx, admin, userId) {
  const u = userRow(ctx, userId);
  if (admin && u.id === admin.id) throw forbidden('Pour ton propre compte, passe par Réglages → Connexion et sécurité (ou par la ligne de commande du serveur).');
  const out = ctx.db.transaction(() => {
    const backupCodes = ctx.db.prepare('SELECT COUNT(*) n FROM user_backup_codes WHERE user_id = ? AND used_at IS NULL').get(u.id).n;
    ctx.db.prepare('DELETE FROM user_backup_codes WHERE user_id = ?').run(u.id);
    return {
      totp: ctx.db.prepare('DELETE FROM user_totp WHERE user_id = ?').run(u.id).changes,
      passkeys: ctx.db.prepare('DELETE FROM user_passkeys WHERE user_id = ?').run(u.id).changes,
      backupCodes,
    };
  })();
  forgetSteps(ctx, u.id);
  logAdmin(ctx, admin?.id || null, 'user_2fa_reset', { targetUserId: u.id, detail: { targetName: u.display_name, targetUsername: u.username, ...out } });
  try { notifyUser(ctx, u.id, null, 'mfa_reset', { by: admin ? admin.displayName || admin.username : null }); } catch (e) { ctx.log?.warn?.('avis de réinitialisation', e?.message); }
  return { ok: true, ...out };
}

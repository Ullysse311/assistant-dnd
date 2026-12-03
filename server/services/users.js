// Comptes : création, profil, préférences, mot de passe
import { newId, now } from '../lib/ids.js';
import { AppError, bad, conflict, notFound, unauthorized } from '../lib/errors.js';
import { accountLocked, noteLoginFailure, noteLoginSuccess } from '../lib/login-limit.js';
import { hashPassword, verifyPassword } from '../lib/crypto.js';
import { publicUser } from '../lib/auth.js';
import { str, oneOf, obj } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';

export const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;

export function createUser(ctx, { username, displayName, password, email, lang = 'fr', isAdmin = false }) {
  const u = str(username, { name: 'identifiant', min: 3, max: 32 });
  if (!USERNAME_RE.test(u)) throw bad('Identifiant : 3 à 32 caractères parmi lettres, chiffres, point, tiret et souligné.');
  const pw = str(password, { name: 'mot de passe', min: 8, max: 200, trim: false });
  if (ctx.db.prepare('SELECT 1 FROM users WHERE username = ?').get(u)) throw conflict('Cet identifiant est déjà pris.');
  const id = newId();
  ctx.db.prepare('INSERT INTO users (id, username, display_name, email, pass_hash, is_admin, lang, prefs, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, u, str(displayName || u, { name: 'nom affiché', min: 1, max: 60 }), email ? str(email, { max: 200 }) : null, hashPassword(pw), isAdmin ? 1 : 0, oneOf(lang, ['fr', 'en'], { name: 'langue' }), '{}', now());
  return getUser(ctx, id);
}
export function getUser(ctx, id) {
  const row = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  if (!row) throw notFound('Utilisateur introuvable.');
  return publicUser(row);
}
export function checkLogin(ctx, username, password) {
  // trop d'échecs récents sur cet identifiant (toutes adresses confondues) : on n'essaie même pas le mot de passe
  if (accountLocked(ctx, username)) throw new AppError(429, 'rate_limited', 'Trop de tentatives sur ce compte. Réessaie dans quelques minutes.');
  const row = ctx.db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || '').trim());
  // calcul systématique pour ne pas révéler l'existence du compte par le temps de réponse
  const ok = verifyPassword(password, row?.pass_hash || 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$AAAA');
  if (!row || !ok || row.disabled) { noteLoginFailure(ctx, username); throw unauthorized('Identifiant ou mot de passe incorrect.'); }
  noteLoginSuccess(ctx, username);
  return publicUser(row);
}
export function updateProfile(ctx, userId, input) {
  const row = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row) throw notFound();
  const next = {
    display_name: input.displayName !== undefined ? str(input.displayName, { name: 'nom affiché', min: 1, max: 60 }) : row.display_name,
    email: input.email !== undefined ? (input.email ? str(input.email, { max: 200 }) : null) : row.email,
    lang: input.lang !== undefined ? oneOf(input.lang, ['fr', 'en'], { name: 'langue' }) : row.lang,
    prefs: input.prefs !== undefined ? toJson({ ...parseJson(row.prefs), ...obj(input.prefs, { name: 'préférences', maxBytes: 50000 }) }) : row.prefs,
  };
  ctx.db.prepare('UPDATE users SET display_name = @display_name, email = @email, lang = @lang, prefs = @prefs WHERE id = @id').run({ ...next, id: userId });
  return getUser(ctx, userId);
}
export function changePassword(ctx, userId, current, next) {
  const row = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row || !verifyPassword(current, row.pass_hash)) throw bad('Mot de passe actuel incorrect.', 'bad_password');
  ctx.db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(str(next, { name: 'mot de passe', min: 8, max: 200, trim: false })), userId);
  return { ok: true };
}

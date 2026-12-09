// Sessions par cookie (jeton aléatoire, seul son hachage est stocké) et garde d'accès
import { newToken, sha256, now, addSeconds } from './ids.js';
import { unauthorized, forbidden } from './errors.js';
import { parseJson, prep } from '../db/index.js';
import { autoriserDelegue } from './roles-admin.js';

export const COOKIE = 'gdg_session';

export function createSession(ctx, userId, ua = '') {
  const token = newToken();
  const t = now();
  ctx.db.prepare('INSERT INTO auth_sessions (id_hash, user_id, created_at, expires_at, ua) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(token), userId, t, addSeconds(t, ctx.config.sessionDays * 86400), String(ua).slice(0, 200));
  return token;
}
export function destroySession(ctx, token) {
  if (token) ctx.db.prepare('DELETE FROM auth_sessions WHERE id_hash = ?').run(sha256(token));
}
export function setSessionCookie(ctx, res, token) {
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: ctx.config.secure, maxAge: ctx.config.sessionDays * 86400 * 1000, path: '/' });
}
export function clearSessionCookie(ctx, res) { res.clearCookie(COOKIE, { path: '/', sameSite: 'lax', secure: ctx.config.secure }); }

/** Utilisateur de la requête (cookie de session) ou null. */
export function userFromRequest(ctx, req) {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  const row = prep(ctx.db, `SELECT u.*, s.expires_at AS s_exp FROM auth_sessions s JOIN users u ON u.id = s.user_id WHERE s.id_hash = ?`).get(sha256(token));
  if (!row || row.disabled) return null;
  if (row.s_exp < now()) { destroySession(ctx, token); return null; }
  return publicUser(row);
}
export function publicUser(row) {
  if (!row) return null;
  return { id: row.id, username: row.username, displayName: row.display_name, email: row.email || null, isAdmin: !!row.is_admin, lang: row.lang, prefs: parseJson(row.prefs), createdAt: row.created_at };
}
/** Middleware : exige un utilisateur connecté (cookie) — l'API MCP a sa propre garde par jeton. */
export function requireUser(ctx) {
  return (req, _res, next) => {
    const u = req.user || userFromRequest(ctx, req);
    if (!u) return next(unauthorized());
    req.user = u;
    // 2.7 (A4) : double authentification obligatoire et pas encore activée → seulement l'activer (services/mfa.js gate)
    const blocked = ctx.authGate?.(req, u);
    if (blocked) return next(blocked);
    // dernière activité, au plus une écriture par minute
    const t = now();
    if (!req._seenTouched) { ctx.db.prepare("UPDATE users SET last_seen_at = ? WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < ?)").run(t, u.id, addSeconds(t, -60)); req._seenTouched = true; }
    next();
  };
}
export function requireAdmin(ctx) {
  const ru = requireUser(ctx);
  // 3.2 (lot 8, AD4) : administrateur complet, ou compte délégué dont la portée couvre la route (lib/roles-admin.js)
  return (req, res, next) => ru(req, res, (err) => {
    if (err) return next(err);
    if (req.user.isAdmin) return next(); // administrateur complet (ou délégué déjà autorisé pour cette requête)
    const refus = autoriserDelegue(ctx, req);
    next(refus || undefined);
  });
}
/** Anti-CSRF : toute écriture de l'API exige l'en-tête X-Grimoire (impossible à poser depuis un autre site sans CORS). */
export function csrfGuard(req, _res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-grimoire') !== '1') return next(forbidden('En-tête X-Grimoire manquant.'));
  next();
}

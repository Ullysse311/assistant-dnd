// Limites des tentatives de mot de passe (connexion à l'appli, invitations, liens de réinitialisation et page de
// connexion du connecteur Claude /authorize). Deux protections complémentaires :
//   1. par adresse IP : un seul compteur pour toutes ces routes, qui ne compte QUE les échecs (réponse ≥ 400) :
//      une table entière derrière la même box peut se connecter en même temps sans se bloquer (QA B-02) ;
//   2. par compte : les échecs sur un même identifiant, toutes adresses confondues (bourrage d'identifiants réparti
//      sur plusieurs adresses) : au-delà de LOGIN_ACCOUNT_LIMIT échecs en 15 minutes, ce compte refuse les essais
//      jusqu'à ce que la fenêtre glisse. Une connexion réussie remet son compteur à zéro.
import rateLimit from 'express-rate-limit';

/** Limiteur par IP du serveur (un par contexte). La réponse 429 et le filtre éventuel sont fixés par chaque route. */
export function loginLimiter(ctx) {
  if (!ctx.loginLimiter) {
    ctx.loginLimiter = rateLimit({
      windowMs: 60_000, limit: ctx.config.loginRateLimit ?? (Number(process.env.LOGIN_RATE_LIMIT) || 10),
      standardHeaders: 'draft-8', legacyHeaders: false,
      // seuls les échecs comptent : une connexion réussie (2xx ou redirection) rend son essai
      skipSuccessfulRequests: true,
      requestWasSuccessful: (_req, res) => res.statusCode < 400,
      skip: (req) => !!req.loginLimitSkip?.(req),
      handler: (req, res) => (req.loginLimitHandler ? req.loginLimitHandler(req, res) : res.status(429).json({ error: { code: 'rate_limited', message: 'Too many attempts.' } })),
    });
  }
  return ctx.loginLimiter;
}

/** Chaîne de middlewares d'une route : sa réponse 429 (et son filtre), puis le compteur partagé. */
export function loginLimit(ctx, handler, skip) {
  return [(req, _res, next) => { req.loginLimitHandler = handler; if (skip) req.loginLimitSkip = skip; next(); }, loginLimiter(ctx)];
}

// ------------------------------------------------------------ par compte
const ACCOUNT_WINDOW_MS = 15 * 60_000;
const MAX_TRACKED = 5000;
const accountKey = (username) => String(username ?? '').trim().toLowerCase().slice(0, 64);
const accountLimit = (ctx) => Math.max(1, Number(ctx.config.loginAccountLimit) || Number(process.env.LOGIN_ACCOUNT_LIMIT) || 30);
function failures(ctx) {
  if (!ctx.loginFailures) ctx.loginFailures = new Map();
  return ctx.loginFailures;
}
function recent(ctx, key, t = Date.now()) {
  const m = failures(ctx);
  const list = (m.get(key) || []).filter((x) => t - x < ACCOUNT_WINDOW_MS);
  if (list.length) m.set(key, list); else m.delete(key);
  return list;
}
/** Vrai si ce compte a trop d'échecs récents (même réponse que le compte existe ou non). */
export function accountLocked(ctx, username) {
  const k = accountKey(username);
  return !!k && recent(ctx, k).length >= accountLimit(ctx);
}
/** Note un échec sur un identifiant (existant ou non : aucune différence observable). */
export function noteLoginFailure(ctx, username) {
  const k = accountKey(username);
  if (!k) return;
  const m = failures(ctx);
  if (!m.has(k) && m.size >= MAX_TRACKED) { const t = Date.now(); for (const key of [...m.keys()]) recent(ctx, key, t); if (m.size >= MAX_TRACKED) m.delete(m.keys().next().value); }
  m.set(k, [...recent(ctx, k), Date.now()]);
}
export function noteLoginSuccess(ctx, username) { failures(ctx).delete(accountKey(username)); }

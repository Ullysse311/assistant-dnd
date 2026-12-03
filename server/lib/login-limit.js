// Un seul compteur par adresse IP pour toutes les tentatives de mot de passe : connexion à l'appli, invitations
// et page de connexion du connecteur Claude (/authorize). Deux limiteurs séparés doublaient les essais permis.
import rateLimit from 'express-rate-limit';

/** Limiteur partagé du serveur (un par contexte). La réponse 429 et le filtre éventuel sont fixés par chaque route. */
export function loginLimiter(ctx) {
  if (!ctx.loginLimiter) {
    ctx.loginLimiter = rateLimit({
      windowMs: 60_000, limit: ctx.config.loginRateLimit ?? (Number(process.env.LOGIN_RATE_LIMIT) || 10),
      standardHeaders: 'draft-8', legacyHeaders: false,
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

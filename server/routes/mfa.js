// Double authentification et clés d'accès (2.7, A4) : 2e temps de la connexion, connexion avec une clé d'accès,
// Réglages → Connexion et sécurité (appli d'authentification, codes de secours, clés d'accès), administration
// (obligation, réinitialisation d'un membre). Logique dans services/mfa.js.
// Limites : toute route qui vérifie un code ou un mot de passe passe par le compteur d'échecs par adresse de la
// connexion (lib/login-limit.js) ; les options WebAuthn (qui créent une cérémonie en mémoire) ont leur propre plafond.
import rateLimit from 'express-rate-limit';
import * as mfa from '../services/mfa.js';
import { loginLimit as sharedLoginLimit, loginContext, rememberDevice } from '../lib/login-limit.js';
import { createSession, setSessionCookie } from '../lib/auth.js';
import { needConfirm } from '../services/admin.js';
import { langOf, tr } from '../lib/i18n.js';
import { bool } from '../lib/validate.js';

export default function (router, ctx) {
  const { user } = ctx.mw;
  const A = ctx.mw.admin;
  const tooMany = (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: tr('Trop de tentatives. Réessaie dans une minute.', langOf(req)) } });
  const limit = sharedLoginLimit(ctx, tooMany);
  const optionsLimit = rateLimit({ windowMs: 60_000, limit: ctx.config.passkeyOptionsRateLimit ?? 60, standardHeaders: 'draft-8', legacyHeaders: false, handler: tooMany });
  const lc = (req) => loginContext(ctx, req);
  /** Session ouverte après le 2e temps (même règle que /auth/login : appareil connu ensuite). */
  const signIn = (req, res, u) => {
    setSessionCookie(ctx, res, createSession(ctx, u.id, req.get('user-agent')));
    rememberDevice(ctx, req, res, u.id);
    res.json({ user: mfa.withMfa(ctx, u) });
  };

  // obligation (réglage de l'administrateur) appliquée par requireUser à toutes les routes connectées
  ctx.authGate = (req, u) => mfa.gate(ctx, req, u);

  // ---- connexion (publique)
  // rpId : le client ne propose la clé d'accès que si l'adresse ouverte dans le navigateur correspond (localhost ≠ 127.0.0.1)
  router.get('/auth/methods', (_req, res) => { const rp = mfa.relyingParty(ctx); res.json({ passkeys: !!rp, rpId: rp?.id || null }); });
  router.post('/auth/login/2fa', limit, (req, res) => signIn(req, res, mfa.completeStep(ctx, req.body?.token, { code: req.body?.code, credential: req.body?.credential }, lc(req))));
  router.post('/auth/passkey/options', optionsLimit, (req, res) => res.json(mfa.loginOptions(ctx, { token: req.body?.token })));
  router.post('/auth/passkey/login', limit, (req, res) => signIn(req, res, mfa.passkeyLogin(ctx, req.body?.credential)));

  // ---- Réglages → Connexion et sécurité (mot de passe redemandé pour tout changement)
  router.get('/me/2fa', user, (req, res) => res.json(mfa.status(ctx, req.user)));
  router.post('/me/2fa/totp/start', limit, user, (req, res) => res.json(mfa.startTotp(ctx, req.user, req.body || {}, lc(req))));
  router.post('/me/2fa/totp/confirm', limit, user, (req, res) => res.json(mfa.confirmTotp(ctx, req.user, req.body || {}, lc(req))));
  router.post('/me/2fa/totp/disable', limit, user, (req, res) => res.json(mfa.disableTotp(ctx, req.user, req.body || {}, lc(req))));
  router.post('/me/2fa/backup-codes', limit, user, (req, res) => res.json(mfa.regenerateBackup(ctx, req.user, req.body || {}, lc(req))));
  router.post('/me/2fa/passkeys/options', limit, user, (req, res) => res.json(mfa.passkeyOptions(ctx, req.user, req.body || {}, lc(req))));
  router.post('/me/2fa/passkeys', limit, user, (req, res) => res.status(201).json(mfa.passkeyRegister(ctx, req.user, req.body || {})));
  router.patch('/me/2fa/passkeys/:id', user, (req, res) => res.json(mfa.renamePasskey(ctx, req.user, req.params.id, req.body || {})));
  router.post('/me/2fa/passkeys/:id/remove', limit, user, (req, res) => res.json(mfa.removePasskey(ctx, req.user, req.params.id, req.body || {}, lc(req))));

  // ---- administration (journalisée ; confirm: true exigé comme toute écriture d'administration)
  router.get('/admin/mfa', A, (_req, res) => res.json(mfa.adminOverview(ctx)));
  router.put('/admin/mfa/policy', A, (req, res) => { needConfirm(req.body); res.json({ policy: mfa.setPolicy(ctx, req.user, { admins: req.body.admins === undefined ? undefined : bool(req.body.admins), gms: req.body.gms === undefined ? undefined : bool(req.body.gms) }) }); });
  router.post('/admin/users/:uid/2fa/reset', A, (req, res) => { needConfirm(req.body); res.json(mfa.adminReset(ctx, req.user, req.params.uid)); });
}

// Compte et données personnelles (2.8, lot 7, A10) — services/account.js.
//  - tout compte : « Tes données » (GET /me/data), suppression de son compte (identité confirmée de nouveau) ;
//  - administrateur : suppression du compte d'un autre (son mot de passe et sa double authentification, { confirm: true }) ;
//    tableau de bord du serveur (A12, lecture seule : services/dashboard.js).
// Toute route qui vérifie un mot de passe ou un code passe par le compteur d'échecs de la connexion ; les options
// WebAuthn (cérémonie en mémoire) ont leur propre plafond.
import rateLimit from 'express-rate-limit';
import * as account from '../services/account.js';
import * as mfa from '../services/mfa.js';
import { dashboard } from '../services/dashboard.js';
import { needConfirm } from '../services/admin.js';
import { loginLimit, loginContext } from '../lib/login-limit.js';
import { clearSessionCookie } from '../lib/auth.js';
import { langOf, tr } from '../lib/i18n.js';

export default function (router, ctx) {
  const { user, admin: A } = ctx.mw;
  const tooMany = (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: tr('Trop de tentatives. Réessaie dans une minute.', langOf(req)) } });
  const limit = loginLimit(ctx, tooMany);
  const optionsLimit = rateLimit({ windowMs: 60_000, limit: ctx.config.passkeyOptionsRateLimit ?? 60, standardHeaders: 'draft-8', legacyHeaders: false, handler: tooMany });
  const lc = (req) => loginContext(ctx, req);
  const body = (req) => { const b = req.body || {}; return { password: b.password, code: b.code, credential: b.credential, confirmText: b.confirmText }; };

  // ---- Réglages → Confidentialité → Tes données
  router.get('/me/data', user, (req, res) => res.json(account.dataSummary(ctx, req.user)));
  router.post('/me/delete/passkey-options', optionsLimit, user, (req, res) => res.json(mfa.reauthOptions(ctx, req.user)));
  router.post('/me/delete', limit, user, async (req, res) => {
    await account.deleteSelf(ctx, req.user, body(req), lc(req));
    clearSessionCookie(ctx, res);
    res.json({ ok: true });
  });

  // ---- administrateur : tableau de bord (A12)
  router.get('/admin/dashboard', A, (req, res) => res.json(dashboard(ctx)));

  // ---- administrateur : supprimer le compte d'un autre
  router.get('/admin/users/:uid/deletion', A, (req, res) => res.json(account.adminDeletionInfo(ctx, req.user, req.params.uid)));
  router.post('/admin/users/:uid/delete/passkey-options', optionsLimit, A, (req, res) => res.json(mfa.reauthOptions(ctx, req.user)));
  router.post('/admin/users/:uid/delete', limit, A, async (req, res) => {
    needConfirm(req.body);
    res.json(await account.deleteByAdmin(ctx, req.user, req.params.uid, body(req), lc(req)));
  });
}

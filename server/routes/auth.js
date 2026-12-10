// Connexion, profil, invitations publiques
import { loginLimit as sharedLoginLimit, loginContext, rememberDevice } from '../lib/login-limit.js';
import { createSession, destroySession, setSessionCookie, clearSessionCookie, COOKIE, userFromRequest } from '../lib/auth.js';
import * as users from '../services/users.js';
import * as campaigns from '../services/campaigns.js';
import * as admin from '../services/admin.js';
import { str } from '../lib/validate.js';
import { langOf, tr } from '../lib/i18n.js';
import { startStep, withMfa } from '../services/mfa.js';
import { usageOn } from '../services/usage.js';
import { estLocal } from '../services/mesures.js';
import { resumeSonde } from '../services/sonde.js';
import { pourFonctions } from '../services/identite.js';

export default function (router, ctx) {
  const { user } = ctx.mw;
  // LOGIN_RATE_LIMIT (lu par loadConfig) : un seul compteur par IP, partagé avec la page /authorize du connecteur
  const loginLimit = sharedLoginLimit(ctx, (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: tr('Trop de tentatives. Réessaie dans une minute.', langOf(req)) } }));

  // 3.2 (AD4) : adminRoles = rôles délégués du compte (portées, campagnes modérées), null sinon ; dans toute réponse
  // qui rend le compte (connexion, /me, profil), pour que le client montre tout de suite les panneaux de ses portées
  const moi = (u) => ({ ...withMfa(ctx, u), adminRoles: admin.myRoles(ctx, u) });
  router.post('/auth/login', loginLimit, (req, res) => {
    const u = users.checkLogin(ctx, req.body?.username, req.body?.password, loginContext(ctx, req));
    // 2.7 (A4) : double authentification active → « code demandé » (étape courte, sans session), puis /auth/login/2fa
    const step = startStep(ctx, u, { via: 'app' });
    if (step) return res.json({ mfa: step });
    const token = createSession(ctx, u.id, req.get('user-agent'));
    setSessionCookie(ctx, res, token);
    rememberDevice(ctx, req, res, u.id); // appareil connu : jamais ralenti par le plafond du compte (M-1)
    res.json({ user: moi(u) });
  });
  router.post('/auth/logout', (req, res) => {
    const u = userFromRequest(ctx, req);
    destroySession(ctx, req.cookies?.[COOKIE]);
    if (u) ctx.hub.dropUserEverywhere(u.id);
    clearSessionCookie(ctx, res);
    res.json({ ok: true });
  });
  router.get('/invites/:token', loginLimit, (req, res) => res.json(campaigns.peekInvite(ctx, req.params.token)));
  /** Accepter une invitation : avec un compte existant (connecté) ou en créant un compte. */
  router.post('/invites/:token/accept', loginLimit, (req, res) => {
    const current = userFromRequest(ctx, req);
    const out = campaigns.acceptInvite(ctx, req.params.token, current ? { user: current } : {
      account: { username: req.body?.username, displayName: req.body?.displayName, password: req.body?.password, lang: req.body?.lang || 'fr' },
    });
    if (!current) { setSessionCookie(ctx, res, createSession(ctx, out.user.id, req.get('user-agent'))); rememberDevice(ctx, req, res, out.user.id); }
    res.status(201).json({ user: users.getUser(ctx, out.user.id), campaignId: out.campaignId });
  });

  // lien de réinitialisation du mot de passe créé par un administrateur (#/reset/<jeton>) : usage unique, limité comme la connexion
  router.get('/reset/:token', loginLimit, (req, res) => res.json(admin.peekReset(ctx, req.params.token)));
  router.post('/reset/:token', loginLimit, (req, res) => {
    const u = admin.useReset(ctx, req.params.token, req.body?.password);
    // ce navigateur passe sur le compte réinitialisé (l'ancienne session de l'appareil est fermée)
    destroySession(ctx, req.cookies?.[COOKIE]);
    // 2.7 (A4) : le nouveau mot de passe est enregistré, mais un compte protégé demande encore son code pour se connecter
    const step = startStep(ctx, u, { via: 'reset' });
    if (step) { clearSessionCookie(ctx, res); return res.json({ mfa: step }); }
    setSessionCookie(ctx, res, createSession(ctx, u.id, req.get('user-agent')));
    rememberDevice(ctx, req, res, u.id);
    res.json({ user: moi(u) });
  });

  router.get('/me', user, (req, res) => res.json({ user: moi(req.user), campaigns: campaigns.listCampaigns(ctx, req.user), features: features(ctx) }));
  router.patch('/me', user, (req, res) => res.json({ user: moi(users.updateProfile(ctx, req.user.id, req.body || {})) }));
  router.post('/me/password', loginLimit, user, (req, res) => {
    users.changePassword(ctx, req.user.id, req.body?.current, req.body?.next);
    // déconnecte les autres appareils
    ctx.db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(req.user.id);
    // et les accès accordés à Claude (le connecteur devra se reconnecter) ; un lien de réinitialisation en attente ne sert plus
    ctx.db.prepare('UPDATE oauth_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(new Date().toISOString(), req.user.id);
    ctx.db.prepare('DELETE FROM password_resets WHERE user_id = ? AND used_at IS NULL').run(req.user.id);
    ctx.hub.dropUserEverywhere(req.user.id);
    setSessionCookie(ctx, res, createSession(ctx, req.user.id, req.get('user-agent')));
    res.json({ ok: true });
  });
  router.get('/me/sessions', user, (req, res) => {
    res.json({ items: ctx.db.prepare('SELECT substr(id_hash,1,10) AS ref, created_at AS createdAt, expires_at AS expiresAt, ua FROM auth_sessions WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id) });
  });
  router.delete('/me/sessions/:ref', user, (req, res) => {
    ctx.db.prepare('DELETE FROM auth_sessions WHERE user_id = ? AND substr(id_hash,1,10) = ?').run(req.user.id, str(req.params.ref, { max: 10 }));
    res.json({ ok: true });
  });
  // 3.2 (lot 8, QA11) : en local seulement (serveur.mjs etat, sonde de santé du conteneur), résumé de la sonde de production
  router.get('/health', (req, res) => {
    const sonde = estLocal(req) ? resumeSonde(ctx) : null;
    res.json({ ok: true, version: ctx.version, ...(sonde ? { probe: sonde } : {}) });
  });
}

/** Fonctions disponibles sur ce serveur (le client masque le reste). */
export function features(ctx) {
  return {
    mcp: true,
    ai: !!ctx.config.anthropicKey || 'byok',
    push: !!(ctx.config.vapidPublic && ctx.config.vapidPrivate),
    mail: !!ctx.config.smtpUrl, // courriels facultatifs (2.7, A6)
    vapidPublicKey: ctx.config.vapidPublic || null,
    srd: true,
    baseUrl: ctx.config.baseUrl,
    version: ctx.version,
    usage: usageOn(ctx), // 3.2 (lot 8, AD9) : mesures d'usage anonymes permises par l'administrateur
    spotify: !!ctx.config.spotifyClientId, // 4.0 (musique) : comptes Spotify liables (SPOTIFY_CLIENT_ID réglé)
    // 3.2 (AD10) : identité de l'instance (nom, emblème, couleurs) pour le titre et la marque de l'appli
    identity: pourFonctions(ctx),
  };
}

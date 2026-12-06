// Courriels facultatifs (2.7, A6) : sans SMTP_URL, seule GET /mail/status existe (réponse { enabled: false }) ;
// aucune autre route n'est montée et rien n'est envoyé. Avec SMTP_URL : adresse vérifiée et préférences du membre,
// mot de passe oublié, lien de vérification, désinscription, invitation par courriel, courriel d'essai.
import * as mails from '../services/courriels.js';
import { mailOn } from '../services/mail.js';
import { needConfirm } from '../services/admin.js';
import { loginLimit as sharedLoginLimit, ipKeyOf } from '../lib/login-limit.js';
import { langOf, tr } from '../lib/i18n.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  // écran de connexion (avant toute session) : faut-il proposer « Mot de passe oublié ? »
  router.get('/mail/status', (_req, res) => res.json({ enabled: mailOn(ctx) }));
  if (!mailOn(ctx)) return;

  // routes qui vérifient un jeton ou un mot de passe : même compteur d'échecs par IP que la connexion
  const tokenLimit = sharedLoginLimit(ctx, (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: tr('Trop de tentatives. Réessaie dans une minute.', langOf(req)) } }));
  const ip = (req) => ({ ip: ipKeyOf(req) });

  // ---- adresse et préférences du membre (jamais montrées aux autres membres)
  router.get('/me/mail', user, (req, res) => res.json(mails.mailInfo(ctx, req.user.id)));
  router.post('/me/mail/address', tokenLimit, user, (req, res) => res.json(mails.requestAddress(ctx, req.user.id, req.body || {}, ip(req))));
  router.post('/me/mail/resend', user, (req, res) => res.json(mails.resendVerification(ctx, req.user.id, ip(req))));
  router.delete('/me/mail/address', user, (req, res) => res.json(mails.removeAddress(ctx, req.user.id)));
  router.patch('/me/mail/prefs', user, (req, res) => res.json(mails.setPrefs(ctx, req.user.id, req.body || {})));

  // ---- liens reçus par courriel (pages publiques #/courriel/<jeton> et #/desinscription/<jeton>)
  router.post('/mail/verify', tokenLimit, (req, res) => res.json(mails.verifyAddress(ctx, req.body?.token)));
  router.get('/mail/unsubscribe/:token', tokenLimit, (req, res) => res.json(mails.peekUnsubscribe(ctx, req.params.token)));
  router.post('/mail/unsubscribe', tokenLimit, (req, res) => res.json(mails.unsubscribe(ctx, req.body?.token)));

  // ---- mot de passe oublié : même réponse que le compte existe ou non (limite par IP : 429 pour tous)
  router.post('/auth/forgot', (req, res) => res.json(mails.forgotPassword(ctx, req.body?.login, ip(req))));

  // ---- invitation : le MJ envoie le lien qu'il vient de créer à une adresse (non gardée)
  router.post('/campaigns/:cid/invites/send', user, actor, (req, res) => res.json(mails.sendInvite(ctx, req.actor, req.body || {})));

  // ---- administration : courriel d'essai à soi-même (journalisé)
  router.post('/admin/mail/test', user, ctx.mw.admin, async (req, res) => { needConfirm(req.body); res.json(await mails.sendTest(ctx, req.user, langOf(req))); });
}

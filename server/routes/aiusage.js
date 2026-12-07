// Suivi de l'IA dans l'appli et de son coût estimé (2.8, lot 7, A9) — services/aiusage.js.
//  - tout compte : sa consommation, toutes campagnes et toutes clés (GET /me/ai-usage) ;
//  - MJ de la campagne : la consommation de la campagne sur les clés partagées, par membre et par mois, et son plafond
//    mensuel (requêtes ou coût estimé) ; la clé personnelle d'un joueur n'y apparaît jamais ;
//  - administrateur : tout le serveur, une campagne même sans en être membre, la table des prix (journalisée).
import * as aiusage from '../services/aiusage.js';
import { needConfirm } from '../services/admin.js';

export default function (router, ctx) {
  const { user, admin: A, actor } = ctx.mw;
  const confirmed = (req) => { needConfirm(req.body); return req.body; };
  const months = (req) => ({ months: req.query.months });

  router.get('/me/ai-usage', user, (req, res) => res.json(aiusage.mine(ctx, req.user, months(req))));

  router.get('/campaigns/:cid/ai-usage', user, actor, (req, res) => res.json(aiusage.campaignView(ctx, req.actor, months(req))));
  router.put('/campaigns/:cid/ai-cap', user, actor, (req, res) => res.json(aiusage.setGmCap(ctx, req.actor, req.body || {})));

  router.get('/admin/ai-usage', A, (req, res) => res.json(aiusage.serverView(ctx, months(req))));
  router.get('/admin/campaigns/:cid/ai-usage', A, (req, res) => {
    aiusage.assertCampaign(ctx, req.params.cid);
    res.json(aiusage.campaignView(ctx, { user: req.user, userId: req.user.id, campaignId: req.params.cid, role: null, isGm: false }, months(req)));
  });
  router.get('/admin/ai-prices', A, (req, res) => res.json(aiusage.prices(ctx)));
  router.put('/admin/ai-prices/:model', A, (req, res) => res.json(aiusage.setPrice(ctx, req.user, req.params.model, confirmed(req))));
  router.post('/admin/ai-prices/:model/reset', A, (req, res) => { confirmed(req); res.json(aiusage.resetPrice(ctx, req.user, req.params.model)); });
}

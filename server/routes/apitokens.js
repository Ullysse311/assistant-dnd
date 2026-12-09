// Jetons d'API personnels (3.1, lot 7, BK6) : le membre crée, voit et révoque ses jetons (Réglages → Jetons d'API) ;
// l'administrateur voit tous les jetons, en révoque un, ou les coupe tous (Réglages → Administration). Les jetons servent
// à /api/v1 (server/api-v1/), jamais aux routes de l'appli.
import * as apitokens from '../services/apitokens.js';

export default function (router, ctx) {
  const { user, admin } = ctx.mw;
  router.get('/me/api-tokens', user, (req, res) => res.json(apitokens.listMine(ctx, req.user)));
  // la réponse porte le jeton en clair (seule fois) : jamais gardée pour le rejeu (lib/http.js, SECRET_WRITES)
  router.post('/me/api-tokens', user, (req, res) => res.status(201).json(apitokens.create(ctx, req.user, req.body || {})));
  router.delete('/me/api-tokens/:id', user, (req, res) => res.json(apitokens.revokeMine(ctx, req.user, req.params.id)));
  router.get('/admin/api-tokens', user, admin, (req, res) => res.json(apitokens.adminList(ctx)));
  router.post('/admin/api-tokens/:id/revoke', user, admin, (req, res) => res.json(apitokens.adminRevoke(ctx, req.user, req.params.id, req.body || {})));
  router.put('/admin/api-tokens/policy', user, admin, (req, res) => res.json(apitokens.setTokensEnabled(ctx, req.user, req.body || {})));
}

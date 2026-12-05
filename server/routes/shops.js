// Marchand : acheter dans une boutique du MJ pour un de ses personnages, et annuler son achat (services/shops.js).
import * as shops from '../services/shops.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.post('/campaigns/:cid/shops/:id/buy', user, actor, async (req, res) => res.json(await shops.buy(ctx, req.actor, req.params.id, req.body || {})));
  router.post('/campaigns/:cid/shops/:id/refund', user, actor, async (req, res) => res.json(await shops.refund(ctx, req.actor, req.params.id, req.body || {})));
}

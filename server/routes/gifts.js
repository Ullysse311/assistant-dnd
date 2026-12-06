// « Donner à… » (2.4, J4) : dons d'objets ou d'argent entre personnages de joueurs (services/gifts.js)
import * as gifts from '../services/gifts.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/gifts', user, actor, (req, res) => res.json({ items: gifts.list(ctx, req.actor) }));
  router.post('/campaigns/:cid/gifts', user, actor, async (req, res) => res.status(201).json(await gifts.offer(ctx, req.actor, req.body || {})));
  router.post('/campaigns/:cid/gifts/:id/accept', user, actor, async (req, res) => res.json(await gifts.accept(ctx, req.actor, req.params.id, req.body || {})));
  router.post('/campaigns/:cid/gifts/:id/decline', user, actor, async (req, res) => res.json(await gifts.decline(ctx, req.actor, req.params.id)));
  router.post('/campaigns/:cid/gifts/:id/cancel', user, actor, async (req, res) => res.json(await gifts.cancel(ctx, req.actor, req.params.id)));
  router.post('/campaigns/:cid/gifts/:id/return', user, actor, async (req, res) => res.json(await gifts.giveBack(ctx, req.actor, req.params.id)));
}

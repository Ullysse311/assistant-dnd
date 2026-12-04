// Butin : « Prendre » un objet d'un butin lisible pour un de ses personnages, et le rendre (QA joueur J-36)
import * as loot from '../services/loottake.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.post('/campaigns/:cid/loot/:id/take', user, actor, (req, res) => res.json(loot.take(ctx, req.actor, req.params.id, req.body || {})));
  router.post('/campaigns/:cid/loot/:id/untake', user, actor, (req, res) => res.json(loot.untake(ctx, req.actor, req.params.id, req.body || {})));
}

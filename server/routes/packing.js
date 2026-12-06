// Préparer l'expédition (2.4, J2) : la liste commune des inscrits, « J'apporte », durée et besoins (services/packing.js)
import * as packing from '../services/packing.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/expeditions/:id/packing', user, actor, (req, res) => res.json(packing.view(ctx, req.actor, req.params.id)));
  router.post('/campaigns/:cid/expeditions/:id/packing/pledge', user, actor, (req, res) => res.json(packing.pledge(ctx, req.actor, req.params.id, req.body || {})));
  router.post('/campaigns/:cid/expeditions/:id/packing/setup', user, actor, (req, res) => res.json(packing.setup(ctx, req.actor, req.params.id, req.body || {})));
}

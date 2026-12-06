// Carte de région vivante (2.4, M5) : routes des expéditions case par case, cases découvertes, danger et événements
// des cases (services/region.js, logique dans shared/region.js)
import * as region from '../services/region.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/entries/:id/region', user, actor, (req, res) => res.json(region.get(ctx, req.actor, req.params.id)));
  router.post('/campaigns/:cid/entries/:id/region', user, actor, (req, res) => res.json(region.op(ctx, req.actor, req.params.id, req.body || {})));
}

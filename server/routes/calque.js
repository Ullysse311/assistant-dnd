// 4.3 (chantier cartographes) : la « Carte des joueurs », calque tracé de mémoire par les membres par-dessus une carte
// (services/calque.js, logique dans shared/calque.js)
import * as calque from '../services/calque.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/entries/:id/calque', user, actor, (req, res) => res.json(calque.get(ctx, req.actor, req.params.id)));
  router.post('/campaigns/:cid/entries/:id/calque', user, actor, (req, res) => res.json(calque.op(ctx, req.actor, req.params.id, req.body || {})));
}

// Hubs de navigation (3.0, UX2) : résumé des rubriques d'un hub en une requête (services/hubs.js).
import * as hubs from '../services/hubs.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/hubs/:space', user, actor, (req, res) => res.json(hubs.summary(ctx, req.actor, req.params.space, String(req.query?.seen || ''))));
}

// Corbeille unique de la campagne (3.0, UX6) : voir server/services/corbeille.js (droits, 30 jours, vidage de nuit).
import * as corbeille from '../services/corbeille.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const base = '/campaigns/:cid/trash';
  router.get(base, user, actor, (req, res) => res.json(corbeille.list(ctx, req.actor, req.query)));
  router.post(`${base}/empty`, user, actor, (req, res) => res.json(corbeille.empty(ctx, req.actor, req.body || {})));
  router.post(`${base}/:id/restore`, user, actor, (req, res) => res.json(corbeille.restore(ctx, req.actor, req.params.id)));
  router.delete(`${base}/:id`, user, actor, (req, res) => res.json(corbeille.purge(ctx, req.actor, req.params.id)));
}

// Personnages prétirés (3.2, lot 9, JO8) : liste, marquer, prendre, reprendre (ou rendre), donner pour de bon.
// Toutes les règles sont dans services/pretires.js (droits, un seul preneur, rôle de l'invité inchangé).
import * as pretires from '../services/pretires.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const B = '/campaigns/:cid/pregens';
  router.get(B, user, actor, (req, res) => res.json(pretires.list(ctx, req.actor)));
  router.post(`${B}/:id/mark`, user, actor, (req, res) => res.json(pretires.mark(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${B}/:id/take`, user, actor, (req, res) => res.json(pretires.take(ctx, req.actor, req.params.id)));
  router.post(`${B}/:id/release`, user, actor, (req, res) => res.json(pretires.release(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${B}/:id/give`, user, actor, (req, res) => res.json(pretires.give(ctx, req.actor, req.params.id)));
}

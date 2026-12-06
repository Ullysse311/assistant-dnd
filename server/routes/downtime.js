// Intermèdes entre les sorties (2.4, J1) : déclarer, continuer, retirer (joueur) ; valider ou refuser (MJ) (services/downtime.js)
import * as downtime from '../services/downtime.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/downtime/rules', user, actor, (req, res) => res.json(downtime.rules(ctx, req.actor)));
  router.post('/campaigns/:cid/downtime', user, actor, (req, res) => res.status(201).json(downtime.declare(ctx, req.actor, req.body || {})));
  router.post('/campaigns/:cid/downtime/:id/resume', user, actor, (req, res) => res.json(downtime.resume(ctx, req.actor, req.params.id, req.body || {})));
  router.post('/campaigns/:cid/downtime/:id/cancel', user, actor, (req, res) => res.json(downtime.cancel(ctx, req.actor, req.params.id)));
  router.post('/campaigns/:cid/downtime/:id/review', user, actor, async (req, res) => res.json(await downtime.review(ctx, req.actor, req.params.id, req.body || {})));
}

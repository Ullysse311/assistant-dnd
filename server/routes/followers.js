// Suivants et mercenaires (2.9, M12) : engager, régler, paiements avec l'accord du payeur, fin de sortie, moral
// (règle maison) ; droits vérifiés par services/followers.js.
import * as followers from '../services/followers.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const B = '/campaigns/:cid/followers';
  router.get(B, user, actor, (req, res) => res.json(followers.list(ctx, req.actor, { expedition: req.query.expedition, group: req.query.group === '1' || req.query.group === 'true', defaults: req.query.defaults === '1' })));
  router.post(B, user, actor, (req, res) => res.status(201).json(followers.hire(ctx, req.actor, req.body || {})));
  // fin de sortie et moral de toute la troupe (avant /:id)
  router.get(`${B}/settlement`, user, actor, (req, res) => res.json(followers.settlement(ctx, req.actor, { expedition: req.query.expedition })));
  router.post(`${B}/settle`, user, actor, (req, res) => res.json(followers.settle(ctx, req.actor, req.body || {})));
  router.post(`${B}/morale`, user, actor, (req, res) => res.json(followers.moraleAll(ctx, req.actor, req.body || {})));
  router.get(`${B}/:id`, user, actor, (req, res) => res.json(followers.get(ctx, req.actor, req.params.id)));
  router.patch(`${B}/:id`, user, actor, (req, res) => res.json(followers.update(ctx, req.actor, req.params.id, req.body || {})));
  router.delete(`${B}/:id`, user, actor, (req, res) => res.json(followers.remove(ctx, req.actor, req.params.id)));
  router.post(`${B}/:id/act`, user, actor, (req, res) => res.json(followers.act(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${B}/:id/pay`, user, actor, (req, res) => res.json(followers.requestPay(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${B}/:id/dues/:due/answer`, user, actor, async (req, res) => res.json(await followers.answerDue(ctx, req.actor, req.params.id, req.params.due, req.body || {})));
  router.post(`${B}/:id/dues/:due/cancel`, user, actor, (req, res) => res.json(followers.cancelDue(ctx, req.actor, req.params.id, req.params.due)));
  router.post(`${B}/:id/rehire`, user, actor, (req, res) => res.json(followers.rehire(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${B}/:id/morale`, user, actor, (req, res) => res.json(followers.morale(ctx, req.actor, req.params.id, req.body || {})));
}

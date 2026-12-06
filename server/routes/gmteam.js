// 2.6 (M13) Plusieurs MJ par campagne : MJ d'une expédition (MJ de la campagne ou MJ invité le temps d'une sortie),
// espace MJ de la sortie, notes de sortie, soirée de la sortie et passation. Chaque geste est vérifié par
// services/gmteam.js ; la portée du MJ invité est calculée par lib/perms.js (actorFor).
import * as gmteam from '../services/gmteam.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const base = '/campaigns/:cid/expeditions/:id';
  router.get(`${base}/gm`, user, actor, (req, res) => res.json(gmteam.view(ctx, req.actor, req.params.id)));
  router.post(`${base}/gm`, user, actor, (req, res) => res.json(gmteam.setLead(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${base}/notes`, user, actor, (req, res) => res.status(201).json(gmteam.addNote(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${base}/handover`, user, actor, (req, res) => res.json(gmteam.writeHandover(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${base}/session`, user, actor, (req, res) => res.status(201).json(gmteam.startSession(ctx, req.actor, req.params.id, req.body || {})));
}

// Retours de la table sur l'appli (4.3, rail ; services/retours.js) : deux questions après une session, « Signaler un
// souci » (tout compte connecté), lecture et gestes réservés à l'administrateur complet (aucune portée déléguée :
// lib/roles-admin.js ne rattache pas /admin/app-feedback).
import * as retours from '../services/retours.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const A = ctx.mw.admin;
  router.get('/campaigns/:cid/app-feedback', user, actor, (req, res) => res.json(retours.demande(ctx, req.actor)));
  router.post('/campaigns/:cid/app-feedback', user, actor, (req, res) => res.status(201).json(retours.repondre(ctx, req.actor, req.body || {})));
  router.post('/app-feedback/report', user, (req, res) => res.status(201).json(retours.signaler(ctx, req.user, req.body || {})));
  router.get('/admin/app-feedback', A, (req, res) => res.json(retours.lister(ctx, { limit: req.query.limit })));
  router.post('/admin/app-feedback/seen', A, (req, res) => res.json(retours.marquerLus(ctx, req.body?.ids === 'all' ? 'all' : req.body?.ids)));
  router.post('/admin/app-feedback/:id/remove', A, (req, res) => res.json(retours.supprimer(ctx, req.params.id)));
}

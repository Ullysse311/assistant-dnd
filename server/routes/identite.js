// 3.2 (lot 8, AD10) : identité de l'instance (services/identite.js). GET /instance : public (écran de connexion,
// page d'accueil facultative) ; /admin/identity : administrateur complet seul (lib/roles-admin.js) ; présence d'une
// campagne sur la page d'accueil : son MJ.
import * as identite from '../services/identite.js';
import { needConfirm } from '../services/admin.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const A = ctx.mw.admin;
  router.get('/instance', (req, res) => { res.set('Cache-Control', 'no-cache'); res.json(identite.publique(ctx)); });
  router.get('/admin/identity', A, (req, res) => res.json(identite.reglages(ctx)));
  router.put('/admin/identity', A, (req, res) => { needConfirm(req.body); res.json(identite.regler(ctx, req.user, req.body || {})); });
  router.get('/campaigns/:cid/public-listing', user, actor, (req, res) => res.json(identite.vitrine(ctx, req.actor)));
  router.put('/campaigns/:cid/public-listing', user, actor, (req, res) => res.json(identite.reglerVitrine(ctx, req.actor, req.body || {})));
}

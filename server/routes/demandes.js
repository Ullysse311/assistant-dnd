// 3.2 (lot 8, AD7) : demandes d'accès des MJ (services/demandes-acces.js). Le demandeur : tout compte connecté qui n'a
// pas encore le droit de créer ses campagnes ; l'administration : administrateur complet ou co-administrateur
// « campagnes » (ctx.mw.admin, lib/roles-admin.js) ; toute réponse exige { confirm: true }.
import * as demandes from '../services/demandes-acces.js';
import { needConfirm } from '../services/admin.js';

export default function (router, ctx) {
  const { user } = ctx.mw;
  const A = ctx.mw.admin;
  router.get('/me/access-request', user, (req, res) => res.json(demandes.mine(ctx, req.user)));
  router.post('/me/access-request', user, (req, res) => res.status(201).json(demandes.submit(ctx, req.user, req.body || {})));
  router.post('/me/access-request/:id/cancel', user, (req, res) => res.json(demandes.cancel(ctx, req.user, req.params.id)));

  router.get('/admin/access-requests', A, (req, res) => res.json(demandes.list(ctx)));
  router.post('/admin/access-requests/:id/accept', A, (req, res) => { needConfirm(req.body); res.json(demandes.accept(ctx, req.user, req.params.id, req.body || {})); });
  router.post('/admin/access-requests/:id/refuse', A, (req, res) => { needConfirm(req.body); res.json(demandes.refuse(ctx, req.user, req.params.id, req.body || {})); });
}

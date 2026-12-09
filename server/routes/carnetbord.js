// Carnet de bord du MJ (3.2, lot 10, MJ7) et équilibre des projecteurs (MJ8) : MJ de la campagne seulement.
// Toutes les règles sont dans services/carnetbord.js et services/projecteurs.js.
import * as carnetbord from '../services/carnetbord.js';
import * as projecteurs from '../services/projecteurs.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/logbook', user, actor, (req, res) => res.json(carnetbord.view(ctx, req.actor, { session: req.query.session ? String(req.query.session) : undefined })));
  router.post('/campaigns/:cid/logbook', user, actor, (req, res) => res.status(201).json(carnetbord.add(ctx, req.actor, req.body || {})));
  router.patch('/campaigns/:cid/logbook/:id', user, actor, (req, res) => res.json(carnetbord.update(ctx, req.actor, req.params.id, req.body || {})));
  router.delete('/campaigns/:cid/logbook/:id', user, actor, (req, res) => res.json(carnetbord.remove(ctx, req.actor, req.params.id)));
  router.get('/campaigns/:cid/spotlight', user, actor, (req, res) => res.json(projecteurs.view(ctx, req.actor, { sessions: req.query.sessions })));
}

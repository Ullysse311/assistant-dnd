// Rétrospective « La saison » (3.2, lot 9, VP14 ; services/saison.js) : agrégats calculés avec les droits du lecteur,
// et annonce du MJ aux membres (une notification, d'un geste).
import * as saison from '../services/saison.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/season', user, actor, (req, res) => res.json(saison.saison(ctx, req.actor, { year: req.query.year })));
  router.post('/campaigns/:cid/season/announce', user, actor, (req, res) => res.json(saison.annoncer(ctx, req.actor, req.body || {})));
}

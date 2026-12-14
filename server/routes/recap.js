// Bilan de la soirée (récapitulatif) et statistiques de la compagnie (services/recap.js)
import * as recap from '../services/recap.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/recaps', user, actor, (req, res) => res.json({ items: recap.list(ctx, req.actor, { limit: req.query.limit }) }));
  router.get('/campaigns/:cid/sessions/:id/recap', user, actor, (req, res) => res.json(recap.get(ctx, req.actor, req.params.id)));
  // MJ (4.2 : ou joueur d'une campagne tenue par les joueurs, geste « bilan ») : lignes retirées et écran de table
  router.put('/campaigns/:cid/sessions/:id/recap', user, actor, (req, res) => res.json(recap.setCard(ctx, req.actor, req.params.id, req.body || {})));
  // MJ (ou joueur d'une campagne entre joueurs) : publier (ou mettre à jour) le bilan dans le journal
  router.post('/campaigns/:cid/sessions/:id/recap/publish', user, actor, (req, res) => res.status(201).json(recap.publish(ctx, req.actor, req.params.id)));
  router.get('/campaigns/:cid/party-stats', user, actor, (req, res) => res.json(recap.partyStats(ctx, req.actor)));
}

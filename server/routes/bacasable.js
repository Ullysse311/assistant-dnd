// Campagne d'essai (3.2, lot 10, UX7 ; services/bacasable.js) : chaque compte ouvre, guide et supprime SA campagne
// d'essai ; rien n'est demandé à l'administrateur. Les écritures passent par l'intergiciel commun (rejeu sûr).
import * as bac from '../services/bacasable.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/me/sandbox', user, (req, res) => res.json(bac.etat(ctx, req.user)));
  router.post('/me/sandbox', user, async (req, res) => res.status(201).json(await bac.creer(ctx, req.user, req.body || {})));
  router.delete('/me/sandbox', user, (req, res) => res.json(bac.supprimer(ctx, req.user)));
  router.put('/campaigns/:cid/sandbox', user, actor, (req, res) => res.json(bac.cocher(ctx, req.actor, req.body || {})));
}

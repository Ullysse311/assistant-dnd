// 4.3 (plans-peuples) : « Peupler ce donjon » (brouillon relu par le MJ puis ouvert en jeu), zones qui réagissent quand
// un personnage entre dans une salle, « Remplir les Marches » sur une carte de région (services/peuplement.js ; logique
// dans shared/peuplement.js et shared/points-interet.js). MJ de la campagne seulement.
import * as peuplement from '../services/peuplement.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/entries/:id/peuplement', user, actor, (req, res) => res.json(peuplement.get(ctx, req.actor, req.params.id)));
  router.post('/campaigns/:cid/entries/:id/peuplement', user, actor, async (req, res) => res.json(await peuplement.op(ctx, req.actor, req.params.id, req.body || {})));
  router.post('/campaigns/:cid/entries/:id/marches', user, actor, (req, res) => res.json(peuplement.marches(ctx, req.actor, req.params.id, req.body || {})));
}

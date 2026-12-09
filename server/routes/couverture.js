// Couverture de campagne (3.2, lot 9, VP10) : ce que montre l'accueil en couverture de livre (services/couverture.js).
import { couverture } from '../services/couverture.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  // tous les membres (invité compris) ; seulement ce qui est publié à la table, avec les droits du lecteur
  router.get('/campaigns/:cid/couverture', user, actor, (req, res) => res.json(couverture(ctx, req.actor)));
}

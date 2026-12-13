// Accueil des campagnes (4.0.2, chantier accueil-campagnes ; services/hall.js) : de quoi habiller chaque carte de l'écran
// « Campagnes », calculé avec les droits du compte dans chacune de ses campagnes.
import { hall } from '../services/hall.js';

export default function (router, ctx) {
  const { user } = ctx.mw;
  router.get('/me/hall', user, (req, res) => res.json(hall(ctx, req.user)));
}

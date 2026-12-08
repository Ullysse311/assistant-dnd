// Atlas à plusieurs niveaux (3.1, lot 6, MJ5) : cartes lisibles, niveaux et repères qui mènent de l'une à l'autre, tels
// que le lecteur les voit (règles dans services/atlas.js).
import * as atlas from '../services/atlas.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  // ?carte=<id> : ajoute le fil d'Ariane de cette carte (chemin depuis une carte la plus large)
  router.get('/campaigns/:cid/atlas', user, actor, (req, res) => res.json(atlas.graphe(ctx, req.actor, { carte: typeof req.query?.carte === 'string' ? req.query.carte : '' })));
}

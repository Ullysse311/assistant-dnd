// Fiches des versions de règles de 2014 (2.10, chantier T4) : catalogue de la version de la campagne pour la création
// guidée et la montée de niveau (la création elle-même passe par POST …/characters avec { classic: choix }).
import * as classic from '../services/classic.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  // ?only=sheets : réglage des dons et fiches par version seulement (écran des réglages du MJ), sans le catalogue
  router.get('/campaigns/:cid/classic', user, actor, async (req, res) => res.json(await classic.overview(ctx, req.actor, { light: req.query?.only === 'sheets' })));
}

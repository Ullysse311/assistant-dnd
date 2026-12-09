// Annonces vers Discord (3.2, lot 10, BK9) : état, aperçu du texte exact, envoi confirmé (services/discord.js)
import * as discord from '../services/discord.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  // module éteint : « non configuré » pour l'interface (aucun bouton), l'aperçu et l'envoi sont refusés (module_off)
  router.get('/campaigns/:cid/discord', user, actor, (req, res) => res.json(discord.status(ctx, req.actor)));
  router.get('/campaigns/:cid/discord/preview', user, actor, (req, res) => res.json(discord.preview(ctx, req.actor, {
    event: req.query.event, id: req.query.id, variant: req.query.variant, lang: req.query.lang,
  })));
  router.post('/campaigns/:cid/discord', user, actor, async (req, res) => res.json(await discord.post(ctx, req.actor, req.body || {})));
}

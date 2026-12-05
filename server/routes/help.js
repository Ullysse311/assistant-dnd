// Aide intégrée : index des guides selon le compte, nouveautés de la version, premiers pas de la campagne
import * as help from '../services/help.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  // guides lisibles par ce compte (sections Markdown), dans sa langue ou celle demandée, et nouveautés
  router.get('/help', user, (req, res) => {
    res.set('Cache-Control', 'private, no-cache');
    res.json(help.helpIndex(ctx, req.user, help.langFor(req.user, req.query.lang)));
  });
  // « Premiers pas » de l'acteur dans la campagne : cases cochées d'après ce qui a été fait
  router.get('/campaigns/:cid/first-steps', user, actor, (req, res) => res.json(help.firstStepsOf(ctx, req.actor)));
}

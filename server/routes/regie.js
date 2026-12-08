// Régie de l'écran de table (3.0, lot 4, chantier ecran-cinema : MJ1) : état et gestes du MJ, aperçu de ce que montre
// l'écran, niveau de la voix pendant qu'un PNJ parle. MJ seulement (services/regie.js, services/display.js preview).
import * as regie from '../services/regie.js';
import * as display from '../services/display.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  // ce qui réagit tout seul (combat, soirée lancée, niveau gagné) : branché une fois sur le hub du serveur
  regie.install(ctx);
  router.get('/campaigns/:cid/regie', user, actor, (req, res) => res.json(regie.view(ctx, req.actor)));
  router.post('/campaigns/:cid/regie', user, actor, (req, res) => res.json(regie.command(ctx, req.actor, req.body || {})));
  // miniature de la régie : l'état de l'écran de table calculé avec son acteur fictif (mêmes filtres)
  router.get('/campaigns/:cid/regie/apercu', user, actor, (req, res) => {
    res.set({ 'Cache-Control': 'no-store' });
    res.json(display.preview(ctx, req.actor));
  });
  // ouverture de la soirée (VP25) pour tout membre : « Précédemment… » et lieu de départ, publiés au groupe seulement
  router.get('/campaigns/:cid/regie/ouverture', user, actor, (req, res) => res.json(regie.opening(ctx, req.actor)));
  // niveau de la voix du MJ (0 à 1, calculé sur son appareil) relayé aux seuls écrans de table, jamais gardé
  router.post('/campaigns/:cid/regie/voix', user, actor, (req, res) => res.json(regie.voice(ctx, req.actor, req.body || {})));
}

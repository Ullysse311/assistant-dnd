// Temps réel v2 (2.13, BK1) : présence (écran, « … écrit ») et gestes en direct sur la carte (services/presence.js).
// Rien n'est stocké ; tout part en événements éphémères du flux (presence, live), filtrés pour chaque connexion.
import * as presence from '../services/presence.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  presence.install(ctx);
  router.post('/campaigns/:cid/presence', user, actor, (req, res) => res.json(presence.update(ctx, req.actor, req.body || {})));
  router.post('/campaigns/:cid/entries/:id/board/live', user, actor, (req, res) => res.json(presence.live(ctx, req.actor, req.params.id, req.body || {})));
}

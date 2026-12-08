// Wiki écrit à plusieurs en direct (3.1, lot 6, BK8) : rejoindre l'édition d'une entrée, envoyer ses opérations et son
// curseur, quitter (services/coedition.js). Les autres éditeurs reçoivent l'événement éphémère « coedit » du flux.
import * as coedition from '../services/coedition.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  coedition.install(ctx);
  router.post('/campaigns/:cid/entries/:id/coedit/join', user, actor, (req, res) => res.json(coedition.rejoindre(ctx, req.actor, req.params.id, req.body || {})));
  router.post('/campaigns/:cid/entries/:id/coedit/ops', user, actor, (req, res) => res.json(coedition.operations(ctx, req.actor, req.params.id, req.body || {})));
  router.post('/campaigns/:cid/entries/:id/coedit/leave', user, actor, (req, res) => res.json(coedition.quitter(ctx, req.actor, req.params.id, req.body || {})));
}

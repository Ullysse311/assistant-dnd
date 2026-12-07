// Conduite de séance en scènes (2.9, M10) : plans de séance, plan de la soirée en cours, gestes de conduite, glissement
// vers la soirée suivante, indices à placer, lieu ou PNJ sur l'écran de table, bilan d'une soirée (MJ).
// Toutes les règles sont dans services/scenes.js (REST et connecteur appellent les mêmes fonctions).
import * as scenes from '../services/scenes.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const B = '/campaigns/:cid/scenes';
  router.get(B, user, actor, (req, res) => res.json(scenes.list(ctx, req.actor, { all: req.query.all === '1' })));
  router.post(B, user, actor, (req, res) => res.status(201).json(scenes.create(ctx, req.actor, req.body || {})));
  // plan de la soirée en cours (panneau « Scène en cours ») ; indices à placer ; plans d'une soirée (bilan)
  router.get(`${B}/current`, user, actor, (req, res) => res.json(scenes.current(ctx, req.actor)));
  router.get(`${B}/clues`, user, actor, (req, res) => res.json(scenes.clues(ctx, req.actor)));
  router.put(`${B}/clues/:id`, user, actor, (req, res) => res.json(scenes.placeClueIn(ctx, req.actor, req.params.id, req.body || {})));
  router.get(`${B}/session/:sid`, user, actor, (req, res) => res.json(scenes.forSession(ctx, req.actor, req.params.sid)));
  router.get(`${B}/:id`, user, actor, (req, res) => res.json(scenes.get(ctx, req.actor, req.params.id)));
  router.put(`${B}/:id`, user, actor, (req, res) => res.json(scenes.save(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${B}/:id/ops`, user, actor, (req, res) => res.json(scenes.op(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${B}/:id/slip`, user, actor, (req, res) => res.json(scenes.slip(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${B}/:id/tv`, user, actor, (req, res) => res.json(scenes.showOnTv(ctx, req.actor, req.params.id, req.body || {})));
}

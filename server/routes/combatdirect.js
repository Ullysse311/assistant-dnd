// Combat et soirée en direct (3.0, lot 4) : chuchotements à la table et réactions sur les lignes du fil (JO4),
// difficulté en direct du combat (MJ9, MJ seulement).
// Les ops du combat en direct (monsterAct, react…) passent par la route commune des combats (`…/combats/:id/ops`).
// Toutes les règles sont dans les services (REST et connecteur appelleraient les mêmes fonctions).
import * as chuchotements from '../services/chuchotements.js';
import * as reactionsfil from '../services/reactionsfil.js';
import * as difficulte from '../services/difficulte.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const W = '/campaigns/:cid/whispers';
  router.get(W, user, actor, (req, res) => res.json(chuchotements.list(ctx, req.actor, { sessionId: req.query.session || undefined })));
  router.post(W, user, actor, (req, res) => res.status(201).json(chuchotements.create(ctx, req.actor, req.body || {})));
  router.post(`${W}/:id/messages`, user, actor, (req, res) => res.json(chuchotements.say(ctx, req.actor, req.params.id, req.body?.body)));
  router.post(`${W}/:id/leave`, user, actor, (req, res) => res.json(chuchotements.leave(ctx, req.actor, req.params.id)));
  router.get('/campaigns/:cid/sessions/:id/reactions', user, actor, (req, res) => res.json(reactionsfil.forSession(ctx, req.actor, req.params.id)));
  router.get('/campaigns/:cid/combats/:id/difficulty', user, actor, (req, res) => res.json(difficulte.estimer(ctx, req.actor, req.params.id)));
  router.post('/campaigns/:cid/entries/:id/reactions', user, actor, (req, res) => res.json(reactionsfil.toggle(ctx, req.actor, req.params.id, req.body || {})));
}

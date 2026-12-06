// Outils de sécurité à la table (2.3, M4) : lignes et voiles, carte X, bilan de fin de séance (services/safety.js).
// Ces écritures ne gardent aucune trace de rejeu (Idempotency-Key ignorée, lib/http.js) : rien ne relie un compte à
// une carte X ou à une réponse au bilan.
import * as safety from '../services/safety.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/safety', user, actor, (req, res) => res.json(safety.get(ctx, req.actor)));
  router.put('/campaigns/:cid/safety', user, actor, (req, res) => res.json(safety.setMine(ctx, req.actor, req.body || {})));
  router.post('/campaigns/:cid/safety/x', user, actor, (req, res) => res.json(safety.xCard(ctx, req.actor, { pause: req.body?.pause === true })));
  router.post('/campaigns/:cid/safety/x/seen', user, actor, (req, res) => res.json(safety.xSeen(ctx, req.actor)));
  router.post('/campaigns/:cid/safety/feedback', user, actor, (req, res) => res.json(safety.feedback(ctx, req.actor, req.body || {})));
}

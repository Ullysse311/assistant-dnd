// Sondage éclair à la table (2.8, J8) : poser, voter, fermer, retirer ; sondage du moment et sondages d'une soirée.
// Toutes les règles sont dans services/polls.js (REST et connecteur appellent les mêmes fonctions).
import * as polls from '../services/polls.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const B = '/campaigns/:cid/polls';
  // le sondage du moment (ouvert, sinon fermé il y a moins de deux minutes) d'une soirée en cours
  router.get(`${B}/current`, user, actor, (req, res) => res.json(polls.current(ctx, req.actor, { sessionId: req.query.session || undefined })));
  // ?scope=between (3.2, JO10) : sondages entre deux soirées montrés sur l'accueil (ouverts, puis fermés depuis moins de 3 jours)
  router.get(B, user, actor, (req, res) => res.json({ items: polls.list(ctx, req.actor, { sessionId: req.query.session || undefined, scope: req.query.scope === 'between' ? 'between' : undefined }) }));
  router.post(B, user, actor, (req, res) => res.status(201).json(polls.create(ctx, req.actor, req.body || {})));
  router.get(`${B}/:id`, user, actor, (req, res) => res.json(polls.get(ctx, req.actor, req.params.id)));
  router.post(`${B}/:id/vote`, user, actor, (req, res) => res.json(polls.vote(ctx, req.actor, req.params.id, req.body?.choice)));
  router.post(`${B}/:id/close`, user, actor, (req, res) => res.json(polls.close(ctx, req.actor, req.params.id)));
  router.delete(`${B}/:id`, user, actor, (req, res) => res.json(polls.remove(ctx, req.actor, req.params.id)));
}

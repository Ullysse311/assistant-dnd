// Bibliothèque personnelle du MJ (3.2, lot 10, MJ6) : ce que le compte garde hors de toute campagne (/me/library) ;
// envoyer depuis une campagne et reprendre dans une campagne (/campaigns/:cid/library, MJ de cette campagne).
// Toutes les règles sont dans services/bibliotheque.js.
import * as bibliotheque from '../services/bibliotheque.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/me/library', user, (req, res) => res.json(bibliotheque.list(ctx, req.user, { kind: req.query.kind ? String(req.query.kind) : undefined })));
  router.get('/me/library/:id', user, (req, res) => res.json(bibliotheque.get(ctx, req.user, req.params.id)));
  router.patch('/me/library/:id', user, (req, res) => res.json(bibliotheque.rename(ctx, req.user, req.params.id, req.body || {})));
  router.delete('/me/library/:id', user, (req, res) => res.json(bibliotheque.remove(ctx, req.user, req.params.id)));
  // MJ de la campagne : ce qu'il peut envoyer d'ici, l'envoi (aussi depuis une campagne archivée, lib/archived.js) et la reprise
  router.get('/campaigns/:cid/library', user, actor, (req, res) => res.json(bibliotheque.sources(ctx, req.actor)));
  router.post('/campaigns/:cid/library', user, actor, (req, res) => {
    const r = bibliotheque.send(ctx, req.actor, req.body || {});
    res.status(r.created ? 201 : 200).json(r);
  });
  router.post('/campaigns/:cid/library/:id/take', user, actor, (req, res) => res.status(201).json(bibliotheque.take(ctx, req.actor, req.params.id)));
}

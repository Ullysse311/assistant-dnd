// Entrées : notes, base commune, quêtes, PNJ, lieux, butin…
import * as entries from '../services/entries.js';
import * as board from '../services/board.js';
import { removeEntry } from '../services/entryremove.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const base = '/campaigns/:cid/entries';
  router.get(base, user, actor, (req, res) => res.json(entries.list(ctx, req.actor, req.query)));
  router.post(base, user, actor, (req, res) => res.status(201).json(entries.create(ctx, req.actor, req.body || {})));
  router.get(`${base}/:id`, user, actor, (req, res) => res.json(entries.get(ctx, req.actor, req.params.id)));
  router.patch(`${base}/:id`, user, actor, (req, res) => {
    const ifVersion = req.get('if-match') ?? req.body?.ifVersion;
    res.json(entries.update(ctx, req.actor, req.params.id, req.body || {}, { ifVersion }));
  });
  router.post(`${base}/:id/visibility`, user, actor, (req, res) => res.json(entries.setVisibility(ctx, req.actor, req.params.id, req.body?.visibility, req.body?.acl, { collab: req.body?.collab })));
  router.delete(`${base}/:id`, user, actor, (req, res) => res.json(removeEntry(ctx, req.actor, req.params.id)));
  router.post(`${base}/:id/restore`, user, actor, (req, res) => res.json(entries.restore(ctx, req.actor, req.params.id)));
  router.delete(`${base}/:id/purge`, user, actor, (req, res) => res.json(entries.purge(ctx, req.actor, req.params.id)));
  router.get(`${base}/:id/revisions`, user, actor, (req, res) => res.json({ items: entries.revisions(ctx, req.actor, req.params.id) }));
  router.post(`${base}/:id/links`, user, actor, (req, res) => res.json(entries.link(ctx, req.actor, req.params.id, req.body?.to, req.body?.kind)));
  router.delete(`${base}/:id/links/:to`, user, actor, (req, res) => res.json(entries.unlink(ctx, req.actor, req.params.id, req.params.to, req.query.kind || 'related')));
  router.post(`${base}/:id/comments`, user, actor, (req, res) => res.status(201).json(entries.addComment(ctx, req.actor, req.params.id, req.body?.body)));
  router.delete('/campaigns/:cid/comments/:commentId', user, actor, (req, res) => res.json(entries.deleteComment(ctx, req.actor, req.params.commentId)));
  router.post(`${base}/:id/resolve`, user, actor, (req, res) => res.json(entries.gmResolve(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${base}/:id/vote`, user, actor, (req, res) => res.json(entries.vote(ctx, req.actor, req.params.id, req.body?.value)));
  // plateau de jeu d'une carte (2.2) : jetons, gabarits, réglages ; projeté pour chacun par le serveur
  router.get(`${base}/:id/board`, user, actor, (req, res) => res.json(board.get(ctx, req.actor, req.params.id)));
  router.post(`${base}/:id/board`, user, actor, (req, res) => res.json(board.op(ctx, req.actor, req.params.id, req.body || {})));
}

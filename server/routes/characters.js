// Personnages et actions de jeu
import * as characters from '../services/characters.js';
import * as bonuses from '../services/bonuses.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const base = '/campaigns/:cid/characters';
  router.get(base, user, actor, (req, res) => res.json({ items: characters.list(ctx, req.actor, req.query) }));
  router.post(base, user, actor, async (req, res) => res.status(201).json(await characters.create(ctx, req.actor, req.body || {})));
  router.get(`${base}/:id`, user, actor, (req, res) => res.json(characters.get(ctx, req.actor, req.params.id)));
  router.patch(`${base}/:id`, user, actor, (req, res) => res.json(characters.updateMeta(ctx, req.actor, req.params.id, req.body || {})));
  router.put(`${base}/:id/sheet`, user, actor, (req, res) => res.json(characters.updateSheet(ctx, req.actor, req.params.id, req.body?.sheet, { ifVersion: req.get('if-match') ?? req.body?.ifVersion, label: req.body?.label })));
  router.post(`${base}/:id/actions`, user, actor, async (req, res) => res.json(await characters.applyAction(ctx, req.actor, req.params.id, req.body?.action, req.body?.args || {})));
  router.post(`${base}/:id/undo`, user, actor, (req, res) => res.json(characters.undo(ctx, req.actor, req.params.id)));
  router.get(`${base}/:id/history`, user, actor, (req, res) => res.json({ items: characters.history(ctx, req.actor, req.params.id, req.query) }));
  router.delete(`${base}/:id`, user, actor, (req, res) => res.json(characters.remove(ctx, req.actor, req.params.id)));
  // bonus accordés par le MJ (source 'gm') : le MJ seul les pose ou les retire ; le joueur les lit (et les voit sur sa fiche)
  router.get(`${base}/:id/gm-bonuses`, user, actor, (req, res) => res.json({ items: bonuses.list(ctx, req.actor, req.params.id) }));
  router.post(`${base}/:id/gm-bonuses`, user, actor, (req, res) => res.status(201).json(bonuses.add(ctx, req.actor, req.params.id, req.body || {})));
  router.delete(`${base}/:id/gm-bonuses/:bid`, user, actor, (req, res) => res.json(bonuses.remove(ctx, req.actor, req.params.id, req.params.bid)));
}

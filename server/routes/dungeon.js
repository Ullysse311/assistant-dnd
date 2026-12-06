// Salles de donjon et pièges (2.4, M6 + M8) : catalogue des pièges et pièges maison (MJ), donjon d'une carte (pièges
// posés, écran de table, lancement d'une rencontre) — services/dungeon.js, logique dans shared/traps.js et shared/rooms.js
import * as dungeon from '../services/dungeon.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/traps', user, actor, (req, res) => res.json(dungeon.catalog(ctx, req.actor)));
  router.post('/campaigns/:cid/traps', user, actor, (req, res) => res.status(201).json(dungeon.createTrap(ctx, req.actor, req.body || {})));
  router.put('/campaigns/:cid/traps/:id', user, actor, (req, res) => res.json(dungeon.updateTrap(ctx, req.actor, req.params.id, req.body || {})));
  router.delete('/campaigns/:cid/traps/:id', user, actor, (req, res) => res.json(dungeon.removeTrap(ctx, req.actor, req.params.id)));
  router.get('/campaigns/:cid/entries/:id/dungeon', user, actor, (req, res) => res.json(dungeon.get(ctx, req.actor, req.params.id)));
  router.post('/campaigns/:cid/entries/:id/dungeon', user, actor, async (req, res) => res.json(await dungeon.op(ctx, req.actor, req.params.id, req.body || {})));
}

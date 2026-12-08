// Objets non identifiés (3.1, lot 5, JO11) : le MJ donne, règle, reprend et révèle ; le joueur identifie l'objet de son
// personnage par un moyen que le MJ a laissé ouvert. Droits et projection dans services/objets-inconnus.js.
import * as inconnus from '../services/objets-inconnus.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const base = '/campaigns/:cid/unknown-items';
  router.get(base, user, actor, (req, res) => res.json(inconnus.liste(ctx, req.actor, req.query)));
  router.post('/campaigns/:cid/characters/:id/unknown-items', user, actor, async (req, res) => res.status(201).json(await inconnus.donner(ctx, req.actor, req.params.id, req.body || {})));
  router.patch(`${base}/:uid`, user, actor, async (req, res) => res.json(await inconnus.regler(ctx, req.actor, req.params.uid, req.body || {})));
  router.post(`${base}/:uid/identify`, user, actor, async (req, res) => res.json(await inconnus.reveler(ctx, req.actor, req.params.uid, req.body || {})));
  router.delete(`${base}/:uid`, user, actor, (req, res) => res.json(inconnus.reprendre(ctx, req.actor, req.params.uid)));
}

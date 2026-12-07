// Chronique du personnage (2.8, J7) : la frise lue selon le partage de la fiche (services/chronicle.js). Les ajouts à la
// main passent par l'action « chronicle » du moteur (POST …/characters/:id/actions), réservée au joueur du personnage.
import * as chronicle from '../services/chronicle.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.get('/campaigns/:cid/characters/:id/chronicle', user, actor, (req, res) => res.json(chronicle.get(ctx, req.actor, req.params.id)));
}

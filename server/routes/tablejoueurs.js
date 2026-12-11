// 4.0 (table-joueurs) : campagne tenue par les joueurs (création depuis le hall, organisateurs, bascule vers un MJ et
// retour) et personnages « hors Grimoire » tenus par la table. Droits : services/tablejoueurs.js, perms.peutCommeMj.
import * as tj from '../services/tablejoueurs.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.post('/campaigns/entre-joueurs', user, (req, res) => res.status(201).json(tj.creer(ctx, req.user, req.body || {})));
  router.post('/campaigns/:cid/tenue', user, actor, (req, res) => res.json(tj.basculer(ctx, req.actor, req.body || {})));
  router.patch('/campaigns/:cid/organisateurs', user, actor, (req, res) => res.json(tj.organisateurs(ctx, req.actor, req.body || {})));
  router.post('/campaigns/:cid/hors-grimoire', user, actor, async (req, res) => res.status(201).json(await tj.creerHors(ctx, req.actor, req.body || {})));
  router.patch('/campaigns/:cid/hors-grimoire/:id', user, actor, async (req, res) => res.json(await tj.modifierHors(ctx, req.actor, req.params.id, req.body || {})));
}

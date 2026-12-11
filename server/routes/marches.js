// MJ et Marches (2.0, chantier H) : attribution d'XP par le MJ (journalisée, notifiée), annonce de montée de niveau
// aux jalons, clôture d'expédition avec chroniqueur, matière du rapport d'expédition et lien du rapport.
import * as xp from '../services/xp.js';
import * as marches from '../services/marches.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const base = '/campaigns/:cid';
  // XP : MJ de la campagne seulement (le joueur lit son registre dans sa fiche)
  router.post(`${base}/xp-awards`, user, actor, async (req, res) => res.status(201).json(await xp.award(ctx, req.actor, req.body || {})));
  router.get(`${base}/xp-awards`, user, actor, (req, res) => res.json({ items: xp.journal(ctx, req.actor, req.query), progression: xp.progressionOf(ctx, req.actor.campaignId), playerChanges: req.actor.isGm ? xp.playerChanges(ctx, req.actor) : [] })); // 4.0 (table-joueurs) : journal lu par un joueur d'une campagne entre joueurs, jamais les fiches
  router.delete(`${base}/xp-awards/:id`, user, actor, async (req, res) => res.json(await xp.removeAward(ctx, req.actor, req.params.id)));
  router.post(`${base}/milestones`, user, actor, (req, res) => res.status(201).json(xp.milestone(ctx, req.actor, req.body || {})));
  // expéditions : clôture et chroniqueur, matière du rapport, rapport relié
  router.post(`${base}/expeditions/:id/close`, user, actor, (req, res) => res.json(marches.close(ctx, req.actor, req.params.id, req.body || {})));
  router.get(`${base}/expeditions/:id/report-material`, user, actor, (req, res) => res.json(marches.material(ctx, req.actor, req.params.id)));
  router.post(`${base}/expeditions/:id/report`, user, actor, (req, res) => res.json(marches.linkReport(ctx, req.actor, req.params.id, req.body || {})));
}

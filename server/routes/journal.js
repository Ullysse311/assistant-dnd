// Journal d'événements de la fiche et du combat (3.1, lot 5, BK4) et frise de la fiche (JO5) : lecture selon les droits
// existants (services/journal-fiche.js), gestes du joueur sur sa fiche (services/characters.js : rétablir, revenir).
import * as journal from '../services/journal-fiche.js';
import * as characters from '../services/characters.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const base = '/campaigns/:cid/characters/:id';
  // frise : le joueur du personnage ; le MJ selon ce que le joueur lui montre (état seul : les niveaux)
  router.get(`${base}/timeline`, user, actor, (req, res) => res.json(journal.frise(ctx, req.actor, req.params.id, req.query)));
  router.get(`${base}/timeline/state`, user, actor, (req, res) => res.json(journal.etat(ctx, req.actor, req.params.id, req.query)));
  router.get(`${base}/timeline/compare`, user, actor, async (req, res) => res.json(await journal.comparer(ctx, req.actor, req.params.id, req.query)));
  // revenir à un moment (un seul geste annulable) et rétablir la dernière annulation : le joueur seul
  router.post(`${base}/revert`, user, actor, (req, res) => res.json(characters.revert(ctx, req.actor, req.params.id, req.body || {})));
  router.post(`${base}/redo`, user, actor, (req, res) => res.json(characters.redo(ctx, req.actor, req.params.id)));
  // bilan exact d'un combat et son journal complet (chacun selon ses droits)
  router.get('/campaigns/:cid/combats/:id/report', user, actor, (req, res) => res.json(journal.bilan(ctx, req.actor, req.params.id)));
  router.get('/campaigns/:cid/combats/:id/journal', user, actor, async (req, res) => res.json(await journal.journalCombat(ctx, req.actor, req.params.id, req.query)));
}

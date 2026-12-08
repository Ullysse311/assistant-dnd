// « Pendant ce temps… » (3.1, lot 6, MJ4) : proposition du MJ entre deux sessions (horloges, factions, quêtes, événements
// datés, fêtes du calendrier), brouillon des MJ, publication à la table. Règles dans services/pendant.js.
import * as pendant from '../services/pendant.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  const B = '/campaigns/:cid/pendant';
  // brouillon du MJ (MJ seulement) et dernière publication (tous les membres, selon leurs droits)
  router.get(B, user, actor, (req, res) => res.json(pendant.etat(ctx, req.actor)));
  // propose (ou recalcule) le brouillon du MJ
  router.post(B, user, actor, (req, res) => res.status(201).json(pendant.proposerBrouillon(ctx, req.actor, { lang: req.body?.lang })));
  // valide et publie : les horloges avancent, le texte part à la table
  router.post(`${B}/:id/publier`, user, actor, (req, res) => res.json(pendant.publier(ctx, req.actor, req.params.id, req.body || {})));
}

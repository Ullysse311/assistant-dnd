// 4.0 (table-joueurs-2) : « Après la session » : repérage sans IA dans des notes collées (noms connus, noms nouveaux
// proposés par type), puis création en lot et résumé ajouté au journal de la session. Droits : services/apres-session.js.
import * as apres from '../services/apres-session.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  router.post('/campaigns/:cid/sessions/:id/apres', user, actor, (req, res) => res.json(apres.analyser(ctx, req.actor, req.params.id, req.body || {})));
  router.post('/campaigns/:cid/sessions/:id/apres/creer', user, actor, (req, res) => res.status(201).json(apres.creer(ctx, req.actor, req.params.id, req.body || {})));
}

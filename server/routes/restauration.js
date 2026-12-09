// 3.2 (lot 8, AD3) : restauration ciblée depuis une sauvegarde de l'appli (services/restauration.js). Administrateur
// complet ou co-administrateur « sauvegardes » (ctx.mw.admin, lib/roles-admin.js). L'aperçu n'écrit rien ;
// l'application exige { confirm: true } et fait d'abord une sauvegarde automatique.
import * as restauration from '../services/restauration.js';
import { needConfirm } from '../services/admin.js';

export default function (router, ctx) {
  const A = ctx.mw.admin;
  router.get('/admin/restore/:name', A, async (req, res) => res.json(await restauration.inventaire(ctx, req.params.name, { campaignId: req.query.campaignId ? String(req.query.campaignId) : undefined })));
  router.post('/admin/restore/preview', A, async (req, res) => res.json(await restauration.apercu(ctx, req.user, req.body || {})));
  router.post('/admin/restore/apply', A, async (req, res) => { needConfirm(req.body); res.json(await restauration.restaurer(ctx, req.user, req.body || {})); });
}

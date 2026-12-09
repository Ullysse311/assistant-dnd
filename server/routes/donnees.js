// 3.2 (lot 8, AD8) : données personnelles (services/donnees-perso.js). Export complet du compte connecté (fichier
// JSON) ; registre des traitements et politique de confidentialité types (administrateur complet seul :
// lib/roles-admin.js ne rattache /admin/privacy à aucun rôle délégué) ; réglage du délai de purge et du contact.
import * as donnees from '../services/donnees-perso.js';
import { needConfirm } from '../services/admin.js';

export default function (router, ctx) {
  const { user } = ctx.mw;
  const A = ctx.mw.admin;
  router.get('/me/export', user, (req, res) => {
    const data = donnees.exportCompte(ctx, req.user);
    const nom = `grimoire-mes-donnees-${String(req.user.username).replace(/[^A-Za-z0-9_-]/g, '') || 'compte'}-${data.exportedAt.slice(0, 10)}.json`;
    res.set('Content-Disposition', `attachment; filename="${nom}"`);
    res.set('Cache-Control', 'no-store');
    res.json(data);
  });
  router.get('/admin/privacy', A, (req, res) => res.json(donnees.documents(ctx)));
  router.put('/admin/privacy', A, (req, res) => { needConfirm(req.body); res.json(donnees.regler(ctx, req.user, req.body || {})); });
}

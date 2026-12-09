// Mise à jour vue depuis l'appli (3.2, AD2) : Réglages → Administration → Mise à jour. Lecture seule, administrateurs
// seulement : archives déposées sur le serveur (version, notes), commande exacte à lancer, progression de la bascule et
// commande de retour. L'appli ne lance jamais la mise à jour elle-même (aucun agent sur l'hôte : décision 6 du plan).
import * as maj from '../services/maj.js';
import { langOf } from '../lib/i18n.js';

export default function (router, ctx) {
  router.get('/admin/maj', ctx.mw.admin, (req, res) => res.json(maj.overview(ctx, { lang: langOf(req) })));
}

// Accès des routes de server/routes/visuels.js (4.0, chantier visuels : visuel d'une fiche des règles par campagne,
// propositions des joueurs). Lecture : tout membre (un joueur ne voit que les visuels montrés). Poser, changer, retirer,
// décider, régler : le MJ. Un joueur propose avec SON fichier : le fichier publié du MJ lui est introuvable (404).
// Campagne archivée : écritures refusées par lib/http.js.

/**
 * Visuel neuf posé par le MJ sur le hibours (fichier publié du monde), en paramètre :vid ; écrit par le service (une
 * campagne archivée n'empêche pas la préparation : c'est la requête qui doit être refusée, ou lue).
 */
const visuelNeuf = async (m, f) => {
  const visuels = await m.imp('server/services/visuels.js');
  const { actorFor } = await m.imp('server/lib/perms.js');
  const mj = actorFor(m.ctx, m.comptes.mj, f.cid);
  const v = visuels.create(m.ctx, mj, { kind: 'monstre', ref: 'owlbear', assetId: f.image, alt: 'Hibours de la Forge', showPlayers: true });
  return { params: { vid: v.id } };
};
/** Un joueur ne voit le visuel d'un monstre que si le MJ lui montre ses statistiques (réglage du monde : cachées). */
const STATS_CACHEES = { invite: '404 not_found', joueur: '404 not_found', autre: '404 not_found', mjinv: '404 not_found' };

export default {
  'GET /campaigns/:cid/visuels/icones': { attendu: 'membre' },
  'GET /campaigns/:cid/visuels/propositions': { attendu: 'membre' },
  'PUT /campaigns/:cid/visuels/reglage': { attendu: 'mj', corps: { autoAccept: false } },
  'GET /campaigns/:cid/visuels': { attendu: 'membre' },
  'POST /campaigns/:cid/visuels': {
    attendu: 'ecrivain', ok: 201, sauf: { joueur: '404 not_found', autre: '404 not_found', mjinv: '404 not_found' },
    corps: (f) => ({ kind: 'monstre', ref: 'owlbear', assetId: f.image, alt: 'Hibours de la Forge', showPlayers: true }),
  },
  'PATCH /campaigns/:cid/visuels/:vid': { attendu: 'mj', corps: { alt: 'Hibours (retouché)' }, avant: visuelNeuf, avantTous: true },
  'DELETE /campaigns/:cid/visuels/:vid': { attendu: 'mj', avant: visuelNeuf, avantTous: true },
  // décider : seulement une proposition en attente ; un visuel déjà affiché répond 409 au MJ (droits vérifiés d'abord)
  'POST /campaigns/:cid/visuels/:vid/decision': { attendu: 'mj', ok: '409 already_decided', corps: { accept: true }, avant: visuelNeuf, avantTous: true },
  'GET /campaigns/:cid/visuels/:vid/image': { attendu: 'membre', sauf: STATS_CACHEES, avant: visuelNeuf, avantTous: true },
};

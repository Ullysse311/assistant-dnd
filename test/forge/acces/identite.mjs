// Accès des routes de server/routes/identite.js (3.2, lot 8, AD10 : identité de l'instance). L'identité est publique
// (page de connexion) ; ses réglages : administrateur complet seulement. La vitrine d'une campagne : son MJ seul.
export default {
  'GET /instance': { attendu: 'public', ok: 200 },
  'GET /admin/identity': { attendu: 'admin' },
  // rien de changé (les valeurs actuelles sont gardées) : le monde garde son nom
  'PUT /admin/identity': { attendu: 'admin', corps: { confirm: true } },
  'GET /campaigns/:cid/public-listing': { attendu: 'mj' },
  // la campagne reste hors de la page publique
  'PUT /campaigns/:cid/public-listing': { attendu: 'mj', corps: { listed: false } },
};

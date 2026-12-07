// Accès des routes de server/routes/recap.js (bilan de la soirée et statistiques de la compagnie)
// Le bilan d'une soirée n'est lu par la table qu'une fois publié (les lectures passent avant la publication).
const NON_PUBLIE = { invite: '404 recap_unpublished', joueur: '404 recap_unpublished', autre: '404 recap_unpublished', mjinv: '404 recap_unpublished' };

export default {
  'GET /campaigns/:cid/recaps': { attendu: 'membre' },
  'GET /campaigns/:cid/sessions/:id/recap': { attendu: 'membre', sauf: NON_PUBLIE },
  'PUT /campaigns/:cid/sessions/:id/recap': { attendu: 'mj', corps: { hidden: [] } },
  'POST /campaigns/:cid/sessions/:id/recap/publish': { attendu: 'mj', ok: 201 },
  'GET /campaigns/:cid/party-stats': { attendu: 'membre' },
};

// Accès des routes de server/routes/recap.js (bilan de la soirée et statistiques de la compagnie)
// Le bilan d'une soirée n'est lu par la table qu'une fois publié (les lectures passent avant la publication).
// 4.2 (bilan-fiche) : la campagne de la Forge a un MJ, donc ces droits sont ceux du mode normal (inchangés). Dans une
// campagne tenue par les joueurs, tout joueur y tient le bilan comme le MJ (geste `bilan`, jamais l'invité) : ce cas
// est vérifié par test/server/bilan-joueurs.test.js, la Forge ne sachant pas décrire une seconde campagne.
const NON_PUBLIE = { invite: '404 recap_unpublished', joueur: '404 recap_unpublished', autre: '404 recap_unpublished', mjinv: '404 recap_unpublished' };

export default {
  'GET /campaigns/:cid/recaps': { attendu: 'membre' },
  'GET /campaigns/:cid/sessions/:id/recap': { attendu: 'membre', sauf: NON_PUBLIE },
  'PUT /campaigns/:cid/sessions/:id/recap': { attendu: 'mj', corps: { hidden: [] } },
  'POST /campaigns/:cid/sessions/:id/recap/publish': { attendu: 'mj', ok: 201 },
  'GET /campaigns/:cid/party-stats': { attendu: 'membre' },
};

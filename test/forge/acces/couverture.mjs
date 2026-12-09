// Accès des routes de server/routes/couverture.js (3.2, lot 9, VP10) : la couverture de la campagne, pour tout membre
// (invité compris : elle ne montre que ce qui est publié à toute la table) ; un compte qui n'est pas membre : 404.
export default {
  'GET /campaigns/:cid/couverture': { attendu: 'membre' },
};

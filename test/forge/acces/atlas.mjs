// Accès des routes de server/routes/atlas.js (3.1, lot 6, MJ5 : atlas à plusieurs niveaux) : chaque membre lit le graphe
// réduit à ce qu'il voit (services/atlas.js ; les cartes et liens illisibles n'y sont pas, voir QA5 et atlas.test.js)
export default {
  'GET /campaigns/:cid/atlas': { attendu: 'membre' },
};

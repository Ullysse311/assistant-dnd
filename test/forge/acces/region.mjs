// Accès des routes de server/routes/region.js (carte de région vivante d'une carte quadrillée ; module « region »)
export default {
  'GET /campaigns/:cid/entries/:id/region': { attendu: 'membre', module: 'region', params: { id: 'carte' } },
  // un MJ ou l'auteur de la carte (ici le MJ)
  'POST /campaigns/:cid/entries/:id/region': { attendu: 'mj', module: 'region', params: { id: 'carte' }, corps: { op: 'settings', on: true } },
};

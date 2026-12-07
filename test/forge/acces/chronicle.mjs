// Accès des routes de server/routes/chronicle.js (chronique d'un personnage, module « chronique »)
export default {
  'GET /campaigns/:cid/characters/:id/chronicle': { attendu: 'membre', module: 'chronique' },
};

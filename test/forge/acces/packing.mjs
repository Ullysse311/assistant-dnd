// Accès des routes de server/routes/packing.js (préparatifs d'une expédition ; module « expeditions »)
export default {
  'GET /campaigns/:cid/expeditions/:id/packing': { attendu: 'membre', module: 'expeditions' },
  // « J'apporte » : pour son personnage inscrit (le joueur seul ; 403 pour tout autre, même un MJ)
  'POST /campaigns/:cid/expeditions/:id/packing/pledge': { attendu: 'membre', module: 'expeditions', sauf: { invite: 403, autre: 403, mjinv: 403, mj2: 403, mj: 403 }, corps: (f) => ({ characterId: f.perso, items: {} }) },
  // l'organisateur (le joueur), un MJ, ou le MJ invité de la sortie
  'POST /campaigns/:cid/expeditions/:id/packing/setup': { attendu: 'membre', module: 'expeditions', sauf: { invite: 403, autre: 403 }, corps: { days: 2 } },
};

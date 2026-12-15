// Accès des routes de server/routes/calque.js (4.3, cartographes : carte des joueurs, calque tracé de mémoire par les
// membres par-dessus une carte ; services/calque.js)
export default {
  // qui lit la carte lit son calque (un invité regarde)
  'GET /campaigns/:cid/entries/:id/calque': { attendu: 'membre', params: { id: 'carte' } },
  // joueurs et MJ tracent (jamais un invité) ; corriger ou retirer l'élément d'un autre, masquer : refusé côté service
  'POST /campaigns/:cid/entries/:id/calque': { attendu: 'ecrivain', params: { id: 'carte' }, corps: { op: 'add', k: 'p', x: 0.5, y: 0.5, nom: 'Forge' } },
};

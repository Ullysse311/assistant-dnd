// Accès des routes de server/routes/hubs.js (3.0, UX2 : hubs de navigation). Le résumé du hub Compagnie : tout membre
// (invité compris : il compte ce que le groupe lit) ; le hub MJ : MJ de la campagne seulement.
export default {
  'GET /campaigns/:cid/hubs/:space': {
    variantes: [
      { nom: 'Compagnie', attendu: 'membre', params: { space: () => 'compagnie' } },
      { nom: 'MJ', attendu: 'mj', params: { space: () => 'mj' } },
    ],
  },
};

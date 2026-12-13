// Accès des routes de server/routes/hall.js (4.0.2, chantier accueil-campagnes) : le résumé de l'écran des campagnes
// (couverture, personnages, membres, session), pour tout compte connecté ; chacun ne reçoit que ses propres campagnes,
// calculées avec ses droits (services/hall.js). Sans compte : 401.
export default {
  'GET /me/hall': { attendu: 'compte' },
};

// Accès des routes de server/routes/surveillance.js (erreurs du navigateur, journal des erreurs, alertes automatiques)
export default {
  'POST /client-errors': { attendu: 'compte', ok: 202, corps: { message: 'Erreur de la Forge (essai)', place: 'forge' } },
  'GET /admin/errors': { attendu: 'admin' },
  'POST /admin/errors/seen': { attendu: 'admin', corps: { ids: 'all' } },
  'GET /admin/alerts': { attendu: 'admin' },
  'POST /admin/alerts/run': { attendu: 'admin' },
  'POST /admin/alerts/test': { attendu: 'admin' },
};

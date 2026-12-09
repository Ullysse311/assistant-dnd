// Accès des routes de server/routes/donnees.js (3.2, lot 8, AD8 : données personnelles). L'export est celui du compte
// connecté ; registre, politique et délai de purge : administrateur complet seulement (aucune portée déléguée).
export default {
  'GET /me/export': { attendu: 'compte' },
  'GET /admin/privacy': { attendu: 'admin' },
  // valeurs par défaut réécrites (le monde ne change pas)
  'PUT /admin/privacy': { attendu: 'admin', corps: { confirm: true, purgeDays: 30, contact: '' } },
};

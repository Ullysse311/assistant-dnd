// Accès des routes de server/routes/aiusage.js (suivi de l'IA dans l'appli : compte, campagne, serveur ; prix des modèles)
export default {
  'GET /me/ai-usage': { attendu: 'compte' },
  'GET /campaigns/:cid/ai-usage': { attendu: 'mj' },
  'PUT /campaigns/:cid/ai-cap': { attendu: 'mj', corps: { calls: 500 } },
  'GET /admin/ai-usage': { attendu: 'admin' },
  // la campagne vue par l'administrateur (sans en être membre), archivée ou non
  'GET /admin/campaigns/:cid/ai-usage': { attendu: 'admin' },
  'GET /admin/ai-prices': { attendu: 'admin' },
  'PUT /admin/ai-prices/:model': { attendu: 'admin', params: { model: 'forge-modele-1' }, corps: { input: 1, output: 2, confirm: true } },
  'POST /admin/ai-prices/:model/reset': { attendu: 'admin', params: { model: 'forge-modele-1' }, corps: { confirm: true } },
};

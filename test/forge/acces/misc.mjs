// Accès des routes de server/routes/misc.js (recherche, dés, référence SRD, guides, bilan de santé, flux temps réel)
export default {
  'GET /campaigns/:cid/search': { attendu: 'membre', requete: { q: 'Forge' } },
  'POST /campaigns/:cid/dice': { attendu: 'ecrivain', ok: 201, corps: { expr: '1d20+1', label: 'Jet de la Forge', visibility: 'group' } },
  'GET /campaigns/:cid/dice/stats': { attendu: 'membre' },
  'GET /campaigns/:cid/dice/looks': { attendu: 'membre' },
  'GET /campaigns/:cid/dice': { attendu: 'membre' },
  // 3.0 (VP36) : ralenti du soir — lu par tout membre (jets publics seulement), choisi ou retiré par le MJ
  'GET /campaigns/:cid/dice/moments': { attendu: 'membre' },
  'PUT /campaigns/:cid/dice/:id/moment': { attendu: 'mj', params: { id: 'jet' }, corps: {} },
  'DELETE /campaigns/:cid/dice/:id/moment': { attendu: 'mj', params: { id: 'jet' } },
  'GET /srd/search': { attendu: 'compte', requete: { q: 'fire' } },
  'GET /srd/:kind/:id': { attendu: 'compte', params: { kind: 'sort', id: 'fireball' } },
  // guides : celui des joueurs pour tout compte, celui du MJ pour un MJ d'une campagne (et l'administrateur), celui du déploiement pour l'administrateur
  'GET /docs/:name': {
    variantes: [
      { nom: 'guide du joueur', attendu: 'compte', params: { name: 'joueur' } },
      { nom: 'guide du MJ', attendu: 'compte', params: { name: 'mj' }, sauf: { ancien: 403, invite: 403, joueur: 403, autre: 403, mjinv: 403 } },
      { nom: 'guide du déploiement', attendu: 'admin', params: { name: 'deploiement' } },
    ],
  },
  'GET /admin/health': { attendu: 'admin' },
  'GET /campaigns/:cid/events': { attendu: 'membre', flux: true },
};

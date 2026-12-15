// Accès des routes de server/routes/safety.js (sécurité de la table : lignes et voiles, carte X, bilan anonyme)
// Bilan : pour une soirée terminée où l'on était présent (le MJ qui l'a lancée, le joueur qui l'a rejointe) ;
// pendant la soirée en cours (E1, E4 : la soirée du monde n'est pas terminée), elle est introuvable.
const PAS_LA = { autre: 403, mjinv: 403, mj2: 403 };

export default {
  'GET /campaigns/:cid/safety': { attendu: 'membre' },
  'PUT /campaigns/:cid/safety': { attendu: 'ecrivain', corps: { lines: ['Araignées géantes'], veils: [] } },
  'POST /campaigns/:cid/safety/x': { attendu: 'ecrivain', corps: { pause: false } },
  // 4.2.1 : dans une campagne tenue par les joueurs, tout joueur marque « Vu » (geste `carteX`) : la Forge ne décrit pas de
  // seconde campagne, ce cas est vérifié par test/server/securite-table.test.js (« entre joueurs »)
  'POST /campaigns/:cid/safety/x/seen': { attendu: 'mj' },
  // avant les présences de la matrice (rejoindre une soirée terminée y inscrit encore : question notée par la Forge)
  'POST /campaigns/:cid/safety/feedback': {
    attendu: 'ecrivain', sauf: PAS_LA, ordre: -20, corps: (f) => ({ sessionId: f.session, mood: 'good' }),
    etats: { E1: { joueur: 404, autre: 404, mjinv: 404, mj2: 404, mj: 404 } },
  },
};

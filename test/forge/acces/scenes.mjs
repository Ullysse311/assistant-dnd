// Accès des routes de server/routes/scenes.js (plan de séance en scènes : MJ, et MJ invité pour les plans de sa sortie ;
// module « scenes »). Le plan du monde est celui du MJ, partagé aux MJ (visibilité gm) ; le MJ invité ne le lit pas.
const MJ_ET_MJ_INVITE = { invite: 403, joueur: 403, autre: 403 };
const PLAN_DES_MJ = { invite: 403, joueur: 403, autre: 403, mjinv: 404 };

export default {
  'GET /campaigns/:cid/scenes': { attendu: 'membre', module: 'scenes', sauf: MJ_ET_MJ_INVITE },
  'GET /campaigns/:cid/scenes/current': { attendu: 'membre', module: 'scenes', sauf: MJ_ET_MJ_INVITE },
  'GET /campaigns/:cid/scenes/clues': { attendu: 'membre', module: 'scenes', sauf: MJ_ET_MJ_INVITE },
  'GET /campaigns/:cid/scenes/session/:sid': { attendu: 'membre', module: 'scenes', sauf: MJ_ET_MJ_INVITE },
  'GET /campaigns/:cid/scenes/:id': { attendu: 'membre', module: 'scenes', sauf: PLAN_DES_MJ },
  // un MJ ; le MJ invité seulement pour un plan de sa sortie (sans sortie : 403)
  'POST /campaigns/:cid/scenes': { attendu: 'mj', module: 'scenes', ok: 201, corps: { title: 'Plan de la Forge' } },
  'PUT /campaigns/:cid/scenes/clues/:id': { attendu: 'membre', module: 'scenes', sauf: PLAN_DES_MJ, params: { id: 'indice' }, corps: { places: [] } },
  'PUT /campaigns/:cid/scenes/:id': { attendu: 'membre', module: 'scenes', sauf: PLAN_DES_MJ, corps: { title: 'Plan de la soirée' } },
  'POST /campaigns/:cid/scenes/:id/ops': { attendu: 'membre', module: 'scenes', sauf: PLAN_DES_MJ, corps: { op: 'reorder', args: { order: [] } } },
  'POST /campaigns/:cid/scenes/:id/slip': { attendu: 'membre', module: 'scenes', sauf: PLAN_DES_MJ, corps: {} },
  'POST /campaigns/:cid/scenes/:id/tv': { attendu: 'mj', module: 'scenes', corps: {} },
};

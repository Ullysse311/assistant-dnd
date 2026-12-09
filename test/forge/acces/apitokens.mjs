// Accès des routes de server/routes/apitokens.js (3.1, lot 7, BK6 : jetons d'API personnels). Chaque création ou
// révocation part d'un compte neuf (les jetons des acteurs du monde ne s'épuisent pas : 20 actifs au plus par compte) ;
// l'administrateur révoque le jeton neuf d'un compte neuf. La coupure de tous les jetons reste permise (enabled: true) ;
// les données hostiles qui la couperaient sont défaites ensuite. Les routes de /api/v1 elles-mêmes (jeton Bearer, pas
// de cookie) sont essayées par l'étape « v1 » de la couche QA4 (test/forge/lib/api-v1.mjs).
import { MOT_DE_PASSE } from '../lib/api-monde.mjs';
import { surCompteNeuf, compteNeuf } from '../lib/api-prep.mjs';

/** Jeton neuf d'un compte : rend son identifiant. */
async function jetonNeuf(m, user) {
  const svc = await m.imp('server/services/apitokens.js');
  return svc.create(m.ctx, user, { name: 'Forge', scopes: ['read'], password: MOT_DE_PASSE }).item.id;
}

export default {
  'GET /me/api-tokens': { attendu: 'compte' },
  'POST /me/api-tokens': { attendu: 'compte', ok: 201, avant: surCompteNeuf(), avantTous: true, corps: { name: 'Robot de la Forge', scopes: ['read', 'dice'], days: 30, password: MOT_DE_PASSE } },
  'DELETE /me/api-tokens/:id': {
    attendu: 'compte', avantTous: true, params: { id: 'jetonInconnu' },
    avant: surCompteNeuf({}, async (m, c) => ({ params: { id: await jetonNeuf(m, c.user) } })),
  },
  'GET /admin/api-tokens': { attendu: 'admin' },
  'POST /admin/api-tokens/:id/revoke': {
    attendu: 'admin', avantTous: true, params: { id: 'jetonInconnu' }, corps: { confirm: true },
    avant: async (m) => ({ params: { id: await jetonNeuf(m, (await compteNeuf(m)).user) } }),
  },
  'PUT /admin/api-tokens/policy': {
    attendu: 'admin', corps: { confirm: true, enabled: true },
    apresHostile: async (m) => { const svc = await m.imp('server/services/apitokens.js'); svc.setTokensEnabled(m.ctx, { id: m.comptes.admin.id }, { enabled: true, confirm: true }); },
  },
};

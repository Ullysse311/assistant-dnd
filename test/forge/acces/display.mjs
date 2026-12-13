// Accès des routes de server/routes/display.js (écran de table : jetons du MJ, invitation par QR code, vue sans compte)
import { creer } from '../lib/api-prep.mjs';

/** L'écran de la matrice porte le jeton valide ; tout autre acteur, un jeton inconnu (son cookie n'ouvre rien). */
export const jeton = (f, a) => (a === 'ecran' ? f.jetonEcran : 'jetonInconnuDeLaForge0123456789');
const revoquer = async (m, f, a, r) => { if (r.status === 201 && r.body?.ref) await m.clients.mj.del(`/api/campaigns/${f.cid}/display-tokens/${r.body.ref}`); };
/** Invitation neuve (le MJ la montre sur l'écran). */
const invitationNeuve = async (m, f) => ({ corps: { token: (await creer(m, f, 'mj', '/invites', { role: 'player' })).token } });

export default {
  'GET /campaigns/:cid/display-tokens': { attendu: 'mj' },
  'POST /campaigns/:cid/display-tokens': { attendu: 'mj', ok: 201, corps: { label: 'Écran de la Forge' }, apres: revoquer },
  'DELETE /campaigns/:cid/display-tokens/:ref': { attendu: 'mj', avant: async (m, f) => ({ params: { ref: (await creer(m, f, 'mj', '/display-tokens', { label: 'Jetable' })).ref } }) },
  'GET /campaigns/:cid/display/invite': { attendu: 'mj' },
  'PUT /campaigns/:cid/display/invite': { attendu: 'mj', corps: { token: 'invitationInconnueDeLaForge0' }, avant: invitationNeuve },
  'DELETE /campaigns/:cid/display/invite': { attendu: 'mj' },
  'GET /display/:token': { attendu: 'ecran', params: { token: jeton } },
  'GET /display/:token/dice': { attendu: 'ecran', params: { token: jeton } },
  // l'image de la carte montrée sur l'écran (publiée au groupe)
  'GET /display/:token/assets/:id': { attendu: 'ecran', params: { token: jeton, id: 'image' } },
  // 4.0 (finitions-b) : visuel d'un monstre du combat en cours (aucun ici : introuvable, jamais refusé à l'écran)
  'GET /display/:token/visuels/:vid/image': { attendu: 'ecran', ok: '404 not_found', params: { token: jeton, vid: 'image' } },
  'GET /display/:token/events': { attendu: 'ecran', params: { token: jeton }, flux: true },
};

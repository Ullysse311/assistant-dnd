// Accès des routes de server/routes/pregens.js (3.2, lot 9, JO8 : personnages prétirés)
// Un prétiré neuf par geste réussi : personnage neuf du MJ, marqué ; pris par l'acteur (ou par l'invité quand l'acteur
// est MJ). Après un « prendre » réussi, l'acteur le rend (un seul prétiré à la fois par membre).
import { creer } from '../lib/api-prep.mjs';

const MJ = ['mj', 'mj2'];
/** Personnage neuf du MJ. */
const persoMj = async (m, f) => (await creer(m, f, 'mj', '/characters', { name: 'Forge Prétiré' })).id;
/** Prétiré libre. */
const libre = async (m, f) => { const id = await persoMj(m, f); await creer(m, f, 'mj', `/pregens/${id}/mark`, { pitch: 'Pour la Forge' }); return id; };
/** Prétiré pris par `qui`. */
const prisPar = async (m, f, qui) => { const id = await libre(m, f); await creer(m, f, qui, `/pregens/${id}/take`, {}); return id; };
// les acteurs refusés visent le personnage du joueur (jamais un prétiré : refus avant toute écriture)
const params = { id: 'perso' };

export default {
  // la liste : tout membre (l'invité y voit les prétirés à prendre)
  'GET /campaigns/:cid/pregens': { attendu: 'membre' },
  // marquer : le MJ qui a préparé le personnage (un autre MJ : 403 sur un personnage qui n'est pas le sien)
  'POST /campaigns/:cid/pregens/:id/mark': { attendu: 'mj', sauf: { mj2: 403 }, params, corps: { pitch: 'Pour la Forge' }, avant: async (m, f) => ({ params: { id: await persoMj(m, f) } }) },
  // prendre : joueur ou invité, jamais un MJ ; rendu aussitôt (un seul prétiré à la fois)
  'POST /campaigns/:cid/pregens/:id/take': {
    attendu: 'membre', sauf: { mj: 403, mj2: 403 }, params, ordre: 10,
    avant: async (m, f) => ({ params: { id: await libre(m, f) } }),
    apres: async (m, f, acteur, r, prep) => { if (r.status === 200 && prep?.params?.id) await m.clients[acteur].post(`/api/campaigns/${f.cid}/pregens/${prep.params.id}/release`, {}); },
  },
  // reprendre : un MJ, ou celui qui le joue (« Rendre »)
  'POST /campaigns/:cid/pregens/:id/release': { attendu: 'membre', params, ordre: 11, avant: async (m, f, acteur) => ({ params: { id: await prisPar(m, f, MJ.includes(acteur) ? 'invite' : acteur) } }) },
  // donner pour de bon : un MJ, à un joueur (jamais à un invité)
  'POST /campaigns/:cid/pregens/:id/give': { attendu: 'mj', params, ordre: 12, avant: async (m, f) => ({ params: { id: await prisPar(m, f, 'autre') } }) },
};

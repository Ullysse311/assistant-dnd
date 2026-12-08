// Accès des routes de server/routes/objets-inconnus.js (3.1, lot 5, JO11 : objets non identifiés)
import { creer } from '../lib/api-prep.mjs';

/** Un objet inconnu neuf, donné par le MJ au personnage du joueur (étude laissée au joueur). */
const objetNeuf = async (m, f) => {
  const r = await creer(m, f, 'mj', `/characters/${f.perso}/unknown-items`, { item: { name: 'Anneau de la Forge', cat: 'magic' }, look: { cat: 'misc', desc: 'Un anneau terne' }, allow: ['study'] });
  return { params: { uid: r.unknown.id } };
};

export default {
  // la liste (vrais noms compris) : les MJ de la campagne seuls
  'GET /campaigns/:cid/unknown-items': { attendu: 'mj' },
  'POST /campaigns/:cid/characters/:id/unknown-items': { attendu: 'mj', ok: 201, corps: { item: { name: 'Bâton de la Forge', cat: 'magic' }, look: { cat: 'misc' } } },
  'PATCH /campaigns/:cid/unknown-items/:uid': { attendu: 'mj', avant: objetNeuf, corps: { effects: 'hidden' } },
  // identifier : un MJ (toujours), ou le joueur du personnage qui porte l'objet par un moyen ouvert ; les autres ne le voient pas
  'POST /campaigns/:cid/unknown-items/:uid/identify': { attendu: 'membre', sauf: { invite: 404, autre: 404, mjinv: 404 }, avant: objetNeuf },
  'DELETE /campaigns/:cid/unknown-items/:uid': { attendu: 'mj', avant: objetNeuf },
};

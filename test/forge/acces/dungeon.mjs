// Accès des routes de server/routes/dungeon.js (pièges maison du MJ, donjon d'une carte)
import { creer } from '../lib/api-prep.mjs';

const PIEGE = { name: 'Fosse de la Forge', trigger: 'Dalle', tiers: [{ dmg: [{ dice: '1d10', type: 'bludgeoning' }] }] };

export default {
  'GET /campaigns/:cid/traps': { attendu: 'mj' },
  'POST /campaigns/:cid/traps': { attendu: 'mj', ok: 201, corps: PIEGE },
  'PUT /campaigns/:cid/traps/:id': { attendu: 'mj', corps: { ...PIEGE, name: 'Fosse' } },
  // QUESTION (rapport) : le second MJ modifie un piège maison du MJ mais ne peut pas le supprimer (corbeille : l'auteur seul)
  'DELETE /campaigns/:cid/traps/:id': { attendu: 'mj', sauf: { mj2: 403 }, avant: async (m, f) => ({ params: { id: (await creer(m, f, 'mj', '/traps', { ...PIEGE, name: 'Piège jetable' })).entryId } }) },
  // le donjon d'une carte : un MJ ou l'auteur de la carte (ici le MJ)
  'GET /campaigns/:cid/entries/:id/dungeon': { attendu: 'mj', params: { id: 'carte' } },
  'POST /campaigns/:cid/entries/:id/dungeon': { attendu: 'mj', params: { id: 'carte' }, corps: (f) => ({ op: 'trapAdd', ref: `hb:${f.piege}` }) },
};

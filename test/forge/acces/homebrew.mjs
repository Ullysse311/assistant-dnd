// Accès des routes de server/routes/homebrew.js (contenu maison, référence de la campagne, fiches masquées)
import { creer } from '../lib/api-prep.mjs';

let n = 0;
const sortNeuf = () => ({ kind: 'sort', data: { n: `Forge Spell ${++n}`, fr: `Sort de la Forge ${n}`, lv: 1 }, published: true });

export default {
  'GET /campaigns/:cid/homebrew': { attendu: 'membre' },
  'GET /campaigns/:cid/homebrew/index': { attendu: 'membre' },
  'GET /campaigns/:cid/homebrew/export': { attendu: 'mj' },
  'POST /campaigns/:cid/homebrew/import': { attendu: 'mj', corps: () => ({ items: [sortNeuf()], mode: 'add' }) },
  'GET /campaigns/:cid/homebrew/:id': { attendu: 'membre' },
  'POST /campaigns/:cid/homebrew': { attendu: 'mj', ok: 201, corps: sortNeuf },
  'PATCH /campaigns/:cid/homebrew/:id': { attendu: 'mj', corps: { published: true } },
  'DELETE /campaigns/:cid/homebrew/:id': { attendu: 'mj', avant: async (m, f) => ({ params: { id: (await creer(m, f, 'mj', '/homebrew', sortNeuf())).id } }) },
  'GET /campaigns/:cid/reference/search': { attendu: 'membre', requete: { q: 'fire' } },
  'PUT /campaigns/:cid/reference/:kind/:id/hidden': { attendu: 'mj', params: { kind: 'sort', id: 'fireball' }, corps: { hidden: false } },
  'GET /campaigns/:cid/reference/:kind/:id': { attendu: 'membre', params: { kind: 'sort', id: 'fireball' } },
};

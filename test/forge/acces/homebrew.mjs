// Accès des routes de server/routes/homebrew.js (contenu maison, référence de la campagne, fiches masquées)
import { creer } from '../lib/api-prep.mjs';

let n = 0;
const sortNeuf = () => ({ kind: 'sort', data: { n: `Forge Spell ${++n}`, fr: `Sort de la Forge ${n}`, lv: 1 }, published: true });

export default {
  'GET /campaigns/:cid/homebrew': { attendu: 'membre' },
  'GET /campaigns/:cid/homebrew/index': { attendu: 'membre' },
  'GET /campaigns/:cid/homebrew/export': { attendu: 'mj' },
  // 4.1 : un joueur (pas l'invité) ajoute ses propres sorts, sous-classes, dons, espèces et historiques ; le reste
  // (monstres, objets, remplacement, fiches des autres) reste au MJ : test/server/maison-joueurs.test.js
  'POST /campaigns/:cid/homebrew/import': { attendu: 'ecrivain', corps: () => ({ items: [sortNeuf()], mode: 'add' }) },
  'GET /campaigns/:cid/homebrew/:id': { attendu: 'membre' },
  'POST /campaigns/:cid/homebrew': { attendu: 'ecrivain', ok: 201, corps: sortNeuf },
  // fiche du MJ : un joueur ne modifie ni ne retire que les siennes
  'PATCH /campaigns/:cid/homebrew/:id': { attendu: 'mj', corps: { published: true } },
  'DELETE /campaigns/:cid/homebrew/:id': { attendu: 'mj', avant: async (m, f) => ({ params: { id: (await creer(m, f, 'mj', '/homebrew', sortNeuf())).id } }) },
  'GET /campaigns/:cid/reference/search': { attendu: 'membre', requete: { q: 'fire' } },
  'PUT /campaigns/:cid/reference/:kind/:id/hidden': { attendu: 'mj', params: { kind: 'sort', id: 'fireball' }, corps: { hidden: false } },
  'GET /campaigns/:cid/reference/:kind/:id': { attendu: 'membre', params: { kind: 'sort', id: 'fireball' } },
};

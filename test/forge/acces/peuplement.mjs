// Accès des routes de server/routes/peuplement.js (4.3, plans-peuples) : « Peupler ce donjon » et zones d'une carte de
// souterrain, « Remplir les Marches » d'une carte de région (module « region »). MJ seulement, jamais un joueur.
import { creer } from '../lib/api-prep.mjs';

const REGION = { kind: 'hex', cols: 6, rows: 5, cell: 40, orient: 'flat', ox: 0, oy: 0, cells: 'p6f6h6m6w2s4', feat: 'cb2a27' };
const carteRegion = async (m, f) => ({ params: { id: (await creer(m, f, 'mj', '/entries', { type: 'map', title: 'Marches de la Forge', visibility: 'group', data: { width: 240, height: 200, grid: REGION } })).id } });

export default {
  'GET /campaigns/:cid/entries/:id/peuplement': { attendu: 'mj', params: { id: 'carte' } },
  // la carte de la Forge (4 × 4 cases de sol, sans salle) : une chambre tirée, brouillon gardé pour le MJ
  'POST /campaigns/:cid/entries/:id/peuplement': { attendu: 'mj', params: { id: 'carte' }, corps: { op: 'tirer', graine: 'forge', milieu: 'grotte' } },
  // propositions seulement (rien n'est écrit sans « accepter »)
  'POST /campaigns/:cid/entries/:id/marches': { attendu: 'mj', module: 'region', params: { id: 'carte' }, avant: carteRegion, corps: { graine: 'forge', nombre: 3 } },
};

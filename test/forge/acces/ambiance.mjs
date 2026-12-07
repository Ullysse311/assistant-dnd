// Accès des routes de server/routes/ambiance.js (ambiance sonore : bibliothèque et pupitre du MJ, son de l'écran de table ;
// module « ambiance »). L'ambiance du monde joue le fichier audio du MJ.
import { neuf, creer } from '../lib/api-prep.mjs';
import { formulaireFichier, wav } from '../lib/api-monde.mjs';
import { jeton } from './display.mjs';

const sonNeuf = async (m, f) => {
  const r = await m.clients.mj.req('POST', `/api/campaigns/${f.cid}/ambiance/files`, { form: formulaireFichier(wav(), 'jetable.wav', {}, 'audio/wav') });
  if (r.status !== 201) throw new Error(`son ${r.status}`);
  return { params: { id: r.body.id } };
};
// éteinte ou archivée : l'écran reçoit un état « éteint » (200), jamais un fichier
const SANS_SON = { modules: { ecran: 404 }, archive: { ecran: 404 } };

export default {
  'GET /campaigns/:cid/ambiance': { attendu: 'mj', module: 'ambiance' },
  'GET /campaigns/:cid/ambiance/live': { attendu: 'mj', module: 'ambiance' },
  'POST /campaigns/:cid/ambiance/live': { attendu: 'mj', module: 'ambiance', corps: { action: 'volume', master: 80 } },
  'POST /campaigns/:cid/ambiance/files': { attendu: 'mj', module: 'ambiance', ok: 201, formulaire: () => formulaireFichier(wav(), 'forge.wav', {}, 'audio/wav') },
  'PATCH /campaigns/:cid/ambiance/files/:id': { attendu: 'mj', module: 'ambiance', corps: { name: 'pluie.wav' } },
  'DELETE /campaigns/:cid/ambiance/files/:id': { attendu: 'mj', module: 'ambiance', avant: sonNeuf },
  'POST /campaigns/:cid/ambiance/items': { attendu: 'mj', module: 'ambiance', ok: 201, corps: { name: 'Ambiance de la Forge' } },
  'GET /campaigns/:cid/ambiance/items/:id': { attendu: 'mj', module: 'ambiance' },
  'PATCH /campaigns/:cid/ambiance/items/:id': { attendu: 'mj', module: 'ambiance', corps: { name: 'Taverne' } },
  'DELETE /campaigns/:cid/ambiance/items/:id': { attendu: 'mj', module: 'ambiance', avant: neuf('mj', '/ambiance/items', { name: 'Ambiance jetable' }) },
  // écran de table : le jeton seul ; module éteint ou campagne archivée : état « éteint »
  'GET /display/:token/audio': { attendu: 'ecran', params: { token: jeton } },
  'GET /display/:token/audio/:id': { attendu: 'ecran', params: { token: jeton, id: 'fichierAudio' }, etats: SANS_SON },
  'POST /display/:token/sound': { attendu: 'ecran', params: { token: jeton }, corps: { sound: 'on', playing: true } },
};

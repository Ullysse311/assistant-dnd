// Accès des routes de server/routes/downtime.js (intermèdes : le joueur déclare pour son personnage, le MJ tranche ;
// module « intermedes »)
import { creer } from '../lib/api-prep.mjs';

const intermedeNeuf = async (m, f) => ({ params: { id: (await creer(m, f, 'joueur', '/downtime', { characterId: f.perso, activity: 'rumors', days: 1 })).id } });
// l'intermède est celui du joueur : les autres joueurs ne le voient pas, le MJ le voit sans le reprendre
const DU_JOUEUR = { invite: 404, autre: 404, mjinv: 404, mj2: 403, mj: 403 };

export default {
  'GET /campaigns/:cid/downtime/rules': { attendu: 'membre', module: 'intermedes' },
  // pour un de ses personnages (l'autre joueur, le MJ invité et les MJ n'ont pas ce personnage : 400)
  'POST /campaigns/:cid/downtime': { attendu: 'membre', module: 'intermedes', ok: 201, sauf: { invite: 403, autre: 400, mjinv: 400, mj2: 400, mj: 400 }, corps: (f) => ({ characterId: f.perso, activity: 'rumors', days: 1 }) },
  // reprendre un projet commencé : l'intermède du monde attend la réponse du MJ (409 pour son joueur)
  'POST /campaigns/:cid/downtime/:id/resume': { attendu: 'membre', module: 'intermedes', sauf: { ...DU_JOUEUR, joueur: '409 conflict' }, corps: { days: 1 } },
  'POST /campaigns/:cid/downtime/:id/cancel': { attendu: 'membre', module: 'intermedes', sauf: DU_JOUEUR, avant: intermedeNeuf },
  'POST /campaigns/:cid/downtime/:id/review': { attendu: 'mj', module: 'intermedes', corps: { decision: 'reject', note: 'Pas cette fois.' }, avant: intermedeNeuf },
};

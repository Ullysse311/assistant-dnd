// Accès des routes de server/routes/gmteam.js (MJ d'une sortie, MJ invité, notes et passation, soirée de la sortie ;
// module « expeditions »). Le MJ invité du monde mène l'expédition du monde.
import { expeditionPrep } from '../lib/api-prep.mjs';

const jour = (d) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);
// les MJ de la campagne et le MJ invité de la sortie ; les autres membres lisent l'expédition sans la mener
const MENEURS = { invite: 403, joueur: 403, autre: 403 };
const finirSoiree = async (m, f, a, r) => { const id = r.body?.session?.id; if (r.status === 201 && id) await m.clients.mj.post(`/api/campaigns/${f.cid}/sessions/${id}/end`, {}); };

export default {
  'GET /campaigns/:cid/expeditions/:id/gm': { attendu: 'membre', module: 'expeditions', sauf: MENEURS },
  // désigner le MJ d'une sortie : un MJ de la campagne (ici : le même MJ invité, rien ne change)
  'POST /campaigns/:cid/expeditions/:id/gm': { attendu: 'mj', module: 'expeditions', corps: (f, a, m) => ({ userId: m.comptes.mjinv.id, from: jour(-1), until: jour(30) }) },
  'POST /campaigns/:cid/expeditions/:id/notes': { attendu: 'membre', module: 'expeditions', ok: 201, sauf: MENEURS, corps: { title: 'Note de la Forge', body: 'Rien à signaler.', visibility: 'gm' } },
  // passation : sortie terminée (expédition neuve, close)
  'POST /campaigns/:cid/expeditions/:id/handover': { attendu: 'membre', module: 'expeditions', sauf: MENEURS, corps: { text: 'Le pont est tombé.', threads: ['Retrouver le marchand'] }, avant: expeditionPrep({ terminee: true }) },
  // lancer la soirée d'une sortie validée (expédition neuve ; la soirée lancée se termine aussitôt)
  'POST /campaigns/:cid/expeditions/:id/session': { attendu: 'membre', module: 'expeditions', ok: 201, sauf: MENEURS, corps: { title: 'Soirée de la sortie' }, avant: expeditionPrep(), apres: finirSoiree },
};

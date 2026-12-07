// Accès des routes de server/routes/marches.js (XP du MJ et jalons ; clôture d'une expédition, matière et rapport)
import { creer, expeditionNeuve, expeditionPrep } from '../lib/api-prep.mjs';

/** Expédition neuve terminée (chroniqueur : le joueur) et note du joueur publiée au groupe, à relier comme rapport. */
const rapportPret = async (m, f) => {
  const id = await expeditionNeuve(m, f, { terminee: true, chroniqueur: m.comptes.joueur.id });
  const note = await creer(m, f, 'joueur', '/entries', { type: 'note', title: 'Rapport de la sortie', body: 'Tout s’est bien passé.', visibility: 'group' });
  return { params: { id }, corps: { reportId: note.id } };
};

export default {
  'POST /campaigns/:cid/xp-awards': { attendu: 'mj', ok: 201, corps: (f) => ({ awards: [{ characterId: f.perso, amount: 10 }], reason: 'Forge' }) },
  'GET /campaigns/:cid/xp-awards': { attendu: 'mj' },
  'DELETE /campaigns/:cid/xp-awards/:id': { attendu: 'mj', avant: async (m, f) => ({ params: { id: (await creer(m, f, 'mj', '/xp-awards', { awards: [{ characterId: f.perso, amount: 5 }], reason: 'Jetable' })).items[0].id } }) },
  'POST /campaigns/:cid/milestones': { attendu: 'mj', ok: 201, corps: (f) => ({ characterIds: [f.perso], note: 'Jalon de la Forge' }) },
  // un MJ, le MJ invité de la sortie, ou l'auteur d'une expédition validée (le joueur) ; expédition neuve
  'POST /campaigns/:cid/expeditions/:id/close': { attendu: 'membre', module: 'expeditions', sauf: { invite: 403, autre: 403 }, avant: expeditionPrep(), corps: {} },
  // joueur ou MJ, pas un invité
  'GET /campaigns/:cid/expeditions/:id/report-material': { attendu: 'ecrivain', module: 'expeditions' },
  // le chroniqueur (le joueur), un MJ, ou l'auteur ; expédition neuve terminée et rapport publié
  'POST /campaigns/:cid/expeditions/:id/report': { attendu: 'membre', module: 'expeditions', sauf: { invite: 403, autre: 403, mjinv: 403 }, avant: rapportPret, corps: { reportId: 'forgeAbsent0' } },
};

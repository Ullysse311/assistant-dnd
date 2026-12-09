// Accès des routes de server/routes/carnetbord.js (3.2, lot 10) : carnet de bord du MJ (MJ7), équilibre des
// projecteurs (MJ8) et matière du brouillon de session (MJ3). MJ de la campagne seulement : joueurs, invité et MJ
// invité d'une sortie reçoivent 403 ; jamais rien de ces écrans chez un joueur (QA5 : canari du carnet).

const acteurMj = (m, f) => ({ user: { id: m.comptes.mj.id, displayName: m.comptes.mj.displayName, lang: 'fr' }, userId: m.comptes.mj.id, campaignId: f.cid, role: 'gm', isGm: true });
/** Marque neuve du carnet (une idée ouverte), écrite par le service au nom du MJ. */
const marqueNeuve = async (m, f) => {
  const svc = await m.imp('server/services/carnetbord.js');
  const x = svc.add(m.ctx, acteurMj(m, f), { kind: 'idea', text: 'Idée de la Forge' });
  return { params: { id: x.id } };
};

export default {
  'GET /campaigns/:cid/logbook': { attendu: 'mj', ok: 200 },
  'POST /campaigns/:cid/logbook': { attendu: 'mj', ok: 201, corps: { kind: 'idea', text: 'Une idée de la Forge' } },
  'PATCH /campaigns/:cid/logbook/:id': { attendu: 'mj', ok: 200, params: { id: 'forgeAbsent0' }, avant: marqueNeuve, avantTous: true, corps: { status: 'done' } },
  'DELETE /campaigns/:cid/logbook/:id': { attendu: 'mj', ok: 200, params: { id: 'forgeAbsent0' }, avant: marqueNeuve, avantTous: true },
  'GET /campaigns/:cid/plan-draft': { attendu: 'mj', ok: 200 },
  'GET /campaigns/:cid/spotlight': {
    attendu: 'mj', ok: 200,
    variantes: [{ nom: 'quatre sessions' }, { nom: 'deux sessions', requete: { sessions: 2 } }],
  },
};

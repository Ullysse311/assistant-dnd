// Accès des routes de server/routes/retours.js (4.3, rail : retours de la table sur l'appli).
// Les deux questions : pour une session terminée où l'on était présent (le MJ qui l'a lancée, le joueur qui l'a
// rejointe), comme le bilan de la sécurité ; pendant la session en cours (E1, E4), elle est introuvable.
// Lecture et gestes de l'administration : administrateur complet seulement (aucune portée déléguée).
const PAS_LA = { autre: 403, mjinv: 403, mj2: 403 };
/** Souci jetable signalé par l'administrateur (un par acteur) : son identifiant en paramètre :id. */
const souciNeuf = async (m) => {
  const r = await m.clients.admin.post('/api/app-feedback/report', { text: 'Souci jetable de la Forge' });
  if (r.status !== 201) throw new Error(`souci : ${r.status} ${r.text.slice(0, 100)}`);
  return { params: { id: r.body.id } };
};

export default {
  'GET /campaigns/:cid/app-feedback': { attendu: 'membre' },
  'POST /campaigns/:cid/app-feedback': {
    attendu: 'ecrivain', ok: 201, sauf: PAS_LA, ordre: -20, corps: (f) => ({ sessionId: f.session, helped: 'La Forge a tout vu.' }),
    etats: { E1: { joueur: 404, autre: 404, mjinv: 404, mj2: 404, mj: 404 } },
  },
  'POST /app-feedback/report': { attendu: 'compte', ok: 201, corps: { text: 'Souci de la Forge (essai)', place: 'forge' } },
  'GET /admin/app-feedback': { attendu: 'admin' },
  'POST /admin/app-feedback/seen': { attendu: 'admin', corps: { ids: 'all' } },
  'POST /admin/app-feedback/:id/remove': { attendu: 'admin', params: { id: 'forgeAbsent0' }, avant: souciNeuf },
};

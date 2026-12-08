// Accès des routes de server/routes/combatdirect.js (3.0, lot 4 « En direct ») : chuchotements à la table et réactions
// sur le fil (JO4), difficulté en direct du combat (MJ9). Les ops du combat en direct passent par …/combats/:id/ops.
// Un chuchotement ne se lit et ne s'écrit que par ses participants (404 pour les autres, même un MJ : ils n'apprennent
// pas qu'il existe) ; on chuchote pendant une session en cours (409 no_live_session sinon) ; l'invité ne chuchote ni ne
// réagit (403).

/** Chuchotement du joueur avec le MJ dans la session en cours (le même s'il existe déjà). */
const chuchoNeuf = async (m, f) => {
  const r = await m.clients.joueur.post(`/api/campaigns/${f.cid}/whispers`, { with: [m.comptes.mj.id], body: 'Forge : un mot à l’oreille.' });
  if (r.status !== 201) throw new Error(`chuchotement ${r.status} ${r.text.slice(0, 100)}`);
  return { params: { id: r.body.id } };
};
// sans session en cours, la préparation échoue : l'identifiant n'existe pas (404 pour tous les membres qui écrivent)
const SANS_SOIREE_404 = { joueur: 404, mj: 404, invite: 403 };
const NON_PARTICIPANTS = { invite: 403, autre: 404, mjinv: 404, mj2: 404 };

export default {
  // la liste : chacun la sienne (vide pour l'invité et hors session)
  'GET /campaigns/:cid/whispers': { attendu: 'membre' },
  'POST /campaigns/:cid/whispers': {
    attendu: 'ecrivain',
    corps: (f, acteur, m) => ({ with: [acteur === 'mj' ? m.comptes.joueur.id : m.comptes.mj.id], body: 'Forge : chuchotement.' }),
    etats: { sansSoiree: { joueur: '409 no_live_session', autre: '409 no_live_session', mjinv: '409 no_live_session', mj2: '409 no_live_session', mj: '409 no_live_session' } },
  },
  'POST /campaigns/:cid/whispers/:id/messages': {
    attendu: 'membre', sauf: NON_PARTICIPANTS, avant: chuchoNeuf, avantTous: true, corps: { body: 'Forge : réponse.' },
    etats: { sansSoiree: SANS_SOIREE_404 },
  },
  // quitter : un non-participant, l'invité compris, ne trouve rien (404)
  'POST /campaigns/:cid/whispers/:id/leave': {
    attendu: 'proprio', sauf: { mj: 'ok' }, avant: chuchoNeuf, avantTous: true,
    etats: { sansSoiree: { joueur: 404, mj: 404 } },
  },
  'GET /campaigns/:cid/sessions/:id/reactions': { attendu: 'membre' },
  'POST /campaigns/:cid/entries/:id/reactions': { attendu: 'ecrivain', params: { id: 'ligneFil' }, corps: { emoji: 'up', on: true } },
  'GET /campaigns/:cid/combats/:id/difficulty': { attendu: 'mj' },
};

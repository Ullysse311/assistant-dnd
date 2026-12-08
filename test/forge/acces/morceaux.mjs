// Accès des routes de server/routes/morceaux.js (3.1, lot 6, MJ10 : documents à révéler par morceaux). Chaque requête
// reçoit un document neuf, préparé par le service au nom du MJ (même dans une campagne archivée, où la route refuse) :
// donné à toute la table, gardé, ou donné au seul joueur. La réponse d'une énigme ne sort jamais (QA5).

const acteurMj = (m, f) => ({ user: { id: m.comptes.mj.id, displayName: m.comptes.mj.displayName, lang: 'fr' }, userId: m.comptes.mj.id, campaignId: f.cid, role: 'gm', isGm: true });
/**
 * Document neuf : `sorte` letter | riddle | map (fragments : l'image publiée du monde) ; `a` : 'group', 'joueur' ou null
 * (gardé). Paramètres : id (document), pid (premier morceau) ; `donne` : corps de « donner » (ce premier morceau à la table).
 */
const docNeuf = (sorte = 'letter', a = 'group', { donne = false } = {}) => async (m, f) => {
  const svc = await m.imp('server/services/morceaux.js');
  const mj = acteurMj(m, f);
  const input = sorte === 'riddle'
    ? { kind: 'riddle', title: 'Énigme de la Forge', body: 'Quel est le mot ?', answers: ['forge'], pieces: [{ body: 'La porte s’ouvre.' }] }
    : sorte === 'map'
      ? { kind: 'map', title: 'Carte en fragments', pieces: [{ assetId: f.image }, { assetId: f.image }] }
      : { kind: 'letter', title: 'Lettre de la Forge', pieces: [{ body: 'Rendez-vous' }, { body: 'à minuit.' }] };
  const st = svc.creer(m.ctx, mj, input);
  const id = st.document.id;
  const pid = st.pieces[0]?.id || id;
  if (a) svc.donner(m.ctx, mj, id, sorte === 'riddle' ? id : pid, { a: a === 'joueur' ? [m.comptes.joueur.id] : a });
  return { params: { id, pid }, ...(donne ? { corps: { piece: pid, a: 'group' } } : {}) };
};
// `avantTous` : les refus aussi visent un vrai document (un refus sur une entrée quelconque ne prouverait rien).
// sans document (préparation impossible) : une entrée du monde qui n'en est pas un (404 pour tous)
const SANS = { id: 'noteGroupe', pid: 'noteGroupe' };

export default {
  'POST /campaigns/:cid/documents': { attendu: 'mj', ok: 201, corps: { kind: 'letter', title: 'Lettre de la Forge', pieces: [{ body: 'Un' }, { body: 'Deux' }] } },
  'GET /campaigns/:cid/documents/:id': {
    params: SANS,
    variantes: [
      { nom: 'donné à toute la table', attendu: 'membre', avant: docNeuf('letter', 'group') },
      { nom: 'gardé par le MJ', attendu: 'membre', sauf: { invite: 404, joueur: 404, autre: 404, mjinv: 404 }, avant: docNeuf('letter', null), avantTous: true },
      { nom: 'donné au seul joueur', attendu: 'membre', sauf: { invite: 404, autre: 404, mjinv: 404 }, avant: docNeuf('letter', 'joueur'), avantTous: true },
    ],
  },
  // donner, régler les réponses : MJ seulement
  'POST /campaigns/:cid/documents/:id/donner': { attendu: 'mj', params: SANS, avant: docNeuf('letter', null, { donne: true }), avantTous: true, corps: { piece: 'noteGroupe', a: 'group' } },
  'PUT /campaigns/:cid/documents/:id/reponses': { attendu: 'mj', params: SANS, avant: docNeuf('riddle', null), avantTous: true, corps: { answers: ['mellon'] } },
  // proposer une réponse : qui lit l'énigme, sauf l'invité (lecture seule)
  'POST /campaigns/:cid/documents/:id/repondre': { attendu: 'ecrivain', params: SANS, avant: docNeuf('riddle', 'group'), avantTous: true, corps: { reponse: 'une ombre' } },
  // l'image d'un fragment : à qui tient le morceau
  'GET /campaigns/:cid/documents/:id/morceaux/:pid/image': {
    params: SANS,
    variantes: [
      { nom: 'fragment donné à toute la table', attendu: 'membre', avant: docNeuf('map', 'group') },
      { nom: 'fragment gardé', attendu: 'membre', sauf: { invite: 404, joueur: 404, autre: 404, mjinv: 404 }, avant: docNeuf('map', null), avantTous: true },
    ],
  },
};

// Accès des routes de server/routes/auth.js (connexion, déconnexion, invitations, liens de réinitialisation, profil,
// mot de passe, sessions, santé). Les gestes qui ferment une session partent d'une session jetable ou d'un compte neuf :
// les sessions des acteurs du monde ne bougent jamais.
import { MOT_DE_PASSE, creerCampagne } from '../lib/api-monde.mjs';
import { sessionJetable, surCompteNeuf, ensemble } from '../lib/api-prep.mjs';

let n = 0;
const identifiant = () => `forge-nouveau-${process.pid}-${++n}`;

/** Invitation neuve dans une campagne jetable (accepter une invitation y fait entrer l'acteur, pas dans le monde). */
const invitationNeuve = async (m) => {
  const g = await creerCampagne(m, { nom: 'Forge invitation', leger: true });
  const r = await m.clients.mj.post(`/api/campaigns/${g.cid}/invites`, { role: 'player' });
  if (r.status !== 201) throw new Error(`invitation : ${r.status} ${r.text.slice(0, 100)}`);
  return { params: { token: r.body.token } };
};
/** Lien de réinitialisation neuf (administrateur) pour un compte neuf. */
const lienNeuf = async (m) => {
  const u = m.nouveauCompte('forge-oubli');
  const r = await m.clients.admin.post(`/api/admin/users/${u.id}/reset-link`, { confirm: true });
  if (r.status !== 201) throw new Error(`lien : ${r.status} ${r.text.slice(0, 100)}`);
  return { params: { token: r.body.token } };
};
/** Session jetable de l'acteur et sa référence (10 premiers caractères de l'empreinte). */
const sessionEtRef = async (m, f, a) => {
  if (!m.comptes[a]) return { params: { ref: 'forgeref00' } };
  const cookie = m.sessionJetable(a);
  const { sha256 } = await m.imp('server/lib/ids.js');
  return { params: { ref: sha256(cookie.split('=')[1]).slice(0, 10) } };
};

export default {
  // chacun se connecte avec un compte neuf (le compte bloqué avec le sien, refusé)
  'POST /auth/login': {
    attendu: 'public', sauf: { bloque: 403 },
    corps: (f, a, m) => ({ username: a === 'bloque' ? m.comptes.bloque.username : m.nouveauCompte('forge-connexion').username, password: MOT_DE_PASSE }),
  },
  'POST /auth/logout': { rejeu: 'ferme', attendu: 'public', avant: sessionJetable(), avantTous: true },
  'GET /invites/:token': { attendu: 'public', avant: invitationNeuve, avantTous: true },
  // connecté : l'acteur entre dans la campagne jetable (un membre y est déjà : 409) ; sans session : un compte est créé
  'POST /invites/:token/accept': {
    attendu: 'public', ok: 201, avant: invitationNeuve, avantTous: true, sauf: Object.fromEntries(['invite', 'joueur', 'autre', 'mjinv', 'mj2', 'mj'].map((a) => [a, '409 conflict'])),
    corps: () => ({ username: identifiant(), displayName: 'Nouveau de la Forge', password: 'Mot-de-passe-de-la-Forge-1' }),
  },
  'GET /reset/:token': { attendu: 'public', avant: lienNeuf, avantTous: true },
  // la session du navigateur est fermée : une session jetable
  'POST /reset/:token': { rejeu: 'ferme', attendu: 'public', avant: ensemble(lienNeuf, sessionJetable()), avantTous: true, corps: { password: 'Nouveau-mot-de-passe-Forge-2' } },
  'GET /me': { attendu: 'compte' },
  'PATCH /me': { attendu: 'compte', corps: (f, a, m) => ({ displayName: m.comptes[a]?.displayName || 'Forge' }) },
  // toutes les sessions du compte sont fermées : un compte neuf
  'POST /me/password': { rejeu: 'ferme', attendu: 'compte', avant: surCompteNeuf(), avantTous: true, corps: { current: MOT_DE_PASSE, next: 'Autre-mot-de-passe-Forge-3' } },
  'GET /me/sessions': { attendu: 'compte' },
  'DELETE /me/sessions/:ref': { attendu: 'compte', avant: sessionEtRef, avantTous: true },
  'GET /health': { attendu: 'public' },
};

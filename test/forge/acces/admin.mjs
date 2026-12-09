// Accès des routes de server/routes/admin.js (administration : comptes, adhésions, invitations, campagnes, journal,
// sauvegardes). Toute écriture exige { confirm: true } ; les comptes visés sont neufs (le monde garde les siens).
import { MOT_DE_PASSE } from '../lib/api-monde.mjs';

const ADMIN = { attendu: 'admin' };
const C = { confirm: true };
/** Compte neuf en paramètre :uid, pour tout acteur (un geste mal refusé ne touche jamais un compte du monde). */
const compteNeuf = async (m) => ({ params: { uid: m.nouveauCompte('forge-vise').id } });
const SUR_COMPTE_NEUF = { ...ADMIN, avant: compteNeuf, avantTous: true, corps: C };
/** Invitation neuve (compte seul) créée par l'administrateur. */
const invitationNeuve = async (m) => {
  const r = await m.clients.admin.post('/api/admin/invites', {});
  if (r.status !== 201) throw new Error(`invitation : ${r.status} ${r.text.slice(0, 100)}`);
  return { params: { ref: r.body.ref } };
};
/** Sauvegarde faite une fois par l'administrateur (gardée dans le monde ; sinon la plus récente de la liste). */
const sauvegarde = async (m) => {
  if (!m.sauvegardeForge) {
    const r = await m.clients.admin.post('/api/admin/backups', C);
    if (r.status === 201) m.sauvegardeForge = r.body.name;
    else m.sauvegardeForge = (await m.clients.admin.get('/api/admin/backups')).body?.items?.[0]?.name;
    if (!m.sauvegardeForge) throw new Error(`sauvegarde : ${r.status} ${r.text.slice(0, 100)}`);
  }
  return { params: { name: m.sauvegardeForge } };
};

export default {
  'GET /admin/users': ADMIN,
  'GET /admin/users/:uid': { ...ADMIN, params: { uid: (f, a, m) => m.comptes.joueur.id } },
  'POST /admin/users/:uid/reset-link': { ...SUR_COMPTE_NEUF, ok: 201 },
  'POST /admin/users/:uid/reset-link/revoke': SUR_COMPTE_NEUF,
  'POST /admin/users/:uid/disable': SUR_COMPTE_NEUF,
  'POST /admin/users/:uid/enable': SUR_COMPTE_NEUF,
  'POST /admin/users/:uid/signout': SUR_COMPTE_NEUF,
  'POST /admin/users/:uid/admin': { ...SUR_COMPTE_NEUF, corps: { ...C, isAdmin: true } },
  // l'administrateur n'a pas besoin d'être membre ; campagne jetable (l'autre joueur devient MJ, ou part)
  'POST /admin/campaigns/:cid/members/:uid/role': { ...ADMIN, isole: true, params: { uid: (f, a, m) => m.comptes.autre.id }, corps: { ...C, role: 'gm' } },
  'POST /admin/campaigns/:cid/members/:uid/remove': { ...ADMIN, isole: true, params: { uid: (f, a, m) => m.comptes.autre.id }, corps: C },
  'GET /admin/invites': ADMIN,
  'POST /admin/invites/:ref/revoke': { ...ADMIN, avant: invitationNeuve, params: { ref: 'f0f0f0f0f0f0' }, corps: C },
  'GET /admin/campaigns': ADMIN,
  'POST /admin/campaigns': { ...ADMIN, ok: 201, corps: { ...C, name: 'Campagne de l’administrateur de la Forge' } },
  'GET /admin/audit': ADMIN,
  // 3.2 (AD4) : rôles délégués, administrateur complet seulement ; le compte visé est neuf (rôle « comptes » posé)
  'GET /admin/roles': ADMIN,
  'POST /admin/roles/:uid': { ...SUR_COMPTE_NEUF, corps: { ...C, portees: ['comptes'] } },
  'GET /admin/backups': ADMIN,
  // une sauvegarde par quelques minutes au plus : celle-ci sert aussi au téléchargement (lancée avant lui)
  'POST /admin/backups': { ...ADMIN, ok: 201, corps: C, ordre: -50, apres: (m, f, a, r) => { if (r.status === 201) m.sauvegardeForge = r.body.name; } },
  // mot de passe redemandé ; les autres acteurs visent une sauvegarde qui n'existe pas (refusés avant)
  'POST /admin/backups/:name/download': { ...ADMIN, avant: sauvegarde, params: { name: 'grimoire-2000-01-01-0000.tar.gz' }, corps: { ...C, password: MOT_DE_PASSE } },
  'POST /admin/invites': { ...ADMIN, ok: 201, corps: { note: 'Invitation de la Forge' } },
};

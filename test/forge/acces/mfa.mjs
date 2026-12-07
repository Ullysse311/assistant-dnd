// Accès des routes de server/routes/mfa.js (double authentification et clés d'accès : connexion en deux temps, réglages
// du compte, administration). Chaque geste sur un compte part d'un compte neuf (les acteurs du monde restent sans double
// authentification) ; les clés d'accès sont factices (aucune cérémonie WebAuthn n'est simulée : un enregistrement ou une
// connexion par clé est refusé, 400).
import { MOT_DE_PASSE } from '../lib/api-monde.mjs';
import { surCompteNeuf, compteNeuf } from '../lib/api-prep.mjs';

const MDP = { password: MOT_DE_PASSE };
/** Connexion commencée par un compte neuf protégé par l'appli : jeton de l'étape et code du moment. */
const etapeNeuve = async (m) => {
  const c = await compteNeuf(m, { totp: true });
  const r = await m.anonyme.post('/api/auth/login', { username: c.user.username, password: MOT_DE_PASSE });
  if (!r.body?.mfa?.token) throw new Error(`connexion : ${r.status} ${r.text.slice(0, 100)}`);
  return { corps: { token: r.body.mfa.token, code: c.code() } };
};
/** Activation commencée (secret lu en base) : le code du moment confirme. */
const activationCommencee = surCompteNeuf({}, async (m, c) => {
  const r = await m.client('joueur', c.cookie).post('/api/me/2fa/totp/start', MDP);
  if (r.status !== 200) throw new Error(`activation : ${r.status} ${r.text.slice(0, 100)}`);
  const T = await m.imp('server/lib/totp.js');
  return { corps: { code: T.totp(T.base32Decode(r.body.secret)) } };
});

export default {
  'GET /auth/methods': { attendu: 'public' },
  'POST /auth/login/2fa': { attendu: 'public', avant: etapeNeuve, avantTous: true, corps: { token: 'jetonInconnu', code: '000000' } },
  'POST /auth/passkey/options': { attendu: 'public' },
  'POST /auth/passkey/login': { attendu: 'public', ok: '401 bad_passkey', corps: { credential: { id: 'forge', response: {} } } },
  'GET /me/2fa': { attendu: 'compte' },
  'POST /me/2fa/totp/start': { attendu: 'compte', avant: surCompteNeuf(), avantTous: true, corps: MDP },
  'POST /me/2fa/totp/confirm': { attendu: 'compte', avant: activationCommencee, avantTous: true, corps: { code: '000000' } },
  'POST /me/2fa/totp/disable': {
    attendu: 'compte', avantTous: true, corps: { ...MDP, code: '000000' },
    avant: surCompteNeuf({ totp: true }, async (m, c) => ({ corps: { ...MDP, code: c.code() } })),
  },
  'POST /me/2fa/backup-codes': { attendu: 'compte', avant: surCompteNeuf({ totp: true }), avantTous: true, corps: MDP },
  'POST /me/2fa/passkeys/options': { attendu: 'compte', avant: surCompteNeuf(), avantTous: true, corps: MDP },
  'POST /me/2fa/passkeys': { attendu: 'compte', ok: 400, avant: surCompteNeuf(), avantTous: true, corps: { credential: { id: 'forge', response: {} }, name: 'Clé' } },
  'PATCH /me/2fa/passkeys/:id': {
    attendu: 'compte', avantTous: true, params: { id: 'cleInconnue0' }, corps: { name: 'Clé renommée' },
    avant: surCompteNeuf({ cle: true }, async (m, c) => ({ params: { id: c.cleId } })),
  },
  'POST /me/2fa/passkeys/:id/remove': {
    attendu: 'compte', avantTous: true, params: { id: 'cleInconnue0' }, corps: MDP,
    avant: surCompteNeuf({ cle: true }, async (m, c) => ({ params: { id: c.cleId } })),
  },
  'GET /admin/mfa': { attendu: 'admin' },
  // l'obligation reste coupée (les acteurs du monde n'ont pas de double authentification)
  'PUT /admin/mfa/policy': {
    attendu: 'admin', corps: { confirm: true, admins: false, gms: false },
    // données hostiles : une valeur « vraie » allumerait l'obligation pour tout le monde ; remise à zéro ensuite
    apresHostile: async (m) => { const mfa = await m.imp('server/services/mfa.js'); mfa.setPolicy(m.ctx, { id: m.comptes.admin.id }, { admins: false, gms: false }); },
  },
  'POST /admin/users/:uid/2fa/reset': { attendu: 'admin', avantTous: true, avant: async (m) => ({ params: { uid: (await compteNeuf(m, { totp: true })).user.id } }), corps: { confirm: true } },
};

// Accès des routes de server/routes/courriels.js (courriels facultatifs : le monde a un SMTP_URL, l'environnement
// d'essai n'envoie rien). Les gestes sur l'adresse partent d'un compte neuf ; les limites d'envoi (en mémoire) sont
// remises à zéro avant chaque requête qui en a une.
import { MOT_DE_PASSE } from '../lib/api-monde.mjs';
import { surCompteNeuf, compteNeuf, ensemble } from '../lib/api-prep.mjs';

const ADRESSE = (c) => `${c.user.username}@forge.invalid`;
const sansLimites = async (m) => { m.ctx.mailLimits?.clear(); return {}; };
/** Compte neuf avec une adresse en attente de vérification ; rend le jeton (posé directement en base). */
async function adresseEnAttente(m, c) {
  const { sha256, now, addSeconds, newToken } = await m.imp('server/lib/ids.js');
  const token = newToken(24);
  m.ctx.db.prepare('INSERT INTO email_verifications (token_hash, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)').run(sha256(token), c.user.id, ADRESSE(c), now(), addSeconds(now(), 3600));
  return token;
}
const jetonVerification = async (m) => { const c = await compteNeuf(m); return { corps: { token: await adresseEnAttente(m, c) } }; };
const jetonDesinscription = async (m) => {
  const c = await compteNeuf(m);
  const { unsubToken } = await m.imp('server/services/courriels.js');
  return { token: unsubToken(m.ctx, c.user.id, 'digest') };
};

export default {
  'GET /mail/status': { attendu: 'public' },
  'GET /me/mail': { attendu: 'compte' },
  'POST /me/mail/address': { attendu: 'compte', avantTous: true, avant: ensemble(sansLimites, surCompteNeuf({}, async (m, c) => ({ corps: { email: ADRESSE(c), password: MOT_DE_PASSE } }))), corps: { email: 'x@forge.invalid', password: MOT_DE_PASSE } },
  'POST /me/mail/resend': { attendu: 'compte', avantTous: true, avant: ensemble(sansLimites, surCompteNeuf({}, async (m, c) => { await adresseEnAttente(m, c); return {}; })) },
  'DELETE /me/mail/address': { attendu: 'compte', avant: surCompteNeuf(), avantTous: true },
  'PATCH /me/mail/prefs': { attendu: 'compte', corps: { digest: false, reminders: false } },
  'POST /mail/verify': { attendu: 'public', avant: jetonVerification, avantTous: true, corps: { token: 'jetonInconnu' } },
  'GET /mail/unsubscribe/:token': { attendu: 'public', avant: async (m) => ({ params: await jetonDesinscription(m) }), avantTous: true },
  'POST /mail/unsubscribe': { attendu: 'public', avant: async (m) => ({ corps: await jetonDesinscription(m) }), avantTous: true },
  // réponse identique que le compte existe ou non
  'POST /auth/forgot': { attendu: 'public', avant: sansLimites, avantTous: true, corps: { login: 'forge-inconnu' } },
  // invitation par courriel (MJ ou administrateur) ; jeton d'une invitation neuve du MJ ; l'environnement d'essai
  // n'envoie rien : 409 essai (Forge : c'était 503 « réessaie plus tard », corrigé)
  'POST /campaigns/:cid/invites/send': {
    attendu: 'mj', ok: '409 essai', avantTous: true,
    avant: ensemble(sansLimites, async (m, f) => {
      const r = await m.clients.mj.post(`/api/campaigns/${f.cid}/invites`, { role: 'player' });
      return { corps: { token: r.body?.token || 'jetonInconnu', email: 'nouveau@forge.invalid' } };
    }),
  },
  // courriel d'essai : l'administrateur n'a pas d'adresse (400 email_missing), après le contrôle des droits
  'POST /admin/mail/test': { attendu: 'admin', ok: '400 email_missing', corps: { confirm: true } },
};

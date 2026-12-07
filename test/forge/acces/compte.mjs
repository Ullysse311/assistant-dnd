// Accès des routes de server/routes/compte.js (données du compte, suppression du compte, tableau de bord de
// l'administrateur). Les suppressions visent des comptes neufs.
import { MOT_DE_PASSE } from '../lib/api-monde.mjs';
import { surCompteNeuf, compteNeuf } from '../lib/api-prep.mjs';

const compteVise = async (m) => {
  const c = await compteNeuf(m, { prefixe: 'forge-vise' });
  return { params: { uid: c.user.id }, corps: { confirm: true, password: MOT_DE_PASSE, confirmText: c.user.username } };
};

export default {
  'GET /me/data': { attendu: 'compte' },
  // options de reconfirmation par clé d'accès : le compte neuf a une clé factice
  'POST /me/delete/passkey-options': { attendu: 'compte', avant: surCompteNeuf({ cle: true }), avantTous: true },
  // l'identifiant du compte est recopié pour confirmer
  'POST /me/delete': { rejeu: 'ferme', attendu: 'compte', avant: surCompteNeuf({}, async (m, c) => ({ corps: { password: MOT_DE_PASSE, confirmText: c.user.username } })), avantTous: true },
  'GET /admin/dashboard': { attendu: 'admin' },
  'GET /admin/users/:uid/deletion': { attendu: 'admin', avant: compteVise, avantTous: true },
  // l'administrateur n'a pas de clé d'accès : 400 (« saisis un code »), après le contrôle des droits
  'POST /admin/users/:uid/delete/passkey-options': { attendu: 'admin', ok: 400, avant: compteVise, avantTous: true },
  'POST /admin/users/:uid/delete': { attendu: 'admin', avant: compteVise, avantTous: true },
};

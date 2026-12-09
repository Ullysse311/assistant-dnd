// Accès des routes de server/routes/demandes.js (3.2, lot 8, AD7 : demandes d'accès des MJ). La demande part d'un
// compte neuf (le monde garde ses comptes, l'administrateur et les MJ déjà autorisés reçoivent 409 already_granted).
import { surCompteNeuf, compteNeuf } from '../lib/api-prep.mjs';

const DEMANDE = { campaignName: 'Table de la Forge', players: 4, message: 'Pour la Forge' };

/** Compte neuf qui envoie sa demande (paramètre :id), pour l'administrateur qui y répond. */
const demandeNeuve = async (m) => {
  const c = await compteNeuf(m, { prefixe: 'forge-demande' });
  const r = await m.client('joueur', c.cookie).post('/api/me/access-request', DEMANDE);
  if (r.status !== 201) throw new Error(`demande : ${r.status} ${r.text.slice(0, 100)}`);
  return { params: { id: r.body.request.id } };
};

export default {
  'GET /me/access-request': { attendu: 'compte' },
  'POST /me/access-request': { attendu: 'compte', ok: 201, avant: surCompteNeuf(), avantTous: true, corps: DEMANDE },
  // le compte neuf annule la demande qu'il vient d'envoyer
  'POST /me/access-request/:id/cancel': {
    attendu: 'compte', params: { id: 'forgeabsent01' }, avantTous: true,
    avant: surCompteNeuf({}, async (m, c) => {
      const r = await m.client('joueur', c.cookie).post('/api/me/access-request', DEMANDE);
      if (r.status !== 201) throw new Error(`demande : ${r.status} ${r.text.slice(0, 100)}`);
      return { params: { id: r.body.request.id } };
    }),
  },
  'GET /admin/access-requests': { attendu: 'admin' },
  'POST /admin/access-requests/:id/accept': { attendu: 'admin', params: { id: 'forgeabsent01' }, avant: demandeNeuve, corps: { confirm: true, maxCampaigns: 1 } },
  'POST /admin/access-requests/:id/refuse': { attendu: 'admin', params: { id: 'forgeabsent01' }, avant: demandeNeuve, corps: { confirm: true, reply: 'Pas maintenant' } },
};

// Accès des routes de server/routes/gifts.js (« Donner à… » : dons d'un joueur à un autre)
import { creer } from '../lib/api-prep.mjs';

/** Don neuf du joueur au personnage de l'autre joueur (1 pc), en attente. */
const donNeuf = async (m, f) => ({ params: { id: (await creer(m, f, 'joueur', '/gifts', { characterId: f.perso, to: f.persoAutre, amount: 1, unit: 'cp' })).gift.id } });
/** Don neuf, déjà accepté par l'autre joueur (le rendre). */
const donAccepte = async (m, f) => {
  const p = await donNeuf(m, f);
  await creer(m, f, 'autre', `/gifts/${p.params.id}/accept`, {});
  return p;
};
// seuls le donneur (le joueur) et celui qui reçoit (l'autre joueur) voient le don
const HORS_DU_DON = { invite: 404, mjinv: 404, mj2: 404, mj: 404 };

export default {
  'GET /campaigns/:cid/gifts': { attendu: 'membre' },
  // seuls les joueurs donnent, depuis un de leurs personnages (l'autre joueur et le MJ invité n'ont pas ce personnage : 400)
  'POST /campaigns/:cid/gifts': { attendu: 'membre', ok: 201, sauf: { invite: 403, mj2: 403, mj: 403, autre: 400, mjinv: 400 }, corps: (f) => ({ characterId: f.perso, to: f.persoAutre, amount: 1, unit: 'cp', note: 'Forge' }) },
  'POST /campaigns/:cid/gifts/:id/accept': { attendu: 'membre', sauf: { ...HORS_DU_DON, joueur: 403 }, avant: donNeuf },
  'POST /campaigns/:cid/gifts/:id/decline': { attendu: 'membre', sauf: { ...HORS_DU_DON, joueur: 403 }, avant: donNeuf },
  'POST /campaigns/:cid/gifts/:id/cancel': { attendu: 'membre', sauf: { ...HORS_DU_DON, autre: 403 }, avant: donNeuf },
  'POST /campaigns/:cid/gifts/:id/return': { attendu: 'membre', sauf: { ...HORS_DU_DON, joueur: 403 }, avant: donAccepte },
};

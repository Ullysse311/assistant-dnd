// Accès des routes de server/routes/loot.js (« Prendre » et « Rendre » sur un butin ; module « butin »)
import { creer } from '../lib/api-prep.mjs';

/** Personnage de l'acteur (le MJ n'en a pas : celui du joueur, refusé). */
export const persoDe = (f, a) => (a === 'autre' ? f.persoAutre : a === 'mjinv' ? f.persoMjinv : f.perso);
const priseNeuve = async (m, f) => ({ corps: { i: 4, takeId: (await creer(m, f, 'joueur', `/loot/${f.butin}/take`, { i: 4, qty: 1, characterId: f.perso })).take.id } });

export default {
  // pour un de ses personnages : les joueurs ; un MJ sans personnage reçoit 400 ; l'invité 403
  'POST /campaigns/:cid/loot/:id/take': { attendu: 'ecrivain', module: 'butin', sauf: { mj2: 400, mj: 400 }, corps: (f, a) => ({ i: 0, qty: 1, characterId: persoDe(f, a) }) },
  // celui qui a pris (le joueur) ou un MJ
  'POST /campaigns/:cid/loot/:id/untake': { attendu: 'ecrivain', module: 'butin', sauf: { autre: 403, mjinv: 403 }, corps: (f) => ({ i: 5, takeId: f.prise }), avant: priseNeuve },
};

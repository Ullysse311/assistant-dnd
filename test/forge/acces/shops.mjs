// Accès des routes de server/routes/shops.js (boutique du marchand : achat et annulation ; module « marchand »)
import { creer } from '../lib/api-prep.mjs';
import { persoDe } from './loot.mjs';

const achatNeuf = async (m, f) => ({ corps: { i: 0, saleId: (await creer(m, f, 'joueur', `/shops/${f.boutique}/buy`, { i: 0, qty: 1, characterId: f.perso })).sale.id } });

export default {
  // pour un de ses personnages, avec de quoi payer : seul le personnage du joueur est riche (les autres demandent 50 cordes,
  // 50 po : plus que les dons reçus pendant la Forge) ; un MJ sans personnage : 400
  'POST /campaigns/:cid/shops/:id/buy': {
    attendu: 'ecrivain', module: 'marchand', sauf: { autre: 400, mjinv: 400, mj2: 400, mj: 400 },
    corps: (f, a) => (a === 'joueur' ? { i: 0, qty: 1, characterId: f.perso } : { i: 1, qty: 50, characterId: persoDe(f, a) }),
  },
  // l'acheteur seul (le joueur)
  'POST /campaigns/:cid/shops/:id/refund': { attendu: 'ecrivain', module: 'marchand', sauf: { autre: 403, mjinv: 403, mj2: 403, mj: 403 }, corps: (f) => ({ i: 1, saleId: f.achat }), avant: achatNeuf },
};

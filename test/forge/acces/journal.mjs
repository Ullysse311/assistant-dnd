// Accès des routes de server/routes/journal.js (3.1, lot 5 : journal de la fiche et du combat BK4, frise JO5)
import { creer } from '../lib/api-prep.mjs';

// la frise : le joueur du personnage, et les MJ selon ce que le joueur leur montre (fiche du monde : partage « fiche »
// avec le MJ) ; ni l'autre joueur, ni l'invité, ni le MJ invité d'une sortie (pas MJ de la campagne)
const FRISE = { invite: 403, autre: 403, mjinv: 403 };
// gestes sur la fiche : le joueur seul
const JOUEUR_SEUL = { invite: 403, autre: 403, mjinv: 403, mj2: 403, mj: 403 };

/** Le dernier moment de la frise du personnage du joueur (revenir à lui ne change rien, mais reste un geste). */
const dernierMoment = async (m, f) => {
  const r = await m.clients.joueur.get(`/api/campaigns/${f.cid}/characters/${f.perso}/timeline`);
  if (r.status !== 200 || !r.body?.items?.length) throw new Error(`frise ${r.status}`);
  return { corps: { event: r.body.items[0].id } };
};
/** Un geste du joueur annulé, à rétablir. */
const annulation = async (m, f) => {
  await creer(m, f, 'joueur', `/characters/${f.perso}/actions`, { action: 'money', args: { amount: 1, unit: 'cp' } });
  await creer(m, f, 'joueur', `/characters/${f.perso}/undo`, {});
  return {};
};

export default {
  'GET /campaigns/:cid/characters/:id/timeline': { attendu: 'membre', sauf: FRISE },
  'GET /campaigns/:cid/characters/:id/timeline/state': { attendu: 'membre', sauf: FRISE },
  'GET /campaigns/:cid/characters/:id/timeline/compare': { attendu: 'membre', sauf: FRISE },
  'POST /campaigns/:cid/characters/:id/revert': { attendu: 'membre', sauf: JOUEUR_SEUL, avant: dernierMoment },
  'POST /campaigns/:cid/characters/:id/redo': { attendu: 'membre', sauf: JOUEUR_SEUL, avant: annulation },
  // bilan et journal d'un combat : tout membre, chacun selon ses droits (lignes secrètes au MJ et à leur auteur)
  'GET /campaigns/:cid/combats/:id/report': { attendu: 'membre' },
  'GET /campaigns/:cid/combats/:id/journal': { attendu: 'membre' },
};

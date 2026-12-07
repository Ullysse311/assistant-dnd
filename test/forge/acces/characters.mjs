// Accès des routes de server/routes/characters.js (personnages, fiche, actions du moteur, annulation, bonus du MJ)
import { neuf, creer } from '../lib/api-prep.mjs';

// le joueur du personnage seul (les autres membres le lisent selon son partage, sans le modifier)
const JOUEUR_SEUL = { invite: 403, autre: 403, mjinv: 403, mj2: 403, mj: 403 };

/** Fiche actuelle du personnage du joueur (édition libre : le même contenu, renvoyé). */
const ficheActuelle = async (m, f) => {
  const r = await m.clients.joueur.get(`/api/campaigns/${f.cid}/characters/${f.perso}`);
  if (r.status !== 200) throw new Error(`fiche ${r.status}`);
  return { corps: { sheet: r.body.sheet, label: 'Forge' } };
};
/** Un geste du joueur (1 pc de plus) à annuler. */
const gesteAAnnuler = async (m, f) => {
  const r = await m.clients.joueur.post(`/api/campaigns/${f.cid}/characters/${f.perso}/actions`, { action: 'money', args: { amount: 1, unit: 'cp' } });
  if (r.status !== 200) throw new Error(`geste ${r.status}`);
  return {};
};

export default {
  'GET /campaigns/:cid/characters': { attendu: 'membre' },
  'POST /campaigns/:cid/characters': { attendu: 'ecrivain', ok: 201, corps: { name: 'Forge Recrue', shareGroup: 'status' } },
  // vue projetée selon le partage (contenu vérifié par QA5)
  'GET /campaigns/:cid/characters/:id': { attendu: 'membre' },
  'PATCH /campaigns/:cid/characters/:id': { attendu: 'membre', sauf: JOUEUR_SEUL, corps: { name: 'Forge Héros' } },
  'PUT /campaigns/:cid/characters/:id/sheet': { attendu: 'membre', sauf: JOUEUR_SEUL, corps: { sheet: { name: 'Fiche refusée' } }, avant: ficheActuelle },
  // une action ordinaire (argent) : le joueur seul ; le MJ n'agit que sur les créatures du personnage
  'POST /campaigns/:cid/characters/:id/actions': { attendu: 'membre', sauf: JOUEUR_SEUL, corps: { action: 'money', args: { amount: 1, unit: 'cp' } } },
  'POST /campaigns/:cid/characters/:id/undo': { attendu: 'membre', sauf: JOUEUR_SEUL, avant: gesteAAnnuler },
  'GET /campaigns/:cid/characters/:id/history': { attendu: 'membre', sauf: JOUEUR_SEUL },
  'DELETE /campaigns/:cid/characters/:id': { attendu: 'membre', sauf: JOUEUR_SEUL, avant: neuf('joueur', '/characters', { name: 'Forge Jetable' }) },
  // bonus du MJ : lus par un MJ ou le joueur du personnage (404 pour les autres), posés et retirés par un MJ
  'GET /campaigns/:cid/characters/:id/gm-bonuses': { attendu: 'membre', sauf: { invite: 404, autre: 404, mjinv: 404 } },
  'POST /campaigns/:cid/characters/:id/gm-bonuses': { attendu: 'mj', ok: 201, corps: { target: 'ac', value: 1, label: 'Forge' } },
  'DELETE /campaigns/:cid/characters/:id/gm-bonuses/:bid': { attendu: 'mj', avant: async (m, f) => ({ params: { bid: (await creer(m, f, 'mj', `/characters/${f.perso}/gm-bonuses`, { target: 'init', value: 1, label: 'Jetable' })).bonus.id } }) },
};

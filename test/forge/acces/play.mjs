// Accès des routes de server/routes/play.js (combat, soirée et son fil, demandes de jet, succès, panthéon,
// notifications, abonnement aux notifications push)
import { neuf, creer } from '../lib/api-prep.mjs';

const TOUS_400 = { invite: 400, joueur: 400, autre: 400, mjinv: 400, mj2: 400, mj: 400 };

/** Soirée neuve lancée par le MJ, le joueur présent (« terminer » : présents ou MJ). */
const soireeNeuve = async (m, f) => {
  const s = await creer(m, f, 'mj', '/sessions', { title: 'Soirée jetable' });
  await creer(m, f, 'joueur', `/sessions/${s.id}/join`, { characterId: f.perso });
  return { params: { id: s.id } };
};
/** Après un combat lancé par la matrice : il se termine (l'état de la campagne ne change pas). */
const finirCombat = async (m, f, acteur, r) => {
  if (r.status === 201 && r.body?.id) await m.clients.mj.post(`/api/campaigns/${f.cid}/combats/${r.body.id}/ops`, { action: 'end', args: {} });
};
/** Après une soirée lancée par la matrice : elle se termine. */
const finirSoiree = async (m, f, acteur, r) => {
  if (r.status === 201 && r.body?.id) await m.clients.mj.post(`/api/campaigns/${f.cid}/sessions/${r.body.id}/end`, {});
};

export default {
  'GET /campaigns/:cid/combat': { attendu: 'membre' },
  'GET /campaigns/:cid/combats': { attendu: 'membre' },
  'GET /campaigns/:cid/combats/:id': { attendu: 'membre' },
  // tout membre sauf l'invité lance un combat ; un seul combat en cours à la fois (409), celui de la matrice se termine aussitôt
  'POST /campaigns/:cid/combats': {
    attendu: 'ecrivain', ok: [201, '409 conflict'], corps: { name: 'Combat de la Forge', combatants: [{ kind: 'npc', name: 'Rat', init: 5, hp: 3, ac: 10 }] }, apres: finirCombat,
    etats: { E1: { joueur: '409 conflict', autre: '409 conflict', mjinv: '409 conflict', mj2: '409 conflict', mj: '409 conflict' } },
  },
  // initiative d'un monstre : le meneur du combat (un MJ) ; combat terminé : 400 pour tout membre
  'POST /campaigns/:cid/combats/:id/ops': { attendu: 'mj', corps: (f) => ({ action: 'setInit', args: { id: f.combattant, init: 12 } }), etats: { sansCombat: TOUS_400 } },
  'GET /campaigns/:cid/sessions/live': { attendu: 'membre' },
  'POST /campaigns/:cid/sessions': { attendu: 'ecrivain', ok: 201, corps: { title: 'Soirée de la matrice' }, apres: finirSoiree },
  'POST /campaigns/:cid/sessions/:id/join': { attendu: 'ecrivain', corps: {} },
  'POST /campaigns/:cid/sessions/:id/leave': { attendu: 'ecrivain', apres: async (m, f, a, r) => { if (r.status === 200) await m.clients[a].post(`/api/campaigns/${f.cid}/sessions/${f.session}/join`, a === 'joueur' ? { characterId: f.perso } : {}); } },
  'GET /campaigns/:cid/sessions/:id/feed': { attendu: 'membre' },
  'POST /campaigns/:cid/sessions/:id/feed': { attendu: 'ecrivain', ok: 201, corps: { body: 'Ligne de la Forge', kind: 'note' } },
  // présents (le joueur) ou MJ ; soirée neuve à chaque fois
  // la soirée jetable que l'acteur n'a pas pu terminer est terminée par le MJ (aucune soirée ne reste ouverte)
  'POST /campaigns/:cid/sessions/:id/end': {
    attendu: 'membre', sauf: { invite: 403, autre: 403, mjinv: 403 }, avant: soireeNeuve, avantTous: true,
    apres: async (m, f, a, r, prep) => { if (r.status !== 200 && prep?.params?.id) await m.clients.mj.post(`/api/campaigns/${f.cid}/sessions/${prep.params.id}/end`, {}); },
  },
  // reprise (on: false) : un MJ ; soirée terminée : 400
  'POST /campaigns/:cid/sessions/:id/pause': { attendu: 'mj', corps: { on: false }, etats: { sansSoiree: { mj: 400, mj2: 400 } } },
  'GET /campaigns/:cid/sessions/:id/digest': { attendu: 'membre' },
  'GET /campaigns/:cid/roll-requests': { attendu: 'membre' },
  'POST /campaigns/:cid/roll-requests': { attendu: 'mj', ok: 201, corps: (f) => ({ check: { type: 'save', id: 'dex' }, targets: [f.perso], dc: 10 }) },
  'POST /campaigns/:cid/roll-requests/:id/close': { attendu: 'mj', avant: neuf('mj', '/roll-requests', (f) => ({ check: { type: 'skill', id: 'stealth' }, targets: [f.perso] })) },
  'GET /campaigns/:cid/achievements': { attendu: 'membre', module: 'trophees' },
  'GET /campaigns/:cid/pantheon': { attendu: 'membre', module: 'trophees' },
  // 3.1 (VP39) : cosmétiques gagnés. Lecture : tout membre (module éteint : `off`, rien de débloqué, pas de 403) ;
  // vitrine : le joueur du personnage seul (même le MJ : 403) ; titres maison : le MJ seul (module éteint : 403 module_off)
  'GET /campaigns/:cid/prestige': { attendu: 'membre' },
  'PUT /campaigns/:cid/characters/:id/vitrine': { attendu: 'membre', sauf: { invite: 403, autre: 403, mjinv: 403, mj2: 403, mj: 403 }, corps: {} },
  'POST /campaigns/:cid/prestige/titles': { attendu: 'mj', ok: 201, module: 'trophees', corps: (f) => ({ text: 'Titre de la Forge', chars: [f.perso] }) },
  // titre neuf pour chacun (les refusés visent un titre neuf aussi : 403 avant de le chercher)
  'PUT /campaigns/:cid/prestige/titles/:id': { attendu: 'mj', module: 'trophees', avant: neuf('mj', '/prestige/titles', { text: 'Titre jetable', chars: [] }), avantTous: true, corps: { text: 'Titre renommé' } },
  // 3.1 (JO7) : tableau de bord personnel (mes propres jets seulement : rien à refuser à un membre)
  'GET /campaigns/:cid/me/stats': { attendu: 'membre' },
  'GET /notifications': { attendu: 'compte' },
  'POST /notifications/read': { attendu: 'compte', corps: { ids: 'all' } },
  // 3.0 (lot 3, UX5) : annuler « marquer lue » ; un identifiant d'un autre compte (ou inconnu) n'est jamais touché
  'POST /notifications/unread': { attendu: 'compte', corps: { ids: ['notifinconnue'] } },
  'POST /push/subscribe': { attendu: 'compte', corps: { endpoint: 'https://push.forge.invalid/abonnement', keys: { p256dh: 'BOr8oQ3nZ9ExYv0V1sQ2m2l8b0u9qS5gk7oUuM4aJm1nR2w3e4t5y6u7i8o9p0a1s2d3f4g5h6j7k8l9z0x1c2v3', auth: 'k8JV6sjdbhAi-n6hJ1Abcw' } } },
  'POST /push/unsubscribe': { attendu: 'compte', corps: { endpoint: 'https://push.forge.invalid/abonnement' } },
};

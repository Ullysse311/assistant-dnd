// Accès des routes de server/routes/campaigns.js (campagnes, membres, invitations, préférences, vues proposées, activité)
import { neuf, compte } from '../lib/api-prep.mjs';
import { creerCampagne } from '../lib/api-monde.mjs';

const VUE = { kind: 'grimoire-view', v: 2, surface: 'dashboard', name: 'Vue de la Forge', layout: 'grid', cols: 2, widgets: [{ type: 'notes', size: 'm' }] };

export default {
  'GET /campaigns': { attendu: 'compte' },
  // administrateur, ou compte qui a le droit de créer des campagnes (le MJ du monde l'a)
  'POST /campaigns': { attendu: 'admin', sauf: { mj: 'ok' }, ok: 201, corps: { name: 'Campagne de la Forge' } },
  'GET /campaigns/:cid': { attendu: 'membre' },
  'PATCH /campaigns/:cid': { attendu: 'mj', corps: (f) => ({ name: f.nom }) },
  'GET /campaigns/:cid/members': { attendu: 'membre' },
  // le rôle de l'autre joueur reste « joueur » : rien ne change, les droits seuls sont essayés
  'PATCH /campaigns/:cid/members/:uid': { attendu: 'mj', params: { uid: compte('autre') }, corps: { role: 'player' } },
  // le MJ retire l'autre joueur ; l'autre joueur, lui, quitte la campagne (permis même archivée) ; campagne jetable
  'DELETE /campaigns/:cid/members/:uid': { attendu: 'mj', sauf: { autre: 'ok' }, isole: true, params: { uid: compte('autre') }, etats: { archive: { autre: 'ok' } } },
  'GET /campaigns/:cid/invites': { attendu: 'mj' },
  'POST /campaigns/:cid/invites': { attendu: 'mj', ok: 201, corps: { role: 'player' } },
  'DELETE /campaigns/:cid/invites/:ref': { attendu: 'mj', avant: neuf('mj', '/invites', { role: 'player' }, (b) => b.ref, 'ref') },
  'GET /campaigns/:cid/prefs': { attendu: 'membre' },
  'PATCH /campaigns/:cid/prefs': { attendu: 'membre', archive: 'permis', corps: { forge: 1 } },
  'PUT /campaigns/:cid/prefs': { attendu: 'membre', archive: 'permis', corps: { forge: 1 } },
  'GET /campaigns/:cid/layouts/templates': { attendu: 'membre' },
  'POST /campaigns/:cid/layouts/templates': { attendu: 'mj', ok: 201, corps: { surface: 'dashboard', name: 'Vue de la Forge', view: VUE } },
  'DELETE /campaigns/:cid/layouts/templates/:tid': { attendu: 'mj', avant: neuf('mj', '/layouts/templates', { surface: 'dashboard', name: 'Vue jetable', view: VUE }, (b) => b.id, 'tid') },
  // vérifie seulement une vue (rien n'est écrit) ; comme toute écriture, refusée dans une campagne archivée
  'POST /campaigns/:cid/layouts/import': { attendu: 'membre', corps: { surface: 'dashboard', view: VUE } },
  'GET /campaigns/:cid/activity': { attendu: 'membre' },
};
export { creerCampagne };

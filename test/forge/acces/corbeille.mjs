// Accès des routes de server/routes/corbeille.js (3.0, UX6 : corbeille unique de la campagne). Chacun voit et restaure
// ce qui lui appartient ; un MJ voit et remet ce qui était montré au groupe, sans jamais le supprimer pour de bon ; un
// joueur ne voit pas la corbeille d'un autre (404).
import { creer } from '../lib/api-prep.mjs';

/** Élément neuf du joueur mis à la corbeille ; `body` : l'entrée créée (note privée par défaut). */
const jete = (body = { type: 'note', title: 'Note jetée', visibility: 'private' }) => async (m, f) => {
  const e = await creer(m, f, 'joueur', '/entries', body);
  const r = await m.clients.joueur.del(`/api/campaigns/${f.cid}/entries/${e.id}`);
  if (r.status !== 200) throw new Error(`corbeille ${r.status}`);
  return { params: { id: e.id } };
};
const PUBLIEE = { type: 'npc', title: 'PNJ jeté', visibility: 'group', collab: true };
// une entrée montrée au groupe : les MJ la voient (et la remettent) ; les autres membres non
const AUX_MJ = { invite: 404, autre: 404, mjinv: 404, mj2: 'ok', mj: 'ok' };

export default {
  'GET /campaigns/:cid/trash': { attendu: 'membre' },
  // vider sa corbeille (ses propres entrées) : confirmation exigée ; l'invité n'écrit jamais
  'POST /campaigns/:cid/trash/empty': { attendu: 'ecrivain', corps: { confirm: true } },
  'POST /campaigns/:cid/trash/:id/restore': {
    variantes: [
      { nom: 'note privée', attendu: 'proprio', params: { id: 'corbeille' }, avant: jete() },
      { nom: 'montrée au groupe', attendu: 'proprio', sauf: AUX_MJ, params: { id: 'corbeille' }, avant: jete(PUBLIEE), avantTous: true },
    ],
  },
  'DELETE /campaigns/:cid/trash/:id': {
    variantes: [
      { nom: 'note privée', attendu: 'proprio', params: { id: 'corbeille' }, avant: jete() },
      { nom: 'montrée au groupe', attendu: 'proprio', sauf: { ...AUX_MJ, mj2: 403, mj: 403 }, params: { id: 'corbeille' }, avant: jete(PUBLIEE), avantTous: true },
    ],
  },
};

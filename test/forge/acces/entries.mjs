// Accès des routes de server/routes/entries.js (entrées : lecture, écriture, visibilité, corbeille, liens, commentaires,
// votes, questions au MJ, plateau d'une carte)
import { entreeNeuve, neuf, creer } from '../lib/api-prep.mjs';

/** Élément neuf du joueur, mis à la corbeille (restaurer, purger). */
const corbeilleNeuve = async (m, f) => {
  const e = await creer(m, f, 'joueur', '/entries', { type: 'note', title: 'Note jetée', visibility: 'private' });
  const r = await m.clients.joueur.del(`/api/campaigns/${f.cid}/entries/${e.id}`);
  if (r.status !== 200) throw new Error(`corbeille ${r.status}`);
  return { params: { id: e.id } };
};
// sauf mention, la cible est le PNJ publié au groupe par le joueur, page commune (collab)
const LECTEURS_SEULS = { invite: 403, autre: 403, mjinv: 403 };

export default {
  'GET /campaigns/:cid/entries': { attendu: 'membre' },
  'POST /campaigns/:cid/entries': { attendu: 'ecrivain', ok: 201, corps: { type: 'note', title: 'Note de la Forge', body: 'Texte', visibility: 'private' } },
  'GET /campaigns/:cid/entries/:id': {
    variantes: [
      { nom: 'note privée', attendu: 'proprio', params: { id: 'note' } },
      { nom: 'entrée du MJ', attendu: 'membre', params: { id: 'noteMj' }, sauf: { invite: 404, joueur: 404, autre: 404, mjinv: 404 } },
      { nom: 'partagée avec l’autre joueur', attendu: 'proprio', params: { id: 'noteCustom' }, sauf: { autre: 'ok' } },
      { nom: 'publiée', attendu: 'membre' },
      { nom: 'corbeille', attendu: 'proprio', params: { id: 'corbeille' } },
      { nom: 'note du MJ invité (sortie)', attendu: 'membre', params: { id: 'noteExpedition' }, sauf: { invite: 404, joueur: 404, autre: 404 } },
      { nom: 'note de l’ancien membre', attendu: 'membre', params: { id: 'noteAncien' }, sauf: { invite: 404, joueur: 404, autre: 404, mjinv: 404, mj2: 404, mj: 404 } },
    ],
  },
  'PATCH /campaigns/:cid/entries/:id': {
    variantes: [
      { nom: 'page commune', attendu: 'ecrivain', corps: { body: 'Un aubergiste bavard.' } },
      { nom: 'note privée', attendu: 'proprio', params: { id: 'note' }, corps: { body: 'Rien que pour moi.' } },
      { nom: 'entrée du MJ', attendu: 'membre', params: { id: 'noteMj' }, sauf: { invite: 404, joueur: 404, autre: 404, mjinv: 404, mj2: 403 }, corps: { body: 'Le traître est l’aubergiste.' } },
    ],
  },
  // seul l'auteur publie ou dépublie (la visibilité ne change pas ici : publiée au groupe, page commune)
  'POST /campaigns/:cid/entries/:id/visibility': { attendu: 'membre', sauf: { invite: 403, autre: 403, mjinv: 403, mj2: 403, mj: 403 }, corps: { visibility: 'group', collab: true } },
  // corbeille : l'auteur, ou un MJ qui masque une entrée publiée ; élément neuf pour chaque requête qui réussit
  'DELETE /campaigns/:cid/entries/:id': {
    variantes: [
      { nom: 'publiée', attendu: 'membre', sauf: LECTEURS_SEULS, avant: entreeNeuve('joueur', { type: 'npc', title: 'PNJ jetable', visibility: 'group', collab: true }) },
      { nom: 'note privée', attendu: 'proprio', params: { id: 'note' }, avant: entreeNeuve('joueur', { type: 'note', title: 'Privée jetable', visibility: 'private' }) },
    ],
  },
  'POST /campaigns/:cid/entries/:id/restore': { attendu: 'proprio', params: { id: 'corbeille' }, avant: corbeilleNeuve },
  'DELETE /campaigns/:cid/entries/:id/purge': { attendu: 'proprio', params: { id: 'corbeille' }, avant: corbeilleNeuve },
  'GET /campaigns/:cid/entries/:id/revisions': { attendu: 'membre' },
  'POST /campaigns/:cid/entries/:id/links': { attendu: 'ecrivain', corps: (f) => ({ to: f.quete }) },
  'DELETE /campaigns/:cid/entries/:id/links/:to': { attendu: 'ecrivain' },
  'POST /campaigns/:cid/entries/:id/comments': { attendu: 'ecrivain', ok: 201, corps: { body: 'Commentaire de la Forge' } },
  // l'auteur du commentaire ou un MJ
  'DELETE /campaigns/:cid/comments/:commentId': { attendu: 'membre', sauf: LECTEURS_SEULS, avant: neuf('joueur', (f) => `/entries/${f.noteGroupe}/comments`, { body: 'Commentaire jetable' }, (b) => b.id, 'commentId') },
  // question « Au MJ » du joueur (visibilité gm) : un MJ la classe ; le joueur la lit sans la classer
  'POST /campaigns/:cid/entries/:id/resolve': { attendu: 'mj', params: { id: 'question' }, sauf: { invite: 404, autre: 404, mjinv: 404 }, corps: { resolved: true, answer: 'Oui, avec une corde.' } },
  'POST /campaigns/:cid/entries/:id/vote': { attendu: 'ecrivain', params: { id: 'rumeur' }, module: 'rumeurs', corps: { value: 1 } },
  'GET /campaigns/:cid/entries/:id/board': { attendu: 'membre', params: { id: 'carte' } },
  // réglages du plateau : le MJ ou l'auteur de la carte (ici le MJ) ; un invité ne touche à rien
  'POST /campaigns/:cid/entries/:id/board': { attendu: 'mj', params: { id: 'carte' }, corps: { op: 'settings', playersMove: true } },
};

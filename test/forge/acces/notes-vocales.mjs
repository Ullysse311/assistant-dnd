// Accès des routes de server/routes/notes-vocales.js (3.2, lot 9, JO9 : notes vocales de session)
// Une note vocale est privée à son auteur : tout autre membre, MJ compris, reçoit 404 (elle n'existe pas pour lui).
// Elle s'enregistre pendant une session en cours (409 sinon) ; sans session, la note du joueur ne peut être préparée.
import { formulaireFichier } from '../lib/api-monde.mjs';

// premiers octets d'un WebM (EBML) : le serveur reconnaît le son par ses octets
const WEBM = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('\x9fB\x86\x81\x01webm'), Buffer.alloc(200, 7)]);
const formulaire = () => formulaireFichier(WEBM, 'note.webm', { durationS: 3 }, 'audio/webm');
/** Note vocale neuve du joueur (session en cours). */
const noteNeuve = async (m, f) => {
  const r = await m.clients.joueur.req('POST', `/api/campaigns/${f.cid}/voice-notes`, { form: formulaire() });
  if (r.status !== 201) throw new Error(`note vocale ${r.status} ${r.text.slice(0, 100)}`);
  return { params: { id: r.body.id } };
};
// les autres visent une note privée ordinaire du joueur : pas une note vocale, 404
const params = { id: 'note' };
const SANS_SOIREE_ECRIRE = { joueur: '409 no_live_session', autre: '409 no_live_session', mjinv: '409 no_live_session', mj2: '409 no_live_session', mj: '409 no_live_session' };

export default {
  // ses notes (et pour un MJ celles qu'on lui a partagées) ; l'invité : liste vide
  'GET /campaigns/:cid/voice-notes': { attendu: 'membre' },
  'POST /campaigns/:cid/voice-notes': { attendu: 'ecrivain', ok: 201, formulaire, etats: { sansSoiree: SANS_SOIREE_ECRIRE } },
  // partager, reprendre, supprimer : l'auteur seul
  'POST /campaigns/:cid/voice-notes/:id/share': { attendu: 'proprio', params, corps: { to: 'gm' }, avant: noteNeuve, etats: { sansSoiree: { joueur: 404 } } },
  'DELETE /campaigns/:cid/voice-notes/:id': { attendu: 'proprio', params, avant: noteNeuve, etats: { sansSoiree: { joueur: 404 } } },
};

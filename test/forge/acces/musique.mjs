// Accès des routes de server/routes/musique.js (4.0, chantier musique : Spotify par compte, playlist de campagne,
// YouTube sur l'écran de table ; module « ambiance »). Compte Spotify : tout compte connecté, pour lui-même. Musique de
// la campagne : MJ seulement (les deux MJ), le contrôle des droits passe avant Spotify : sur un serveur sans
// SPOTIFY_CLIENT_ID (la Forge), un MJ reçoit 404 spotify_off pour tout ce qui parle à Spotify. Écran de table : le
// jeton seul ; module éteint ou campagne archivée : 200 { off: true }, jamais une vidéo.
import { jeton } from './display.mjs';

const SPOTIFY_COUPE = '404 spotify_off';
// l'écran reçoit un état « éteint » (200) quand le module est éteint ou la campagne archivée
const ETEINT = { modules: { ecran: 'ok' }, archive: { ecran: 'ok' } };

export default {
  // compte Spotify de chacun (statut, liaison, déliaison)
  'GET /me/spotify': { attendu: 'compte' },
  'POST /me/spotify/link': { attendu: 'compte', ok: SPOTIFY_COUPE, corps: { retour: 'reglages/musique' } },
  'DELETE /me/spotify': { attendu: 'compte' },
  // retour de Spotify : toujours une redirection vers l'appli (l'échec est noté pour le compte, jamais dans l'adresse)
  'GET /spotify/retour': { attendu: 'public', ok: 303, requete: { code: 'codeDeLaForge', state: 'etatInconnuDeLaForge' } },
  // doublure des tests de bout en bout : introuvable sur un serveur sans GRIMOIRE_TEST_SPOTIFY
  'GET /spotify/doublure/authorize': { attendu: 'public', ok: '404 not_found' },
  // musique de la campagne : MJ
  'GET /campaigns/:cid/musique': { attendu: 'mj', module: 'ambiance' },
  'GET /campaigns/:cid/musique/spotify/player': { attendu: 'mj', module: 'ambiance', ok: SPOTIFY_COUPE },
  'POST /campaigns/:cid/musique/spotify/player': { attendu: 'mj', module: 'ambiance', ok: SPOTIFY_COUPE, corps: { action: 'pause' } },
  'GET /campaigns/:cid/musique/spotify/playlists': { attendu: 'mj', module: 'ambiance', ok: SPOTIFY_COUPE },
  'PUT /campaigns/:cid/musique/spotify/playlist': { attendu: 'mj', module: 'ambiance', ok: SPOTIFY_COUPE, corps: { create: true } },
  'DELETE /campaigns/:cid/musique/spotify/playlist': { attendu: 'mj', module: 'ambiance' },
  'GET /campaigns/:cid/musique/spotify/search': { attendu: 'mj', module: 'ambiance', ok: SPOTIFY_COUPE, requete: { q: 'taverne' } },
  // ajouter un titre : sans playlist choisie, le MJ reçoit 409 avant tout appel à Spotify
  'POST /campaigns/:cid/musique/spotify/playlist/items': { attendu: 'mj', module: 'ambiance', ok: '409 music_no_playlist', corps: { uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC' } },
  'POST /campaigns/:cid/musique/youtube': { attendu: 'mj', module: 'ambiance', corps: { action: 'hide' } },
  // écran de table
  'GET /display/:token/musique': { attendu: 'ecran', params: { token: jeton }, etats: ETEINT },
};

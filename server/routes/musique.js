// Musique de la table (4.0, chantier musique) : compte Spotify lié par chacun (services/spotify.js) et musique de la
// campagne menée par le MJ (services/musique.js : régie Spotify, playlist de campagne, YouTube sur l'écran de table).
//   Tout compte : GET/DELETE /me/spotify, POST /me/spotify/link ; retour de Spotify : GET /spotify/retour (session de
//   l'appli exigée : l'état doit être celui du même compte).
//   MJ de la campagne : /campaigns/:cid/musique… (son propre compte Spotify, jamais celui d'un autre).
//   Écran de table (jeton) : GET /display/:token/musique (la vidéo YouTube seulement).
//   Tests seulement (GRIMOIRE_TEST_SPOTIFY=1, hors production) : page d'autorisation factice de la doublure.
import * as spotify from '../services/spotify.js';
import * as musique from '../services/musique.js';
import { doublureDe } from '../lib/spotify-doublure.js';
import { userFromRequest } from '../lib/auth.js';
import { loginLimit } from '../lib/login-limit.js';
import { langOf, tr } from '../lib/i18n.js';
import { bad, notFound } from '../lib/errors.js';

export default function (router, ctx) {
  const { user, actor } = ctx.mw;
  // une ambiance qui part met en pause YouTube et Spotify lancés d'ici (un seul son à la fois)
  musique.install(ctx);

  // ---- compte Spotify de l'utilisateur connecté
  router.get('/me/spotify', user, (req, res) => res.json(spotify.statut(ctx, req.user)));
  router.post('/me/spotify/link', user, (req, res) => res.json(spotify.commencerLiaison(ctx, req.user, req.body || {})));
  router.delete('/me/spotify', user, (req, res) => res.json(spotify.delier(ctx, req.user)));
  // retour de Spotify (navigation de premier niveau : le témoin de session SameSite=Lax est envoyé) ; on revient toujours
  // dans l'appli, l'échec éventuel est noté pour le compte (GET /me/spotify, lastError), jamais dans l'adresse
  router.get('/spotify/retour', async (req, res) => {
    res.set({ 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    const u = userFromRequest(ctx, req);
    const r = await spotify.terminerLiaison(ctx, u, { code: req.query.code, state: req.query.state, error: req.query.error });
    res.redirect(303, `/${r.retour}`);
  });
  // doublure (tests de bout en bout seulement) : « autorise » tout de suite et revient avec un code lié au défi PKCE ;
  // toujours montée pour que l'inventaire la voie, elle répond 404 sur un vrai serveur (GRIMOIRE_TEST_SPOTIFY absent)
  router.get('/spotify/doublure/authorize', (req, res) => {
    if (!ctx.config.testSpotify) throw notFound();
    const q = req.query;
    if (q.client_id !== ctx.config.spotifyClientId || q.redirect_uri !== spotify.adresseRetour(ctx) || q.response_type !== 'code' || q.code_challenge_method !== 'S256' || !q.code_challenge) throw bad('Requête invalide.');
    const code = doublureDe(ctx).autoriser({ code_challenge: String(q.code_challenge), code_challenge_method: 'S256' });
    res.redirect(303, `${q.redirect_uri}?${new URLSearchParams({ code, state: String(q.state || '') }).toString()}`);
  });

  // ---- MJ : musique de la campagne
  const B = '/campaigns/:cid/musique';
  router.get(B, user, actor, (req, res) => res.json(musique.vue(ctx, req.actor)));
  router.get(`${B}/spotify/player`, user, actor, async (req, res) => { res.set('Cache-Control', 'no-store'); res.json(await musique.lecteur(ctx, req.actor)); });
  router.post(`${B}/spotify/player`, user, actor, async (req, res) => res.json(await musique.commande(ctx, req.actor, req.body || {})));
  router.get(`${B}/spotify/playlists`, user, actor, async (req, res) => res.json(await musique.playlists(ctx, req.actor)));
  router.put(`${B}/spotify/playlist`, user, actor, async (req, res) => res.json(await musique.choisirPlaylist(ctx, req.actor, req.body || {})));
  router.delete(`${B}/spotify/playlist`, user, actor, (req, res) => res.json(musique.oublierPlaylist(ctx, req.actor)));
  router.get(`${B}/spotify/search`, user, actor, async (req, res) => res.json(await musique.recherche(ctx, req.actor, req.query.q)));
  router.post(`${B}/spotify/playlist/items`, user, actor, async (req, res) => res.json(await musique.ajouter(ctx, req.actor, req.body || {})));
  router.post(`${B}/youtube`, user, actor, (req, res) => res.json(musique.youtube(ctx, req.actor, req.body || {})));

  // ---- écran de table : le jeton seul ; un jeton refusé compte comme un essai raté de connexion
  const limit = loginLimit(ctx, (req, res) => res.status(429).json({ error: { code: 'rate_limited', message: tr('Trop de tentatives. Réessaie dans une minute.', langOf(req)) } }));
  router.get('/display/:token/musique', limit, (req, res) => {
    res.set({ 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex', 'Cache-Control': 'no-store' });
    res.json(musique.pourEcran(ctx, req.params.token));
  });
}

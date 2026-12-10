// Compte Spotify lié par chaque utilisateur (4.0, chantier musique) : OAuth 2.0 Authorization Code + PKCE (S256), sans
// secret client (l'application Spotify de l'hébergeur n'a besoin que de son identifiant client, SPOTIFY_CLIENT_ID).
//
// - Lier : commencerLiaison() pose un état à usage unique (haché) et le vérificateur PKCE chiffré dans l'état durable
//   (10 minutes), puis renvoie l'adresse d'autorisation de Spotify ; Spotify revient sur GET /api/spotify/retour
//   (terminerLiaison) : l'état doit être celui du même compte connecté, le code est échangé côté serveur contre les
//   jetons, puis le profil (identifiant et nom) est lu.
// - Jetons : chiffrés au repos (lib/crypto.js, AES-256-GCM avec la clé du serveur, comme les clés d'API), jamais
//   renvoyés au client ; le jeton d'accès est rafraîchi une minute avant sa fin (une seule fois à la fois par compte ;
//   Spotify peut tourner le jeton de rafraîchissement), et une fois de plus sur un 401. Un rafraîchissement refusé
//   délie le compte (« lie-le de nouveau »).
// - Appels : appel() passe par une file par compte (les gestes d'un même compte partent dans l'ordre), par
//   sortieCoupee(ctx, 'spotify') (environnement d'essai : rien ne part), et traduit les refus de Spotify en codes
//   stables (shared/musique.js spotifyErrorCode : Premium, aucun appareil, compte à relier, compte pas autorisé par
//   l'application en mode développement…).
// - Seul le propriétaire d'un compte lié le pilote : toutes les fonctions prennent le compte de l'utilisateur connecté,
//   jamais celui d'un autre. ctx.spotifyFetch remplace fetch dans les tests ; GRIMOIRE_TEST_SPOTIFY=1 (hors production)
//   branche la doublure locale (lib/spotify-doublure.js) pour les scénarios de bout en bout.
import crypto from 'node:crypto';
import { encrypt, decrypt } from '../lib/crypto.js';
import { now, sha256, newToken } from '../lib/ids.js';
import { AppError } from '../lib/errors.js';
import { sortieCoupee, estEssai } from '../lib/essai.js';
import { lireEtat, ecrireEtat, effacerEtat } from '../lib/taches.js';
import { doublureDe } from '../lib/spotify-doublure.js';
import { SPOTIFY_SCOPES, spotifyErrorCode, cleanTitle } from '../../shared/musique.js';

export const ACCOUNTS = 'https://accounts.spotify.com';
export const API = 'https://api.spotify.com/v1';
export const RETOUR = '/api/spotify/retour';
const PKCE = 'spotify-pkce';
const LIAISON = 'spotify-liaison';
const PKCE_MS = 10 * 60e3;
const NOTE_MS = 15 * 60e3;
const MARGE_MS = 60e3;
const RETOUR_RE = /^#\/[A-Za-z0-9/_-]{0,120}$/;
const RETOUR_DEFAUT = '#/settings/musique';

/** Messages des refus (codes stables ; traduits à la sortie par lib/i18n.js). */
const MSG = {
  spotify_off: 'Spotify n’est pas configuré sur ce serveur.',
  spotify_unlinked: 'Lie d’abord ton compte Spotify (Réglages → Musique).',
  spotify_premium: 'Les commandes de lecture demandent un compte Spotify Premium.',
  spotify_no_device: 'Aucun appareil Spotify actif : ouvre Spotify sur la télé ou l’enceinte, puis choisis-la ici.',
  spotify_relink: 'Spotify a refusé l’accès : lie de nouveau ton compte (Réglages → Musique).',
  spotify_forbidden: 'Spotify refuse ce compte : l’administrateur doit l’ajouter aux utilisateurs de son application Spotify.',
  spotify_rate: 'Spotify reçoit trop de demandes : réessaie dans un instant.',
  spotify_error: 'Spotify a refusé la demande.',
  spotify_down: 'Spotify ne répond pas.',
  essai: 'Environnement d’essai : rien n’est envoyé à Spotify.',
};
const STATUS = { spotify_off: 404, spotify_unlinked: 409, spotify_premium: 409, spotify_no_device: 409, spotify_relink: 409, spotify_forbidden: 409, spotify_rate: 429, spotify_error: 502, spotify_down: 502, essai: 409 };
/** Erreur Spotify du Grimoire (jamais un 401 : le client y verrait une session perdue). @param {string} code */
export const erreur = (code) => new AppError(STATUS[code] || 502, code, MSG[code] || MSG.spotify_error);

/** Spotify est-il proposé sur ce serveur ? (identifiant client réglé) */
export const disponible = (ctx) => !!ctx.config?.spotifyClientId;
/** Adresse de retour à déclarer dans l'application Spotify de l'hébergeur. */
export const adresseRetour = (ctx) => `${ctx.config.baseUrl}${RETOUR}`;
const fetchOf = (ctx) => ctx.spotifyFetch || (ctx.config.testSpotify ? doublureDe(ctx).fetch : fetch);
const autorisation = (ctx) => (ctx.config.testSpotify && !ctx.spotifyFetch ? `${ctx.config.baseUrl}/api/spotify/doublure/authorize` : `${ACCOUNTS}/authorize`);

/** Paire PKCE : vérificateur (86 caractères base64url) et défi S256. */
export function pkce() {
  const verifier = crypto.randomBytes(64).toString('base64url');
  return { verifier, challenge: defi(verifier) };
}
/** Défi S256 d'un vérificateur : base64url(SHA-256). @param {string} verifier */
export const defi = (verifier) => crypto.createHash('sha256').update(verifier).digest('base64url');

const rowOf = (ctx, userId) => ctx.db.prepare('SELECT * FROM music_accounts WHERE user_id = ?').get(String(userId || ''));
const noter = (ctx, userId, code) => { try { if (code) ecrireEtat(ctx, LIAISON, userId, { code, at: now() }, { expiresAt: Date.now() + NOTE_MS }); else effacerEtat(ctx, LIAISON, userId); } catch { /* table absente */ } };

/**
 * Ce que l'utilisateur sait de son compte lié (jamais un jeton). L'administrateur voit aussi l'adresse de retour.
 * @param {import('../lib/types.js').Ctx} ctx @param {any} user
 */
export function statut(ctx, user) {
  const row = disponible(ctx) ? rowOf(ctx, user.id) : null;
  const note = disponible(ctx) ? lireEtat(ctx, LIAISON, user.id) : null;
  return {
    available: disponible(ctx),
    essai: estEssai(ctx),
    linked: row ? { name: row.display_name || row.remote_id, id: row.remote_id, linkedAt: row.linked_at } : null,
    lastError: !row && note?.code ? { code: note.code, at: note.at } : null,
    ...(user.isAdmin ? { redirectUri: adresseRetour(ctx), configured: disponible(ctx) } : {}),
  };
}

/**
 * Lier son compte : adresse d'autorisation de Spotify (état à usage unique, défi PKCE). retour : écran de l'appli où
 * revenir (« #/… »).
 * @param {import('../lib/types.js').Ctx} ctx @param {any} user @param {{ retour?: any }} [body]
 */
export function commencerLiaison(ctx, user, { retour } = {}) {
  if (!disponible(ctx)) throw erreur('spotify_off');
  if (sortieCoupee(ctx, 'spotify')) throw erreur('essai');
  const { verifier, challenge } = pkce();
  const state = newToken(24);
  const back = typeof retour === 'string' && RETOUR_RE.test(retour) ? retour : RETOUR_DEFAUT;
  ecrireEtat(ctx, PKCE, sha256(state), { userId: user.id, verifier: encrypt(ctx.config.secret, verifier), retour: back }, { expiresAt: Date.now() + PKCE_MS });
  const q = new URLSearchParams({
    client_id: ctx.config.spotifyClientId, response_type: 'code', redirect_uri: adresseRetour(ctx),
    code_challenge_method: 'S256', code_challenge: challenge, scope: SPOTIFY_SCOPES.join(' '), state,
  });
  return { url: `${autorisation(ctx)}?${q.toString()}` };
}

async function lireJson(r) {
  const txt = await r.text().catch(() => '');
  if (!txt) return null;
  try { return JSON.parse(txt); } catch { return null; }
}
/** Requête au serveur d'autorisation de Spotify (formulaire). */
async function jetons(ctx, form) {
  let r;
  try {
    r = await fetchOf(ctx)(`${ACCOUNTS}/api/token`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString(),
      redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
  } catch { throw erreur('spotify_down'); }
  const j = await lireJson(r);
  if (!r.ok || !j?.access_token) {
    const e = erreur(r.status === 400 || r.status === 401 ? 'spotify_relink' : spotifyErrorCode(r.status, j));
    e.extra = { reason: String(j?.error || '').slice(0, 40) };
    throw e;
  }
  return j;
}
const finDe = (j) => new Date(Date.now() + Math.max(60, Number(j.expires_in) || 3600) * 1000).toISOString();

/**
 * Retour de Spotify (GET /api/spotify/retour) : état vérifié (même compte), code échangé, profil lu, jetons chiffrés.
 * Rend l'écran où revenir ; un échec y est noté (statut().lastError), jamais montré dans l'adresse.
 * @param {import('../lib/types.js').Ctx} ctx @param {any} user (null : pas de session)
 * @param {{ code?: any, state?: any, error?: any }} q
 */
export async function terminerLiaison(ctx, user, { code, state, error } = {}) {
  const key = sha256(String(state || ''));
  const p = state ? lireEtat(ctx, PKCE, key) : null;
  if (p) effacerEtat(ctx, PKCE, key); // usage unique
  const retour = p?.retour || RETOUR_DEFAUT;
  if (!user) return { retour, ok: false, code: 'spotify_state' };
  const fail = (c) => { noter(ctx, user.id, c); return { retour, ok: false, code: c }; };
  if (!p || p.userId !== user.id) return fail('spotify_state');
  if (error || !code) return fail('spotify_refused');
  if (!disponible(ctx)) return fail('spotify_off');
  if (sortieCoupee(ctx, 'spotify')) return fail('essai');
  try {
    const verifier = decrypt(ctx.config.secret, p.verifier);
    const j = await jetons(ctx, { grant_type: 'authorization_code', code: String(code).slice(0, 1000), redirect_uri: adresseRetour(ctx), client_id: ctx.config.spotifyClientId, code_verifier: verifier });
    if (!j.refresh_token) return fail('spotify_error');
    const me = await requete(ctx, j.access_token, 'GET', '/me');
    if (!me.ok) return fail(spotifyErrorCode(me.status, me.body));
    const t = now();
    ctx.db.prepare(`INSERT INTO music_accounts (user_id, provider, remote_id, display_name, scope, enc_access, enc_refresh, expires_at, linked_at, updated_at)
      VALUES (?, 'spotify', ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET remote_id = excluded.remote_id, display_name = excluded.display_name, scope = excluded.scope, enc_access = excluded.enc_access,
        enc_refresh = excluded.enc_refresh, expires_at = excluded.expires_at, linked_at = excluded.linked_at, updated_at = excluded.updated_at`)
      .run(user.id, cleanTitle(me.body?.id, 100), cleanTitle(me.body?.display_name, 100), cleanTitle(j.scope, 500), encrypt(ctx.config.secret, j.access_token), encrypt(ctx.config.secret, j.refresh_token), finDe(j), t, t);
    noter(ctx, user.id, null);
    ctx.log?.info?.('musique', 'compte Spotify lié');
    return { retour, ok: true };
  } catch (e) {
    return fail(/** @type {any} */ (e)?.code && MSG[/** @type {any} */ (e).code] ? /** @type {any} */ (e).code : 'spotify_error');
  }
}

/**
 * Délier : les jetons sont effacés (Spotify n'a pas de révocation par l'API : l'accès se retire aussi depuis la page
 * « Applications » du compte Spotify) ; les playlists de campagne choisies sont oubliées.
 * @param {import('../lib/types.js').Ctx} ctx @param {any} user
 */
export function delier(ctx, user) {
  effacer(ctx, user.id);
  return statut(ctx, user);
}
/** Efface le compte lié et les playlists de campagne d'un utilisateur (délier, compte supprimé). @param {any} ctx @param {string} userId */
export function effacer(ctx, userId) {
  ctx.db.prepare('DELETE FROM music_accounts WHERE user_id = ?').run(userId);
  ctx.db.prepare('DELETE FROM music_playlists WHERE user_id = ?').run(userId);
  try { effacerEtat(ctx, LIAISON, userId); } catch { /* */ }
}
/** Profil du compte lié ({ id, name }) ou null. @param {any} ctx @param {string} userId */
export function compteDe(ctx, userId) {
  const r = disponible(ctx) ? rowOf(ctx, userId) : null;
  return r ? { id: r.remote_id, name: r.display_name || r.remote_id } : null;
}

// ------------------------------------------------------------ jetons
const refreshing = (ctx) => { if (!ctx.spotifyRefresh) ctx.spotifyRefresh = new Map(); return ctx.spotifyRefresh; };
/** Jeton d'accès valable du compte lié (rafraîchi s'il finit dans moins d'une minute, ou si force). */
async function jetonValide(ctx, userId, { force = false } = {}) {
  const row = rowOf(ctx, userId);
  if (!row) throw erreur('spotify_unlinked');
  if (!force && Date.parse(row.expires_at) - MARGE_MS > Date.now()) return decrypt(ctx.config.secret, row.enc_access);
  const m = refreshing(ctx);
  if (m.has(userId)) return m.get(userId);
  const p = (async () => {
    let j;
    try {
      j = await jetons(ctx, { grant_type: 'refresh_token', refresh_token: decrypt(ctx.config.secret, row.enc_refresh), client_id: ctx.config.spotifyClientId });
    } catch (e) {
      // jeton de rafraîchissement refusé (accès retiré chez Spotify, jeton tourné ailleurs) : le compte est délié
      if (/** @type {any} */ (e)?.code === 'spotify_relink') { effacer(ctx, userId); noter(ctx, userId, 'spotify_relink'); }
      throw e;
    }
    const t = now();
    ctx.db.prepare('UPDATE music_accounts SET enc_access = ?, enc_refresh = ?, expires_at = ?, updated_at = ? WHERE user_id = ?')
      .run(encrypt(ctx.config.secret, j.access_token), j.refresh_token ? encrypt(ctx.config.secret, j.refresh_token) : row.enc_refresh, finDe(j), t, userId);
    return j.access_token;
  })().finally(() => m.delete(userId));
  m.set(userId, p);
  return p;
}

// ------------------------------------------------------------ appels à l'API
/** Une requête à l'API de Spotify avec ce jeton : { ok, status, body }.
 * @param {any} ctx @param {string} token @param {string} method @param {string} path
 * @param {{ query?: Record<string, unknown>, body?: unknown }} [o] */
async function requete(ctx, token, method, path, o = {}) {
  const { query, body } = o;
  const q = query ? `?${new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => /** @type {[string, string]} */ ([k, String(v)]))).toString()}` : '';
  let r;
  try {
    r = await fetchOf(ctx)(`${API}${path}${q === '?' ? '' : q}`, {
      method, headers: { authorization: `Bearer ${token}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'error', signal: AbortSignal.timeout(10_000),
    });
  } catch { throw erreur('spotify_down'); }
  return { ok: r.ok, status: r.status, body: await lireJson(r) };
}
const files = (ctx) => { if (!ctx.spotifyFiles) ctx.spotifyFiles = new Map(); return ctx.spotifyFiles; };
/** Les gestes d'un même compte partent dans l'ordre (pause puis lecture, par exemple). */
function enFile(ctx, userId, fn) {
  const m = files(ctx);
  const prev = m.get(userId) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const tail = next.catch(() => {});
  m.set(userId, tail);
  tail.then(() => { if (m.get(userId) === tail) m.delete(userId); });
  return next;
}

/**
 * Appel à l'API de Spotify avec le compte lié de userId (le seul compte que cet utilisateur pilote) : réponse JSON, ou
 * null pour une réponse vide (204). Erreurs : codes de MSG.
 * @param {import('../lib/types.js').Ctx} ctx @param {string} userId @param {string} method @param {string} path
 * @param {{ query?: Record<string, any>, body?: any }} [opts]
 */
export function appel(ctx, userId, method, path, opts = {}) {
  if (!disponible(ctx)) return Promise.reject(erreur('spotify_off'));
  if (sortieCoupee(ctx, 'spotify')) return Promise.reject(erreur('essai'));
  if (!rowOf(ctx, userId)) return Promise.reject(erreur('spotify_unlinked'));
  return enFile(ctx, userId, async () => {
    let r = await requete(ctx, await jetonValide(ctx, userId), method, path, opts);
    if (r.status === 401) r = await requete(ctx, await jetonValide(ctx, userId, { force: true }), method, path, opts);
    if (r.ok) return r.body;
    throw erreur(spotifyErrorCode(r.status, r.body));
  });
}

// Jetons d'API personnels (3.1, lot 7, BK6 ; migration 024) : créés par un membre dans Réglages → Jetons d'API pour ses
// scripts et robots, utilisés par /api/v1 (en-tête « Authorization: Bearer gdg_… »).
//
// Règles (testées par test/server/api-v1.test.js et la Forge, QA4/QA5) :
// - un jeton n'agit jamais au-delà de son compte : /api/v1 appelle les mêmes services avec l'acteur du compte ;
// - ni au-delà de ses portées (shared/jetons-api.js) : chaque route demande la sienne ; sans « gm », un MJ est lu comme un
//   joueur ; jamais les droits d'administrateur (aucune route d'administration dans /api/v1, `isAdmin` toujours faux) ;
// - montré une seule fois (réponse de la création, jamais gardée pour le rejeu : lib/http.js SECRET_WRITES), rangé haché
//   (SHA-256), reconnu par ses quatre derniers caractères ; révocable par le membre et par un administrateur ;
// - refusé s'il est révoqué, expiré, si le compte est bloqué ou supprimé, si la double authentification obligatoire
//   n'est pas activée, ou si l'administrateur a coupé tous les jetons (auth_policy « api.tokens » = « off ») ;
// - date de dernière utilisation et nombre d'appels (écrits au plus une fois par minute et par jeton) ;
// - limite de débit par jeton (API_TOKEN_RATE_LIMIT requêtes par minute, 120 par défaut), en mémoire (un seul processus).
import { newId, newToken, sha256, now, addSeconds, clock } from '../lib/ids.js';
import { AppError, bad, notFound } from '../lib/errors.js';
import { str, int } from '../lib/validate.js';
import { verifyPassword } from '../lib/crypto.js';
import { logAdmin } from '../lib/audit.js';
import { parseJson } from '../db/index.js';
import { publicUser } from '../lib/auth.js';
import { PREFIXE, PORTEES, MAX_JETONS, MAX_NOM, DUREE_DEFAUT, nettoyerPortees, estJetonApi, etatJeton } from '../../shared/jetons-api.js';

export { PORTEES };

const CLE_POLITIQUE = 'api.tokens';
/** Écriture de la dernière utilisation : au plus une fois par minute et par jeton. */
const TOUCHE_MS = 60_000;

/** Les jetons d'API sont-ils permis sur ce serveur ? (l'administrateur peut tous les couper) */
export function tokensEnabled(ctx) {
  return ctx.db.prepare('SELECT value FROM auth_policy WHERE key = ?').get(CLE_POLITIQUE)?.value !== 'off';
}

/**
 * Permet ou coupe tous les jetons d'API du serveur (administrateur) ; journalisé s'il y a un changement.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {{ enabled?: unknown, confirm?: unknown }} [o]
 */
export function setTokensEnabled(ctx, admin, { enabled, confirm } = {}) {
  if (confirm !== true) throw bad('Confirmation requise.');
  if (typeof enabled !== 'boolean') throw bad('Valeur invalide pour « valeur ».');
  const before = tokensEnabled(ctx);
  ctx.db.prepare(`INSERT INTO auth_policy (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(CLE_POLITIQUE, enabled ? 'on' : 'off', admin?.id || null, now());
  if (before !== enabled) logAdmin(ctx, admin?.id || null, 'api_tokens_policy', { detail: { enabled } });
  return { enabled };
}

/** Ligne de la base → jeton montré (jamais l'empreinte). */
function present(row) {
  const out = {
    id: row.id, name: row.name, hint: row.hint, scopes: nettoyerPortees(parseJson(row.scopes, [])), campaignId: row.campaign_id || null,
    campaignName: row.campaign_name ?? null, createdAt: row.created_at, expiresAt: row.expires_at || null, lastUsedAt: row.last_used_at || null,
    uses: row.uses || 0, revokedAt: row.revoked_at || null, revokedByAdmin: !!row.revoked_at && !!row.revoked_by && row.revoked_by !== row.user_id,
  };
  return { ...out, state: etatJeton(out, clock()) };
}

const SELECT = `SELECT t.*, c.name AS campaign_name FROM api_tokens t LEFT JOIN campaigns c ON c.id = t.campaign_id`;

/** Jetons du compte (récents d'abord ; révoqués et expirés gardés 90 jours pour mémoire). */
export function listMine(ctx, user) {
  const since = addSeconds(now(), -90 * 86400);
  const rows = ctx.db.prepare(`${SELECT} WHERE t.user_id = ? AND (t.revoked_at IS NULL OR t.revoked_at > ?) AND (t.expires_at IS NULL OR t.expires_at > ?) ORDER BY t.created_at DESC`).all(user.id, since, since);
  return { items: rows.map(present), enabled: tokensEnabled(ctx), max: MAX_JETONS };
}

/**
 * Crée un jeton : rendu UNE fois (`token`), rangé haché. Mot de passe actuel demandé (un jeton dure longtemps).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} user
 * @param {{ name?: unknown, scopes?: unknown, campaignId?: unknown, days?: unknown, password?: unknown }} input
 */
export function create(ctx, user, input = {}) {
  if (!tokensEnabled(ctx)) throw new AppError(403, 'api_tokens_off', 'Les jetons d’API sont coupés sur ce serveur par l’administrateur.');
  const row = ctx.db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(user.id);
  if (!verifyPassword(String(input.password ?? ''), row?.pass_hash || '')) throw bad('Mot de passe actuel incorrect.', 'bad_password');
  const name = str(input.name, { name: 'nom', min: 1, max: MAX_NOM });
  const scopes = nettoyerPortees(input.scopes);
  if (Array.isArray(input.scopes) && input.scopes.some((s) => !PORTEES.includes(String(s)))) throw bad('Portée inconnue.', 'bad_scope');
  let campaignId = null;
  if (input.campaignId != null && input.campaignId !== '') {
    campaignId = str(input.campaignId, { name: 'campagne', max: 64 });
    if (!ctx.db.prepare('SELECT 1 FROM memberships WHERE campaign_id = ? AND user_id = ?').get(campaignId, user.id)) throw notFound('Campagne introuvable.');
  }
  // durée en jours (0 : sans fin) ; DUREES (shared/jetons-api.js) sont celles que propose l'interface
  const days = input.days == null || input.days === '' ? DUREE_DEFAUT : int(input.days, { name: 'durée', min: 0, max: 365 });
  const actifs = ctx.db.prepare('SELECT COUNT(*) n FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)').get(user.id, now()).n;
  if (actifs >= MAX_JETONS) throw bad('Trop de jetons actifs : révoque d’abord un jeton dont tu ne te sers plus.', 'too_many_tokens');
  const token = PREFIXE + newToken(32);
  const id = newId();
  const t = now();
  ctx.db.prepare('INSERT INTO api_tokens (id, user_id, name, token_hash, hint, scopes, campaign_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, user.id, name, sha256(token), token.slice(-4), JSON.stringify(scopes), campaignId, t, days ? addSeconds(t, days * 86400) : null);
  return { token, item: present(ctx.db.prepare(`${SELECT} WHERE t.id = ?`).get(id)) };
}

/** Révoque un de ses jetons (déjà révoqué : rien ne change). */
export function revokeMine(ctx, user, id) {
  const row = ctx.db.prepare('SELECT * FROM api_tokens WHERE id = ? AND user_id = ?').get(String(id || ''), user.id);
  if (!row) throw notFound('Jeton introuvable.');
  if (!row.revoked_at) ctx.db.prepare('UPDATE api_tokens SET revoked_at = ?, revoked_by = ? WHERE id = ?').run(now(), user.id, row.id);
  oublier(ctx, row.id);
  return { ok: true, item: present(ctx.db.prepare(`${SELECT} WHERE t.id = ?`).get(row.id)) };
}

/** Administrateur : tous les jetons actifs (ou révoqués depuis moins de 30 jours), avec leur compte ; jamais l'empreinte. */
export function adminList(ctx) {
  const since = addSeconds(now(), -30 * 86400);
  const rows = ctx.db.prepare(`SELECT t.*, c.name AS campaign_name, u.username, u.display_name FROM api_tokens t JOIN users u ON u.id = t.user_id
    LEFT JOIN campaigns c ON c.id = t.campaign_id WHERE t.revoked_at IS NULL OR t.revoked_at > ? ORDER BY (t.revoked_at IS NULL) DESC, COALESCE(t.last_used_at, t.created_at) DESC LIMIT 500`).all(since);
  return { enabled: tokensEnabled(ctx), items: rows.map((r) => ({ ...present(r), userId: r.user_id, username: r.username, displayName: r.display_name })) };
}

/**
 * Administrateur : révoque le jeton d'un membre (journalisé).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} admin
 * @param {string} id
 * @param {{ confirm?: unknown }} [o]
 */
export function adminRevoke(ctx, admin, id, { confirm } = {}) {
  if (confirm !== true) throw bad('Confirmation requise.');
  const row = ctx.db.prepare('SELECT t.*, u.username, u.display_name FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.id = ?').get(String(id || ''));
  if (!row) throw notFound('Jeton introuvable.');
  if (!row.revoked_at) {
    ctx.db.prepare('UPDATE api_tokens SET revoked_at = ?, revoked_by = ? WHERE id = ?').run(now(), admin.id, row.id);
    logAdmin(ctx, admin.id, 'api_token_revoked', { targetUserId: row.user_id, detail: { name: row.name, targetName: row.display_name, targetUsername: row.username } });
  }
  oublier(ctx, row.id);
  return { ok: true };
}

// ------------------------------------------------------------ authentification (routeur /api/v1)

const invalide = () => new AppError(401, 'invalid_token', 'Jeton d’API invalide, révoqué ou expiré.');

/**
 * Jeton d'une requête → `{ user, accountIsAdmin, token }` (user : compte public, `isAdmin` toujours faux), ou erreur 401/403.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} raw jeton en clair (« gdg_… »)
 */
export function authenticate(ctx, raw) {
  if (!estJetonApi(raw)) throw invalide();
  const row = ctx.db.prepare(`SELECT t.id AS t_id, t.name AS t_name, t.scopes AS t_scopes, t.campaign_id AS t_campaign, t.expires_at AS t_expires, t.revoked_at AS t_revoked,
    t.last_used_at AS t_last, u.* FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ?`).get(sha256(raw));
  if (!row || row.t_revoked || (row.t_expires && row.t_expires <= now()) || row.disabled || row.deleted_at) throw invalide();
  if (!tokensEnabled(ctx)) throw new AppError(403, 'api_tokens_off', 'Les jetons d’API sont coupés sur ce serveur par l’administrateur.');
  const account = publicUser(row);
  const user = { ...account, isAdmin: false, via: 'api-token' };
  // `accountIsAdmin` : seulement pour la double authentification obligatoire des administrateurs (le jeton, lui, n'a
  // jamais les droits d'administrateur, mais le compte d'un administrateur reste soumis à sa règle)
  return { user, accountIsAdmin: !!account.isAdmin, token: { id: row.t_id, name: row.t_name, scopes: nettoyerPortees(parseJson(row.t_scopes, [])), campaignId: row.t_campaign || null, expiresAt: row.t_expires || null, lastUsedAt: row.t_last || null } };
}

/** Note l'utilisation d'un jeton (dernière date et nombre d'appels), écrite au plus une fois par minute. */
export function touch(ctx, tokenId) {
  ctx.apiTokenUses ||= new Map();
  const st = ctx.apiTokenUses.get(tokenId) || { pending: 0, at: 0 };
  st.pending++;
  const t = clock();
  if (t - st.at >= TOUCHE_MS) {
    ctx.db.prepare('UPDATE api_tokens SET last_used_at = ?, uses = uses + ? WHERE id = ?').run(now(), st.pending, tokenId);
    st.pending = 0; st.at = t;
  }
  ctx.apiTokenUses.set(tokenId, st);
}

/**
 * Limite de débit d'un jeton : fenêtre fixe d'une minute. Rend `{ limit, remaining, reset }` (secondes avant la
 * prochaine fenêtre) ou lève 429 `rate_limited` (avec `retryAfter`).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} tokenId
 */
export function rateLimit(ctx, tokenId) {
  const limit = Number(ctx.config.apiTokenRateLimit) > 0 ? Number(ctx.config.apiTokenRateLimit) : 120;
  ctx.apiTokenHits ||= new Map();
  const t = Date.now();
  let w = ctx.apiTokenHits.get(tokenId);
  if (!w || t - w.start >= 60_000) { w = { start: t, n: 0 }; ctx.apiTokenHits.set(tokenId, w); }
  const reset = Math.max(1, Math.ceil((w.start + 60_000 - t) / 1000));
  if (w.n >= limit) throw new AppError(429, 'rate_limited', 'Trop de requêtes pour ce jeton : attends un peu.', { retryAfter: reset, limit });
  w.n++;
  // ménage : les fenêtres finies depuis longtemps ne restent pas en mémoire
  if (ctx.apiTokenHits.size > 5000) for (const [k, v] of ctx.apiTokenHits) if (t - v.start >= 120_000) ctx.apiTokenHits.delete(k);
  return { limit, remaining: limit - w.n, reset };
}

/** Oublie l'état en mémoire d'un jeton révoqué. */
function oublier(ctx, id) { ctx.apiTokenHits?.delete(id); ctx.apiTokenUses?.delete(id); }

/** Refus clair d'une route hors des portées du jeton. */
export function scopeError(scope) {
  return new AppError(403, 'insufficient_scope', `Ce jeton n’a pas la portée « ${scope} ».`, { scope });
}

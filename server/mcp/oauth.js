// Serveur d'autorisation OAuth 2.1 du connecteur Claude (DCR RFC 7591, PKCE S256, refresh tournant, révocation RFC 7009)
// et garde « Bearer » de la ressource /mcp. Points d'entrée à la RACINE (claude.ai peut reconstruire /authorize et /token).
import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { loginLimit as sharedLoginLimit, loginContext, rememberDevice } from '../lib/login-limit.js';
import { newId, newToken, sha256, now, addSeconds } from '../lib/ids.js';
import { userFromRequest, createSession, setSessionCookie, destroySession, clearSessionCookie, publicUser, COOKIE } from '../lib/auth.js';
import { checkLogin } from '../services/users.js';
import { startStep, completeStep, mustEnroll, relyingParty } from '../services/mfa.js';
import { record as recordError } from '../services/errorlog.js';
import { listCampaigns } from '../services/campaigns.js';
import { parseJson } from '../db/index.js';
import * as pages from './pages.js';
import { fromAcceptLanguage, normLang, LANGS } from './i18n.js';

export const SCOPES = ['grimoire', 'offline_access'];
export const ACCESS_TTL = 3600; // 1 h
export const REFRESH_TTL = 60 * 86400; // 60 jours
export const CODE_TTL = 600; // 10 min
const CSRF_TTL_MS = 3600_000;
const NONCE_COOKIE = 'gdg_oauth';
const CLAUDE_CALLBACKS = ['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback'];
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const AUTH_METHODS = ['none', 'client_secret_post', 'client_secret_basic'];
const GRANT_TYPES = ['authorization_code', 'refresh_token'];

export const baseUrl = (ctx) => String(ctx.config.baseUrl).replace(/\/+$/, '');
export const mcpUrl = (ctx) => `${baseUrl(ctx)}/mcp`;
export const prmUrl = (ctx) => `${baseUrl(ctx)}/.well-known/oauth-protected-resource`;

// ---------------------------------------------------------------- métadonnées

export function protectedResourceMetadata(ctx) {
  return { resource: mcpUrl(ctx), authorization_servers: [baseUrl(ctx)], scopes_supported: SCOPES, bearer_methods_supported: ['header'], resource_name: 'Grimoire de la Guilde' };
}
export function authorizationServerMetadata(ctx) {
  const b = baseUrl(ctx);
  return {
    issuer: b,
    authorization_endpoint: `${b}/authorize`,
    token_endpoint: `${b}/token`,
    registration_endpoint: `${b}/register`,
    revocation_endpoint: `${b}/revoke`,
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: GRANT_TYPES,
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: AUTH_METHODS,
    revocation_endpoint_auth_methods_supported: AUTH_METHODS,
    scopes_supported: SCOPES,
    // RFC 9207 : chaque redirection d'autorisation (code ou erreur) porte `iss` = issuer
    authorization_response_iss_parameter_supported: true,
  };
}

// ---------------------------------------------------------------- adresses de retour

/** Adresses supplémentaires autorisées (config.extraRedirectUris, sinon OAUTH_EXTRA_REDIRECT_URIS, séparées par des virgules). */
export function extraRedirectUris(ctx) {
  const v = ctx.config.extraRedirectUris ?? process.env.OAUTH_EXTRA_REDIRECT_URIS ?? '';
  return (Array.isArray(v) ? v : String(v).split(',')).map((s) => String(s).trim()).filter(Boolean);
}
function parseUrl(s) { try { return new URL(s); } catch { return null; } }
/** Boucle locale http://localhost|127.0.0.1|[::1]:<port quelconque>/… (RFC 8252). */
export function loopback(uri) {
  const u = parseUrl(uri);
  if (!u || u.protocol !== 'http:' || !LOOPBACK_HOSTS.has(u.hostname) || u.username || u.password || String(uri).includes('#')) return null;
  return u;
}
/** Politique du serveur : l'adresse de retour est-elle acceptable pour un client ? */
export function isAllowedRedirect(ctx, uri) {
  if (typeof uri !== 'string' || !uri || uri.length > 2000 || uri.includes('#')) return false;
  if (CLAUDE_CALLBACKS.includes(uri) || extraRedirectUris(ctx).includes(uri)) return true;
  return !!loopback(uri);
}
/** L'adresse demandée correspond-elle à une adresse enregistrée ? (port ignoré pour les boucles locales) */
export function redirectMatches(registered, requested) {
  if (registered.includes(requested)) return true;
  const r = loopback(requested);
  if (!r) return false;
  return registered.some((x) => {
    const g = loopback(x);
    return g && g.protocol === r.protocol && g.hostname === r.hostname && g.pathname === r.pathname && g.search === r.search;
  });
}
/** Même ressource que l'URL MCP (schéma et hôte insensibles à la casse, barre finale tolérée). */
export function sameResource(ctx, r) {
  const u = parseUrl(r), m = parseUrl(mcpUrl(ctx));
  if (!u || !m || u.hash || u.search) return false;
  return u.protocol === m.protocol && u.host === m.host && u.pathname.replace(/\/+$/, '') === m.pathname.replace(/\/+$/, '');
}
function withParams(uri, params) {
  const u = new URL(uri);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v);
  return u.toString();
}
/** Réponse d'autorisation (succès ou erreur) renvoyée au client, avec `iss` (RFC 9207, contre la confusion d'émetteur). */
const authResponse = (ctx, uri, params) => withParams(uri, { ...params, iss: baseUrl(ctx) });

// ---------------------------------------------------------------- clients et jetons

export function getClient(ctx, id) {
  if (typeof id !== 'string' || !id || id.length > 100) return null;
  const row = ctx.db.prepare('SELECT * FROM oauth_clients WHERE client_id = ?').get(id);
  if (!row) return null;
  return { ...row, redirect_uris: parseJson(row.redirect_uris, []), metadata: parseJson(row.metadata, {}) };
}
const b64urlSha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('base64url');
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function grantedScope(requested) {
  const asked = String(requested || '').split(/\s+/).filter(Boolean);
  // « grimoire » est toujours accordé (seule portée fonctionnelle) ; les portées inconnues sont ignorées (RFC 6749 §3.3)
  return ['grimoire', ...(asked.includes('offline_access') ? ['offline_access'] : [])].join(' ');
}
export function revokeFamily(ctx, family) {
  if (!family) return 0;
  return ctx.db.prepare('UPDATE oauth_tokens SET revoked_at = ? WHERE family = ? AND revoked_at IS NULL').run(now(), family).changes;
}
function issueTokens(ctx, { clientId, userId, scope, resource, family }) {
  const t = now();
  const access = `gdg_at_${newToken(32)}`;
  const refresh = `gdg_rt_${newToken(32)}`;
  const ins = ctx.db.prepare('INSERT INTO oauth_tokens (token_hash, kind, client_id, user_id, scope, resource, family, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  ins.run(sha256(access), 'access', clientId, userId, scope, resource, family, addSeconds(t, ACCESS_TTL), t);
  ins.run(sha256(refresh), 'refresh', clientId, userId, scope, resource, family, addSeconds(t, REFRESH_TTL), t);
  return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh, scope };
}

let lastPurge = 0;
/** Ménage : jetons expirés depuis plus d'un jour, codes expirés, clients jamais utilisés depuis plus d'un jour. */
export function purgeOAuth(ctx, force = false) {
  if (!force && Date.now() - lastPurge < 3600_000) return;
  lastPurge = Date.now();
  const t = now(), day = addSeconds(t, -86400);
  ctx.db.prepare('DELETE FROM oauth_tokens WHERE expires_at < ?').run(day);
  ctx.db.prepare('DELETE FROM oauth_codes WHERE expires_at < ?').run(day);
  ctx.db.prepare(`DELETE FROM oauth_clients WHERE created_at < ?
    AND NOT EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.client_id = oauth_clients.client_id)
    AND NOT EXISTS (SELECT 1 FROM oauth_codes c WHERE c.client_id = oauth_clients.client_id)`).run(day);
}

// ---------------------------------------------------------------- garde Bearer de /mcp

/** Middleware : exige un jeton d'accès valide pour cette ressource ; pose req.mcpUser et req.mcpAuth. */
export function bearerAuth(ctx) {
  return (req, res, next) => {
    const meta = `resource_metadata="${prmUrl(ctx)}"`;
    const m = /^Bearer\s+(\S+)\s*$/i.exec(req.get('authorization') || '');
    if (!m) {
      res.set('WWW-Authenticate', `Bearer ${meta}`);
      return res.status(401).json({ error: 'unauthorized', error_description: 'Authorization required' });
    }
    const t = now();
    const row = ctx.db.prepare("SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'access'").get(sha256(m[1]));
    const user = row ? ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id) : null;
    const valid = row && !row.revoked_at && row.expires_at > t && user && !user.disabled
      && (!row.resource || sameResource(ctx, row.resource)) && String(row.scope || '').split(' ').includes('grimoire');
    if (!valid) {
      res.set('WWW-Authenticate', `Bearer ${meta}, error="invalid_token", error_description="The access token is invalid, expired or revoked"`);
      return res.status(401).json({ error: 'invalid_token', error_description: 'The access token is invalid, expired or revoked' });
    }
    // 2.7 (A4) : compte tenu d'activer la double authentification (réglage de l'administrateur) et qui ne l'a pas encore
    // fait : le connecteur attend, comme l'appli (jeton gardé : il resservira une fois la double authentification active)
    if (mfaMissing(ctx, user)) return res.status(403).json({ error: 'mfa_required', error_description: 'Two-step verification is required for this account: turn it on in the Grimoire (Settings, Sign-in security), then try again.' });
    // dernière utilisation : au plus une écriture par minute
    ctx.db.prepare('UPDATE oauth_tokens SET last_used_at = ? WHERE token_hash = ? AND (last_used_at IS NULL OR last_used_at < ?)').run(t, row.token_hash, addSeconds(t, -60));
    req.mcpUser = publicUser(user);
    req.mcpAuth = { clientId: row.client_id, scope: row.scope, family: row.family, tokenHash: row.token_hash };
    next();
  };
}

// ---------------------------------------------------------------- CSRF de la page /authorize

/**
 * Jeton = horodatage + HMAC-SHA256(SECRET) lié au cookie du navigateur, à l'étape, à l'utilisateur et aux paramètres.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} step
 * @param {string} nonce
 * @param {string} uid
 * @param {any} p
 * @param {number|string} [ts]
 */
function signCsrf(ctx, step, nonce, uid, p, ts = Date.now()) {
  const payload = ['grimoire-oauth-csrf', step, nonce, uid || '', String(ts), JSON.stringify(pages.PARAM_KEYS.map((k) => p[k] ?? ''))].join('\n');
  return `${ts}.${crypto.createHmac('sha256', ctx.config.secret).update(payload).digest('base64url')}`;
}
function verifyCsrf(ctx, step, nonce, uid, p, token) {
  if (typeof token !== 'string' || !nonce) return false;
  const [ts, mac] = token.split('.');
  const n = Number(ts);
  if (!/^\d{10,16}$/.test(ts || '') || Date.now() - n > CSRF_TTL_MS || n > Date.now() + 60_000) return false;
  return safeEqual(mac || '', signCsrf(ctx, step, nonce, uid, p, ts).split('.')[1]);
}
function ensureNonce(ctx, req, res) {
  let nonce = req.cookies?.[NONCE_COOKIE];
  if (typeof nonce !== 'string' || !/^[A-Za-z0-9_-]{20,64}$/.test(nonce)) {
    nonce = newToken(18);
    res.cookie(NONCE_COOKIE, nonce, { httpOnly: true, sameSite: 'lax', secure: ctx.config.secure, path: '/authorize', maxAge: 86400_000 });
  }
  return nonce;
}

// ---------------------------------------------------------------- validation de la demande d'autorisation

function readParams(src) {
  const p = {};
  let dup = false;
  for (const k of pages.PARAM_KEYS) {
    const v = src?.[k];
    if (k === 'ui_lang') { if (LANGS.includes(v)) p.ui_lang = v; continue; } // bascule FR/EN : valeur inconnue ignorée
    if (Array.isArray(v)) dup = true;
    else if (v != null) p[k] = String(v);
  }
  return { p, dup };
}
/** Langue des pages : bascule explicite (ui_lang), sinon langue du compte connecté, sinon Accept-Language. */
function pageLang(req, p, user) {
  if (p && LANGS.includes(p.ui_lang)) return p.ui_lang;
  if (user) return normLang(user.lang);
  return fromAcceptLanguage(req.get('accept-language'));
}
/**
 * Renvoie { fatal } (afficher une page : on ne redirige JAMAIS vers une adresse non validée),
 * { redirectError } (adresse validée : erreur renvoyée au client) ou { client, redirectUri, scope, resource }.
 */
function validateAuthorize(ctx, { p, dup }) {
  if (!p.client_id) return { fatal: 'missing_client_id' };
  const client = getClient(ctx, p.client_id);
  if (!client) return { fatal: 'unknown_client' };
  if (!p.redirect_uri) return { fatal: 'missing_redirect_uri' };
  if (!redirectMatches(client.redirect_uris, p.redirect_uri) || !isAllowedRedirect(ctx, p.redirect_uri)) return { fatal: 'bad_redirect_uri' };
  const redirectUri = p.redirect_uri;
  const err = (error, error_description) => ({ redirectError: { error, error_description }, redirectUri, client });
  if (dup) return err('invalid_request', 'Duplicate parameter');
  if (p.state && p.state.length > 2048) return { fatal: 'state_too_long' };
  if (p.response_type !== 'code') return err('unsupported_response_type', 'Only response_type=code is supported');
  if (!p.code_challenge) return err('invalid_request', 'PKCE code_challenge is required');
  if (p.code_challenge_method !== 'S256') return err('invalid_request', 'code_challenge_method must be S256');
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(p.code_challenge)) return err('invalid_request', 'Malformed code_challenge');
  if (p.resource && !sameResource(ctx, p.resource)) return err('invalid_target', `Unknown resource; expected ${mcpUrl(ctx)}`);
  return { client, redirectUri, scope: grantedScope(p.scope), resource: mcpUrl(ctx) };
}
function redirectInfo(uri) {
  const u = new URL(uri);
  return { host: u.host, loopback: !!loopback(uri) };
}
const authorizeUrl = (p) => `/authorize?${new URLSearchParams(Object.entries(p).filter(([, v]) => v != null && v !== '')).toString()}`;
/**
 * 2.7 (A4) : connexion par clé d'accès dans l'appli (la page /authorize n'a pas de script), qui revient ensuite à
 * /authorize avec les mêmes paramètres (views/login.js) ; null si le serveur n'offre pas les clés d'accès.
 */
const passkeyHref = (ctx, p) => (relyingParty(ctx) ? `/#/login?authorize=${encodeURIComponent(authorizeUrl(p).slice('/authorize?'.length))}` : null);
/** Compte tenu d'activer la double authentification et qui ne l'a pas encore fait : pas d'accès pour Claude. */
const mfaMissing = (ctx, user) => mustEnroll(ctx, user);

// ---------------------------------------------------------------- authentification du client au point /token et /revoke

function oauthError(res, status, error, description, headers) {
  res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache', ...(headers || {}) });
  return res.status(status).json({ error, error_description: description });
}
class OAuthFail extends Error {
  constructor(status, error, description, headers) { super(description); this.status = status; this.error = error; this.headers = headers; }
}
function param(b, k) {
  const v = b?.[k];
  if (Array.isArray(v)) throw new OAuthFail(400, 'invalid_request', `Duplicate parameter: ${k}`);
  return v == null || v === '' ? undefined : String(v);
}
/**
 * client_secret_basic, client_secret_post ou none (client public). `optional` : aucune identification fournie → null.
 * `unknownPublic` : erreur OAuthFail à lever (au lieu de invalid_client) si un client PUBLIC (sans secret) est inconnu.
 */
function authenticateClient(ctx, req, { optional = false, unknownPublic = null } = {}) {
  const b = req.body || {};
  let id = param(b, 'client_id'), secret = param(b, 'client_secret'), basic = false;
  const h = req.get('authorization') || '';
  if (/^basic\s+/i.test(h)) {
    const dec = Buffer.from(h.replace(/^basic\s+/i, ''), 'base64').toString('utf8');
    const i = dec.indexOf(':');
    if (i < 0) throw new OAuthFail(401, 'invalid_client', 'Malformed Basic credentials', { 'WWW-Authenticate': 'Basic realm="grimoire"' });
    let bid, bsec;
    try { bid = decodeURIComponent(dec.slice(0, i).replace(/\+/g, ' ')); bsec = decodeURIComponent(dec.slice(i + 1).replace(/\+/g, ' ')); } catch { throw new OAuthFail(401, 'invalid_client', 'Malformed Basic credentials', { 'WWW-Authenticate': 'Basic realm="grimoire"' }); }
    if (id && id !== bid) throw new OAuthFail(400, 'invalid_request', 'client_id mismatch');
    id = bid; secret = bsec; basic = true;
  }
  if (!id) {
    if (optional) return null;
    throw new OAuthFail(401, 'invalid_client', 'client_id is required');
  }
  const client = getClient(ctx, id);
  const fail = () => new OAuthFail(401, 'invalid_client', 'Client authentication failed', basic ? { 'WWW-Authenticate': 'Basic realm="grimoire"' } : undefined);
  if (!client) {
    if (unknownPublic === 'ignore' && !secret && !basic) return null;
    throw (unknownPublic && !secret && !basic ? unknownPublic : fail());
  }
  if (client.secret_hash && (!secret || !safeEqual(sha256(secret), client.secret_hash))) throw fail();
  return client;
}

// ---------------------------------------------------------------- routes

/** CORS minimal (sans cookies) pour les clients MCP qui tournent dans un navigateur (ex. MCP Inspector). */
export function openCors(req, res, next) {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version');
  if (req.method === 'OPTIONS') {
    res.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id, Last-Event-ID');
    res.set('Access-Control-Max-Age', '600');
    return res.status(204).end();
  }
  next();
}

export function mountOAuth(app, ctx) {
  const urlencoded = express.urlencoded({ extended: false, limit: '32kb', parameterLimit: 50 });
  const json = express.json({ limit: '32kb' });
  const bodyError = (err, _req, res, next) => {
    if (!err) return next();
    if (err.type === 'entity.too.large') return oauthError(res, 413, 'invalid_request', 'Request body too large');
    return oauthError(res, 400, 'invalid_request', 'Malformed request body');
  };
  const limiter = (limit, windowMs) => rateLimit({ windowMs, limit, standardHeaders: 'draft-8', legacyHeaders: false,
    handler: (_req, res) => oauthError(res, 429, 'rate_limited', 'Too many requests, retry later') });
  const C = ctx.config;

  // --- découverte (RFC 9728, RFC 8414) ---
  const prm = (_req, res) => res.set('Cache-Control', 'public, max-age=300').json(protectedResourceMetadata(ctx));
  const asm = (_req, res) => res.set('Cache-Control', 'public, max-age=300').json(authorizationServerMetadata(ctx));
  app.options(/^\/\.well-known\/(oauth-protected-resource(\/mcp)?|oauth-authorization-server|openid-configuration)$/, openCors);
  app.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], openCors, prm);
  app.get(['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration'], openCors, asm);
  // variantes « avec chemin » (RFC 8414 §3.1, ex. …/oauth-authorization-server/mcp) que les clients essaient d'abord :
  // l'émetteur n'a pas de chemin → 404 en JSON neutre (pas la page texte localisée du site)
  const wellKnownMiss = /^\/\.well-known\/(oauth-protected-resource|oauth-authorization-server|openid-configuration)\/.+$/;
  app.options(wellKnownMiss, openCors);
  app.get(wellKnownMiss, openCors, (_req, res) => res.status(404).set('Cache-Control', 'no-store').json({ error: 'not_found' }));

  // --- enregistrement dynamique (RFC 7591) ---
  app.options('/register', openCors);
  app.post('/register', openCors, limiter(C.oauthRegisterRateLimit ?? 60, 15 * 60_000), json, bodyError, (req, res) => {
    res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' });
    const b = req.body;
    const bad = (error, d) => oauthError(res, 400, error, d);
    if (!b || typeof b !== 'object' || Array.isArray(b)) return bad('invalid_client_metadata', 'A JSON object is expected');
    const uris = b.redirect_uris;
    if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every((u) => typeof u === 'string')) return bad('invalid_redirect_uri', 'redirect_uris must be a non-empty array of strings');
    const refused = uris.find((u) => !isAllowedRedirect(ctx, u));
    if (refused) return bad('invalid_redirect_uri', `Redirect URI not allowed: ${refused.slice(0, 200)}`);
    const method = b.token_endpoint_auth_method ?? 'none';
    if (!AUTH_METHODS.includes(method)) return bad('invalid_client_metadata', `Unsupported token_endpoint_auth_method (supported: ${AUTH_METHODS.join(', ')})`);
    const grants = b.grant_types ?? GRANT_TYPES;
    if (!Array.isArray(grants) || !grants.length || !grants.every((g) => GRANT_TYPES.includes(g)) || !grants.includes('authorization_code')) return bad('invalid_client_metadata', 'Unsupported grant_types');
    const rtypes = b.response_types ?? ['code'];
    if (!Array.isArray(rtypes) || !rtypes.every((r) => r === 'code')) return bad('invalid_client_metadata', 'Only response_types ["code"] is supported');
    if (b.client_name != null && typeof b.client_name !== 'string') return bad('invalid_client_metadata', 'client_name must be a string');
    const name = [...String(b.client_name || 'Client MCP')].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('').trim().slice(0, 100) || 'Client MCP';
    const meta = { token_endpoint_auth_method: method, grant_types: [...new Set(grants)], response_types: ['code'] };
    for (const k of ['client_uri', 'logo_uri', 'software_id', 'software_version']) if (typeof b[k] === 'string') meta[k] = b[k].slice(0, 300);
    const clientId = `gdg_${newId(24)}`;
    const secret = method === 'none' ? null : `gdg_cs_${newToken(32)}`;
    const t = now();
    purgeOAuth(ctx);
    ctx.db.prepare('INSERT INTO oauth_clients (client_id, secret_hash, name, redirect_uris, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(clientId, secret ? sha256(secret) : null, name, JSON.stringify(uris), JSON.stringify(meta), t);
    const out = { client_id: clientId, client_id_issued_at: Math.floor(Date.parse(t) / 1000), client_name: name, redirect_uris: uris, ...meta, scope: SCOPES.join(' ') };
    if (secret) Object.assign(out, { client_secret: secret, client_secret_expires_at: 0 });
    res.status(201).json(out);
  });

  // --- autorisation : page de connexion + consentement servie par le serveur ---
  // le contenu dépend de la langue du navigateur et de la session
  const htmlHeaders = (res) => res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache', Vary: 'Accept-Language, Cookie' });
  app.get('/authorize', (req, res) => {
    htmlHeaders(res);
    const rp = readParams(req.query);
    const v = validateAuthorize(ctx, rp);
    const user = userFromRequest(ctx, req);
    const lang = pageLang(req, rp.p, user);
    if (v.fatal) return res.status(400).type('html').send(pages.errorPage({ lang, kind: v.fatal, params: rp.p }));
    if (v.redirectError) return res.redirect(302, authResponse(ctx, v.redirectUri, { ...v.redirectError, state: rp.p.state }));
    const nonce = ensureNonce(ctx, req, res);
    const common = { lang, params: rp.p, client: v.client, redirect: redirectInfo(v.redirectUri) };
    if (!user) return res.type('html').send(pages.loginPage({ ...common, csrf: signCsrf(ctx, 'login', nonce, '', rp.p), passkeyHref: passkeyHref(ctx, rp.p) }));
    if (mfaMissing(ctx, user)) return res.status(403).type('html').send(pages.errorPage({ lang, kind: 'mfa_required', params: rp.p, href: '/#/double-auth' }));
    res.type('html').send(pages.consentPage({ ...common, csrf: signCsrf(ctx, 'consent', nonce, user.id, rp.p), user, campaigns: listCampaigns(ctx, user) }));
  });

  // même compteur que la connexion à l'appli (server/lib/login-limit.js) : LOGIN_RATE_LIMIT essais par minute et par IP au total
  const loginLimit = sharedLoginLimit(ctx,
    (req, res) => { const rp = readParams(req.body); res.status(429).type('html').send(pages.errorPage({ lang: pageLang(req, rp.p, null), kind: 'rate', params: rp.p })); },
    (req) => req.body?.action !== 'login' && req.body?.action !== 'mfa'); // 2.7 (A4) : les codes faux comptent aussi

  app.post('/authorize', urlencoded, (err, req, res, next) => {
    if (!err) return next();
    htmlHeaders(res);
    res.status(400).type('html').send(pages.errorPage({ lang: fromAcceptLanguage(req.get('accept-language')), kind: 'bad_form' }));
  }, loginLimit, (req, res) => {
    htmlHeaders(res);
    const b = req.body || {};
    const rp = readParams(b);
    const v = validateAuthorize(ctx, rp);
    const p = rp.p;
    const sessionUser = userFromRequest(ctx, req);
    const lang = pageLang(req, p, sessionUser);
    if (v.fatal) return res.status(400).type('html').send(pages.errorPage({ lang, kind: v.fatal, params: p }));
    if (v.redirectError) return res.redirect(302, authResponse(ctx, v.redirectUri, { ...v.redirectError, state: p.state }));
    const nonce = req.cookies?.[NONCE_COOKIE];
    const forbidden = () => res.status(403).type('html').send(pages.errorPage({ lang, kind: 'csrf', params: p }));
    // la page de connexion suit la bascule ou le navigateur (pas de compte connecté à ce stade)
    const loginCommon = { lang: pageLang(req, p, null), params: p, client: v.client, redirect: redirectInfo(v.redirectUri), passkeyHref: passkeyHref(ctx, p) };
    const signedIn = (u) => {
      setSessionCookie(ctx, res, createSession(ctx, u.id, req.get('user-agent')));
      rememberDevice(ctx, req, res, u.id); // appareil connu : jamais ralenti par le plafond du compte (audit 2.0, M-1)
      return res.redirect(303, authorizeUrl(p));
    };

    if (b.action === 'login') {
      if (!verifyCsrf(ctx, 'login', nonce, '', p, b.csrf)) return forbidden();
      let u;
      try { u = checkLogin(ctx, b.username, b.password, loginContext(ctx, req)); } catch (e) {
        // trop d'échecs sur ce compte : même page que la limite par adresse
        if (e?.status === 429) return res.status(429).type('html').send(pages.errorPage({ lang: loginCommon.lang, kind: 'rate', params: p }));
        // compte bloqué (bon mot de passe seulement, users.checkLogin) : le dire clairement (QA MJ-25)
        const error = e?.code === 'account_disabled' ? 'account_disabled' : 'bad_login';
        return res.status(error === 'account_disabled' ? 403 : 401).type('html').send(pages.loginPage({ ...loginCommon, csrf: signCsrf(ctx, 'login', nonce, '', p), error, username: typeof b.username === 'string' ? b.username.slice(0, 64) : '' }));
      }
      // 2.7 (A4) : double authentification active → page du code (aucune session avant le 2e temps)
      const step = startStep(ctx, u, { via: 'authorize' });
      if (step) return res.type('html').send(pages.codePage({ ...loginCommon, csrf: signCsrf(ctx, 'mfa', nonce, '', p), token: step.token, passkeyHref: step.methods.includes('passkey') ? loginCommon.passkeyHref : null }));
      return signedIn(u);
    }

    // 2.7 (A4) : 2e temps (code de l'appli ou code de secours) ; 5 essais par étape, puis retour au mot de passe
    if (b.action === 'mfa') {
      if (!verifyCsrf(ctx, 'mfa', nonce, '', p, b.csrf)) return forbidden();
      let u;
      try { u = completeStep(ctx, typeof b.mfa_token === 'string' ? b.mfa_token : '', { code: typeof b.code === 'string' ? b.code : '' }, loginContext(ctx, req)); } catch (e) {
        if (e?.status === 429) return res.status(429).type('html').send(pages.errorPage({ lang: loginCommon.lang, kind: 'rate', params: p }));
        if (e?.code === 'bad_code' && e.extra?.triesLeft > 0) return res.status(401).type('html').send(pages.codePage({ ...loginCommon, csrf: signCsrf(ctx, 'mfa', nonce, '', p), token: b.mfa_token, error: 'bad_code' }));
        const error = e?.code === 'account_disabled' ? 'account_disabled' : 'mfa_expired';
        return res.status(error === 'account_disabled' ? 403 : 401).type('html').send(pages.loginPage({ ...loginCommon, csrf: signCsrf(ctx, 'login', nonce, '', p), error }));
      }
      return signedIn(u);
    }

    const user = sessionUser;
    if (!user) {
      if (!nonce) return forbidden();
      return res.status(401).type('html').send(pages.loginPage({ ...loginCommon, csrf: signCsrf(ctx, 'login', nonce, '', p), error: 'session_expired' }));
    }
    if (!verifyCsrf(ctx, 'consent', nonce, user.id, p, b.csrf)) return forbidden();
    if (b.action === 'switch') {
      destroySession(ctx, req.cookies?.[COOKIE]);
      clearSessionCookie(ctx, res);
      return res.redirect(303, authorizeUrl(p));
    }
    if (b.action === 'deny') return res.redirect(302, authResponse(ctx, v.redirectUri, { error: 'access_denied', error_description: 'The user denied the request', state: p.state }));
    if (b.action !== 'allow') return res.status(400).type('html').send(pages.errorPage({ lang, kind: 'unknown_action', params: p }));
    if (mfaMissing(ctx, user)) return res.status(403).type('html').send(pages.errorPage({ lang, kind: 'mfa_required', params: p, href: '/#/double-auth' }));
    const code = newToken(32);
    const t = now();
    ctx.db.prepare('INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, scope, resource, expires_at, family, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(sha256(code), v.client.client_id, user.id, v.redirectUri, p.code_challenge, v.scope, v.resource, addSeconds(t, CODE_TTL), newId(16), t);
    ctx.log.info(`OAuth : ${user.username} autorise « ${v.client.name} » (${redirectInfo(v.redirectUri).host})`);
    return res.redirect(302, authResponse(ctx, v.redirectUri, { code, state: p.state }));
  });

  // --- jetons ---
  const tokenLimit = limiter(C.oauthTokenRateLimit ?? 300, 60_000);
  const tokenBody = [urlencoded, json, bodyError];
  app.options(['/token', '/revoke'], openCors);
  app.post('/token', openCors, tokenLimit, ...tokenBody, (req, res) => {
    try {
      const b = req.body || {};
      const grant = param(b, 'grant_type');
      // Client public inconnu :
      // - refresh_token → 400 invalid_grant. Un client n'est purgé (purgeOAuth) que s'il n'a plus AUCUN jeton : son
      //   refresh a donc forcément expiré ou disparu. C'est le jeton qui n'est plus valable, pas l'authentification du
      //   client, et invalid_grant est ce qu'attend Claude pour relancer une connexion.
      // - authorization_code → 401 invalid_client (RFC 6749 §5.2) : le code a quelques minutes au plus, un client
      //   inconnu à ce stade signale un enregistrement invalide (base réinitialisée, client_id erroné), pas un jeton périmé.
      // Un client confidentiel (secret fourni, en POST ou en Basic) inconnu reste invalid_client dans les deux cas.
      const client = authenticateClient(ctx, req, { unknownPublic: grant === 'refresh_token' ? new OAuthFail(400, 'invalid_grant', 'Unknown refresh token') : null });
      purgeOAuth(ctx);
      if (grant === 'authorization_code') return res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' }).json(exchangeCode(ctx, client, b));
      if (grant === 'refresh_token') return res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' }).json(refresh(ctx, client, b));
      if (!grant) throw new OAuthFail(400, 'invalid_request', 'grant_type is required');
      throw new OAuthFail(400, 'unsupported_grant_type', 'Supported grant types: authorization_code, refresh_token');
    } catch (e) {
      if (e instanceof OAuthFail) return oauthError(res, e.status, e.error, e.message, e.headers);
      ctx.log.error('OAuth /token', e?.stack || e);
      recordError(ctx, { source: 'server', message: e?.message || String(e), stack: e?.stack, place: 'POST /token' });
      return oauthError(res, 500, 'server_error', 'Internal error');
    }
  });

  // --- révocation (RFC 7009) : 200 même si le jeton est inconnu ---
  app.post('/revoke', openCors, tokenLimit, ...tokenBody, (req, res) => {
    try {
      // client public purgé (plus aucun jeton) : rien à révoquer → 200 comme pour un jeton inconnu (RFC 7009 §2.2)
      const client = authenticateClient(ctx, req, { optional: true, unknownPublic: 'ignore' });
      const tok = param(req.body, 'token');
      if (!tok) throw new OAuthFail(400, 'invalid_request', 'token is required');
      const row = ctx.db.prepare('SELECT * FROM oauth_tokens WHERE token_hash = ?').get(sha256(tok));
      // client_id inconnu : ce ne peut pas être le client du jeton → 200 sans rien révoquer (RFC 7009 §2.2)
      const unknownClient = !client && !!param(req.body, 'client_id');
      if (row && !unknownClient && (!client || client.client_id === row.client_id)) {
        // jeton d'accès OU refresh : toute la connexion tombe (même famille : accès et refresh courants, anciens tournés).
        // Ex. `claude mcp logout` peut ne présenter que le jeton d'accès ; RFC 7009 §2.1 permet de révoquer le reste.
        // sans identification du client : seulement le jeton présenté
        const n = row.family && client ? revokeFamily(ctx, row.family)
          : ctx.db.prepare('UPDATE oauth_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL').run(now(), row.token_hash).changes;
        if (n) {
          // même trace que la révocation depuis l'appli (routes/connector.js) ; jamais de jeton dans le journal
          const who = ctx.db.prepare('SELECT username FROM users WHERE id = ?').get(row.user_id)?.username || row.user_id;
          ctx.log.info(`OAuth : ${who} révoque l’application ${row.client_id} (${n} jeton(s), via /revoke)`);
        }
      }
      res.set({ 'Cache-Control': 'no-store', Pragma: 'no-cache' }).status(200).json({});
    } catch (e) {
      if (e instanceof OAuthFail) return oauthError(res, e.status, e.error, e.message, e.headers);
      ctx.log.error('OAuth /revoke', e?.stack || e);
      recordError(ctx, { source: 'server', message: e?.message || String(e), stack: e?.stack, place: 'POST /revoke' });
      return oauthError(res, 500, 'server_error', 'Internal error');
    }
  });
}

function exchangeCode(ctx, client, b) {
  const code = param(b, 'code'), verifier = param(b, 'code_verifier'), redirectUri = param(b, 'redirect_uri'), resource = param(b, 'resource');
  if (!code) throw new OAuthFail(400, 'invalid_request', 'code is required');
  if (!verifier) throw new OAuthFail(400, 'invalid_request', 'code_verifier is required (PKCE)');
  if (!redirectUri) throw new OAuthFail(400, 'invalid_request', 'redirect_uri is required');
  const row = ctx.db.prepare('SELECT * FROM oauth_codes WHERE code_hash = ?').get(sha256(code));
  if (!row || row.client_id !== client.client_id) throw new OAuthFail(400, 'invalid_grant', 'Unknown authorization code');
  if (row.used_at) {
    // code rejoué : on révoque tout ce qu'il a produit (RFC 6749 §4.1.2)
    revokeFamily(ctx, row.family);
    throw new OAuthFail(400, 'invalid_grant', 'Authorization code already used');
  }
  if (row.expires_at <= now()) throw new OAuthFail(400, 'invalid_grant', 'Authorization code expired');
  if (redirectUri !== row.redirect_uri) throw new OAuthFail(400, 'invalid_grant', 'redirect_uri does not match the authorization request');
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) || !safeEqual(b64urlSha256(verifier), row.code_challenge)) throw new OAuthFail(400, 'invalid_grant', 'PKCE verification failed');
  if (resource && !sameResource(ctx, resource)) throw new OAuthFail(400, 'invalid_target', 'Unknown resource');
  const user = ctx.db.prepare('SELECT disabled FROM users WHERE id = ?').get(row.user_id);
  if (!user || user.disabled) throw new OAuthFail(400, 'invalid_grant', 'User account disabled');
  // marquage + émission atomiques ; l'exception est levée HORS de la transaction pour que la révocation persiste
  const out = ctx.db.transaction(() => {
    const used = ctx.db.prepare('UPDATE oauth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL').run(now(), row.code_hash);
    if (!used.changes) return null;
    return issueTokens(ctx, { clientId: client.client_id, userId: row.user_id, scope: row.scope || 'grimoire', resource: row.resource || mcpUrl(ctx), family: row.family || newId(16) });
  })();
  if (!out) { revokeFamily(ctx, row.family); throw new OAuthFail(400, 'invalid_grant', 'Authorization code already used'); }
  return out;
}

function refresh(ctx, client, b) {
  const rt = param(b, 'refresh_token'), resource = param(b, 'resource'), scope = param(b, 'scope');
  if (!rt) throw new OAuthFail(400, 'invalid_request', 'refresh_token is required');
  if (resource && !sameResource(ctx, resource)) throw new OAuthFail(400, 'invalid_target', 'Unknown resource');
  const row = ctx.db.prepare("SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh'").get(sha256(rt));
  if (!row || row.client_id !== client.client_id) throw new OAuthFail(400, 'invalid_grant', 'Unknown refresh token');
  if (row.revoked_at) {
    // tout juste tourné (deux rafraîchissements simultanés, ou un nouvel essai après une réponse perdue) : on
    // réémet au lieu de couper la connexion ; au-delà de ce délai, ou s'il a été révoqué : vol probable
    const again = graceReissue(ctx, client, row);
    if (again) return again;
    revokeFamily(ctx, row.family);
    throw new OAuthFail(400, 'invalid_grant', 'Refresh token already used or revoked');
  }
  if (row.expires_at <= now()) throw new OAuthFail(400, 'invalid_grant', 'Refresh token expired');
  const user = ctx.db.prepare('SELECT disabled FROM users WHERE id = ?').get(row.user_id);
  if (!user || user.disabled) { revokeFamily(ctx, row.family); throw new OAuthFail(400, 'invalid_grant', 'User account disabled'); }
  // portée : jamais plus large que l'accord initial
  const original = String(row.scope || 'grimoire').split(' ');
  const asked = scope ? scope.split(/\s+/).filter((s) => original.includes(s)) : [];
  const nextScope = asked.includes('grimoire') ? asked.join(' ') : original.join(' ');
  const out = ctx.db.transaction(() => {
    const t = now(); // même instant pour revoked_at et last_used_at : c'est la marque d'une rotation
    const r = ctx.db.prepare('UPDATE oauth_tokens SET revoked_at = ?, last_used_at = ? WHERE token_hash = ? AND revoked_at IS NULL').run(t, t, row.token_hash);
    if (!r.changes) return null;
    // une réémission de grâce a pu laisser une branche parallèle : la première branche qui sert l'emporte, les autres
    // (refresh et jeton d'accès émis avec lui) tombent, sans marque de rotation → si on les représente : vol, famille coupée
    for (const o of ctx.db.prepare("SELECT created_at FROM oauth_tokens WHERE family = ? AND kind = 'refresh' AND revoked_at IS NULL AND token_hash != ?").all(row.family, row.token_hash)) {
      ctx.db.prepare('UPDATE oauth_tokens SET revoked_at = ? WHERE family = ? AND created_at = ? AND revoked_at IS NULL').run(t, row.family, o.created_at);
    }
    return issueTokens(ctx, { clientId: client.client_id, userId: row.user_id, scope: nextScope, resource: row.resource || mcpUrl(ctx), family: row.family });
  })();
  if (!out) {
    // perdu la course contre un rafraîchissement simultané du même jeton
    const again = graceReissue(ctx, client, ctx.db.prepare('SELECT * FROM oauth_tokens WHERE token_hash = ?').get(row.token_hash));
    if (again) return again;
    revokeFamily(ctx, row.family);
    throw new OAuthFail(400, 'invalid_grant', 'Refresh token already used or revoked');
  }
  return out;
}

/** Délai pendant lequel un refresh qui vient d'être tourné peut encore servir (rafraîchissements concurrents). */
export const REFRESH_GRACE_MS = 60_000;
/**
 * Réémission « de grâce » : le refresh présenté vient d'être tourné (pas révoqué), il y a moins de
 * REFRESH_GRACE_MS, et sa famille est toujours vivante (aucune révocation pour vol entre-temps).
 */
function graceReissue(ctx, client, row) {
  if (!row || !row.revoked_at || !row.last_used_at || row.revoked_at !== row.last_used_at) return null; // révocation, pas rotation
  if (Date.now() - Date.parse(row.revoked_at) > REFRESH_GRACE_MS) return null;
  const alive = ctx.db.prepare("SELECT 1 FROM oauth_tokens WHERE family = ? AND kind = 'refresh' AND revoked_at IS NULL LIMIT 1").get(row.family);
  if (!alive) return null;
  const user = ctx.db.prepare('SELECT disabled FROM users WHERE id = ?').get(row.user_id);
  if (!user || user.disabled) return null;
  // une seule réémission par jeton tourné : on efface la marque de rotation (last_used_at ≠ revoked_at), atomiquement
  const mark = new Date(Math.max(Date.now(), Date.parse(row.revoked_at) + 1)).toISOString();
  const used = ctx.db.prepare('UPDATE oauth_tokens SET last_used_at = ? WHERE token_hash = ? AND last_used_at = revoked_at').run(mark, row.token_hash);
  if (!used.changes) return null;
  return issueTokens(ctx, { clientId: client.client_id, userId: row.user_id, scope: row.scope || 'grimoire', resource: row.resource || mcpUrl(ctx), family: row.family });
}

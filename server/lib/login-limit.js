// Limites des tentatives de mot de passe (connexion à l'appli, invitations, liens de réinitialisation et page de
// connexion du connecteur Claude /authorize). Trois protections complémentaires, SANS verrou dur d'un compte par un
// tiers (audit de sécurité 2.0, M-1) :
//   1. par adresse IP (/56 en IPv6) : un seul compteur pour toutes ces routes, qui ne compte QUE les échecs
//      (réponse ≥ 400) : une table entière derrière la même box peut se connecter en même temps (QA B-02) ;
//   2. par couple (compte, adresse) : après PAIR_FREE échecs en 15 minutes, chaque nouvel essai attend un délai qui
//      double (1 s, 2 s, 4 s… 5 min au plus) ; les autres adresses du même compte ne sont pas touchées ;
//   3. par compte, toutes adresses confondues (bourrage réparti) : au-delà de LOGIN_ACCOUNT_LIMIT échecs en
//      15 minutes, les appareils INCONNUS de ce compte n'ont plus qu'un essai toutes les LOGIN_ACCOUNT_SPACING
//      secondes (30 par défaut) pour tout le compte. Un appareil connu (cookie signé gdg_dev posé à une connexion
//      réussie de ce compte) n'est jamais ralenti par ce plafond : le vrai propriétaire se connecte depuis son
//      téléphone ou son PC habituels, même pendant une attaque. Une connexion réussie remet les compteurs à zéro.
// Les tables sont en mémoire (un seul serveur), bornées ; à saturation, les entrées qui comptent le moins d'échecs
// partent les premières (le compteur d'une cible attaquée n'est pas évincé par des identifiants bidons, B-5).
import crypto from 'node:crypto';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

/** Limiteur par IP du serveur (un par contexte). La réponse 429 et le filtre éventuel sont fixés par chaque route. */
export function loginLimiter(ctx) {
  if (!ctx.loginLimiter) {
    ctx.loginLimiter = rateLimit({
      windowMs: 60_000, limit: ctx.config.loginRateLimit ?? (Number(process.env.LOGIN_RATE_LIMIT) || 10),
      standardHeaders: 'draft-8', legacyHeaders: false,
      // seuls les échecs comptent : une connexion réussie (2xx ou redirection) rend son essai
      skipSuccessfulRequests: true,
      requestWasSuccessful: (_req, res) => res.statusCode < 400,
      skip: (req) => !!req.loginLimitSkip?.(req),
      handler: (req, res) => (req.loginLimitHandler ? req.loginLimitHandler(req, res) : res.status(429).json({ error: { code: 'rate_limited', message: 'Too many attempts.' } })),
    });
  }
  return ctx.loginLimiter;
}

/** Chaîne de middlewares d'une route : sa réponse 429 (et son filtre), puis le compteur partagé. */
export function loginLimit(ctx, handler, skip) {
  return [(req, _res, next) => { req.loginLimitHandler = handler; if (skip) req.loginLimitSkip = skip; next(); }, loginLimiter(ctx)];
}

// ------------------------------------------------------------ par couple (compte, adresse) et par compte
const WINDOW_MS = 15 * 60_000;
const PAIR_FREE = 5; // échecs sans délai pour un même couple (compte, adresse)
const PAIR_MAX_DELAY_S = 300;
const MAX_TRACKED = 5000;
const accountKey = (username) => String(username ?? '').trim().toLowerCase().slice(0, 64);
const accountLimit = (ctx) => Math.max(1, Number(ctx.config.loginAccountLimit) || Number(process.env.LOGIN_ACCOUNT_LIMIT) || 30);
const accountSpacingMs = (ctx) => 1000 * Math.max(0, Number(ctx.config.loginAccountSpacing ?? process.env.LOGIN_ACCOUNT_SPACING ?? 30) || 0);

function tables(ctx) {
  if (!ctx.loginGuard) ctx.loginGuard = { pairs: new Map(), accounts: new Map() };
  return ctx.loginGuard;
}
const fresh = (e, t) => (e ? e.fails.filter((x) => t - x < WINDOW_MS) : []);
/** Fait de la place : retire les entrées échues, puis, si besoin, les 10 % qui comptent le moins d'échecs. */
function makeRoom(m, t) {
  if (m.size < MAX_TRACKED) return;
  for (const [k, e] of m) { e.fails = fresh(e, t); if (!e.fails.length && !(e.slot && t - e.slot < WINDOW_MS)) m.delete(k); }
  if (m.size < MAX_TRACKED) return;
  const victims = [...m.entries()].sort((a, b) => a[1].fails.length - b[1].fails.length || (a[1].fails.at(-1) || 0) - (b[1].fails.at(-1) || 0));
  for (const [k] of victims.slice(0, Math.ceil(MAX_TRACKED / 10))) m.delete(k);
}
function entry(m, k, t) {
  let e = m.get(k);
  if (!e) { makeRoom(m, t); e = { fails: [], slot: 0 }; m.set(k, e); }
  e.fails = fresh(e, t);
  return e;
}
/** Adresse normalisée d'une requête (IPv6 regroupée par /56, comme le limiteur par IP). */
export function ipKeyOf(req) {
  const ip = req?.ip || req?.socket?.remoteAddress || '';
  try { return ip ? ipKeyGenerator(ip) : 'local'; } catch { return ip || 'local'; }
}

/**
 * Faut-il attendre avant d'essayer ce mot de passe ? { ok: true } ou { ok: false, retryAfter (s) }. N'essaie rien :
 * appelé AVANT la vérification du mot de passe (même réponse que le compte existe ou non). known : appareil connu.
 */
export function loginGate(ctx, username, { ip = 'local', known = false } = {}) {
  const k = accountKey(username);
  if (!k) return { ok: true };
  const t = Date.now();
  const { pairs, accounts } = tables(ctx);
  const p = pairs.get(`${k}|${ip}`);
  const pf = fresh(p, t);
  if (pf.length >= PAIR_FREE) {
    const wait = Math.min(PAIR_MAX_DELAY_S, 2 ** (pf.length - PAIR_FREE)) * 1000;
    const since = t - pf.at(-1);
    if (since < wait) return { ok: false, retryAfter: Math.ceil((wait - since) / 1000), scope: 'pair' };
  }
  const a = accounts.get(k);
  const af = fresh(a, t);
  if (!known && af.length >= accountLimit(ctx)) {
    const gap = accountSpacingMs(ctx);
    // le créneau suivant s'ouvre `gap` après le dernier essai d'un appareil inconnu (ou le dernier échec)
    const since = t - Math.max(a.slot || 0, af.at(-1) || 0);
    if (since < gap) return { ok: false, retryAfter: Math.ceil((gap - since) / 1000), scope: 'account' };
    a.slot = t; // cet essai consomme le créneau des appareils inconnus du compte
  }
  return { ok: true };
}
/** Note un échec sur un identifiant (existant ou non : aucune différence observable). */
export function noteLoginFailure(ctx, username, { ip = 'local' } = {}) {
  const k = accountKey(username);
  if (!k) return;
  const t = Date.now();
  const { pairs, accounts } = tables(ctx);
  entry(pairs, `${k}|${ip}`, t).fails.push(t);
  entry(accounts, k, t).fails.push(t);
}
/** Connexion réussie : compteurs du couple et du compte remis à zéro. */
export function noteLoginSuccess(ctx, username, { ip = 'local' } = {}) {
  const k = accountKey(username);
  const { pairs, accounts } = tables(ctx);
  pairs.delete(`${k}|${ip}`);
  accounts.delete(k);
}
/** Compat (1.x/2.0 avant l'audit) : vrai si le compte refuse les appareils inconnus en ce moment, sans consommer de créneau. */
export function accountLocked(ctx, username) {
  const k = accountKey(username);
  const a = tables(ctx).accounts.get(k);
  const af = fresh(a, Date.now());
  return !!k && af.length >= accountLimit(ctx) && Date.now() - Math.max(a.slot || 0, af.at(-1) || 0) < accountSpacingMs(ctx);
}

// ------------------------------------------------------------ appareils connus (cookie signé gdg_dev)
export const DEVICE_COOKIE = 'gdg_dev';
const DEVICE_MAX = 5;
const mac = (ctx, uid, nonce) => crypto.createHmac('sha256', String(ctx.config.secret)).update(`device|${uid}|${nonce}`).digest('base64url').slice(0, 22);
function parseDevices(ctx, req) {
  const raw = String(req?.cookies?.[DEVICE_COOKIE] || '');
  const out = [];
  for (const part of raw.split('~').slice(0, DEVICE_MAX)) {
    const [uid, nonce, m] = part.split('.');
    if (!uid || !nonce || !m || uid.length > 40 || nonce.length > 40) continue;
    const want = mac(ctx, uid, nonce);
    if (m.length === want.length && crypto.timingSafeEqual(Buffer.from(m), Buffer.from(want))) out.push({ uid, nonce, m });
  }
  return out;
}
/** Comptes pour lesquels ce navigateur est un appareil connu (signature vérifiée). */
export function knownDevices(ctx, req) { return new Set(parseDevices(ctx, req).map((d) => d.uid)); }
/** Marque ce navigateur comme appareil connu du compte (après une connexion réussie). */
export function rememberDevice(ctx, req, res, userId) {
  if (!res?.cookie || !userId) return;
  const keep = parseDevices(ctx, req).filter((d) => d.uid !== userId);
  const nonce = crypto.randomBytes(9).toString('base64url');
  const list = [{ uid: userId, nonce, m: mac(ctx, userId, nonce) }, ...keep].slice(0, DEVICE_MAX);
  res.cookie(DEVICE_COOKIE, list.map((d) => `${d.uid}.${d.nonce}.${d.m}`).join('~'), { httpOnly: true, sameSite: 'lax', secure: !!ctx.config.secure, maxAge: 365 * 86400 * 1000, path: '/' });
}
/** Contexte de connexion d'une requête, pour checkLogin. */
export const loginContext = (ctx, req) => ({ ip: ipKeyOf(req), device: knownDevices(ctx, req) });

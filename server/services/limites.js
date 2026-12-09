// Limites contre les abus (3.2, lot 8, SV10). Ce qui s'ajoute à la limite par adresse de toute l'API (1200 requêtes par
// minute, server/app.js) et aux limites de la connexion :
//  - limites par COMPTE et par genre de route (fenêtre d'une minute, en mémoire comme les autres limites de fréquence) :
//    écritures, recherche, exports et téléchargements, mesures d'usage, lectures. Les seuils sont larges : une vraie
//    soirée (un joueur agit au plus toutes les demi-secondes, rafales de toute la table comprises : couche QA10 de la
//    Forge) ne les approche jamais ; au-delà, 429 « rate_limited » avec Retry-After, jamais un blocage silencieux ;
//  - taille des réponses bornée (MAX_REPONSE_OCTETS) : une réponse JSON plus grosse est refusée (413
//    « response_too_large ») et notée au journal des erreurs, au lieu d'épuiser la mémoire du serveur ou le téléphone ;
//  - détection d'une lecture massive : un compte qui lit beaucoup de pages différentes en 10 minutes (aspiration) déclenche
//    une alerte aux administrateurs (cloche, une fois par compte et par jour) ; il n'est PAS bloqué (un joueur en soirée
//    ne doit jamais l'être sans le savoir) ;
//  - place maximale par membre (fichiers envoyés, toutes campagnes) : réglage de l'administrateur (auth_policy
//    « limits.userStorageMb », vide = sans limite), vérifiée à l'envoi d'un fichier (413 « quota_user_storage »).
// Seuils par compte : ctx.config.limitesCompte (objet par genre) ; false les coupe (bancs de la Forge seulement, comme
// apiRateLimit relevé : ces bancs font des milliers d'appels par compte ; les limites ont leurs propres tests).
import { AppError } from '../lib/errors.js';
import { tr, langOf } from '../lib/i18n.js';
import { lirePolitique, ecrirePolitique } from '../lib/politique.js';
import { logAdmin } from '../lib/audit.js';
import { notifyUser } from './notifications.js';
import * as errorlog from './errorlog.js';

const MB = 1024 * 1024;
/** Requêtes par minute et par compte, selon le genre de route. */
export const LIMITES = { ecriture: 300, recherche: 120, export: 20, usage: 30, lecture: 1500 };
/** Taille maximale d'une réponse JSON de l'API (caractères). */
export const MAX_REPONSE_OCTETS = 32 * MB;
/** Lecture massive : pages différentes lues par un compte en 10 minutes au-delà desquelles l'administrateur est prévenu. */
export const LECTURE_MASSIVE = { fenetreMin: 10, pages: 600, requetes: 4000 };
export const CLE_PLACE = 'limits.userStorageMb';

const horloge = (ctx) => (typeof ctx?.horloge === 'function' ? Number(ctx.horloge()) : Date.now());

/** Genre d'une requête de l'API (logique pure). @param {string} method @param {string} path */
export function genreRoute(method, path) {
  const p = String(path || '');
  if (/^\/usage(\/|$)/.test(p)) return 'usage';
  if (/(^|\/)(export|exports|download|archive|audit\.csv)(\/|$|\.)/.test(p) || /\/backups\/[^/]+\/download$/.test(p)) return 'export';
  if (/(^|\/)search(\/|$)/.test(p)) return 'recherche';
  if (!['GET', 'HEAD', 'OPTIONS'].includes(String(method).toUpperCase())) return 'ecriture';
  return 'lecture';
}

/** Chemin d'une lecture sans identifiant de requête (?…) : les pages « différentes » de la lecture massive. */
const pageDe = (url) => String(url || '').split('?')[0].slice(0, 200);

/** @param {any} ctx */
function memoire(ctx) {
  if (!ctx.limites) ctx.limites = { fenetres: new Map(), lectures: new Map(), alertes: new Map() };
  return ctx.limites;
}

/**
 * Compte une requête d'un compte ; rend null si elle passe, sinon { genre, limite, retry } (secondes).
 * @param {any} ctx @param {string} userId @param {string} method @param {string} path
 */
export function compter(ctx, userId, method, path) {
  const mem = memoire(ctx);
  const genre = genreRoute(method, path);
  const limite = Number((ctx.config?.limitesCompte || {})[genre] ?? LIMITES[genre]) || LIMITES[genre];
  const t = horloge(ctx);
  const fenetre = Math.floor(t / 60_000);
  const cle = `${userId}|${genre}`;
  let f = mem.fenetres.get(cle);
  if (!f || f.fenetre !== fenetre) { f = { fenetre, n: 0 }; mem.fenetres.set(cle, f); }
  f.n++;
  if (mem.fenetres.size > 20000) for (const [k, v] of mem.fenetres) if (v.fenetre < fenetre) mem.fenetres.delete(k);
  if (f.n > limite) return { genre, limite, retry: Math.max(1, Math.ceil(((fenetre + 1) * 60_000 - t) / 1000)) };
  return null;
}

/**
 * Note une lecture (GET) pour la détection d'une lecture massive ; rend true quand une alerte vient de partir.
 * @param {any} ctx @param {{ id: string, username?: string, displayName?: string }} user @param {string} url
 */
export function noterLecture(ctx, user, url) {
  const mem = memoire(ctx);
  const t = horloge(ctx);
  const span = LECTURE_MASSIVE.fenetreMin * 60_000;
  let l = mem.lectures.get(user.id);
  if (!l || t - l.debut > span) { l = { debut: t, n: 0, pages: new Set() }; mem.lectures.set(user.id, l); }
  l.n++;
  if (l.pages.size <= LECTURE_MASSIVE.pages) l.pages.add(pageDe(url));
  if (mem.lectures.size > 5000) for (const [k, v] of mem.lectures) if (t - v.debut > span) mem.lectures.delete(k);
  const seuils = { ...LECTURE_MASSIVE, ...(ctx.config?.lectureMassive || {}) };
  if (l.pages.size < seuils.pages && l.n < seuils.requetes) return false;
  const deja = mem.alertes.get(user.id);
  if (deja && t - deja < 24 * 3600e3) return false;
  mem.alertes.set(user.id, t);
  alerterLectureMassive(ctx, user, { pages: l.pages.size, requetes: l.n, minutes: seuils.fenetreMin });
  return true;
}

/** Alerte aux administrateurs actifs : un compte lit beaucoup (rien n'est bloqué). */
export function alerterLectureMassive(ctx, user, { pages, requetes, minutes }) {
  const who = `${user.displayName || user.username || '?'} (@${user.username || '?'})`;
  const admins = ctx.db.prepare('SELECT id, lang FROM users WHERE is_admin = 1 AND disabled = 0').all();
  for (const a of admins) {
    const en = a.lang === 'en';
    notifyUser(ctx, a.id, null, 'admin_alert', {
      check: 'mass-read', level: 'warn', action: 'raised', label: en ? 'Mass reading' : 'Lecture massive',
      text: en ? `${who} read ${pages} different pages (${requetes} requests) in ${minutes} minutes. Nothing was blocked.`
        : `${who} a lu ${pages} pages différentes (${requetes} requêtes) en ${minutes} minutes. Rien n’a été bloqué.`,
      fix: en ? 'If this is not a script or an export they asked for, sign the account out (Settings → Administration → Accounts) and talk to them.'
        : 'Si ce n’est ni un script ni un export voulu, déconnecte le compte (Réglages → Administration → Comptes) et parle-lui.',
    });
  }
  ctx.log?.warn?.('limites', `lecture massive : ${who}, ${pages} pages, ${requetes} requêtes en ${minutes} min`);
}

/**
 * Intergiciel posé APRÈS l'identification du compte (server/app.js enveloppe ctx.mw.user et ctx.mw.admin) : limite par
 * compte et par genre de route, puis note la lecture pour la détection d'une lecture massive. Une requête n'est comptée
 * qu'une fois, même si elle passe par plusieurs gardes.
 * @param {any} ctx
 */
export function limiterCompte(ctx) {
  return (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
    // déjà comptée par une garde précédente (rejeu des écritures, puis garde de la route) : même verdict
    if (req._limiteCompte) return next(req._limiteRefus || undefined);
    // bancs de la Forge (des milliers d'appels par compte, comme pour apiRateLimit) : config.limitesCompte = false
    if (!req.user?.id || ctx.config?.limitesCompte === false) return next();
    req._limiteCompte = true;
    const path = req.path || req.url;
    const trop = compter(ctx, req.user.id, req.method, path);
    if (trop) {
      res.set('Retry-After', String(trop.retry));
      req._limiteRefus = new AppError(429, 'rate_limited', tr('Trop de requêtes. Patiente un instant.', langOf(req)), { retryAfter: trop.retry, kind: trop.genre });
      return next(req._limiteRefus);
    }
    if (req.method === 'GET') { try { noterLecture(ctx, req.user, req.originalUrl || path); } catch { /* la détection ne gêne jamais la lecture */ } }
    next();
  };
}

/**
 * Réponses JSON bornées : res.json refuse (413 « response_too_large ») une réponse de plus de MAX_REPONSE_OCTETS
 * caractères et la note au journal des erreurs (endroit = route), au lieu de l'envoyer.
 * @param {any} ctx
 */
export function bornerReponses(ctx) {
  return (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
    const json = res.json.bind(res);
    res.json = (/** @type {any} */ body) => {
      const max = Number(ctx.config?.maxReponseOctets) || MAX_REPONSE_OCTETS;
      let s;
      try { s = JSON.stringify(body); } catch { return json(body); }
      if (s && s.length > max) {
        try { errorlog.record(ctx, { source: 'server', message: `Réponse trop grande (${Math.round(s.length / MB)} Mo)`, place: `${req.method} ${req.route?.path || req.path}`, version: ctx.version }); } catch { /* */ }
        res.status(413);
        return json({ error: { code: 'response_too_large', message: tr('Réponse trop grande : affine la demande (filtre, page suivante).', langOf(req)) } });
      }
      if (!res.get('Content-Type')) res.set('Content-Type', 'application/json; charset=utf-8');
      return res.send(s);
    };
    next();
  };
}

// ---------------------------------------------------------------- place maximale par membre

/** Place maximale par membre (Mo) ou null (sans limite). @param {any} ctx */
export function placeMaxMembre(ctx) {
  const v = Number(lirePolitique(ctx, CLE_PLACE));
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** Place des fichiers envoyés par un membre, toutes campagnes (octets). @param {any} ctx @param {string} userId */
export function placeMembre(ctx, userId) {
  return ctx.db.prepare('SELECT COALESCE(SUM(size), 0) n FROM assets WHERE owner_id = ?').get(String(userId || '')).n;
}

/** Refuse un envoi qui dépasserait la place maximale du membre (413, chiffres dans le message). */
export function verifierPlaceMembre(ctx, userId, addBytes) {
  const max = placeMaxMembre(ctx);
  if (max == null) return;
  const used = placeMembre(ctx, userId);
  if (used + (Number(addBytes) || 0) > max * MB) {
    throw new AppError(413, 'quota_user_storage', `Ta place pour les fichiers est épuisée : ${(used / MB).toFixed(1).replace('.', ',')} Mo utilisés sur ${max} Mo. Supprime des fichiers ou demande plus de place à l’administrateur.`, { used, max: max * MB });
  }
}

/** Réglages des limites pour l'administrateur. @param {any} ctx */
export function reglagesLimites(ctx) {
  return { userStorageMb: placeMaxMembre(ctx), perMinute: { ...LIMITES }, maxResponseMb: Math.round(MAX_REPONSE_OCTETS / MB), massRead: { ...LECTURE_MASSIVE } };
}

/**
 * Change la place maximale par membre (Mo, 0 ou null = sans limite) ; confirmé, journalisé (« limits_changed »).
 * @param {any} ctx @param {any} admin @param {{ userStorageMb?: unknown, confirm?: unknown }} body
 */
export function changerLimites(ctx, admin, { userStorageMb, confirm } = {}) {
  if (confirm !== true) throw new AppError(400, 'confirm_required', 'Confirmation requise.');
  const v = userStorageMb == null || userStorageMb === '' ? 0 : Number(userStorageMb);
  if (!Number.isInteger(v) || v < 0 || v > 1_000_000) throw new AppError(400, 'bad_request', 'Place par membre : un nombre entier de Mo (0 = sans limite).');
  const avant = placeMaxMembre(ctx);
  ecrirePolitique(ctx, CLE_PLACE, String(v), admin?.id);
  const apres = placeMaxMembre(ctx);
  if (avant !== apres) logAdmin(ctx, admin?.id || null, 'limits_changed', { detail: { userStorageMb: apres, before: avant } });
  return reglagesLimites(ctx);
}

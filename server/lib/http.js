// Outils HTTP communs aux routes : acteur de campagne, idempotence, gestion d'erreurs
import { actorFor } from './perms.js';
import { AppError } from './errors.js';
import { now, addSeconds } from './ids.js';
import { langOf, tr } from './i18n.js';
import { record as recordError } from '../services/errorlog.js';
import { isArchived, archivedError, archivedWriteAllowed } from './archived.js';

/**
 * Middleware : résout l'acteur (utilisateur + campagne :cid + rôle). Exige requireUser avant. Campagne archivée
 * (2.6, A8) : lecture seule, toute écriture est refusée ici, sauf les quelques gestes de lib/archived.js.
 */
export function withActor(ctx) {
  return (req, _res, next) => {
    try {
      req.actor = actorFor(ctx, req.user, req.params.cid);
      if (!archivedWriteAllowed(req) && isArchived(ctx, req.actor.campaignId)) throw archivedError();
      next();
    } catch (e) { next(e); }
  };
}

/** Écritures anonymes : jamais gardées pour le rejeu (elles relieraient un compte à une carte X ou à un bilan). */
const ANON_WRITES = /^\/campaigns\/[^/]+\/safety\/(?:x|feedback)$/;
/**
 * 2.7 (A4) : réponses qui portent un secret (secret TOTP, codes de secours) : jamais gardées en base pour le rejeu.
 * 3.1 (BK6) : création d'un jeton d'API (montré une seule fois).
 */
const SECRET_WRITES = /^\/me\/(?:2fa|api-tokens)(?:\/|$)/;

/**
 * Rejeu sûr : une écriture répétée avec la même Idempotency-Key renvoie la réponse initiale.
 * 3.2 (lot 10, UX10) : la clé est réservée AVANT de traiter l'écriture (ligne « en cours » : status 0) ; un second envoi
 * de la même opération pendant que le premier est encore traité (deux onglets qui rejouent la même file, un réseau qui
 * renvoie) reçoit 409 `idem_pending` et n'écrit rien : le client réessaiera et recevra la réponse gardée. Une réponse
 * sans JSON ou une erreur du serveur (5xx) libère la réservation (l'opération pourra être refaite).
 */
export function idempotency(ctx) {
  return (req, res, next) => {
    const key = req.get('idempotency-key');
    if (!key || req.method === 'GET' || !req.user) return next();
    // carte X et bilan anonyme (2.3, M4) : aucune trace qui relierait le compte à l'écriture
    if (ANON_WRITES.test(req.path) || SECRET_WRITES.test(req.path)) return next();
    if (key.length > 100) return next(new AppError(400, 'bad_request', 'Idempotency-Key trop longue.'));
    const uid = req.user.id;
    const reserve = ctx.db.prepare("INSERT OR IGNORE INTO idempotency (key, user_id, status, body, created_at) VALUES (?, ?, 0, '', ?)").run(key, uid, now());
    if (!reserve.changes) {
      const hit = ctx.db.prepare('SELECT status, body FROM idempotency WHERE user_id = ? AND key = ?').get(uid, key);
      if (hit && hit.status > 0) { res.set('Idempotent-Replay', 'true'); return res.status(hit.status).type('json').send(hit.body); }
      return next(new AppError(409, 'idem_pending', 'Cette opération est déjà en cours d’envoi : réessaie dans un instant.'));
    }
    let kept = false;
    const free = () => { if (!kept) { kept = true; try { ctx.db.prepare('DELETE FROM idempotency WHERE user_id = ? AND key = ? AND status = 0').run(uid, key); } catch { /* */ } } };
    const json = res.json.bind(res);
    res.json = (body) => {
      if (!kept) {
        kept = true;
        try {
          if (res.statusCode < 500) ctx.db.prepare('UPDATE idempotency SET status = ?, body = ? WHERE user_id = ? AND key = ?').run(res.statusCode, JSON.stringify(body ?? null), uid, key);
          else ctx.db.prepare('DELETE FROM idempotency WHERE user_id = ? AND key = ? AND status = 0').run(uid, key);
        } catch { /* */ }
      }
      return json(body);
    };
    res.on('finish', free);
    res.on('close', free);
    next();
  };
}
export function purgeIdempotency(ctx) {
  ctx.db.prepare('DELETE FROM idempotency WHERE created_at < ?').run(addSeconds(now(), -2 * 86400));
}

/**
 * Envoi de fichier (multer, busboy) : une erreur de lecture du formulaire (coupé, sans frontière, champ inattendu,
 * fichier en trop, valeur trop longue…) est une erreur de la requête, jamais une 500 (Forge QA4).
 */
export function uploadError(err) {
  if (err instanceof AppError) return err;
  if (err?.code === 'LIMIT_FILE_SIZE') return new AppError(413, 'too_large', 'Fichier trop volumineux.');
  if (err?.code === 'LIMIT_FIELD_VALUE' || err?.code === 'LIMIT_FIELD_COUNT' || err?.code === 'LIMIT_PART_COUNT') return new AppError(413, 'too_large', 'Requête trop volumineuse.');
  return new AppError(400, 'bad_request', 'Requête invalide.');
}
/** Middleware d'envoi de fichier dont les erreurs passent par uploadError. */
export const withUpload = (mw) => (req, res, next) => mw(req, res, (err) => next(err ? uploadError(err) : undefined));

/** Gestionnaire d'erreurs JSON. */
export function errorHandler(ctx) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, _next) => {
    const L = langOf(req);
    if (err instanceof AppError) {
      if (err.status === 429 && err.extra?.retryAfter) res.set('Retry-After', String(err.extra.retryAfter));
      return res.status(err.status).json({ error: { code: err.code, message: tr(err.message, L), ...(err.extra || {}) } });
    }
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: { code: 'too_large', message: tr('Requête trop volumineuse.', L) } });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'bad_json', message: tr('JSON invalide.', L) } });
    if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: { code: 'too_large', message: tr('Fichier trop volumineux.', L) } });
    // Forge QA4 : requête mal formée refusée par Express avant nos routes (paramètre de chemin mal encodé « % », jeu de
    // caractères ou compression inconnus, corps compressé illisible…) : erreur de la requête (4xx), pas du serveur (500)
    const st = Number(err?.status ?? err?.statusCode);
    if (st >= 400 && st < 500 && (err?.expose === true || err instanceof URIError)) {
      return res.status(st).json({ error: { code: st === 413 ? 'too_large' : st === 415 ? 'unsupported_media_type' : 'bad_request', message: tr(st === 413 ? 'Requête trop volumineuse.' : 'Requête invalide.', L) } });
    }
    // 2.13 (QA10) : disque plein : refus clair (la transaction est annulée, rien n'est écrit), le serveur continue ; pas
    // de ligne au journal des erreurs (il est dans la base, elle aussi sans place) : le bilan de santé signale le disque
    if (err?.code === 'SQLITE_FULL' || err?.code === 'ENOSPC') {
      ctx.log.error('Disque plein', req.method, req.originalUrl);
      return res.status(507).json({ error: { code: 'disk_full', message: tr('Le disque du serveur est plein : rien n’a été enregistré. Préviens l’administrateur.', L) } });
    }
    ctx.log.error('Erreur interne', req.method, req.originalUrl, err?.stack || err);
    // journal des erreurs (Réglages → Administration) : route sans identifiant, pas de corps de requête
    recordError(ctx, { source: 'server', message: err?.message || String(err), stack: err?.stack, place: `${req.method} ${req.baseUrl || ''}${req.route?.path || req.path || ''}`, userId: req.user?.id, ua: req.get?.('user-agent') });
    res.status(500).json({ error: { code: 'internal', message: tr('Erreur interne du serveur.', L) } });
  };
}

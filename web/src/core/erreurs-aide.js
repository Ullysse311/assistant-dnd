/* Erreurs utiles (3.0, UX16 ; docs/DIRECTION_ARTISTIQUE.md § États vides et erreurs) : pour une erreur de l'API, du
   réseau ou du navigateur, une cause (ce qui s'est passé, en mots simples) et un remède (ce que tu peux faire), plus
   l'action proposée. Pur (pas de DOM) : testé dans test/web/atelier.test.js. Le message précis du serveur (écrit dans la
   langue de l'utilisateur) reste la cause quand il dit plus que le message générique. */
import { t, has } from './i18n.js';

/** Code d'aide pour un statut HTTP sans code connu. */
const PAR_STATUT = { 400: 'invalid', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 412: 'unavailable', 413: 'too_large', 422: 'invalid', 429: 'rate_limited' };
/** Codes du serveur rangés sous un code d'aide. */
const ALIAS = {
  bad_request: 'invalid', bad_json: 'invalid', invalid_request: 'invalid',
  quota_storage: 'too_large', import_too_large: 'too_large', disk_full: 'disk_full',
  quota_ai: 'rate_limited', quota_ai_cost: 'rate_limited', ai_quota: 'rate_limited',
  ai_unavailable: 'unavailable', slack_unconfigured: 'unavailable',
  ref_hidden: 'not_found', recap_unpublished: 'not_found', internal: 'error',
  mfa_code_required: 'mfa_required',
};
/** Action proposée par code d'aide : retry (réessayer), login (se reconnecter), home (revenir à l'accueil), none. */
const ACTION = {
  offline: 'retry', error: 'retry', conflict: 'retry', rate_limited: 'retry', unavailable: 'none',
  unauthorized: 'login', forbidden: 'home', not_found: 'home', module_off: 'home', archived: 'none',
  too_large: 'none', disk_full: 'none', invalid: 'none', mfa_required: 'none',
};
export const CODES_AIDE = Object.keys(ACTION);

/** Code d'aide d'une erreur (ApiError, erreur réseau, Error, texte). */
export function codeAide(e) {
  if (!e) return 'error';
  if (e.offline || e.code === 'offline' || e.status === 0 || (typeof navigator !== 'undefined' && navigator.onLine === false)) return 'offline';
  const c = String(e.code || '');
  if (ACTION[c]) return c;
  if (ALIAS[c]) return ALIAS[c];
  if (PAR_STATUT[e.status]) return PAR_STATUT[e.status];
  return 'error';
}

/**
 * Cause, remède et action d'une erreur. cause : le message du serveur s'il est propre à ce cas (différent du message
 * générique de son code), sinon la cause type ; detail : le message brut quand il n'a pas servi de cause.
 */
export function erreurAide(e) {
  const code = codeAide(e);
  const msg = typeof e === 'string' ? e : String(e?.message || '');
  const generique = [`api.err.${e?.code}`, `api.err.${code}`, 'api.err.error'].filter(has).map((k) => t(k));
  const precis = msg && !generique.includes(msg) && !/^HTTP \d+$/.test(msg) && code !== 'offline' && code !== 'error' ? msg : '';
  return {
    code,
    cause: precis || t(`err.aide.${code}.cause`),
    remede: t(`err.aide.${code}.remede`),
    action: ACTION[code] || 'retry',
    detail: !precis && msg && !generique.includes(msg) ? msg : '',
  };
}

// Erreurs normalisées du connecteur Claude (3.1, IA4, comme les erreurs utiles de l'appli, UX16) : chaque erreur d'outil
// dit son code stable, sa cause (le message du serveur, déjà dans la langue du membre) et un remède en mots simples.
// - Texte (ce que le modèle lit) : « Erreur (code) : cause » puis « Remède : … » (en anglais « Error (code): … »,
//   « Fix: … ») ; le début ne change pas (les clients et le banc QA6 lisent le code entre parenthèses).
// - `_meta["grimoire/erreur"]` : { code, aide, statut, cause, remede } pour un programme. Pas de `structuredContent` :
//   un client valide le contenu structuré contre le schéma de sortie de l'outil, même sur une erreur.

/** Code d'aide (le même vocabulaire que web/src/core/erreurs-aide.js) par statut HTTP sans code connu. */
const PAR_STATUT = { 400: 'invalid', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 412: 'unavailable', 413: 'too_large', 422: 'invalid', 429: 'rate_limited' };
/** Codes du serveur rangés sous un code d'aide. */
const ALIAS = {
  bad_request: 'invalid', invalid_data: 'invalid', invalid_sheet: 'invalid', bad_json: 'invalid', ambiguous: 'invalid', unknown_member: 'invalid', unknown_action: 'invalid',
  campaign_archived: 'archived', no_campaign: 'not_found', ref_hidden: 'not_found', no_session: 'no_session', no_live_session: 'no_session',
  quota_storage: 'too_large', internal: 'error', internal_error: 'error', rules_unavailable: 'unavailable', srd_unavailable: 'unavailable',
  annule: 'cancelled', // refus d'une question en cours d'outil (mcp-apps-ressources, IA5)
};
const AIDES = ['invalid', 'unauthorized', 'forbidden', 'not_found', 'conflict', 'archived', 'module_off', 'no_session', 'unavailable', 'too_large', 'rate_limited', 'cancelled', 'error'];

/** Remèdes, dans la langue du membre (tutoiement, phrases courtes ; glossaire : session, MJ, réglages). */
const REMEDES = {
  fr: {
    invalid: 'corrige les arguments de l’appel d’après la cause, puis réessaie.',
    unauthorized: 'la connexion du connecteur a expiré : reconnecte-le dans Claude.',
    forbidden: 'ce geste dépasse les droits de ton compte dans cette campagne (il est réservé au MJ, à l’auteur ou au joueur du personnage) ; ne cherche pas un autre chemin, dis-le à l’utilisateur.',
    not_found: 'vérifie l’identifiant (search, list_entries, whoami) ; ce que tu n’as pas le droit de lire répond aussi « introuvable ».',
    conflict: 'la donnée a changé entre-temps : relis-la, puis recommence avec sa nouvelle version.',
    archived: 'la campagne est archivée et se lit seulement ; le MJ peut la désarchiver dans Réglages.',
    module_off: 'le MJ a éteint cette fonction dans Réglages → Modules ; elle revient s’il la rallume.',
    no_session: 'aucune session n’est en cours : le MJ la lance dans Ce soir.',
    unavailable: 'cette fonction n’est pas disponible sur ce serveur pour l’instant.',
    too_large: 'raccourcis le contenu, puis réessaie.',
    rate_limited: 'attends un peu avant de réessayer.',
    cancelled: 'l’utilisateur a refusé ou n’a pas répondu : ne refais pas ce geste sans qu’il le redemande.',
    error: 'erreur du serveur, notée dans son journal ; réessaie plus tard et préviens l’administrateur si elle revient.',
  },
  en: {
    invalid: 'fix the call’s arguments according to the cause, then try again.',
    unauthorized: 'the connector’s sign-in has expired: reconnect it in Claude.',
    forbidden: 'this is beyond your account’s rights in this campaign (only the GM, the author or the character’s player may do it); do not look for another way, tell the user.',
    not_found: 'check the id (search, list_entries, whoami); anything you may not read also answers “not found”.',
    conflict: 'the data changed in the meantime: read it again, then retry with its new version.',
    archived: 'the campaign is archived and read-only; the GM can unarchive it in Settings.',
    module_off: 'the GM turned this feature off in Settings → Modules; it comes back if they turn it on.',
    no_session: 'no session is in progress: the GM starts it in Tonight.',
    unavailable: 'this feature is not available on this server for now.',
    too_large: 'shorten the content, then try again.',
    rate_limited: 'wait a little before trying again.',
    cancelled: 'the user declined or did not answer: do not do it again unless they ask.',
    error: 'server error, written to its log; try again later and tell the administrator if it comes back.',
  },
};

/**
 * Code d'aide d'une erreur du serveur.
 * @param {{ code?: string, status?: number }} e
 */
export function codeAide(e) {
  const c = String(e?.code || '');
  if (AIDES.includes(c)) return c;
  if (ALIAS[c]) return ALIAS[c];
  if (/^module_off/.test(c)) return 'module_off';
  return PAR_STATUT[Number(e?.status)] || (Number(e?.status) >= 500 ? 'error' : 'invalid');
}

/** Remède d'un code d'aide dans la langue donnée. */
export const remede = (aide, lang) => REMEDES[lang === 'en' ? 'en' : 'fr'][aide] || REMEDES[lang === 'en' ? 'en' : 'fr'].error;

/**
 * Résultat d'erreur d'outil normalisé.
 * @param {{ code: string, status?: number, cause: string, lang: string, suite?: string }} o
 *   cause : message déjà traduit ; suite : précision ajoutée après la cause (version actuelle d'un conflit…)
 */
export function erreurOutil({ code, status, cause, lang, suite = '' }) {
  const en = lang === 'en';
  const aide = codeAide({ code, status });
  const fix = remede(aide, lang);
  const Fix = fix.charAt(0).toUpperCase() + fix.slice(1);
  const text = `${en ? `Error (${code}): ` : `Erreur (${code}) : `}${cause}${suite}\n${en ? 'Fix: ' : 'Remède : '}${Fix}`;
  return {
    isError: true,
    content: [{ type: 'text', text }],
    _meta: { 'grimoire/erreur': { code, aide, statut: status ?? null, cause: `${cause}${suite}`, remede: Fix } },
  };
}

export const CODES_AIDE = AIDES;

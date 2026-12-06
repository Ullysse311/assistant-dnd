/* Double authentification et clés d'accès (2.7, A4) : logique pure du client (ni DOM ni réseau), testée par
   test/web/double-auth.test.js. Conversions WebAuthn (le serveur parle en base64url, le navigateur en octets),
   reconnaissance d'un code saisi, mise en forme du secret et des codes de secours, retour vers /authorize. */

/** Octets (ArrayBuffer, vue typée) → base64url sans remplissage. */
export function bufToB64u(buf) {
  const u8 = buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
/** base64url (ou base64) → ArrayBuffer. */
export function b64uToBuf(s) {
  const b = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8.buffer;
}

const descriptors = (list) => (Array.isArray(list) ? list.map((d) => ({ ...d, id: b64uToBuf(d.id) })) : list);

/** Options de navigator.credentials.create() reçues du serveur (JSON) → objet attendu par le navigateur. */
export function creationOptions(json) {
  const pk = json?.publicKey || json || {};
  return { ...pk, challenge: b64uToBuf(pk.challenge), user: { ...pk.user, id: b64uToBuf(pk.user?.id) }, excludeCredentials: descriptors(pk.excludeCredentials) || [] };
}
/** Options de navigator.credentials.get() reçues du serveur (JSON) → objet attendu par le navigateur. */
export function requestOptions(json) {
  const pk = json?.publicKey || json || {};
  return { ...pk, challenge: b64uToBuf(pk.challenge), allowCredentials: descriptors(pk.allowCredentials) || [] };
}

const B64_FIELDS = ['clientDataJSON', 'attestationObject', 'authenticatorData', 'signature', 'userHandle'];
/** Réponse du navigateur (PublicKeyCredential) → JSON envoyé au serveur (champs en base64url, transports lus). */
export function credentialJson(cred) {
  const r = cred?.response || {};
  const response = {};
  for (const f of B64_FIELDS) if (r[f]) response[f] = bufToB64u(r[f]);
  if (typeof r.getTransports === 'function') { try { response.transports = r.getTransports(); } catch { /* navigateur ancien */ } }
  return { id: cred?.id, rawId: cred?.rawId ? bufToB64u(cred.rawId) : cred?.id, type: cred?.type || 'public-key', response };
}

/**
 * Clés d'accès utilisables ici ? Le serveur les offre (rpId), le navigateur a l'API, et l'adresse ouverte appartient au
 * site (localhost n'est pas 127.0.0.1 : le navigateur refuserait).
 */
export function passkeysUsable(rpId, hostname, hasApi) {
  if (!rpId || !hasApi) return false;
  const h = String(hostname || '').toLowerCase();
  const r = String(rpId).toLowerCase();
  return h === r || h.endsWith('.' + r);
}

/** Forme d'un code saisi : 'totp' (six chiffres), 'backup' (dix lettres ou chiffres), sinon null. */
export function codeKind(code) {
  const s = String(code ?? '').replace(/[\s-]/g, '');
  if (/^\d{6}$/.test(s)) return 'totp';
  if (/^[a-z0-9]{10}$/i.test(s)) return 'backup';
  return null;
}

/** Secret base32 en groupes de quatre (« ABCD EFGH … »), plus facile à recopier dans l'appli. */
export const groupSecret = (secret) => String(secret || '').replace(/\s+/g, '').replace(/(.{4})(?=.)/g, '$1 ');

/** Codes de secours en texte à garder (copie ou fichier), avec le compte et la date ; lignes déjà traduites. */
export function backupText(codes, { title = '', account = '', date = '', note = '' } = {}) {
  return [title, account, date, '', ...(codes || []).map((c, i) => `${String(i + 1).padStart(2, ' ')}. ${c}`), '', note].filter((x, i, a) => x !== '' || (i > 0 && a[i - 1] !== '')).join('\n').trim() + '\n';
}

/**
 * Retour vers la page d'autorisation du connecteur Claude après une connexion par clé d'accès (#/login?authorize=…) :
 * seulement /authorize avec ses paramètres connus (jamais une autre adresse) ; null si la demande n'en est pas une.
 */
const AUTHORIZE_KEYS = ['response_type', 'client_id', 'redirect_uri', 'state', 'scope', 'code_challenge', 'code_challenge_method', 'resource', 'ui_lang'];
export function authorizeTarget(raw) {
  if (!raw || typeof raw !== 'string' || raw.length > 4000) return null;
  let q;
  try { q = new URLSearchParams(raw); } catch { return null; }
  if (!q.get('client_id')) return null;
  const out = new URLSearchParams();
  for (const k of AUTHORIZE_KEYS) { const v = q.get(k); if (v != null && v !== '') out.set(k, v); }
  return `/authorize?${out.toString()}`;
}

/** Résumé de l'état d'un compte (Réglages, administration) : 'off', 'app', 'keys', 'both'. */
export function factorState(s) {
  const app = !!(s?.totp?.enabled ?? s?.totp);
  const keys = Number(Array.isArray(s?.passkeys) ? s.passkeys.length : s?.passkeys) || 0;
  return app && keys ? 'both' : app ? 'app' : keys ? 'keys' : 'off';
}

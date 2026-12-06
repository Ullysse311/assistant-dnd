// Codes à usage unique d'une appli d'authentification (2.7, A4) : HOTP (RFC 4226) et TOTP (RFC 6238) avec node:crypto
// seul. Réglages du Grimoire : SHA-1, pas de 30 s, 6 chiffres, fenêtre de ±1 pas (horloge du téléphone un peu décalée).
// Le secret (20 octets aléatoires) est montré en base32 (RFC 4648, sans « = ») dans l'adresse otpauth:// du QR code.
import crypto from 'node:crypto';

export const STEP = 30;
export const DIGITS = 6;
export const WINDOW = 1;
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** Octets → base32 majuscule sans remplissage. */
export function base32Encode(buf) {
  const b = Buffer.from(buf);
  let bits = 0, value = 0, out = '';
  for (const byte of b) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
/** Base32 (casse, espaces, tirets et « = » tolérés) → octets ; null si un caractère est invalide. */
export function base32Decode(str) {
  const s = String(str || '').toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of s) {
    const i = B32.indexOf(ch);
    if (i < 0) return null;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

/** Nouveau secret : 20 octets (160 bits, taille recommandée par la RFC 4226 pour SHA-1). */
export const newSecret = () => crypto.randomBytes(20);

/** HOTP : code de `digits` chiffres pour le compteur donné (troncature dynamique de la RFC 4226). */
export function hotp(key, counter, { digits = DIGITS, algorithm = 'sha1' } = {}) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac(algorithm, Buffer.from(key)).update(msg).digest();
  const off = h[h.length - 1] & 0x0f;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}
/** Pas de temps (compteur TOTP) d'un instant en millisecondes. */
export const stepOf = (ms = Date.now(), step = STEP) => Math.floor(ms / 1000 / step);
/** TOTP d'un instant (ms). */
export const totp = (key, { time = Date.now(), step = STEP, digits = DIGITS, algorithm = 'sha1' } = {}) => hotp(key, stepOf(time, step), { digits, algorithm });

/** Code saisi → chiffres seuls (« 123 456 » ou « 123-456 » acceptés) ; null s'il n'a pas la bonne forme. */
export function normalizeCode(code, digits = DIGITS) {
  const s = String(code ?? '').replace(/[\s-]/g, '');
  return new RegExp(`^\\d{${digits}}$`).test(s) ? s : null;
}
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Vérifie un code TOTP dans la fenêtre ±window pas. Renvoie le pas reconnu, ou null. Tous les pas de la fenêtre sont
 * comparés en temps constant (pas d'arrêt au premier). Un pas inférieur ou égal à `lastStep` (déjà utilisé) est refusé :
 * l'appelant enregistre ensuite le pas reconnu, de façon atomique (un code ne sert qu'une fois).
 */
export function verifyTotp(key, code, { time = Date.now(), step = STEP, digits = DIGITS, window = WINDOW, lastStep = null, algorithm = 'sha1' } = {}) {
  const c = normalizeCode(code, digits);
  if (!c) return null;
  const now = stepOf(time, step);
  let found = null;
  for (let d = -window; d <= window; d++) {
    const s = now + d;
    if (s < 0) continue;
    const ok = same(hotp(key, s, { digits, algorithm }), c);
    if (ok && found === null && (lastStep == null || s > lastStep)) found = s;
  }
  return found;
}

/** Adresse otpauth:// lue par les applis d'authentification (Google Authenticator, Aegis, 1Password, etc.). */
export function otpauthUri({ secret, account, issuer }) {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const q = new URLSearchParams({ secret: typeof secret === 'string' ? secret : base32Encode(secret), issuer, algorithm: 'SHA1', digits: String(DIGITS), period: String(STEP) });
  return `otpauth://totp/${label}?${q.toString().replace(/\+/g, '%20')}`;
}

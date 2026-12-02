import crypto from 'node:crypto';
const ALPHA = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
/** Identifiant aléatoire lisible (12 caractères par défaut). */
export function newId(n = 12) {
  const bytes = crypto.randomBytes(n);
  let s = '';
  for (let i = 0; i < n; i++) s += ALPHA[bytes[i] % ALPHA.length];
  return s;
}
/** Jeton secret (base64url, 32 octets). */
export const newToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const now = () => new Date().toISOString();
export const addSeconds = (iso, s) => new Date(new Date(iso).getTime() + s * 1000).toISOString();

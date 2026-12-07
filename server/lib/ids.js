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
// Horloge du serveur : l'heure réelle, sauf pour les tests (GRIMOIRE_TEST_HORLOGE, server/lib/hasard.js : décalage fixé
// au démarrage, sans effet en production) ; les horodatages écrits par les services passent par now()
let offset = 0;
/** Décale l'horloge pour qu'elle parte de l'instant donné (null : heure réelle). Tests seulement. @param {string|null} iso */
export function setClockStart(iso) { const t = iso ? Date.parse(iso) : NaN; offset = Number.isFinite(t) ? t - Date.now() : 0; }
/** Millisecondes de l'horloge du serveur. */
export const clock = () => Date.now() + offset;
export const now = () => new Date(Date.now() + offset).toISOString();
export const addSeconds = (iso, s) => new Date(new Date(iso).getTime() + s * 1000).toISOString();

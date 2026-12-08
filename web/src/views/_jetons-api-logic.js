/* Jetons d'API personnels (3.1, lot 7, BK6) : logique pure de Réglages → Jetons d'API et du panneau d'administration
   (fichier « _ » : pas une vue ; sans DOM, testée par test/web/jetons-api.test.js). Le serveur décide de tout
   (server/services/apitokens.js) ; ici, seulement la mise en forme. */
import { PORTEES, DUREES, nettoyerPortees, etatJeton } from '../../../shared/jetons-api.js';

export { PORTEES, DUREES };

/** Adresse de l'API v1 d'un serveur (sans barre finale en double). */
export const baseV1 = (origine) => `${String(origine || '').replace(/\/+$/, '')}/api/v1`;

/**
 * Exemple d'appel à montrer avec le jeton qui vient d'être créé (seule fois où il est affiché) : « qui suis-je ? ».
 * @param {string} origine adresse du Grimoire (https://…)
 * @param {string} jeton
 */
export const exempleCurl = (origine, jeton) => `curl -H "Authorization: Bearer ${jeton}" ${baseV1(origine)}/me`;

/** Portées cochées dans le formulaire (valeurs brutes) → portées envoyées : connues, sans doublon, « read » toujours. */
export const porteesChoisies = (valeurs) => nettoyerPortees(valeurs);

/**
 * Jetons dans l'ordre d'affichage : actifs d'abord (récents d'abord), puis révoqués et expirés.
 * @param {Array<{ createdAt?: string, revokedAt?: string|null, expiresAt?: string|null }>} items
 * @param {number} [maintenant]
 */
export function jetonsTries(items, maintenant = Date.now()) {
  const rang = (j) => (etatJeton(j, maintenant) === 'active' ? 0 : 1);
  return [...(items || [])].sort((a, b) => rang(a) - rang(b) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

/** Comptes par état : { active, revoked, expired }. */
export function comptesJetons(items, maintenant = Date.now()) {
  const n = { active: 0, revoked: 0, expired: 0 };
  for (const j of items || []) n[etatJeton(j, maintenant)]++;
  return n;
}

/** Peut-on encore créer un jeton ? (le serveur refuse aussi au-delà : too_many_tokens) */
export const peutCreer = (items, max, maintenant = Date.now()) => comptesJetons(items, maintenant).active < (Number(max) || 20);

/** Fin affichée d'un jeton actif dans moins de 7 jours (pour prévenir). */
export const finProche = (j, maintenant = Date.now()) => etatJeton(j, maintenant) === 'active' && !!j.expiresAt && Date.parse(j.expiresAt) - maintenant < 7 * 86400_000;

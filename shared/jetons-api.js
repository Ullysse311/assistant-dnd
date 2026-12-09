// Jetons d'API personnels (3.1, lot 7, BK6) : logique pure partagée par le serveur (services/apitokens.js, routeur
// /api/v1) et le client (Réglages → Jetons d'API). Aucune dépendance, ni DOM ni Node.
//
// Portées : ce qu'un jeton a le droit de faire, toujours DANS les droits de son compte (un jeton ne donne jamais plus que
// son compte). `gm` ne rend personne MJ : sans elle, un MJ est lu comme un joueur par le jeton (ni secrets du MJ, ni
// plans, ni gestes du MJ) ; avec elle, le jeton a les droits de MJ du compte, seulement dans ses campagnes de MJ.

/** Préfixe des jetons (reconnaissable par un humain et par les outils de recherche de secrets). */
export const PREFIXE = 'gdg_';
/** Portées, dans l'ordre d'affichage. */
export const PORTEES = Object.freeze(['read', 'entries:write', 'characters:write', 'dice', 'gm']);
/** Portées proposées par défaut à la création. */
export const PORTEES_DEFAUT = Object.freeze(['read']);
/** Durées proposées (jours ; 0 = sans fin). */
export const DUREES = Object.freeze([30, 90, 365, 0]);
/** Durée proposée par défaut. */
export const DUREE_DEFAUT = 90;
/** Jetons actifs au plus par compte. */
export const MAX_JETONS = 20;
/** Longueur maximale du nom d'un jeton. */
export const MAX_NOM = 60;

/** Textes des portées (le client a aussi ses clés `apiv1.scope.*` ; ces textes servent à la documentation générée). */
export const TEXTES_PORTEES = Object.freeze({
  read: { fr: 'Lecture : tout ce que ton compte peut lire (campagnes, entrées, fiches, combat, dés, règles)', en: 'Read: everything your account can read (campaigns, entries, sheets, combat, dice, rules)' },
  'entries:write': { fr: 'Entrées : créer, modifier, publier, commenter et mettre à la corbeille, selon les droits du compte', en: 'Entries: create, edit, publish, comment and trash, within your account rights' },
  'characters:write': { fr: 'Fiches : gestes de jeu sur tes propres personnages (dégâts, sorts, repos…)', en: 'Sheets: game actions on your own characters (damage, spells, rests…)' },
  dice: { fr: 'Dés : lancer des dés enregistrés dans la campagne', en: 'Dice: roll dice recorded in the campaign' },
  gm: { fr: 'MJ : les droits de MJ du compte, seulement dans ses campagnes de MJ (sans elle, un MJ est lu comme un joueur et ne voit pas ses propres secrets de MJ)', en: 'GM: the account’s GM rights, only in its GM campaigns (without it, a GM reads as a player and does not see their own GM secrets)' },
});

/**
 * Portées nettoyées : seulement des portées connues, sans doublon, dans l'ordre de PORTEES ; « read » toujours
 * présente (un jeton sans lecture ne servirait à rien : chaque écriture relit ce qu'elle touche).
 * @param {unknown} v
 * @returns {string[]}
 */
export function nettoyerPortees(v) {
  const voulu = new Set(Array.isArray(v) ? v.map((x) => String(x)) : []);
  voulu.add('read');
  return PORTEES.filter((p) => voulu.has(p));
}

/** Le jeton a-t-il cette portée ? */
export const aPortee = (portees, p) => Array.isArray(portees) && portees.includes(p);

/** Forme d'un jeton : « gdg_ » suivi de 43 caractères base64url (32 octets). */
export const estJetonApi = (s) => typeof s === 'string' && /^gdg_[A-Za-z0-9_-]{43}$/.test(s);

/**
 * État d'un jeton pour l'affichage : `active`, `revoked`, `expired`.
 * @param {{ revokedAt?: string|null, expiresAt?: string|null }} j
 * @param {number} [maintenant] millisecondes
 */
export function etatJeton(j, maintenant = Date.now()) {
  if (j?.revokedAt) return 'revoked';
  if (j?.expiresAt && Date.parse(j.expiresAt) <= maintenant) return 'expired';
  return 'active';
}

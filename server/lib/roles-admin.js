// 3.2 (lot 8, AD4) : rôles délégués de l'administration (table admin_roles, migration 025).
// Un administrateur complet (users.is_admin) confie une partie de l'administration à un autre compte :
//   comptes, campagnes, sauvegardes, surveillance (portées du serveur), ou moderation d'une campagne précise.
// Contrôle côté serveur, sur CHAQUE route de l'administration : `ctx.mw.admin` (lib/auth.js requireAdmin) laisse passer
// l'administrateur complet, puis, pour un compte délégué, cherche la portée de la route dans REGLES_PORTEE (première
// règle qui correspond). Une route qui n'y est pas, ou rattachée à `null`, reste réservée à l'administrateur complet :
// une route d'administration ajoutée plus tard est donc refusée aux délégués tant qu'on ne l'a pas rattachée ici.
// Un délégué autorisé agit, le temps de la requête, avec `isAdmin` vrai et `delegue` posé (portées, campagnes) : les
// services d'administration s'appliquent tels quels, avec les garde-fous ci-dessous (jamais un administrateur ni un
// autre délégué visé, jamais d'invitation « administrateur », modérateur borné à ses campagnes).
import { AppError, forbidden } from './errors.js';

/** Portées du serveur, dans l'ordre d'affichage. */
export const PORTEES = Object.freeze(['comptes', 'campagnes', 'sauvegardes', 'surveillance']);
/** Rôle borné à une campagne. */
export const MODERATION = 'moderation';
export const ROLES_DELEGUES = Object.freeze([...PORTEES, MODERATION]);

/**
 * Portée de chaque route de l'administration (chemin sous /api). `portee: null` : administrateur complet seulement.
 * `moderation` : ce que peut aussi un modérateur de campagne ('cid' : la campagne du chemin doit être la sienne ;
 * 'liste' : liste filtrée par la route ; 'invitations' : vérifié par la route, campagne par campagne).
 * @type {ReadonlyArray<{ motif: RegExp, portee: string|null, methodes?: string[], moderation?: 'cid'|'liste'|'invitations' }>}
 */
export const REGLES_PORTEE = Object.freeze([
  // ---- administrateur complet seulement : rôles, droits d'administration, politiques du serveur, identité, données
  { motif: /^\/admin\/roles(\/|$)/, portee: null },
  { motif: /^\/admin\/users\/[^/]+\/admin$/, portee: null },
  { motif: /^\/admin\/mfa\/policy$/, portee: null },
  { motif: /^\/admin\/api-tokens\/policy$/, portee: null },
  { motif: /^\/admin\/identity(\/|$)/, portee: null },
  { motif: /^\/admin\/privacy(\/|$)/, portee: null },
  // 3.2 (intégration du lot 8) : réglages du serveur de la supervision, mise à jour vue depuis l'appli
  { motif: /^\/admin\/usage\/policy$/, portee: null },
  { motif: /^\/admin\/audit\/retention$/, portee: null },
  { motif: /^\/admin\/limits(\/|$)/, portee: null },
  { motif: /^\/admin\/probe(\/|$)/, portee: null },
  { motif: /^\/admin\/maj(\/|$)/, portee: null },
  // ---- sauvegardes (l'archive contient tout : notes privées comprises)
  { motif: /^\/admin\/backups(\/|$)/, portee: 'sauvegardes' },
  { motif: /^\/admin\/restore(\/|$)/, portee: 'sauvegardes' },
  { motif: /^\/admin\/campaign-imports(\/|$)/, portee: 'sauvegardes' },
  { motif: /^\/admin\/campaigns\/[^/]+\/export$/, portee: 'sauvegardes' },
  // ---- modérateur de campagne (en plus de la portée indiquée)
  { motif: /^\/admin\/campaigns\/([^/]+)\/members\/[^/]+\/(role|remove)$/, portee: 'campagnes', moderation: 'cid' },
  { motif: /^\/admin\/campaigns$/, methodes: ['GET'], portee: 'campagnes', moderation: 'liste' },
  { motif: /^\/admin\/invites(\/|$)/, portee: 'comptes', moderation: 'invitations' },
  // ---- comptes
  { motif: /^\/admin\/users(\/|$)/, portee: 'comptes' },
  { motif: /^\/admin\/mfa(\/|$)/, portee: 'comptes' },
  { motif: /^\/admin\/api-tokens(\/|$)/, portee: 'comptes' },
  { motif: /^\/admin\/accounts(\/|$)/, portee: 'comptes' }, // santé des comptes et gestes groupés (lot 8)
  // ---- campagnes
  { motif: /^\/admin\/campaigns(\/|$)/, portee: 'campagnes' },
  { motif: /^\/admin\/campaign-rights(\/|$)/, portee: 'campagnes' },
  { motif: /^\/admin\/access-requests(\/|$)/, portee: 'campagnes' },
  { motif: /^\/admin\/ai-(usage|prices)(\/|$)/, portee: 'campagnes' },
  { motif: /^\/admin\/announcements(\/|$)/, portee: 'campagnes' },
  // ---- surveillance
  { motif: /^\/admin\/(dashboard|health|errors|alerts|audit|surveillance|metrics|usage)(\/|$)/, portee: 'surveillance' },
  { motif: /^\/admin\/mail\/test$/, portee: 'surveillance' },
]);

/**
 * Règle de la route (méthode, chemin sous /api), ou null (aucune : administrateur complet seulement).
 * @param {string} methode
 * @param {string} chemin
 */
export function regleDe(methode, chemin) {
  const m = String(methode || 'GET').toUpperCase();
  for (const r of REGLES_PORTEE) {
    if (r.methodes && !r.methodes.includes(m)) continue;
    const x = r.motif.exec(chemin);
    if (x) return { ...r, cid: r.moderation === 'cid' ? decodeURIComponent(x[1]) : null };
  }
  return null;
}

/**
 * Rôles délégués d'un compte : `{ portees: string[], campagnes: string[] }` (campagnes modérées), vides s'il n'en a pas.
 * @param {import('./types.js').Ctx} ctx
 * @param {string} userId
 */
export function rolesDe(ctx, userId) {
  const rows = ctx.db.prepare(`SELECT r.role, r.campaign_id AS cid FROM admin_roles r JOIN users u ON u.id = r.user_id
    WHERE r.user_id = ? AND u.disabled = 0 AND u.deleted_at IS NULL`).all(String(userId || ''));
  const portees = PORTEES.filter((p) => rows.some((r) => r.role === p && !r.cid));
  const campagnes = [...new Set(rows.filter((r) => r.role === MODERATION && r.cid).map((r) => r.cid))];
  return { portees, campagnes };
}
/** Le compte a-t-il cette portée (administrateur complet compris) ? */
export function aPortee(ctx, userId, portee) {
  const u = ctx.db.prepare('SELECT is_admin, disabled FROM users WHERE id = ?').get(String(userId || ''));
  if (!u || u.disabled) return false;
  return !!u.is_admin || rolesDe(ctx, userId).portees.includes(portee);
}
/** Le compte modère-t-il cette campagne (ou a-t-il la portée « campagnes ») ? */
export function modere(ctx, userId, campaignId) {
  const r = rolesDe(ctx, userId);
  return r.portees.includes('campagnes') || r.campagnes.includes(String(campaignId || ''));
}
/** Le compte est-il administrateur complet ou délégué (une cible qu'un délégué ne touche jamais) ? */
export function estAdministration(ctx, userId) {
  const u = ctx.db.prepare('SELECT is_admin FROM users WHERE id = ?').get(String(userId || ''));
  if (u?.is_admin) return true;
  return !!ctx.db.prepare('SELECT 1 FROM admin_roles WHERE user_id = ? LIMIT 1').get(String(userId || ''));
}

/** Chemin de la requête sous /api (les routes sont montées sur /api). */
const cheminApi = (req) => String((req.baseUrl || '') + (req.path || '')).replace(/^\/api(?=\/)/, '');

/**
 * Contrôle d'une requête d'administration par un compte qui n'est pas administrateur complet. Renvoie une erreur
 * (refus) ou null ; autorisé : `req.user` devient `{ ...user, isAdmin: true, delegue }` pour la durée de la requête.
 * @param {import('./types.js').Ctx} ctx
 * @param {any} req
 */
export function autoriserDelegue(ctx, req) {
  const roles = rolesDe(ctx, req.user.id);
  if (!roles.portees.length && !roles.campagnes.length) return forbidden('Réservé à l’administrateur.');
  // délégué hors de sa portée : même message, code distinct (le client sait que ce n'est pas un compte ordinaire)
  const refus = new AppError(403, 'admin_scope', 'Réservé à l’administrateur.');
  const chemin = cheminApi(req);
  const r = regleDe(req.method, chemin);
  if (!r || !r.portee) return refus;
  let parModeration = false;
  if (!roles.portees.includes(r.portee)) {
    if (!r.moderation || !roles.campagnes.length) return refus;
    if (r.moderation === 'cid' && !roles.campagnes.includes(r.cid)) return refus;
    parModeration = true;
  }
  // un délégué ne touche jamais un compte d'administration (administrateur complet ou autre délégué) : ni blocage,
  // ni lien de réinitialisation, ni double authentification retirée, ni suppression, ni rôle dans une campagne
  if (req.method !== 'GET') {
    const cible = /^\/admin\/users\/([^/]+)\//.exec(chemin)?.[1] ?? /^\/admin\/campaigns\/[^/]+\/members\/([^/]+)\//.exec(chemin)?.[1];
    if (cible && decodeURIComponent(cible) !== req.user.id && estAdministration(ctx, decodeURIComponent(cible))) {
      return new AppError(403, 'admin_target', 'Un co-administrateur ne modifie pas le compte d’un administrateur.');
    }
  }
  req.user = { ...req.user, isAdmin: true, delegue: { portees: roles.portees, campagnes: roles.campagnes, portee: r.portee, parModeration } };
  return null;
}

/**
 * Pour une route qu'un modérateur peut atteindre : la campagne `campaignId` est-elle dans ce que voit l'acteur ?
 * Administrateur complet ou portée de la route : toujours ; modérateur : seulement ses campagnes.
 * @param {any} user  req.user
 * @param {string|null} campaignId
 */
export function voitCampagne(user, campaignId) {
  if (!user?.delegue?.parModeration) return true;
  return !!campaignId && user.delegue.campagnes.includes(String(campaignId));
}

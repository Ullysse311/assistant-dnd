// Types communs du serveur, pour la vérification de types seulement (npm run typecheck, voir tsconfig.json) :
// des commentaires JSDoc, aucun code. Un service les cite ainsi : @param {import('../lib/types.js').Actor} actor
/**
 * Contexte partagé du serveur (server/app.js, createContext) : configuration, base SQLite, diffusion temps réel, journal.
 * @typedef {{ config: Record<string, any>, db: any, hub: any, log: any, version: string, mw?: Record<string, Function>, [k: string]: any }} Ctx
 */
/**
 * Acteur d'une campagne (server/lib/perms.js, actorFor) : l'utilisateur, la campagne, son rôle ; expGm : expéditions
 * dont il est le MJ invité. Le connecteur et quelques routes en fabriquent d'autres de même forme.
 * @typedef {{ user: any, userId: string, campaignId: string|null, role: string|null, isGm: boolean, expGm?: string[], [k: string]: any }} Actor
 */
export {};

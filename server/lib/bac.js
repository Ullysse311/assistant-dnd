// Campagne d'essai (3.2, lot 10, UX7) : repères communs aux services qui doivent la tenir à l'écart (administration,
// tableau de bord, quotas des MJ autonomes, invitations, cycle de vie). Le service lui-même : services/bacasable.js.
import { AppError } from './errors.js';
import { parseJson } from '../db/index.js';
import { bacDe } from '../../shared/bacasable.js';

/**
 * Condition SQL « pas une campagne d'essai » pour l'alias de table donné.
 * @param {string} [alias]
 */
export const sqlHorsBac = (alias = 'c') => `COALESCE(json_extract(${alias}.settings, '$.bac.owner'), '') = ''`;

/**
 * Réglage « bac » d'une campagne (lu en base), ou null pour une vraie campagne.
 * @param {any} ctx
 * @param {string|null|undefined} cid
 */
export function bacDeCampagne(ctx, cid) {
  if (!cid) return null;
  const r = ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(String(cid));
  return r ? bacDe(parseJson(r.settings)) : null;
}

/**
 * Refus clair d'un geste qui ferait sortir la campagne d'essai de son isolement (invitation, transmission, copie).
 * @param {any} ctx
 * @param {string|null|undefined} cid
 */
export function refuserSiBac(ctx, cid) {
  if (bacDeCampagne(ctx, cid)) throw new AppError(403, 'sandbox_private', 'La campagne d’essai reste privée : ni invitation, ni transmission, ni copie.');
}

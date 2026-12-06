// Campagne archivée (2.6, lot 5, A8) : lecture seule pour tous. Ce module ne dépend que des erreurs : il est lu par
// lib/http.js (routes REST), le connecteur Claude (outils qui écrivent), les notifications et les rappels.
import { AppError } from './errors.js';

/** La campagne est-elle archivée ? (campagne inconnue : non) */
export function isArchived(ctx, campaignId) {
  if (!campaignId) return false;
  return !!ctx.db.prepare('SELECT archived_at FROM campaigns WHERE id = ?').get(String(campaignId))?.archived_at;
}
export const archivedError = () => new AppError(403, 'campaign_archived', 'Campagne archivée : lecture seule. Le MJ ou l’administrateur peut la désarchiver.');
/** Refuse toute écriture dans une campagne archivée. */
export function assertNotArchived(ctx, campaignId) {
  if (isArchived(ctx, campaignId)) throw archivedError();
}

/**
 * Écritures REST encore permises dans une campagne archivée (chemin relatif à /api) : préférences d'affichage du
 * membre, départ d'un membre (lui-même), et les gestes du cycle de vie (désarchiver, transmettre, cloner, exporter,
 * accord pour l'export). Tout le reste (entrées, fiches, dés, combats, fichiers, IA, invitations…) est refusé.
 */
const ARCHIVED_OK = /^\/campaigns\/[^/]+\/(?:prefs|lifecycle\/(?:unarchive|transfer|clone|export|consent))$/;
export function archivedWriteAllowed(req) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  if (ARCHIVED_OK.test(req.path)) return true;
  const leave = /^\/campaigns\/[^/]+\/members\/([^/]+)$/.exec(req.path);
  return !!(leave && req.method === 'DELETE' && leave[1] === req.user?.id);
}

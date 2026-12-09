// Campagne archivée (2.6, lot 5, A8) : lecture seule pour tous. Ce module ne dépend que des erreurs et de la base (requête préparée une fois) : il est lu par
// lib/http.js (routes REST), le connecteur Claude (outils qui écrivent), les notifications et les rappels.
import { AppError } from './errors.js';
import { prep } from '../db/index.js';

/** La campagne est-elle archivée ? (campagne inconnue : non) */
export function isArchived(ctx, campaignId) {
  if (!campaignId) return false;
  return !!prep(ctx.db, 'SELECT archived_at FROM campaigns WHERE id = ?').get(String(campaignId))?.archived_at;
}
export const archivedError = () => new AppError(403, 'campaign_archived', 'Campagne archivée : lecture seule. Le MJ ou l’administrateur peut la désarchiver.');
/** Refuse toute écriture dans une campagne archivée. */
export function assertNotArchived(ctx, campaignId) {
  if (isArchived(ctx, campaignId)) throw archivedError();
}

/**
 * Écritures REST encore permises dans une campagne archivée (chemin relatif à /api) : préférences d'affichage du
 * membre, départ d'un membre (lui-même), les gestes du cycle de vie (désarchiver, transmettre, cloner, exporter,
 * accord pour l'export) et l'envoi d'un élément à la bibliothèque du MJ (3.2, MJ6 : rien n'est écrit dans la campagne). Tout le reste (entrées, fiches, dés, combats, fichiers, IA, invitations…) est refusé.
 */
// 3.2 (lot 10, MJ6) : « Envoyer à ma bibliothèque » copie hors de la campagne, sans rien y écrire
const ARCHIVED_OK = /^\/campaigns\/[^/]+\/(?:prefs|library|lifecycle\/(?:unarchive|transfer|clone|export|consent))$/;
export function archivedWriteAllowed(req) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return true;
  if (ARCHIVED_OK.test(req.path)) return true;
  const leave = /^\/campaigns\/[^/]+\/members\/([^/]+)$/.exec(req.path);
  return !!(leave && req.method === 'DELETE' && leave[1] === req.user?.id);
}

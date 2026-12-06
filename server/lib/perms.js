// Permissions : LA référence pour qui lit et modifie quoi (voir docs/ARCHITECTURE.md)
import { forbidden, notFound } from './errors.js';
import { assertTypeOn } from './modules.js';

export const VISIBILITIES = ['private', 'gm', 'group', 'custom'];
export const ROLES = ['gm', 'player', 'guest'];

/** Rôle de l'utilisateur dans la campagne, ou null s'il n'en est pas membre. */
export function roleIn(ctx, userId, campaignId) {
  const r = ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(campaignId, userId);
  return r ? r.role : null;
}
/** Construit l'acteur (utilisateur + campagne + rôle) ou refuse l'accès. */
export function actorFor(ctx, user, campaignId) {
  const role = roleIn(ctx, user.id, campaignId);
  if (!role) throw notFound('Campagne introuvable.');
  return { user, userId: user.id, campaignId, role, isGm: role === 'gm' };
}

/**
 * Fragment SQL de lecture des entrées pour un acteur. Alias de table : e.
 * Paramètres nommés : @uid, @isgm (0|1). La campagne est filtrée à part.
 */
export function entryReadableSql(alias = 'e') {
  const e = alias;
  return `(${e}.deleted_at IS NULL AND (
    ${e}.owner_id = @uid
    OR ${e}.visibility = 'group'
    OR (${e}.visibility = 'gm' AND @isgm = 1)
    OR (${e}.visibility = 'custom' AND EXISTS (SELECT 1 FROM entry_acl a WHERE a.entry_id = ${e}.id AND a.user_id = @uid))
  ))`;
}
export const sqlParams = (actor) => ({ uid: actor.userId, isgm: actor.isGm ? 1 : 0 });

/** Vérification en JS (même règle que le SQL) — entrée brute de la base. */
export function canReadEntry(ctx, actor, row) {
  if (!row || row.campaign_id !== actor.campaignId) return false;
  if (row.deleted_at) return row.owner_id === actor.userId;
  if (row.owner_id === actor.userId) return true;
  if (row.visibility === 'group') return true;
  if (row.visibility === 'gm') return actor.isGm;
  if (row.visibility === 'custom') return !!ctx.db.prepare('SELECT 1 FROM entry_acl WHERE entry_id = ? AND user_id = ?').get(row.id, actor.userId);
  return false;
}
/** Écriture : auteur ; page commune (group + collab) pour joueurs et MJ ; MJ modère tout ce qui est « group ». Invité : jamais. */
export function canWriteEntry(actor, row) {
  if (!row || row.campaign_id !== actor.campaignId || actor.role === 'guest') return false;
  if (row.deleted_at) return row.owner_id === actor.userId;
  if (row.owner_id === actor.userId) return true;
  if (row.visibility === 'group' && (row.collab || actor.isGm)) return true;
  return false;
}
export function assertReadEntry(ctx, actor, row) {
  if (!canReadEntry(ctx, actor, row)) throw notFound('Élément introuvable.');
  // 2.6 (A14) : entrée d'un module éteint par le MJ (rumeur, expédition…) : ni lue ni écrite tant qu'il reste éteint
  assertTypeOn(ctx, row.campaign_id, row.type);
}
export function assertWriteEntry(ctx, actor, row) {
  assertReadEntry(ctx, actor, row);
  if (!canWriteEntry(actor, row)) throw forbidden('Tu peux lire cet élément, mais pas le modifier.');
}
export function assertCanCreate(actor) { if (actor.role === 'guest') throw forbidden('Un invité ne peut rien créer.'); }

/** Ce qu'un membre voit d'un personnage selon les réglages de partage de son joueur. */
export function characterLevelFor(actor, row) {
  if (row.owner_id === actor.userId) return 'owner';
  if (actor.isGm) return row.share_gm; // full | status
  return row.share_group; // full | status | name
}

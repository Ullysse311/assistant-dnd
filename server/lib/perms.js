// Permissions : LA référence pour qui lit et modifie quoi (voir docs/ARCHITECTURE.md)
import { forbidden, notFound } from './errors.js';
import { assertTypeOn } from './modules.js';
import { parseJson, prep } from '../db/index.js';
import { guestActive, localToday, tzOf } from '../../shared/gmteam.js';
import { isOn } from '../../shared/modules.js';
import { estJoueurs, estOrganisateur, gestePermis } from '../../shared/tenue.js';

export const VISIBILITIES = ['private', 'gm', 'group', 'custom'];
export const ROLES = ['gm', 'player', 'guest'];

/** Rôle de l'utilisateur dans la campagne, ou null s'il n'en est pas membre. */
export function roleIn(ctx, userId, campaignId) {
  const r = prep(ctx.db, 'SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(campaignId, userId);
  return r ? r.role : null;
}
/** Construit l'acteur (utilisateur + campagne + rôle) ou refuse l'accès. */
export function actorFor(ctx, user, campaignId) {
  const role = roleIn(ctx, user.id, campaignId);
  if (!role) throw notFound('Campagne introuvable.');
  const actor = { user, userId: user.id, campaignId, role, isGm: role === 'gm' };
  // 2.6 (M13) : MJ invité le temps d'une sortie (voir guestGmScope) ; isGm reste faux, rien d'autre n'est élargi
  if (role !== 'gm') { const ids = guestGmScope(ctx, user.id, campaignId); if (ids.length) actor.expGm = ids; }
  // 4.0 (table-joueurs) : campagne tenue par les joueurs ; rien n'est élargi ici (isGm reste faux pour tous), les
  // gestes ouverts sont vérifiés un à un par peutCommeMj
  const t = tenueDe(ctx, campaignId);
  if (t) actor.tenue = { joueurs: true, organise: estOrganisateur(t, user.id) };
  return actor;
}
/** Réglages d'une campagne tenue par les joueurs (4.0, table-joueurs), ou null en mode normal. */
export function tenueDe(ctx, campaignId) {
  const s = parseJson(prep(ctx.db, 'SELECT settings FROM campaigns WHERE id = ?').get(campaignId)?.settings);
  return estJoueurs(s) ? s : null;
}
/**
 * 4.0 (table-joueurs) : l'acteur peut-il faire ce geste d'habitude réservé au MJ ? Un MJ de la campagne : oui. Dans une
 * campagne tenue par les joueurs : un membre `player` pour les gestes ouverts à tous, un organisateur pour ceux de
 * l'organisation (liste blanche `GESTES` de shared/tenue.js) ; jamais un invité, l'écran de table ni un MJ invité
 * d'expédition (sa portée reste celle de guestGmScope). Un geste hors de la liste reste au MJ.
 * @param {any} ctx
 * @param {import('./types.js').Actor} actor
 * @param {string} geste
 */
export function peutCommeMj(ctx, actor, geste) {
  if (!actor || actor.display || actor.readOnly) return false;
  if (actor.isGm && actor.role === 'gm') return true;
  if (actor.role !== 'player' || !actor.campaignId) return false;
  // acteur construit par actorFor : la tenue y est déjà ; sinon (acteur fabriqué ailleurs) relue dans la base
  const s = actor.tenue ? { tenue: 'joueurs', organisateurs: actor.tenue.organise ? [actor.userId] : [] } : ctx ? tenueDe(ctx, actor.campaignId) : null;
  return gestePermis(actor, s, actor.userId, geste);
}
/** Comme peutCommeMj, mais refuse (403) avec le message donné. */
export function assertCommeMj(ctx, actor, geste, message = 'Réservé au MJ.') {
  if (!peutCommeMj(ctx, actor, geste)) throw forbidden(message);
}
/**
 * 4.3 (table-joueurs-complete) : comme assertCommeMj, avec le message qui convient au mode de la campagne : celui du
 * service en mode normal (inchangé), « Réservé aux organisateurs de la campagne. » dans une campagne entre joueurs.
 * @param {any} ctx @param {import('./types.js').Actor} actor @param {string} geste @param {string} [message]
 */
export function assertTientTable(ctx, actor, geste, message = 'Réservé au MJ.') {
  if (peutCommeMj(ctx, actor, geste)) return;
  throw forbidden(actor?.tenue?.joueurs ? 'Réservé aux organisateurs de la campagne.' : message);
}
/**
 * 4.3 (table-joueurs-complete) : audience d'un avis temps réel réservé au MJ (hub.publish) étendue aux membres à qui
 * ce geste est ouvert (organisateurs d'une campagne tenue par les joueurs). Réglages lus une fois ; jamais un invité,
 * l'écran de table ni un MJ invité d'expédition (gestePermis).
 * @param {any} ctx @param {string} campaignId @param {string} geste
 * @returns {(a: any) => boolean}
 */
export function audienceCommeMj(ctx, campaignId, geste) {
  const s = ctx?.db ? tenueDe(ctx, campaignId) : null;
  return (a) => !!a && !a.display && (!!a.isGm || (!!s && gestePermis(a, s, a.userId, geste)));
}

/**
 * 2.6 (M13) « MJ de l'expédition X » : identifiants des expéditions dont ce membre (joueur ou invité, jamais MJ de la
 * campagne) est le MJ invité aujourd'hui : data.gm = { userId: lui, guest: true }, dans sa période (fuseau de la
 * campagne), expédition ni annulée ni supprimée (shared/gmteam.js guestActive). Recalculé à chaque requête : une
 * désignation retirée ou une période échue ne laisse rien derrière. Cette portée (actor.expGm) ouvre seulement :
 * - la lecture de l'expédition et des entrées « gm » qui lui sont rattachées (parent_id), ci-dessous ;
 * - l'écriture de l'expédition et de ses propres entrées rattachées (canWriteEntry) ;
 * - les gestes de MJ propres à la sortie, vérifiés un à un par leurs services (gmteam, marches, packing, sessions).
 * Ni les fiches des personnages, ni les autres entrées « gm », ni les réglages, ni l'administration.
 */
export function guestGmScope(ctx, userId, campaignId, now = Date.now()) {
  const rows = prep(ctx.db, `SELECT id, data, deleted_at FROM entries WHERE campaign_id = ? AND type = 'expedition' AND deleted_at IS NULL
    AND json_extract(data, '$.gm.userId') = ? AND json_extract(data, '$.gm.guest') = 1`).all(campaignId, userId);
  if (!rows.length) return [];
  return actives(ctx, campaignId, rows, now);
}
/** Expéditions des lignes `rows` où le MJ invité est actif aujourd'hui (module des expéditions allumé, période, fuseau). */
function actives(ctx, campaignId, rows, now) {
  const settings = parseJson(prep(ctx.db, 'SELECT settings FROM campaigns WHERE id = ?').get(campaignId)?.settings);
  // 2.6 (A14 × M13) : expéditions éteintes par le MJ (modules) : plus de MJ invité, comme plus de sorties
  if (!isOn(settings, 'expeditions')) return [];
  const today = localToday(tzOf(settings), now);
  return rows.filter((r) => guestActive(parseJson(r.data), today, { deleted: !!r.deleted_at })).map((r) => r.id);
}
/**
 * 3.2 : guestGmScope de tous les membres d'une campagne en une requête (audience d'un événement temps réel) :
 * Map userId → identifiants des expéditions dont il est le MJ invité aujourd'hui (absent : aucune). Même règle.
 */
export function guestGmScopes(ctx, campaignId, now = Date.now()) {
  const rows = prep(ctx.db, `SELECT id, data, deleted_at, json_extract(data, '$.gm.userId') AS gm FROM entries WHERE campaign_id = ?
    AND type = 'expedition' AND deleted_at IS NULL AND json_extract(data, '$.gm.guest') = 1`).all(campaignId);
  const out = new Map();
  if (!rows.length) return out;
  const ok = new Set(actives(ctx, campaignId, rows, now));
  for (const r of rows) {
    if (!ok.has(r.id) || r.gm == null) continue;
    const k = String(r.gm);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(r.id);
  }
  return out;
}
/** L'acteur est-il MJ invité de cette expédition, aujourd'hui ? (un MJ de la campagne n'a pas besoin de cette portée) */
export const leadsExpedition = (actor, expeditionId) => !!expeditionId && Array.isArray(actor?.expGm) && actor.expGm.includes(expeditionId);
/** Entrée rattachée à une expédition de la portée de l'acteur : l'expédition elle-même ou une entrée dont elle est le parent. */
export const inGuestScope = (actor, row) => !!row && Array.isArray(actor?.expGm) && actor.expGm.length > 0 && (actor.expGm.includes(row.id) || (!!row.parent_id && actor.expGm.includes(row.parent_id)));

/**
 * Types qui ne se lisent qu'en MJ (de la campagne, ou invité d'une sortie), même par leur auteur : plan de séance (2.9,
 * M10), ambiance sonore et suivant (2.10, revue : un ancien MJ redevenu joueur ne relit plus ses ambiances ni la fiche
 * brute des suivants ; les joueurs voient les suivants par services/followers.js, selon le réglage du MJ).
 */
export const GM_ONLY_TYPES = Object.freeze(['plan', 'ambiance', 'follower']);

/**
 * Fragment SQL de lecture des entrées pour un acteur. Alias de table : e.
 * Paramètres nommés : @uid, @isgm (0|1), @expgm (liste JSON des expéditions du MJ invité, '[]' sinon : 2.6, M13).
 * La campagne est filtrée à part. Toujours passer sqlParams(actor).
 */
export function entryReadableSql(alias = 'e') {
  const e = alias;
  return `(${e}.deleted_at IS NULL AND (${e}.type NOT IN (${GM_ONLY_TYPES.map((t) => `'${t}'`).join(', ')}) OR @isgm = 1 OR @expgm <> '[]') AND (
    ${e}.owner_id = @uid
    OR ${e}.visibility = 'group'
    OR (${e}.visibility = 'gm' AND @isgm = 1)
    OR (${e}.visibility = 'gm' AND @expgm <> '[]' AND (${e}.id IN (SELECT value FROM json_each(@expgm)) OR ${e}.parent_id IN (SELECT value FROM json_each(@expgm))))
    OR (${e}.visibility = 'custom' AND EXISTS (SELECT 1 FROM entry_acl a WHERE a.entry_id = ${e}.id AND a.user_id = @uid))
  ))`;
}
export const sqlParams = (actor) => ({ uid: actor.userId, isgm: actor.isGm ? 1 : 0, expgm: JSON.stringify(Array.isArray(actor.expGm) ? actor.expGm : []) });

/** Vérification en JS (même règle que le SQL) — entrée brute de la base. */
export function canReadEntry(ctx, actor, row) {
  if (!row || row.campaign_id !== actor.campaignId) return false;
  // 2.9 (M10) : un plan de séance (et, depuis la 2.10, une ambiance ou un suivant) ne se lit qu'en MJ (de la campagne,
  // ou invité d'une sortie) : un ancien MJ redevenu joueur ne relit plus le sien ; détail des droits dans leurs services
  if (GM_ONLY_TYPES.includes(row.type) && !actor.isGm && !(Array.isArray(actor.expGm) && actor.expGm.length)) return false;
  if (row.deleted_at) return row.owner_id === actor.userId;
  if (row.owner_id === actor.userId) return true;
  if (row.visibility === 'group') return true;
  if (row.visibility === 'gm') return !!actor.isGm || inGuestScope(actor, row); // 2.6 (M13) : MJ invité de la sortie
  if (row.visibility === 'custom') return !!ctx.db.prepare('SELECT 1 FROM entry_acl WHERE entry_id = ? AND user_id = ?').get(row.id, actor.userId);
  return false;
}
/**
 * Écriture : auteur ; page commune (group + collab) pour joueurs et MJ ; MJ modère tout ce qui est « group ». Invité :
 * jamais, sauf dans la portée d'un MJ invité (2.6, M13) : il modifie l'expédition qu'il mène (comme un MJ la modère ;
 * ses clés réservées restent gardées par services/entries.js) et ses propres entrées qui lui sont rattachées.
 */
export function canWriteEntry(actor, row) {
  if (!row || row.campaign_id !== actor.campaignId) return false;
  if (!row.deleted_at && row.type === 'expedition' && leadsExpedition(actor, row.id)) return true;
  if (!row.deleted_at && row.owner_id === actor.userId && inGuestScope(actor, row)) return true;
  if (actor.role === 'guest') return false;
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

// Personnages prétirés (3.2, lot 9, JO8) : le MJ prépare des personnages prêts à jouer (création existante), les marque
// « prétiré » ; un joueur ponctuel ou un invité en prend un d'un geste pour la session ; à la fin, le MJ le reprend (ou
// le joueur le rend), ou le MJ le donne pour de bon à un joueur. Le journal de la fiche garde qui l'a joué.
//
// Aucune migration : l'état du prétiré est la clé protégée `sheet.pretire` de la fiche (comme `vitrine`, elle ne
// s'écrit que par ce service : services/characters.js la garde à chaque écriture du joueur, à l'annulation et au retour
// dans la frise) :
//   { gm: compte du MJ qui l'a préparé, pitch: phrase d'accroche, at: date de préparation,
//     since?: date de la prise (= date de son événement au journal), sessionId?: session en cours à la prise,
//     played: [{ userId, name, from, to }] (les 30 dernières prises, la plus récente en dernier) }
// Libre : `owner_id` = le MJ ; pris : `owner_id` = qui l'a pris. Ce transfert donne au joueur (ou à l'invité) les gestes
// ordinaires de sa fiche (actions, dés, connecteur), et RIEN d'autre : son rôle dans la campagne ne change pas (un invité
// reste invité : il n'écrit toujours ni entrée, ni vote, ni sondage).
// Droits (vérifiés ici, jamais seulement dans l'interface) :
//   - marquer, démarquer, modifier l'accroche : le MJ propriétaire du personnage, libre ;
//   - prendre : un joueur ou un invité, s'il n'en tient pas déjà un ; un seul preneur (contrôle de version) ;
//   - reprendre : un MJ de la campagne, ou celui qui le tient (« Rendre ») ; `reset` remet la fiche telle qu'à la prise ;
//   - donner pour de bon : un MJ, à celui qui le tient s'il est joueur ou MJ (jamais à un invité).
// Lecture : libre, un prétiré n'est montré qu'en résumé (nom, espèce, classes, niveau, portrait, accroche) à qui n'est
// pas MJ ; celui qui le tient voit sa fiche entière ; un invité ne voit en entier que le prétiré qu'il a pris.
import { AppError, forbidden, notFound } from '../lib/errors.js';
import { str } from '../lib/validate.js';
import { parseJson, toJson } from '../db/index.js';
import { now } from '../lib/ids.js';
import * as journal from './journal-fiche.js';
import { project, publishCharacter, rulesSync } from './characters.js';
import { notifyMembers } from './notifications.js';
import { PRETIRE, pretireOf, isFree as libre } from '../../shared/pretires.js';

export { PRETIRE, pretireOf };
/** Le prétiré est-il libre (rendu à son MJ) ? */
const isFree = (row, p) => libre(row.owner_id, p);

const rowOf = (ctx, id) => ctx.db.prepare('SELECT c.*, u.display_name AS owner_name FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ?').get(String(id || ''));
const nameOf = (ctx, id) => ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(id)?.display_name || '?';
const roleOf = (ctx, campaignId, userId) => ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(campaignId, userId)?.role || null;
/** Session en cours de la campagne (la plus récente), ou null. */
const liveSessionId = (ctx, campaignId) => ctx.db.prepare("SELECT id FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL AND data_status = 'live' ORDER BY created_at DESC LIMIT 1").get(campaignId)?.id || null;

function mustFind(ctx, actor, id) {
  const row = rowOf(ctx, id);
  if (!row || row.campaign_id !== actor.campaignId) throw notFound('Personnage introuvable.');
  return row;
}
function mustPregen(row) {
  const p = pretireOf(parseJson(row.sheet));
  if (!p) throw new AppError(409, 'not_pregen', 'Ce personnage n’est pas un prétiré.');
  return p;
}

/**
 * Écrit le propriétaire et la fiche d'un prétiré en une fois, si la fiche n'a pas changé depuis la lecture (deux
 * preneurs en même temps : un seul gagne), puis note le geste au journal de la fiche et prévient la table.
 */
/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {{ userId: string | null }} actor (null : le serveur, départ d'un membre)
 * @param {any} row
 * @param {string} ownerId
 * @param {any} sheet
 * @param {{ kind: string, i18n: any, lang: string, at?: string }} geste
 */
function write(ctx, actor, row, ownerId, sheet, { kind, i18n, lang, at }) {
  const t = at || now();
  const text = toJson(sheet);
  const r = ctx.db.prepare('UPDATE characters SET owner_id = ?, sheet = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?').run(ownerId, text, t, row.id, row.version);
  if (!r.changes) throw new AppError(409, 'pregen_changed', 'Ce prétiré vient de changer (quelqu’un l’a pris ?) : recharge la liste.');
  const ev = journal.noterFiche(ctx, { campaignId: row.campaign_id, characterId: row.id, actorId: actor.userId, kind, label: i18n[lang].q, detail: i18n[lang].d || null, i18n, avantTexte: row.sheet, apres: sheet, apresTexte: text, at: t, toujours: true, jalon: true });
  return { at: t, event: ev };
}
/** Personnage actif d'un membre (préférence de campagne) posé ou retiré. */
function setActive(ctx, campaignId, userId, id, on) {
  const m = ctx.db.prepare('SELECT prefs FROM memberships WHERE campaign_id = ? AND user_id = ?').get(campaignId, userId);
  if (!m) return;
  const prefs = parseJson(m.prefs);
  if (on) prefs.activeCharacter = id;
  else if (prefs.activeCharacter === id) delete prefs.activeCharacter;
  else return;
  ctx.db.prepare('UPDATE memberships SET prefs = ? WHERE campaign_id = ? AND user_id = ?').run(toJson(prefs), campaignId, userId);
}
const langOf = (actor) => (actor.user?.lang === 'en' ? 'en' : 'fr');
/**
 * Noms anglais et français des classes et de l'espèce (le client les montre avec term()) ; repli sur l'identifiant.
 * @param {any} v personnage projeté
 */
function labelsOf(v) {
  const R = rulesSync();
  const nom = (/** @type {any} */ d, /** @type {string} */ id) => (d?.en ? { en: d.en, fr: d.fr || d.en } : { en: id, fr: id });
  const classes = (Array.isArray(v.classes) ? v.classes : []).map((/** @type {any} */ x) => ({ ...nom(R?.getClass?.(x.id), String(x.id || '')), level: x.level || null }));
  const sp = typeof v.species === 'string' ? v.species : v.species?.id || v.species?.name || '';
  return { classes, species: sp ? nom(R?.getSpecies?.(sp), sp) : null };
}

/**
 * Prétirés de la campagne vus par l'acteur : { available (libres, en résumé), mine (ceux qu'il tient), held (MJ : ceux
 * que d'autres tiennent, avec le nom de qui les joue) }.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 */
export function list(ctx, actor) {
  const rows = ctx.db.prepare("SELECT c.*, u.display_name AS owner_name FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.campaign_id = ? AND json_extract(c.sheet, '$.pretire.gm') IS NOT NULL ORDER BY c.name COLLATE NOCASE").all(actor.campaignId);
  const out = { available: [], mine: [], held: [] };
  for (const row of rows) {
    const p = pretireOf(parseJson(row.sheet));
    if (!p) continue;
    const v = project(actor, row);
    v.labels = labelsOf(v);
    if (isFree(row, p)) out.available.push(v);
    else if (row.owner_id === actor.userId) out.mine.push(v);
    else if (actor.isGm) out.held.push(v);
  }
  return { ...out, canTake: actor.role !== 'gm' && !out.mine.length, isGm: !!actor.isGm };
}

/**
 * Marque (ou démarque) un personnage du MJ comme prétiré ; `pitch` : phrase d'accroche montrée à qui choisit.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ on?: boolean, pitch?: string }} body
 */
export function mark(ctx, actor, id, body = {}) {
  if (!actor.isGm) throw forbidden('Seul le MJ prépare des prétirés.');
  const row = mustFind(ctx, actor, id);
  const sheet = parseJson(row.sheet);
  const p = pretireOf(sheet);
  if (p ? p.gm !== actor.userId : row.owner_id !== actor.userId) throw forbidden('Seul le MJ qui a préparé ce personnage le marque prétiré.');
  if (p && !isFree(row, p)) throw new AppError(409, 'pregen_held', `${row.owner_name || '?'} joue ce prétiré : reprends-le d’abord.`);
  const on = body.on !== false;
  const lang = langOf(actor);
  if (!on) {
    if (!p) return project(actor, row);
    delete sheet.pretire;
    write(ctx, actor, row, row.owner_id, sheet, { kind: 'pregen', lang, i18n: { fr: { q: 'N’est plus un prétiré' }, en: { q: 'No longer a pre-generated character' } } });
  } else {
    const pitch = body.pitch !== undefined ? str(body.pitch || '', { name: 'accroche', max: PRETIRE.pitch }).replace(/\s+/g, ' ').trim() : (p?.pitch || '');
    sheet.pretire = { ...(p || {}), gm: actor.userId, pitch, at: p?.at || now(), played: Array.isArray(p?.played) ? p.played : [] };
    write(ctx, actor, row, row.owner_id, sheet, p
      ? { kind: 'pregen', lang, i18n: { fr: { q: 'Accroche du prétiré modifiée' }, en: { q: 'Pre-generated character hook edited' } } }
      : { kind: 'pregen', lang, i18n: { fr: { q: 'Marqué prétiré par le MJ' }, en: { q: 'Marked pre-generated by the GM' } } });
  }
  publishCharacter(ctx, actor.campaignId, row.id, 'updated');
  return project(actor, rowOf(ctx, row.id));
}

/**
 * Prend un prétiré libre pour la session (joueur ou invité ; un seul à la fois) : il devient son personnage actif.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 */
export function take(ctx, actor, id) {
  if (actor.role === 'gm') throw forbidden('Le MJ ne prend pas de prétiré : il les prépare.');
  if (actor.display || actor.readOnly) throw forbidden('Lecture seule.');
  const row = mustFind(ctx, actor, id);
  const p = mustPregen(row);
  if (!isFree(row, p)) throw new AppError(409, 'pregen_taken', 'Ce prétiré est déjà pris.');
  const mine = ctx.db.prepare("SELECT id FROM characters WHERE campaign_id = ? AND owner_id = ? AND json_extract(sheet, '$.pretire.gm') IS NOT NULL").get(actor.campaignId, actor.userId);
  if (mine) throw new AppError(409, 'pregen_one', 'Tu joues déjà un prétiré : rends-le avant d’en prendre un autre.', { characterId: mine.id });
  const sheet = parseJson(row.sheet);
  const who = nameOf(ctx, actor.userId);
  const t = now();
  const played = [...(Array.isArray(p.played) ? p.played : []), { userId: actor.userId, name: who, from: t, to: null }].slice(-PRETIRE.played);
  sheet.pretire = { ...p, since: t, sessionId: liveSessionId(ctx, actor.campaignId), played };
  const guest = actor.role === 'guest';
  const i18n = { fr: { q: `Pris par ${who}`, d: guest ? 'invité, pour la session' : 'pour la session' }, en: { q: `Taken by ${who}`, d: guest ? 'guest, for the session' : 'for the session' } };
  write(ctx, actor, row, actor.userId, sheet, { kind: 'pregen', lang: langOf(actor), i18n, at: t });
  setActive(ctx, actor.campaignId, actor.userId, row.id, true);
  notifyMembers(ctx, actor.campaignId, 'pregen', { action: 'taken', name: row.name, by: who, characterId: row.id }, { filter: (m) => m.role === 'gm' && m.user_id !== actor.userId });
  publishCharacter(ctx, actor.campaignId, row.id, 'updated');
  return project(actor, rowOf(ctx, row.id));
}

/**
 * Reprend un prétiré (un MJ, ou celui qui le tient : « Rendre ») ; reset (MJ) : la fiche revient telle qu'elle était à la
 * prise (points de vie, emplacements, objets), en un geste noté au journal.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ reset?: boolean }} body
 */
export function release(ctx, actor, id, body = {}) {
  const row = mustFind(ctx, actor, id);
  const p = mustPregen(row);
  if (isFree(row, p)) throw new AppError(409, 'pregen_free', 'Ce prétiré est déjà libre.');
  const holder = row.owner_id;
  if (!actor.isGm && actor.userId !== holder) throw forbidden('Seuls le MJ et celui qui le joue rendent ce prétiré.');
  let sheet = parseJson(row.sheet);
  let reset = false;
  // l'événement de la prise (même instant que `since`, même auteur) : « Reprendre et remettre à neuf » revient à l'état
  // d'après lui, c'est-à-dire la fiche telle que le MJ l'avait préparée
  const takenEvent = p.since ? ctx.db.prepare("SELECT id FROM journal_events WHERE character_id = ? AND kind = 'pregen' AND created_at = ? AND actor_id = ? ORDER BY id DESC LIMIT 1").get(row.id, p.since, holder)?.id : null;
  if (body.reset && actor.isGm && takenEvent) {
    const st = journal.etatApres(ctx, row.id, takenEvent);
    if (st && !st.approx && st.sheet) { sheet = { ...st.sheet }; reset = true; }
  }
  const who = nameOf(ctx, holder);
  const played = (Array.isArray(p.played) ? p.played : []).map((x, i, a) => (i === a.length - 1 && x.userId === holder && !x.to ? { ...x, to: now() } : x));
  sheet.pretire = { gm: p.gm, pitch: p.pitch || '', at: p.at, played };
  if (sheet.rules === undefined && parseJson(row.sheet).rules) { const cur = parseJson(row.sheet); sheet.rules = cur.rules; sheet.ruleset = cur.ruleset; }
  const by = actor.userId === holder ? 'self' : 'gm';
  const i18n = by === 'self'
    ? { fr: { q: `Rendu par ${who}`, d: reset ? 'fiche remise à neuf' : '' }, en: { q: `Handed back by ${who}`, d: reset ? 'sheet reset' : '' } }
    : { fr: { q: `Repris par le MJ (joué par ${who})`, d: reset ? 'fiche remise à neuf' : '' }, en: { q: `Taken back by the GM (played by ${who})`, d: reset ? 'sheet reset' : '' } };
  write(ctx, actor, row, p.gm, sheet, { kind: 'pregen', lang: langOf(actor), i18n });
  setActive(ctx, actor.campaignId, holder, row.id, false);
  if (by === 'self') notifyMembers(ctx, actor.campaignId, 'pregen', { action: 'returned', name: row.name, by: who, characterId: row.id }, { filter: (m) => m.role === 'gm' });
  publishCharacter(ctx, actor.campaignId, row.id, 'updated');
  return project(actor, rowOf(ctx, row.id));
}

/**
 * Donne pour de bon un prétiré à celui qui le tient (MJ seulement ; jamais à un invité) : il devient un personnage
 * ordinaire de ce joueur, son passé de prétiré reste au journal.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 */
export function give(ctx, actor, id) {
  if (!actor.isGm) throw forbidden('Seul le MJ donne un prétiré pour de bon.');
  const row = mustFind(ctx, actor, id);
  const p = mustPregen(row);
  if (isFree(row, p)) throw new AppError(409, 'pregen_free', 'Personne ne joue ce prétiré : il faut qu’un joueur le prenne avant de le lui donner.');
  if (roleOf(ctx, row.campaign_id, row.owner_id) === 'guest') throw new AppError(409, 'pregen_guest', 'Un invité ne garde pas de personnage : fais-en d’abord un joueur (Réglages → Membres), ou reprends le prétiré.');
  const sheet = parseJson(row.sheet);
  delete sheet.pretire;
  const who = nameOf(ctx, row.owner_id);
  write(ctx, actor, row, row.owner_id, sheet, { kind: 'pregen', lang: langOf(actor), i18n: { fr: { q: `Donné pour de bon à ${who}` }, en: { q: `Given for good to ${who}` } } });
  publishCharacter(ctx, actor.campaignId, row.id, 'updated');
  return project(actor, rowOf(ctx, row.id));
}

/**
 * Un membre quitte la campagne (ou en est retiré) : les prétirés qu'il tenait reviennent à leur MJ (services/campaigns.js
 * removeMember). Sans acteur : geste noté sans auteur au journal.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} campaignId
 * @param {string} userId
 */
export function onMemberGone(ctx, campaignId, userId) {
  const rows = ctx.db.prepare("SELECT c.*, u.display_name AS owner_name FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.campaign_id = ? AND c.owner_id = ? AND json_extract(c.sheet, '$.pretire.gm') IS NOT NULL").all(campaignId, userId);
  for (const row of rows) {
    const p = pretireOf(parseJson(row.sheet));
    if (!p || isFree(row, p)) continue;
    const sheet = parseJson(row.sheet);
    const played = (Array.isArray(p.played) ? p.played : []).map((x, i, a) => (i === a.length - 1 && !x.to ? { ...x, to: now() } : x));
    sheet.pretire = { gm: p.gm, pitch: p.pitch || '', at: p.at, played };
    const who = row.owner_name || '?';
    try {
      write(ctx, { userId: null }, row, p.gm, sheet, { kind: 'pregen', lang: 'fr', i18n: { fr: { q: `Revenu au MJ (${who} a quitté la campagne)` }, en: { q: `Back to the GM (${who} left the campaign)` } } });
      publishCharacter(ctx, campaignId, row.id, 'updated');
    } catch (e) { ctx.log?.warn?.('prétiré', e?.message); }
  }
}

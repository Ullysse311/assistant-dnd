// Bureau des scribes (4.3, migration 032) : la file des travaux d'écriture de la table.
//
// Un membre demande un travail sur une page COMMUNE (visibilité « groupe ») ; le Claude d'un membre le prend par le
// connecteur MCP (avec SON abonnement : le serveur n'appelle aucune IA), lit le contexte que ce service lui donne et rend
// une proposition ; un membre qui peut modifier la page l'accepte d'un geste, différences à l'appui, ou la refuse.
// Rien ne change dans la campagne avant « Accepter » : la proposition reste dans la file (scribe_jobs.proposal).
//
// - Genres : liste fermée (GENRES), sans consigne libre : un membre ne peut pas donner d'ordre au Claude d'un autre. La
//   consigne de chaque genre est écrite par le Grimoire (connecteur : server/mcp/scribes.js), jamais par le demandeur.
//     recap      résumé de session, à partir des notes publiées au groupe de la session (comme le mode `recap` de
//                services/ai.js), écrit dans la langue des contenus de la campagne ; accepté : texte de la session ;
//     translate  traduction d'une page du wiki dans l'autre langue que son original (data.trad, 4.2) ; acceptée :
//                champ `trad` de services/entries.js update (l'original n'est pas touché).
// - Un travail pour le groupe ne lit que ce que voit le groupe : la page visée est « groupe » (ni privée, ni « MJ », ni
//   « personnalisée », ni réservée au MJ), et le contexte ne garde que les notes publiées au groupe, même quand c'est le
//   MJ qui prend le travail. Le texte des membres y reste une donnée (balisé par le connecteur).
// - Droits : lire la file = pouvoir lire la page ; demander, prendre = membre qui écrit (joueur ou MJ, pas un invité) ;
//   rendre = celui qui a pris ; accepter = qui peut modifier la page (droits de services/entries.js : il écrit comme si
//   c'était lui) ; refuser = le demandeur ou qui peut modifier la page.
// - Un travail pris et non rendu depuis 24 h redevient libre ; les travaux finis sont oubliés après 180 jours.
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { str, oneOf } from '../lib/validate.js';
import { newId, now, clock } from '../lib/ids.js';
import { parseJson } from '../db/index.js';
import { canReadEntry, canWriteEntry, GM_ONLY_TYPES } from '../lib/perms.js';
import { campaignOffTypes } from '../lib/modules.js';
import * as entries from './entries.js';

/** Genres de travaux (liste fermée). */
export const GENRES = Object.freeze(['recap', 'translate']);
/** États d'un travail, dans l'ordre de sa vie. */
export const STATUTS = Object.freeze(['pending', 'taken', 'proposed', 'accepted', 'refused']);
const OUVERTS = ['pending', 'taken', 'proposed'];
/** Pages du wiki qu'on peut faire traduire. */
export const TYPES_TRADUISIBLES = Object.freeze(['note', 'npc', 'place', 'faction', 'item', 'quest', 'clue', 'creature', 'session', 'rumor', 'handout', 'theory', 'expedition']);
export const LIMITES = Object.freeze({ ouverts: 40, heuresPris: 24, joursGardes: 180, notes: 300, extrait: 800, titre: 200, texte: 200000, cibles: 30 });

const autre = (l) => (l === 'en' ? 'fr' : 'en');
const langueContenu = (ctx, cid) => (parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings)?.lang === 'en' ? 'en' : 'fr');
const nom = (ctx, uid) => (uid ? ctx.db.prepare('SELECT display_name, username FROM users WHERE id = ?').get(uid) : null);
const nomDe = (ctx, uid) => { const u = nom(ctx, uid); return u ? u.display_name || u.username || '?' : null; };
const ecrit = (actor) => actor.role === 'player' || actor.role === 'gm';
/** Le type d'entrée est-il allumé (module) dans la campagne ? */
const isTypeOn = (ctx, cid, type) => !campaignOffTypes(ctx, cid).has(type);
const limitePris = () => new Date(clock() - LIMITES.heuresPris * 3600e3).toISOString();

/** La page est-elle lisible par tout le groupe (et seulement ce que voit le groupe) ? */
function pourLeGroupe(ctx, row) {
  return !!row && !row.deleted_at && row.visibility === 'group' && !GM_ONLY_TYPES.includes(row.type) && isTypeOn(ctx, row.campaign_id, row.type);
}
/** Genre possible pour cette page ? */
function genrePossible(kind, row) {
  if (kind === 'recap') return row.type === 'session';
  return TYPES_TRADUISIBLES.includes(row.type);
}
const pageDe = (ctx, id) => ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
function travailDe(ctx, actor, id) {
  const j = ctx.db.prepare('SELECT * FROM scribe_jobs WHERE id = ? AND campaign_id = ?').get(String(id || ''), actor.campaignId);
  const page = j ? pageDe(ctx, j.entry_id) : null;
  if (!j || !page || page.deleted_at || !canReadEntry(ctx, actor, page)) throw notFound('Travail introuvable.');
  return { j, page };
}

/** Ligne de la file telle que la lit `actor` (sans le texte de la proposition). */
function vue(ctx, actor, j, page) {
  const expire = j.status === 'taken' && j.taken_at < limitePris();
  const status = expire ? 'pending' : j.status;
  const ouvert = OUVERTS.includes(status);
  const peutEcrire = ecrit(actor) && canWriteEntry(actor, page);
  return {
    id: j.id, kind: j.kind, lang: j.lang, status,
    entryId: page.id, entryType: page.type, entryTitle: page.title, entryVersion: page.version,
    requestedBy: j.requested_by, requestedByName: nomDe(ctx, j.requested_by), mine: j.requested_by === actor.userId,
    takenBy: expire ? null : j.taken_by, takenByName: expire ? null : nomDe(ctx, j.taken_by), takenAt: expire ? null : j.taken_at,
    proposedAt: j.proposed_at, decidedBy: j.decided_by, decidedByName: nomDe(ctx, j.decided_by), decidedAt: j.decided_at,
    createdAt: j.created_at, updatedAt: j.updated_at,
    // la page a changé depuis que le travail a été pris : la proposition est à relire de près
    stale: status === 'proposed' && j.base_version != null && j.base_version !== page.version,
    canTake: ecrit(actor) && (status === 'pending' || (status === 'taken' && j.taken_by === actor.userId)),
    canAccept: status === 'proposed' && peutEcrire,
    canRefuse: ouvert && (j.requested_by === actor.userId || peutEcrire),
  };
}

/** Avis temps réel (genre `scribe`) aux membres qui lisent la page : la file se relit. */
function avis(ctx, j, page, action) {
  ctx.hub?.publish(j.campaign_id, { kind: 'scribe', id: j.id, action }, (a) => !a.display && canReadEntry(ctx, a, page));
}
function oublierAnciens(ctx, cid) {
  ctx.db.prepare("DELETE FROM scribe_jobs WHERE campaign_id = ? AND status IN ('accepted', 'refused') AND updated_at < ?")
    .run(cid, new Date(clock() - LIMITES.joursGardes * 864e5).toISOString());
}

/**
 * La file de la campagne : travaux ouverts d'abord (les plus anciens en tête), puis les 30 derniers finis.
 * @param {any} ctx @param {import('../lib/types.js').Actor} actor
 */
export function lister(ctx, actor) {
  const rows = ctx.db.prepare(`SELECT j.* FROM scribe_jobs j JOIN entries e ON e.id = j.entry_id
    WHERE j.campaign_id = ? AND e.deleted_at IS NULL ORDER BY j.created_at ASC LIMIT 500`).all(actor.campaignId);
  const items = [];
  for (const j of rows) {
    const page = pageDe(ctx, j.entry_id);
    if (!canReadEntry(ctx, actor, page) || !isTypeOn(ctx, actor.campaignId, page.type)) continue;
    items.push(vue(ctx, actor, j, page));
  }
  const open = items.filter((x) => OUVERTS.includes(x.status));
  const done = items.filter((x) => !OUVERTS.includes(x.status)).sort((a, b) => String(b.decidedAt || b.updatedAt).localeCompare(String(a.decidedAt || a.updatedAt))).slice(0, 30);
  return { items: [...open, ...done], open: open.length, canRequest: ecrit(actor) };
}

/**
 * Un travail en détail, pour le relire : la proposition et le texte qu'elle remplacerait (avant / après).
 * recap : texte actuel de la session → proposition ; translate : traduction actuelle (même langue) → proposition, et
 * l'original pour mémoire.
 */
export function voir(ctx, actor, id) {
  const { j, page } = travailDe(ctx, actor, id);
  const out = vue(ctx, actor, j, page);
  const p = parseJson(j.proposal) || null;
  const e = entries.get(ctx, actor, page.id, { withContext: false });
  out.proposal = p ? { title: typeof p.title === 'string' ? p.title : null, body: String(p.body ?? '') } : null;
  if (j.kind === 'recap') out.current = { title: null, body: String(e.body ?? '') };
  else {
    const t = e.trad && e.trad.lang === j.lang ? e.trad : null;
    out.current = { title: t ? t.title : '', body: t ? String(t.body ?? '') : '' };
    out.original = { lang: e.lang || autre(j.lang), title: e.title, body: String(e.body ?? '') };
  }
  return out;
}

/**
 * Pages qu'on peut viser pour un genre : sessions ou pages communes du wiki (recherche facultative dans le titre).
 * @param {any} ctx @param {import('../lib/types.js').Actor} actor @param {{ kind?: any, q?: any }} [opts]
 */
export function cibles(ctx, actor, { kind, q } = {}) {
  const k = oneOf(kind, GENRES, { name: 'genre' });
  const types = k === 'recap' ? ['session'] : TYPES_TRADUISIBLES;
  const items = entries.list(ctx, actor, { type: types.join(','), visibility: 'group', q: q ? str(q, { max: 80, name: 'recherche' }) : undefined, limit: 100, full: false }).items;
  const ouverts = new Set(ctx.db.prepare(`SELECT entry_id || ':' || kind AS k FROM scribe_jobs WHERE campaign_id = ? AND status IN ('pending', 'taken', 'proposed')`).all(actor.campaignId).map((r) => r.k));
  const out = [];
  for (const e of items) {
    const row = pageDe(ctx, e.id);
    if (!pourLeGroupe(ctx, row) || !genrePossible(k, row)) continue;
    if (k === 'recap' && !['live', 'ended'].includes(e.data?.status)) continue;
    const lang = k === 'recap' ? langueContenu(ctx, actor.campaignId) : autre(entries.langueOriginale(ctx, row, parseJson(row.data)));
    out.push({ id: e.id, type: e.type, title: e.title, lang, hasTrad: !!(e.trad && e.trad.lang === lang), queued: ouverts.has(`${e.id}:${k}`), updatedAt: e.updatedAt });
    if (out.length >= LIMITES.cibles) break;
  }
  return { kind: k, items: out };
}

/**
 * Demande un travail : { kind, entryId }. La langue est fixée par le Grimoire (pas de consigne libre) : langue des contenus
 * de la campagne pour un résumé, l'autre langue que l'original pour une traduction.
 */
export function demander(ctx, actor, body = {}) {
  if (!ecrit(actor)) throw forbidden('Un invité ne demande pas de travail d’écriture.');
  const kind = oneOf(body.kind, GENRES, { name: 'genre' });
  const page = pageDe(ctx, body.entryId);
  if (!page || !canReadEntry(ctx, actor, page)) throw notFound('Élément introuvable.');
  if (!pourLeGroupe(ctx, page)) throw bad('Seule une page publiée au groupe va dans la file : le Claude d’un autre membre ne lit que ce que voit le groupe.', 'scribe_not_group');
  if (!genrePossible(kind, page)) throw bad(kind === 'recap' ? 'Un résumé de session se demande pour une session.' : 'Cette page ne se traduit pas par la file des travaux.', 'scribe_bad_target');
  if (kind === 'recap' && !['live', 'ended'].includes(parseJson(page.data)?.status)) throw bad('Cette session n’a pas encore commencé : rien à résumer.', 'scribe_bad_target');
  const lang = kind === 'recap' ? langueContenu(ctx, actor.campaignId) : autre(entries.langueOriginale(ctx, page, parseJson(page.data)));
  const n = ctx.db.prepare("SELECT COUNT(*) n FROM scribe_jobs WHERE campaign_id = ? AND status IN ('pending', 'taken', 'proposed')").get(actor.campaignId).n;
  if (n >= LIMITES.ouverts) throw conflict(`La file garde ${LIMITES.ouverts} travaux ouverts au plus : attends qu’ils soient faits.`);
  const id = newId(), t = now();
  try {
    ctx.db.prepare('INSERT INTO scribe_jobs (id, campaign_id, entry_id, kind, lang, status, requested_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, \'pending\', ?, ?, ?)')
      .run(id, actor.campaignId, page.id, kind, lang, actor.userId, t, t);
  } catch (e) {
    if (/UNIQUE/.test(String(/** @type {any} */ (e)?.message))) throw conflict('Ce travail est déjà dans la file.');
    throw e;
  }
  oublierAnciens(ctx, actor.campaignId);
  const j = ctx.db.prepare('SELECT * FROM scribe_jobs WHERE id = ?').get(id);
  avis(ctx, j, page, 'created');
  return vue(ctx, actor, j, page);
}

/**
 * Contexte d'un travail, ce que voit le GROUPE seulement (jamais une note privée, « MJ » ou personnalisée, même pour
 * le MJ qui prend le travail). Données brutes : le connecteur les met en forme et balise le texte des membres.
 * @returns {Record<string, any>} recap : { session, notes } ; translate : { original, existing }
 */
export function contexte(ctx, actor, j, page) {
  const e = entries.get(ctx, actor, page.id, { withContext: false });
  const base = { kind: j.kind, lang: j.lang, entry: { id: e.id, type: e.type, title: e.title, version: e.version } };
  if (j.kind === 'recap') {
    const d = e.data || {};
    const feed = entries.list(ctx, actor, { session: page.id, withChildren: true, limit: LIMITES.notes, sort: 'created', full: true }).items
      .filter((x) => x.visibility === 'group' && !GM_ONLY_TYPES.includes(x.type) && !x.deletedAt).reverse();
    return {
      ...base,
      session: { id: e.id, title: e.title, number: d.number ?? null, date: d.date || null, status: d.status || null, body: String(e.body ?? ''), author: e.ownerName || '?' },
      notes: feed.map((x) => ({ id: x.id, type: x.type, kind: x.data?.kind || null, title: x.title, author: x.ownerName || '?', at: x.createdAt, text: String(x.body ?? '').slice(0, LIMITES.extrait) })),
    };
  }
  const t = e.trad && e.trad.lang === j.lang ? e.trad : null;
  return {
    ...base,
    original: { lang: e.lang || autre(j.lang), title: e.title, body: String(e.body ?? ''), author: e.ownerName || '?' },
    existing: t ? { title: t.title, body: String(t.body ?? ''), stale: !!t.stale, author: t.byName || '?' } : null,
  };
}

/**
 * Prend un travail (le Claude d'un membre, par le connecteur) : libre, ou déjà pris par moi (le contexte est relu).
 * Rend le travail et son contexte.
 */
export function prendre(ctx, actor, id) {
  if (!ecrit(actor)) throw forbidden('Un invité ne prend pas de travail d’écriture.');
  const { j, page } = travailDe(ctx, actor, id);
  if (!pourLeGroupe(ctx, page)) throw conflict('Cette page n’est plus publiée au groupe : le travail ne peut plus être pris.');
  const t = now();
  const ok = ctx.db.prepare(`UPDATE scribe_jobs SET status = 'taken', taken_by = @uid, taken_at = @t, base_version = @v, updated_at = @t
    WHERE id = @id AND (status = 'pending' OR (status = 'taken' AND (taken_by = @uid OR taken_at < @lim)))`).run({ id: j.id, uid: actor.userId, t, v: page.version, lim: limitePris() }).changes;
  if (!ok) throw conflict(j.status === 'taken' ? 'Ce travail est déjà pris par un autre membre.' : 'Ce travail n’est plus libre.');
  const apres = ctx.db.prepare('SELECT * FROM scribe_jobs WHERE id = ?').get(j.id);
  avis(ctx, apres, page, 'updated');
  return { job: vue(ctx, actor, apres, page), context: contexte(ctx, actor, apres, page) };
}

/**
 * Rend une proposition : { body, title? } (title obligatoire pour une traduction). Celui qui a pris le travail seulement ;
 * tant que personne n'a tranché, une nouvelle proposition remplace la précédente. Rien ne change dans la campagne.
 */
export function rendre(ctx, actor, id, body = {}) {
  if (!ecrit(actor)) throw forbidden('Un invité ne prend pas de travail d’écriture.');
  const { j, page } = travailDe(ctx, actor, id);
  if (j.taken_by !== actor.userId || !['taken', 'proposed'].includes(j.status)) throw forbidden('Seul le membre qui a pris ce travail rend sa proposition.');
  const texte = str(body.body, { name: 'texte', min: 1, max: LIMITES.texte, trim: false });
  if (!texte.trim()) throw bad('Champ « texte » obligatoire.', 'missing_field', { field: 'texte' });
  const titre = j.kind === 'translate' ? str(body.title, { name: 'titre traduit', min: 1, max: LIMITES.titre }) : null;
  const t = now();
  ctx.db.prepare("UPDATE scribe_jobs SET status = 'proposed', proposal = ?, proposed_at = ?, updated_at = ? WHERE id = ?")
    .run(JSON.stringify(titre ? { title: titre, body: texte } : { body: texte }), t, t, j.id);
  const apres = ctx.db.prepare('SELECT * FROM scribe_jobs WHERE id = ?').get(j.id);
  avis(ctx, apres, page, 'updated');
  return vue(ctx, actor, apres, page);
}

/**
 * Accepte une proposition : appliquée par services/entries.js avec les droits de celui qui accepte (il écrit comme si
 * c'était lui : révision, activité, temps réel). `version` : la version de la page relue (409 si elle a changé depuis).
 */
export function accepter(ctx, actor, id, body = {}) {
  const { j, page } = travailDe(ctx, actor, id);
  if (j.status !== 'proposed') throw conflict('Ce travail n’a pas de proposition à accepter.');
  if (!ecrit(actor) || !canWriteEntry(actor, page)) throw forbidden('Tu peux lire cette page, mais pas la modifier : un membre qui le peut acceptera la proposition.');
  const p = parseJson(j.proposal) || {};
  const ifVersion = body.version != null ? Number(body.version) : page.version;
  let entry;
  ctx.db.transaction(() => {
    entry = j.kind === 'recap'
      ? entries.update(ctx, actor, page.id, { body: String(p.body ?? '') }, { ifVersion })
      : entries.update(ctx, actor, page.id, { trad: { lang: j.lang, title: String(p.title ?? ''), body: String(p.body ?? '') } }, { ifVersion });
    const t = now();
    ctx.db.prepare("UPDATE scribe_jobs SET status = 'accepted', decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ? AND status = 'proposed'").run(actor.userId, t, t, j.id);
  })();
  const apres = ctx.db.prepare('SELECT * FROM scribe_jobs WHERE id = ?').get(j.id);
  avis(ctx, apres, pageDe(ctx, page.id), 'updated');
  return { job: vue(ctx, actor, apres, pageDe(ctx, page.id)), entry };
}

/** Refuse (ou retire) un travail ouvert : son demandeur, ou un membre qui peut modifier la page. */
export function refuser(ctx, actor, id) {
  const { j, page } = travailDe(ctx, actor, id);
  if (!OUVERTS.includes(j.status)) throw conflict('Ce travail est déjà tranché.');
  if (j.requested_by !== actor.userId && !(ecrit(actor) && canWriteEntry(actor, page))) throw forbidden('Seuls le demandeur et les membres qui peuvent modifier la page refusent ce travail.');
  const t = now();
  ctx.db.prepare("UPDATE scribe_jobs SET status = 'refused', decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?").run(actor.userId, t, t, j.id);
  const apres = ctx.db.prepare('SELECT * FROM scribe_jobs WHERE id = ?').get(j.id);
  avis(ctx, apres, page, 'updated');
  return vue(ctx, actor, apres, page);
}

/** Travaux libres que `actor` peut prendre (connecteur : list_writing_jobs), puis ceux qu'il a pris ou proposés. */
export function aFaire(ctx, actor) {
  const { items } = lister(ctx, actor);
  // libres (pour un membre qui écrit) et ceux qu'il a pris ; un invité n'a rien à faire
  return items.filter((x) => x.canTake || (x.status === 'proposed' && x.takenBy === actor.userId));
}

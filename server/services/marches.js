// Marches de l'Ouest (2.0, chantier H) : clôture d'une expédition avec un chroniqueur désigné, matière du rapport
// d'expédition (vision C3) et lien expédition ↔ session ↔ rapport.
//
// - close : le MJ (ou l'auteur de l'expédition) la marque « terminée », la relie à la soirée jouée et désigne le
//   chroniqueur (un inscrit, proposé par rotation dans l'interface). Le chroniqueur est prévenu (« chronicle »).
// - material : ce qu'un rapport publié au GROUPE peut contenir (fil commun publié au groupe, combats et butins vus
//   par le groupe, documents révélés, cases de carte révélées pendant la soirée sur une carte publiée). Jamais une
//   ligne privée, « au MJ » ou « choisis », jamais un monstre resté caché ni une case encore sous le brouillard.
// - linkReport : le chroniqueur relie son rapport publié à l'expédition (le rapport est une note du chroniqueur,
//   publiée au groupe ; il porte data.expeditionId et la session dans session_id).
// Écrire data.status/chronicler/reportId d'une expédition ne passe pas par le PATCH générique (réservé au MJ par
// guardData) : ces gestes précis sont vérifiés ici, puis l'écriture passe par entries.update (révision, activité,
// temps réel).
import { now } from '../lib/ids.js';
import { bad, forbidden, notFound } from '../lib/errors.js';
import { parseJson } from '../db/index.js';
import { canReadEntry, leadsExpedition } from '../lib/perms.js';
import { assertModule } from '../lib/modules.js';
import * as entries from './entries.js';
import * as sessions from './sessions.js';
import { reportLines } from './followers.js';
import { notifyUser, notifyMembers } from './notifications.js';
import { decodeMap, cellName, isFogged, hasGrid } from '../../shared/mapdata.js';

function expeditionRow(ctx, actor, id) {
  assertModule(ctx, actor, 'expeditions'); // 2.6 (A14)
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
  if (!canReadEntry(ctx, actor, row) || row.type !== 'expedition' || row.deleted_at) throw notFound('Expédition introuvable.');
  return row;
}
function sessionRow(ctx, actor, id) {
  if (!id) return null;
  const s = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id));
  if (!canReadEntry(ctx, actor, s) || s.type !== 'session' || s.deleted_at) throw bad('Session introuvable.');
  return s;
}
const noGuest = (actor) => { if (!actor || actor.role === 'guest' || !['gm', 'player'].includes(actor.role)) throw forbidden('Un invité ne peut rien créer.'); };
const signupsOf = (d) => (Array.isArray(d?.signups) ? d.signups.filter((s) => s && s.userId) : []);
/** Écriture de data d'une expédition après vérification ici (contrôle de version d'entries.update). */
function writeData(ctx, actor, row, data) {
  // le contrôle propre à chaque geste est fait par l'appelant (guardData du PATCH générique ne connaît que le MJ) ;
  // l'écriture reste signée par l'acteur réel (révision, activité)
  if (!(row.owner_id === actor.userId || leadsExpedition(actor, row.id) || (row.visibility === 'group' && (row.collab || actor.isGm)))) throw forbidden('Tu peux lire cet élément, mais pas le modifier.');
  return entries.update(ctx, { ...actor, isGm: true }, row.id, { data }, { ifVersion: row.version });
}

/**
 * Clôture (ou mise à jour de la clôture) : { sessionId?, chroniclerId? }. MJ, MJ invité de la sortie (2.6, M13, même
 * avec le rôle « invité ») ou auteur de l'expédition.
 * Le chroniqueur doit être un membre joueur ou MJ (en pratique un inscrit). Il est prévenu.
 */
export function close(ctx, actor, id, input = {}) {
  if (!leadsExpedition(actor, String(id || ''))) noGuest(actor);
  const row = expeditionRow(ctx, actor, id);
  const outingGm = actor.isGm || leadsExpedition(actor, row.id);
  if (!outingGm && row.owner_id !== actor.userId) throw forbidden('Réservé au MJ.');
  const d = parseJson(row.data);
  const st = d.status || 'proposed';
  if (st === 'cancelled') throw bad('Cette expédition est annulée.');
  if (!outingGm && !['scheduled', 'done'].includes(st)) throw forbidden('Seul le MJ peut trancher.');
  const sess = input.sessionId !== undefined ? sessionRow(ctx, actor, input.sessionId) : undefined;
  let chronicler;
  if (input.chroniclerId !== undefined && input.chroniclerId !== null && input.chroniclerId !== '') {
    const uid = String(input.chroniclerId);
    const m = ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(actor.campaignId, uid);
    if (!m || m.role === 'guest') throw bad('Chroniqueur introuvable.');
    const signup = signupsOf(d).find((s) => s.userId === uid);
    chronicler = { userId: uid, characterId: signup?.characterId || null, at: now(), by: actor.userId };
  }
  const next = { ...d, status: 'done', doneAt: d.doneAt || now() };
  if (sess !== undefined) next.sessionId = sess ? sess.id : null;
  if (chronicler) next.chronicler = chronicler;
  else if (input.chroniclerId === null || input.chroniclerId === '') delete next.chronicler;
  const out = writeData(ctx, actor, row, next);
  const changed = chronicler && chronicler.userId !== d.chronicler?.userId;
  if (changed && chronicler.userId !== actor.userId) {
    const lang = ctx.db.prepare('SELECT lang FROM users WHERE id = ?').get(chronicler.userId)?.lang === 'en' ? 'en' : 'fr';
    notifyUser(ctx, chronicler.userId, actor.campaignId, 'chronicle', { entryId: row.id, type: 'expedition', action: 'designated', title: lang === 'en' ? `You are the chronicler of “${row.title}”` : `Tu es le chroniqueur de « ${row.title} »`, expedition: row.title });
  }
  return out;
}

/** Cases révélées pendant [from, to] sur une carte publiée sous brouillard : { count, cells: ['0712', …] } ou null. */
export function revealedCells(ctx, row, from) {
  const cur = parseJson(row.data);
  if (!hasGrid(cur) || !isFogged(cur)) return null;
  let m; try { m = decodeMap(cur); } catch { return null; }
  // état au début de la soirée : la révision (état d'avant) de la première modification faite après « from » ;
  // une carte créée pendant la soirée partait toute cachée. Sans modification depuis : rien de neuf.
  let start;
  if (row.created_at >= from) start = 'h'.repeat(m.n);
  else {
    const rev = ctx.db.prepare('SELECT data FROM entry_revisions WHERE entry_id = ? AND created_at >= ? ORDER BY id ASC LIMIT 1').get(row.id, from);
    if (!rev) return { count: 0, cells: [] };
    const old = parseJson(rev.data);
    if (!hasGrid(old) || !isFogged(old)) start = 'h'.repeat(m.n);
    else {
      try {
        const o = decodeMap(old);
        start = o.n === m.n ? o.rev : 'h'.repeat(m.n);
      } catch { start = 'h'.repeat(m.n); }
    }
  }
  const cells = [];
  for (let i = 0; i < m.n; i++) if (m.rev[i] === 'r' && start[i] !== 'r') cells.push(i);
  return { count: cells.length, cells: cells.slice(0, 60).map((i) => cellName(m, i)) };
}

/**
 * Matière du rapport d'expédition, filtrée pour le GROUPE (le rapport sera publié au groupe) :
 * { expedition, session, window, feed, digest, maps }.
 */
export function material(ctx, actor, id) {
  noGuest(actor);
  const row = expeditionRow(ctx, actor, id);
  const d = parseJson(row.data);
  let sess = null;
  if (d.sessionId) { try { sess = sessionRow(ctx, actor, d.sessionId); } catch { sess = null; } }
  const sd = sess ? parseJson(sess.data) : {};
  const from = sd.startedAt || (d.date ? `${d.date}T00:00:00.000Z` : row.created_at);
  const to = sd.endedAt || d.doneAt || now();
  const names = new Map(ctx.db.prepare('SELECT id, name, owner_id, share_group FROM characters WHERE campaign_id = ?').all(actor.campaignId).map((c) => [c.id, c]));
  const userName = (uid) => ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(uid)?.display_name || '?';
  const party = signupsOf(d).map((s) => ({ userId: s.userId, player: userName(s.userId), characterId: s.characterId || null, character: names.get(s.characterId)?.name || '' }));
  let feed = [], digest = null;
  if (sess) {
    feed = sessions.feed(ctx, actor, sess.id).filter((e) => e.visibility === 'group' && e.type === 'event')
      .map((e) => ({ id: e.id, at: e.data?.at || e.createdAt, kind: e.data?.kind || 'note', text: String(e.body || e.title || '').slice(0, 2000), by: e.ownerName || '' }));
    digest = sessions.digest(ctx, actor, sess.id, { audience: 'group' });
  }
  // cartes publiées au groupe sous brouillard : cases révélées pendant la soirée (ou depuis la date de l'expédition)
  const maps = ctx.db.prepare("SELECT * FROM entries WHERE campaign_id = ? AND type = 'map' AND visibility = 'group' AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 30").all(actor.campaignId)
    .filter((m) => m.updated_at >= from)
    .map((m) => ({ id: m.id, title: m.title, ...(revealedCells(ctx, m, from) || { count: 0, cells: [] }) }))
    .filter((m) => m.count > 0);
  return {
    expedition: { id: row.id, title: row.title, goal: d.goal || '', place: d.place || '', placeId: d.placeId || null, date: d.date || null, status: d.status || 'proposed', party, chronicler: d.chronicler || null, reportId: d.reportId || null },
    session: sess ? { id: sess.id, title: sess.title, number: sd.number ?? null, date: sd.date || null } : null,
    window: { from, to }, feed, digest, maps,
    // 2.9 (M12) : suivants de la sortie que le MJ ne cache pas, avec leur sort (morts et départs notés au compte rendu)
    followers: reportLines(ctx, actor, row.id),
  };
}

/**
 * Le chroniqueur relie son rapport (une note qu'il a publiée au groupe) à l'expédition ; le groupe est prévenu.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {import('../lib/types.js').Actor} actor
 * @param {string} id
 * @param {{ reportId?: string }} [options]
 */
export function linkReport(ctx, actor, id, { reportId } = {}) {
  noGuest(actor);
  const row = expeditionRow(ctx, actor, id);
  const d = parseJson(row.data);
  const isChron = d.chronicler?.userId === actor.userId;
  if (!isChron && !actor.isGm && row.owner_id !== actor.userId) throw forbidden('Seul le chroniqueur relie le rapport.');
  const rep = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(reportId || ''));
  if (!rep || rep.campaign_id !== actor.campaignId || rep.deleted_at || rep.type !== 'note' || !canReadEntry(ctx, actor, rep)) throw bad('Rapport introuvable.');
  if (rep.visibility !== 'group') throw bad('Publie d’abord le rapport au groupe.');
  if (rep.owner_id !== actor.userId && !actor.isGm) throw forbidden('Seul le chroniqueur relie le rapport.');
  const first = !d.reportId;
  const out = writeData(ctx, actor, row, { ...d, reportId: rep.id, reportAt: now(), reportBy: rep.owner_id });
  if (first) {
    const by = ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(rep.owner_id)?.display_name || '';
    notifyMembers(ctx, actor.campaignId, 'chronicle', { entryId: rep.id, action: 'published', by, title: rep.title, expedition: row.title }, { except: [actor.userId] });
  }
  return out;
}

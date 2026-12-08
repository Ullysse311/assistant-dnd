// 2.6 (M13) : plusieurs MJ par campagne. Une expédition peut avoir un MJ désigné (data.gm, shared/gmteam.js) :
// - un MJ de la campagne qui mène la sortie (il en reçoit les avis : inscriptions, rappels, rapport) ;
// - ou un MJ invité le temps d'une sortie : un joueur ou un invité qui reçoit les droits de MJ sur CETTE expédition
//   seulement, pendant une période (acteur « MJ de l'expédition X » : actor.expGm, calculé par lib/perms.js).
// Ce service tient les gestes propres à la sortie, chacun vérifié ici :
// - désigner le MJ de la sortie (MJ de la campagne seulement) ;
// - lire l'espace MJ de la sortie (MJ de la campagne ou MJ de la sortie) : notes de sortie, passation, soirée ;
// - écrire une note de sortie (« MJ de la sortie et tous les MJ » ou « moi seul ») ;
// - lancer la soirée de la sortie (session reliée : data.expeditionId) ;
// - écrire la passation à la clôture (note « gm » rattachée, les autres MJ sont prévenus).
// data.gm et data.handover ne s'écrivent que par ici (services/entries.js les garde). Un MJ invité qui a le rôle
// « invité » écrit comme un joueur dans ces seuls gestes (scoped) : nulle part ailleurs.
import { now } from '../lib/ids.js';
import { bad, conflict, forbidden, notFound } from '../lib/errors.js';
import { parseJson, toJson } from '../db/index.js';
import { canReadEntry, leadsExpedition } from '../lib/perms.js';
import { assertModule } from '../lib/modules.js';
import { str, oneOf } from '../lib/validate.js';
import * as entries from './entries.js';
import * as sessions from './sessions.js';
import { notifyUser } from './notifications.js';
import { leadOf, handoverOf, tzOf, localToday, checkPeriod, cleanHandover, handoverBody, handoverTitle, activeLead, inPeriod } from '../../shared/gmteam.js';

const PERIOD_MSG = {
  period_bad: 'Période du MJ invité : dates invalides (jusqu’au… obligatoire).',
  period_order: 'Période du MJ invité : la fin précède le début.',
  period_past: 'Période du MJ invité : la fin est déjà passée.',
  period_long: 'Période du MJ invité : 90 jours au plus.',
};

const rowOf = (ctx, id) => ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(String(id || ''));
function loadExp(ctx, actor, id) {
  assertModule(ctx, actor, 'expeditions'); // 2.6 (A14) : sorties éteintes par le MJ, leurs gestes de MJ aussi
  const row = rowOf(ctx, id);
  if (!row || row.type !== 'expedition' || row.deleted_at || !canReadEntry(ctx, actor, row)) throw notFound('Expédition introuvable.');
  return row;
}
const settingsOf = (ctx, cid) => parseJson(ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(cid)?.settings);
export const todayOf = (ctx, cid) => localToday(tzOf(settingsOf(ctx, cid)));
const roleIn = (ctx, cid, uid) => ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?').get(cid, uid)?.role || null;
const nameOf = (ctx, uid) => ctx.db.prepare('SELECT display_name FROM users WHERE id = ?').get(uid)?.display_name || '?';

/** MJ de la sortie : un MJ de la campagne, ou le MJ invité de cette expédition aujourd'hui. */
export const isOutingGm = (actor, row) => !!actor.isGm || leadsExpedition(actor, row.id);
function mustBeOutingGm(actor, row) { if (!isOutingGm(actor, row)) throw forbidden('Réservé aux MJ de l’expédition.'); }
/** Un MJ invité qui a le rôle « invité » écrit comme un joueur, dans les seuls gestes de la sortie qu'il mène. */
const scoped = (actor, row) => (actor.role === 'guest' && leadsExpedition(actor, row.id) ? { ...actor, role: 'player' } : actor);

/** Écrit des clés réservées de data (révision, version suivante, temps réel), comme services/packing.js. */
function saveData(ctx, actor, row, patch) {
  const t = now();
  const data = { ...(parseJson(row.data) || {}) };
  for (const [k, v] of Object.entries(patch)) { if (v === null || v === undefined) delete data[k]; else data[k] = v; }
  ctx.db.prepare('INSERT INTO entry_revisions (entry_id, editor_id, title, body, data, visibility, acl, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(row.id, actor.userId, row.title, row.body, row.data, row.visibility, null, t);
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(data), t, row.id);
  const after = rowOf(ctx, row.id);
  entries.notify(ctx, after, 'updated');
  return after;
}

/**
 * Désigne (ou retire) le MJ de la sortie : { userId|null, from?, until? }. MJ de la campagne seulement.
 * Un MJ de la campagne : sans période. Un joueur ou un invité : MJ invité, période obligatoire (shared/gmteam.js
 * checkPeriod), expédition publiée au groupe ou aux MJ. Le désigné est prévenu (« exp_gm »), l'ancien aussi.
 */
export function setLead(ctx, actor, id, body = {}) {
  if (!actor.isGm) throw forbidden('Seul un MJ de la campagne désigne le MJ d’une expédition.');
  const row = loadExp(ctx, actor, id);
  const d = parseJson(row.data) || {};
  if (d.status === 'cancelled') throw bad('Cette expédition est annulée.');
  const prev = leadOf(d);
  let next = null;
  if (body.userId) {
    const uid = String(body.userId);
    const role = roleIn(ctx, actor.campaignId, uid);
    if (!role) throw notFound('Membre introuvable.');
    if (role === 'gm') next = { userId: uid, guest: false, by: actor.userId, at: now() };
    else {
      if (!['group', 'gm'].includes(row.visibility)) throw bad('Publie d’abord l’expédition (au groupe ou aux MJ) pour lui confier un MJ invité.');
      const p = checkPeriod({ from: body.from, until: body.until }, todayOf(ctx, actor.campaignId));
      if (p.error) throw bad(PERIOD_MSG[p.error]);
      next = { userId: uid, guest: true, from: p.from, until: p.until, by: actor.userId, at: now() };
    }
  }
  saveData(ctx, actor, row, { gm: next });
  if (next && next.userId !== actor.userId && (prev?.userId !== next.userId || prev?.guest !== next.guest || prev?.until !== next.until || prev?.from !== next.from)) {
    notifyUser(ctx, next.userId, actor.campaignId, 'exp_gm', { entryId: row.id, title: row.title, action: 'assigned', guest: next.guest, from: next.from || null, until: next.until || null, by: actor.user?.displayName || '' });
  }
  if (prev && prev.userId !== next?.userId && prev.userId !== actor.userId) {
    notifyUser(ctx, prev.userId, actor.campaignId, 'exp_gm', { entryId: row.id, title: row.title, action: 'removed', by: actor.user?.displayName || '' });
  }
  // portée d'un MJ invité changée : ses connexions temps réel se rouvrent avec ses nouveaux droits (comme un rôle changé)
  for (const u of new Set([prev?.guest ? prev.userId : null, next?.guest ? next.userId : null].filter(Boolean))) if (u !== actor.userId) ctx.hub?.dropUser(actor.campaignId, u);
  return entries.get(ctx, actor, row.id, { withContext: false });
}

/**
 * Espace MJ de la sortie : { id, gm, isLead, canAssign, notes, handover, session }. MJ de la campagne ou MJ invité de
 * l'expédition (un autre membre qui lit l'expédition : 403 ; qui ne la lit pas : 404).
 */
export function view(ctx, actor, id) {
  const row = loadExp(ctx, actor, id);
  mustBeOutingGm(actor, row);
  const d = parseJson(row.data) || {};
  const lead = leadOf(d);
  const today = todayOf(ctx, actor.campaignId);
  const roleOf = (uid) => roleIn(ctx, actor.campaignId, uid);
  const active = activeLead(d, today, roleOf);
  const notes = entries.list(ctx, actor, { parent: row.id, type: 'note', full: true, limit: 200, sort: 'created' }).items
    .filter((n) => n.visibility !== 'group' && n.data?.kind !== 'expedition-handover');
  const h = handoverOf(d);
  let handover = null;
  if (h) { try { handover = entries.get(ctx, actor, h.id, { withContext: false }); } catch { handover = null; } }
  let session = null;
  if (d.sessionId) {
    const s = rowOf(ctx, d.sessionId);
    if (s && s.type === 'session' && !s.deleted_at && canReadEntry(ctx, actor, s)) { const sd = parseJson(s.data); session = { id: s.id, title: s.title, status: sd.status || null, paused: !!(sd.status === 'live' && sd.pause) }; }
  }
  return {
    id: row.id,
    gm: lead ? { ...lead, name: nameOf(ctx, lead.userId), role: roleOf(lead.userId), active: active === lead.userId, inPeriod: lead.guest ? inPeriod(lead, today) : null } : null,
    isLead: !!active && active === actor.userId,
    canAssign: !!actor.isGm,
    today,
    notes, handover, session,
  };
}

/** Note de sortie : { title, body, visibility: 'gm' (MJ de la sortie et tous les MJ) | 'private' (moi seul) }. */
export function addNote(ctx, actor, id, body = {}) {
  const row = loadExp(ctx, actor, id);
  mustBeOutingGm(actor, row);
  const visibility = oneOf(body.visibility ?? 'gm', ['gm', 'private'], { name: 'visibilité' });
  const title = str(body.title ?? '', { name: 'titre', max: 300 });
  const text = str(body.body ?? '', { name: 'texte', max: 100000, trim: false });
  if (!title.trim() && !text.trim()) throw bad('Écris un titre ou un texte.');
  return entries.create(ctx, scoped(actor, row), { type: 'note', title, body: text, visibility, parentId: row.id, data: { kind: 'expedition-note', expeditionId: row.id, tags: ['sortie'] } });
}

/**
 * Passation après la sortie (expédition terminée) : { text, threads, secrets }. MJ de la campagne ou MJ de la sortie.
 * Une seule passation par sortie : son auteur la complète ; les autres MJ de la campagne sont prévenus la première fois.
 */
export function writeHandover(ctx, actor, id, body = {}) {
  const row = loadExp(ctx, actor, id);
  mustBeOutingGm(actor, row);
  const d = parseJson(row.data) || {};
  if (d.status !== 'done') throw bad('La passation s’écrit une fois l’expédition terminée.');
  const h = cleanHandover(body);
  if (!h.text && !h.threads.length && !h.secrets.length) throw bad('La passation est vide.');
  const lang = actor.user?.lang === 'en' ? 'en' : 'fr';
  const data = { kind: 'expedition-handover', expeditionId: row.id, threads: h.threads, secrets: h.secrets, tags: ['passation'] };
  const input = { title: handoverTitle(row.title, lang), body: handoverBody(h, lang), data };
  const cur = handoverOf(d);
  const curRow = cur ? rowOf(ctx, cur.id) : null;
  let note;
  if (curRow && !curRow.deleted_at && curRow.campaign_id === actor.campaignId) {
    if (curRow.owner_id !== actor.userId) throw conflict('Une passation existe déjà pour cette expédition : seul son auteur la complète.');
    note = entries.update(ctx, scoped(actor, row), curRow.id, input, {});
  } else {
    const sess = d.sessionId ? rowOf(ctx, d.sessionId) : null;
    const sessionId = sess && sess.type === 'session' && !sess.deleted_at && canReadEntry(ctx, actor, sess) ? sess.id : undefined;
    note = entries.create(ctx, scoped(actor, row), { ...input, type: 'note', visibility: 'gm', parentId: row.id, ...(sessionId ? { sessionId } : {}) });
    saveData(ctx, actor, rowOf(ctx, row.id), { handover: { id: note.id, by: actor.userId, at: now() } });
    const gms = ctx.db.prepare("SELECT user_id FROM memberships WHERE campaign_id = ? AND role = 'gm' AND user_id <> ?").all(actor.campaignId, actor.userId);
    for (const g of gms) notifyUser(ctx, g.user_id, actor.campaignId, 'handover', { entryId: note.id, expeditionId: row.id, title: row.title, by: actor.user?.displayName || '' });
  }
  return { handover: note, expedition: entries.get(ctx, actor, row.id, { withContext: false }) };
}

/**
 * Soirée de la sortie : une session reliée à l'expédition validée (data.expeditionId ; l'expédition garde sessionId),
 * lancée par un MJ de la campagne ou le MJ de la sortie, qui peut ensuite la mettre en pause et la terminer.
 */
export function startSession(ctx, actor, id, body = {}) {
  const row = loadExp(ctx, actor, id);
  mustBeOutingGm(actor, row);
  const d = parseJson(row.data) || {};
  if (d.status !== 'scheduled') throw bad('Valide d’abord la date de l’expédition.');
  if (d.sessionId) {
    const s = rowOf(ctx, d.sessionId);
    if (s && !s.deleted_at && s.type === 'session' && parseJson(s.data).status === 'live') throw conflict('La session de cette expédition est déjà lancée.');
  }
  const signups = Array.isArray(d.signups) ? d.signups.filter((s) => s && s.userId) : [];
  const s = sessions.start(ctx, scoped(actor, row), {
    title: str(body.title || row.title || '', { name: 'titre', max: 200 }) || undefined,
    present: [actor.userId], characterIds: signups.map((x) => x.characterId).filter(Boolean), expeditionId: row.id,
  });
  saveData(ctx, actor, rowOf(ctx, row.id), { sessionId: s.id });
  return { session: s, expedition: entries.get(ctx, actor, row.id, { withContext: false }) };
}

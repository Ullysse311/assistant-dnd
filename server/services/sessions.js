// Soirée de jeu : session en cours (présence, fil commun), fin de session et résumé
import { bad, forbidden, notFound } from '../lib/errors.js';
import { parseJson, toJson } from '../db/index.js';
import { now } from '../lib/ids.js';
import { str } from '../lib/validate.js';
import * as entries from './entries.js';
import { notifyMembers } from './notifications.js';
import { canReadEntry } from '../lib/perms.js';

const FEED_KINDS = ['note', 'loot', 'kill', 'quote', 'clue', 'npc', 'place', 'death', 'level', 'rest', 'other'];

export function live(ctx, actor) {
  return entries.list(ctx, actor, { type: 'session', status: 'live', limit: 10, full: true }).items;
}

export function start(ctx, actor, { title, number, gameDate, present, characterIds } = {}) {
  if (actor.role === 'guest') throw forbidden('Un invité ne lance pas de session.');
  const n = number ?? (ctx.db.prepare("SELECT COUNT(*) n FROM entries WHERE campaign_id = ? AND type = 'session' AND deleted_at IS NULL").get(actor.campaignId).n + 1);
  const e = entries.create(ctx, actor, {
    type: 'session', visibility: 'group', collab: true,
    title: str(title || `Session ${n}`, { max: 200 }),
    data: { status: 'live', number: n, date: now().slice(0, 10), startedAt: now(), gameDate: gameDate || null, present: Array.isArray(present) && present.length ? present.slice(0, 30) : [actor.userId], characters: Array.isArray(characterIds) ? characterIds.slice(0, 30) : [] },
  });
  notifyMembers(ctx, actor.campaignId, 'session', { entryId: e.id, title: e.title, action: 'started' }, { except: [actor.userId] });
  return e;
}

/** Met à jour data de la session en fusionnant (sans conflit de version pour les petits gestes : présence). */
function mergeData(ctx, actor, id, fn) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  if (!canReadEntry(ctx, actor, row) || row.type !== 'session') throw notFound('Session introuvable.');
  if (actor.role === 'guest') throw forbidden('Un invité ne modifie pas la session.');
  const d = parseJson(row.data);
  const next = fn(d, row) || d;
  ctx.db.prepare('UPDATE entries SET data = ?, version = version + 1, updated_at = ? WHERE id = ?').run(toJson(next), now(), id);
  entries.notify(ctx, ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id), 'updated');
  return entries.get(ctx, actor, id, { withContext: false });
}

export function join(ctx, actor, id, { characterId } = {}) {
  return mergeData(ctx, actor, id, (d) => {
    d.present = [...new Set([...(d.present || []), actor.userId])];
    if (characterId) d.characters = [...new Set([...(d.characters || []), characterId])];
    return d;
  });
}
export function leave(ctx, actor, id) {
  return mergeData(ctx, actor, id, (d) => { d.present = (d.present || []).filter((u) => u !== actor.userId); return d; });
}

/** Publie une ligne dans le fil commun de la session. */
export function post(ctx, actor, sessionId, { body, kind = 'note', visibility = 'group', data = {} }) {
  const s = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(sessionId);
  if (!canReadEntry(ctx, actor, s) || s.type !== 'session') throw notFound('Session introuvable.');
  const text = str(body, { name: 'texte', min: 1, max: 5000 });
  return entries.create(ctx, actor, { type: 'event', title: text.split('\n')[0].slice(0, 120), body: text, sessionId, visibility, data: { ...data, kind: FEED_KINDS.includes(kind) ? kind : 'other', at: now() } });
}

export function feed(ctx, actor, sessionId) {
  return entries.list(ctx, actor, { session: sessionId, withChildren: true, limit: 500, sort: 'created', full: true }).items.reverse();
}

export function end(ctx, actor, id, { summary } = {}) {
  const row = ctx.db.prepare('SELECT * FROM entries WHERE id = ?').get(id);
  if (!canReadEntry(ctx, actor, row) || row.type !== 'session') throw notFound('Session introuvable.');
  if (!actor.isGm && row.owner_id !== actor.userId && !parseJson(row.data).present?.includes(actor.userId)) throw forbidden('Seuls les présents ou le MJ terminent la session.');
  const out = mergeData(ctx, actor, id, (d) => { if (d.status !== 'live') throw bad('Cette session n’est pas en cours.'); d.status = 'ended'; d.endedAt = now(); return d; });
  if (summary !== undefined) {
    const text = str(summary, { max: 100000, trim: false });
    mergeData(ctx, actor, id, (d) => { d.recap = text; return d; });
    const r = ctx.db.prepare('SELECT version FROM entries WHERE id = ?').get(id);
    return entries.update(ctx, actor, id, { body: text }, { ifVersion: r.version });
  }
  return out;
}

/** Marque la session comme annoncée sur Slack (après envoi réussi). */
export function markSlackPosted(ctx, actor, id) {
  return mergeData(ctx, actor, id, (d) => { d.slackPostedAt = now(); return d; });
}

// Rappels d'expédition : la veille (« demain à 19 h ») et peu avant le départ (« dans 2 h »), aux inscrits, à
// l'organisateur et au MJ, dans la cloche et en push (réglage « expédition » de chacun). Lancé toutes les 5 minutes par
// server/index.js ; chaque rappel n'est envoyé qu'une fois par personne et par horaire (table reminders_sent).
import { parseJson } from '../db/index.js';
import { notifyUser } from './notifications.js';
import { canReadEntry } from '../lib/perms.js';
import { packingStarted, packMissing } from '../../shared/packing.js';
import { isOn } from '../../shared/modules.js';
import { activeLead, leadOf } from '../../shared/gmteam.js';

export const DAY_BEFORE_H = 24;
export const SOON_H = 2;
const HOUR = 3600e3;

const validTz = (tz) => {
  if (typeof tz !== 'string' || !/^[A-Za-z_]+(?:\/[A-Za-z_+-]+){0,2}$/.test(tz)) return false;
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; }
};
export const campaignTz = (settings) => (validTz(settings?.timezone) ? settings.timezone : 'Europe/Paris');

/** Décalage (ms) du fuseau `tz` à l'instant `ms` : heure locale − UTC. */
function tzOffset(ms, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    .formatToParts(new Date(ms)).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]));
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(ms / 1000) * 1000;
}

/** Date (AAAA-MM-JJ) et heure (HH:MM) locales du fuseau `tz` → instant UTC (ms), ou null si invalides. */
export function zonedToUtc(date, time, tz) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date || ''));
  if (!d) return null;
  const t = /^(\d{1,2}):(\d{2})$/.exec(String(time || ''));
  const [h, mi] = t ? [Number(t[1]), Number(t[2])] : [0, 0];
  if (h > 23 || mi > 59) return null;
  const guess = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), h, mi);
  // date réelle seulement (pas de 31 février ni de mois 13, que Date.UTC « reporterait »)
  if (Number.isNaN(guess) || new Date(guess).toISOString().slice(0, 10) !== `${d[1]}-${d[2]}-${d[3]}`) return null;
  // deux passes : correct autour des changements d'heure
  let ms = guess - tzOffset(guess, tz);
  ms = guess - tzOffset(ms, tz);
  return ms;
}

/** Date locale (AAAA-MM-JJ) de l'instant `ms` dans le fuseau `tz`. */
export function localDate(ms, tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

/**
 * Rappels dus à l'instant `now` pour une expédition. Avec une heure : la veille (24 h avant) puis 2 h avant.
 * Sans heure : un seul rappel, la veille à partir de 18 h (heure de la campagne).
 * Rend [{ kind: 'day'|'soon', slot }] (slot : départ visé, ISO), les rappels déjà dépassés exclus.
 */
export function dueReminders(data, tz, now = Date.now()) {
  if (!data || data.status !== 'scheduled' || !data.date) return [];
  const hasTime = /^\d{1,2}:\d{2}$/.test(String(data.time || ''));
  const start = zonedToUtc(data.date, hasTime ? data.time : '00:00', tz);
  if (start == null) return [];
  if (!hasTime) {
    const from = start - 6 * HOUR; // la veille, 18 h locales
    const slot = `${data.date}`;
    return now >= from && now < start + 24 * HOUR ? [{ kind: 'day', slot }] : [];
  }
  if (now >= start) return [];
  const slot = new Date(start).toISOString();
  if (now >= start - SOON_H * HOUR) return [{ kind: 'soon', slot }, { kind: 'day', slot, silent: true }];
  if (now >= start - DAY_BEFORE_H * HOUR) return [{ kind: 'day', slot }];
  return [];
}

/** Passe de rappels : rend le nombre de notifications envoyées. */
export function runReminders(ctx, now = Date.now()) {
  const today = new Date(now);
  const lo = new Date(today.getTime() - 2 * 24 * HOUR).toISOString().slice(0, 10);
  const hi = new Date(today.getTime() + 3 * 24 * HOUR).toISOString().slice(0, 10);
  const rows = ctx.db.prepare(`SELECT e.id, e.campaign_id, e.owner_id, e.title, e.data, e.visibility, e.deleted_at, c.settings FROM entries e JOIN campaigns c ON c.id = e.campaign_id
    WHERE e.type = 'expedition' AND e.deleted_at IS NULL AND c.archived_at IS NULL AND json_extract(e.data, '$.status') = 'scheduled'
      AND json_extract(e.data, '$.date') BETWEEN ? AND ?`).all(lo, hi);
  if (!rows.length) return 0;
  const roleOf = ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?');
  const gmsOf = ctx.db.prepare("SELECT user_id FROM memberships WHERE campaign_id = ? AND role = 'gm'");
  const sent = ctx.db.prepare('SELECT 1 FROM reminders_sent WHERE entry_id = ? AND user_id = ? AND kind = ? AND slot = ?');
  const mark = ctx.db.prepare('INSERT OR IGNORE INTO reminders_sent (entry_id, user_id, kind, slot, sent_at) VALUES (?, ?, ?, ?, ?)');
  let n = 0;
  for (const r of rows) {
    const data = parseJson(r.data);
    const settings = parseJson(r.settings);
    if (!isOn(settings, 'expeditions')) continue; // 2.6 (A14) : expéditions éteintes par le MJ, plus de rappels
    const tz = campaignTz(settings);
    const due = dueReminders(data, tz, now);
    if (!due.length) continue;
    // les inscrits, l'organisateur et le ou les MJ (qui mènent l'expédition) ; 2.6 (M13) : le MJ désigné de la sortie
    // (MJ de la campagne, ou MJ invité dans sa période) à la place de tous les MJ
    const lead = activeLead(data, localDate(now, tz), (uid) => roleOf.get(r.campaign_id, uid)?.role || null);
    const gms = lead ? [lead] : gmsOf.all(r.campaign_id).map((g) => g.user_id);
    const people = new Set([r.owner_id, ...(Array.isArray(data.signups) ? data.signups.map((s) => s?.userId) : []), ...gms].filter(Boolean));
    for (const uid of people) {
      // seulement aux membres qui peuvent LIRE l'expédition (une expédition privée ne prévient personne d'autre) ; le
      // MJ invité de la sortie la lit dans sa portée, même avec le rôle « invité »
      const m = roleOf.get(r.campaign_id, uid);
      const guestLead = uid === lead && leadOf(data)?.guest && m?.role !== 'gm';
      if (!m || (m.role === 'guest' && !guestLead)) continue;
      if (!canReadEntry(ctx, { userId: uid, campaignId: r.campaign_id, isGm: m.role === 'gm', role: m.role, ...(guestLead ? { expGm: [r.id] } : {}) }, r)) continue;
      for (const d of due) {
        if (sent.get(r.id, uid, d.kind, d.slot)) continue;
        mark.run(r.id, uid, d.kind, d.slot, new Date(now).toISOString());
        if (d.silent) continue; // « la veille » dépassée : on ne l'envoie plus, seulement « bientôt »
        try {
          const when = d.kind === 'soon' ? 'soon' : data.date === localDate(now, tz) ? 'today' : 'tomorrow';
          // 2.4 (J2) : la veille (et le jour même), ce qui reste à apporter, si le groupe prépare l'expédition
          const missing = when !== 'soon' && packingStarted(data) ? packMissing(data, data.signups) : [];
          notifyUser(ctx, uid, r.campaign_id, 'expedition', { entryId: r.id, title: r.title, reminder: when, date: data.date, time: data.time || null, ...(missing.length ? { missing } : {}) });
          n++;
        } catch (e) { ctx.log?.warn?.('rappel', e?.message); }
      }
    }
  }
  return n;
}

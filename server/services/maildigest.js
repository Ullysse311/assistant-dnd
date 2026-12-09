// Courriels périodiques (2.7, A6) : résumé de la semaine (coché par le membre) et rappels par courriel pour qui n'a
// aucune notification push active (coché aussi). Lancé toutes les 5 minutes avec les rappels (server/index.js) ;
// ne fait rien sans SMTP_URL. Tout est lu avec les droits du destinataire (perms : mêmes filtres que l'appli) :
// fil d'activité visible pour lui, séances et expéditions qu'il peut lire, modules éteints respectés, rien pour une
// campagne archivée. Chaque rappel ne part qu'une fois par personne et par horaire (reminders_sent, kind 'mail').
import { parseJson } from '../db/index.js';
import { publicUser } from '../lib/auth.js';
import { actorFor, canReadEntry } from '../lib/perms.js';
import { listActivity } from './activity.js';
import { campaignTz, localDate, zonedToUtc } from '../lib/fuseau.js';
import { dueReminders } from './reminders.js';
import { mailOn, queueMail } from './mail.js';
import { renderMail, dayText } from './mailtexts.js';
import { memberFoot, pushActive } from './courriels.js';
import { isOn, moduleOfType } from '../../shared/modules.js';
import { activeLead } from '../../shared/gmteam.js';
import { packingStarted, packMissing, missingText } from '../../shared/packing.js';
import { channelOf, NOTIF_TOPICS } from '../../shared/notifs.js';
import { render as renderNotif } from './notifications.js';
import { lireEtat, ecrireEtat } from '../lib/taches.js';

const DAY = 864e5;
export const DIGEST_HOUR = '08:00';
export const UPCOMING_DAYS = 7;
const MAX_LINES = 8;

const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** Créneau du résumé : le lundi le plus récent à 8 h (heure locale du fuseau), au plus tard maintenant (ms). */
export function digestSlot(nowMs, tz = 'Europe/Paris') {
  const today = localDate(nowMs, tz);
  const wd = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 dimanche … 1 lundi
  let monday = addDays(today, -((wd + 6) % 7));
  let slot = zonedToUtc(monday, DIGEST_HOUR, tz);
  if (slot > nowMs) { monday = addDays(monday, -7); slot = zonedToUtc(monday, DIGEST_HOUR, tz); }
  return slot;
}
/** Le résumé est-il dû ? (jamais envoyé depuis le dernier créneau) */
export const digestDue = (lastSentAt, nowMs, tz) => {
  const slot = digestSlot(nowMs, tz);
  return !lastSentAt || Date.parse(lastSentAt) < slot;
};

const VERB = {
  fr: { created: '{who} a créé « {title} »', published: '{who} a publié « {title} »', updated: '{who} a modifié « {title} »', commented: '{who} a commenté « {title} »', character_created: '{who} a créé le personnage {title}', character_died: 'Mort de {title}' },
  en: { created: '{who} created “{title}”', published: '{who} shared “{title}”', updated: '{who} updated “{title}”', commented: '{who} commented on “{title}”', character_created: '{who} created the character {title}', character_died: '{title} died' },
};
const WEIGHT = { created: 4, published: 4, character_created: 4, character_died: 5, commented: 2, updated: 1 };
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

/** Lignes du fil d'activité depuis `since`, vues par l'acteur, sans ses propres gestes, une ligne par élément. */
export function activityLines(ctx, actor, since, lang) {
  const L = lang === 'en' ? 'en' : 'fr';
  const rows = listActivity(ctx, actor, { limit: 200 }).filter((a) => a.createdAt > since && a.actorId !== actor.userId && VERB[L][a.verb]);
  const byThing = new Map();
  for (const a of rows) {
    const key = a.entryId ? `e:${a.entryId}` : a.characterId ? `c:${a.characterId}` : `a:${a.id}`;
    const prev = byThing.get(key);
    if (!prev || (WEIGHT[a.verb] || 0) > (WEIGHT[prev.verb] || 0)) byThing.set(key, a);
  }
  const lines = [...byThing.values()].sort((x, y) => (y.id || 0) - (x.id || 0))
    .map((a) => fill(VERB[L][a.verb], { who: a.actorName || '?', title: a.entryTitle || a.characterName || '?' }));
  return { lines: lines.slice(0, MAX_LINES), more: Math.max(0, lines.length - MAX_LINES) };
}

/** Séances prévues et expéditions validées des 7 prochains jours que l'acteur peut lire (et qui le concernent). */
export function upcomingFor(ctx, actor, settings, nowMs, lang) {
  const tz = campaignTz(settings);
  const today = localDate(nowMs, tz);
  const until = addDays(today, UPCOMING_DAYS);
  const rows = ctx.db.prepare(`SELECT id, campaign_id, owner_id, type, title, data, visibility, deleted_at, parent_id FROM entries
    WHERE campaign_id = ? AND deleted_at IS NULL AND type IN ('session', 'expedition') AND data_date BETWEEN ? AND ?`).all(actor.campaignId, today, until);
  const out = [];
  for (const r of rows) {
    if (!isOn(settings, moduleOfType(r.type)) || !canReadEntry(ctx, actor, r)) continue;
    const d = parseJson(r.data);
    if (r.type === 'session') {
      if (d.status !== 'planned') continue;
      const present = Array.isArray(d.present) ? d.present : [];
      if (present.length && !present.includes(actor.userId)) continue;
    } else if (d.status !== 'scheduled') continue;
    const signed = r.type === 'expedition' && (Array.isArray(d.signups) ? d.signups : []).some((s) => s?.userId === actor.userId);
    out.push({ date: d.date, time: /^\d{1,2}:\d{2}$/.test(String(d.time || '')) ? d.time : '', title: r.title || '', type: r.type, signed });
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const en = lang === 'en';
  const what = (type) => (type === 'session' ? (en ? 'Session:' : 'Session :') : (en ? 'Expedition:' : 'Expédition :'));
  return out.slice(0, 6).map((x) => `${dayText(x.date, lang)}${x.time ? (en ? ` at ${x.time}` : ` à ${x.time}`) : ''} — ${what(x.type)} ${x.title}${x.signed ? (en ? ' (signed up)' : ' (inscription faite)') : ''}`);
}

/** Contenu du résumé d'un membre : { campaigns: [{ id, name, lines, more, upcoming }] } (campagnes vides retirées). */
export function digestFor(ctx, userRow, since, nowMs = Date.now()) {
  const user = publicUser(userRow);
  const lang = user.lang === 'en' ? 'en' : 'fr';
  const camps = ctx.db.prepare(`SELECT c.id, c.name, c.settings FROM memberships m JOIN campaigns c ON c.id = m.campaign_id
    WHERE m.user_id = ? AND c.archived_at IS NULL ORDER BY c.created_at`).all(user.id);
  const out = [];
  for (const c of camps) {
    let actor;
    try { actor = actorFor(ctx, user, c.id); } catch { continue; }
    const settings = parseJson(c.settings);
    const act = activityLines(ctx, actor, since, lang);
    const upcoming = upcomingFor(ctx, actor, settings, nowMs, lang);
    if (!act.lines.length && !upcoming.length) continue;
    out.push({ id: c.id, name: c.name, lines: act.lines, more: act.more, upcoming });
  }
  return { lang, campaigns: out };
}

/** Fuseau d'un membre pour le résumé : celui de sa première campagne active (sinon Europe/Paris). */
function tzOfUser(ctx, userId) {
  const c = ctx.db.prepare('SELECT c.settings FROM memberships m JOIN campaigns c ON c.id = m.campaign_id WHERE m.user_id = ? AND c.archived_at IS NULL ORDER BY c.created_at LIMIT 1').get(userId);
  return campaignTz(parseJson(c?.settings));
}

/** Passe des résumés : rend le nombre de courriels mis dans la file. */
export function runDigests(ctx, nowMs = Date.now()) {
  if (!mailOn(ctx)) return 0;
  const rows = ctx.db.prepare(`SELECT u.*, p.digest_sent_at AS digestSentAt FROM mail_prefs p JOIN users u ON u.id = p.user_id
    WHERE p.digest = 1 AND u.disabled = 0 AND u.email IS NOT NULL AND u.email_verified_at IS NOT NULL`).all();
  const mark = ctx.db.prepare('UPDATE mail_prefs SET digest_sent_at = ? WHERE user_id = ?');
  let n = 0;
  for (const u of rows) {
    try {
      const tz = tzOfUser(ctx, u.id);
      if (!digestDue(u.digestSentAt, nowMs, tz)) continue;
      const slot = digestSlot(nowMs, tz);
      const since = new Date(Math.max(u.digestSentAt ? Date.parse(u.digestSentAt) : 0, slot - 7 * DAY)).toISOString();
      mark.run(new Date(nowMs).toISOString(), u.id);
      const d = digestFor(ctx, u, since, nowMs);
      if (!d.campaigns.length) continue; // semaine calme : pas de courriel vide
      const { foot, headers } = memberFoot(ctx, u.id, 'digest');
      const m = renderMail('digest', d.lang, {
        name: u.display_name, since: dayText(localDate(Date.parse(since), tz), d.lang),
        campaigns: d.campaigns.map((c) => ({ ...c, url: `${ctx.config.baseUrl}/#/c/${c.id}` })),
      }, foot);
      if (queueMail(ctx, { to: u.email, ...m, headers, kind: 'digest' })) n++;
    } catch (e) { ctx.log?.warn?.('résumé de la semaine', e?.message); }
  }
  return n;
}

/** Destinataires possibles des rappels par courriel : coché, adresse vérifiée, compte actif. */
function reminderPeople(ctx) {
  return new Map(ctx.db.prepare(`SELECT u.* FROM mail_prefs p JOIN users u ON u.id = p.user_id
    WHERE p.reminders = 1 AND u.disabled = 0 AND u.email IS NOT NULL AND u.email_verified_at IS NOT NULL`).all().map((u) => [u.id, u]));
}

/**
 * Passe des rappels par courriel : expéditions validées (mêmes personnes et mêmes horaires que les rappels de
 * services/reminders.js) et séances prévues (présents, sinon joueurs et MJ), la veille (ou peu avant si l'horaire
 * est plus proche). Seulement à qui n'a aucune notification push active pour ce genre de rappel.
 */
export function runMailReminders(ctx, nowMs = Date.now()) {
  if (!mailOn(ctx)) return 0;
  const people = reminderPeople(ctx);
  if (!people.size) return 0;
  const lo = new Date(nowMs - 2 * DAY).toISOString().slice(0, 10);
  const hi = new Date(nowMs + 3 * DAY).toISOString().slice(0, 10);
  const rows = ctx.db.prepare(`SELECT e.id, e.campaign_id, e.owner_id, e.type, e.title, e.data, e.visibility, e.deleted_at, e.parent_id, c.name AS campaign, c.settings FROM entries e
    JOIN campaigns c ON c.id = e.campaign_id
    WHERE e.type IN ('expedition', 'session') AND e.deleted_at IS NULL AND c.archived_at IS NULL
      AND e.data_status IN ('scheduled', 'planned') AND e.data_date BETWEEN ? AND ?`).all(lo, hi);
  const roleOf = ctx.db.prepare('SELECT role FROM memberships WHERE campaign_id = ? AND user_id = ?');
  const membersOf = ctx.db.prepare("SELECT user_id, role FROM memberships WHERE campaign_id = ? AND role IN ('gm', 'player')");
  const sent = ctx.db.prepare("SELECT 1 FROM reminders_sent WHERE entry_id = ? AND user_id = ? AND kind = 'mail' AND slot = ?");
  const markSent = ctx.db.prepare("INSERT OR IGNORE INTO reminders_sent (entry_id, user_id, kind, slot, sent_at) VALUES (?, ?, 'mail', ?, ?)");
  let n = 0;
  for (const r of rows) {
    const data = parseJson(r.data);
    const settings = parseJson(r.settings);
    if (!isOn(settings, moduleOfType(r.type))) continue;
    const isExp = r.type === 'expedition';
    if ((isExp && data.status !== 'scheduled') || (!isExp && data.status !== 'planned')) continue;
    const tz = campaignTz(settings);
    // même calendrier que les rappels d'expédition : la veille (24 h avant, ou 18 h la veille sans heure), puis 2 h avant
    const due = dueReminders({ ...data, status: 'scheduled' }, tz, nowMs).filter((d) => !d.silent);
    if (!due.length) continue;
    let targets;
    if (isExp) {
      const lead = activeLead(data, localDate(nowMs, tz), (uid) => roleOf.get(r.campaign_id, uid)?.role || null);
      const gms = lead ? [lead] : membersOf.all(r.campaign_id).filter((m) => m.role === 'gm').map((m) => m.user_id);
      targets = new Set([r.owner_id, ...(Array.isArray(data.signups) ? data.signups.map((s) => s?.userId) : []), ...gms].filter(Boolean));
    } else {
      const present = Array.isArray(data.present) ? data.present.filter(Boolean) : [];
      targets = new Set(present.length ? present : membersOf.all(r.campaign_id).map((m) => m.user_id));
    }
    for (const uid of targets) {
      const u = people.get(uid);
      if (!u) continue;
      const kind = isExp ? 'expedition' : 'session';
      if (pushActive(ctx, uid, kind)) continue; // la notification push s'en charge
      let actor;
      try { actor = actorFor(ctx, publicUser(u), r.campaign_id); } catch { continue; }
      if (actor.role === 'guest' && !(Array.isArray(actor.expGm) && actor.expGm.includes(r.id))) continue;
      if (!canReadEntry(ctx, actor, r)) continue;
      // un seul courriel par personne et par horaire (le premier rappel dû : la veille, ou « bientôt » si c'est trop tard)
      const d = due[0];
      if (sent.get(r.id, uid, d.slot)) continue;
      markSent.run(r.id, uid, d.slot, new Date(nowMs).toISOString());
      try {
        const lang = u.lang === 'en' ? 'en' : 'fr';
        const when = d.kind === 'soon' ? 'soon' : data.date === localDate(nowMs, tz) ? 'today' : 'tomorrow';
        const missing = isExp && when !== 'soon' && packingStarted(data) ? missingText(packMissing(data, data.signups), lang) : '';
        const { foot, headers } = memberFoot(ctx, uid, 'reminders');
        const m = renderMail('reminder', lang, {
          what: kind, title: r.title || '', campaign: r.campaign || '', day: dayText(data.date, lang), time: /^\d{1,2}:\d{2}$/.test(String(data.time || '')) ? data.time : '',
          when, missing, url: `${ctx.config.baseUrl}/#/c/${r.campaign_id}/wiki/${r.id}`,
        }, foot);
        if (queueMail(ctx, { to: u.email, ...m, headers, kind: 'reminder' })) n++;
      } catch (e) { ctx.log?.warn?.('rappel par courriel', e?.message); }
    }
  }
  return n;
}

// ------------------------------------------------------------ courriel des notifications (3.2, lot 10, UX8)
/** Une notification attend au moins 10 minutes (le temps de la lire dans l'appli) ; au plus un courriel par heure. */
export const NOTIF_MAIL_DELAY_MS = 10 * 60 * 1000;
export const NOTIF_MAIL_EVERY_MS = 3600 * 1000;
const NOTIF_MAIL_LINES = 12;
const ALL_KINDS = NOTIF_TOPICS.flatMap((t) => t.kinds);

/**
 * Passe du courriel des notifications : pour chaque compte (adresse vérifiée) qui a réglé au moins un sujet « par
 * courriel », les notifications de ces sujets encore non lues, arrivées depuis le dernier passage (repère gardé dans
 * durable_state 'notifs-courriel'), d'une campagne dont il est encore membre (ou hors campagne). Le texte est celui de
 * la cloche (même rendu, mêmes données : rien de plus que ce que le destinataire voit déjà). Rend le nombre de courriels.
 */
export function runNotifMails(ctx, nowMs = Date.now()) {
  if (!mailOn(ctx)) return 0;
  const people = ctx.db.prepare(`SELECT * FROM users WHERE disabled = 0 AND email IS NOT NULL AND email_verified_at IS NOT NULL AND prefs LIKE '%"mail"%'`).all();
  const member = ctx.db.prepare('SELECT 1 FROM memberships WHERE campaign_id = ? AND user_id = ?');
  let n = 0;
  for (const u of people) {
    try {
      const prefs = parseJson(u.prefs);
      const kinds = ALL_KINDS.filter((k) => channelOf(prefs, k) === 'mail');
      if (!kinds.length) continue;
      const st = lireEtat(ctx, 'notifs-courriel', u.id) || {};
      if (st.sentAt && nowMs - Date.parse(st.sentAt) < NOTIF_MAIL_EVERY_MS) continue;
      const upTo = new Date(nowMs - NOTIF_MAIL_DELAY_MS).toISOString();
      const since = st.upTo || new Date(nowMs - DAY).toISOString();
      const rows = ctx.db.prepare(`SELECT n.kind, n.payload, n.campaign_id, n.created_at, c.name AS campaign FROM notifications n LEFT JOIN campaigns c ON c.id = n.campaign_id
        WHERE n.user_id = ? AND n.read_at IS NULL AND n.created_at > ? AND n.created_at <= ? AND n.kind IN (${kinds.map(() => '?').join(', ')})
        ORDER BY n.created_at`).all(u.id, since, upTo, ...kinds)
        .filter((r) => !r.campaign_id || member.get(r.campaign_id, u.id));
      ecrireEtat(ctx, 'notifs-courriel', u.id, { upTo, sentAt: rows.length ? new Date(nowMs).toISOString() : st.sentAt || null });
      if (!rows.length) continue;
      const lang = u.lang === 'en' ? 'en' : 'fr';
      const byCamp = new Map();
      for (const r of rows) {
        const k = r.campaign_id || '';
        if (!byCamp.has(k)) byCamp.set(k, { name: r.campaign || 'Grimoire', url: `${ctx.config.baseUrl}/#/${r.campaign_id ? `c/${r.campaign_id}` : ''}`, all: [] });
        const x = renderNotif(r.kind, parseJson(r.payload), lang);
        byCamp.get(k).all.push(x.body ? `${x.title} — ${x.body}` : x.title);
      }
      const campaigns = [...byCamp.values()].map((c) => ({ name: c.name, url: c.url, lines: c.all.slice(-NOTIF_MAIL_LINES), more: Math.max(0, c.all.length - NOTIF_MAIL_LINES) }));
      const { foot, headers } = memberFoot(ctx, u.id, 'notifs');
      const m = renderMail('notifs', lang, { name: u.display_name, total: rows.length, campaigns }, foot);
      if (queueMail(ctx, { to: u.email, ...m, headers, kind: 'notifs' })) n++;
    } catch (e) { ctx.log?.warn?.('courriel des notifications', e?.message); }
  }
  return n;
}

/** Les passes (appelées toutes les 5 minutes par server/index.js). */
export function runMailJobs(ctx, nowMs = Date.now()) {
  if (!mailOn(ctx)) return { digests: 0, reminders: 0, notifs: 0 };
  return { digests: runDigests(ctx, nowMs), reminders: runMailReminders(ctx, nowMs), notifs: runNotifMails(ctx, nowMs) };
}

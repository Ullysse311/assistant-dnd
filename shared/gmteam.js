/* 2.6 (M13) : plusieurs MJ par campagne. Module pur, partagé par le serveur (lib/perms.js, services/gmteam.js,
   entries.js, reminders.js) et le client (views/_equipe-mj.js, expeditions.js, preparation.js, ecran-mj.js).

   - MJ d'une expédition : data.gm = { userId, guest, from?, until?, by, at }, écrit seulement par les routes
     /expeditions/:id/gm (MJ de la campagne). guest = false : un MJ de la campagne mène la sortie (il en reçoit les
     avis). guest = true : un membre qui n'est pas MJ (joueur ou invité) reçoit les droits de MJ **sur cette expédition
     seulement**, du jour `from` au jour `until` compris (dates AAAA-MM-JJ dans le fuseau de la campagne), tant que
     l'expédition n'est ni annulée ni supprimée. Hors de ces bornes, plus aucun droit.
   - Passation : data.handover = { id, by, at } (note de l'auteur, visibilité « gm », rattachée à l'expédition),
     écrite seulement par la route /expeditions/:id/handover.
   Les deux clés sont gardées par services/entries.js (ignorées à la création, celles du serveur gardées au PATCH). */
/* global Intl */

export const GUEST_MAX_DAYS = 90;
export const HANDOVER_LIMITS = Object.freeze({ text: 20000, items: 20, item: 300 });
/** Clés de data d'une expédition tenues par ce module (jamais écrites par POST/PATCH /entries). */
export const GM_KEYS = Object.freeze(['gm', 'handover']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (s) => typeof s === 'string' && DATE_RE.test(s) && !Number.isNaN(Date.parse(`${s}T12:00:00Z`)) && new Date(`${s}T12:00:00Z`).toISOString().slice(0, 10) === s;

/** MJ de l'expédition (data.gm), normalisé, ou null. */
export function leadOf(data) {
  const g = data && typeof data === 'object' ? data.gm : null;
  if (!g || typeof g !== 'object' || typeof g.userId !== 'string' || !g.userId) return null;
  return {
    userId: g.userId, guest: g.guest === true,
    from: isDate(g.from) ? g.from : null, until: isDate(g.until) ? g.until : null,
    by: typeof g.by === 'string' ? g.by : null, at: typeof g.at === 'string' ? g.at : null,
  };
}
/** Passation reliée (data.handover), ou null. */
export function handoverOf(data) {
  const h = data && typeof data === 'object' ? data.handover : null;
  return h && typeof h === 'object' && typeof h.id === 'string' && h.id ? { id: h.id, by: typeof h.by === 'string' ? h.by : null, at: typeof h.at === 'string' ? h.at : null } : null;
}

/** Fuseau de la campagne (settings.timezone valide) ou Europe/Paris, comme les rappels d'expédition. */
export function tzOf(settings) {
  const tz = settings && typeof settings === 'object' ? settings.timezone : null;
  if (typeof tz === 'string' && /^[A-Za-z_]+(?:\/[A-Za-z_+-]+){0,2}$/.test(tz)) {
    try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz; } catch { /* fuseau inconnu */ }
  }
  return 'Europe/Paris';
}
/** Date du jour (AAAA-MM-JJ) dans le fuseau `tz`. */
export function localToday(tz = 'Europe/Paris', now = Date.now()) {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now)); } catch { return new Date(now).toISOString().slice(0, 10); }
}
/** Date + n jours (AAAA-MM-JJ). */
export function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Math.trunc(Number(n) || 0));
  return d.toISOString().slice(0, 10);
}
/** Nombre de jours de a à b (dates AAAA-MM-JJ). */
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000);

/** Le jour `today` est-il dans la période du MJ invité ? (`until` obligatoire ; `from` absent = dès la désignation) */
export function inPeriod(lead, today) {
  if (!lead || !lead.until || !isDate(today)) return false;
  return (!lead.from || lead.from <= today) && today <= lead.until;
}
/**
 * Droits de MJ invité actifs aujourd'hui sur cette expédition (data) : désigné comme MJ invité, dans sa période,
 * expédition ni annulée ni supprimée. Le rôle actuel du membre est vérifié par l'appelant (un MJ de la campagne n'a
 * pas besoin de cette portée ; un membre retiré n'a plus d'acteur).
 */
export function guestActive(data, today, { deleted = false } = {}) {
  // (portée des droits seulement : voir activeLead pour savoir qui reçoit les avis de la sortie)
  const lead = leadOf(data);
  if (!lead || !lead.guest || deleted || data?.status === 'cancelled') return false;
  return inPeriod(lead, today);
}
/** Période proposée pour un MJ invité : d'aujourd'hui jusqu'à 3 jours après la date de la sortie (ou 14 jours sans date). */
export function defaultPeriod(expDate, today) {
  const base = isDate(expDate) && expDate >= today ? expDate : null;
  return { from: today, until: base ? addDays(base, 3) : addDays(today, 14) };
}
/**
 * Période saisie pour un MJ invité → { from, until } ou { error } (code) : dates valides, until ≥ from, until ≥
 * aujourd'hui, au plus GUEST_MAX_DAYS jours après aujourd'hui.
 * @param {{ from?: string|null, until?: string }} period
 * @param {string} today
 */
export function checkPeriod({ from, until } = {}, today) {
  const f = from === undefined || from === null || from === '' ? today : from;
  if (!isDate(f) || !isDate(until)) return { error: 'period_bad' };
  if (until < f) return { error: 'period_order' };
  if (until < today) return { error: 'period_past' };
  if (daysBetween(today, until) > GUEST_MAX_DAYS || daysBetween(today, f) > GUEST_MAX_DAYS) return { error: 'period_long' };
  return { from: f, until };
}

const clip = (s, n) => String(s ?? '').replace(/\r\n?/g, '\n').trim().slice(0, n);
/** Passation normalisée : texte libre, fils laissés ouverts, secrets découverts (listes nettoyées et bornées). */
export function cleanHandover(input = {}) {
  const list = (v) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split('\n') : [])
    .map((x) => clip(String(x ?? '').replace(/^\s*[-*•]\s*/, ''), HANDOVER_LIMITS.item).replace(/\n+/g, ' ')).filter(Boolean).slice(0, HANDOVER_LIMITS.items);
  return { text: clip(input.text, HANDOVER_LIMITS.text), threads: list(input.threads), secrets: list(input.secrets) };
}
const HEAD = {
  fr: { title: (t) => `Passation : ${t}`, threads: 'Fils laissés ouverts', secrets: 'Secrets découverts', none: 'Rien de noté côté MJ.' },
  en: { title: (t) => `Handover: ${t}`, threads: 'Loose threads', secrets: 'Secrets uncovered', none: 'Nothing noted on the GM side.' },
};
/** Titre de la note de passation, dans la langue de son auteur. */
export const handoverTitle = (expTitle, lang = 'fr') => HEAD[lang === 'en' ? 'en' : 'fr'].title(String(expTitle || '').slice(0, 200));
/** Texte Markdown de la note de passation (lisible tel quel dans le wiki), dans la langue de son auteur. */
export function handoverBody(h, lang = 'fr') {
  const L = HEAD[lang === 'en' ? 'en' : 'fr'];
  const c = cleanHandover(h);
  const parts = [c.text || (c.threads.length || c.secrets.length ? '' : L.none)];
  if (c.threads.length) parts.push(`## ${L.threads}\n\n${c.threads.map((x) => `- ${x}`).join('\n')}`);
  if (c.secrets.length) parts.push(`## ${L.secrets}\n\n${c.secrets.map((x) => `- ${x}`).join('\n')}`);
  return parts.filter(Boolean).join('\n\n');
}

/** Inscriptions ajoutées et retirées entre deux versions de data.signups (identifiants de membres). */
export function signupDiff(before, after) {
  const ids = (l) => new Set((Array.isArray(l) ? l : []).map((s) => s && s.userId).filter(Boolean));
  const a = ids(before), b = ids(after);
  return { added: [...b].filter((u) => !a.has(u)), removed: [...a].filter((u) => !b.has(u)) };
}

/**
 * Qui mène vraiment la sortie aujourd'hui ? → userId ou null. Le membre désigné s'il est MJ de la campagne (même
 * désigné d'abord comme invité puis passé MJ) ; un MJ invité seulement dans sa période (un MJ désigné puis repassé
 * joueur ne mène plus rien). roleOf(userId) → rôle actuel dans la campagne (ou null).
 */
export function activeLead(data, today, roleOf, { deleted = false } = {}) {
  const lead = leadOf(data);
  if (!lead || deleted || data?.status === 'cancelled') return null;
  const role = roleOf(lead.userId);
  if (!role) return null;
  if (role === 'gm') return lead.userId;
  return lead.guest && inPeriod(lead, today) ? lead.userId : null;
}
/** « Mes sorties » : expéditions dont je suis le MJ désigné. */
export const isMyOuting = (e, userId) => !!userId && leadOf(e?.data)?.userId === userId;

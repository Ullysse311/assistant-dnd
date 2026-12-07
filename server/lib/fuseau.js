// Fuseau horaire d'une campagne et conversions de dates (logique pure, sans base). Extrait de services/reminders.js
// (2.13, BK5) : ces fonctions servent à plusieurs domaines (rappels d'expédition, quotas d'IA par jour local de la
// campagne, courriels périodiques) et n'appartiennent à aucun ; services/reminders.js les réexporte (compatibilité).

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

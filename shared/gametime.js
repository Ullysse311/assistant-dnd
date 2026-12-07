// Temps de jeu (2.4, lot 3, M7) : l'instant absolu d'une campagne, partagé par le client (temps qui passe, horloges,
// événements programmés) et le serveur (qui prévient le MJ quand le temps de jeu atteint un événement daté).
// Jour absolu = année × longueur de l'année + jour de l'année quand la campagne a une date en jeu (settings.gameDate),
// sinon le compteur de jours de l'horloge (settings.clock.day). Instant absolu (minutes) = jour absolu × 1440 + minute.
import { yearLength, DEFAULT as CAL_DEFAULT } from './calendar.js';

export const DAY = 1440;
const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);
const mod = (a, n) => ((a % n) + n) % n;

/** Jour absolu d'une date en jeu { year, dayOfYear }. */
export const absDay = (date, cal) => int(date?.year, 1) * yearLength(cal) + int(date?.dayOfYear, 1);
/** Jour absolu courant : celui de la date en jeu, sinon le compteur de l'horloge. */
export const currentDay = (clock, date, cal) => (date ? absDay(date, cal) : int(clock?.day, 0));
/** Instant absolu courant (minutes) ; sans horloge, minuit du jour courant. */
export const nowAbs = (clock, date, cal) => currentDay(clock, date, cal) * DAY + (clock ? mod(int(clock.minute, 480), DAY) : 0);
/** Date en jeu { year, dayOfYear } d'un jour absolu (inverse de absDay). */
export function dateOfDay(day, cal = CAL_DEFAULT) {
  const len = yearLength(cal);
  const d = int(day, 1);
  const year = Math.floor((d - 1) / len);
  return { year, dayOfYear: d - year * len };
}

/** Calendrier des réglages de campagne (celui du MJ, sinon celui par défaut). */
export function settingsCal(settings) {
  const c = settings?.calendar;
  return c && Array.isArray(c.months) && c.months.length ? { ...CAL_DEFAULT, ...c } : CAL_DEFAULT;
}
/** Date en jeu des réglages, ou null. */
export function settingsDate(settings) {
  const d = settings?.gameDate;
  if (!d || !Number(d.year) || !Number(d.dayOfYear)) return null;
  return { year: Math.trunc(Number(d.year)), dayOfYear: Math.trunc(Number(d.dayOfYear)) };
}
const settingsClock = (settings) => (settings?.clock && typeof settings.clock === 'object' ? settings.clock : null);
/** La campagne suit-elle le temps de jeu (horloge ou date en jeu) ? */
export const hasGameTime = (settings) => !!(settingsClock(settings) || settingsDate(settings));
/** Instant absolu de la campagne (minutes), d'après ses réglages. */
export const gameNow = (settings) => nowAbs(settingsClock(settings), settingsDate(settings), settingsCal(settings));
/** Avec une date en jeu, les événements se datent dans le calendrier ; sinon par le compteur de jours (« jour 45 »). */
export const usesCalendar = (settings) => !!settingsDate(settings);

// ------------------------------------------------------------ heure du jour, lumière du dehors
// (Temps qui passe, puis la vision du plateau : 2.5, M9 ; ré-exportés par web/src/views/_temps-logic.js)
/** Moments de la journée (heures de début). */
/** @type {[string, number][]} */
export const PHASES = [['night', 0], ['dawn', 5 * 60], ['morning', 7 * 60], ['midday', 12 * 60], ['afternoon', 14 * 60], ['dusk', 18 * 60], ['evening', 20 * 60], ['night', 22 * 60]];
export function phaseOf(minute) {
  const m = mod(int(minute), DAY);
  let p = 'night';
  for (const [k, start] of PHASES) if (m >= start) p = k;
  return p;
}
/** Lumière dehors : vive le jour, faible à l'aube et au crépuscule, ténèbres la nuit (ciel couvert : rien de plus). */
export const lightOf = (minute) => ({ night: 'darkness', evening: 'darkness', dawn: 'dim', dusk: 'dim' }[phaseOf(minute)] || 'bright');

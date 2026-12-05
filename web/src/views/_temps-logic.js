/* Temps qui passe et météo : logique pure, testée sous Node (aucun DOM, aucune donnée de livre).
   Horloge de la campagne : settings.clock = { minute (0..1439), day (compteur de jours quand il n'y a pas de date en
   jeu), climate, season ('auto' ou une saison), weather: { day, temp, sky, precip, wind }, trackers: [{ id, kind,
   label, who, ref, conc, end }] }. L'instant absolu (minutes) = jour absolu × 1440 + minute, le jour absolu venant de
   la date en jeu (settings.gameDate) quand elle existe : avancer le calendrier fait aussi passer le temps des torches.
   Météo : tables originales du Grimoire (température, ciel, précipitations, vent selon le climat et la saison, avec
   une suite d'un jour à l'autre). Les règles liées (Froid extrême, Vent violent…) sont celles de la version de règles.
   Durées : torche et bougie 1 heure, flasque d'huile 6 heures dans une lampe ou une lanterne (SRD 5.2.1). */
import { addDays as calAddDays, yearLength } from '../../../shared/calendar.js';

export const DAY = 1440;
export const CLIMATES = ['polar', 'cold', 'temperate', 'mountain', 'arid', 'tropical'];
export const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
export const TEMPS = ['frigid', 'freezing', 'cold', 'cool', 'mild', 'warm', 'hot']; // 0 = Froid extrême, 6 = Chaleur extrême
export const SKIES = ['clear', 'cloudy', 'overcast', 'fog'];
export const WINDS = ['calm', 'breeze', 'windy', 'strong'];
export const PRECIP_LEVELS = ['light', 'moderate', 'heavy'];
/** Fourchettes de température : °C et °F (bornes indicatives). */
export const TEMP_RANGES = {
  frigid: { c: [null, -18], f: [null, 0] }, freezing: { c: [-17, -6], f: [1, 21] }, cold: { c: [-5, 4], f: [22, 39] }, cool: { c: [5, 14], f: [40, 57] },
  mild: { c: [15, 24], f: [58, 75] }, warm: { c: [25, 37], f: [76, 99] }, hot: { c: [38, null], f: [100, null] },
};
/** Sources de lumière : durée en minutes (SRD 5.2.1 : Torch et Candle 1 hour ; Oil 6 hours dans Lamp/Lantern). */
export const LIGHTS = { torch: { min: 60, open: true, ref: 'torch' }, candle: { min: 60, open: true, ref: 'candle' }, lamp: { min: 360, open: true, ref: 'lamp' }, lantern: { min: 360, open: false, ref: 'lantern-hooded' } };
export const TRACKER_KINDS = [...Object.keys(LIGHTS), 'spell', 'custom'];
export const MAX_TRACKERS = 30;

// ------------------------------------------------------------ instant et jours
const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);
const mod = (a, n) => ((a % n) + n) % n;
/** Jour absolu d'une date en jeu { year, dayOfYear }. */
export const absDay = (date, cal) => int(date?.year, 1) * yearLength(cal) + int(date?.dayOfYear, 1);
/** Horloge nettoyée (valeurs par défaut). */
export function clockOf(settings) {
  const c = settings?.clock && typeof settings.clock === 'object' ? settings.clock : null;
  if (!c) return null;
  return {
    minute: mod(int(c.minute, 480), DAY),
    day: int(c.day, 0),
    climate: CLIMATES.includes(c.climate) ? c.climate : '',
    season: SEASONS.includes(c.season) ? c.season : 'auto',
    weather: c.weather && typeof c.weather === 'object' ? c.weather : null,
    trackers: (Array.isArray(c.trackers) ? c.trackers : []).filter((x) => x && x.id && Number.isFinite(Number(x.end))).slice(0, MAX_TRACKERS),
  };
}
/** Jour absolu courant : celui de la date en jeu, sinon le compteur de l'horloge. */
export const currentDay = (clock, date, cal) => (date ? absDay(date, cal) : int(clock?.day, 0));
/** Instant absolu courant (minutes). */
export const nowAbs = (clock, date, cal) => currentDay(clock, date, cal) * DAY + (clock ? clock.minute : 0);

/**
 * Fait passer m minutes (m ≥ 0) : nouvelle horloge (minute, compteur de jours), nouvelle date en jeu, jours écoulés,
 * suivis terminés (retirés de la liste) et météo des nouveaux jours (si un climat est choisi).
 */
export function advance({ clock, date, cal, minutes, rng = Math.random }) {
  const c = clock || clockOf({ clock: {} });
  const m = Math.max(0, int(minutes));
  const total = c.minute + m;
  const days = Math.floor(total / DAY);
  const nextDate = date && days ? calAddDays(date, days, cal) : date || null;
  const next = { ...c, minute: mod(total, DAY), day: date ? c.day : c.day + days };
  const now = nowAbs(next, nextDate, cal);
  const ended = next.trackers.filter((x) => Number(x.end) <= now);
  next.trackers = next.trackers.filter((x) => Number(x.end) > now);
  if (days && next.climate) next.weather = weatherAfter(next, currentDay(next, nextDate, cal), nextDate, cal, rng);
  return { clock: next, date: nextDate, days, ended };
}
/** Règle l'heure du jour (0..1439) sans changer de jour. */
export const setMinute = (clock, minute) => ({ ...clock, minute: mod(int(minute), DAY) });

// ------------------------------------------------------------ heure du jour, lumière
/** Moments de la journée (heures de début). */
export const PHASES = [['night', 0], ['dawn', 5 * 60], ['morning', 7 * 60], ['midday', 12 * 60], ['afternoon', 14 * 60], ['dusk', 18 * 60], ['evening', 20 * 60], ['night', 22 * 60]];
export function phaseOf(minute) {
  const m = mod(int(minute), DAY);
  let p = 'night';
  for (const [k, start] of PHASES) if (m >= start) p = k;
  return p;
}
/** Lumière dehors : vive le jour, faible à l'aube et au crépuscule, ténèbres la nuit (ciel couvert : rien de plus). */
export const lightOf = (minute) => ({ night: 'darkness', evening: 'darkness', dawn: 'dim', dusk: 'dim' }[phaseOf(minute)] || 'bright');
/** « 14 h 05 » (fr) ou « 2:05 pm » (en). */
export function fmtTime(minute, lang = 'fr') {
  const m = mod(int(minute), DAY);
  const h = Math.floor(m / 60), mm = String(m % 60).padStart(2, '0');
  if (lang === 'en') return `${h % 12 || 12}:${mm} ${h < 12 ? 'am' : 'pm'}`;
  return `${h} h ${mm}`;
}
/** Durée en minutes lisible : « 35 min », « 1 h 20 », « 2 j 3 h » (fr) ; « 35 min », « 1 h 20 min », « 2 d 3 h » (en). */
export function fmtSpan(minutes, lang = 'fr') {
  const m = Math.max(0, int(minutes));
  const d = Math.floor(m / DAY), h = Math.floor((m % DAY) / 60), r = m % 60;
  const j = lang === 'en' ? 'd' : 'j';
  if (d) return `${d} ${j}${h ? ` ${h} h` : ''}`;
  if (h) return r ? (lang === 'en' ? `${h} h ${r} min` : `${h} h ${String(r).padStart(2, '0')}`) : `${h} h`;
  return `${r} min`;
}

// ------------------------------------------------------------ saison
/** Saison d'après la date en jeu (fraction de l'année : l'hiver couvre le début et la fin), sinon le réglage. */
export function seasonOf(clock, date, cal) {
  if (clock?.season && clock.season !== 'auto') return clock.season;
  if (!date) return 'spring';
  const f = (int(date.dayOfYear, 1) - 1) / Math.max(1, yearLength(cal));
  return f < 0.125 || f >= 0.875 ? 'winter' : f < 0.375 ? 'spring' : f < 0.625 ? 'summer' : 'autumn';
}

// ------------------------------------------------------------ météo (tables originales)
// température de base (index de TEMPS) par saison : hiver, printemps, été, automne
const BASE_TEMP = { polar: [0, 1, 2, 1], cold: [1, 3, 4, 2], temperate: [2, 3, 4, 3], mountain: [1, 2, 3, 2], arid: [3, 4, 6, 5], tropical: [5, 5, 5, 5] };
// chance de précipitations (sur 100)
const RAIN = { polar: [25, 20, 20, 25], cold: [35, 40, 30, 40], temperate: [35, 40, 25, 45], mountain: [40, 45, 35, 40], arid: [5, 8, 3, 6], tropical: [20, 50, 70, 45] };
// décalage du vent (montagne et grand froid plus venteux)
const WIND_BIAS = { polar: 1, cold: 0, temperate: 0, mountain: 1, arid: 0, tropical: 0 };
// chance de brouillard par temps calme et sec (sur 100)
const FOG = { polar: 5, cold: 12, temperate: 12, mountain: 15, arid: 2, tropical: 8 };
const clampI = (n, a, b) => Math.max(a, Math.min(b, n));
/** Tirage dans des poids [[valeur, poids], …]. */
function weighted(rng, pairs) {
  const tot = pairs.reduce((t, [, w]) => t + w, 0);
  let r = rng() * tot;
  for (const [v, w] of pairs) { if ((r -= w) < 0) return v; }
  return pairs[pairs.length - 1][0];
}
/**
 * Météo d'un jour. prev (météo de la veille) donne une suite : la température s'en approche et un temps pluvieux
 * a plus de chances de durer.
 */
export function rollWeather({ climate = 'temperate', season = 'spring', prev = null, rng = Math.random } = {}) {
  const cl = CLIMATES.includes(climate) ? climate : 'temperate';
  const si = Math.max(0, SEASONS.indexOf(season));
  const base = BASE_TEMP[cl][si];
  let shift = weighted(rng, [[-2, 5], [-1, 22], [0, 46], [1, 22], [2, 5]]);
  if (prev && Number.isInteger(prev.temp)) {
    const prevShift = prev.temp - base;
    if (Math.abs(prevShift) <= 2 && rng() < 0.5) shift = Math.round((shift + prevShift) / 2);
  }
  const temp = clampI(base + shift, 0, 6);
  let chance = RAIN[cl][si];
  if (prev?.precip) chance = Math.min(90, chance + 20);
  let precip = null;
  if (rng() * 100 < chance) {
    const level = weighted(rng, [['light', 50], ['moderate', 35], ['heavy', 15]]);
    let kind = temp <= 1 ? 'snow' : temp === 2 ? weighted(rng, [['snow', 1], ['sleet', 1], ['rain', 1]]) : 'rain';
    if (kind === 'rain' && level === 'heavy' && temp >= 4 && rng() < 0.6) kind = 'storm';
    precip = { kind, level };
  }
  let wind = WINDS[clampI(weighted(rng, [[0, 30], [1, 45], [2, 18], [3, 7]]) + (rng() < 0.4 ? WIND_BIAS[cl] : 0), 0, 3)];
  if (precip?.kind === 'storm' && WINDS.indexOf(wind) < 2) wind = 'windy';
  if (precip?.kind === 'snow' && precip.level === 'heavy' && rng() < 0.4) wind = 'strong'; // blizzard
  let sky;
  if (precip) sky = 'overcast';
  else if (wind === 'calm' && rng() * 100 < FOG[cl]) sky = 'fog';
  else sky = weighted(rng, [['clear', 45], ['cloudy', 35], ['overcast', 20]]);
  return { temp, sky, precip, wind };
}
/** Météo des jours suivants jusqu'au jour absolu `day` (suite d'un jour à l'autre, 30 jours au plus). */
export function weatherAfter(clock, day, date, cal, rng = Math.random) {
  const from = clock.weather && Number.isFinite(Number(clock.weather.day)) ? Number(clock.weather.day) : day - 1;
  const steps = clampI(day - from, 1, 30);
  let prev = steps < 30 ? clock.weather : null;
  for (let k = steps - 1; k >= 0; k--) {
    const d = day - k;
    const dDate = date ? calAddDays(date, -k, cal) : null;
    prev = { day: d, ...rollWeather({ climate: clock.climate, season: seasonOf(clock, dDate, cal), prev, rng }) };
  }
  return prev;
}
/** Règles concernées par la météo (noms anglais, résolus dans la version de règles de la campagne). */
export function weatherRules(w) {
  if (!w) return [];
  const out = [];
  if (w.temp === 0) out.push('Extreme Cold');
  if (w.temp === 6) out.push('Extreme Heat');
  if (w.precip?.level === 'heavy') out.push('Heavy Precipitation');
  if (w.wind === 'strong') out.push('Strong Wind');
  if (w.sky === 'fog') out.push('Lightly Obscured');
  return out;
}
/** Les flammes nues s'éteignent-elles dehors (forte pluie ou vent violent, SRD 5.2.1) ? */
export const putsOutFlames = (w) => !!w && ((w.precip?.level === 'heavy' && w.precip.kind !== 'snow') || w.wind === 'strong');

// ------------------------------------------------------------ durées suivies
/** Durée d'un sort (champ « dur » des données) → { min, conc } ; null si instantané, permanent ou plus court qu'une minute. */
export function spellMinutes(dur, conc = false) {
  const s = String(dur || '').trim().toLowerCase();
  const m = /^(?:concentration,\s*)?(up to\s+)?(\d+)\s*(minute|minutes|hour|hours|day|days)\b/.exec(s);
  if (!m) return null;
  const n = Number(m[2]);
  const k = m[3].startsWith('minute') ? 1 : m[3].startsWith('hour') ? 60 : DAY;
  return { min: n * k, conc: !!conc || !!m[1] || s.startsWith('concentration') };
}
/** Nouveau suivi qui finit dans `min` minutes. */
export function newTracker({ kind, label = '', who = '', ref = null, conc = false, min, now, id }) {
  return {
    id: String(id || Math.random().toString(36).slice(2, 10)),
    kind: TRACKER_KINDS.includes(kind) ? kind : 'custom',
    label: String(label || '').slice(0, 80),
    who: String(who || '').slice(0, 60),
    ...(ref ? { ref: String(ref).slice(0, 80) } : {}),
    ...(conc ? { conc: true } : {}),
    end: int(now) + Math.max(1, int(min, 1)),
  };
}
/** Suivis triés par fin, avec ce qui reste (minutes ; 0 = terminé). */
export const trackersLeft = (clock, now) => (clock?.trackers || []).map((x) => ({ ...x, left: Math.max(0, Number(x.end) - now) })).sort((a, b) => a.end - b.end);

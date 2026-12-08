// Lumière et météo du monde (3.1, lot 6, VP12) : logique pure, partagée par le client (teinte de l'interface, météo de
// l'accueil et de l'écran de table, fond vivant) et le serveur (état de l'écran de table, services/display.js).
// Point de contact du lot 6 : `lumiereDuMonde(settings)` est lue par le chantier carte-vivante pour teinter la carte.
// Forme stable (v = 1) : on ajoute des champs, on n'en retire ni n'en renomme aucun.
// Source : les réglages publics de la campagne (settings.clock : heure du jour et météo du jour, settings.gameDate),
// tenus par le MJ dans « Temps qui passe » (views/_temps.js). Sans horloge : lumière neutre de midi, temps clair.
import { phaseOf, lightOf, settingsCal, settingsDate, currentDay, DAY } from './gametime.js';

export const LUMIERE_V = 1;
/** Les sept moments de la journée (shared/gametime.js PHASES) regroupés en quatre grands moments. */
export const MOMENTS = { night: 'nuit', evening: 'nuit', dawn: 'aube', morning: 'jour', midday: 'jour', afternoon: 'jour', dusk: 'crepuscule' };
/**
 * Teinte de l'interface par moment (OKLCH : h teinte en degrés, c chroma visée, force = part mêlée aux fonds, 0 à 0,22).
 * Très légère : mélange à clarté égale (la clarté OKLCH des fonds ne change pas, le contraste mesuré à peine) ;
 * reprise telle quelle par web/src/styles/monde-lumiere.css (test/shared/lumiere.test.js vérifie l'accord).
 */
export const TEINTES = Object.freeze({
  night: { h: 265, c: 0.06, force: 0.22 },
  dawn: { h: 20, c: 0.06, force: 0.14 },
  morning: { h: 85, c: 0.05, force: 0.08 },
  midday: { h: 95, c: 0, force: 0 },
  afternoon: { h: 75, c: 0.045, force: 0.06 },
  dusk: { h: 50, c: 0.08, force: 0.18 },
  evening: { h: 290, c: 0.05, force: 0.16 },
});
/** Voile proposé pour une carte (sRGB 0..255, alpha 0..1) : plus marqué que la teinte de l'interface. */
export const VOILES = Object.freeze({
  night: { r: 18, g: 28, b: 72, a: 0.38 },
  dawn: { r: 255, g: 168, b: 150, a: 0.12 },
  morning: { r: 255, g: 226, b: 170, a: 0.06 },
  midday: { r: 255, g: 255, b: 255, a: 0 },
  afternoon: { r: 255, g: 214, b: 160, a: 0.06 },
  dusk: { r: 255, g: 138, b: 64, a: 0.16 },
  evening: { r: 64, g: 54, b: 120, a: 0.26 },
});
const PRECIP = { rain: 'pluie', storm: 'orage', snow: 'neige', sleet: 'neige-fondue' };
const LEVEL = { light: 0.35, moderate: 0.6, heavy: 0.9 };
const WIND = { calm: 0, breeze: 0.15, windy: 0.35, strong: 0.6 };
export const EFFETS = ['pluie', 'orage', 'neige', 'neige-fondue', 'brume'];

const int = (v, d = 0) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : d);
const mod = (a, n) => ((a % n) + n) % n;
const lisse = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Part de jour, de 0 (nuit noire) à 1 (plein jour), continue : lever de 5 h à 7 h 30, coucher de 18 h à 20 h 30. */
export const soleilDe = (minute) => { const m = mod(int(minute), DAY); return Math.round(lisse(300, 450, m) * (1 - lisse(1080, 1230, m)) * 1000) / 1000; };

/** Météo du jour lue dans l'horloge (null si elle date d'un autre jour ou manque) ; valeurs bornées. */
export function meteoDuJour(clock, today) {
  const w = clock?.weather;
  if (!w || typeof w !== 'object' || int(w.day, NaN) !== today) return null;
  const sky = ['clear', 'cloudy', 'overcast', 'fog'].includes(w.sky) ? w.sky : 'clear';
  const p = w.precip && typeof w.precip === 'object' && PRECIP[w.precip.kind] ? { kind: w.precip.kind, level: LEVEL[w.precip.level] ? w.precip.level : 'light' } : null;
  return { ciel: sky, precip: p, vent: WIND[w.wind] !== undefined ? w.wind : 'calm', temp: Number.isInteger(w.temp) ? Math.max(0, Math.min(6, w.temp)) : null };
}
/** Effet visuel d'une météo : { genre: null | 'pluie' | 'orage' | 'neige' | 'neige-fondue' | 'brume', force 0..1, vent 0..1 }. */
export function effetDe(meteo) {
  if (!meteo) return { genre: null, force: 0, vent: 0 };
  const vent = WIND[meteo.vent] || 0;
  if (meteo.precip) return { genre: PRECIP[meteo.precip.kind], force: LEVEL[meteo.precip.level], vent };
  if (meteo.ciel === 'fog') return { genre: 'brume', force: 0.6, vent };
  return { genre: null, force: 0, vent };
}
/** Le temps du jour en un mot (clair, nuageux, couvert, brume, pluie, orage, neige, neige-fondue). */
export const METEOS = ['clair', 'nuageux', 'couvert', ...EFFETS];
export function motMeteo(temps) {
  if (!temps) return 'clair';
  const e = effetDe(temps).genre;
  return e || (temps.ciel === 'cloudy' ? 'nuageux' : temps.ciel === 'overcast' ? 'couvert' : 'clair');
}

/**
 * Lumière et météo du monde d'une campagne, d'après ses réglages (settings de GET /api/campaigns/:cid, ou de la ligne
 * campaigns côté serveur). Toujours un objet complet :
 * { v, actif, minute, phase, moment, lumiere, soleil, teinte: { h, c, force }, voile: { r, g, b, a },
 *   meteo: 'clair' | 'nuageux' | 'couvert' | 'brume' | 'pluie' | 'orage' | 'neige' | 'neige-fondue',
 *   temps: null | { ciel, precip: null | { kind, level }, vent, temp }, effet: { genre, force, vent } }
 * - actif : la campagne suit le temps de jeu (horloge réglée) ; faux = valeurs neutres (midi, temps clair) ;
 * - phase : night | dawn | morning | midday | afternoon | dusk | evening ; moment : nuit | aube | jour | crepuscule ;
 * - lumiere : bright | dim | darkness (la lumière du dehors des règles) ; soleil : part de jour continue 0..1 ;
 * - teinte : teinte légère de l'interface ; voile : teinte proposée pour une carte (plus marquée) ;
 * - meteo : le temps du jour en un mot (« clair » sans temps réglé) ; temps : son détail (null s'il n'y en a pas pour
 *   aujourd'hui) ; effet : ce qu'il faut en montrer (pluie, neige, brume…), avec sa force et le vent.
 * @param {any} settings
 */
export function lumiereDuMonde(settings) {
  const clock = settings?.clock && typeof settings.clock === 'object' ? settings.clock : null;
  const actif = !!clock;
  const minute = actif ? mod(int(clock.minute, 480), DAY) : 12 * 60;
  const phase = actif ? phaseOf(minute) : 'midday';
  const today = actif ? currentDay({ day: int(clock.day, 0) }, settingsDate(settings), settingsCal(settings)) : 0;
  const temps = actif ? meteoDuJour(clock, today) : null;
  return {
    v: LUMIERE_V,
    actif,
    minute,
    phase,
    moment: MOMENTS[phase] || 'jour',
    lumiere: lightOf(minute),
    soleil: actif ? soleilDe(minute) : 1,
    teinte: { ...TEINTES[phase] },
    voile: { ...VOILES[phase] },
    meteo: motMeteo(temps),
    temps,
    effet: effetDe(temps),
  };
}
/** Clé courte d'une lumière (pour savoir si elle a changé). */
export const cleLumiere = (l) => `${l.actif ? 1 : 0}|${l.phase}|${l.effet.genre || ''}|${l.effet.force}|${l.effet.vent}`;

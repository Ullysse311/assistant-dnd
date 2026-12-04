/* Unités de distance (QA joueur J-08 ; constat de production « vitesse en mètres alors que la table joue en pieds »).
   Préférence du compte prefs.units : 'auto' (selon la langue de l'interface : pieds en anglais, mètres en français),
   'ft' (toujours en pieds) ou 'm' (toujours en mètres). Le SRD et le moteur comptent en pieds ; l'affichage convertit
   comme le reste de l'appli : 5 ft = 1,5 m (1 ft = 0,3 m) et 1 mile = 1,5 km.
   Sans DOM ni API : utilisable par la logique testée sous Node. app.js appelle setUnits() quand les préférences changent. */
import { getLang } from './i18n.js';

export const UNITS = ['auto', 'ft', 'm'];
let pref = 'auto';
/** Applique la préférence du compte (valeur inconnue : 'auto'). */
export function setUnits(u) { pref = UNITS.includes(u) ? u : 'auto'; }
export const getUnits = () => pref;
/** Les distances s'affichent-elles en pieds pour cette langue ? */
export const usesFeet = (lang = getLang(), units = pref) => units === 'ft' || (units !== 'm' && lang === 'en');

/** Nombre à une décimale au format de la langue (« 1,5 » / « 1.5 »). */
const num = (n, lang) => { const r = Math.round(n * 10) / 10; return lang === 'en' ? String(r) : String(r).replace('.', ','); };
/** Valeur seule dans l'unité choisie (« 9 » pour 30 ft en mètres) ; sign : « +3 » / « −3 ». */
export function distNum(ft, { lang = getLang(), units = pref, sign = false } = {}) {
  const v = Number(ft) || 0;
  const abs = usesFeet(lang, units) ? String(Math.abs(v)) : num(Math.abs(v) * 0.3, lang);
  return sign ? `${v < 0 ? '−' : '+'}${abs}` : `${v < 0 ? '−' : ''}${abs}`;
}
/** Unité courte (« ft » ou « m »). */
export const distUnit = ({ lang = getLang(), units = pref } = {}) => (usesFeet(lang, units) ? 'ft' : 'm');
const NB = '\u00a0'; // espace insécable entre le nombre et l'unité (« 6/18 m » ne se coupe pas)
/** 30 → « 30 ft » ou « 9 m » ; o.sign : « +10 ft » / « +3 m » (espace insécable avant l'unité). */
export function dist(ft, o = {}) { return `${distNum(ft, o)}${NB}${distUnit(o)}`; }

/**
 * Texte de distance du SRD ou d'une fiche selon la préférence : « 90 feet » → « 27 m » ; « 80/320 ft » → « 24/96 m » ;
 * « 30 ft. » → « 30 ft » ; « 1 mile » → « 1,5 km » ; « 20/60 » (portée d'arme sans unité) → « 20/60 ft » ou « 6/18 m ».
 * Tout autre texte (« Self », « Touch », « 5 ft. radius »…) est renvoyé tel quel.
 */
export function distText(s, { lang = getLang(), units = pref } = {}) {
  const str = String(s ?? '').trim();
  if (!str) return '';
  const feet = usesFeet(lang, units);
  const mi = /^(\d+(?:[.,]\d+)?)\s*(miles?|mi\.?)$/i.exec(str);
  if (mi) { const n = Number(mi[1].replace(',', '.')); return feet ? `${num(n, lang)}${NB}${n > 1 ? 'miles' : 'mile'}` : `${num(n * 1.5, lang)}${NB}km`; }
  const m = /^(\d+(?:[.,]\d+)?)(?:\s*\/\s*(\d+(?:[.,]\d+)?))?\s*(feet|foot|ft\.?)?$/i.exec(str);
  if (!m) return str;
  const a = Number(m[1].replace(',', '.')), b = m[2] ? Number(m[2].replace(',', '.')) : null;
  if (feet) return `${a}${b !== null ? `/${b}` : ''}${NB}ft`;
  return `${num(a * 0.3, lang)}${b !== null ? `/${num(b * 0.3, lang)}` : ''}${NB}m`;
}

/**
 * Nom d'un trait du SRD qui porte sa distance (« Darkvision (120 ft.) » / « Vision dans le noir (36 m) ») : la distance
 * est séparée du nom (QA joueur J-24 : pas de « Darkvision (120 ft.) (Vision dans le noir (36 m)) »). Renvoie
 * { en, fr, ft } (ft : null s'il n'y a pas de distance).
 */
export function splitDistName(en, fr) {
  const re = /\s*\((\d+)\s*(?:ft\.?|feet)\)\s*$/i;
  const m = re.exec(String(en || ''));
  if (!m) return { en, fr, ft: null };
  return { en: String(en).replace(re, ''), fr: String(fr || '').replace(/\s*\(\s*\d+(?:[.,]\d+)?\s*(?:m|ft\.?)\s*\)\s*$/i, ''), ft: Number(m[1]) };
}

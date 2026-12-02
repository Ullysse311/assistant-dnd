/* Traductions : t('clé', {vars}) et formats (dates, nombres). Dictionnaires plats dans src/i18n/<langue>.js.
   Une valeur peut être un objet de pluriel { one, other } (choisi avec vars.n via Intl.PluralRules).
   t() renvoie du TEXTE ; dans du HTML, utiliser th() qui échappe le résultat. */
import fr from '../i18n/fr.js';
import en from '../i18n/en.js';
import { esc } from './util.js';

export const DICTS = { fr, en };
export const LANGS = ['fr', 'en'];
const LOCALES = { fr: 'fr-FR', en: 'en-GB' };
let lang = 'fr';
const listeners = new Set();
/** Clés demandées mais absentes (vérifiées par les tests). */
export const missing = new Set();

export const getLang = () => lang;
export const locale = () => LOCALES[lang] || lang;

/** Langue du navigateur si elle est prise en charge, sinon le français. */
export function detectLang() {
  for (const l of navigator.languages || [navigator.language || 'fr']) {
    const s = String(l).slice(0, 2).toLowerCase();
    if (LANGS.includes(s)) return s;
  }
  return 'fr';
}

export function setLang(l) {
  const next = LANGS.includes(l) ? l : 'fr';
  if (next === lang && document.documentElement.lang === next) return;
  lang = next;
  document.documentElement.lang = next;
  for (const fn of listeners) fn(next);
}
export const onLang = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };

function lookup(key) {
  const d = DICTS[lang];
  if (d && key in d) return d[key];
  if (key in fr) return fr[key];
  missing.add(key);
  return null;
}

/** Traduit une clé. vars : { nom: valeur } remplace {nom} ; vars.n choisit le pluriel. */
export function t(key, vars) {
  let v = lookup(key);
  if (v == null) return key;
  if (typeof v === 'object') {
    const n = Number(vars?.n ?? 0);
    const cat = new Intl.PluralRules(locale()).select(n);
    v = v[cat] ?? v.other ?? '';
  }
  if (vars) v = v.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? (k === 'n' && typeof vars.n === 'number' ? fmtNum(vars.n) : String(vars[k] ?? '')) : m));
  return v;
}
/** Version HTML de t() : le texte traduit ET les variables sont échappés. */
export const th = (key, vars) => esc(t(key, vars));
/** La clé existe-t-elle (pour des libellés facultatifs, propres à un thème par exemple) ? */
export const has = (key) => key in (DICTS[lang] || {}) || key in fr;

const toDate = (d) => (d instanceof Date ? d : new Date(d));
const DATE_STYLES = {
  short: { day: 'numeric', month: 'short' },
  medium: { day: 'numeric', month: 'short', year: 'numeric' },
  long: { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' },
  time: { hour: '2-digit', minute: '2-digit' },
  datetime: { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' },
};
/** Date localisée. style : short | medium | long | time | datetime, ou options Intl. */
export function fmtDate(d, style = 'medium') {
  if (d == null || d === '') return '';
  const x = toDate(d);
  if (Number.isNaN(x.getTime())) return String(d);
  return new Intl.DateTimeFormat(locale(), typeof style === 'string' ? DATE_STYLES[style] || DATE_STYLES.medium : style).format(x);
}
/** Nombre localisé (espaces insécables en français). */
export const fmtNum = (n, opts) => new Intl.NumberFormat(locale(), opts).format(Number(n) || 0);
/** Durée relative (« il y a 3 min », « dans 2 jours »). */
export function fmtRel(d, now = Date.now()) {
  const x = toDate(d).getTime();
  if (Number.isNaN(x)) return '';
  const s = Math.round((x - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' });
  const a = Math.abs(s);
  if (a < 45) return rtf.format(0, 'second');
  if (a < 2700) return rtf.format(Math.round(s / 60), 'minute');
  if (a < 64800) return rtf.format(Math.round(s / 3600), 'hour');
  if (a < 2160000) return rtf.format(Math.round(s / 86400), 'day');
  if (a < 26e6) return rtf.format(Math.round(s / 2592000), 'month');
  return rtf.format(Math.round(s / 31536000), 'year');
}

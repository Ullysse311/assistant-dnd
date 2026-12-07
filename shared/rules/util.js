/* Utilitaires purs du moteur de règles (aucune dépendance au DOM ni à Node). */

/** Erreur de saisie ou de règle : message en français, `code` facultatif pour la traduction côté client. */
export class RuleError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'RuleError';
    if (code) this.code = code;
  }
}
/** Lève une RuleError (utilisable dans une expression : `x || fail('…')`). */
export const fail = (message, code) => { throw new RuleError(message, code); };

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Échappement HTML. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Forme normalisée pour les comparaisons : minuscules, sans accents ni apostrophes, espaces simples. */
export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[’'`]/g, ' ').replace(/[^a-z0-9+\-=/.,: ]/g, ' ').replace(/\s+/g, ' ').trim();

// 2.13 (BK10) : nombre de tirages (identifiants, hasard) depuis le chargement ; le moteur incrémental ne garde jamais un
// calcul pendant lequel ce nombre a bougé (son résultat changerait d'un appel à l'autre).
let tirages = 0;
/** Nombre d'appels à uid() et rand() depuis le chargement du module (moteur incrémental). */
export const impuretes = () => tirages;

/** Identifiant court, unique en pratique (préfixe + horodatage + aléa). */
export const uid = (p = '') => { tirages++; return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); };

/** Copie profonde d'une donnée JSON (structuredClone si disponible). */
export function clone(o) {
  if (o === undefined) return undefined;
  const sc = globalThis.structuredClone;
  return typeof sc === 'function' ? sc(o) : JSON.parse(JSON.stringify(o));
}

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
/** Signe typographique (−) pour l'affichage. */
export const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
/** Signe ASCII (-) pour les expressions de dés. */
export const signAscii = (n) => (n >= 0 ? '+' : '-') + Math.abs(n);
/** Modificateur d'une valeur de caractéristique. */
export const mod = (score) => Math.floor(((Number(score) || 10) - 10) / 2);
export const pad = (n) => String(n).padStart(2, '0');
export const localIso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const today = (d = new Date()) => localIso(d).slice(0, 10);
export const plural = (n, one, many) => `${n} ${Math.abs(n) > 1 ? (many || one + 's') : one}`;
/** Pieds → mètres à la française (5 ft = 1,5 m). */
export const ftToM = (ft) => String(Math.round(ft * 0.3 * 10) / 10).replace('.', ',') + ' m';

export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!deepEqual(a[k], b[k])) return false;
  return true;
}

// ------------------------------------------------------------ hasard
let rng = null;
/** Remplace le générateur (tests, rejeu) : fn(n) → entier dans [1, n]. Sans argument : générateur par défaut. Renvoie l'ancien. */
export function setRng(fn) {
  const prev = rng;
  rng = typeof fn === 'function' ? fn : null;
  return prev;
}
/** Entier aléatoire uniforme dans [1, n] (crypto si disponible). */
export function rand(n) {
  tirages++;
  if (rng) return rng(n);
  const c = globalThis.crypto;
  if (c && c.getRandomValues) {
    const lim = Math.floor(0xffffffff / n) * n;
    const a = new Uint32Array(1);
    do { c.getRandomValues(a); } while (a[0] >= lim);
    return (a[0] % n) + 1;
  }
  return Math.floor(Math.random() * n) + 1;
}

// ------------------------------------------------------------ texte
/** Mini-Markdown sûr : on échappe d'abord, puis gras, italique, listes, paragraphes. */
export function md(text) {
  const lines = esc(text || '').split('\n');
  const out = [];
  let list = null;
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])_(\S(?:.*?\S)?)_(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])\*(\S(?:.*?\S)?)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>');
  for (const raw of lines) {
    const l = raw.trim();
    const li = /^(?:[-•*]|\d+\.)\s+(.*)$/.exec(l);
    if (li) { (list = list || []).push('<li>' + inline(li[1]) + '</li>'); continue; }
    if (list) { out.push('<ul>' + list.join('') + '</ul>'); list = null; }
    if (l) out.push('<p>' + inline(l) + '</p>');
  }
  if (list) out.push('<ul>' + list.join('') + '</ul>');
  return out.join('');
}

/** Hachage stable d'une chaîne (FNV-1a). */
export function hash(s) {
  let h = 2166136261;
  for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Taille en octets (UTF-8) d'une valeur JSON. */
export function bytes(v) {
  const j = JSON.stringify(v) || '';
  const TE = globalThis.TextEncoder;
  return TE ? new TE().encode(j).length : j.length * 2;
}
/** Coupe un tableau par le début pour qu'il tienne sous `max` octets (garde au moins un élément). */
export function fitBytes(arr, max) {
  const a = arr.slice();
  while (a.length > 1 && bytes(a) > max) a.splice(0, Math.max(1, Math.ceil(a.length / 10)));
  return a;
}

/** Valeur entière stricte (accepte « +5 », « 5 », « 5,0 »), sinon RuleError (message en français, ou en anglais si lang === 'en'). */
export function toInt(x, what, lang = 'fr') {
  const n = Number(String(x ?? '').replace(/[+\s]/g, '').replace(',', '.'));
  if (x === undefined || x === null || x === '') {
    fail(lang === 'en' ? `Missing value: ${what || 'number'}.` : `Valeur manquante : ${what || 'nombre'}.`, 'invalid-number');
  }
  if (!Number.isFinite(n) || !Number.isInteger(n)) {
    fail(lang === 'en' ? `"${x}" is not a valid ${what || 'number'}.` : `« ${x} » n’est pas un ${what || 'nombre'} valide.`, 'invalid-number');
  }
  return n;
}

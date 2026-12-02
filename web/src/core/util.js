/* Utilitaires génériques, sans DOM (repris de Tobin HQ src/00-util.js, en module ES et corrigés). */

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
/** Échappe une valeur pour l'insérer dans du HTML (texte ou valeur d'attribut entre guillemets). */
export const esc = (s) => String(s ?? '').replace(/[&<>"'`]/g, (c) => ESC[c]);

/** Normalise pour la recherche : minuscules, sans accents ni ponctuation. */
export const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[’'`]/g, ' ').replace(/[^a-z0-9+\-=/.,: ]/g, ' ').replace(/\s+/g, ' ').trim();

/** Identifiant aléatoire court (préfixe facultatif). */
export function uid(p = '') {
  const c = globalThis.crypto;
  if (c?.getRandomValues) {
    const a = new Uint8Array(9); c.getRandomValues(a);
    return p + Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
  }
  return p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}
export const clone = (o) => (o === undefined ? undefined : (globalThis.structuredClone ? structuredClone(o) : JSON.parse(JSON.stringify(o))));
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const sign = (n) => (n >= 0 ? '+' : '−') + Math.abs(n);
export const mod = (score) => Math.floor((score - 10) / 2);
export const pad = (n) => String(n).padStart(2, '0');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Joint des classes CSS en ignorant les valeurs fausses. */
export const cls = (...a) => a.flat().filter(Boolean).join(' ');

export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!deepEqual(a[k], b[k])) return false;
  return true;
}
export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.cancel = () => clearTimeout(t);
  return d;
}
/** Entier aléatoire uniforme dans [1, n] (crypto si disponible). */
export function rand(n) {
  const c = globalThis.crypto;
  if (c?.getRandomValues) {
    const lim = Math.floor(0x100000000 / n) * n;
    const a = new Uint32Array(1);
    do { c.getRandomValues(a); } while (a[0] >= lim);
    return (a[0] % n) + 1;
  }
  return Math.floor(Math.random() * n) + 1;
}
/** Hachage stable (FNV-1a 32 bits) d'une chaîne. */
export function hash(s) {
  let h = 2166136261;
  for (const ch of String(s)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** Initiales d'un nom (« Tobin Lefty Sinistrel » → « TS »). */
export function initials(name) {
  const w = String(name || '').replace(/[«»"“”‘’'(),.]/g, ' ').split(/\s+/).filter((x) => /^\p{L}/u.test(x));
  if (!w.length) return '?';
  return (w[0][0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}

/** Lecture/écriture JSON sûre dans localStorage (aucune exception, quota compris). */
export const ls = {
  get(k, def = null) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch (e) { /* stockage indisponible */ } },
};

/** Lanceur de dés : « 2d6+3 », « d20 », « 1d8+1d6-1 ». Renvoie null si l'expression est invalide. */
export function rollExpr(expr, rnd = rand) {
  const src = String(expr || '').toLowerCase().replace(/\s+/g, '').replace(/−/g, '-');
  if (!src || src.length > 60 || !/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(src)) return null;
  const terms = src.match(/[+-]?(\d*d\d+|\d+)/g) || [];
  let total = 0; const parts = []; let nat = null; let dice = 0;
  for (const t of terms) {
    const s = t[0] === '-' ? -1 : 1;
    const body = t.replace(/^[+-]/, '');
    const m = /^(\d*)d(\d+)$/.exec(body);
    if (m) {
      const n = Math.min(Number(m[1] || 1), 50), f = Number(m[2]);
      if (!n || !f || f > 1000) return null;
      const rolls = Array.from({ length: n }, () => rnd(f));
      dice += n;
      if (f === 20 && n === 1 && nat === null) nat = rolls[0];
      total += s * rolls.reduce((a, b) => a + b, 0);
      parts.push(`${s < 0 ? '−' : parts.length ? '+' : ''}${n}d${f} [${rolls.join(', ')}]`);
    } else {
      total += s * Number(body);
      parts.push(`${s < 0 ? '−' : '+'}${body}`);
    }
  }
  if (!dice) return null;
  return { expr: src, total, detail: parts.join(' '), nat };
}

/**
 * Mini-Markdown sûr : on échappe d'abord, puis titres (### ou ####), gras, italique, code, listes
 * (puces et numérotées), liens http(s) ou internes (#/…) et paragraphes. Aucun HTML brut n'est accepté.
 */
export function md(text) {
  const lines = esc(text || '').split('\n');
  const out = [];
  let list = null; let kind = '';
  const inline = (s) => s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])_(\S(?:.*?\S)?)_(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])\*(\S(?:.*?\S)?)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\(((?:https?:\/\/|#\/)[^\s)]+)\)/g, (m, label, url) => `<a href="${url}"${url[0] === '#' ? '' : ' target="_blank" rel="noopener noreferrer"'}>${label}</a>`);
  const flush = () => { if (list) { out.push(`<${kind}>${list.join('')}</${kind}>`); list = null; } };
  for (const raw of lines) {
    const l = raw.trim();
    const ul = /^[-•*]\s+(.*)$/.exec(l), ol = /^\d+[.)]\s+(.*)$/.exec(l);
    if (ul || ol) {
      const k = ul ? 'ul' : 'ol';
      if (list && kind !== k) flush();
      if (!list) { list = []; kind = k; }
      list.push('<li>' + inline((ul || ol)[1]) + '</li>');
      continue;
    }
    flush();
    if (!l) continue;
    const h = /^(#{1,4})\s+(.*)$/.exec(l);
    if (h) { const lvl = Math.min(4, h[1].length + 2); out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`); continue; }
    out.push('<p>' + inline(l) + '</p>');
  }
  flush();
  return out.join('');
}

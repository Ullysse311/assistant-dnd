/* Utilitaires génériques, sans DOM (repris de Tobin HQ src/00-util.js, en module ES et corrigés). */

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' };
/** Échappe une valeur pour l'insérer dans du HTML (texte ou valeur d'attribut entre guillemets). */
export const esc = (s) => String(s ?? '').replace(/[&<>"'`]/g, (c) => ESC[c]);
const UNESC = Object.fromEntries(Object.entries(ESC).map(([k, v]) => [v, k]));
/** Inverse de esc() (texte déjà échappé → texte brut). */
export const unesc = (s) => String(s ?? '').replace(/&(?:amp|lt|gt|quot|#39|#96);/g, (c) => UNESC[c]);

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
/** Appel différé ; d.cancel() l'annule, d.flush() l'exécute tout de suite s'il est en attente. */
export function debounce(fn, ms) {
  let t = null, last = null;
  const d = (...a) => { last = a; clearTimeout(t); t = setTimeout(() => { t = null; fn(...a); }, ms); };
  d.cancel = () => { clearTimeout(t); t = null; };
  d.flush = () => { if (t !== null) { clearTimeout(t); t = null; fn(...last); } };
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

/**
 * Mini-Markdown sûr : on échappe d'abord, puis titres (### ou ####), gras, italique, code, listes
 * (puces et numérotées), liens http(s) ou internes (#/…), liens d'entrée [[entry:ID|libellé]] et paragraphes.
 * Aucun HTML brut n'est accepté. o : { entryHref(id) → URL, linkLabel (libellé d'un [[entry:ID]] sans libellé),
 * titleOf(id) → titre réel de la fiche (texte brut, échappé ici) pour un [[entry:ID]] sans libellé, sinon linkLabel,
 * srdHref(genre, id) → URL d'une règle « [[srd:genre:id|libellé]] », refOf(nom) → { href, kind, id } | null : règle
 * du même nom pour un « [[Nom]] » resté sans fiche (lien avec data-srd « genre:id », aperçu au survol) }
 */
export function md(text, o = {}) {
  // lignes bornées : un texte piégé ne doit pas figer l'onglet de tous les membres
  const lines = esc(String(text || '').slice(0, 200000)).split('\n').map((l) => (l.length > 8000 ? l.slice(0, 8000) + '…' : l));
  const out = [];
  let list = null; let kind = '';
  const inline = (s) => s
    .replace(/(?:`|&#96;)([^`\n]{1,400}?)(?:`|&#96;)/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]{1,400}?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])_([^_\s](?:[^_\n]{0,400}[^_\s])?)_(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])\*([^*\s](?:[^*\n]{0,400}[^*\s])?)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>')
    .replace(/\[\[entry:([A-Za-z0-9_-]{4,40})(?:\|([^\]\n]{1,200}))?\]\]/g, (m, id, label) => {
      let text = label;
      if (!text) { let real = ''; try { real = o.titleOf ? String(o.titleOf(id) || '') : ''; } catch (e) { real = ''; } text = real ? esc(real.slice(0, 200)) : ''; }
      return o.entryHref ? `<a class="elink" href="${esc(o.entryHref(id))}">${text || esc(o.linkLabel || '↗')}</a>` : text;
    })
    // [[srd:genre:id|libellé]] : une règle précise (version de la campagne ou contenu maison)
    .replace(/\[\[srd:([a-z]{2,20}):([A-Za-z0-9_.-]{1,80})(?:\|([^\]\n]{1,200}))?\]\]/g, (m, kind, id, label) => {
      let url = null; try { url = o.srdHref ? o.srdHref(kind, id) : null; } catch (e) { url = null; }
      const text = label || id;
      return url ? `<a class="elink srd" href="${esc(url)}" data-srd="${kind}:${id}">${text}</a>` : `<span class="elink srd">${text}</span>`;
    })
    // [[Nom]] sans fiche correspondante (le serveur n'a pas pu le lier) : la règle du même nom s'il y en a une,
    // sinon le nom seul, souligné en pointillés
    .replace(/\[\[([^[\]\n|:]{1,120})\]\]/g, (m, label) => {
      let r = null; try { r = o.refOf ? o.refOf(unesc(label)) : null; } catch (e) { r = null; }
      return r?.href ? `<a class="elink srd" href="${esc(r.href)}" data-srd="${esc(`${r.kind}:${r.id}`)}">${label}</a>` : `<span class="elink missing">${label}</span>`;
    })
    .replace(/\[([^\]\n]{1,300})\]\(((?:https?:\/\/|#\/)[^\s)]{1,2000})\)/g, (m, label, url) => `<a href="${url}"${url[0] === '#' ? '' : ' target="_blank" rel="noopener noreferrer"'}>${label}</a>`);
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

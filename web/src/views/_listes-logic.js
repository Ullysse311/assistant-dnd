/* Listes de fiches de règles (logique pure, testée dans test/web/listes.test.js) : sorts préparés, achats prévus,
   monstres de la soirée… Une liste est une entrée de type « list » : data.items = [{ k, id, n, fr, note? }] (genre et id
   de la référence de la campagne, noms anglais et français gardés pour l'export et si la fiche disparaît).
   Export Markdown (groupé par genre) et CSV (séparateur « ; » en français pour les tableurs, « , » en anglais). */

export const LIST_MAX = 300;
export const NOTE_MAX = 200;
/** Ordre des genres dans un export (les autres à la suite, dans l'ordre d'arrivée). */
const KIND_ORDER = ['sort', 'monstre', 'objet', 'equipement', 'aptitude', 'don', 'classe', 'sousclasse', 'espece', 'historique', 'etat', 'action', 'regle', 'glossaire', 'maitrise', 'propriete', 'poison', 'outil'];

const str = (v, max) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);

/** Éléments valides d'une liste (entrée ou data), sans doublon. */
export function listItems(x) {
  const raw = Array.isArray(x?.data?.items) ? x.data.items : Array.isArray(x?.items) ? x.items : [];
  const seen = new Set();
  const out = [];
  for (const it of raw) {
    if (!it || typeof it !== 'object' || !it.k || !it.id) continue;
    const key = `${it.k}:${it.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const o = { k: str(it.k, 30), id: str(it.id, 120), n: str(it.n, 160), fr: str(it.fr, 160) };
    if (it.note) o.note = str(it.note, NOTE_MAX);
    out.push(o);
  }
  return out.slice(0, LIST_MAX);
}
export const hasItem = (items, k, id) => items.some((it) => it.k === k && it.id === id);
/** Ajoute une fiche (sans doublon ; refus au-delà de LIST_MAX : renvoie null). */
export function addItem(items, it) {
  if (hasItem(items, it.k, it.id)) return items;
  if (items.length >= LIST_MAX) return null;
  return [...items, { k: str(it.k, 30), id: str(it.id, 120), n: str(it.n, 160), fr: str(it.fr, 160) }];
}
export const removeItem = (items, k, id) => items.filter((it) => !(it.k === k && it.id === id));
export function setNote(items, k, id, note) {
  const n = str(note, NOTE_MAX);
  return items.map((it) => {
    if (it.k !== k || it.id !== id) return it;
    const { note: _old, ...rest } = it;
    return n ? { ...rest, note: n } : rest;
  });
}
/** Déplace une fiche d'un cran (dir = -1 vers le haut, 1 vers le bas). */
export function moveItem(items, k, id, dir) {
  const i = items.findIndex((it) => it.k === k && it.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= items.length) return items;
  const a = items.slice();
  [a[i], a[j]] = [a[j], a[i]];
  return a;
}

/** Groupes [genre, éléments] dans l'ordre des genres. */
export function groupByKind(items) {
  const m = new Map();
  for (const it of items) { if (!m.has(it.k)) m.set(it.k, []); m.get(it.k).push(it); }
  const rank = (k) => { const i = KIND_ORDER.indexOf(k); return i < 0 ? 99 : i; };
  return [...m.entries()].sort((a, b) => rank(a[0]) - rank(b[0]));
}

/** Nom affiché : « Boule de feu (Fireball) » en français, « Fireball » en anglais. */
export function displayName(it, lang = 'fr') {
  if (lang === 'fr' && it.fr && it.fr !== it.n) return `${it.fr} (${it.n})`;
  return it.n || it.fr || it.id;
}
const mdEsc = (s) => String(s ?? '').replace(/([\\`*_[\]<>|#])/g, '\\$1');

/**
 * Markdown d'une liste. o : { title, lang, kindLabel(k) → « Sorts », sub(it) → « Niveau 3 · Évocation », date, count(n) }.
 */
export function toMarkdown(items, o = {}) {
  const lang = o.lang || 'fr';
  const lines = [`# ${mdEsc(o.title || '')}`.trim()];
  if (o.meta) lines.push('', `*${mdEsc(o.meta)}*`);
  for (const [k, group] of groupByKind(items)) {
    lines.push('', `## ${mdEsc(o.kindLabel ? o.kindLabel(k) : k)}`, '');
    for (const it of group) {
      const sub = o.sub ? o.sub(it) : '';
      lines.push(`- **${mdEsc(displayName(it, lang))}**${sub ? ` · ${mdEsc(sub)}` : ''}${it.note ? ` · ${mdEsc(it.note)}` : ''}`);
    }
  }
  return lines.join('\n') + '\n';
}

/** Cellule CSV (guillemets si besoin, formules neutralisées pour les tableurs). */
export function csvCell(v, sep = ',') {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return s.includes(sep) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
/** CSV d'une liste : en-têtes dans la langue ; BOM UTF-8 pour les tableurs. o : { lang, kindLabel, sub, headers }. */
export function toCsv(items, o = {}) {
  const lang = o.lang || 'fr';
  const sep = lang === 'fr' ? ';' : ',';
  const head = o.headers || (lang === 'fr' ? ['Genre', 'Nom', 'Nom anglais', 'Nom français', 'Détails', 'Note'] : ['Kind', 'Name', 'English name', 'French name', 'Details', 'Note']);
  const rows = [head];
  for (const [k, group] of groupByKind(items)) {
    for (const it of group) rows.push([o.kindLabel ? o.kindLabel(k) : k, lang === 'fr' ? it.fr || it.n : it.n || it.fr, it.n, it.fr, o.sub ? o.sub(it) : '', it.note || '']);
  }
  return '﻿' + rows.map((r) => r.map((c) => csvCell(c, sep)).join(sep)).join('\r\n') + '\r\n';
}

/** Nom de fichier sûr : « Sorts préparés » → « sorts-prepares.md ». */
export function fileName(title, ext) {
  const base = String(title || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'liste';
  return `${base}.${ext}`;
}

/** Listes où l'on peut écrire (les miennes, ou partagées en écriture), et celles qui contiennent déjà la fiche. */
export function writableLists(lists) { return (lists || []).filter((l) => l.canWrite && !l.deletedAt); }
export const listsWith = (lists, k, id) => (lists || []).filter((l) => hasItem(listItems(l), k, id));

/* Tables aléatoires du MJ : logique pure (sans DOM), partagée par l'appli (web/src/views/_tables.js) et le connecteur
   Claude (server/mcp/v3.js), testée par test/web/tables-mj.test.js.
   Une table est une entrée de type « table » : { title, data: { rows: [{ text, w }] } } (w = poids, 1 par défaut).
   - Saisie : une ligne par résultat ; « 1-3 | texte » ou « 4 : texte » donne une plage (poids = taille de la plage),
     sinon chaque ligne pèse 1. Le dé de la table est la somme des poids (d6, d20, d100…).
   - Tirage : dés dans le texte (« 2d6 gobelins » → « **7** (2d6) gobelins ») et tables imbriquées « [[Autre table]] »
     (par titre, sans tenir compte des majuscules ni des accents ; 5 niveaux au plus, pas de boucle). */

export const MAX_ROWS = 200;
export const MAX_DEPTH = 5;
export const FORMAT = 'grimoire-tables';

const RANGE = /^\s*(\d{1,4})(?:\s*[-–—]\s*(\d{1,4}))?\s*[|:\t]\s*(.+)$/;
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Lignes saisies → [{ text, w }] (lignes vides ignorées, MAX_ROWS au plus). */
export function parseRows(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = RANGE.exec(line);
    if (m) {
      const a = Number(m[1]);
      const b = m[2] != null ? Number(m[2]) : a;
      out.push({ text: m[3].trim(), w: Math.max(1, Math.min(1000, Math.abs(b - a) + 1)) });
    } else out.push({ text: line.replace(/^[-*•]\s+/, ''), w: 1 });
    if (out.length >= MAX_ROWS) break;
  }
  return out;
}

/** Plages de chaque ligne : [{ from, to, text, w }] dans l'ordre. */
export function ranges(rows) {
  let at = 1;
  return (rows || []).map((r) => { const w = Math.max(1, Number(r.w) || 1); const x = { from: at, to: at + w - 1, text: r.text, w }; at += w; return x; });
}

/** [{ text, w }] → texte de saisie : plages si un poids diffère de 1, sinon une ligne par résultat. */
export function formatRows(rows) {
  const list = rows || [];
  if (list.every((r) => (Number(r.w) || 1) === 1)) return list.map((r) => r.text).join('\n');
  return ranges(list).map((r) => `${r.from === r.to ? r.from : `${r.from}-${r.to}`} | ${r.text}`).join('\n');
}

/** Dé de la table (somme des poids). */
export const dieOf = (rows) => (rows || []).reduce((a, r) => a + Math.max(1, Number(r.w) || 1), 0);

const DICE = /\b(\d{0,2})d(\d{1,3})(?:\s*([+-])\s*(\d{1,3}))?\b/gi;
/** Remplace chaque expression de dés du texte par son résultat (« **7** (2d6) »). */
export function rollDiceIn(text, rng = Math.random) {
  return String(text || '').replace(DICE, (all, n, s, sign, k) => {
    const count = Math.max(1, Math.min(50, Number(n) || 1));
    const sides = Number(s);
    if (![2, 3, 4, 6, 8, 10, 12, 20, 100].includes(sides)) return all;
    let t = 0;
    for (let i = 0; i < count; i++) t += 1 + Math.floor(rng() * sides);
    if (sign) t += (sign === '-' ? -1 : 1) * Number(k);
    return `**${t}** (${all.replace(/\s+/g, '')})`;
  });
}

/** Table par titre parmi tables (insensible à la casse et aux accents). */
export const findTable = (tables, title) => (tables || []).find((t) => fold(t.title) === fold(title)) || null;

/**
 * Tire une ligne : { roll, die, row: { from, to, text }, text } ; text = texte final (dés et tables imbriquées résolus).
 * tables : toutes les tables (pour [[Autre table]]). null si la table est vide.
 */
export function rollTable(table, { tables = [], rng = Math.random, depth = 0, seen = new Set() } = {}) {
  const rows = table?.data?.rows || [];
  const die = dieOf(rows);
  if (!die) return null;
  const roll = 1 + Math.floor(rng() * die);
  const row = ranges(rows).find((r) => roll >= r.from && roll <= r.to);
  const chain = new Set([...seen, fold(table.title)]);
  const text = rollDiceIn(String(row.text).replace(/\[\[([^\]]{1,120})\]\]/g, (all, name) => {
    const sub = findTable(tables, name);
    if (!sub || depth + 1 >= MAX_DEPTH || chain.has(fold(sub.title))) return name;
    const r = rollTable(sub, { tables, rng, depth: depth + 1, seen: chain });
    return r ? r.text : name;
  }), rng);
  return { roll, die, row: { from: row.from, to: row.to, text: row.text }, text };
}

/** Fichier d'export : { format, version, tables: [{ title, rows }] }. */
export const exportTables = (tables) => ({ format: FORMAT, version: 1, tables: (tables || []).map((t) => ({ title: t.title, rows: (t.data?.rows || []).map((r) => ({ text: r.text, w: Math.max(1, Number(r.w) || 1) })) })) });

/** Lecture d'un fichier d'import (JSON au format ci-dessus, ou liste de tables) ; erreur code 'json' | 'format'. */
export function readTables(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { const e = /** @type {Error & { code?: string }} */ (new Error('json')); e.code = 'json'; throw e; }
  const list = Array.isArray(raw) ? raw : raw?.tables;
  if (!Array.isArray(list) || !list.length) { const e = /** @type {Error & { code?: string }} */ (new Error('format')); e.code = 'format'; throw e; }
  const out = list.slice(0, 100).map((t) => ({
    title: String(t?.title || '').trim().slice(0, 200),
    rows: (Array.isArray(t?.rows) ? t.rows : []).slice(0, MAX_ROWS).map((r) => (typeof r === 'string' ? { text: r.trim(), w: 1 } : { text: String(r?.text || '').trim(), w: Math.max(1, Math.min(1000, Number(r?.w) || 1)) })).filter((r) => r.text),
  })).filter((t) => t.title && t.rows.length);
  if (!out.length) { const e = /** @type {Error & { code?: string }} */ (new Error('format')); e.code = 'format'; throw e; }
  return out;
}

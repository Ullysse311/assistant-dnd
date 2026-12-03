/* Équipe « Mon espace » : logique pure (sans DOM ni API), testée par test/web/espace.test.js.
   Notes rapides (titre, mots-clés #tag, liens @Nom / #lieu), passages, collections personnalisables
   (modèles, champs, tri), rappels, liens externes sûrs. */

import { rollMods, normalizeSheet } from '../../../shared/rules/index.js';

/** Forme normalisée pour comparer des titres : minuscules, sans accents ni ponctuation. */
export const normTitle = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[’'`«»"“”]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const sameTitle = (a, b) => !!normTitle(a) && normTitle(a) === normTitle(b);

/** Titre d'une note : sa première ligne non vide, sans liens techniques, coupée à 80 caractères. */
export function noteTitle(body, max = 80) {
  const line = String(body ?? '').split('\n').map((l) => l.trim()).find(Boolean) || '';
  const clean = line.replace(/\[\[entry:[A-Za-z0-9_-]+\|([^\]]+)\]\]/g, '$1').replace(/\[\[entry:[A-Za-z0-9_-]+\]\]/g, '').replace(/^#{1,4}\s+/, '').replace(/[*_`]/g, '').trim();
  return clean.length > max ? clean.slice(0, max - 1).trim() + '…' : clean;
}

const TAG_RE = /(^|[\s(,;])#([\p{L}\p{N}][\p{L}\p{N}_-]{1,39})/gu;
/** Mots-clés #tag d'un texte (minuscules, uniques, dans l'ordre). Les liens [[entry:…]] ne comptent pas. */
export function extractTags(body) {
  const text = String(body ?? '').replace(/\[\[entry:[^\]]*\]\]/g, ' ');
  const out = [];
  for (const m of text.matchAll(TAG_RE)) { const tag = m[2].toLowerCase(); if (!out.includes(tag)) out.push(tag); }
  return out;
}

/**
 * Déclencheur de suggestion sous le curseur : « @Lio » (PNJ) ou « #Ber » (lieu ou mot-clé).
 * Renvoie { kind: '@' | '#', start, end, query } ou null.
 */
export function findTrigger(text, caret = String(text ?? '').length) {
  const s = String(text ?? '').slice(0, caret);
  const m = /(^|[\s(,;])([@#])([\p{L}\p{N}][\p{L}\p{N}'’_-]{0,39})$/u.exec(s);
  if (!m) return null;
  const start = caret - m[3].length - 1;
  return { kind: m[2], start, end: caret, query: m[3] };
}

/** Remplace dans le texte le jeton [start, end) par value (et renvoie aussi la nouvelle position du curseur). */
export function replaceToken(text, start, end, value) {
  const s = String(text ?? '');
  const next = s.slice(0, start) + value + s.slice(end);
  return { text: next, caret: start + value.length };
}

/**
 * Transforme les jetons liés en liens d'entrée : links = { '@Lionel': 'id12chars', '#Beregost': 'id…' }
 * → « [[entry:id|Lionel]] ». Les jetons non liés restent tels quels (#tag reste un mot-clé).
 */
export function applyLinks(text, links = {}) {
  let out = String(text ?? '');
  const keys = Object.keys(links || {}).filter((k) => links[k]).sort((a, b) => b.length - a.length);
  for (const k of keys) {
    const label = k.slice(1);
    const re = new RegExp(`(^|[\\s(,;])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_-])`, 'gu');
    out = out.replace(re, (m, pre) => `${pre}[[entry:${links[k]}|${label}]]`);
  }
  return out;
}

/** Paragraphes d'un texte (séparés par une ligne vide ; une liste reste d'un bloc). */
export function paragraphs(body) {
  return String(body ?? '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
}

/** Lien externe sûr (http ou https seulement), sinon ''. */
export function safeUrl(url) {
  const s = String(url ?? '').trim();
  if (!s) return '';
  const withProto = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withProto);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch (e) { return ''; }
}
/** Nom d'hôte lisible d'une URL (« dndbeyond.com »). */
export function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } }

/** État d'un rappel par rapport à maintenant : 'done' | 'late' | 'today' | 'soon' (7 jours) | 'later' | 'none'. */
export function dueState(rem, now = Date.now()) {
  if (rem?.done) return 'done';
  const s = String(rem?.due || '');
  if (!s) return 'none';
  const dateOnly = s.length <= 10;
  const t = Date.parse(dateOnly ? s + 'T00:00:00' : s);
  if (Number.isNaN(t)) return 'none';
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const start = d0.getTime(), end = start + 864e5;
  if (dateOnly ? t < start : t < now) return 'late';
  if (t < end) return 'today';
  if (t < end + 6 * 864e5) return 'soon';
  return 'later';
}

// ------------------------------------------------------------ collections
/**
 * Modèles de collection. Champ : { key, type: text|number|rating|select|date|longtext, main?, max?, options? }.
 * Les libellés des champs des modèles sont traduits à l'affichage (clé espace.col.f.<key>), ceux des champs
 * personnalisés sont saisis par le joueur ({ label }).
 */
export const COLLECTION_TEMPLATES = Object.freeze([
  { id: 'lefty', icon: 'boot', fields: [
    { key: 'piece', type: 'text', main: true }, { key: 'proprietaire', type: 'text' }, { key: 'lieu', type: 'text' },
    { key: 'etat', type: 'select', options: ['neuve', 'bon', 'usee', 'trouee', 'reprisee', 'lambeaux', 'calcinee'] },
    { key: 'odeurNiv', type: 'rating', max: 5 }, { key: 'matiere', type: 'text' },
    { key: 'taille', type: 'select', options: ['Tiny', 'Small', 'Medium', 'Large', 'Huge'] },
    { key: 'valeur', type: 'text' },
    { key: 'statut', type: 'select', options: ['bourse', 'portee', 'exposee', 'echangee', 'perdue', 'rendue'] },
  ] },
  { id: 'trophees', icon: 'trophy', fields: [
    { key: 'trophee', type: 'text', main: true }, { key: 'creature', type: 'text' }, { key: 'lieu', type: 'text' }, { key: 'date', type: 'date' }, { key: 'fierte', type: 'rating', max: 5 },
  ] },
  { id: 'cicatrices', icon: 'scar', fields: [
    { key: 'cicatrice', type: 'text', main: true }, { key: 'emplacement', type: 'text' }, { key: 'cause', type: 'text' }, { key: 'date', type: 'date' }, { key: 'fierte', type: 'rating', max: 5 },
  ] },
  { id: 'baguettes', icon: 'bread', fields: [
    { key: 'baguette', type: 'text', main: true }, { key: 'boulangerie', type: 'text' }, { key: 'lieu', type: 'text' }, { key: 'croustillance', type: 'rating', max: 5 }, { key: 'prix', type: 'text' }, { key: 'date', type: 'date' },
  ] },
  { id: 'vide', icon: 'star', fields: [{ key: 'nom', type: 'text', main: true }] },
]);
export const FIELD_TYPES = ['text', 'longtext', 'number', 'rating', 'select', 'date'];
const KNOWN = new Map(COLLECTION_TEMPLATES.flatMap((t) => t.fields.map((f) => [f.key, f])));
// champs de l'import Tobin HQ (Registre) : l'odeur décrite en mots, et son niveau 1-5
KNOWN.set('odeur', { key: 'odeur', type: 'text' });

/** Clé de champ à partir d'un libellé saisi (« Pointure » → « pointure »). */
export const fieldKey = (label) => normTitle(label).replace(/\s+/g, '_').slice(0, 32) || 'champ';

/**
 * Définition des champs d'une collection : data.schema si présent, sinon déduite de data.fields (clés connues),
 * en garantissant un champ principal (le premier).
 */
export function fieldDefs(collection) {
  const d = collection?.data || {};
  let defs;
  if (Array.isArray(d.schema) && d.schema.length) {
    defs = d.schema.filter((f) => f && f.key).map((f) => ({ ...(KNOWN.get(f.key) || {}), ...f, type: FIELD_TYPES.includes(f.type) ? f.type : (KNOWN.get(f.key)?.type || 'text') }));
  } else {
    const keys = Array.isArray(d.fields) ? d.fields.map(String) : [];
    defs = keys.map((k) => ({ ...(KNOWN.get(k) || { key: k, type: 'text', label: k }) }));
    // Registre importé : « odeur » (mots) suivie de son niveau 1-5
    const i = keys.indexOf('odeur');
    if (i >= 0 && !keys.includes('odeurNiv')) defs.splice(i + 1, 0, { ...KNOWN.get('odeurNiv') });
  }
  if (!defs.length) defs = [{ key: 'nom', type: 'text', main: true }];
  if (!defs.some((f) => f.main)) defs[0] = { ...defs[0], main: true };
  else defs = defs.map((f, i) => ({ ...f, main: f.main && defs.findIndex((x) => x.main) === i }));
  return defs;
}
export const mainField = (defs) => defs.find((f) => f.main) || defs[0];

/** Données d'une nouvelle collection à partir d'un modèle. */
export function templateData(tplId) {
  const t = COLLECTION_TEMPLATES.find((x) => x.id === tplId) || COLLECTION_TEMPLATES.at(-1);
  return { fields: t.fields.map((f) => f.key), schema: t.fields.map((f) => ({ ...f })), icon: t.icon, template: t.id };
}

/** Numéro suivant d'une pièce (n° 1, 2, 3…). */
export const nextNumber = (items) => (items || []).reduce((m, x) => Math.max(m, Number(x?.data?.n) || 0), 0) + 1;

/** Valeur d'option correspondant à une saisie libre (identifiant, ou libellé dans une des langues). */
export function matchOption(value, options = [], labels = {}) {
  if (value == null || value === '') return null;
  if (options.includes(value)) return value;
  const n = normTitle(value);
  return options.find((o) => normTitle(o) === n || Object.values(labels[o] || {}).some((l) => normTitle(l) === n)) || null;
}

/** Tri des pièces d'une collection : recent | number | title | <clé d'un champ note ou nombre>. */
export function sortItems(items, sort = 'recent', defs = []) {
  const list = (items || []).slice();
  const num = (x, k) => Number(x?.data?.[k]) || 0;
  if (sort === 'number') return list.sort((a, b) => num(a, 'n') - num(b, 'n'));
  if (sort === 'title') return list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' }));
  const f = defs.find((x) => x.key === sort);
  if (f && (f.type === 'rating' || f.type === 'number')) return list.sort((a, b) => num(b, f.key) - num(a, f.key));
  if (f) return list.sort((a, b) => String(a.data?.[f.key] ?? '').localeCompare(String(b.data?.[f.key] ?? '')));
  return list.sort((a, b) => (num(b, 'n') - num(a, 'n')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

/** Filtre texte sur le titre, le texte et toutes les valeurs. */
export function matchItem(item, q) {
  const n = normTitle(q);
  if (!n) return true;
  const hay = normTitle([item.title, item.body, ...Object.values(item.data || {}).map((v) => (typeof v === 'object' ? '' : v))].join(' '));
  return n.split(' ').every((w) => hay.includes(w));
}

// ------------------------------------------------------------ fiche
/** Caractéristiques de départ proposées (tableau standard 2024). */
export const STANDARD_ARRAY = Object.freeze([15, 14, 13, 12, 10, 8]);

/** Pips d'une ressource : [true (disponible) … false (dépensé)]. */
export const pips = (max, used) => Array.from({ length: Math.max(0, Math.min(40, Number(max) || 0)) }, (_, i) => i < (Number(max) || 0) - (Number(used) || 0));

/** Mode d'affichage d'une fiche : 'light' (suivi léger) ou 'full'. */
export function trackingMode(sheet) {
  if (sheet?.tracking === 'light' || sheet?.tracking === 'full') return sheet.tracking;
  return Array.isArray(sheet?.classes) && sheet.classes.length ? 'full' : 'light';
}

/** Dés d'Attaque sournoise d'un roublard (« 2d6 ») d'après classStats, ou ''. */
export const sneakDice = (derived) => derived?.classStats?.rogue?.sneakAttack || '';

/** Expression de dégâts critiques : dés doublés (« 1d6+4 » → « 2d6+4 »). */
export function critExpr(expr) {
  return String(expr || '').replace(/(\d*)d(\d+)/g, (m, n, f) => `${(Number(n) || 1) * 2}d${f}`);
}

/**
 * Effets de la fiche sur un d20 (SRD 5.2.1), calculés par le moteur (shared/rules/effects.js rollMods) : Chance halfeline,
 * états (Poisoned, Prone, Restrained, Blinded, Invisible et Incapacitated à l'initiative, échec automatique des
 * sauvegardes de For et Dex sous Paralyzed, Petrified, Stunned, Unconscious…), aptitudes (Danger Sense, Feral Instinct,
 * Remarkable Athlete, Gnomish Cunning…), armure sans formation, épuisement à part (d20malus).
 * kind : attack | check | save | death | init | d20 ; o : { ability, skill, proficient, weapon, adv, dis (demandés) }.
 * Ce qui dépend de la situation reste au joueur (choix Avantage / Désavantage) : voir hints.
 * Renvoie { adv, dis, cancelled, autoFail, luck, why: [ids], advWhy, disWhy, failWhy, hints }.
 */
export function d20Mods(sheet, kind, o = {}) {
  let m = null;
  try { m = rollMods(normalizeSheet(sheet), { kind, ability: o.ability, skill: o.skill, proficient: o.proficient, weapon: o.weapon, adv: !!o.adv, dis: !!o.dis }); } catch (e) { m = null; }
  if (!m) return { adv: !!o.adv && !o.dis, dis: !!o.dis && !o.adv, cancelled: false, autoFail: false, luck: false, why: [], advWhy: [], disWhy: [], failWhy: [], hints: [] };
  const why = [...m.advWhy, ...m.disWhy, ...m.failWhy].map((w) => w.id);
  return { adv: m.adv, dis: m.dis, cancelled: m.cancelled, autoFail: m.autoFail, luck: m.luck, why, advWhy: m.advWhy, disWhy: m.disWhy, failWhy: m.failWhy, hints: m.hints };
}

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

// ------------------------------------------------------------ collections (registres personnels v2, chantier E)
/**
 * Modèles de collection (« registres »). Champ : { key, type, main?, max?, half?, options?, kinds? }.
 * Types (FIELD_TYPES) : text, longtext, number, rating (note ; half : demi-étoiles), select (liste), date,
 * entry (lien vers une fiche de la base commune, kinds : types proposés), person (nom, avec suggestions),
 * qty (quantité entière), money (montant, stocké en pièces de cuivre), choice (segments, peu d'options).
 * Les libellés des champs des modèles sont traduits à l'affichage (clé espace.col.f.<key>), ceux des champs
 * personnalisés sont saisis par le joueur ({ label }). Les options des modèles aussi (espace.col.o.<key>.<option>).
 * Réglages d'un modèle (copiés dans data à la création, modifiables ensuite) :
 *   groupBy (regroupement « par adresse »), summary { sum, avg, best } (synthèse en tête),
 *   stock { field, sign } (lien facultatif avec une réserve du personnage : +N à chaque visite, −N à chaque don),
 *   companion (modèle d'un registre lié créé en même temps), legacy (plus proposé, toujours lu).
 * Aucune règle de jeu ici : ce sont des carnets de jeu de rôle (règle d'or 3).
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
  // carnet des boulangeries de Rémy (Mass Baf' HQ) : une visite par ligne, regroupées par adresse
  // stockSkip (QA J-10) : un pain mangé sur place (« Obtenu = Repas sur place ») ne va pas dans la réserve ; stockMatch : nom
  // de la réserve proposée à la création du carnet (« Pain » de Rémy)
  { id: 'boulangeries', icon: 'bread', groupBy: 'adresse', summary: { sum: 'nb', avg: 'note', best: 'note' }, stock: { field: 'nb', sign: 1 }, stockSkip: { obtenu: 'repas' }, stockMatch: /\b(pains?|bread|loaf|loaves|baguettes?)\b/i, companion: 'dons', fields: [
    { key: 'adresse', type: 'text', main: true }, { key: 'lieuWiki', type: 'entry', kinds: ['place'] }, { key: 'ville', type: 'text' },
    { key: 'obtenu', type: 'choice', options: ['achat', 'repas', 'offert'] }, { key: 'offertPar', type: 'person' },
    { key: 'pain', type: 'text' }, { key: 'note', type: 'rating', max: 5, half: true }, { key: 'qualite', type: 'rating', max: 5 },
    { key: 'portion', type: 'choice', options: ['chiche', 'correcte', 'genereuse'] }, { key: 'nb', type: 'qty' },
    { key: 'prix', type: 'money' }, { key: 'date', type: 'date' },
  ] },
  // dons (pains donnés…) : à qui, combien ; regroupés par personne → « les plus gâtés »
  { id: 'dons', icon: 'gift', groupBy: 'a', summary: { sum: 'qte' }, stock: { field: 'qte', sign: -1 }, stockMatch: /\b(pains?|bread|loaf|loaves|baguettes?)\b/i, fields: [
    { key: 'a', type: 'person', main: true }, { key: 'quoi', type: 'text' }, { key: 'qte', type: 'qty' }, { key: 'date', type: 'date' },
    { key: 'lieuWiki', type: 'entry', kinds: ['place'] }, { key: 'occasion', type: 'text' },
  ] },
  { id: 'trophees', icon: 'trophy', summary: { avg: 'fierte', best: 'fierte' }, fields: [
    { key: 'trophee', type: 'text', main: true }, { key: 'creature', type: 'text' }, { key: 'creatureWiki', type: 'entry', kinds: ['creature'] }, { key: 'lieu', type: 'text' }, { key: 'date', type: 'date' }, { key: 'fierte', type: 'rating', max: 5 },
  ] },
  { id: 'cicatrices', icon: 'scar', summary: { avg: 'fierte', best: 'fierte' }, fields: [
    { key: 'cicatrice', type: 'text', main: true }, { key: 'emplacement', type: 'text' }, { key: 'cause', type: 'text' }, { key: 'date', type: 'date' }, { key: 'fierte', type: 'rating', max: 5 },
  ] },
  { id: 'baguettes', icon: 'bread', legacy: true, fields: [
    { key: 'baguette', type: 'text', main: true }, { key: 'boulangerie', type: 'text' }, { key: 'lieu', type: 'text' }, { key: 'croustillance', type: 'rating', max: 5 }, { key: 'prix', type: 'text' }, { key: 'date', type: 'date' },
  ] },
  { id: 'vide', icon: 'star', fields: [{ key: 'nom', type: 'text', main: true }] },
]);
/** Types de champ, dans l'ordre du sélecteur. */
export const FIELD_TYPES = ['text', 'longtext', 'number', 'qty', 'money', 'rating', 'select', 'choice', 'date', 'entry', 'person'];
/** Types qui portent des options (liste ou segments). */
export const OPTION_TYPES = new Set(['select', 'choice']);
const KNOWN = new Map(COLLECTION_TEMPLATES.flatMap((t) => t.fields.map((f) => [f.key, f])));
// champs de l'import Tobin HQ (Registre) : l'odeur décrite en mots, et son niveau 1-5
KNOWN.set('odeur', { key: 'odeur', type: 'text' });
// « prix » (texte libre) des Baguettes mangées 1.x reste du texte ; « date » reste une date
KNOWN.set('prix', { key: 'prix', type: 'text' });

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
  defs = defs.map((f) => (OPTION_TYPES.has(f.type) && !Array.isArray(f.options) ? { ...f, options: [] } : f));
  if (!defs.some((f) => f.main)) defs[0] = { ...defs[0], main: true };
  else defs = defs.map((f, i) => ({ ...f, main: f.main && defs.findIndex((x) => x.main) === i }));
  return defs;
}
export const mainField = (defs) => defs.find((f) => f.main) || defs[0];

/** Données d'une nouvelle collection à partir d'un modèle (réglages du modèle compris). */
export function templateData(tplId) {
  const t = COLLECTION_TEMPLATES.find((x) => x.id === tplId) || COLLECTION_TEMPLATES.at(-1);
  const d = { fields: t.fields.map((f) => f.key), schema: t.fields.map((f) => ({ ...f, ...(f.options ? { options: [...f.options] } : {}) })), icon: t.icon, template: t.id };
  if (t.groupBy) d.groupBy = t.groupBy;
  if (t.summary) d.summary = { ...t.summary };
  return d;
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

/** Texte d'une valeur de champ (lien vers une fiche : son titre ; nombre : tel quel) — pour chercher et trier. */
export function valueText(v) {
  if (v == null) return '';
  if (typeof v === 'object') return String(v.title ?? v.name ?? '');
  return String(v);
}
/** Valeur numérique d'un champ (nombre, quantité, montant en pc, note), ou null. */
export function valueNum(f, v) {
  if (v == null || v === '' || typeof v === 'object') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
const NUMERIC = new Set(['rating', 'number', 'qty', 'money']);
export const isNumeric = (f) => !!f && NUMERIC.has(f.type);

/** Tri des pièces d'une collection : recent | number | title | <clé d'un champ>. */
export function sortItems(items, sort = 'recent', defs = []) {
  const list = (items || []).slice();
  const num = (x, k) => Number(x?.data?.[k]) || 0;
  if (sort === 'number') return list.sort((a, b) => num(a, 'n') - num(b, 'n'));
  if (sort === 'title') return list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' }));
  const f = defs.find((x) => x.key === sort);
  if (f && isNumeric(f)) return list.sort((a, b) => num(b, f.key) - num(a, f.key));
  if (f && f.type === 'date') return list.sort((a, b) => String(b.data?.[f.key] ?? '').localeCompare(String(a.data?.[f.key] ?? '')));
  if (f) return list.sort((a, b) => valueText(a.data?.[f.key]).localeCompare(valueText(b.data?.[f.key]), undefined, { sensitivity: 'base' }));
  return list.sort((a, b) => (num(b, 'n') - num(a, 'n')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

/** Filtre texte sur le titre, le texte et toutes les valeurs (titres des fiches liées compris). */
export function matchItem(item, q) {
  const n = normTitle(q);
  if (!n) return true;
  const hay = normTitle([item.title, item.body, ...Object.values(item.data || {}).map(valueText)].join(' '));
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

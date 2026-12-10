/* 4.0 (chantier atelier-import) : babioles (logique pure, client et serveur, sans DOM). La table du SRD 5.2.1 (« Trinkets » /
   « Babioles », 1d100, CC-BY-4.0) est dans web/data/babioles.json ; le MJ peut y ajouter ses propres babioles
   (settings.babioles = { add: [textes], only }), lisibles des membres comme les autres réglages. Tirage à la création
   (étape facultative) et dans les tables du MJ (Générateurs → Mes tables). */

export const MAX_OWN = 100;
export const MAX_LEN = 200;

const clean = (x) => String(x ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Réglage du MJ → { add: [textes], only } ; null : rien de réglé ; undefined : forme illisible (refusée par le serveur).
 * Textes vides retirés, doublons retirés, 100 au plus, 200 caractères au plus chacun.
 */
export function cleanTrinketSettings(v) {
  if (v === null) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  if (v.add !== undefined && !Array.isArray(v.add)) return undefined;
  const seen = new Set();
  const add = [];
  for (const x of v.add || []) {
    if (typeof x !== 'string') return undefined;
    const t = clean(x).slice(0, MAX_LEN);
    const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k); add.push(t);
    if (add.length > MAX_OWN) return undefined;
  }
  return { add, only: v.only === true && add.length > 0 };
}

/** Lignes de la table : celles du SRD (r 1 à 100), puis celles du MJ (own: true) ; seulement celles du MJ si only. */
export function trinketRows(data, settings) {
  const base = Array.isArray(data?.items) ? data.items.filter((x) => x && (x.en || x.fr)) : [];
  const s = cleanTrinketSettings(settings || null) || { add: [], only: false };
  const own = s.add.map((text) => ({ text, own: true }));
  const rows = s.only ? own : [...base.map((x) => ({ en: x.en, fr: x.fr })), ...own];
  return rows.map((x, i) => ({ r: i + 1, ...x }));
}

/** Texte d'une ligne dans la langue demandée (une babiole du MJ reste telle qu'il l'a écrite). */
export const trinketText = (row, lang = 'fr') => (row ? row.text || (lang === 'en' ? row.en || row.fr : row.fr || row.en) || '' : '');

/**
 * Tire une babiole. rng : () → [0, 1) ; renvoie { roll, die (faces du dé : 100 pour la table du SRD seule), row } ou null
 * si la table est vide.
 */
export function drawTrinket(rows, rng = Math.random) {
  if (!rows?.length) return null;
  const roll = Math.min(rows.length, Math.floor(rng() * rows.length) + 1);
  return { roll, die: rows.length, row: rows[roll - 1] };
}

/** Objet du sac pour une babiole tirée (catégorie « divers », minuscule, sans valeur). */
export function trinketItem(row) {
  const fr = trinketText(row, 'fr'), en = trinketText(row, 'en');
  return { name: fr.slice(0, MAX_LEN), nameEn: en.slice(0, MAX_LEN), qty: 1, cat: 'misc', note: 'Babiole / Trinket' };
}

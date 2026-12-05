/* Info-bulles de règles : logique pure (sans DOM), testée par test/web/infobulles.test.js.
   - Un « [[Nom]] » qui ne mène à aucune fiche de la campagne devient un lien vers la règle du même nom (version de
     règles de la campagne et contenu maison), écrite en anglais ou en français, sans tenir compte des majuscules, des
     accents ni de la ponctuation. « [[srd:genre:id|libellé]] » désigne une règle précise.
   - Un nom porté par plusieurs genres suit l'ordre PRIORITY (états, sorts, monstres, objets…) ; le contenu maison passe
     avant la version de règles, et un genre « contenu maison seulement » n'est pas cherché dans la version de règles,
     ni (pour un joueur) une fiche masquée par le MJ (settings.hiddenRefs).
   - Aperçu : extrait court du texte (Markdown retiré) et quelques caractéristiques selon le genre. */

export const PRIORITY = ['etat', 'sort', 'monstre', 'objet', 'equipement', 'action', 'glossaire', 'regle', 'don', 'espece', 'historique', 'classe', 'sousclasse', 'maitrise', 'propriete', 'poison', 'outil', 'aptitude'];
export const KINDS = new Set(PRIORITY);
export const EXCERPT = 280;
const MIN_KEY = 3;
const rank = (k) => { const i = PRIORITY.indexOf(k); return i < 0 ? PRIORITY.length : i; };

/** Clé de comparaison d'un nom : minuscules, sans accents, ponctuation et apostrophes réduites à des espaces. */
export const nameKey = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();

/** Ligne d'index (tableau [genre, id, en, fr, …] de srd-index.json ou objet { kind, id, en, fr }) → objet. */
const rowOf = (r) => (Array.isArray(r) ? { kind: r[0], id: r[1], en: r[2], fr: r[3] || '' } : r);
/** Noms d'une ligne : anglais, français, et chaque variante française « A / B ». */
const namesOf = (r) => [r.en, r.n, ...String(r.fr || '').split(/\s+\/\s+/)].filter(Boolean);

const memo = new WeakMap();
const NONE = Object.freeze([]);
/**
 * Table nom → { kind, id, hb } pour la version de règles (rows) et le contenu maison (hb). Mémorisée par tableau de
 * lignes : à appeler à chaque rendu sans coût.
 */
export function nameMap(rows, hb = NONE, only = NONE, hidden = null) {
  const list = Array.isArray(rows) ? rows : NONE;
  const hbList = Array.isArray(hb) && hb.length ? hb : NONE;
  const onlyKey = (Array.isArray(only) ? only : []).join(',');
  // fiches masquées par le MJ (Map genre → Set(ids), joueurs seulement) : un « [[Nom]] » n'y mène pas
  const hid = hidden?.size ? hidden : null;
  const m = memo.get(list);
  if (m && m.hb === hbList && m.only === onlyKey && m.hid === hid) return m.map;
  const skip = new Set(onlyKey ? onlyKey.split(',') : []);
  const map = new Map();
  const add = (name, r, isHb) => {
    const k = nameKey(name);
    if (k.length < MIN_KEY || !KINDS.has(r.kind) || !r.id) return;
    const cur = map.get(k);
    if (!cur || (isHb && !cur.hb) || (isHb === cur.hb && rank(r.kind) < rank(cur.kind))) map.set(k, { kind: r.kind, id: String(r.id), hb: isHb });
  };
  for (const raw of hbList) { const r = rowOf(raw); for (const n of namesOf(r)) add(n, r, true); }
  for (const raw of list) { const r = rowOf(raw); if (skip.has(r.kind) || hid?.get(r.kind)?.has(String(r.id))) continue; for (const n of namesOf(r)) add(n, r, false); }
  memo.set(list, { hb: hbList, only: onlyKey, hid, map });
  return map;
}

/** Règle désignée par un libellé « [[Nom]] », ou null. */
export function resolveName(map, label) {
  if (!map) return null;
  const k = nameKey(label);
  return k.length >= MIN_KEY ? map.get(k) || null : null;
}

/** « srd:sort:fireball » → { kind, id } (genre connu, identifiant sûr), sinon null. */
export function parseTag(s) {
  const m = /^srd:([a-z]{2,20}):([A-Za-z0-9_.-]{1,80})$/.exec(String(s || '').trim());
  return m && KINDS.has(m[1]) ? { kind: m[1], id: m[2] } : null;
}
/** Attribut data-srd « genre:id » → { kind, id }, sinon null. */
export function parseRef(s) {
  const m = /^([a-z]{2,20}):([A-Za-z0-9_.-]{1,80})$/.exec(String(s || '').trim());
  return m && KINDS.has(m[1]) ? { kind: m[1], id: m[2] } : null;
}

/** Texte brut d'un Markdown du SRD ou du contenu maison (liens, gras, titres, puces retirés). */
export function plain(text) {
  return String(text || '')
    .replace(/\[\[entry:[^|\]]+\|([^\]]+)\]\]/g, '$1')
    .replace(/\[\[srd:[^|\]]+\|([^\]]+)\]\]/g, '$1')
    .replace(/\[\[([^\]|]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\*\*|__|`/g, '')
    .replace(/(^|[\s(])[_*]([^_*\n]+)[_*](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/[ \t]+/g, ' ');
}

/**
 * Extrait d'aperçu : premiers paragraphes jusqu'à max caractères, coupé à un mot. Une première ligne courte sans
 * ponctuation (catégorie d'objet : « Ring », « Wondrous Item ») est sautée ; l'extrait s'arrête avant une liste ou un
 * tableau. « … » marque un texte coupé.
 */
export function excerpt(text, max = EXCERPT) {
  const paras = [];
  let more = false;
  for (const raw of String(text || '').split(/\n+/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^([-*•]|\d+[.)])\s+/.test(line) || line.includes('|')) { if (paras.length) { more = true; break; } continue; }
    const p = plain(line).trim();
    if (p) paras.push(p);
  }
  if (paras.length > 1 && paras[0].length < 60 && !/[.!?:;]$/.test(paras[0])) paras.shift();
  let out = '';
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i];
    const next = out ? `${out} ${p}` : p;
    if (next.length > max) {
      if (out) return `${out} …`;
      const cut = p.slice(0, max);
      const sp = cut.lastIndexOf(' ');
      return `${(sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.]+$/, '')}…`;
    }
    out = next;
  }
  return more && out ? `${out} …` : out;
}

const yes = (v) => v === true || v === 'True' || v === 'true' || v === 1;
/**
 * Caractéristiques montrées dans l'aperçu : [[clé, valeur]] (clé = libellé à traduire par la vue).
 * Monstre : seulement si ses statistiques sont visibles (stats = vrai).
 */
export function factsOf(kind, x, { stats = true } = {}) {
  const it = x || {};
  const out = [];
  const push = (k, v) => { if (v !== '' && v != null && v !== false) out.push([k, String(v)]); };
  if (kind === 'sort') {
    push('time', it.ct); push('range', it.rng);
    push('duration', it.dur ? `${it.dur}${yes(it.conc) ? ' · C' : ''}` : '');
  } else if (kind === 'monstre' && stats) {
    push('ac', it.ac); push('hp', it.hp); push('speed', it.spd);
  } else if (kind === 'equipement') {
    push('cost', it.q != null && it.q !== '' ? `${it.q} ${it.u || ''}`.trim() : '');
    push('damage', it.dmg); push('armor', it.ca);
  }
  return out;
}

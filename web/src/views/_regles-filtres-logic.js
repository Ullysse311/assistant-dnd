/* Filtres multicritères du compendium (logique pure, testée dans test/web/filtres-compendium.test.js).
   Sorts : niveau, école, classe, rituel, concentration · monstres : FP (de… à…), type, taille · objets magiques : rareté,
   catégorie, harmonisation. Les critères se lisent dans les fichiers de la version de règles de la campagne
   (srd-sorts.json, srd-monstres.json, srd-objets.json) et dans le champ « f » de l'index du contenu maison ; les valeurs
   proposées sont celles présentes dans ces données (les classes de A5E, une école maison…). */

export const FACET_KINDS = ['sort', 'monstre', 'objet'];
/** Fichier de données de chaque genre filtrable. */
export const FACET_FILE = { sort: 'srd-sorts.json', monstre: 'srd-monstres.json', objet: 'srd-objets.json' };
/** Critères de chaque genre, dans l'ordre d'affichage. */
export const FACETS = { sort: ['lvl', 'sch', 'cls', 'conc', 'rit'], monstre: ['crMin', 'crMax', 'ty', 'sz'], objet: ['rar', 'cat', 'att'] };

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const slug = (s) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim();

// ------------------------------------------------------------ libellés (anglais d'origine, français)
const SCHOOL = { abjuration: ['Abjuration', 'Abjuration'], conjuration: ['Conjuration', 'Invocation'], divination: ['Divination', 'Divination'], enchantment: ['Enchantment', 'Enchantement'], evocation: ['Evocation', 'Évocation'], illusion: ['Illusion', 'Illusion'], necromancy: ['Necromancy', 'Nécromancie'], transmutation: ['Transmutation', 'Transmutation'] };
const CLASS = { artificer: ['Artificer', 'Artificier'], barbarian: ['Barbarian', 'Barbare'], bard: ['Bard', 'Barde'], cleric: ['Cleric', 'Clerc'], druid: ['Druid', 'Druide'], fighter: ['Fighter', 'Guerrier'], herald: ['Herald', 'Héraut'], monk: ['Monk', 'Moine'], paladin: ['Paladin', 'Paladin'], ranger: ['Ranger', 'Rôdeur'], rogue: ['Rogue', 'Roublard'], sorcerer: ['Sorcerer', 'Ensorceleur'], warlock: ['Warlock', 'Occultiste'], wizard: ['Wizard', 'Magicien'] };
const MTYPE = { aberration: ['Aberration', 'Aberration'], beast: ['Beast', 'Bête'], celestial: ['Celestial', 'Céleste'], construct: ['Construct', 'Créature artificielle'], dragon: ['Dragon', 'Dragon'], elemental: ['Elemental', 'Élémentaire'], fey: ['Fey', 'Fée'], fiend: ['Fiend', 'Fiélon'], giant: ['Giant', 'Géant'], humanoid: ['Humanoid', 'Humanoïde'], monstrosity: ['Monstrosity', 'Créature monstrueuse'], ooze: ['Ooze', 'Vase'], plant: ['Plant', 'Plante'], undead: ['Undead', 'Mort-vivant'] };
const SIZE = { tiny: ['Tiny', 'Très petite'], small: ['Small', 'Petite'], medium: ['Medium', 'Moyenne'], large: ['Large', 'Grande'], huge: ['Huge', 'Très grande'], gargantuan: ['Gargantuan', 'Gigantesque'] };
const RARITY = { common: ['Common', 'Commun'], uncommon: ['Uncommon', 'Peu commun'], rare: ['Rare', 'Rare'], veryrare: ['Very Rare', 'Très rare'], legendary: ['Legendary', 'Légendaire'], artifact: ['Artifact', 'Artefact'], varies: ['Rarity Varies', 'Rareté variable'] };
const CATEGORY = { armor: ['Armor', 'Armures'], weapons: ['Weapons', 'Armes'], wondrous: ['Wondrous Items', 'Objets merveilleux'], potions: ['Potions', 'Potions'], rings: ['Rings', 'Anneaux'], rods: ['Rods', 'Sceptres'], staffs: ['Staffs', 'Bâtons'], wands: ['Wands', 'Baguettes'], scrolls: ['Scrolls', 'Parchemins'], other: ['Other', 'Autres'] };
const ORDER = { sz: Object.keys(SIZE), rar: Object.keys(RARITY), cat: Object.keys(CATEGORY) };
const LABELS = { sch: SCHOOL, cls: CLASS, ty: MTYPE, sz: SIZE, rar: RARITY, cat: CATEGORY };

/** Clé d'une valeur saisie en anglais ou en français (contenu maison), d'après une table de libellés. */
function keyOf(table, v) {
  const k = slug(v);
  if (!k) return '';
  for (const [key, [en, fr]] of Object.entries(table)) if (k === key || k === slug(en) || k === slug(fr)) return key;
  return k;
}
const SIZE_ABBR = { tp: 'tiny', t: 'tiny', p: 'small', s: 'small', m: 'medium', g: 'large', l: 'large', tg: 'huge', h: 'huge', gig: 'gargantuan' };
const sizes = (v) => String(v ?? '').split(/\s+(?:or|ou)\s+|\s*[/,]\s*/i).map((x) => SIZE_ABBR[slug(x)] || keyOf(SIZE, x)).filter(Boolean);
/** Type de créature : « Humanoid (Goblinoid) » → humanoid ; « Swarm of Tiny Beasts » → beast. */
function mtype(v) {
  let s = slug(String(v ?? '').replace(/\(.*?\)/g, ''));
  const sw = /^(?:swarm of|nuee de) (?:tiny |very small |tres petites? |minuscules? )?(.+)$/.exec(s);
  if (sw) s = sw[1].replace(/^(beast|plant|fiend|ooze|construct|dragon|elemental|celestial|giant|aberration)s$/, '$1').replace(/^betes$/, 'bete');
  return keyOf(MTYPE, s);
}
const RAR_WORDS = [['veryrare', /\bvery rare\b|\btres rare\b/], ['uncommon', /\buncommon\b|\bpeu commun\b/], ['legendary', /\blegendary\b|\blegendaire\b/], ['artifact', /\bartifact\b|\bartefact\b/], ['varies', /\bvar(?:ies|iable)\b/]];
/** Raretés d'un objet : « Uncommon (+1), Rare (+2), or Very Rare (+3) » → uncommon, rare, veryrare. */
export function rarities(v) {
  let s = fold(v);
  const out = [];
  for (const [k, re] of RAR_WORDS) if (re.test(s)) { out.push(k); s = s.replace(new RegExp(re.source, 'g'), ' '); }
  if (/\bcommun?\b|\bcommon\b/.test(s)) out.push('common');
  if (/\brare\b/.test(s)) out.push('rare');
  return ORDER.rar.filter((k) => out.includes(k));
}
const category = (v) => { const k = slug(v); if (!k) return ''; const w = k.split(' ')[0]; return CATEGORY[w] ? w : keyOf(CATEGORY, v); };

/**
 * Critères normalisés d'une fiche (données de la version de règles ou champ « f » du contenu maison).
 * sort → { lvl, sch, cls[], rit, conc } · monstre → { cr, ty, sz[] } · objet → { rar[], cat, att }.
 */
export function facetsOf(kind, x) {
  if (!x || typeof x !== 'object') return null;
  switch (kind) {
    case 'sort': {
      const cls = (Array.isArray(x.cls) ? x.cls : String(x.cls || '').split(',')).map((c) => keyOf(CLASS, c)).filter(Boolean);
      return { lvl: Math.max(0, Math.min(9, Number.parseInt(x.lvl, 10) || 0)), sch: keyOf(SCHOOL, x.sch || x.schfr), cls: [...new Set(cls)], rit: !!x.rit, conc: !!x.conc };
    }
    case 'monstre': {
      const cr = typeof x.cr === 'string' && /^\d+\/\d+$/.test(x.cr) ? Number(x.cr.split('/')[0]) / Number(x.cr.split('/')[1]) : Number(x.cr);
      return { cr: Number.isFinite(cr) ? cr : null, ty: mtype(x.ty), sz: [...new Set(sizes(x.sz))] };
    }
    case 'objet': return { rar: rarities(x.rar || x.rarfr), cat: category(x.cat), att: !!x.att };
    default: return null;
  }
}

const memo = new WeakMap();
/** Critères par id pour un genre : fiches de la version de règles (tableau) + lignes du contenu maison ({ id, f }). */
export function facetMap(kind, records, hbRows = []) {
  const base = Array.isArray(records) ? records : [];
  let m = memo.get(base)?.[kind];
  if (!m) {
    m = new Map();
    for (const x of base) { const f = facetsOf(kind, x); if (f && x.id) m.set(x.id, f); }
    memo.set(base, { ...(memo.get(base) || {}), [kind]: m });
  }
  const hb = (hbRows || []).filter((r) => r.kind === kind && r.f);
  if (!hb.length) return m;
  const out = new Map(m);
  for (const r of hb) { const f = facetsOf(kind, r.f); if (f) out.set(r.id, f); }
  return out;
}

const crSort = (a, b) => a - b;
/** Valeurs proposées pour chaque critère d'un genre (présentes dans les données), dans un ordre lisible. */
export function facetOptions(kind, fmap) {
  const vals = {};
  const add = (k, v) => { if (v === '' || v == null) return; (vals[k] ||= new Set()).add(v); };
  for (const f of fmap.values()) {
    if (kind === 'sort') { add('lvl', f.lvl); add('sch', f.sch); f.cls.forEach((c) => add('cls', c)); }
    if (kind === 'monstre') { add('cr', f.cr); add('ty', f.ty); f.sz.forEach((s) => add('sz', s)); }
    if (kind === 'objet') { f.rar.forEach((r) => add('rar', r)); add('cat', f.cat); }
  }
  const byLabel = (key) => (a, b) => (LABELS[key]?.[a]?.[0] || a).localeCompare(LABELS[key]?.[b]?.[0] || b);
  const byOrder = (key) => (a, b) => { const o = ORDER[key]; const ia = o.indexOf(a), ib = o.indexOf(b); return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || String(a).localeCompare(String(b)); };
  const out = {};
  for (const [k, set] of Object.entries(vals)) {
    const a = [...set];
    out[k] = k === 'lvl' || k === 'cr' ? a.sort(crSort) : ORDER[k] ? a.sort(byOrder(k)) : a.sort(byLabel(k));
  }
  return out;
}

/** Libellé [anglais, français] d'une valeur de critère (valeur maison inconnue : telle quelle). */
export function facetLabel(facet, v) {
  const l = LABELS[facet]?.[v];
  if (l) return l;
  const s = String(v ?? '');
  const cap = s.charAt(0).toUpperCase() + s.slice(1);
  return [cap, cap];
}

const yesNo = (v) => (v === 'yes' || v === 'no' ? v : '');
/** Critères saisis, nettoyés (valeurs vides retirées). */
export function cleanCriteria(kind, c = {}) {
  const out = {};
  for (const k of FACETS[kind] || []) {
    const v = c?.[k];
    if (k === 'conc' || k === 'att') { if (yesNo(v)) out[k] = v; }
    else if (k === 'rit') { if (v === true || v === 'yes' || v === 'on') out[k] = true; }
    else if (k === 'lvl' || k === 'crMin' || k === 'crMax') { if (v !== '' && v != null && Number.isFinite(Number(v))) out[k] = Number(v); }
    else if (v) out[k] = String(v);
  }
  // FP « de 10 à 2 » : bornes remises dans l'ordre
  if (out.crMin != null && out.crMax != null && out.crMin > out.crMax) [out.crMin, out.crMax] = [out.crMax, out.crMin];
  return out;
}
export const activeCount = (kind, c) => Object.keys(cleanCriteria(kind, c)).length;

/** La fiche (critères f) répond-elle aux critères c (nettoyés) ? */
export function matches(kind, f, c) {
  if (!c || !Object.keys(c).length) return true;
  if (!f) return false;
  switch (kind) {
    case 'sort':
      return (c.lvl == null || f.lvl === c.lvl) && (!c.sch || f.sch === c.sch) && (!c.cls || f.cls.includes(c.cls))
        && (!c.rit || f.rit) && (!c.conc || f.conc === (c.conc === 'yes'));
    case 'monstre':
      return (c.crMin == null || (f.cr != null && f.cr >= c.crMin)) && (c.crMax == null || (f.cr != null && f.cr <= c.crMax))
        && (!c.ty || f.ty === c.ty) && (!c.sz || f.sz.includes(c.sz));
    case 'objet':
      return (!c.rar || f.rar.includes(c.rar)) && (!c.cat || f.cat === c.cat) && (!c.att || f.att === (c.att === 'yes'));
    default: return true;
  }
}

/** Rang de tri d'une fiche quand on parcourt sans recherche : niveau, FP ou rareté, puis le nom. */
export function rankOf(kind, f) {
  if (!f) return 999;
  if (kind === 'sort') return f.lvl;
  if (kind === 'monstre') return f.cr ?? 999;
  if (kind === 'objet') { const i = ORDER.rar.indexOf(f.rar[0]); return i < 0 ? 99 : i; }
  return 0;
}

/**
 * Lignes d'index filtrées : rows (déjà réduites au genre et à la recherche), critères c (bruts), fmap (facetMap).
 * Sans recherche (sorted = true) : tri par niveau / FP / rareté puis par nom dans la langue d'affichage.
 */
export function applyFacets(kind, rows, c, fmap, { sorted = false, lang = 'fr' } = {}) {
  const crit = cleanCriteria(kind, c);
  const list = Object.keys(crit).length ? rows.filter((r) => matches(kind, fmap.get(r.id), crit)) : rows.slice();
  if (!sorted) return list;
  const name = (r) => (lang === 'fr' && r.fr ? r.fr : r.en) || '';
  return list.sort((a, b) => rankOf(kind, fmap.get(a.id)) - rankOf(kind, fmap.get(b.id)) || name(a).localeCompare(name(b), lang));
}

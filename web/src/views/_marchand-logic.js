/* Marchand (Générateurs du MJ) : logique pure, testée dans test/web/marchand.test.js.
   Une boutique est tirée selon la taille du lieu (hameau → métropole) et le genre de boutique (bazar, forge, alchimiste,
   arcaniste), dans l'équipement et les objets magiques de la version de règles de la campagne et ses sorts (parchemins).
   Méthode propre au Grimoire : plafond de prix d'un objet ordinaire selon la taille du lieu, nombre d'objets magiques
   par rareté, majoration des petits lieux, stock tiré au hasard. Prix des objets magiques : valeurs par rareté du SRD
   5.2.1 (« Magic Item Rarities and Values », CC-BY-4.0 : consommables à moitié prix, parchemin de sort au double de son
   coût d'écriture). Le MJ relit et corrige les prix avant d'ouvrir la boutique.

   generateShop(o) → { size, kind, markup, keeper, lines: [{ k, id, n, fr, cp, qty, rar?, ref?, args }] } ;
   k : 'equipement' | 'objet' | 'scroll' ; cp : prix unitaire en pièces de cuivre ; qty : stock ; args : objet du sac
   (arguments de l'action « buy » du moteur, sans le prix). */
import { srdItemArgs } from './_g1-logic.js';
import { rarities } from './_regles-filtres-logic.js';

export const SIZES = ['hamlet', 'village', 'town', 'city', 'metropolis'];
export const SHOPS = ['general', 'smith', 'alchemist', 'arcane'];
export const MARKUPS = { cheap: 0.9, fair: 1, dear: 1.25 };
/** Valeur d'un objet magique par rareté, en po (SRD 5.2.1). */
export const RARITY_GP = { common: 100, uncommon: 400, rare: 4000, veryrare: 40000, legendary: 200000 };
/** Coût d'écriture d'un parchemin de sort par niveau (0 = sort mineur), en po (SRD 5.2.1) ; valeur = le double. */
export const SCROLL_COST_GP = [15, 25, 100, 150, 1000, 1500, 10000, 12500, 15000, 50000];
/** Rareté d'un parchemin de sort selon le niveau du sort (SRD 5.2.1, « Spell Scroll »). */
export const SCROLL_RARITY = ['common', 'common', 'uncommon', 'uncommon', 'rare', 'rare', 'veryrare', 'veryrare', 'veryrare', 'legendary'];

// taille du lieu : nombre de lignes d'objets ordinaires, stock, plafond de prix (po), majoration, objets magiques
// [min, max] par rareté, parchemins [min, max] et niveau de sort maximal
const SIZE_SPEC = {
  hamlet: { lines: [5, 9], stock: [1, 3], cap: 10, factor: 1.2, magic: { common: [0, 1] }, scrolls: [0, 0], maxSpell: 0 },
  village: { lines: [8, 14], stock: [1, 4], cap: 50, factor: 1.1, magic: { common: [0, 2] }, scrolls: [0, 1], maxSpell: 1 },
  town: { lines: [12, 20], stock: [2, 6], cap: 500, factor: 1, magic: { common: [1, 3], uncommon: [0, 2] }, scrolls: [1, 3], maxSpell: 3 },
  city: { lines: [18, 28], stock: [3, 8], cap: 2000, factor: 1, magic: { common: [2, 4], uncommon: [1, 3], rare: [0, 2] }, scrolls: [2, 4], maxSpell: 5 },
  metropolis: { lines: [24, 36], stock: [4, 10], cap: Infinity, factor: 0.95, magic: { common: [3, 5], uncommon: [2, 4], rare: [1, 3], veryrare: [0, 1] }, scrolls: [3, 5], maxSpell: 8 },
};
export const SIZE_INFO = Object.fromEntries(Object.entries(SIZE_SPEC).map(([k, v]) => [k, { cap: v.cap, maxRarity: Object.keys(v.magic).pop(), maxSpell: v.maxSpell }]));

// ------------------------------------------------------------ ce que vend chaque boutique
const catsOf = (rec) => (Array.isArray(rec.cat) ? rec.cat : [rec.cat]).filter(Boolean).join(' | ');
const SMITH_CAT = /Weapons|Armor|Shields|Ammunition/;
const OUT_CAT = /Trade Goods|Mounts and Vehicles/;
const ARCANE_CAT = /Arcane Foci|Holy Symbols|Druidic Foci/;
const ARCANE_ID = /^(amulet|emblem|reliquary|sprig-of-mistletoe|totem|wooden-staff|yew-wand|component-pouch|spellbook|book|ink|paper|parchment|calligraphers|sealing-wax|holy-water|candle|magnifying-glass|case-map-or-scroll|spell-scroll)/;
const ALCH_ID = /^(acid|alchemists-|antitoxin|oil|lamp-oil|healers-kit|herbalism-kit|poisoners-kit|poison|perfume|vial|flask|bottle-glass|soap|potion-of-healing|holy-water|brewers-supplies)/;
const ESSENTIAL = /^(rations|torch|rope|waterskin|bedroll|backpack|tinderbox|oil|lamp-oil)/;
const CONSUMABLE_NAME = /\b(Potion|Oil|Elixir|Philter|Dust|Ointment|Salve|Ammunition|Arrow|Bolt|Glue|Solvent|Bead)\b/i;

/** Prix catalogue d'un objet d'équipement en pc (null : sans prix). */
export function listCp(rec) {
  const q = Number(rec?.q);
  if (!Number.isFinite(q) || q <= 0) return null;
  return Math.round(q * ({ cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 }[rec.u || 'gp'] || 100));
}
/** Boutiques où se vend un objet d'équipement. */
export function equipShops(rec) {
  const cats = catsOf(rec);
  const id = String(rec.id || '');
  if (OUT_CAT.test(cats) || listCp(rec) == null || /^spell-scroll/.test(id)) return [];
  const out = new Set();
  if (SMITH_CAT.test(cats)) out.add('smith');
  if (/Ammunition/.test(cats)) out.add('general');
  if (ARCANE_CAT.test(cats) || ARCANE_ID.test(id)) out.add('arcane');
  if (ALCH_ID.test(id)) out.add('alchemist');
  if (!SMITH_CAT.test(cats) && !ARCANE_CAT.test(cats) && !/^potion/.test(id)) out.add('general');
  return [...out];
}
/** Boutiques où se vend un objet magique (rareté unique seulement : pas d'artefact ni de rareté variable). */
export function magicShops(rec) {
  const r = rarities(rec?.rar || rec?.rarfr);
  if (r.length !== 1 || !RARITY_GP[r[0]] || /^spell-scroll/.test(String(rec.id || ''))) return [];
  const cat = String(rec.cat || '');
  if (/Potion/i.test(cat)) return r[0] === 'common' ? ['alchemist', 'general'] : ['alchemist'];
  if (/Armor|Weapon/i.test(cat)) return ['smith'];
  return ['arcane'];
}
const RAR_KEY = { common: 'common', uncommon: 'uncommon', rare: 'rare', 'very rare': 'veryrare', legendary: 'legendary' };
const HEAL_FR = { greater: 'supérieure', superior: 'excellente', supreme: 'suprême' };
/**
 * Variantes vendables d'un objet à plusieurs raretés : « Weapon, +1, +2, or +3 » → Weapon +1 (peu courant), +2 (rare)…
 * et les potions de guérison du SRD 5.2.1 (table de la fiche). Chaque variante renvoie à la fiche d'origine (parent).
 */
export function variantsOf(rec) {
  const rar = String(rec?.rar || '');
  const out = [];
  const plus = [...rar.matchAll(/(Common|Uncommon|Rare|Very Rare|Legendary) \((\+\d)\)/gi)];
  if (plus.length > 1) {
    const base = String(rec.n).replace(/,?\s*\+1, \+2,? or \+3$/i, '');
    const frBase = String(rec.fr || '').replace(/,?\s*\+1, \+2,? ou \+3$/i, '');
    for (const [, r, b] of plus) out.push({ ...rec, id: `${rec.id}${b.replace('+', '-p')}`, n: `${base} ${b}`, fr: frBase ? `${frBase} ${b}` : '', rar: r, rarfr: '', parent: rec.id });
  }
  if (/^Potions? of Healing$/i.test(rec?.n) && /Varies/i.test(rar)) {
    for (const m of String(rec.d || '').matchAll(/^- (Potion of Healing(?: \((\w+)\))?) .*? (Common|Uncommon|Rare|Very Rare)$/gim)) {
      const q = m[2] ? m[2].toLowerCase() : '';
      out.push({ ...rec, id: `potion-of-healing${q ? `-${q}` : ''}`, n: m[1], fr: `Potion de guérison${q ? ` (${HEAL_FR[q] || q})` : ''}`, rar: m[3], rarfr: '', parent: rec.id });
    }
  }
  return out.filter((v) => RAR_KEY[v.rar.toLowerCase()]);
}
/** Objets magiques vendables : les objets à rareté unique et les variantes des objets à plusieurs raretés. */
export const sellable = (items) => (items || []).flatMap((r) => (rarities(r.rar || r.rarfr).length === 1 && !/Varies/i.test(r.rar || '') ? [r] : variantsOf(r)));
export const isConsumable = (rec) => /Potion|Scroll/i.test(String(rec?.cat || '')) || CONSUMABLE_NAME.test(String(rec?.n || ''));
/** Valeur d'un objet magique en pc (SRD 5.2.1 : consommable à moitié prix). */
export function magicCp(rec) {
  const r = rarities(rec?.rar || rec?.rarfr);
  if (r.length !== 1 || !RARITY_GP[r[0]]) return null;
  return RARITY_GP[r[0]] * 100 * (isConsumable(rec) ? 0.5 : 1);
}
export const scrollCp = (level) => SCROLL_COST_GP[Math.max(0, Math.min(9, level))] * 200;

/** Prix arrondi lisible : au po au-delà de 10 po, à la pa au-delà de 1 po, sinon au pc. */
export function roundCp(cp) {
  if (cp >= 1000) return Math.round(cp / 100) * 100;
  if (cp >= 100) return Math.round(cp / 10) * 10;
  return Math.max(1, Math.round(cp));
}
/** Prix pour l'action « buy » : { cost, unit } dans la plus grande pièce qui tombe juste. */
export function costOf(cp) {
  if (cp % 100 === 0) return { cost: cp / 100, unit: 'gp' };
  if (cp % 10 === 0) return { cost: cp / 10, unit: 'sp' };
  return { cost: cp, unit: 'cp' };
}

// ------------------------------------------------------------ tirage
const between = (rng, [a, b]) => a + Math.floor(rng() * (b - a + 1));
function sample(arr, n, rng, weight = () => 1) {
  const pool = arr.map((x) => ({ x, w: Math.max(0.0001, weight(x)) }));
  const out = [];
  while (out.length < n && pool.length) {
    const total = pool.reduce((t, p) => t + p.w, 0);
    let r = rng() * total, i = 0;
    while (i < pool.length - 1 && r >= pool[i].w) { r -= pool[i].w; i++; }
    out.push(pool[i].x);
    pool.splice(i, 1);
  }
  return out;
}
const short = (s, n = 400) => { const t = String(s || '').trim(); return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t; };
function argsFor(rec, mode) {
  const a = srdItemArgs(rec, mode) || { name: rec.fr || rec.n, nameEn: rec.n };
  delete a.qty;
  if (a.desc) a.desc = short(a.desc);
  return a;
}

/**
 * Tire une boutique. o : { size, kind, markup ('cheap' | 'fair' | 'dear'), equipment (srd-equipement.json),
 * items (srd-objets.json + contenu maison), spells (srd-sorts.json), keeper, lang, rng }.
 */
export function generateShop(o = {}) {
  const size = SIZES.includes(o.size) ? o.size : 'town';
  const kind = SHOPS.includes(o.kind) ? o.kind : 'general';
  const markup = MARKUPS[o.markup] ? o.markup : 'fair';
  const rng = o.rng || Math.random;
  const spec = SIZE_SPEC[size];
  const mult = MARKUPS[markup];
  const lines = [];
  const price = (cp, f = 1) => roundCp(cp * mult * f);
  // objets ordinaires : sous le plafond de prix du lieu ; l'essentiel d'abord au bazar
  const equip = (o.equipment || []).filter((r) => equipShops(r).includes(kind) && listCp(r) <= spec.cap * 100);
  const nEquip = Math.min(equip.length, between(rng, spec.lines) + (kind === 'general' ? 2 : 0));
  const weight = (r) => (kind === 'general' && ESSENTIAL.test(r.id) ? 30 : 1) / (1 + Math.log10(1 + listCp(r) / 100) * (size === 'hamlet' || size === 'village' ? 1.5 : 0.5));
  for (const r of sample(equip, nEquip, rng, weight)) {
    const base = listCp(r);
    const cheap = base <= 100;
    lines.push({ k: 'equipement', id: r.id, n: r.n, fr: r.fr || '', cp: price(base, base > 100 ? spec.factor : 1), qty: between(rng, spec.stock) * (cheap ? 3 : 1), args: argsFor(r, 'equip') });
  }
  // objets magiques : nombre par rareté selon le lieu (moins hors de chez l'arcaniste)
  const share = { arcane: 1, alchemist: 0.8, smith: 0.6, general: 0.4 }[kind];
  const magic = sellable(o.items).filter((r) => magicShops(r).includes(kind));
  for (const [rar, range] of Object.entries(spec.magic)) {
    if (kind === 'general' && rar !== 'common') continue;
    const pool = magic.filter((r) => rarities(r.rar || r.rarfr)[0] === rar);
    const n = Math.min(pool.length, Math.round(between(rng, range) * share + (kind === 'alchemist' && rar === 'common' ? 1 : 0)));
    for (const r of sample(pool, n, rng)) {
      const consumable = isConsumable(r);
      lines.push({ k: 'objet', id: r.id, n: r.n, fr: r.fr || '', cp: price(magicCp(r)), qty: consumable ? between(rng, [1, 3]) : 1, rar, ...(r.parent ? { ref: { k: 'objet', id: r.parent } } : {}), args: argsFor(r, 'magic') });
    }
  }
  // parchemins de sort (arcaniste) : sorts de la version de règles jusqu'au niveau permis par le lieu
  if (kind === 'arcane' && spec.maxSpell > 0) {
    const pool = (o.spells || []).filter((s) => Number(s.lvl) <= spec.maxSpell);
    for (const s of sample(pool, between(rng, spec.scrolls), rng, (x) => 1 / (1 + Number(x.lvl)))) {
      const lvl = Number(s.lvl) || 0;
      const fr = `Parchemin de sort (${s.fr || s.n})`;
      const en = `Spell Scroll (${s.n})`;
      lines.push({
        k: 'scroll', id: `scroll-${s.id}`, n: en, fr, cp: price(scrollCp(lvl)), qty: 1, rar: SCROLL_RARITY[lvl], ref: { k: 'sort', id: s.id },
        args: { name: fr, nameEn: en, cat: 'consumable', rarity: SCROLL_RARITY[lvl] === 'veryrare' ? 'very-rare' : SCROLL_RARITY[lvl], desc: short(`${o.lang === 'en' ? (lvl ? `Level ${lvl}` : 'Cantrip') : (lvl ? `Niveau ${lvl}` : 'Sort mineur')} · ${o.lang === 'en' ? s.sch || '' : s.schfr || s.sch || ''}. ${s.d || ''}`) },
      });
    }
  }
  const order = { equipement: 0, objet: 1, scroll: 2 };
  lines.sort((a, b) => order[a.k] - order[b.k] || a.cp - b.cp || String(a.fr || a.n).localeCompare(String(b.fr || b.n), 'fr'));
  return { size, kind, markup, keeper: o.keeper || '', lines };
}

/** Stock restant d'une ligne (null : illimité). */
export function remaining(line) {
  if (line?.qty == null) return null;
  const sold = (Array.isArray(line.sold) ? line.sold : []).reduce((t, x) => t + (Number(x?.qty) || 0), 0);
  return Math.max(0, Number(line.qty) - sold);
}
/** Valeur totale du stock en pc (pour le MJ). */
export const stockValue = (lines) => (lines || []).reduce((t, l) => t + (Number(l.cp) || 0) * (remaining(l) ?? 1), 0);

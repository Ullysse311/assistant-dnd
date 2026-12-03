/* Objets magiques (web/data/srd-objets.json) : descriptions, catégorie, rareté et harmonisation recopiées du SRD 5.2.1
   (« Magic Items A–Z », p. 209-253) avec paragraphes et tableaux (lignes « - … ») ; ajout des 15 objets absents ;
   variantes +1/+2/+3 et cors du Valhalla rattachés au texte de l'entrée du SRD ; raretés traduites ; noms FR sans les
   noms propres retirés par le SRD 5.2.1. Audit : D5, D6, D7, D8, D21, E3, E4. */
import { parseMagicItems } from './parse.mjs';
import { loadLayout, lineKind } from './srd-text.mjs';

/** Noms FR des objets ajoutés (VF 2024, AideDD) et noms FR sans nom propre (E4). */
export const ITEM_FR = {
  'bead-of-nourishment': 'Perle nutritive', 'cloak-of-invisibility': 'Cape d’invisibilité', 'elixir-of-health': 'Élixir de santé', 'energy-bow': 'Arc à énergie',
  'gloves-of-thievery': 'Gants de chapardeur', 'hat-of-many-spells': 'Chapeau mille-sorts', 'potion-of-invulnerability': 'Potion d’invulnérabilité',
  'potion-of-longevity': 'Élixir de jouvence', 'potion-of-vitality': 'Potion de vitalité', 'quarterstaff-of-the-acrobat': 'Bâton de l’acrobate',
  'rod-of-resurrection': 'Sceptre de résurrection', 'sending-stones': 'Pierres messagères', 'sentinel-shield': 'Bouclier sentinelle',
  'shield-of-the-cavalier': 'Bouclier du cavalier', 'thunderous-greatclub': 'Massue tonnante',
  'apparatus-of-the-crab': 'Appareil du crabe', 'feather-token': 'Jeton plume', 'mysterious-deck': 'Jeu mystérieux',
};
const CAT = { Armor: 'Armor', Weapon: 'Weapons', 'Wondrous Item': 'Wondrous Items', Potion: 'Potions', Ring: 'Rings', Rod: 'Rods', Scroll: 'Scrolls', Staff: 'Staffs', Wand: 'Wands' };
const RAR = [['Rarity Varies', 'rareté variable'], ['Very Rare', 'très rare'], ['Uncommon', 'peu commun'], ['Common', 'commun'], ['Legendary', 'légendaire'], ['Artifact', 'artefact'], ['Rare', 'rare'],
  ['Silver', 'argent'], ['Brass', 'laiton'], ['Bronze', 'bronze'], ['Iron', 'fer']];
/** Rareté en français : « Uncommon (+1), Rare (+2), or Very Rare (+3) » → « Peu commun (+1), rare (+2) ou très rare (+3) ». */
export function rarityFr(r) {
  let s = String(r || '');
  for (const [en, fr] of RAR) s = s.replace(new RegExp(`\\b${en}\\b`, 'g'), `§${fr}§`);
  s = s.replace(/,? or /g, ' ou ').replace(/§/g, '');
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}
const slug = (s) => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Entrée du SRD d'une variante des données (« Armor +1 » → « Armor, +1, +2, or +3 » ; « Silver Horn of Valhalla » → « Horn of Valhalla »). */
const parentName = (n) => {
  const m = /^(Ammunition|Armor|Shield|Wand of the War Mage|Weapon)(?:,? \+\d)?$/.exec(n);
  if (m) return `${m[1]}, +1, +2, or +3`;
  if (/^(Silver|Brass|Bronze|Iron) Horn of Valhalla$/.test(n)) return 'Horn of Valhalla';
  return null;
};

export function fixItems(data, ctx) {
  const { srd, keyOf, log } = ctx;
  loadLayout(srd.pdf, 209, 253);
  const pdf = parseMagicItems(srd.lines, lineKind);
  const byName = new Map(pdf.map((p) => [keyOf(p.name), p]));
  const used = new Set();
  for (const x of data) {
    const parent = parentName(x.n);
    const p = byName.get(keyOf(x.n)) || (parent && byName.get(keyOf(parent)));
    if (!p) { log(`objet absent du PDF : ${x.n}`); continue; }
    used.add(keyOf(p.name));
    x.d = `${p.catLine}\n${p.text}`;
    if (!parent || /^(Ammunition|Armor|Shield|Wand of the War Mage|Weapon)$/.test(x.n)) { x.rar = p.rar; x.att = p.att; }
    if (/^(Ammunition|Armor|Shield|Wand of the War Mage|Weapon)$/.test(x.n)) x.n = p.name;
    if (p.attBy) x.attBy = p.attBy; else delete x.attBy;
    x.rarfr = rarityFr(x.rar);
    if (ITEM_FR[x.id]) x.fr = ITEM_FR[x.id];
    if (parent) x.parent = slug(parent);
  }
  for (const p of pdf) {
    if (used.has(keyOf(p.name)) || data.some((x) => keyOf(x.n) === keyOf(p.name))) continue;
    const id = slug(p.name);
    if (/, \+1, \+2, or \+3$/.test(p.name)) continue; // variantes déjà présentes (Armor +1…) : voir parent
    const word = /^(Wondrous Item|Armor|Weapon|Potion|Ring|Rod|Scroll|Staff|Wand)/.exec(p.catLine)[1];
    data.push({ id, n: p.name, fr: ITEM_FR[id] || p.name, cat: CAT[word], rar: p.rar, rarfr: rarityFr(p.rar), att: p.att, ...(p.attBy ? { attBy: p.attBy } : {}), d: `${p.catLine}\n${p.text}` });
    log(`objet ajouté : ${p.name}`);
  }
  data.sort((a, b) => a.n.localeCompare(b.n, 'en'));
  return data;
}

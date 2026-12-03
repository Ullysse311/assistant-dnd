/* Équipement (web/data/srd-equipement.json) recopié des tables du SRD 5.2.1 (p. 89-99) : armes (dégâts, propriétés avec
   leurs paramètres, botte, poids, prix, portée), armures (CA, Force, Discrétion), équipement d'aventurier (poids, prix,
   description), outils (caractéristique, Utilize, Craft), munitions, focaliseurs, symboles sacrés, variantes.
   Les identifiants existants sont gardés ; aucune entrée n'est supprimée (le grimoire, absent de la liste d'équipement
   du SRD 5.2.1, est marqué `src`). Audit : D12, D13, D14, D15 ; QA : B-28. */
import { parseWeapons, parseArmor, parseGearTable, parseAmmo, parseGearEntries, weaponRange, parseCost, parseWeight } from './parse.mjs';

const ascii = (s) => String(s).replace(/[’‘]/g, "'");
/** Lignes « Nom poids prix » d'une petite table (focaliseurs, symboles sacrés), après son titre. */
function smallTable(L, title) {
  const i0 = L.findIndex((l) => l.t === title);
  const out = [];
  for (let i = i0 + 2; i < i0 + 9; i++) {
    const m = /^(.+?) (—|[\d½]+ lb\.) ([\d,]+ (?:CP|SP|GP))$/.exec(L[i].t);
    if (!m) break;
    out.push({ name: m[1], w: parseWeight(m[2]), cost: parseCost(m[3]) });
  }
  return out;
}
/** Variantes « Bagpipes (30 GP, 6 lb.), drum (6 GP, 3 lb.)… » ou « Dice (1 SP), dragonchess (1 GP)… ». */
function variants(text) {
  const out = [];
  for (const m of String(text).matchAll(/([A-Za-z][A-Za-z -]+?) \(([\d,]+ (?:CP|SP|GP))(?:, ([\d½]+ lb\.))?\)/g)) out.push({ name: m[1].trim(), cost: parseCost(m[2]), w: m[3] ? parseWeight(m[3]) : 0 });
  return out;
}

export function fixEquipment(data, ctx) {
  const { srd, keyOf, log } = ctx;
  const L = srd.lines;
  const byKey = new Map(data.map((x) => [keyOf(x.n), x]));
  const get = (name, ...alias) => [name, ...alias].map((n) => byKey.get(keyOf(n))).find(Boolean) || null;
  const setCost = (x, c) => { if (c) { x.q = c.q; x.u = c.u; } };
  const entries = parseGearEntries(L);

  // armes
  for (const w of parseWeapons(L)) {
    const x = get(w.name);
    if (!x) { log(`arme absente des données : ${w.name}`); continue; }
    x.n = ascii(w.name);
    x.cat = [`${w.cat} ${w.kind} Weapons`, `${w.cat} Weapons`, `${w.kind} Weapons`, 'Weapons', ...(x.cat || []).filter((c) => /Foci$/.test(c))];
    setCost(x, w.cost); x.w = w.w; x.dmg = w.dmg; x.pr = w.props; x.ma = w.mastery; x.rg = weaponRange(w.props);
  }
  // armures
  for (const a of parseArmor(L)) {
    const x = get(a.name, a.name.replace('Half Plate', 'Half-Plate'));
    if (!x) { log(`armure absente des données : ${a.name}`); continue; }
    x.n = ascii(a.name);
    x.cat = a.type === 'Shield' ? ['Armor', 'Shields'] : ['Armor', `${a.type} Armor`];
    setCost(x, a.cost); x.w = a.w; x.ca = a.ac;
    if (a.str) x.str = a.str; else delete x.str;
    if (a.stealth) x.stealth = 'Disadvantage'; else delete x.stealth;
  }
  // équipement d'aventurier : table, puis descriptions
  for (const g of parseGearTable(L)) {
    const x = get(g.name);
    if (!x) continue; // lignes génériques (Ammunition, Arcane Focus…) : voir plus bas
    x.n = ascii(g.name);
    if (g.cost) setCost(x, g.cost);
    if (g.w !== null) x.w = g.w;
  }
  for (const m of parseAmmo(L)) {
    const x = get(m.name);
    if (!x) continue;
    setCost(x, m.cost); x.w = m.w;
    x.d = `${m.amount} per purchase; stored in a ${m.storage}.`;
  }
  for (const [title, cat] of [['Arcane Focuses', 'Arcane Foci'], ['Druidic Focuses', 'Druidic Foci'], ['Holy Symbols', 'Holy Symbols']]) {
    const desc = entries.get(keyOf(title === 'Arcane Focuses' ? 'Arcane Focus' : title === 'Druidic Focuses' ? 'Druidic Focus' : 'Holy Symbol'))?.text || '';
    for (const f of smallTable(L, title)) {
      const base = f.name.replace(/ \(.*\)$/, '');
      const x = get(base, base.replace(/^Wooden staff$/, 'Staff'), base.replace(/^Sprig of mistletoe$/, 'Sprig of Mistletoe'));
      if (!x) { log(`focaliseur absent : ${f.name}`); continue; }
      if (/also a Quarterstaff/.test(f.name) && x.id === 'quarterstaff') continue;
      setCost(x, f.cost); x.w = f.w; x.d = `${desc}${/\(/.test(f.name) ? `\n${f.name}.` : ''}`.trim();
      if (!x.cat.includes(cat)) x.cat.push(cat);
    }
  }
  // outils et variantes (instruments, jeux)
  for (const [k, e] of entries) {
    const x = byKey.get(k);
    if (x && e.ability) { x.d = e.text; x.ab = e.ability; if (e.cost) setCost(x, e.cost); if (e.weight !== null && e.weight !== undefined) x.w = e.weight; x.n = ascii(e.name); }
    if (k === keyOf('Musical Instrument') || k === keyOf('Gaming Set')) {
      for (const v of variants(e.lines.join(' ').replace(/- /g, ''))) {
        const y = get(v.name, v.name.replace(/\b\w/g, (c) => c.toUpperCase()));
        if (!y) { log(`variante absente : ${v.name}`); continue; }
        setCost(y, v.cost); y.w = v.w; y.d = e.text; y.ab = e.ability;
      }
    }
  }
  for (const [k, e] of entries) {
    const x = byKey.get(k);
    if (!x || e.ability || /Weapons/.test((x.cat || []).join())) continue;
    if (e.cost) setCost(x, e.cost);
    if (e.text) x.d = e.text;
  }
  // noms en capitales comme dans le SRD (« Pan Flute », « Ball Bearings »)
  for (const x of data) if (/^(Pan flute|Ball bearings|Block and tackle)$/.test(x.n)) x.n = x.n.replace(/ (\w)/g, (m, c) => ` ${c.toUpperCase()}`).replace(' And ', ' and ');
  // Disguise Kit : outil (« Other Tools »), pas de l'équipement d'aventurier
  const dk = get('Disguise Kit');
  if (dk) dk.cat = ['Other Tools', 'Tools'];
  // Grimoire : objet du magicien (Wizard, « Spellbook »), absent de la liste d'équipement du SRD 5.2.1
  const sb = get('Spellbook');
  if (sb) {
    sb.q = null; sb.u = null; sb.w = 3; sb.src = 'Wizard';
    sb.d = 'Wizard class feature (Spellcasting): a unique book, a Tiny object that weighs 3 pounds, contains 100 pages, and can be read only by you or someone casting Identify. It contains the level 1+ spells you know. Not listed in the SRD 5.2.1 equipment tables.';
  }
  return data;
}

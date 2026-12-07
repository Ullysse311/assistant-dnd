#!/usr/bin/env node
/* Conversion d'un ou plusieurs documents ouverts de la base Open5e (format « data/v2 » du dépôt open5e-api) vers le
   format des données du Grimoire (mêmes fichiers et mêmes champs que web/data/srd-*.json), pour un jeu de règles
   de shared/rulesets.js.

   Usage :
     node scripts/rulesets/open5e.mjs --src <open5e-api/data/v2> --ruleset srd51 [--out web/data/rulesets/srd51]

   - Seuls les documents déclarés dans shared/rulesets.js (champ `open5e`) sont lus : le script refuse un document
     dont la licence n'est pas ouverte (CC-BY-4.0 ou ORC) dans le fichier Document.json d'Open5e.
   - Les noms français viennent des données SRD 5.2.1 du dépôt (même identifiant) quand la fiche existe des deux côtés
     (sorts, monstres, objets, équipement, états) ; sinon le nom reste en anglais (affiché tel quel en français).
   - `open5eV1` : documents de l'ancien format « data/v1 » (dossier voisin) dont on reprend les objets magiques et les
     listes de classes des sorts, quand le format v2 ne les a pas (Level Up A5E). Même contrôle de licence.
   - `fill` : jeu de règles déjà converti qui complète les genres absents des documents (sorts, monstres, objets,
     équipement, règles, espèces, historiques, dons, classes manquantes) ; son attribution est jointe dans le registre.
   - Le résultat est versionné dans le dépôt : le serveur et le client ne lisent que web/data. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RULESETS, dataDir } from '../../shared/rulesets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, arr) => (a.startsWith('--') ? [...acc, [a.slice(2), arr[i + 1]]] : acc), []));
const rs = RULESETS[args.ruleset];
if (!args.src || !rs || !rs.open5e) {
  console.error('Usage : node scripts/rulesets/open5e.mjs --src <open5e-api/data/v2> --ruleset <id> (jeu de règles avec documents Open5e)');
  process.exit(2);
}
const OUT = path.resolve(args.out || path.join(ROOT, 'web', 'data', 'rulesets', rs.id));
const OPEN = new Set(['cc-by-40', 'orc']);

// ------------------------------------------------------------ lecture
function readDoc(rel) {
  const dir = path.join(args.src, rel);
  const docs = JSON.parse(fs.readFileSync(path.join(dir, 'Document.json'), 'utf8'));
  for (const d of docs) {
    const lic = d.fields.licenses || [];
    if (!lic.some((l) => OPEN.has(l))) throw new Error(`${d.pk} : licence non ouverte (${lic.join(', ')}), refusé.`);
  }
  const out = {};
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.json') && f !== 'Document.json') out[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  return out;
}
const DATA = {};
for (const rel of rs.open5e) {
  const d = readDoc(rel);
  for (const [k, v] of Object.entries(d)) (DATA[k] ||= []).push(...v);
}
const rows = (model) => (DATA[model] || []).map((x) => ({ pk: x.pk, ...x.fields }));
const childrenOf = (model) => { const m = new Map(); for (const r of rows(model)) { if (!m.has(r.parent)) m.set(r.parent, []); m.get(r.parent).push(r); } return m; };

// ------------------------------------------------------------ noms français (SRD 5.2.1 du dépôt)
const base = (f) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'web', 'data', f), 'utf8')); } catch { return []; } };
const frMap = (arr) => new Map((arr || []).map((x) => [x.id, x.fr]).filter(([, fr]) => fr));
const FR = { sort: frMap(base('srd-sorts.json')), monstre: frMap(base('srd-monstres.json')), objet: frMap(base('srd-objets.json')), equipement: frMap(base('srd-equipement.json')) };
const baseRules = base('srd-regles.json');
const frByName = new Map(baseRules.filter((r) => r.fr).map((r) => [r.n.toLowerCase(), r.fr]));
const baseClasses = base('srd-classes.json');
for (const c of baseClasses.classes || []) if (c.fr) frByName.set(c.n.toLowerCase(), c.fr);
for (const c of baseClasses.subclasses || []) if (c.fr) frByName.set(c.n.toLowerCase(), c.fr);
for (const c of baseClasses.species || []) if (c.fr) frByName.set(c.n.toLowerCase(), c.fr);
for (const c of baseClasses.feats || []) if (c.fr) frByName.set(c.n.toLowerCase(), c.fr);
for (const c of baseClasses.wprops || []) if (c.fr) frByName.set(c.n.toLowerCase(), c.fr);
for (const c of baseClasses.poisons || []) if (c.fr) frByName.set(c.n.toLowerCase(), c.fr);
const featFr = new Map();
for (const c of baseClasses.classes || []) for (const f of c.f || []) if (f.fr) featFr.set(f.n.toLowerCase(), f.fr);
const SPECIES_FR = { Dragonborn: 'Drakéide', Dwarf: 'Nain', Elf: 'Elfe', Gnome: 'Gnome', 'Half-Elf': 'Demi-elfe', 'Half-Orc': 'Demi-orc', Halfling: 'Halfelin', Human: 'Humain', Tiefling: 'Tieffelin', 'High Elf': 'Haut-elfe', 'Hill Dwarf': 'Nain des collines', Lightfoot: 'Pied-léger', 'Rock Gnome': 'Gnome des roches' };
for (const [en, fr] of Object.entries(SPECIES_FR)) if (!frByName.has(en.toLowerCase())) frByName.set(en.toLowerCase(), fr);

// ------------------------------------------------------------ outils
const slug = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const idOf = (pk) => String(pk).replace(/^[a-z0-9-]+_/, '');
const cap = (s) => (s ? String(s)[0].toUpperCase() + String(s).slice(1) : '');
const title = (s) => String(s || '').split(/([\s-])/).map((w) => (/^(of|the|and|or)$/.test(w) ? w : cap(w))).join('').replace(/^./, (c) => c.toUpperCase());
const clean = (s) => String(s ?? '').replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const num = (x) => (x === null || x === undefined || x === '' ? null : Number(x));
const sgn = (n) => (n >= 0 ? `+${n}` : `−${Math.abs(n)}`).replace('−', '-');
const write = (f, data) => { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, f), JSON.stringify(data)); };

const SCHOOL_FR = { Abjuration: 'Abjuration', Conjuration: 'Invocation', Divination: 'Divination', Enchantment: 'Enchantement', Evocation: 'Évocation', Illusion: 'Illusion', Necromancy: 'Nécromancie', Transmutation: 'Transmutation', Transformation: 'Transformation' };
const RARITY = { common: ['Common', 'Commun'], uncommon: ['Uncommon', 'Peu commun'], rare: ['Rare', 'Rare'], 'very-rare': ['Very Rare', 'Très rare'], legendary: ['Legendary', 'Légendaire'], artifact: ['Artifact', 'Artefact'] };
const MTYPE_FR = { beast: 'bête', dragon: 'dragon', monstrosity: 'créature monstrueuse', fiend: 'fiélon', humanoid: 'humanoïde', undead: 'mort-vivant', celestial: 'céleste', elemental: 'élémentaire', construct: 'créature artificielle', giant: 'géant', fey: 'fée', aberration: 'aberration', plant: 'plante', ooze: 'vase' };
const CT = { action: 'Action', 'bonus-action': 'Bonus Action', reaction: 'Reaction', '1minute': '1 minute', '10minutes': '10 minutes', '1hour': '1 hour', '8hours': '8 hours', '12hours': '12 hours', '24hours': '24 hours', '1week': '1 week' };
const XP = { 0: 10, 0.125: 25, 0.25: 50, 0.5: 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900, 8: 3900, 9: 5000, 10: 5900, 11: 7200, 12: 8400, 13: 10000, 14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000, 19: 22000, 20: 25000, 21: 33000, 22: 41000, 23: 50000, 24: 62000, 25: 75000, 26: 90000, 27: 105000, 28: 120000, 29: 135000, 30: 155000 };
const crText = (cr) => ({ 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' }[cr] || String(cr));
const pbOfCr = (cr) => Math.max(2, Math.ceil(Math.max(cr, 1) / 4) + 1);

const index = [];
const counts = {};
const add = (kind, rec, sub) => { index.push([kind, rec.id, rec.n, rec.fr || '', sub]); counts[kind] = (counts[kind] || 0) + 1; };

// ------------------------------------------------------------ ancien format v1 (objets magiques, classes des sorts)
const V1_OPEN = /Creative Commons Attribution 4\.0|ORC License/;
const v1SpellClasses = new Map();
for (const dir of rs.open5eV1 || []) {
  const root = path.join(args.src, '..', 'v1', dir);
  for (const d of JSON.parse(fs.readFileSync(path.join(root, 'Document.json'), 'utf8'))) {
    if (!V1_OPEN.test(d.fields.license || '')) throw new Error(`${dir} : licence non ouverte (${d.fields.license}), refusé.`);
  }
  const read1 = (m) => { try { return JSON.parse(fs.readFileSync(path.join(root, `${m}.json`), 'utf8')); } catch { return []; } };
  for (const m of read1('MagicItem')) {
    const f = m.fields;
    (DATA.MagicItem ||= []).push({ pk: `${dir}_${slug(f.name)}`, fields: { name: f.name, desc: f.desc, rarity: slug(f.rarity), category: slug(f.type), requires_attunement: !!f.requires_attunement } });
  }
  for (const sp of read1('Spell')) v1SpellClasses.set(String(sp.fields.name).toLowerCase(), String(sp.fields.dnd_class || '').split(/\s*,\s*/).filter(Boolean).map(title));
}

// ------------------------------------------------------------ classes (nécessaires aux listes de sorts)
const classRows = rows('CharacterClass');
const className = new Map(classRows.map((c) => [c.pk, c.name]));
const frOf = (n) => frByName.get(String(n).toLowerCase()) || '';

// ------------------------------------------------------------ sorts
const spells = rows('Spell').map((s) => {
  const id = idOf(s.pk);
  const sch = title(s.school);
  const cmp = [s.verbal && 'V', s.somatic && 'S', s.material && 'M'].filter(Boolean).join(' ');
  const ct = (CT[s.casting_time] || s.casting_time) + (s.casting_time === 'reaction' && s.reaction_condition ? `, ${s.reaction_condition}` : '');
  const rec = {
    id, n: s.name, fr: FR.sort.get(id) || '', lvl: s.level, sch, schfr: SCHOOL_FR[sch] || sch, ct, rng: s.range_text || (s.range ? `${s.range} ${s.range_unit || 'feet'}` : 'Self'),
    cmp, mat: s.material_specified || '', dur: cap(s.duration || ''), conc: !!s.concentration, rit: !!s.ritual,
    cls: ((s.classes || []).length ? s.classes.map((c) => className.get(c) || title(idOf(c))) : v1SpellClasses.get(s.name.toLowerCase()) || []).sort(), d: clean(s.desc),
  };
  if (s.higher_level) rec.hl = clean(s.higher_level);
  return rec;
}).sort((a, b) => a.n.localeCompare(b.n));
for (const s of spells) add('sort', s, `${s.lvl ? `Niveau ${s.lvl}` : 'Sort mineur'} · ${s.schfr}`);

// ------------------------------------------------------------ créatures
const actionsOf = childrenOf('CreatureAction');
const traitsOf = childrenOf('CreatureTrait');
const ABIL = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'];
const ABBR = { strength: 'STR', dexterity: 'DEX', constitution: 'CON', intelligence: 'INT', wisdom: 'WIS', charisma: 'CHA' };
const SKILLS = ['acrobatics', 'animal_handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleight_of_hand', 'stealth', 'survival'];
const monsters = rows('Creature').map((c) => {
  const id = idOf(c.pk);
  const cr = Number(c.challenge_rating);
  const ab = ABIL.map((a) => c[`ability_score_${a}`] ?? 10);
  const sv = ABIL.filter((a) => c[`saving_throw_${a}`] !== null && c[`saving_throw_${a}`] !== undefined && c[`saving_throw_${a}`] !== Math.floor((c[`ability_score_${a}`] - 10) / 2)).map((a) => `${ABBR[a]} ${sgn(c[`saving_throw_${a}`])}`).join(', ');
  const sk = SKILLS.filter((k) => c[`skill_bonus_${k}`] !== null && c[`skill_bonus_${k}`] !== undefined).map((k) => `${title(k.replace(/_/g, ' '))} ${sgn(c[`skill_bonus_${k}`])}`).join(', ');
  const spd = [c.walk ? `${c.walk} ft.` : '0 ft.', ...['burrow', 'climb', 'fly', 'swim'].filter((m) => c[m]).map((m) => `${cap(m)} ${c[m]} ft.${m === 'fly' && c.hover ? ' (hover)' : ''}`)].join(', ');
  const sen = [...['blindsight', 'darkvision', 'tremorsense', 'truesight'].filter((s) => c[`${s}_range`]).map((s) => `${cap(s)} ${Math.round(c[`${s}_range`])} ft.`), `Passive Perception ${c.passive_perception ?? 10 + Math.floor((ab[4] - 10) / 2)}`];
  const acts = (actionsOf.get(c.pk) || []).sort((a, b) => (a.order_in_statblock ?? 0) - (b.order_in_statblock ?? 0));
  const label = (a) => {
    let n = a.name;
    if (a.uses_type === 'RECHARGE_ON_ROLL') n += ` (Recharge ${a.uses_param >= 6 ? '6' : `${a.uses_param}–6`})`;
    else if (a.uses_type === 'PER_DAY') n += ` (${a.uses_param}/Day)`;
    if (a.action_type === 'LEGENDARY_ACTION' && a.legendary_action_cost > 1) n += ` (Costs ${a.legendary_action_cost} Actions)`;
    return [n, clean(a.desc)];
  };
  const by = (t) => acts.filter((a) => a.action_type === t).map(label);
  const dex = Math.floor((ab[1] - 10) / 2);
  const hd = String(c.hit_dice || '').replace(/\s*([+-])\s*/, ' $1 ');
  return {
    id, n: c.name, fr: FR.monstre.get(id) || '', sz: cap(c.size), ty: c.type, al: c.alignment || '', ac: c.armor_class, hp: c.hit_points, hd,
    spd, ab, sv, sk, sen: sen.join('; '), lng: c.languages_desc || '', cr, xp: c.experience_points_integer || XP[cr] || 0, pb: c.proficiency_bonus || pbOfCr(cr),
    vul: c.damage_vulnerabilities_display || '', res: c.damage_resistances_display || '', imm: c.damage_immunities_display || '', ci: c.condition_immunities_display || '',
    tr: (traitsOf.get(c.pk) || []).map((t) => [t.name, clean(t.desc)]), ac_: by('ACTION'), ba: by('BONUS_ACTION'), re: by('REACTION'), la: by('LEGENDARY_ACTION'),
    init: c.initiative_bonus ?? dex, initScore: 10 + (c.initiative_bonus ?? dex),
  };
}).sort((a, b) => a.n.localeCompare(b.n));
// alignement identique pour toutes les créatures d'un document (Black Flag n'en a pas ; la base Open5e en met un par défaut) : retiré
if (monsters.length > 50 && new Set(monsters.map((m) => m.al)).size === 1) for (const m of monsters) m.al = '';
for (const m of monsters) add('monstre', m, `FP ${crText(m.cr)} · ${MTYPE_FR[m.ty] || m.ty}`);

// ------------------------------------------------------------ objets magiques (variantes regroupées : « Adamantine Armor (Breastplate) »…)
const MI_CAT = { 'wondrous-item': 'Wondrous Items', weapon: 'Weapons', armor: 'Armor', potion: 'Potions', ring: 'Rings', wand: 'Wands', staff: 'Staffs', rod: 'Rods', scroll: 'Scrolls', shield: 'Armor', ammunition: 'Weapons' };
const groups = new Map();
for (const m of rows('MagicItem')) {
  const baseName = m.name.replace(/\s*\([^)]*\)\s*$/, '');
  const key = `${baseName}\u0000${clean(m.desc)}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(m);
}
const items = [...groups.values()].map((g) => {
  const m = g[0];
  const name = g.length > 1 ? m.name.replace(/\s*\([^)]*\)\s*$/, '') : m.name;
  const id = g.length > 1 ? slug(name) : idOf(m.pk);
  const rars = [...new Set(g.map((x) => x.rarity))];
  const rar = rars.length === 1 ? (RARITY[rars[0]] || [title(rars[0]), title(rars[0])]) : ['Rarity Varies', 'Rareté variable'];
  return { id, n: name, fr: FR.objet.get(id) || '', cat: MI_CAT[m.category] || title(m.category), rar: rar[0], rarfr: rar[1], att: !!m.requires_attunement, d: clean(m.desc) };
}).sort((a, b) => a.n.localeCompare(b.n));
for (const o of items) add('objet', o, `${o.rarfr}${o.att ? ' · harmonisation' : ''}`);

// ------------------------------------------------------------ équipement
const weapons = new Map(rows('Weapon').map((w) => [w.pk, w]));
const armors = new Map(rows('Armor').map((a) => [a.pk, a]));
const wprops = new Map(rows('WeaponProperty').map((p) => [p.pk, p]));
const propsOf = new Map();
for (const a of rows('WeaponPropertyAssignment')) { if (!propsOf.has(a.weapon)) propsOf.set(a.weapon, []); propsOf.get(a.weapon).push(a); }
const ITEM_CAT = { 'adventuring-gear': 'Adventuring Gear', tools: 'Tools', 'trade-good': 'Trade Goods', 'waterborne-vehicle': 'Mounts and Vehicles', 'land-vehicle': 'Mounts and Vehicles', ammunition: 'Ammunition', wand: 'Arcane Foci', rod: 'Arcane Foci', staff: 'Arcane Foci', ring: 'Adventuring Gear' };
const poisons = [];
const equipment = [];
for (const it of rows('Item')) {
  const id = idOf(it.pk);
  const cost = num(it.cost) ?? 0;
  const [q, u] = cost >= 1 || cost === 0 ? [cost, 'gp'] : cost >= 0.1 ? [Math.round(cost * 10), 'sp'] : [Math.round(cost * 100), 'cp'];
  if (it.category === 'poison') { poisons.push({ id, n: it.name, cost, ty: '', d: clean(it.desc), fr: frOf(it.name) }); continue; }
  const rec = { id, n: it.name, fr: FR.equipement.get(id) || '', cat: [ITEM_CAT[it.category] || title(it.category)], q, u, w: num(it.weight) ?? 0, d: clean(it.desc) };
  const w = it.weapon && weapons.get(it.weapon);
  if (w) {
    const ranged = (w.range || 0) > 0 && !(propsOf.get(w.pk) || []).some((p) => /thrown/.test(p.property));
    const kind = w.is_simple ? 'Simple' : 'Martial';
    rec.cat = [`${kind} ${ranged ? 'Ranged' : 'Melee'} Weapons`, `${kind} Weapons`, `${ranged ? 'Ranged' : 'Melee'} Weapons`, 'Weapons'];
    rec.dmg = `${w.damage_dice} ${cap(w.damage_type)}`;
    rec.pr = (propsOf.get(w.pk) || []).map((p) => { const prop = wprops.get(p.property); const n = prop?.name || title(idOf(p.property).replace(/-wp$/, '')); return p.detail ? `${n} (${p.detail})` : n; }).sort();
    rec.rg = w.range ? `${Math.round(w.range)}/${Math.round(w.long_range || w.range)}` : '5';
    if (rec.d === '') rec.d = '';
  }
  const a = it.armor && armors.get(it.armor);
  if (a || it.category === 'shield') {
    if (it.category === 'shield') { rec.cat = ['Armor', 'Shields']; rec.ca = `+${it.armor_class || 2}`; }
    else {
      const kind = !a.ac_add_dexmod ? 'Heavy' : a.ac_cap_dexmod ? 'Medium' : 'Light';
      rec.cat = ['Armor', `${kind} Armor`];
      rec.ca = a.ac_add_dexmod ? `${a.ac_base} + Dex modifier${a.ac_cap_dexmod ? ` (max ${a.ac_cap_dexmod})` : ''}` : String(a.ac_base);
      if (a.strength_score_required) rec.str = a.strength_score_required;
      if (a.grants_stealth_disadvantage) rec.stealth = 'Disadvantage';
    }
  }
  equipment.push(rec);
}
equipment.sort((a, b) => a.n.localeCompare(b.n));
for (const e of equipment) add('equipement', e, `${e.q} ${e.u}`);

// ------------------------------------------------------------ règles, états, glossaire
const rules = [];
const ruleSets = new Map(rows('RuleSet').map((r) => [r.pk, r]));
const usedIds = new Set();
const uniq = (id) => { let x = id; let i = 2; while (usedIds.has(x)) x = `${id}-${i++}`; usedIds.add(x); return x; };
for (const s of ruleSets.values()) {
  if (clean(s.desc)) rules.push({ id: uniq(`r-${slug(s.name)}`), n: s.name, fr: frOf(s.name), tag: s.name, k: 'regle', d: clean(s.desc), src: s.name });
}
for (const r of rows('Rule').sort((a, b) => String(a.ruleset).localeCompare(String(b.ruleset)) || (a.index ?? 0) - (b.index ?? 0))) {
  const set = ruleSets.get(r.ruleset);
  const n = r.name === 'Contents' || !r.name ? (set?.name || 'Rules') : r.name;
  const d = clean(r.desc);
  // le premier paragraphe titré « ### X » donne un meilleur nom que « Contents »
  const m = /^#{2,4}\s+(.+)$/m.exec(d);
  const name = r.name === 'Contents' && m ? m[1].trim() : n;
  rules.push({ id: uniq(`r-${slug(set?.name || 'rules')}-${slug(name)}`), n: name, fr: frOf(name), tag: set?.name || '', k: 'regle', d, src: set?.name || '' });
}
for (const c of rows('ConditionDescription')) {
  const n = title(idOf(c.describes).replace(/-/g, ' '));
  const fr = (baseRules.find((r) => r.k === 'etat' && r.n.toLowerCase() === n.toLowerCase()) || {}).fr || '';
  rules.push({ id: uniq(`g-${slug(n)}-condition`), n, fr, tag: 'Condition', k: 'etat', d: clean(c.desc), src: 'Conditions' });
}
for (const [model, tag] of [['AbilityDescription', 'Ability'], ['SkillDescription', 'Skill'], ['DamageTypeDescription', 'Damage Type'], ['CreatureTypeDescription', 'Creature Type'], ['AlignmentDescription', 'Alignment']]) {
  for (const c of rows(model)) {
    const n = title(String(c.describes || idOf(c.pk)).replace(/[-_]/g, ' '));
    rules.push({ id: uniq(`g-${slug(n)}`), n, fr: frOf(n), tag, k: 'glossaire', d: clean(c.desc), src: tag });
  }
}
for (const r of rules) add(r.k, r, r.k === 'etat' ? 'État' : r.k === 'glossaire' ? 'Glossaire' : `Règles · ${r.src}`);

// ------------------------------------------------------------ classes, sous-classes, dons, espèces, historiques
const featuresOf = childrenOf('ClassFeature');
const itemsOf = childrenOf('ClassFeatureItem');
const isColumn = (f) => !clean(f.desc) || /^\[column data\]$/i.test(clean(f.desc));
/** Colonnes de la table de classe (« Sneak Attack », « Rages », emplacements…) : [{ n, v: { niveau: valeur } }]. */
const columnsOf = (pk) => (featuresOf.get(pk) || []).map((f) => {
  const v = {};
  for (const i of itemsOf.get(f.pk) || []) if (i.column_value !== null && i.column_value !== undefined) v[i.level] = i.column_value;
  return Object.keys(v).length ? { n: f.name, v } : null;
}).filter(Boolean).sort((a, b) => a.n.localeCompare(b.n));
const featureRec = (f) => {
  const its = itemsOf.get(f.pk) || [];
  if (isColumn(f)) return null; // colonne de table (« Rages », « Proficiency Bonus ») : voir columnsOf
  const lv = its.length ? Math.min(...its.map((i) => i.level)) : 1;
  const lvs = [...new Set(its.map((i) => i.level))].sort((a, b) => a - b);
  return { id: idOf(f.pk), n: f.name, fr: featFr.get(f.name.toLowerCase()) || '', lv, ...(lvs.length > 1 ? { lvs } : {}), d: clean(f.desc) };
};
const classes = classRows.filter((c) => !c.subclass_of).map((c) => {
  const f = (featuresOf.get(c.pk) || []).map((x) => featureRec(x)).filter(Boolean).map((x) => ({ ...x, sub: '' })).sort((a, b) => a.lv - b.lv || a.n.localeCompare(b.n));
  const hd = Number(String(c.hit_dice || '').replace(/\D/g, '')) || null;
  return { id: idOf(c.pk), n: c.name, fr: frOf(c.name), hd, sv: (c.saving_throws || []).map((s) => s.toUpperCase()), cols: columnsOf(c.pk), f };
}).sort((a, b) => a.n.localeCompare(b.n));
const subclasses = classRows.filter((c) => c.subclass_of).map((c) => {
  const parent = className.get(c.subclass_of) || title(idOf(c.subclass_of));
  const f = (featuresOf.get(c.pk) || []).map((x) => featureRec(x)).filter(Boolean).sort((a, b) => a.lv - b.lv || a.n.localeCompare(b.n));
  return { id: idOf(c.pk), n: c.name, fr: frOf(c.name), cls: parent, d: '', f };
}).sort((a, b) => a.n.localeCompare(b.n));
// aptitudes de sous-classe aussi rangées dans leur classe (comme srd-classes.json du SRD 5.2.1)
for (const s of subclasses) {
  const cl = classes.find((c) => c.n === s.cls);
  if (cl) for (const f of s.f) cl.f.push({ ...f, sub: s.n });
}
for (const c of classes) c.f.sort((a, b) => (a.sub ? 1 : 0) - (b.sub ? 1 : 0) || a.lv - b.lv || a.n.localeCompare(b.n));
const benefitsOf = childrenOf('FeatBenefit');
const feats = rows('Feat').map((f) => {
  const ben = (benefitsOf.get(f.pk) || []).map((b) => (b.name ? `**${b.name}.** ${clean(b.desc)}` : `- ${clean(b.desc)}`));
  return { id: idOf(f.pk), n: f.name, fr: frOf(f.name), ty: String(f.type || 'general').toLowerCase(), pre: f.prerequisite || '', d: [clean(f.desc), ...ben].filter(Boolean).join('\n') };
}).sort((a, b) => a.n.localeCompare(b.n));
const speciesTraits = childrenOf('SpeciesTrait');
const speciesRows = rows('Species');
const species = speciesRows.map((s) => {
  const parent = s.subspecies_of ? speciesRows.find((p) => p.pk === s.subspecies_of) : null;
  const tr = (speciesTraits.get(s.pk) || []).map((t) => ({ n: t.name, fr: featFr.get(t.name.toLowerCase()) || '', d: clean(t.desc) }));
  const speed = /(\d+)\s*feet/.exec((speciesTraits.get(s.pk) || []).concat(parent ? speciesTraits.get(parent.pk) || [] : []).find((t) => /speed/i.test(t.name))?.desc || '');
  const size = /\b(Small|Medium|Large)\b/.exec((speciesTraits.get(s.pk) || []).concat(parent ? speciesTraits.get(parent.pk) || [] : []).find((t) => /^size$/i.test(t.name))?.desc || '');
  return { id: idOf(s.pk), n: s.name, fr: frOf(s.name), sz: size ? size[1] : 'Medium', spd: speed ? Number(speed[1]) : 30, ...(parent ? { of: idOf(parent.pk) } : {}), d: clean(s.desc), tr };
}).sort((a, b) => a.n.localeCompare(b.n));
const bgBen = childrenOf('BackgroundBenefit');
const backgrounds = rows('Background').map((b) => ({ id: idOf(b.pk), n: b.name, fr: frOf(b.name), d: clean(b.desc), tr: (bgBen.get(b.pk) || []).map((x) => ({ n: x.name, d: clean(x.desc) })) })).sort((a, b) => a.n.localeCompare(b.n));
const props = [...wprops.values()].map((p) => ({ id: slug(p.name), n: p.name, fr: frOf(p.name), d: clean(p.desc) })).sort((a, b) => a.n.localeCompare(b.n));
poisons.sort((a, b) => a.n.localeCompare(b.n));

for (const c of classes) for (const f of c.f) add('aptitude', { id: f.id, n: f.n, fr: f.fr }, `${c.fr || c.n} ${f.lv}${f.sub ? ` · ${f.sub}` : ''}`);
for (const s of subclasses) add('sousclasse', s, `Sous-classe · ${(classes.find((c) => c.n === s.cls) || {}).fr || s.cls}`);
for (const f of feats) add('don', f, `Don · ${f.ty}`);
for (const s of species) add('espece', s, 'Espèce');
for (const b of backgrounds) add('historique', b, 'Historique');
for (const p of props) add('propriete', p, "Propriété d'arme");
for (const p of poisons) add('poison', p, `Poison · ${p.cost} po`);
counts.classe = classes.length;

// ------------------------------------------------------------ complément (genres absents des documents)
const out = { spells, monsters, items, equipment, rules, classes, subclasses, feats, species, backgrounds, props, poisons };
const filled = [];
if (rs.fill) {
  const dir = path.join(ROOT, 'web', 'data', dataDir(rs.fill));
  const F = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const fc = F('srd-classes.json');
  const fidx = F('srd-index.json');
  /**
   * @type {(kind: string, keep?: (row: any[]) => boolean) => void}
   */
  const takeIdx = (kind, keep = () => true) => { for (const r of fidx) if (r[0] === kind && keep(r)) { index.push(r); counts[kind] = (counts[kind] || 0) + 1; } };
  const take = (key, kind, from) => { if (out[key].length) return; out[key] = from; filled.push(kind); takeIdx(kind); };
  take('spells', 'sort', F('srd-sorts.json'));
  take('monsters', 'monstre', F('srd-monstres.json'));
  take('items', 'objet', F('srd-objets.json'));
  take('equipment', 'equipement', F('srd-equipement.json'));
  take('feats', 'don', fc.feats);
  take('species', 'espece', fc.species);
  take('backgrounds', 'historique', fc.backgrounds);
  take('props', 'propriete', fc.wprops);
  take('poisons', 'poison', fc.poisons);
  // règles : par sorte (règles, états, glossaire) absente
  const fr = F('srd-regles.json');
  for (const k of ['regle', 'etat', 'glossaire']) {
    if (out.rules.some((r) => r.k === k)) continue;
    const add1 = fr.filter((r) => r.k === k && !out.rules.some((x) => x.id === r.id));
    if (!add1.length) continue;
    out.rules = [...out.rules, ...add1]; filled.push(k);
    const ids = new Set(add1.map((r) => r.id)); takeIdx(k, (r) => ids.has(r[1]));
  }
  // classes : celles du complément qui manquent (même nom), avec leurs sous-classes et aptitudes
  const have = new Set(out.classes.map((c) => c.n.toLowerCase()));
  const more = fc.classes.filter((c) => !have.has(c.n.toLowerCase()));
  if (more.length) {
    const names = new Set(more.map((c) => c.n));
    const subs = fc.subclasses.filter((x) => names.has(x.cls));
    out.classes = [...out.classes, ...more].sort((a, b) => a.n.localeCompare(b.n));
    out.subclasses = [...out.subclasses, ...subs].sort((a, b) => a.n.localeCompare(b.n));
    const featIds = new Set(more.flatMap((c) => c.f.map((f) => f.id)));
    const subIds = new Set(subs.map((x) => x.id));
    takeIdx('aptitude', (r) => featIds.has(r[1]));
    takeIdx('sousclasse', (r) => subIds.has(r[1]));
    counts.classe = out.classes.length;
    filled.push('classe');
  }
}

// ------------------------------------------------------------ écriture
write('srd-sorts.json', out.spells);
write('srd-monstres.json', out.monsters);
write('srd-objets.json', out.items);
write('srd-equipement.json', out.equipment);
write('srd-regles.json', out.rules);
write('srd-classes.json', { classes: out.classes, subclasses: out.subclasses, feats: out.feats, species: out.species, backgrounds: out.backgrounds, masteries: [], wprops: out.props, poisons: out.poisons });
write('srd-index.json', index);
console.log(`${rs.id} → ${path.relative(ROOT, OUT)} :`, JSON.stringify(counts), filled.length ? `complété par ${rs.fill} : ${filled.join(', ')}` : '');

/* Fiche de personnage générique (D&D 2024, SRD 5.2.1) : modèle, valeurs dérivées et actions pures.
   - newSheet(opts) : fiche complète ou suivi léger (juste PV et CA) ;
   - derive(sheet) : bonus de maîtrise, sauvegardes, compétences, CA, sorts, emplacements, ressources… ;
   - apply(sheet, action, args) → { sheet, q, d, msgs, undoable, data? } : la fiche d'entrée n'est jamais modifiée
     (une seule copie par action) ; une saisie invalide lève RuleError. Libellés en français, `code` dans chaque message. */
import { RuleError, fail, norm, uid, clone, clamp, sign, signAscii, mod as abilityMod, today, toInt, rand } from './util.js';
import { roll as rollExpr } from './dice.js';
import {
  getClass, getSpecies, subclassId, profBonus, spellSlots, spellAbility, casterType,
  characterResources, classStats, fixedHp, findResourceDefs,
} from './classes.js';
import { ABILITY_IDS, SKILLS, conditionInfo, findCondition, COINS, ITEM_CATEGORIES, coinId } from '../i18n-terms.js';

// ------------------------------------------------------------ référentiels
export const COIN_ORDER = Object.freeze(COINS.map((c) => c.id)); // pp, gp, ep, sp, cp
export const COIN_CP = Object.freeze(Object.fromEntries(COINS.map((c) => [c.id, c.cp])));
const COIN_FR = Object.fromEntries(COINS.map((c) => [c.id, c.fr]));
const CAT_IDS = new Set(ITEM_CATEGORIES.map((c) => c.id));

/** Armures du SRD : CA de base et type (léger : + Dex ; intermédiaire : + Dex max 2 ; lourd : sans Dex). */
export const ARMORS = Object.freeze({
  padded: { en: 'Padded Armor', fr: 'Armure matelassée', type: 'light', base: 11 },
  leather: { en: 'Leather Armor', fr: 'Armure de cuir', type: 'light', base: 11 },
  'studded-leather': { en: 'Studded Leather Armor', fr: 'Armure de cuir clouté', type: 'light', base: 12 },
  hide: { en: 'Hide Armor', fr: 'Armure de peau', type: 'medium', base: 12 },
  'chain-shirt': { en: 'Chain Shirt', fr: 'Chemise de mailles', type: 'medium', base: 13 },
  'scale-mail': { en: 'Scale Mail', fr: 'Armure d’écailles', type: 'medium', base: 14 },
  breastplate: { en: 'Breastplate', fr: 'Cuirasse', type: 'medium', base: 14 },
  'half-plate': { en: 'Half-Plate Armor', fr: 'Demi-plate', type: 'medium', base: 15 },
  'ring-mail': { en: 'Ring Mail', fr: 'Broigne', type: 'heavy', base: 14 },
  'chain-mail': { en: 'Chain Mail', fr: 'Cotte de mailles', type: 'heavy', base: 16 },
  splint: { en: 'Splint Armor', fr: 'Clibanion', type: 'heavy', base: 17 },
  plate: { en: 'Plate Armor', fr: 'Harnois', type: 'heavy', base: 18 },
});
/** Coût de création d'emplacements par Réserve arcanique (Ensorceleur) : niveau → [points, niveau d'ensorceleur minimal]. */
const FONT_OF_MAGIC = { 1: [2, 2], 2: [3, 3], 3: [5, 5], 4: [6, 7], 5: [7, 9] };
const AMMO = { arrows: ['fleches', 'arrows'], bolts: ['carreaux', 'bolts'], needles: ['aiguilles', 'needles'], bullets: ['billes de fronde', 'sling bullets'] };

// ------------------------------------------------------------ petits outils
const M = (t, m, code, params) => ({ t, m, ...(code ? { code } : {}), ...(params ? { params } : {}) });
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const int = (v, d = 0) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.trunc(Number(v)) : d);
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const dieFaces = (d) => Number(String(d).replace(/^\d*d/i, '')) || 0;
const normDie = (d) => (d === undefined || d === null || d === '' ? null : `d${dieFaces(d)}`);
const label = (en, fr) => (en && fr && norm(en) !== norm(fr) ? `${en} (${fr})` : fr || en || '');
const now = (ctx) => ctx.now || new Date().toISOString();
const isIncapacitated = (s) => s.conditions.some((c) => conditionInfo(c.id)?.incap);
const classLevel = (s, id) => s.classes.filter((e) => e.id === id).reduce((t, e) => t + e.level, 0);
const hasFeat = (s, id) => s.feats.includes(id);
const mods = (s) => Object.fromEntries(ABILITY_IDS.map((a) => [a, abilityMod(s.abilities[a])]));
const isDead = (s) => s.deathSaves.failure >= 3 || s.exhaustion >= 6;

/** État de santé en un mot : 'unhurt' | 'hurt' | 'bloodied' (≤ moitié des PV max) | 'down' (0 PV) | 'dead'. */
export function hpState(sheet) {
  const hp = sheet?.hp || {}, ds = sheet?.deathSaves || {};
  if ((ds.failure || 0) >= 3 || (sheet?.exhaustion || 0) >= 6) return 'dead';
  const cur = Number(hp.current) || 0, max = Number(hp.max) || 0;
  if (cur <= 0) return 'down';
  if (2 * cur <= max) return 'bloodied';
  return cur < max ? 'hurt' : 'unhurt';
}

// ------------------------------------------------------------ argent
/** Total d'une bourse en pièces de cuivre. */
export const totalCp = (m) => COIN_ORDER.reduce((t, c) => t + (Number(m?.[c]) || 0) * COIN_CP[c], 0);
/** Bourse lisible (abréviations françaises) : « 18 po · 5 pa ». */
export function moneyStr(m) {
  const parts = COIN_ORDER.filter((c) => m && m[c]).map((c) => `${m[c]} ${COIN_FR[c]}`);
  return parts.length ? parts.join(' · ') : '0 po';
}
/** Montant en pièces de cuivre lisible : « 1 po 2 pa 3 pc ». */
export function cpStr(cp) {
  const po = Math.floor(cp / 100), pa = Math.floor((cp % 100) / 10), c = cp % 10;
  return [po && `${po} po`, pa && `${pa} pa`, c && `${c} pc`].filter(Boolean).join(' ') || '0 po';
}
/** Retire `need` pc d'une bourse (copie modifiée) en rendant la monnaie en po, pa, pc. Lève RuleError si insuffisant. */
export function pay(money, need) {
  const m = { ...money };
  if (need <= 0) return m;
  if (totalCp(m) < need) fail(`Pas assez d’argent : il faut ${cpStr(need)}, la bourse contient ${moneyStr(m)}.`, 'not-enough-money');
  for (const c of COIN_ORDER) {
    const k = Math.min(m[c] || 0, Math.floor(need / COIN_CP[c]));
    m[c] = (m[c] || 0) - k;
    need -= k * COIN_CP[c];
  }
  if (need > 0) {
    // On casse la plus petite pièce qui suffit, et on rend la monnaie.
    const up = [...COIN_ORDER].reverse().find((c) => (m[c] || 0) > 0 && COIN_CP[c] > need);
    m[up] -= 1;
    let change = COIN_CP[up] - need;
    for (const c of ['gp', 'sp', 'cp']) {
      if (COIN_CP[c] >= COIN_CP[up]) continue;
      const k = Math.floor(change / COIN_CP[c]);
      m[c] = (m[c] || 0) + k;
      change -= k * COIN_CP[c];
    }
  }
  return m;
}
/** Partage d'un butin (en po) en `parts` avec une dîme (10 % par défaut) : montants en pc. */
export function splitLoot(total, parts, tithe = 0.1) {
  total = Number(total) || 0; parts = Math.max(1, Math.floor(Number(parts) || 1));
  const cpTotal = Math.round(total * 100), cpTithe = Math.round(cpTotal * tithe), net = cpTotal - cpTithe;
  const part = Math.floor(net / parts);
  return { total: cpTotal, tithe: cpTithe, net, part, rest: net - part * parts, parts };
}

// ------------------------------------------------------------ normalisation
function normClassEntry(e) {
  if (!e) return null;
  const c = getClass(typeof e === 'string' ? e : e.id);
  const id = c ? c.id : slug(typeof e === 'string' ? e : e.id);
  if (!id) return null;
  return { id, level: clamp(int(e.level, 1), 1, 20), subclass: subclassId(id, e.subclass) };
}
function normArmor(a) {
  if (!a) return null;
  if (typeof a === 'string') { const k = ARMORS[a] ? a : Object.keys(ARMORS).find((x) => [norm(ARMORS[x].en), norm(ARMORS[x].fr)].includes(norm(a))); return k ? { id: k, name: ARMORS[k].fr, base: ARMORS[k].base, type: ARMORS[k].type } : null; }
  const known = a.id && ARMORS[a.id];
  const type = ['light', 'medium', 'heavy'].includes(a.type) ? a.type : known ? known.type : a.dex === false ? 'heavy' : a.maxDex === 2 ? 'medium' : 'light';
  return { ...(a.id ? { id: a.id } : {}), name: str(a.name ?? a.nom) || (known ? known.fr : ''), base: int(a.base, known ? known.base : 10), type };
}
function normItem(it) {
  const o = {
    id: str(it.id) || uid('o'), name: str(it.name ?? it.nom), nameEn: str(it.nameEn ?? it.en), qty: Math.max(0, int(it.qty ?? it.qte, 1)),
    cat: CAT_IDS.has(it.cat) ? it.cat : 'misc', note: str(it.note), tracked: !!(it.tracked ?? it.suivi),
  };
  const v = it.value ?? it.valeur;
  if (v !== undefined && v !== null && v !== '' && Number.isFinite(Number(v))) o.value = Number(v);
  return o;
}
const DEF_COMBAT = () => ({ active: false, round: 0, turn: {}, shots: {}, start: null, log: [], stats: {}, init: null });

/** Complète une fiche (modifiée sur place : n'appeler que sur une copie) avec toutes les valeurs par défaut. */
function normalize(s) {
  s.v = 1;
  s.name = str(s.name) || 'Sans nom';
  for (const k of ['player', 'background', 'alignment', 'notes', 'vision']) s[k] = str(s[k]);
  const sp = getSpecies(s.species);
  s.species = sp ? sp.id : slug(s.species);
  s.size = str(s.size) || sp?.size || 'Medium';
  s.classes = (Array.isArray(s.classes) ? s.classes : []).map(normClassEntry).filter(Boolean);
  s.level = clamp(int(s.level, 1), 1, 20);
  const ab = s.abilities || {};
  s.abilities = Object.fromEntries(ABILITY_IDS.map((a) => [a, clamp(int(ab[a], 10), 1, 30)]));
  s.saveProfs = Array.isArray(s.saveProfs) ? s.saveProfs.filter((a) => ABILITY_IDS.includes(a)) : null;
  s.skills = Object.fromEntries(Object.entries(s.skills || {}).filter(([k]) => SKILLS.some((x) => x.id === k)).map(([k, v]) => [k, v === true ? 1 : clamp(int(v), 0, 2)]));
  for (const k of ['tools', 'languages', 'weapons', 'attuned', 'effects']) s[k] = Array.isArray(s[k]) ? s[k] : [];
  s.feats = (Array.isArray(s.feats) ? s.feats : []).map(slug).filter(Boolean);
  s.armor = normArmor(s.armor);
  s.shield = s.shield === true ? 2 : Math.max(0, int(s.shield));
  s.acBonus = int(s.acBonus); s.initBonus = int(s.initBonus);
  s.acMode = s.acMode === 'manual' || s.acMode === 'auto' ? s.acMode : typeof s.ac === 'number' ? 'manual' : 'auto';
  s.ac = int(s.ac, 10);
  s.speed = Math.max(0, int(s.speed, sp?.speed ?? 30));
  s.speeds = s.speeds && typeof s.speeds === 'object' ? s.speeds : {};
  const hp = s.hp || {};
  const max = Math.max(1, int(hp.max, 1));
  s.hp = { current: clamp(int(hp.current, max), 0, max), max, temp: Math.max(0, int(hp.temp)) };
  s.hpMethod = s.hpMethod === 'roll' ? 'roll' : 'fixed';
  s.hitDice = Object.fromEntries(Object.entries(s.hitDice || {}).filter(([d]) => dieFaces(d) > 0)
    .map(([d, v]) => { const mx = Math.max(0, int(v?.max)); return [normDie(d), { max: mx, used: clamp(int(v?.used), 0, mx) }]; }));
  const ds = s.deathSaves || {};
  s.deathSaves = { success: clamp(int(ds.success), 0, 3), failure: clamp(int(ds.failure), 0, 3), stable: !!ds.stable };
  s.conditions = (Array.isArray(s.conditions) ? s.conditions : []).filter((c) => c && c.id).map((c) => ({ id: String(c.id), name: str(c.name ?? c.nom) || condName(c.id) }));
  s.exhaustion = clamp(int(s.exhaustion), 0, 6);
  s.inspiration = !!s.inspiration;
  s.concentration = s.concentration && typeof s.concentration === 'object' ? { spell: str(s.concentration.spell) || 'sort', ...(s.concentration.since ? { since: s.concentration.since } : {}) } : null;
  s.slots = Object.fromEntries(Object.entries(s.slots || {}).filter(([l]) => int(l) >= 1 && int(l) <= 9)
    .map(([l, v]) => { const mx = Math.max(0, int(v?.max)); const o = { max: mx, used: Math.max(0, int(v?.used)) }; if (int(v?.extra) > 0) o.extra = int(v.extra); return [String(int(l)), o]; }));
  const ps = s.pactSlots || {};
  s.pactSlots = { max: Math.max(0, int(ps.max)), used: Math.max(0, int(ps.used)), level: clamp(int(ps.level), 0, 9) };
  s.resources = s.resources && typeof s.resources === 'object' ? s.resources : {};
  const m = s.money || {};
  s.money = Object.fromEntries(COIN_ORDER.map((c) => [c, Math.max(0, int(m[c]))]));
  s.inventory = (Array.isArray(s.inventory) ? s.inventory : []).filter(Boolean).map(normItem);
  s.masteries = s.masteries && typeof s.masteries === 'object' ? s.masteries : {};
  s.combat = { ...DEF_COMBAT(), ...(s.combat || {}) };
  if (typeof s.combat.shots !== 'object' || s.combat.shots === null) s.combat.shots = {};
  const se = s.session || {};
  s.session = { number: se.number ?? null, date: se.date ?? null, active: !!se.active, id: se.id ?? null };
  return s;
}
const condName = (id) => { const c = conditionInfo(id); return c ? label(c.en, c.fr) : id; };

/** Recalcule les valeurs stockées qui découlent des classes (niveau, dés de vie, emplacements, ressources, CA auto). */
function sync(s) {
  const hasClasses = s.classes.length > 0;
  if (hasClasses) s.level = clamp(s.classes.reduce((t, e) => t + e.level, 0), 1, 20);
  const pb = profBonus(s.level), md = mods(s);
  if (hasClasses) {
    const hd = {};
    for (const e of s.classes) { const d = `d${getClass(e.id)?.hd || 8}`; hd[d] = (hd[d] || 0) + e.level; }
    s.hitDice = Object.fromEntries(Object.entries(hd).sort((a, b) => dieFaces(b[0]) - dieFaces(a[0]))
      .map(([d, mx]) => [d, { max: mx, used: clamp(s.hitDice[d]?.used || 0, 0, mx) }]));
    const sp = spellSlots(s.classes);
    const slots = {};
    sp.slots.forEach((mx, i) => {
      const prev = s.slots[String(i + 1)];
      slots[String(i + 1)] = { max: mx, used: clamp(prev?.used || 0, 0, mx + (prev?.extra || 0)), ...(prev?.extra ? { extra: prev.extra } : {}) };
    });
    s.slots = slots;
    s.pactSlots = { max: sp.pact.count, used: clamp(s.pactSlots.used, 0, sp.pact.count), level: sp.pact.level };
  }
  const next = {};
  for (const r of characterResources({ classes: s.classes, species: s.species, level: s.level, pb, mods: md })) {
    const prev = s.resources[r.id];
    next[r.id] = { max: r.max, used: clamp(int(prev?.used), 0, r.max), recover: r.recover, name: r.fr, nameEn: r.en, auto: true, ...(r.pool ? { pool: true } : {}) };
  }
  for (const [id, r] of Object.entries(s.resources)) {
    if (next[id] || !r || r.auto) continue;
    const mx = Math.max(0, int(r.max));
    next[id] = { max: mx, used: clamp(int(r.used), 0, mx), recover: ['long', 'short', 'short1', 'none'].includes(r.recover) ? r.recover : 'long', name: str(r.name) || id, nameEn: str(r.nameEn), auto: false };
  }
  s.resources = next;
  if (s.acMode === 'auto') s.ac = computeAc(s, md);
  return s;
}

/** CA calculée : armure (+ Dex selon le type) ou meilleure Défense sans armure, + bouclier + bonus divers. */
function computeAc(s, md) {
  const shield = s.shield || 0, bonus = s.acBonus || 0;
  if (s.armor) {
    const a = s.armor;
    const dex = a.type === 'heavy' ? 0 : a.type === 'medium' ? Math.min(2, md.dex) : md.dex;
    return a.base + dex + shield + bonus + (hasFeat(s, 'defense') ? 1 : 0);
  }
  const opts = [10 + md.dex];
  if (classLevel(s, 'barbarian')) opts.push(10 + md.dex + md.con);
  if (classLevel(s, 'monk') && !shield) opts.push(10 + md.dex + md.wis);
  if (s.classes.some((e) => e.id === 'sorcerer' && e.subclass === 'draconic-sorcery' && e.level >= 3)) opts.push(10 + md.dex + md.cha);
  return Math.max(...opts) + shield + bonus;
}

/** PV maximum par défaut : dé de vie maximal au niveau 1 de la première classe, puis valeur fixe ; + Con par niveau ; + bonus d'espèce. */
function defaultMaxHp(s) {
  const md = mods(s);
  if (!s.classes.length) return 1;
  let hp = 0, first = true;
  for (const e of s.classes) {
    const c = getClass(e.id);
    for (let l = 1; l <= e.level; l++) {
      hp += first ? Math.max(1, (c?.hd || 8) + md.con) : fixedHp(e.id, md.con);
      first = false;
    }
  }
  return hp + extraHp(s, s.level) + s.classes.filter((e) => e.id === 'sorcerer' && e.subclass === 'draconic-sorcery' && e.level >= 3).reduce((t, e) => t + e.level, 0);
}
/** PV supplémentaires par niveau gagné (Ténacité naine, don Robuste). */
const extraHp = (s, levels) => levels * ((getSpecies(s.species)?.hpPerLevel || 0) + (hasFeat(s, 'tough') ? 2 : 0));

// ------------------------------------------------------------ création
/**
 * Nouvelle fiche. opts : { name, species, classes: [{id, level, subclass}] (ou class/level/subclass), abilities,
 *   skills {id: 1|2}, saveProfs, feats, armor, shield, ac (CA saisie), speed, hp (nombre ou {max, current, temp}),
 *   money, inventory, weapons, tools, languages, notes, … }.
 * Suivi léger : { name, hp: 22, ac: 15 } suffit.
 */
export function newSheet(opts = {}) {
  const o = clone(opts) || {};
  if (typeof o.hp === 'number') o.hp = { max: o.hp };
  if (o.class && !o.classes) o.classes = [{ id: o.class, level: o.level || 1, subclass: o.subclass }];
  delete o.class; delete o.subclass;
  const givenMax = o.hp && Number(o.hp.max) > 0;
  const rawCur = o.hp && o.hp.current !== undefined && o.hp.current !== null ? int(o.hp.current, 0) : null;
  const s = normalize(o);
  sync(s);
  if (!givenMax) s.hp.max = defaultMaxHp(s);
  s.hp.current = clamp(rawCur === null ? s.hp.max : rawCur, 0, s.hp.max);
  return s;
}

// ------------------------------------------------------------ valeurs dérivées
function saveProfList(s) {
  const set = new Set(s.saveProfs ?? (s.classes[0] ? getClass(s.classes[0].id)?.saves || [] : []));
  if (classLevel(s, 'rogue') >= 15) { set.add('wis'); set.add('cha'); } // Esprit fuyant
  if (classLevel(s, 'monk') >= 14) ABILITY_IDS.forEach((a) => set.add(a)); // Survivant discipliné
  return set;
}
const saveBonus = (s, ab) => abilityMod(s.abilities[ab]) + (saveProfList(s).has(ab) ? profBonus(s.level) : 0);

/** Valeurs dérivées d'une fiche (ne la modifie pas). */
export function derive(sheet) {
  const s = sync(normalize(clone(sheet || {}))); // copie complétée : tolère les fiches anciennes ou partielles
  const lvl = s.classes.length ? clamp(s.classes.reduce((t, e) => t + e.level, 0), 1, 20) : s.level;
  const pb = profBonus(lvl), md = mods(s);
  const profs = saveProfList(s);
  const saves = Object.fromEntries(ABILITY_IDS.map((a) => [a, { bonus: md[a] + (profs.has(a) ? pb : 0), prof: profs.has(a) }]));
  const joat = classLevel(s, 'bard') >= 2 ? Math.floor(pb / 2) : 0; // Touche-à-tout
  const skills = {};
  for (const sk of SKILLS) {
    const p = s.skills[sk.id] || 0;
    skills[sk.id] = { bonus: md[sk.ab] + p * pb + (p ? 0 : joat), prof: p, ab: sk.ab };
  }
  const exh = s.exhaustion;
  // Vitesse : base, Déplacement sans armure (moine), Déplacement rapide (barbare), épuisement.
  let speedBonus = 0;
  const monk = classLevel(s, 'monk'), barb = classLevel(s, 'barbarian');
  if (monk && !s.armor && !s.shield) speedBonus += classStats('monk', monk).unarmoredMovement || 0;
  if (barb >= 5 && s.armor?.type !== 'heavy') speedBonus += 10;
  const speeds = Object.fromEntries(Object.entries(s.speeds).map(([k, v]) => [k, Math.max(0, int(v) - 5 * exh)]));
  const spellcasting = s.classes.filter((e) => spellAbility(e) && casterType(e)).map((e) => {
    const ab = spellAbility(e);
    return { classId: e.id, ability: ab, dc: 8 + md[ab] + pb, attack: md[ab] + pb };
  });
  const sp = s.classes.length ? spellSlots(s.classes) : null;
  const slots = Object.entries(s.slots).map(([l, v]) => {
    const max = sp ? sp.slots[Number(l) - 1] || 0 : v.max;
    return { level: Number(l), max, extra: v.extra || 0, used: v.used, available: Math.max(0, max + (v.extra || 0) - v.used) };
  }).filter((x) => x.max + x.extra > 0).sort((a, b) => a.level - b.level);
  const ps = s.pactSlots;
  const classStatsOut = {};
  for (const e of s.classes) {
    const st = classStats(e.id, e.level);
    if (e.id === 'rogue') Object.assign(st, { sneakAttack: `${st.sneakAttack}d6`, sneakDice: st.sneakAttack, dc: 8 + md.dex + pb });
    if (e.id === 'monk') Object.assign(st, { martialArts: `d${st.martialArts}`, dc: 8 + md.wis + pb });
    if (e.id === 'bard') st.inspirationDie = `d${st.inspirationDie}`;
    if (e.id === 'cleric' && st.divineSparkDice) st.divineSpark = `${st.divineSparkDice}d8`;
    classStatsOut[e.id] = st;
  }
  const weaponMod = (w) => {
    if (w.ability === 'finesse') return Math.max(md.str, md.dex);
    return md[ABILITY_IDS.includes(w.ability) ? w.ability : 'str'];
  };
  const attacks = s.weapons.map((w) => {
    const m = weaponMod(w), bonus = int(w.bonus);
    const ranged = /ammunition|munition/i.test(w.props || '') || w.ranged === true;
    const hit = m + (w.prof === false ? 0 : pb) + bonus + (ranged && hasFeat(s, 'archery') ? 2 : 0);
    // Propriété Légère : pas de modificateur sur l'attaque supplémentaire, sauf s'il est négatif.
    const dm = (w.addMod !== false || m < 0) ? m : 0;
    const flat = dm + bonus;
    return { ...w, hit, dmg: `${w.die || '1d4'}${flat ? signAscii(flat) : ''}` };
  });
  const species = getSpecies(s.species);
  return {
    level: lvl, pb, mods: md, abilities: { ...s.abilities }, saves, skills,
    init: md.dex + (hasFeat(s, 'alert') ? pb : 0) + s.initBonus,
    passive: { perception: 10 + skills.perception.bonus, insight: 10 + skills.insight.bonus, investigation: 10 + skills.investigation.bonus },
    ac: s.acMode === 'manual' ? s.ac : computeAc(s, md), acMode: s.acMode,
    speed: Math.max(0, s.speed + speedBonus - 5 * exh), speeds,
    hp: { ...s.hp }, hpState: hpState(s), exhaustion: exh, d20malus: 2 * exh,
    dead: isDead(s), dying: s.hp.current === 0 && !isDead(s) && !s.deathSaves.stable, stable: s.hp.current === 0 && s.deathSaves.stable,
    spellcasting, spellDc: spellcasting[0]?.dc ?? null, spellAttack: spellcasting[0]?.attack ?? null,
    casterLevel: sp ? sp.casterLevel : 0, slots,
    pact: { max: ps.max, used: ps.used, available: Math.max(0, ps.max - ps.used), level: ps.level },
    resources: Object.entries(s.resources).map(([id, r]) => ({ id, name: r.name, nameEn: r.nameEn, max: r.max, used: r.used, value: r.max - r.used, recover: r.recover, pool: !!r.pool, auto: !!r.auto })),
    hitDice: Object.entries(s.hitDice).map(([die, v]) => ({ die, max: v.max, used: v.used, available: v.max - v.used })),
    classes: s.classes.map((e) => { const c = getClass(e.id); const sub = c?.subclasses[e.subclass]; return { ...e, en: c?.en || e.id, fr: c?.fr || e.id, hd: c?.hd || 8, subclassEn: sub?.en || e.subclass, subclassFr: sub?.fr || e.subclass }; }),
    classStats: classStatsOut, attacks,
    tools: s.tools.map((t) => { const ab = t.ability || t.ab || 'dex'; return { ...t, bonus: md[ab] + int(t.prof) * pb }; }),
    attunementMax: s.classes.some((e) => e.id === 'rogue' && e.subclass === 'thief' && e.level >= 13) ? 4 : 3,
    luck: !!species?.luck, concentration: s.concentration, conditions: s.conditions.map((c) => ({ ...c })),
    auraOfProtection: classLevel(s, 'paladin') >= 6 ? Math.max(1, md.cha) : 0,
  };
}

// ------------------------------------------------------------ états, combat
function hasCond(s, id) { return s.conditions.some((c) => c.id === id); }
function addCond(s, id, name) {
  if (hasCond(s, id)) return false;
  s.conditions.push({ id, name: name || condName(id) });
  return true;
}
function delCond(s, id) {
  const n = s.conditions.length;
  s.conditions = s.conditions.filter((c) => c.id !== id);
  return n !== s.conditions.length;
}
function endConcentration(s, msgs, why) {
  if (!s.concentration) return;
  msgs.push(M('warn', `Concentration rompue (${s.concentration.spell}) : ${why}.`, 'concentration-lost', { spell: s.concentration.spell }));
  s.concentration = null;
}
function wake(s, msgs) {
  s.deathSaves = { success: 0, failure: 0, stable: false };
  delCond(s, 'unconscious');
  addCond(s, 'prone');
  msgs.push(M('info', `${s.name} reprend conscience mais reste À terre (Prone) : se relever coûte la moitié de la vitesse.`, 'wake-prone'));
}
const combatLog = (s, t) => {
  if (!s.combat.active) return;
  s.combat.log.push({ r: s.combat.round, t });
  if (s.combat.log.length > 120) s.combat.log.shift();
};
const cstat = (s, k, n) => { if (s.combat.active) s.combat.stats[k] = (s.combat.stats[k] || 0) + n; };

// ------------------------------------------------------------ recherche (objets, ressources)
const itemLabel = (it) => label(it.nameEn, it.name);
/** Objet d'inventaire par id ou nom (FR/EN, partiel, pluriel toléré). Lève RuleError si absent ou ambigu (sauf must=false). */
export function findItem(inventory, query, must = true) {
  const q = norm(query);
  if (!q) return must ? fail('Quel objet ?', 'item-missing') : null;
  const byId = inventory.find((i) => i.id === query);
  if (byId) return byId;
  const exact = inventory.filter((i) => [norm(i.name), norm(i.nameEn)].includes(q));
  if (exact.length) return exact[0];
  const sing = (x) => x.replace(/s\b/g, '');
  const part = inventory.filter((i) => {
    const a = norm(i.name), b = norm(i.nameEn);
    return a.includes(q) || (b && b.includes(q)) || sing(a).includes(sing(q)) || (b && sing(b).includes(sing(q)));
  });
  if (part.length === 1) return part[0];
  if (part.length > 1) fail(`Plusieurs objets correspondent à « ${query} » : ${part.map(itemLabel).join(', ')}.`, 'item-ambiguous');
  return must ? fail(`Aucun objet ne correspond à « ${query} ».`, 'item-not-found') : null;
}
/** Identifiant de ressource de la fiche par id, nom FR/EN ou alias. */
function resourceId(s, q) {
  if (q && s.resources[q]) return q;
  const n = norm(q);
  const own = Object.entries(s.resources).find(([id, r]) => [id.replace(/-/g, ' '), norm(r.name), norm(r.nameEn)].includes(n.replace(/-/g, ' ')));
  if (own) return own[0];
  const def = findResourceDefs(q).find((d) => s.resources[d.id]);
  if (def) return def.id;
  return fail(`Ressource inconnue sur cette fiche : « ${q} ».`, 'resource-not-found');
}
const recLabel = (r) => ({ short: 'repos court ou long', short1: 'repos court (1) ou long (toutes)', long: 'repos long', none: 'manuel' }[r] || r);

// ------------------------------------------------------------ actions : points de vie
const H = {};

H.damage = (s, a) => {
  let n = toInt(a.amount ?? a.n, 'nombre de dégâts');
  if (n <= 0) fail('Les dégâts doivent être positifs.', 'damage-positive');
  if (isDead(s)) fail(`${s.name} est mort : impossible de subir des dégâts.`, 'dead');
  if (a.resist) n = Math.floor(n / 2);
  if (a.vuln) n *= 2;
  const hp = s.hp, msgs = [];
  const before = hp.current, tempBefore = hp.temp;
  const abs = Math.min(hp.temp, n);
  hp.temp -= abs;
  const rest = n - abs;
  if (abs) msgs.push(M('info', `${abs} absorbé(s) par les PV temporaires.`, 'temp-absorbed', { n: abs }));
  if (before === 0) {
    if (rest > 0) {
      if (rest >= hp.max) {
        s.deathSaves.failure = 3;
        msgs.push(M('danger', `Dégâts massifs à 0 PV (${rest} ≥ ${hp.max}) : mort instantanée selon les règles. Vérifie avec le MJ.`, 'instant-death', { rest, max: hp.max }));
      } else {
        const k = a.crit ? 2 : 1;
        s.deathSaves.stable = false;
        s.deathSaves.failure = Math.min(3, s.deathSaves.failure + k);
        msgs.push(M('warn', `Dégâts à 0 PV : ${k === 2 ? '2 échecs (coup critique)' : '1 échec'} au jet contre la mort.`, 'death-fail-damage', { n: k }));
        if (s.deathSaves.failure >= 3) msgs.push(M('danger', `3 échecs : ${s.name} meurt (sauf intervention). Préviens le MJ.`, 'dead'));
      }
    }
  } else {
    const overflow = rest - before;
    hp.current = Math.max(0, before - rest);
    if (hp.current === 0) {
      if (overflow >= hp.max) {
        s.deathSaves.failure = 3;
        msgs.push(M('danger', `DÉGÂTS MASSIFS : ${overflow} dégâts restants ≥ ${hp.max} PV max = mort instantanée (règle 2024). Vérifie avec le MJ.`, 'massive-damage', { overflow, max: hp.max }));
      } else {
        addCond(s, 'unconscious');
        s.deathSaves = { success: 0, failure: 0, stable: false };
        msgs.push(M('danger', `${s.name} tombe à 0 PV : Inconscient (Unconscious). À son tour : jet de sauvegarde contre la mort (d20, 10+ = succès).`, 'down'));
      }
    } else if (2 * hp.current <= hp.max && 2 * before > hp.max) {
      msgs.push(M('warn', `${s.name} est En péril (Bloodied) : moitié de ses PV ou moins.`, 'bloodied'));
    }
  }
  if (s.concentration) {
    if (hp.current === 0) endConcentration(s, msgs, isDead(s) ? 'mort' : 'inconscient');
    else {
      const dc = Math.min(30, Math.max(10, Math.floor(n / 2)));
      const bonus = saveBonus(s, 'con');
      msgs.push(M('warn', `Concentration (${s.concentration.spell}) : jet de sauvegarde de Constitution DD ${dc} (${sign(bonus)}).`, 'concentration-save', { dc, bonus, spell: s.concentration.spell }));
    }
  }
  cstat(s, 'taken', (before - hp.current) + abs);
  combatLog(s, `−${n} PV${a.reason ? ' (' + a.reason + ')' : ''}`);
  const d = `PV ${before} → ${hp.current}` + (tempBefore !== hp.temp ? ` (temp ${tempBefore} → ${hp.temp})` : '') + (a.reason ? ` · ${a.reason}` : '');
  return { q: `−${n} PV`, d, msgs };
};

H.heal = (s, a) => {
  const n = toInt(a.amount ?? a.n, 'nombre de PV');
  if (n <= 0) fail('Les soins doivent être positifs.', 'heal-positive');
  if (isDead(s)) fail(`${s.name} est mort : il faut un retour à la vie (action revive).`, 'dead');
  const hp = s.hp, msgs = [];
  const before = hp.current;
  if (before === 0) wake(s, msgs);
  hp.current = Math.min(hp.max, before + n);
  cstat(s, 'healed', hp.current - before);
  combatLog(s, `+${n} PV${a.reason ? ' (' + a.reason + ')' : ''}`);
  return { q: `+${n} PV`, d: `PV ${before} → ${hp.current}` + (a.reason ? ` · ${a.reason}` : ''), msgs };
};

H.setHp = (s, a) => {
  const n = toInt(a.value ?? a.n, 'nombre de PV');
  const hp = s.hp, before = hp.current, msgs = [];
  hp.current = clamp(n, 0, hp.max);
  if (hp.current > 0 && before === 0) wake(s, msgs);
  if (hp.current === 0 && before > 0) {
    addCond(s, 'unconscious');
    s.deathSaves = { success: 0, failure: 0, stable: false };
    endConcentration(s, msgs, 'inconscient');
    msgs.push(M('danger', `${s.name} est à 0 PV : Inconscient (Unconscious).`, 'down'));
  }
  return { q: `PV = ${hp.current}`, d: `PV ${before} → ${hp.current}`, msgs };
};

H.tempHp = (s, a) => {
  const n = toInt(a.amount ?? a.n, 'nombre de PV temporaires');
  if (n < 0) fail('Les PV temporaires ne peuvent pas être négatifs.', 'temp-negative');
  const before = s.hp.temp;
  const mode = n === 0 ? 'replace' : a.mode === 'replace' ? 'replace' : 'max';
  s.hp.temp = mode === 'replace' ? n : Math.max(before, n);
  const msgs = mode === 'max' && n < before ? [M('info', `Déjà ${before} PV temporaires : ils ne se cumulent pas, on garde le plus grand.`, 'temp-keep-highest', { before })] : [];
  return { q: `PV temporaires ${before} → ${s.hp.temp}`, d: '', msgs };
};

const DS_KEYS = { success: 'success', succes: 'success', reussite: 'success', s: 'success', failure: 'failure', fail: 'failure', echec: 'failure', e: 'failure', f: 'failure', nat1: 'nat1', nat20: 'nat20', stable: 'stable', stabilise: 'stable', reset: 'reset' };
H.deathSave = (s, a) => {
  let kind = DS_KEYS[norm(a.result ?? a.k ?? '').replace(/\s/g, '')];
  if (!kind && a.roll !== undefined) {
    const r = toInt(a.roll, 'résultat du d20');
    if (r < 1 || r > 20) fail('Le d20 donne un résultat entre 1 et 20.', 'd20-range');
    kind = r === 1 ? 'nat1' : r === 20 ? 'nat20' : r >= 10 ? 'success' : 'failure';
  }
  if (!kind) fail('Résultat de jet contre la mort inconnu (succès, échec, nat1, nat20, stable, reset).', 'death-save-unknown');
  const ds = s.deathSaves, msgs = [];
  if (kind === 'reset') {
    s.deathSaves = { success: 0, failure: 0, stable: false };
    return { q: 'Jets contre la mort remis à zéro', d: '', msgs };
  }
  if (s.hp.current > 0) fail(`${s.name} n’est pas à 0 PV : pas de jet contre la mort.`, 'not-down');
  if (isDead(s)) fail(`${s.name} est déjà mort.`, 'dead');
  if (kind === 'nat20') {
    s.hp.current = 1;
    wake(s, msgs);
    msgs.unshift(M('info', `20 naturel ! ${s.name} revient à 1 PV.`, 'nat20'));
    return { q: 'Jet contre la mort : 20 naturel', d: `${s.name} revient à 1 PV`, msgs };
  }
  if (kind === 'stable') {
    s.deathSaves = { success: 0, failure: 0, stable: true };
    msgs.push(M('info', `${s.name} est stable : toujours à 0 PV et Inconscient, il regagne 1 PV après 1d4 heures.`, 'stable'));
    return { q: 'Stabilisé', d: '', msgs };
  }
  if (kind === 'success') ds.success += 1;
  else ds.failure += kind === 'nat1' ? 2 : 1;
  ds.success = Math.min(3, ds.success); ds.failure = Math.min(3, ds.failure);
  const label0 = { success: 'succès', failure: 'échec', nat1: '1 naturel (2 échecs)' }[kind];
  const d = `${ds.success} succès / ${ds.failure} échecs`;
  if (ds.failure >= 3) msgs.push(M('danger', `3 échecs : ${s.name} meurt. Préviens le MJ.`, 'dead'));
  else if (ds.success >= 3) {
    s.deathSaves = { success: 0, failure: 0, stable: true };
    msgs.push(M('info', `3 succès : ${s.name} est stable. Toujours à 0 PV, plus de jets ; 1 PV après 1d4 heures.`, 'stable'));
  }
  return { q: `Jet contre la mort : ${label0}`, d, msgs };
};

H.revive = (s, a) => {
  if (!isDead(s)) fail(`${s.name} n’est pas mort.`, 'not-dead');
  const n = clamp(a.hp === undefined ? 1 : toInt(a.hp, 'nombre de PV'), 1, s.hp.max);
  s.deathSaves = { success: 0, failure: 0, stable: false };
  s.exhaustion = Math.min(s.exhaustion, 5);
  delCond(s, 'unconscious');
  s.hp.current = n;
  return { q: `Retour à la vie (${n} PV)`, d: a.reason || '', msgs: [M('info', `${s.name} revient à la vie avec ${n} PV.`, 'revived')] };
};

// ------------------------------------------------------------ dés de vie et repos
/** Dépense de dés de vie (sur place). Renvoie {values, dice, gain, before}. */
function spendDice(s, a, ctx) {
  const types = Object.keys(s.hitDice);
  if (!types.length) fail('Aucun dé de vie sur cette fiche.', 'no-hit-dice');
  const avail = (d) => (s.hitDice[d] ? s.hitDice[d].max - s.hitDice[d].used : 0);
  let list;
  if (Array.isArray(a.rolls) && a.rolls.length) {
    list = a.rolls.map((r) => (r && typeof r === 'object'
      ? { die: normDie(r.die), value: toInt(r.value ?? r.roll, 'résultat de dé') }
      : { die: null, value: toInt(r, 'résultat de dé') }));
  } else if (a.count !== undefined) {
    const c = toInt(a.count, 'nombre de dés');
    if (c < 1) fail('Nombre de dés invalide.', 'invalid-number');
    list = Array.from({ length: c }, () => ({ die: null, value: null }));
  } else fail('Indique le résultat de chaque dé de vie.', 'hit-dice-rolls');
  // Type de dé par défaut : celui demandé, sinon le plus gros encore disponible.
  const want = normDie(a.die);
  if (want && !s.hitDice[want]) fail(`Pas de dé de vie ${want} sur cette fiche.`, 'no-hit-dice');
  const pick = want || types.slice().sort((x, y) => dieFaces(y) - dieFaces(x)).find((d) => avail(d) > 0) || types[0];
  const count = {};
  for (const r of list) {
    r.die = r.die || pick;
    if (!s.hitDice[r.die]) fail(`Pas de dé de vie ${r.die} sur cette fiche.`, 'no-hit-dice');
    const f = dieFaces(r.die);
    if (r.value !== null && (r.value < 1 || r.value > f)) fail(`Un dé de vie (${r.die}) donne un résultat entre 1 et ${f}.`, 'hit-die-range');
    count[r.die] = (count[r.die] || 0) + 1;
  }
  for (const [d, c] of Object.entries(count)) if (c > avail(d)) fail(`Seulement ${avail(d)} dé(s) de vie ${d} disponible(s).`, 'hit-dice-left');
  if (s.hp.current === 0) fail('Règle 2024 : il faut au moins 1 PV pour un repos court (et donc pour dépenser des dés de vie).', 'need-1hp');
  const R = ctx.rng || rand;
  for (const r of list) if (r.value === null) r.value = R(dieFaces(r.die));
  const con = abilityMod(s.abilities.con);
  const gain = list.reduce((t, r) => t + Math.max(1, r.value + con), 0);
  const before = s.hp.current;
  for (const [d, c] of Object.entries(count)) s.hitDice[d].used += c;
  s.hp.current = Math.min(s.hp.max, before + gain);
  return { values: list.map((r) => r.value), dice: list.map((r) => r.die), gain, before, con };
}
const diceLeft = (s) => Object.entries(s.hitDice).map(([d, v]) => `${v.max - v.used}/${v.max} ${d}`).join(', ') || 'aucun';

H.spendHitDice = (s, a, ctx) => {
  const r = spendDice(s, a, ctx);
  const dice = [...new Set(r.dice)].join('+');
  return { q: `Dés de vie ×${r.values.length} (${dice})`, d: `jets ${r.values.join(', ')} (${sign(r.con)} chacun) · PV ${r.before} → ${s.hp.current}`, msgs: [], data: { rolls: r.values, gain: s.hp.current - r.before } };
};

H.shortRest = (s, a, ctx) => {
  if (isDead(s)) fail(`${s.name} est mort.`, 'dead');
  if (s.hp.current === 0) fail('Règle 2024 : il faut au moins 1 PV pour un repos court.', 'need-1hp');
  const parts = [], msgs = [];
  if ((Array.isArray(a.rolls) && a.rolls.length) || a.count !== undefined) {
    const r = spendDice(s, a, ctx);
    parts.push(`dés de vie ${r.values.join(', ')} : PV ${r.before} → ${s.hp.current}`);
  }
  const got = [];
  for (const r of Object.values(s.resources)) {
    if (!r.used) continue;
    if (r.recover === 'short') { r.used = 0; got.push(r.name); } else if (r.recover === 'short1') { r.used -= 1; got.push(`${r.name} +1`); }
  }
  if (s.pactSlots.used) { s.pactSlots.used = 0; got.push('emplacements de pacte'); }
  if (classLevel(s, 'ranger') >= 10 && s.exhaustion > 0) { s.exhaustion -= 1; got.push(`épuisement → ${s.exhaustion} (Infatigable)`); }
  if (got.length) parts.push(`récupéré : ${got.join(', ')}`);
  parts.push(`dés de vie restants ${diceLeft(s)}`);
  const hint = (id, txt) => { const r = s.resources[id]; if (r && r.used < r.max) msgs.push(M('info', txt, `hint-${id}`)); };
  const wiz = classLevel(s, 'wizard'), dru = classLevel(s, 'druid'), sor = classLevel(s, 'sorcerer');
  hint('arcane-recovery', `Restauration magique disponible : récupère des emplacements (total ≤ ${Math.ceil(wiz / 2)} niveaux, aucun de niveau 6+).`);
  hint('natural-recovery', `Ressourcement disponible : récupère des emplacements (total ≤ ${Math.ceil(dru / 2)} niveaux, aucun de niveau 6+).`);
  hint('sorcerous-restoration', `Restauration ensorcelée disponible : jusqu’à ${Math.floor(sor / 2)} points de sorcellerie.`);
  return { q: 'Repos court (Short Rest)', d: parts.join(' · '), msgs };
};

H.longRest = (s, a) => {
  if (isDead(s)) fail(`${s.name} est mort.`, 'dead');
  if (s.hp.current === 0) fail('Règle 2024 : il faut au moins 1 PV pour bénéficier d’un repos long. Fais-toi stabiliser et soigner d’abord.', 'need-1hp');
  const msgs = [], before = s.hp.current, ep = s.exhaustion;
  s.hp.current = s.hp.max; s.hp.temp = 0;
  for (const v of Object.values(s.hitDice)) v.used = 0; // 2024 : tous les dés de vie
  s.deathSaves = { success: 0, failure: 0, stable: false };
  delCond(s, 'unconscious');
  if (ep) s.exhaustion = ep - 1;
  for (const v of Object.values(s.slots)) { v.used = 0; delete v.extra; }
  s.pactSlots.used = 0;
  for (const r of Object.values(s.resources)) if (r.recover !== 'none') r.used = 0;
  s.effects = [];
  if (s.concentration) endConcentration(s, msgs, 'repos long');
  if (s.combat.active) s.combat = { ...DEF_COMBAT(), last: s.combat.last };
  let extra = '';
  if (a.ration) {
    const r = findItem(s.inventory, 'rations', false) || findItem(s.inventory, 'ration', false);
    if (r && r.qty > 0) { r.qty -= 1; extra = ` · ration mangée (reste ${r.qty})`; } else msgs.push(M('warn', 'Plus de rations dans le sac !', 'no-rations'));
  }
  if (getSpecies(s.species)?.resourceful) {
    if (s.inspiration) msgs.push(M('info', 'Ingénieux : Inspiration héroïque déjà acquise, donne-la à un autre PJ ou elle est perdue.', 'inspiration-already'));
    s.inspiration = true;
    extra += ' · Inspiration héroïque (Ingénieux)';
  }
  if (s.weapons.length || Object.keys(s.masteries).length) msgs.push(M('info', 'Tu peux changer une de tes bottes d’arme (Weapon Mastery).', 'weapon-mastery-swap'));
  return { q: 'Repos long (Long Rest)', d: `PV ${before} → ${s.hp.max}, tous les dés de vie, emplacements et ressources` + (ep ? `, épuisement ${ep} → ${ep - 1}` : '') + extra, msgs };
};

// ------------------------------------------------------------ sorts : emplacements, concentration
const slotList = (s) => Object.entries(s.slots).filter(([, v]) => v.max + (v.extra || 0) > 0).map(([l, v]) => `niv. ${l} : ${v.max + (v.extra || 0) - v.used}/${v.max}`).join(', ') || 'aucun';

H.useSlot = (s, a) => {
  const lvl = a.level === undefined || a.level === null || a.level === '' ? null : toInt(a.level, 'niveau d’emplacement');
  const P = s.pactSlots;
  const sl0 = lvl !== null ? s.slots[lvl] : null;
  const regular = !!sl0 && sl0.used < sl0.max + (sl0.extra || 0);
  const usePact = !!a.pact || (P.max > 0 && P.used < P.max && !regular && (lvl === null || lvl <= P.level));
  if (usePact) {
    if (!P.max) fail('Pas de magie de pacte sur cette fiche.', 'no-pact');
    if (lvl !== null && lvl > P.level) fail(`Tes emplacements de pacte sont de niveau ${P.level}.`, 'pact-level');
    if (P.used >= P.max) fail('Plus d’emplacement de pacte : repos court ou long.', 'no-slot-left');
    P.used += 1;
    return { q: `Emplacement de pacte (niv. ${P.level})`, d: `${P.max - P.used}/${P.max} restant(s)`, msgs: [] };
  }
  if (lvl === null) fail('Quel niveau d’emplacement ?', 'slot-level');
  if (lvl < 1 || lvl > 9) fail('Niveau d’emplacement entre 1 et 9.', 'slot-level');
  const sl = s.slots[lvl];
  if (!sl || !(sl.max + (sl.extra || 0))) fail(`Pas d’emplacement de niveau ${lvl} (${slotList(s)}).`, 'no-slot');
  if (sl.used >= sl.max + (sl.extra || 0)) fail(`Plus d’emplacement de niveau ${lvl} (${slotList(s)}).`, 'no-slot-left');
  sl.used += 1;
  const left = sl.max + (sl.extra || 0) - sl.used;
  return { q: `Emplacement de niveau ${lvl}`, d: `${left}/${sl.max} restant(s)`, msgs: left === 0 ? [M('warn', `Plus d’emplacement de niveau ${lvl}.`, 'slot-empty', { level: lvl })] : [] };
};

H.recoverSlot = (s, a) => {
  const n = a.n === undefined ? 1 : toInt(a.n, 'nombre');
  if (n < 1) fail('Nombre invalide.', 'invalid-number');
  if (a.pact || (a.level === undefined && s.pactSlots.max)) {
    const P = s.pactSlots;
    if (!P.used) fail('Aucun emplacement de pacte à récupérer.', 'nothing-to-recover');
    P.used = Math.max(0, P.used - n);
    return { q: 'Emplacement de pacte récupéré', d: `${P.max - P.used}/${P.max}`, msgs: [] };
  }
  const lvl = toInt(a.level, 'niveau d’emplacement');
  const sl = s.slots[lvl];
  if (!sl || !sl.used) fail(`Aucun emplacement de niveau ${lvl} à récupérer.`, 'nothing-to-recover');
  sl.used = Math.max(0, sl.used - n);
  return { q: `Emplacement de niveau ${lvl} récupéré`, d: `${sl.max + (sl.extra || 0) - sl.used}/${sl.max}`, msgs: [] };
};

/** Restauration magique (magicien) ou Ressourcement (druide, Cercle de la Terre) : slots {niveau: nombre}. */
H.arcaneRecovery = (s, a) => {
  const feat = a.feature === 'natural-recovery' || (!s.resources['arcane-recovery'] && s.resources['natural-recovery']) ? 'natural-recovery' : 'arcane-recovery';
  const r = s.resources[feat];
  if (!r) fail('Cette fiche n’a ni Restauration magique ni Ressourcement.', 'no-feature');
  if (r.used >= r.max) fail(`${r.name} déjà utilisée : il faut un repos long.`, 'resource-empty');
  const cl = classLevel(s, feat === 'arcane-recovery' ? 'wizard' : 'druid');
  const cap = Math.ceil(cl / 2);
  const want = Object.entries(a.slots || {}).map(([l, n]) => [toInt(l, 'niveau'), toInt(n, 'nombre')]).filter(([, n]) => n > 0);
  if (!want.length) fail('Quels emplacements récupérer ? (ex. {1: 2})', 'slot-level');
  let total = 0;
  for (const [l, n] of want) {
    if (l >= 6) fail('Aucun emplacement de niveau 6 ou plus avec cette aptitude.', 'slot-level');
    if (!s.slots[l] || s.slots[l].used < n) fail(`Pas assez d’emplacements de niveau ${l} dépensés.`, 'nothing-to-recover');
    total += l * n;
  }
  if (total > cap) fail(`Total ${total} niveaux > ${cap} (moitié du niveau de classe, arrondie au supérieur).`, 'recovery-cap');
  for (const [l, n] of want) s.slots[l].used -= n;
  r.used += 1;
  return { q: `${r.name} : ${want.map(([l, n]) => `${n} × niv. ${l}`).join(', ')}`, d: slotList(s), msgs: [] };
};

/** Rouerie magique (occultiste niveau 2+) : récupère jusqu'à la moitié (arrondie au supérieur) des emplacements de pacte. */
H.magicalCunning = (s) => {
  const r = s.resources['magical-cunning'];
  if (!r) fail('Cette fiche n’a pas Rouerie magique (occultiste niveau 2).', 'no-feature');
  if (r.used >= r.max) fail('Rouerie magique déjà utilisée : il faut un repos long.', 'resource-empty');
  const P = s.pactSlots;
  if (!P.used) fail('Aucun emplacement de pacte dépensé.', 'nothing-to-recover');
  const n = classLevel(s, 'warlock') >= 20 ? P.used : Math.min(P.used, Math.ceil(P.max / 2));
  P.used -= n; r.used += 1;
  return { q: `Rouerie magique : +${n} emplacement(s) de pacte`, d: `${P.max - P.used}/${P.max}`, msgs: [] };
};

/** Réserve arcanique (ensorceleur) : mode 'slotToPoints' (emplacement → points) ou 'pointsToSlot' (points → emplacement, niv. 1 à 5). */
H.fontOfMagic = (s, a) => {
  const pts = s.resources['sorcery-points'];
  if (!pts) fail('Pas de points de sorcellerie sur cette fiche.', 'no-feature');
  const lvl = toInt(a.level, 'niveau d’emplacement');
  if (a.mode === 'pointsToSlot') {
    const cost = FONT_OF_MAGIC[lvl];
    if (!cost) fail('On ne crée que des emplacements de niveau 1 à 5.', 'slot-level');
    if (classLevel(s, 'sorcerer') < cost[1]) fail(`Il faut être ensorceleur de niveau ${cost[1]} pour créer un emplacement de niveau ${lvl}.`, 'class-level');
    if (pts.max - pts.used < cost[0]) fail(`Il faut ${cost[0]} points de sorcellerie (il en reste ${pts.max - pts.used}).`, 'resource-empty');
    pts.used += cost[0];
    const sl = s.slots[lvl] || (s.slots[lvl] = { max: 0, used: 0 });
    if (sl.used > 0) sl.used -= 1; else sl.extra = (sl.extra || 0) + 1; // un emplacement créé en plus disparaît au repos long
    return { q: `Réserve arcanique : emplacement de niveau ${lvl} (−${cost[0]} points)`, d: `${pts.max - pts.used}/${pts.max} points`, msgs: [] };
  }
  const sl = s.slots[lvl];
  if (!sl || sl.used >= sl.max + (sl.extra || 0)) fail(`Pas d’emplacement de niveau ${lvl} disponible.`, 'no-slot-left');
  const gain = Math.min(lvl, pts.used);
  sl.used += 1; pts.used -= gain;
  const msgs = gain < lvl ? [M('info', 'Les points de sorcellerie ne dépassent pas le maximum de la table.', 'points-capped')] : [];
  return { q: `Réserve arcanique : emplacement de niveau ${lvl} → +${gain} points`, d: `${pts.max - pts.used}/${pts.max} points`, msgs };
};

H.concentration = (s, a, ctx) => {
  const on = a.on === undefined ? (a.spell ? true : !s.concentration) : !!a.on;
  const msgs = [];
  if (on) {
    if (isIncapacitated(s)) fail('Impossible de se concentrer en étant Incapable d’agir.', 'incapacitated');
    const spell = str(a.spell) || 'sort';
    if (s.concentration) msgs.push(M('info', `Fin de la concentration sur ${s.concentration.spell}.`, 'concentration-replaced', { spell: s.concentration.spell }));
    s.concentration = { spell, since: now(ctx) };
    combatLog(s, `Concentration : ${spell}`);
    return { q: `Concentration : ${spell}`, d: 'dégâts = sauvegarde de Constitution DD max(10, moitié des dégâts)', msgs };
  }
  if (!s.concentration) fail('Aucune concentration en cours.', 'no-concentration');
  const sp = s.concentration.spell;
  s.concentration = null;
  return { q: `Fin de concentration : ${sp}`, d: '', msgs };
};

// ------------------------------------------------------------ ressources de classe
H.useResource = (s, a) => {
  const id = resourceId(s, a.id ?? a.name);
  const r = s.resources[id];
  const n = a.n === undefined ? 1 : toInt(a.n, 'nombre');
  if (n < 1) fail('Nombre invalide.', 'invalid-number');
  const left = r.max - r.used;
  if (left < n) fail(`Il ne reste que ${left} ${r.name} (récupération : ${recLabel(r.recover)}).`, 'resource-empty');
  r.used += n;
  combatLog(s, `${r.name} −${n}`);
  const msgs = r.used >= r.max ? [M('warn', `Plus de ${r.name} : récupération au ${recLabel(r.recover)}.`, 'resource-depleted', { id })] : [];
  return { q: `${r.name} −${n}`, d: `${r.max - r.used}/${r.max}`, msgs };
};
H.recoverResource = (s, a) => {
  const id = resourceId(s, a.id ?? a.name);
  const r = s.resources[id];
  const n = a.n === undefined ? r.used : toInt(a.n, 'nombre');
  if (!r.used) fail(`${r.name} est déjà au maximum.`, 'nothing-to-recover');
  r.used = Math.max(0, r.used - n);
  return { q: `${r.name} +${n}`, d: `${r.max - r.used}/${r.max}`, msgs: [] };
};
H.setResource = (s, a) => {
  const key = a.id ?? a.name;
  let id = null;
  try { id = resourceId(s, key); } catch (e) { if (!(e instanceof RuleError)) throw e; }
  if (!id) {
    // Nouvelle ressource personnalisée (objet magique, don…).
    const mx = toInt(a.max ?? a.value, 'maximum');
    if (mx < 1) fail('Maximum invalide.', 'invalid-number');
    id = slug(key) || uid('r');
    const rec = ['long', 'short', 'short1', 'none'].includes(a.recover) ? a.recover : 'long';
    s.resources[id] = { max: mx, used: 0, recover: rec, name: str(a.name ?? key) || id, nameEn: str(a.nameEn), auto: false };
    if (a.value !== undefined && a.max !== undefined) s.resources[id].used = mx - clamp(toInt(a.value, 'valeur'), 0, mx);
    return { q: `Nouvelle ressource : ${s.resources[id].name}`, d: `${mx - s.resources[id].used}/${mx} · ${recLabel(rec)}`, msgs: [] };
  }
  const r = s.resources[id];
  if (a.max !== undefined) {
    if (r.auto) fail(`Le maximum de ${r.name} dépend de la classe : il se recalcule tout seul.`, 'resource-auto');
    r.max = Math.max(0, toInt(a.max, 'maximum'));
  }
  if (a.recover !== undefined && !r.auto && ['long', 'short', 'short1', 'none'].includes(a.recover)) r.recover = a.recover;
  const before = r.max - r.used;
  if (a.value !== undefined) r.used = r.max - clamp(toInt(a.value, 'valeur'), 0, r.max);
  r.used = clamp(r.used, 0, r.max);
  return { q: `${r.name} : ${before} → ${r.max - r.used}`, d: `/${r.max}`, msgs: [] };
};

// ------------------------------------------------------------ états, épuisement, inspiration
H.condition = (s, a) => {
  const q = a.id ?? a.name ?? a.q;
  const info = conditionInfo(q) || findCondition(q);
  const msgs = [];
  if (!info) {
    const name = str(q);
    if (!name) fail('Quelle condition ?', 'condition-missing');
    const id = 'x-' + slug(name);
    if (a.on === false || (a.on === undefined && hasCond(s, id))) {
      if (!delCond(s, id)) fail(`${name} n’est pas actif.`, 'condition-absent');
      return { q: `Condition retirée : ${name}`, d: '', msgs };
    }
    addCond(s, id, name);
    return { q: `Condition ajoutée : ${name}`, d: '', msgs };
  }
  const lab = label(info.en, info.fr);
  const present = hasCond(s, info.id);
  const add = a.on === undefined ? !present : !!a.on;
  if (add) {
    if (present) fail(`${lab} est déjà actif.`, 'condition-present');
    addCond(s, info.id);
    combatLog(s, `+ ${info.fr}`);
    msgs.push(M('info', info.brief.fr, `condition-${info.id}`));
    const sp = getSpecies(s.species);
    if (sp?.resist?.includes(info.id)) {
      const trait = { frightened: 'Brave', poisoned: 'Résilience naine', charmed: 'Ascendance féerique' }[info.id];
      msgs.push(M('info', `${trait} : avantage aux jets de sauvegarde pour éviter ou terminer l’état ${info.fr}.`, 'species-advantage', { condition: info.id }));
    }
    if (info.incap) endConcentration(s, msgs, info.fr);
    return { q: `Condition ajoutée : ${lab}`, d: '', msgs };
  }
  if (!present) fail(`${lab} n’est pas actif.`, 'condition-absent');
  delCond(s, info.id);
  if (info.id === 'unconscious' && addCond(s, 'prone')) msgs.push(M('info', 'Fin de l’état Inconscient : on reste À terre (Prone).', 'wake-prone'));
  combatLog(s, `− ${info.fr}`);
  return { q: `Condition retirée : ${lab}`, d: '', msgs };
};

H.exhaustion = (s, a) => {
  const before = s.exhaustion;
  s.exhaustion = clamp(a.value !== undefined ? toInt(a.value, 'niveau') : before + (a.delta === undefined ? 1 : toInt(a.delta, 'niveau')), 0, 6);
  const e = s.exhaustion;
  const msgs = e ? [M(e >= 6 ? 'danger' : 'warn', `Épuisement ${e} : −${2 * e} à tous les jets de d20, vitesse −${5 * e} ft.` + (e >= 6 ? ' Niveau 6 = mort.' : ''), e >= 6 ? 'dead' : 'exhaustion', { level: e })] : [];
  return { q: `Épuisement ${before} → ${e}`, d: '', msgs };
};

H.inspiration = (s, a) => {
  const before = s.inspiration;
  s.inspiration = a.on === undefined ? !before : !!a.on;
  const msgs = before && a.on === true ? [M('info', 'Déjà une Inspiration héroïque : donne-la à un PJ qui n’en a pas, sinon elle est perdue.', 'inspiration-already')] : [];
  return { q: `Inspiration héroïque : ${s.inspiration ? 'oui' : 'non'}`, d: '', msgs };
};

// ------------------------------------------------------------ argent
const coin = (u) => coinId(u ?? 'gp') || fail(`Monnaie inconnue : « ${u} » (pc, pa, pe, po, pp).`, 'unknown-coin');
H.money = (s, a) => {
  const n = toInt(a.amount ?? a.n, 'montant');
  const u = coin(a.unit);
  if (!n) fail('Montant nul.', 'zero-amount');
  const before = moneyStr(s.money);
  if (n > 0) s.money[u] += n; else s.money = pay(s.money, -n * COIN_CP[u]);
  return { q: `Argent ${n > 0 ? '+' : '−'}${Math.abs(n)} ${COIN_FR[u]}`, d: `${before} → ${moneyStr(s.money)}` + (a.reason ? ` · ${a.reason}` : ''), msgs: [] };
};
H.convert = (s, a) => {
  const n = toInt(a.amount ?? a.n, 'montant');
  const f = coin(a.from), t = coin(a.to);
  if (f === t || n <= 0) fail('Conversion invalide.', 'invalid-conversion');
  if (s.money[f] < n) fail(`Il n’y a que ${s.money[f]} ${COIN_FR[f]}.`, 'not-enough-money');
  const cp = n * COIN_CP[f];
  if (cp % COIN_CP[t]) fail(`${n} ${COIN_FR[f]} ne tombe pas juste en ${COIN_FR[t]}.`, 'invalid-conversion');
  s.money[f] -= n; s.money[t] += cp / COIN_CP[t];
  return { q: `Change ${n} ${COIN_FR[f]} → ${cp / COIN_CP[t]} ${COIN_FR[t]}`, d: moneyStr(s.money), msgs: [] };
};
H.buy = (s, a, ctx) => {
  const cost = toInt(a.cost ?? a.amount ?? 0, 'prix');
  const u = coin(a.unit);
  if (cost < 0) fail('Prix invalide.', 'invalid-number');
  const before = moneyStr(s.money);
  s.money = pay(s.money, cost * COIN_CP[u]);
  const r = H.itemAdd(s, { ...a, value: a.value ?? (a.qty ? cost / Math.max(1, int(a.qty, 1)) : cost) * COIN_CP[u] / 100 }, ctx);
  return { q: `Achat : ${r.q.replace(/^Ajouté : /, '')}`, d: `${cost} ${COIN_FR[u]} · ${before} → ${moneyStr(s.money)}`, msgs: r.msgs, data: r.data };
};
H.sell = (s, a, ctx) => {
  const it = findItem(s.inventory, a.id ?? a.query ?? a.name);
  const price = toInt(a.price ?? a.amount ?? 0, 'prix');
  const u = coin(a.unit);
  const lab = itemLabel(it);
  H.itemUse(s, { id: it.id, n: a.qty ?? a.n ?? 1, reason: 'vendu' }, ctx);
  if (price > 0) s.money[u] += price;
  return { q: `Vente : ${lab}`, d: `+${price} ${COIN_FR[u]} · bourse ${moneyStr(s.money)}`, msgs: [] };
};

// ------------------------------------------------------------ inventaire
H.itemAdd = (s, a) => {
  const name = str(a.name ?? a.nom);
  if (!name) fail('Nom d’objet manquant.', 'item-name');
  const qty = a.qty === undefined || a.qty === '' ? 1 : toInt(a.qty, 'quantité');
  if (qty <= 0) fail('Quantité invalide.', 'invalid-number');
  const en = str(a.nameEn ?? a.en);
  const ex = s.inventory.find((x) => norm(x.name) === norm(name) || (en && norm(x.nameEn) === norm(en)) || (x.nameEn && norm(x.nameEn) === norm(name)));
  if (ex) {
    ex.qty += qty;
    if (a.note) ex.note = str(a.note);
    return { q: `${itemLabel(ex)} +${qty}`, d: `→ ${ex.qty}`, msgs: [], data: { id: ex.id } };
  }
  const it = normItem({ id: a.id, name, nameEn: en, qty, cat: a.cat, note: a.note, tracked: a.tracked, value: a.value });
  s.inventory.push(it);
  const cat = ITEM_CATEGORIES.find((c) => c.id === it.cat);
  return { q: `Ajouté : ${itemLabel(it)} ×${qty}`, d: (cat ? cat.fr : it.cat) + (it.note ? ` · ${it.note}` : ''), msgs: [], data: { id: it.id } };
};
H.itemUse = (s, a) => {
  const it = findItem(s.inventory, a.id ?? a.query ?? a.name);
  const n = a.n === undefined && a.qty === undefined ? 1 : toInt(a.n ?? a.qty, 'quantité');
  if (n <= 0) fail('Quantité invalide.', 'invalid-number');
  if (it.qty < n) fail(`Il ne reste que ${it.qty} × ${itemLabel(it)}.`, 'item-qty');
  it.qty -= n;
  const msgs = [];
  let q = `${itemLabel(it)} −${n}`;
  if (it.qty === 0 && !it.tracked) {
    s.inventory = s.inventory.filter((x) => x !== it);
    s.attuned = s.attuned.filter((x) => x !== it.id);
    q = `Retiré : ${itemLabel(it)}`;
  } else if (it.qty === 0) msgs.push(M('warn', `Plus aucun(e) ${it.name} !`, 'item-empty'));
  else if (it.tracked && it.qty <= 3) msgs.push(M('warn', `Attention : plus que ${it.qty} ${it.name}.`, 'item-low', { qty: it.qty }));
  combatLog(s, `${it.name} −${n}`);
  return { q, d: `→ ${it.qty}` + (a.reason ? ` · ${a.reason}` : ''), msgs };
};
H.itemSet = (s, a) => {
  const it = findItem(s.inventory, a.id ?? a.query ?? a.name);
  const n = toInt(a.qty ?? a.n, 'quantité');
  if (n < 0) fail('Quantité invalide.', 'invalid-number');
  const before = it.qty;
  it.qty = n;
  return { q: `${itemLabel(it)} : ${before} → ${n}`, d: '', msgs: [] };
};
H.itemUpdate = (s, a) => {
  const it = s.inventory.find((x) => x.id === a.id) || fail('Objet introuvable.', 'item-not-found');
  const f = a.fields || a;
  for (const k of ['name', 'nameEn', 'note']) if (f[k] !== undefined) it[k] = str(f[k]);
  if (f.cat !== undefined) it.cat = CAT_IDS.has(f.cat) ? f.cat : 'misc';
  if (f.value !== undefined) { if (f.value === null || f.value === '') delete it.value; else it.value = Number(f.value) || 0; }
  if (f.qty !== undefined) it.qty = Math.max(0, toInt(f.qty, 'quantité'));
  if (f.tracked !== undefined) it.tracked = !!f.tracked;
  if (!it.name) fail('Nom d’objet manquant.', 'item-name');
  return { q: `Objet modifié : ${itemLabel(it)}`, d: '', msgs: [] };
};
H.itemRemove = (s, a) => {
  const it = a.id ? s.inventory.find((x) => x.id === a.id) || fail('Objet introuvable.', 'item-not-found') : findItem(s.inventory, a.query ?? a.name);
  s.inventory = s.inventory.filter((x) => x !== it);
  s.attuned = s.attuned.filter((x) => x !== it.id);
  return { q: `Retiré : ${itemLabel(it)}`, d: `×${it.qty}`, msgs: [] };
};
H.attune = (s, a) => {
  const it = findItem(s.inventory, a.id ?? a.query ?? a.name);
  const on = a.on === undefined ? !s.attuned.includes(it.id) : !!a.on;
  if (on) {
    if (s.attuned.includes(it.id)) fail(`${itemLabel(it)} est déjà harmonisé.`, 'attuned');
    const max = derive(s).attunementMax;
    if (s.attuned.length >= max) fail(`Maximum ${max} objets harmonisés.`, 'attune-max');
    s.attuned.push(it.id);
    return { q: `Harmonisation : ${itemLabel(it)}`, d: `${s.attuned.length}/${max}`, msgs: [] };
  }
  if (!s.attuned.includes(it.id)) fail(`${itemLabel(it)} n’est pas harmonisé.`, 'not-attuned');
  s.attuned = s.attuned.filter((x) => x !== it.id);
  return { q: `Fin d’harmonisation : ${itemLabel(it)}`, d: '', msgs: [] };
};
H.drinkPotion = (s, a, ctx) => {
  const it = a.id || a.query ? findItem(s.inventory, a.id ?? a.query)
    : findItem(s.inventory, 'potion de soins', false) || findItem(s.inventory, 'potion of healing', false) || findItem(s.inventory, 'potion');
  let amount = a.amount;
  let detail = '';
  if (amount === undefined) { const r = rollExpr(a.expr || '2d4+2', { rng: ctx.rng, now: ctx.now }); amount = r.total; detail = ` (${r.detail})`; }
  const lab = itemLabel(it);
  const u = H.itemUse(s, { id: it.id, n: 1, reason: 'bue' });
  const h = H.heal(s, { amount, reason: lab });
  return { q: `${lab} : +${amount} PV`, d: h.d + detail, msgs: [...u.msgs, ...h.msgs], data: { amount: toInt(amount) } };
};

// ------------------------------------------------------------ combat, effets
H.combatStart = (s, a, ctx) => {
  if (s.combat.active) fail(`Combat déjà en cours (round ${s.combat.round}).`, 'combat-active');
  const init = a.init === undefined || a.init === null || a.init === '' ? null : toInt(a.init, 'initiative');
  s.combat = { ...DEF_COMBAT(), active: true, round: 1, start: now(ctx), stats: { hpStart: s.hp.current }, init, last: s.combat.last };
  return { q: 'Début du combat', d: init !== null ? `initiative ${init}` : '', msgs: [] };
};
const closeTurn = (s) => {
  for (const [k, v] of Object.entries(s.combat.turn)) if (v) cstat(s, `flag:${k}`, 1);
  cstat(s, 'turns', 1);
};
H.combatRound = (s) => {
  const c = s.combat;
  if (!c.active) fail('Aucun combat en cours.', 'no-combat');
  closeTurn(s);
  c.round += 1; c.turn = {};
  const ended = [];
  s.effects = s.effects.filter((ef) => {
    if (!ef.rounds) return true;
    ef.rounds -= 1;
    if (ef.rounds <= 0) { ended.push(ef.name); return false; }
    return true;
  });
  const msgs = ended.length ? [M('warn', `Fin d’effet : ${ended.join(', ')}.`, 'effect-ended')] : [];
  return { q: `Round ${c.round}`, d: ended.length ? `fin : ${ended.join(', ')}` : '', msgs };
};
H.combatFlag = (s, a) => {
  if (!s.combat.active) fail('Aucun combat en cours.', 'no-combat');
  const k = str(a.key ?? a.k) || fail('Quel indicateur ?', 'flag-missing');
  s.combat.turn[k] = a.on === undefined ? !s.combat.turn[k] : !!a.on;
  return { q: '', d: '', msgs: [], undoable: false };
};
H.shoot = (s, a) => {
  const n = a.n === undefined ? 1 : toInt(a.n, 'nombre de projectiles');
  let it = null;
  const key = norm(a.ammo || '');
  const names = AMMO[key] || (key ? [key] : null);
  if (names) for (const q of names) { it = findItem(s.inventory, q, false); if (it) break; }
  else {
    const ammo = s.inventory.filter((x) => x.cat === 'ammo' && x.qty > 0);
    it = ammo.length === 1 ? ammo[0] : findItem(s.inventory, 'fleches', false) || findItem(s.inventory, 'arrows', false);
  }
  if (!it) fail('Aucune munition correspondante dans l’inventaire.', 'no-ammo');
  const r = H.itemUse(s, { id: it.id, n });
  if (s.combat.active) s.combat.shots[it.id] = (s.combat.shots[it.id] || 0) + n;
  return { ...r, q: `${n} × ${it.name} tiré(s)` };
};
H.combatEnd = (s, a, ctx) => {
  const c = s.combat;
  if (!c.active) fail('Aucun combat en cours.', 'no-combat');
  closeTurn(s);
  const recover = a.recover !== false;
  let shots = 0, recovered = 0;
  for (const [id, n] of Object.entries(c.shots)) {
    shots += n;
    const it = s.inventory.find((x) => x.id === id);
    const k = recover && it ? Math.floor(n / 2) : 0; // on récupère la moitié des munitions tirées
    if (k) { it.qty += k; recovered += k; }
  }
  const st = c.stats;
  const flags = Object.fromEntries(Object.entries(st).filter(([k]) => k.startsWith('flag:')).map(([k, v]) => [k.slice(5), v]));
  const summary = { rounds: c.round, taken: st.taken || 0, healed: st.healed || 0, shots, recovered, turns: st.turns || 0, flags, log: c.log, hpStart: st.hpStart, hpEnd: s.hp.current, start: c.start, end: now(ctx) };
  s.combat = { ...DEF_COMBAT(), last: summary };
  s.effects = s.effects.filter((ef) => !ef.rounds);
  const msgs = recovered ? [M('info', `${recovered} munition(s) récupérée(s) (la moitié des ${shots} tirées).`, 'ammo-recovered', { recovered, shots })] : [];
  return { q: 'Fin du combat', d: `${summary.rounds} round(s), −${summary.taken} PV` + (shots ? `, ${shots} tir(s), ${recovered} récupéré(s)` : ''), msgs, data: { summary } };
};
H.effectAdd = (s, a) => {
  const name = str(a.name ?? a.nom);
  if (!name) fail('Nom de l’effet manquant.', 'effect-name');
  const r = a.rounds === '' || a.rounds === undefined || a.rounds === null ? 0 : toInt(a.rounds, 'durée');
  const ef = { id: str(a.id) || uid('e'), name, rounds: r, note: str(a.note) };
  s.effects.push(ef);
  return { q: `Effet : ${name}`, d: r ? `${r} round(s)` : 'sans durée', msgs: [], data: { id: ef.id } };
};
H.effectRemove = (s, a) => {
  const ef = s.effects.find((x) => x.id === a.id) || fail('Effet introuvable.', 'effect-not-found');
  s.effects = s.effects.filter((x) => x !== ef);
  return { q: `Fin d’effet : ${ef.name}`, d: '', msgs: [] };
};

// ------------------------------------------------------------ session, niveau, champs
H.sessionStart = (s, a) => {
  const num = a.number ?? a.n;
  if (num === undefined || num === null || num === '') fail('Numéro de session manquant.', 'session-number');
  s.session = { number: String(num), date: a.date || today(), active: true, id: a.id || null };
  return { q: `Début de session ${num}`, d: s.session.date, msgs: [] };
};
H.sessionEnd = (s) => {
  if (!s.session.active) fail('Aucune session en cours.', 'no-session');
  s.session.active = false;
  return { q: `Fin de session ${s.session.number}`, d: '', msgs: [] };
};

/**
 * Montée de niveau. a : { classId (défaut : 1re classe ; nouvelle classe = multiclassage), subclass,
 *   hp: 'fixed' | 'roll' | nombre (PV gagnés), roll (résultat du dé), hpMax (PV max imposés), level (contrôle) }.
 */
H.levelUp = (s, a, ctx) => {
  const before = s.level;
  if (before >= 20) fail('Niveau 20 atteint.', 'max-level');
  if (a.level !== undefined && toInt(a.level, 'niveau') !== before + 1) fail(`On monte d’un niveau à la fois : ${before} → ${before + 1}.`, 'level-step');
  const md = mods(s), msgs = [];
  let gain;
  let classNote = '';
  if (!s.classes.length) {
    // Suivi léger : pas de classe, PV à indiquer.
    if (a.classId) fail('Fiche sans classe : renseigne d’abord ses classes (setField classes).', 'no-class');
    if (a.hpMax === undefined && typeof a.hp !== 'number') fail('Suivi léger : indique les PV gagnés (hp) ou le nouveau maximum (hpMax).', 'hp-needed');
    s.level = before + 1;
    gain = a.hpMax !== undefined ? toInt(a.hpMax, 'PV max') - s.hp.max : toInt(a.hp, 'PV');
  } else {
    const c = getClass(a.classId || s.classes[0].id) || fail(`Classe inconnue : « ${a.classId} ».`, 'unknown-class');
    let e = s.classes.find((x) => x.id === c.id);
    if (!e) {
      // Multiclassage : 13 dans la caractéristique principale des deux classes (règle 2024), signalé seulement.
      const ok = (k) => (k.id === 'fighter' ? k.primary.some((ab) => s.abilities[ab] >= 13) : k.primary.every((ab) => s.abilities[ab] >= 13));
      const low = [...s.classes.map((x) => getClass(x.id)).filter(Boolean), c].filter((k) => !ok(k)).map((k) => k.fr);
      if (low.length) msgs.push(M('warn', `Multiclassage : il faut normalement 13 ou plus dans la caractéristique principale (${[...new Set(low)].join(', ')}). Vois avec le MJ.`, 'multiclass-prereq'));
      e = { id: c.id, level: 0, subclass: '' };
      s.classes.push(e);
      msgs.push(M('info', `Multiclassage en ${c.fr} : pas de nouvelles maîtrises de sauvegarde.`, 'multiclass'));
    }
    e.level += 1;
    if (a.subclass) e.subclass = subclassId(c.id, a.subclass);
    const faces = c.hd;
    const method = a.hpMax !== undefined ? 'max' : typeof a.hp === 'number' ? 'n' : a.hp || (a.roll !== undefined ? 'roll' : s.hpMethod);
    if (method === 'max') gain = toInt(a.hpMax, 'PV max') - s.hp.max;
    else if (method === 'n') gain = toInt(a.hp, 'PV');
    else if (method === 'roll') {
      const r = a.roll === undefined ? (ctx.rng || rand)(faces) : toInt(a.roll, 'résultat de dé');
      if (r < 1 || r > faces) fail(`Le d${faces} donne un résultat entre 1 et ${faces}.`, 'hit-die-range');
      gain = Math.max(1, r + md.con) + extraHp(s, 1);
      classNote = ` (d${faces} : ${r})`;
    } else gain = fixedHp(c.id, md.con) + extraHp(s, 1);
    if (a.hpMax === undefined && typeof a.hp !== 'number' && c.id === 'sorcerer' && e.subclass === 'draconic-sorcery' && e.level >= 3) gain += e.level === 3 ? 3 : 1; // Résistance draconique
    if (e.level === 3 && !e.subclass) msgs.push(M('info', `Niveau 3 de ${c.fr} : choisis une sous-classe.`, 'choose-subclass'));
    if (c.asi.includes(e.level)) msgs.push(M('info', 'Amélioration de caractéristique ou don.', 'asi'));
    if (e.level === 19) msgs.push(M('info', 'Faveur épique (don).', 'epic-boon'));
  }
  const newMax = s.hp.max + gain;
  if (newMax < 1) fail('PV max invalide.', 'invalid-number');
  s.hp.max = newMax;
  s.hp.current = clamp(s.hp.current + Math.max(0, gain), 0, newMax);
  sync(s);
  const d2 = derive(s);
  const extras = Object.entries(d2.classStats).map(([id, st]) => (st.sneakAttack ? `Attaque sournoise ${st.sneakAttack}` : st.rageDamage ? `Rage +${st.rageDamage}` : st.martialArts ? `Arts martiaux ${st.martialArts}` : '')).filter(Boolean);
  const slots = d2.slots.map((x) => x.max).join('/');
  return {
    q: `Niveau ${before} → ${s.level}`,
    d: `PV max ${newMax} (${sign(gain)}${classNote}) · bonus de maîtrise +${d2.pb}` + (extras.length ? ` · ${extras.join(' · ')}` : '') + (slots ? ` · emplacements ${slots}` : ''),
    msgs, data: { gain },
  };
};

/** Modifie un champ de la fiche (liste blanche, valeurs validées). a : { path, value }. */
const FIELD_STR = ['name', 'player', 'background', 'alignment', 'notes', 'vision', 'size'];
H.setField = (s, a) => {
  const path = str(a.path ?? a.field);
  const v = a.value;
  let m;
  if (FIELD_STR.includes(path)) {
    if (path === 'name' && !str(v)) fail('Le nom ne peut pas être vide.', 'name-empty');
    s[path] = str(v);
  } else if (path === 'species') s.species = getSpecies(v)?.id || slug(v);
  else if (['speed', 'acBonus', 'initBonus', 'shield'].includes(path)) s[path] = clamp(v === true ? 2 : toInt(v, 'nombre'), path === 'speed' || path === 'shield' ? 0 : -20, 200);
  else if (path === 'ac') {
    if (v === null || v === 'auto' || v === '') s.acMode = 'auto';
    else { s.ac = clamp(toInt(v, 'CA'), 0, 50); s.acMode = 'manual'; }
  } else if (path === 'armor') s.armor = normArmor(v);
  else if ((m = /^abilities\.(str|dex|con|int|wis|cha)$/.exec(path))) s.abilities[m[1]] = clamp(toInt(v, 'valeur de caractéristique'), 1, 30);
  else if (path === 'abilities') { for (const ab of ABILITY_IDS) if (v && v[ab] !== undefined) s.abilities[ab] = clamp(toInt(v[ab], 'valeur'), 1, 30); }
  else if ((m = /^skills\.([a-z]+)$/.exec(path))) {
    if (!SKILLS.some((x) => x.id === m[1])) fail(`Compétence inconnue : ${m[1]}.`, 'unknown-skill');
    s.skills[m[1]] = clamp(v === true ? 1 : toInt(v, 'niveau de maîtrise'), 0, 2);
  } else if (path === 'saveProfs') s.saveProfs = v === null ? null : (Array.isArray(v) ? v : []).filter((x) => ABILITY_IDS.includes(x));
  else if (['feats', 'languages', 'tools', 'weapons'].includes(path)) {
    if (!Array.isArray(v)) fail(`${path} : liste attendue.`, 'invalid-value');
    s[path] = path === 'feats' ? v.map(slug).filter(Boolean) : clone(v);
  } else if (path === 'masteries' || path === 'speeds') {
    if (!v || typeof v !== 'object') fail(`${path} : objet attendu.`, 'invalid-value');
    s[path] = clone(v);
  } else if (path === 'classes') {
    const list = (Array.isArray(v) ? v : []).map(normClassEntry).filter(Boolean);
    if (list.reduce((t, e) => t + e.level, 0) > 20) fail('Niveau total maximal : 20.', 'max-level');
    s.classes = list;
  } else if ((m = /^classes\.([a-z-]+)\.subclass$/.exec(path))) {
    const e = s.classes.find((x) => x.id === m[1]) || fail(`Classe absente de la fiche : ${m[1]}.`, 'unknown-class');
    e.subclass = subclassId(e.id, v);
  } else if (path === 'hp.max') {
    s.hp.max = Math.max(1, toInt(v, 'PV max'));
    s.hp.current = Math.min(s.hp.current, s.hp.max);
  } else if (path === 'hpMethod') s.hpMethod = v === 'roll' ? 'roll' : 'fixed';
  else if (path === 'level') {
    if (s.classes.length) fail('Le niveau découle des classes : utilise levelUp.', 'level-from-classes');
    s.level = clamp(toInt(v, 'niveau'), 1, 20);
  } else fail(`Champ non modifiable : « ${path} ».`, 'field-forbidden');
  const shown = v !== null && typeof v === 'object' ? '…' : String(v);
  return { q: `Fiche : ${path} = ${shown.length > 40 ? shown.slice(0, 40) + '…' : shown}`, d: '', msgs: [] };
};

// ------------------------------------------------------------ API
/** Actions acceptées par apply(), avec une courte description et les arguments. */
export const ACTIONS = Object.freeze([
  ['damage', 'Dégâts (PV temporaires d’abord, 0 PV, dégâts massifs, concentration)', 'Damage (temp HP first, 0 HP, massive damage, concentration)', 'amount, crit?, reason?, resist?, vuln?'],
  ['heal', 'Soins (depuis 0 PV : réveil, À terre)', 'Healing (from 0 HP: wake up, Prone)', 'amount, reason?'],
  ['setHp', 'Fixer les PV actuels', 'Set current HP', 'value'],
  ['tempHp', 'PV temporaires (on garde le plus haut, 0 efface)', 'Temporary HP (keep the highest, 0 clears)', 'amount, mode?: max|replace'],
  ['deathSave', 'Jet contre la mort', 'Death saving throw', 'result: success|failure|nat1|nat20|stable|reset, ou roll'],
  ['revive', 'Retour à la vie', 'Return to life', 'hp?'],
  ['spendHitDice', 'Dépenser des dés de vie', 'Spend Hit Point Dice', 'rolls[] (ou {die, value}), die?, count?'],
  ['shortRest', 'Repos court', 'Short rest', 'rolls?, die?, count?'],
  ['longRest', 'Repos long', 'Long rest', 'ration?'],
  ['useSlot', 'Dépenser un emplacement de sort', 'Expend a spell slot', 'level, pact?'],
  ['recoverSlot', 'Récupérer un emplacement de sort', 'Regain a spell slot', 'level, pact?, n?'],
  ['arcaneRecovery', 'Restauration magique / Ressourcement', 'Arcane Recovery / Natural Recovery', 'slots {niveau: n}, feature?'],
  ['magicalCunning', 'Rouerie magique (occultiste)', 'Magical Cunning (warlock)', ''],
  ['fontOfMagic', 'Réserve arcanique (ensorceleur)', 'Font of Magic (sorcerer)', 'mode: slotToPoints|pointsToSlot, level'],
  ['concentration', 'Concentration sur un sort (ou fin)', 'Concentration on a spell (or end it)', 'spell?, on?'],
  ['useResource', 'Dépenser une ressource de classe', 'Spend a class resource', 'id, n?'],
  ['recoverResource', 'Récupérer une ressource', 'Regain a resource', 'id, n?'],
  ['setResource', 'Fixer une ressource (ou en créer une)', 'Set (or create) a resource', 'id, value?, max?, recover?'],
  ['condition', 'Ajouter ou retirer un état', 'Add or remove a condition', 'id|name, on?'],
  ['exhaustion', 'Épuisement (0 à 6)', 'Exhaustion (0-6)', 'delta? | value?'],
  ['inspiration', 'Inspiration héroïque', 'Heroic Inspiration', 'on?'],
  ['money', 'Gagner ou payer (rendu de monnaie)', 'Gain or pay money (with change)', 'amount, unit, reason?'],
  ['convert', 'Changer des pièces', 'Exchange coins', 'amount, from, to'],
  ['buy', 'Acheter un objet', 'Buy an item', 'name, cost, unit, qty?, cat?'],
  ['sell', 'Vendre un objet', 'Sell an item', 'query, price, unit, qty?'],
  ['itemAdd', 'Ajouter un objet', 'Add an item', 'name, nameEn?, qty?, cat?, note?, tracked?, value?'],
  ['itemUse', 'Utiliser un objet', 'Use an item', 'id|query, n?, reason?'],
  ['itemSet', 'Fixer une quantité', 'Set an item quantity', 'id|query, qty'],
  ['itemUpdate', 'Modifier un objet', 'Edit an item', 'id, fields'],
  ['itemRemove', 'Retirer un objet', 'Remove an item', 'id|query'],
  ['attune', 'Harmonisation', 'Attunement', 'id|query, on?'],
  ['drinkPotion', 'Boire une potion de soins', 'Drink a healing potion', 'query?, amount?, expr?'],
  ['shoot', 'Tirer des munitions', 'Shoot ammunition', 'n?, ammo?'],
  ['combatStart', 'Début du combat', 'Start combat', 'init?'],
  ['combatRound', 'Round suivant', 'Next round', ''],
  ['combatFlag', 'Indicateur du tour', 'Turn flag', 'key, on?'],
  ['combatEnd', 'Fin du combat', 'End combat', 'recover?'],
  ['effectAdd', 'Ajouter un effet', 'Add an effect', 'name, rounds?, note?'],
  ['effectRemove', 'Retirer un effet', 'Remove an effect', 'id'],
  ['sessionStart', 'Début de session', 'Start session', 'number, date?'],
  ['sessionEnd', 'Fin de session', 'End session', ''],
  ['levelUp', 'Monter de niveau (PV fixes ou dé)', 'Level up (fixed or rolled HP)', 'classId?, subclass?, hp?: fixed|roll|n, roll?, hpMax?'],
  ['setField', 'Modifier un champ de la fiche', 'Edit a sheet field', 'path, value'],
].map(([name, fr, en, args]) => Object.freeze({ name, fr, en, args })));
const ACTION_SET = new Set(ACTIONS.map((x) => x.name));
/** Vrai si `name` est une action de apply(). */
export const isAction = (name) => ACTION_SET.has(name);

/**
 * Applique une action à une fiche sans la modifier. opts : { now (ISO), rng (fn(n) → 1..n) }.
 * Renvoie { sheet, q, d, msgs: [{t: 'info'|'warn'|'danger', m, code?, params?}], undoable, data? }. Lève RuleError.
 */
export function apply(sheet, action, args = {}, opts = {}) {
  const h = ACTION_SET.has(action) ? H[action] : null;
  if (!h) throw new RuleError(`Action inconnue : « ${action} ».`, 'unknown-action');
  const s = normalize(clone(sheet || {}));
  sync(s);
  const r = h(s, args || {}, opts || {});
  sync(s);
  return { sheet: s, q: r.q, d: r.d || '', msgs: r.msgs || [], undoable: r.undoable !== false, ...(r.data ? { data: r.data } : {}) };
}

// ------------------------------------------------------------ reprise des données de Tobin HQ
const TOBIN_CAT = { arme: 'weapon', munition: 'ammo', armure: 'armor', outil: 'tool', consommable: 'consumable', equipement: 'gear', magique: 'magic', tresor: 'treasure', quete: 'quest', personnel: 'personal', divers: 'misc' };
/** Convertit les documents de Tobin HQ (tobin/etat, tobin/fiche, tobin/inventaire) en fiche générique. */
export function migrateTobin(etat = {}, fiche = {}, inventaire = {}) {
  const e = etat || {}, f = fiche || {}, inv = inventaire || {};
  const cls = getClass(f.classe || 'rogue');
  const weapon = (w) => {
    const props = String(w.props || '');
    return {
      id: w.id, name: w.fr || w.en, nameEn: w.en || '', die: w.de || '1d4',
      ability: /finesse/i.test(props) ? 'finesse' : /ammunition/i.test(props) ? 'dex' : 'str',
      addMod: w.mod !== false, type: w.type || '', props, mastery: w.botte || '', range: w.portee || '',
      ...(w.munition ? { ammo: w.munition } : {}), ...(w.note ? { note: w.note } : {}),
    };
  };
  const pv = e.pv || {}, dv = e.dv || {}, mort = e.mort || {}, arg = e.argent || {}, cb = e.combat || {};
  const sheet = newSheet({
    name: f.nom, player: f.joueur, species: f.espece, background: f.historique, alignment: f.alignement, size: f.taille,
    classes: [{ id: cls ? cls.id : 'rogue', level: e.niveau || 1, subclass: f.sousclasse }],
    abilities: f.carac, saveProfs: Array.isArray(f.sauvegardes) && cls && [...f.sauvegardes].sort().join() !== [...cls.saves].sort().join() ? f.sauvegardes : null,
    skills: f.competences,
    tools: (f.outils || []).map((t) => ({ id: t.id, name: t.fr || t.en, nameEn: t.en || '', ability: t.ab || 'dex', prof: t.prof || 0, ...(t.note ? { note: t.note } : {}) })),
    armor: f.armure ? { name: f.armure.nom, base: f.armure.base, type: f.armure.dex === false ? 'heavy' : 'light' } : null,
    shield: f.armure?.bouclier || 0,
    speed: f.vitesse, speeds: f.escalade ? { climb: f.escalade } : {},
    feats: f.dons, languages: f.langues, vision: f.vision, weapons: (f.armes || []).map(weapon),
    hpMethod: f.pvMethode === 'de' || f.pvMethode === 'roll' ? 'roll' : 'fixed', notes: f.notes,
    hp: { current: pv.actuels, max: pv.max, temp: pv.temp },
    hitDice: { [dv.de || 'd8']: { max: dv.total, used: dv.depenses } },
    inspiration: !!e.insp, deathSaves: { success: mort.succes || 0, failure: mort.echecs || 0 },
    conditions: (e.conditions || []).map((c) => ({ id: c.id, name: c.nom })), exhaustion: e.epuisement || 0,
    money: { pp: arg.pp, gp: arg.po, ep: arg.pe, sp: arg.pa, cp: arg.pc },
    masteries: e.bottes || {}, attuned: e.harmonisation || [],
    session: e.session ? { number: e.session.numero, date: e.session.date, active: e.session.active, id: e.session.id } : undefined,
    combat: cb.actif ? { active: true, round: cb.round, turn: cb.tour || {}, shots: {}, start: cb.debut, log: cb.journal || [], stats: cb.stats || {}, init: cb.init ?? null } : undefined,
    effects: (e.effets || []).map((x) => ({ id: x.id, name: x.nom, rounds: x.rounds || 0, note: x.note || '' })),
    inventory: (inv.items || []).map((it) => ({ id: it.id, name: it.nom, nameEn: it.en, qty: it.qte, cat: TOBIN_CAT[it.cat] || 'misc', note: it.note, tracked: !!it.suivi, value: it.valeur })),
  });
  if (cb.actif && cb.tirees) {
    const ammo = sheet.inventory.find((x) => x.cat === 'ammo' && /fl[eè]che|arrow/i.test(x.name + x.nameEn));
    if (ammo) sheet.combat.shots[ammo.id] = cb.tirees;
  }
  return sheet;
}

/* Fiche de personnage générique (D&D 2024, SRD 5.2.1) : modèle, valeurs dérivées et actions pures.
   - newSheet(opts) : fiche complète ou suivi léger (juste PV et CA) ;
   - derive(sheet) : bonus de maîtrise, sauvegardes, compétences, CA, sorts, emplacements, ressources… (libellés en et fr) ;
   - apply(sheet, action, args, { lang }) → { sheet, q, d, msgs, undoable, data? } : la fiche d'entrée n'est jamais modifiée
     (une seule copie par action) ; une saisie invalide lève RuleError.
   Textes : français par défaut (termes anglais + français entre parenthèses), anglais natif si lang === 'en'.
   La langue passe par le contexte de l'action (ctx.t), jamais par un état global ; chaque message porte un `code`. */
import { RuleError, fail, norm, uid, clone, clamp, sign, signAscii, mod as abilityMod, today, toInt, rand } from './util.js';
import { roll as rollExpr } from './dice.js';
import {
  getClass, getSpecies, subclassId, profBonus, spellSlots, spellAbility, casterType,
  characterResources, classStats, fixedHp, findResourceDefs,
} from './classes.js';
import { ABILITIES, ABILITY_IDS, SKILLS, conditionInfo, findCondition, findDamageType, COINS, ITEM_CATEGORIES, coinId } from '../i18n-terms.js';
import { SPELL_ACTIONS } from './spells.js';
import { PROGRESSION_ACTIONS } from './progression.js';
import { speciesSpells } from './species.js';

// ------------------------------------------------------------ référentiels
export const COIN_ORDER = Object.freeze(COINS.map((c) => c.id)); // pp, gp, ep, sp, cp
export const COIN_CP = Object.freeze(Object.fromEntries(COINS.map((c) => [c.id, c.cp])));
const COIN_ABBR = { fr: Object.fromEntries(COINS.map((c) => [c.id, c.fr])), en: Object.fromEntries(COINS.map((c) => [c.id, c.en])) };
const CAT_IDS = new Set(ITEM_CATEGORIES.map((c) => c.id));
const CASTER_TYPES = ['full', 'half', 'third', 'pact'];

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
/** « EN (FR) » (forme française de Tobin HQ), un seul nom s'ils sont identiques. */
const bi = (en, fr) => (en && fr && norm(en) !== norm(fr) ? `${en} (${fr})` : fr || en || '');
/** Sélecteur de texte pour une langue : t(fr, en). */
const tr = (lang) => (lang === 'en' ? (fr, en) => en : (fr) => fr);
const L = (lang) => (lang === 'en' ? 'en' : 'fr');
const now = (ctx) => ctx.now || new Date().toISOString();
const isIncapacitated = (s) => s.conditions.some((c) => conditionInfo(c.id)?.incap);
const classLevel = (s, id) => s.classes.filter((e) => e.id === id).reduce((t, e) => t + e.level, 0);
const hasFeat = (s, id) => s.feats.includes(id);
const mods = (s) => Object.fromEntries(ABILITY_IDS.map((a) => [a, abilityMod(s.abilities[a])]));
const isDead = (s) => s.deathSaves.failure >= 3 || s.exhaustion >= 6;
/** Entier validé, message d'erreur dans la langue de l'action. */
const num = (ctx, x, fr, en) => toInt(x, ctx.t(fr, en), ctx.lang);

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
/** Bourse lisible : « 18 po · 5 pa » (fr) ou « 18 gp · 5 sp » (en). */
export function moneyStr(m, lang = 'fr') {
  const ab = COIN_ABBR[L(lang)];
  const parts = COIN_ORDER.filter((c) => m && m[c]).map((c) => `${m[c]} ${ab[c]}`);
  return parts.length ? parts.join(' · ') : `0 ${ab.gp}`;
}
/** Montant en pièces de cuivre lisible : « 1 po 2 pa 3 pc » (fr) ou « 1 gp 2 sp 3 cp » (en). */
export function cpStr(cp, lang = 'fr') {
  const ab = COIN_ABBR[L(lang)];
  const gp = Math.floor(cp / 100), sp = Math.floor((cp % 100) / 10), c = cp % 10;
  return [gp && `${gp} ${ab.gp}`, sp && `${sp} ${ab.sp}`, c && `${c} ${ab.cp}`].filter(Boolean).join(' ') || `0 ${ab.gp}`;
}
/** Retire `need` pc d'une bourse (copie modifiée) en rendant la monnaie en po, pa, pc. Lève RuleError si insuffisant. */
export function pay(money, need, lang = 'fr') {
  const m = { ...money };
  if (need <= 0) return m;
  if (totalCp(m) < need) {
    fail(tr(lang)(`Pas assez d’argent : il faut ${cpStr(need)}, la bourse contient ${moneyStr(m)}.`,
      `Not enough money: you need ${cpStr(need, 'en')}, the purse holds ${moneyStr(m, 'en')}.`), 'not-enough-money');
  }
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
  const o = { id, level: clamp(int(e.level, 1), 1, 20), subclass: subclassId(id, e.subclass) };
  // Sous-classe hors SRD : type de lanceur et caractéristique d'incantation déclarés dans la fiche.
  if (CASTER_TYPES.includes(e.caster)) o.caster = e.caster;
  if (ABILITY_IDS.includes(e.ability)) o.ability = e.ability;
  return o;
}
function normArmor(a) {
  if (!a) return null;
  if (typeof a === 'string') {
    const k = ARMORS[a] ? a : Object.keys(ARMORS).find((x) => [norm(ARMORS[x].en), norm(ARMORS[x].fr)].includes(norm(a)));
    return k ? { id: k, name: ARMORS[k].fr, base: ARMORS[k].base, type: ARMORS[k].type } : null;
  }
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
function normalize(s, defaultName = 'Sans nom') {
  s.v = 1;
  s.name = str(s.name) || defaultName;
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
/** Nom stocké d'un état (forme « EN (FR) » de Tobin HQ ; l'affichage passe par l'id et derive). */
const condName = (id) => { const c = conditionInfo(id); return c ? bi(c.en, c.fr) : id; };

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
 * Nouvelle fiche. opts : { name, species, classes: [{id, level, subclass, caster?, ability?}] (ou class/level/subclass),
 *   abilities, skills {id: 1|2}, saveProfs, feats, armor, shield, ac (CA saisie), speed, hp (nombre ou {max, current, temp}),
 *   money, inventory, weapons, tools, languages, notes, … }. o2 : { lang } (nom par défaut « Sans nom » / « Unnamed »).
 * Suivi léger : { name, hp: 22, ac: 15 } suffit.
 */
export function newSheet(opts = {}, o2 = {}) {
  const o = clone(opts) || {};
  if (typeof o.hp === 'number') o.hp = { max: o.hp };
  if (o.class && !o.classes) o.classes = [{ id: o.class, level: o.level || 1, subclass: o.subclass }];
  delete o.class; delete o.subclass;
  const givenMax = o.hp && Number(o.hp.max) > 0;
  const rawCur = o.hp && o.hp.current !== undefined && o.hp.current !== null ? int(o.hp.current, 0) : null;
  const s = normalize(o, o2?.lang === 'en' ? 'Unnamed' : 'Sans nom');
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
const ABILITY_NAMES = Object.fromEntries(ABILITIES.map((a) => [a.id, { en: a.en, fr: a.fr }]));

/** Valeurs dérivées d'une fiche (ne la modifie pas). Chaque élément nommé porte `en` et `fr` (voir label()). */
export function derive(sheet) {
  const s = sync(normalize(clone(sheet || {}))); // copie complétée : tolère les fiches anciennes ou partielles
  const lvl = s.classes.length ? clamp(s.classes.reduce((t, e) => t + e.level, 0), 1, 20) : s.level;
  const pb = profBonus(lvl), md = mods(s);
  const profs = saveProfList(s);
  const saves = Object.fromEntries(ABILITY_IDS.map((a) => [a, { bonus: md[a] + (profs.has(a) ? pb : 0), prof: profs.has(a), ...ABILITY_NAMES[a] }]));
  const joat = classLevel(s, 'bard') >= 2 ? Math.floor(pb / 2) : 0; // Touche-à-tout
  const skills = {};
  for (const sk of SKILLS) {
    const p = s.skills[sk.id] || 0;
    skills[sk.id] = { bonus: md[sk.ab] + p * pb + (p ? 0 : joat), prof: p, ab: sk.ab, en: sk.en, fr: sk.fr };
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
    return { ...w, hit, dmg: `${w.die || '1d4'}${flat ? signAscii(flat) : ''}`, en: w.nameEn || w.name || '', fr: w.name || w.nameEn || '' };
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
    resources: Object.entries(s.resources).map(([id, r]) => ({ id, name: r.name, nameEn: r.nameEn, en: r.nameEn || r.name, fr: r.name || r.nameEn, max: r.max, used: r.used, value: r.max - r.used, recover: r.recover, pool: !!r.pool, auto: !!r.auto })),
    hitDice: Object.entries(s.hitDice).map(([die, v]) => ({ die, max: v.max, used: v.used, available: v.max - v.used })),
    classes: s.classes.map((e) => { const c = getClass(e.id); const sub = c?.subclasses[e.subclass]; return { ...e, en: c?.en || e.id, fr: c?.fr || e.id, hd: c?.hd || 8, subclassEn: sub?.en || e.subclass, subclassFr: sub?.fr || e.subclass }; }),
    species: species ? { id: species.id, en: species.en, fr: species.fr } : (s.species ? { id: s.species, en: s.species, fr: s.species } : null),
    classStats: classStatsOut, attacks,
    tools: s.tools.map((t) => { const ab = t.ability || t.ab || 'dex'; return { ...t, bonus: md[ab] + int(t.prof) * pb, en: t.nameEn || t.en || t.name || t.fr || '', fr: t.name || t.fr || t.nameEn || t.en || '' }; }),
    attunementMax: s.classes.some((e) => e.id === 'rogue' && e.subclass === 'thief' && e.level >= 13) ? 4 : 3,
    luck: !!species?.luck, concentration: s.concentration,
    conditions: s.conditions.map((c) => { const i = conditionInfo(c.id); return { ...c, en: i ? i.en : c.name, fr: i ? i.fr : c.name }; }),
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
/** Fin de concentration ; `why` = [raison FR, raison EN]. */
function endConcentration(s, msgs, ctx, why) {
  if (!s.concentration) return;
  const sp = s.concentration.spell;
  msgs.push(M('warn', ctx.t(`Concentration rompue (${sp}) : ${why[0]}.`, `Concentration broken (${sp}): ${why[1]}.`), 'concentration-lost', { spell: sp }));
  s.concentration = null;
}
function wake(s, msgs, ctx) {
  s.deathSaves = { success: 0, failure: 0, stable: false };
  delCond(s, 'unconscious');
  addCond(s, 'prone');
  msgs.push(M('info', ctx.t(`${s.name} reprend conscience mais reste Prone (à terre) : se relever coûte la moitié de la vitesse.`,
    `${s.name} regains consciousness but stays Prone: standing up costs half their Speed.`), 'wake-prone'));
}
const combatLog = (s, t) => {
  if (!s.combat.active) return;
  s.combat.log.push({ r: s.combat.round, t });
  if (s.combat.log.length > 120) s.combat.log.shift();
};
const cstat = (s, k, n) => { if (s.combat.active) s.combat.stats[k] = (s.combat.stats[k] || 0) + n; };

// ------------------------------------------------------------ recherche (objets, ressources), libellés
/** Libellé d'objet : « EN (FR) » en français, nom anglais (sinon nom saisi) en anglais. */
const itemLabel = (it, lang = 'fr') => (lang === 'en' ? it.nameEn || it.name : bi(it.nameEn, it.name));
const itemName = (it, lang = 'fr') => (lang === 'en' ? it.nameEn || it.name : it.name || it.nameEn);
// en français, « Wild Shape (Forme sauvage) » comme partout dans l'appli (anglais seul pour les ressources saisies sans traduction)
const resName = (r, lang = 'fr') => (lang === 'en' ? r.nameEn || r.name : r.nameEn && r.name && r.nameEn !== r.name ? bi(r.nameEn, r.name) : r.name || r.nameEn);
const condLabel = (info, lang = 'fr') => (lang === 'en' ? info.en : bi(info.en, info.fr));
/** Objet d'inventaire par id ou nom (FR/EN, partiel, pluriel toléré). Lève RuleError si absent ou ambigu (sauf must=false). */
export function findItem(inventory, query, must = true, lang = 'fr') {
  const t = tr(lang);
  const q = norm(query);
  if (!q) return must ? fail(t('Quel objet ?', 'Which item?'), 'item-missing') : null;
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
  if (part.length > 1) {
    const names = part.map((i) => itemLabel(i, lang)).join(', ');
    fail(t(`Plusieurs objets correspondent à « ${query} » : ${names}.`, `Several items match "${query}": ${names}.`), 'item-ambiguous');
  }
  return must ? fail(t(`Aucun objet ne correspond à « ${query} ».`, `No item matches "${query}".`), 'item-not-found') : null;
}
/** Identifiant de ressource de la fiche par id, nom FR/EN ou alias. */
function resourceId(s, q, ctx) {
  if (q && s.resources[q]) return q;
  const n = norm(q).replace(/-/g, ' ');
  const own = Object.entries(s.resources).find(([id, r]) => [id.replace(/-/g, ' '), norm(r.name), norm(r.nameEn)].includes(n));
  if (own) return own[0];
  const def = findResourceDefs(q).find((d) => s.resources[d.id]);
  if (def) return def.id;
  return fail(ctx.t(`Ressource inconnue sur cette fiche : « ${q} ».`, `Unknown resource on this sheet: "${q}".`), 'resource-not-found');
}
const REC = {
  fr: { short: 'repos court ou long', short1: 'repos court (1) ou long (toutes)', long: 'repos long', none: 'manuel' },
  en: { short: 'a Short or Long Rest', short1: 'a Short Rest (1 use) or Long Rest (all)', long: 'a Long Rest', none: 'manual' },
};
const recLabel = (r, lang = 'fr') => REC[L(lang)][r] || r;

// ------------------------------------------------------------ actions : points de vie
const H = {};

H.damage = (s, a, ctx) => {
  const { t } = ctx;
  let n = num(ctx, a.amount ?? a.n, 'nombre de dégâts', 'damage amount');
  if (n <= 0) fail(t('Les dégâts doivent être positifs.', 'Damage must be positive.'), 'damage-positive');
  if (isDead(s)) fail(t(`${s.name} est mort : impossible de subir des dégâts.`, `${s.name} is dead and can't take damage.`), 'dead');
  const msgs = [];
  // type de dégâts (type, ou une raison qui en est un : « -10 poison ») → résistance de l'espèce (Dwarven Resilience)
  const dtype = findDamageType(String(a.type ?? '').trim()) || findDamageType(String(a.reason ?? '').trim());
  const sp = getSpecies(s.species);
  let resist = !!a.resist;
  if (!resist && dtype && sp?.damageResist?.includes(dtype.id)) {
    resist = true;
    msgs.push(M('info', t(`Résistance (${sp.fr}) aux dégâts de ${dtype.fr.toLowerCase()} : dégâts divisés par deux.`, `${sp.en} Resistance to ${dtype.en} damage: damage halved.`), 'species-resistance', { type: dtype.id }));
  }
  if (resist) n = Math.floor(n / 2);
  if (a.vuln) n *= 2;
  const hp = s.hp;
  const before = hp.current, tempBefore = hp.temp;
  const abs = Math.min(hp.temp, n);
  hp.temp -= abs;
  const rest = n - abs;
  if (abs) msgs.push(M('info', t(`${abs} absorbé(s) par les PV temporaires.`, `${abs} absorbed by Temporary Hit Points.`), 'temp-absorbed', { n: abs }));
  if (before === 0) {
    if (rest > 0) {
      if (rest >= hp.max) {
        s.deathSaves.failure = 3;
        msgs.push(M('danger', t(`Dégâts massifs à 0 PV (${rest} ≥ ${hp.max}) : mort instantanée selon les règles. Vérifie avec le MJ.`,
          `Massive damage at 0 HP (${rest} ≥ ${hp.max}): instant death by the rules. Check with the GM.`), 'instant-death', { rest, max: hp.max }));
      } else {
        const k = a.crit ? 2 : 1;
        s.deathSaves.stable = false;
        s.deathSaves.failure = Math.min(3, s.deathSaves.failure + k);
        msgs.push(M('warn', t(`Dégâts à 0 PV : ${k === 2 ? '2 échecs (coup critique)' : '1 échec'} au jet contre la mort.`,
          `Damage at 0 HP: ${k === 2 ? '2 Death Saving Throw failures (Critical Hit)' : '1 Death Saving Throw failure'}.`), 'death-fail-damage', { n: k }));
        if (s.deathSaves.failure >= 3) msgs.push(M('danger', t(`3 échecs : ${s.name} meurt (sauf intervention). Préviens le MJ.`, `3 failures: ${s.name} dies, barring intervention. Tell the GM.`), 'dead'));
      }
    }
  } else {
    const overflow = rest - before;
    hp.current = Math.max(0, before - rest);
    if (hp.current === 0) {
      if (overflow >= hp.max) {
        s.deathSaves.failure = 3;
        msgs.push(M('danger', t(`DÉGÂTS MASSIFS : ${overflow} dégâts restants ≥ ${hp.max} PV max = mort instantanée (règle 2024). Vérifie avec le MJ.`,
          `MASSIVE DAMAGE: ${overflow} damage left over ≥ ${hp.max} HP maximum = instant death (2024 rules). Check with the GM.`), 'massive-damage', { overflow, max: hp.max }));
      } else {
        addCond(s, 'unconscious');
        s.deathSaves = { success: 0, failure: 0, stable: false };
        msgs.push(M('danger', t(`${s.name} tombe à 0 PV : Unconscious (inconscient). À son tour : jet de sauvegarde contre la mort (d20, 10+ = succès).`,
          `${s.name} drops to 0 HP and is Unconscious. On their turn: Death Saving Throw (d20, 10+ = success).`), 'down'));
      }
    } else if (2 * hp.current <= hp.max && 2 * before > hp.max) {
      msgs.push(M('warn', t(`${s.name} est Bloodied (en péril) : il lui reste la moitié de ses PV ou moins.`, `${s.name} is Bloodied: at half their Hit Points or fewer.`), 'bloodied'));
    }
  }
  if (s.concentration) {
    if (hp.current === 0) endConcentration(s, msgs, ctx, isDead(s) ? ['mort', 'dead'] : ['inconscient', 'unconscious']);
    else {
      const dc = Math.min(30, Math.max(10, Math.floor(n / 2)));
      const bonus = saveBonus(s, 'con'), sp = s.concentration.spell;
      msgs.push(M('warn', t(`Concentration (${sp}) : jet de sauvegarde de Constitution DD ${dc} (${sign(bonus)}).`,
        `Concentration (${sp}): Constitution saving throw, DC ${dc} (${sign(bonus)}).`), 'concentration-save', { dc, bonus, spell: sp }));
    }
  }
  cstat(s, 'taken', (before - hp.current) + abs);
  combatLog(s, `−${n} ${t('PV', 'HP')}${a.reason ? ' (' + a.reason + ')' : ''}`);
  const d = `${t('PV', 'HP')} ${before} → ${hp.current}` + (tempBefore !== hp.temp ? ` (temp ${tempBefore} → ${hp.temp})` : '') + (a.reason ? ` · ${a.reason}` : '');
  return { q: `−${n} ${t('PV', 'HP')}`, d, msgs };
};

H.heal = (s, a, ctx) => {
  const { t } = ctx;
  const n = num(ctx, a.amount ?? a.n, 'nombre de PV', 'number of Hit Points');
  if (n <= 0) fail(t('Les soins doivent être positifs.', 'Healing must be positive.'), 'heal-positive');
  if (isDead(s)) fail(t(`${s.name} est mort : il faut un retour à la vie (action revive).`, `${s.name} is dead: they must be brought back to life first (revive action).`), 'dead');
  const hp = s.hp, msgs = [];
  const before = hp.current;
  if (before === 0) wake(s, msgs, ctx);
  hp.current = Math.min(hp.max, before + n);
  cstat(s, 'healed', hp.current - before);
  combatLog(s, `+${n} ${t('PV', 'HP')}${a.reason ? ' (' + a.reason + ')' : ''}`);
  return { q: `+${n} ${t('PV', 'HP')}`, d: `${t('PV', 'HP')} ${before} → ${hp.current}` + (a.reason ? ` · ${a.reason}` : ''), msgs };
};

H.setHp = (s, a, ctx) => {
  const { t } = ctx;
  const n = num(ctx, a.value ?? a.n, 'nombre de PV', 'number of Hit Points');
  const hp = s.hp, before = hp.current, msgs = [];
  hp.current = clamp(n, 0, hp.max);
  if (hp.current > 0 && before === 0) wake(s, msgs, ctx);
  if (hp.current === 0 && before > 0) {
    addCond(s, 'unconscious');
    s.deathSaves = { success: 0, failure: 0, stable: false };
    endConcentration(s, msgs, ctx, ['inconscient', 'unconscious']);
    msgs.push(M('danger', t(`${s.name} est à 0 PV : Unconscious (inconscient).`, `${s.name} is at 0 HP and Unconscious.`), 'down'));
  }
  return { q: `${t('PV', 'HP')} = ${hp.current}`, d: `${t('PV', 'HP')} ${before} → ${hp.current}`, msgs };
};

H.tempHp = (s, a, ctx) => {
  const { t } = ctx;
  const n = num(ctx, a.amount ?? a.n, 'nombre de PV temporaires', 'number of Temporary Hit Points');
  if (n < 0) fail(t('Les PV temporaires ne peuvent pas être négatifs.', "Temporary Hit Points can't be negative."), 'temp-negative');
  const before = s.hp.temp;
  const mode = n === 0 ? 'replace' : a.mode === 'replace' ? 'replace' : 'max';
  s.hp.temp = mode === 'replace' ? n : Math.max(before, n);
  const msgs = mode === 'max' && n < before ? [M('info', t(`Déjà ${before} PV temporaires : ils ne se cumulent pas, on garde le plus grand.`,
    `Already ${before} Temporary Hit Points: they don't stack, so you keep the higher amount.`), 'temp-keep-highest', { before })] : [];
  return { q: t(`PV temporaires ${before} → ${s.hp.temp}`, `Temporary HP ${before} → ${s.hp.temp}`), d: '', msgs };
};

const DS_KEYS = { success: 'success', succes: 'success', reussite: 'success', s: 'success', failure: 'failure', fail: 'failure', echec: 'failure', e: 'failure', f: 'failure', nat1: 'nat1', nat20: 'nat20', stable: 'stable', stabilise: 'stable', reset: 'reset' };
H.deathSave = (s, a, ctx) => {
  const { t } = ctx;
  let kind = DS_KEYS[norm(a.result ?? a.k ?? '').replace(/\s/g, '')];
  if (!kind && a.roll !== undefined) {
    const r = num(ctx, a.roll, 'résultat du d20', 'd20 result');
    if (r < 1 || r > 20) fail(t('Le d20 donne un résultat entre 1 et 20.', 'A d20 rolls between 1 and 20.'), 'd20-range');
    kind = r === 1 ? 'nat1' : r === 20 ? 'nat20' : r >= 10 ? 'success' : 'failure';
  }
  if (!kind) fail(t('Résultat de jet contre la mort inconnu (succès, échec, nat1, nat20, stable, reset).', 'Unknown Death Saving Throw result (success, failure, nat1, nat20, stable, reset).'), 'death-save-unknown');
  const ds = s.deathSaves, msgs = [];
  if (kind === 'reset') {
    s.deathSaves = { success: 0, failure: 0, stable: false };
    return { q: t('Jets contre la mort remis à zéro', 'Death Saving Throws reset'), d: '', msgs };
  }
  if (s.hp.current > 0) fail(t(`${s.name} n’est pas à 0 PV : pas de jet contre la mort.`, `${s.name} isn't at 0 HP: no Death Saving Throw.`), 'not-down');
  if (isDead(s)) fail(t(`${s.name} est déjà mort.`, `${s.name} is already dead.`), 'dead');
  if (kind === 'nat20') {
    s.hp.current = 1;
    wake(s, msgs, ctx);
    msgs.unshift(M('info', t(`20 naturel ! ${s.name} revient à 1 PV.`, `Natural 20! ${s.name} regains 1 Hit Point.`), 'nat20'));
    return { q: t('Jet contre la mort : 20 naturel', 'Death Saving Throw: natural 20'), d: t(`${s.name} revient à 1 PV`, `${s.name} is back at 1 HP`), msgs };
  }
  if (kind === 'stable') {
    s.deathSaves = { success: 0, failure: 0, stable: true };
    msgs.push(M('info', t(`${s.name} est stable : toujours à 0 PV et Inconscient, il regagne 1 PV après 1d4 heures.`,
      `${s.name} is Stable: still at 0 HP and Unconscious, and regains 1 HP after 1d4 hours.`), 'stable'));
    return { q: t('Stabilisé', 'Stabilized'), d: '', msgs };
  }
  ds.stable = false;
  if (kind === 'success') ds.success += 1;
  else ds.failure += kind === 'nat1' ? 2 : 1;
  ds.success = Math.min(3, ds.success); ds.failure = Math.min(3, ds.failure);
  const what = t({ success: 'succès', failure: 'échec', nat1: '1 naturel (2 échecs)' }[kind], { success: 'success', failure: 'failure', nat1: 'natural 1 (2 failures)' }[kind]);
  const d = t(`${ds.success} succès / ${ds.failure} échecs`, `${ds.success} success${ds.success === 1 ? '' : 'es'} / ${ds.failure} failure${ds.failure === 1 ? '' : 's'}`);
  if (ds.failure >= 3) msgs.push(M('danger', t(`3 échecs : ${s.name} meurt. Préviens le MJ.`, `3 failures: ${s.name} dies. Tell the GM.`), 'dead'));
  else if (ds.success >= 3) {
    s.deathSaves = { success: 0, failure: 0, stable: true };
    msgs.push(M('info', t(`3 succès : ${s.name} est stable. Toujours à 0 PV, plus de jets ; 1 PV après 1d4 heures.`,
      `3 successes: ${s.name} is Stable. Still at 0 HP, no more saves; 1 HP after 1d4 hours.`), 'stable'));
  }
  return { q: t(`Jet contre la mort : ${what}`, `Death Saving Throw: ${what}`), d, msgs };
};

H.revive = (s, a, ctx) => {
  const { t } = ctx;
  if (!isDead(s)) fail(t(`${s.name} n’est pas mort.`, `${s.name} isn't dead.`), 'not-dead');
  const n = clamp(a.hp === undefined ? 1 : num(ctx, a.hp, 'nombre de PV', 'number of Hit Points'), 1, s.hp.max);
  s.deathSaves = { success: 0, failure: 0, stable: false };
  s.exhaustion = Math.min(s.exhaustion, 5);
  delCond(s, 'unconscious');
  s.hp.current = n;
  return { q: t(`Retour à la vie (${n} PV)`, `Back to life (${n} HP)`), d: a.reason || '', msgs: [M('info', t(`${s.name} revient à la vie avec ${n} PV.`, `${s.name} comes back to life with ${n} HP.`), 'revived')] };
};

// ------------------------------------------------------------ dés de vie et repos
/** Dépense de dés de vie (sur place). Renvoie {values, dice, gain, before, con}. */
function spendDice(s, a, ctx) {
  const { t } = ctx;
  const types = Object.keys(s.hitDice);
  if (!types.length) fail(t('Aucun dé de vie sur cette fiche.', 'This sheet has no Hit Point Dice.'), 'no-hit-dice');
  const avail = (d) => (s.hitDice[d] ? s.hitDice[d].max - s.hitDice[d].used : 0);
  let list;
  if (Array.isArray(a.rolls) && a.rolls.length) {
    list = a.rolls.map((r) => (r && typeof r === 'object'
      ? { die: normDie(r.die), value: num(ctx, r.value ?? r.roll, 'résultat de dé', 'die result') }
      : { die: null, value: num(ctx, r, 'résultat de dé', 'die result') }));
  } else if (a.count !== undefined) {
    const c = num(ctx, a.count, 'nombre de dés', 'number of dice');
    if (c < 1) fail(t('Nombre de dés invalide.', 'Invalid number of dice.'), 'invalid-number');
    list = Array.from({ length: c }, () => ({ die: null, value: null }));
  } else fail(t('Indique le résultat de chaque dé de vie.', 'Give the result of each Hit Point Die.'), 'hit-dice-rolls');
  // Type de dé par défaut : celui demandé, sinon le plus gros encore disponible.
  const want = normDie(a.die);
  const noDie = (d) => fail(t(`Pas de dé de vie ${d} sur cette fiche.`, `This sheet has no ${d} Hit Point Dice.`), 'no-hit-dice');
  if (want && !s.hitDice[want]) noDie(want);
  const pick = want || types.slice().sort((x, y) => dieFaces(y) - dieFaces(x)).find((d) => avail(d) > 0) || types[0];
  const count = {};
  for (const r of list) {
    r.die = r.die || pick;
    if (!s.hitDice[r.die]) noDie(r.die);
    const f = dieFaces(r.die);
    if (r.value !== null && (r.value < 1 || r.value > f)) fail(t(`Un dé de vie (${r.die}) donne un résultat entre 1 et ${f}.`, `A ${r.die} Hit Point Die rolls between 1 and ${f}.`), 'hit-die-range');
    count[r.die] = (count[r.die] || 0) + 1;
  }
  for (const [d, c] of Object.entries(count)) {
    if (c > avail(d)) fail(t(`Seulement ${avail(d)} dé(s) de vie ${d} disponible(s).`, `Only ${avail(d)} ${d} Hit Point Dice left.`), 'hit-dice-left');
  }
  if (s.hp.current === 0) fail(t('Règle 2024 : il faut au moins 1 PV pour un repos court (et donc pour dépenser des dés de vie).',
    '2024 rules: you need at least 1 HP to take a Short Rest (and so to spend Hit Point Dice).'), 'need-1hp');
  const R = ctx.rng || rand;
  for (const r of list) if (r.value === null) r.value = R(dieFaces(r.die));
  const con = abilityMod(s.abilities.con);
  const gain = list.reduce((tot, r) => tot + Math.max(1, r.value + con), 0);
  const before = s.hp.current;
  for (const [d, c] of Object.entries(count)) s.hitDice[d].used += c;
  s.hp.current = Math.min(s.hp.max, before + gain);
  return { values: list.map((r) => r.value), dice: list.map((r) => r.die), gain, before, con };
}
const diceLeft = (s, ctx) => Object.entries(s.hitDice).map(([d, v]) => `${v.max - v.used}/${v.max} ${d}`).join(', ') || ctx.t('aucun', 'none');

H.spendHitDice = (s, a, ctx) => {
  const { t } = ctx;
  const r = spendDice(s, a, ctx);
  const dice = [...new Set(r.dice)].join('+');
  return {
    q: t(`Dés de vie ×${r.values.length} (${dice})`, `Hit Point Dice ×${r.values.length} (${dice})`),
    d: t(`jets ${r.values.join(', ')} (${sign(r.con)} chacun) · PV ${r.before} → ${s.hp.current}`, `rolled ${r.values.join(', ')} (${sign(r.con)} each) · HP ${r.before} → ${s.hp.current}`),
    msgs: [], data: { rolls: r.values, gain: s.hp.current - r.before },
  };
};

H.shortRest = (s, a, ctx) => {
  const { t, lang } = ctx;
  if (isDead(s)) fail(t(`${s.name} est mort.`, `${s.name} is dead.`), 'dead');
  if (s.hp.current === 0) fail(t('Règle 2024 : il faut au moins 1 PV pour un repos court.', '2024 rules: you need at least 1 HP to take a Short Rest.'), 'need-1hp');
  const parts = [], msgs = [];
  if ((Array.isArray(a.rolls) && a.rolls.length) || a.count !== undefined) {
    const r = spendDice(s, a, ctx);
    // « dés de vie 2 » se lisait comme deux dés : on dit combien de dés et ce qu'ils ont donné
    const n = r.values.length;
    parts.push(t(`${n > 1 ? `${n} dés de vie` : '1 dé de vie'} (${r.values.join(', ')}, ${sign(r.con)} chacun) : PV ${r.before} → ${s.hp.current}`,
      `${n > 1 ? `${n} Hit Point Dice` : '1 Hit Point Die'} (rolled ${r.values.join(', ')}, ${sign(r.con)} each): HP ${r.before} → ${s.hp.current}`));
  }
  const got = [];
  for (const r of Object.values(s.resources)) {
    if (!r.used) continue;
    if (r.recover === 'short') { r.used = 0; got.push(resName(r, lang)); } else if (r.recover === 'short1') { r.used -= 1; got.push(`${resName(r, lang)} +1`); }
  }
  if (s.pactSlots.used) { s.pactSlots.used = 0; got.push(t('emplacements de pacte', 'Pact Magic slots')); }
  if (classLevel(s, 'ranger') >= 10 && s.exhaustion > 0) { s.exhaustion -= 1; got.push(t(`épuisement → ${s.exhaustion} (Infatigable)`, `Exhaustion → ${s.exhaustion} (Tireless)`)); }
  if (got.length) parts.push(t(`récupéré : ${got.join(', ')}`, `regained: ${got.join(', ')}`));
  parts.push(t(`dés de vie restants ${diceLeft(s, ctx)}`, `Hit Point Dice left ${diceLeft(s, ctx)}`));
  const hint = (id, fr, en) => { const r = s.resources[id]; if (r && r.used < r.max) msgs.push(M('info', t(fr, en), `hint-${id}`)); };
  const wiz = Math.ceil(classLevel(s, 'wizard') / 2), dru = Math.ceil(classLevel(s, 'druid') / 2), sor = Math.floor(classLevel(s, 'sorcerer') / 2);
  hint('arcane-recovery', `Restauration magique disponible : récupère des emplacements (total ≤ ${wiz} niveaux, aucun de niveau 6+).`,
    `Arcane Recovery available: regain expended spell slots (combined level ≤ ${wiz}, none of level 6+).`);
  hint('natural-recovery', `Ressourcement disponible : récupère des emplacements (total ≤ ${dru} niveaux, aucun de niveau 6+).`,
    `Natural Recovery available: regain expended spell slots (combined level ≤ ${dru}, none of level 6+).`);
  hint('sorcerous-restoration', `Restauration ensorcelée disponible : jusqu’à ${sor} points de sorcellerie.`, `Sorcerous Restoration available: up to ${sor} Sorcery Points.`);
  return { q: t('Short Rest (Repos court)', 'Short Rest'), d: parts.join(' · '), msgs };
};

H.longRest = (s, a, ctx) => {
  const { t } = ctx;
  if (isDead(s)) fail(t(`${s.name} est mort.`, `${s.name} is dead.`), 'dead');
  if (s.hp.current === 0) fail(t('Règle 2024 : il faut au moins 1 PV pour bénéficier d’un repos long. Fais-toi stabiliser et soigner d’abord.',
    '2024 rules: you need at least 1 HP to benefit from a Long Rest. Get stabilized and healed first.'), 'need-1hp');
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
  if (s.concentration) endConcentration(s, msgs, ctx, ['repos long', 'Long Rest']);
  if (s.combat.active) s.combat = { ...DEF_COMBAT(), last: s.combat.last };
  let extra = '';
  if (a.ration) {
    const r = findItem(s.inventory, 'rations', false, ctx.lang) || findItem(s.inventory, 'ration', false, ctx.lang);
    if (r && r.qty > 0) { r.qty -= 1; extra = t(` · ration mangée (reste ${r.qty})`, ` · ate a ration (${r.qty} left)`); } else msgs.push(M('warn', t('Plus de rations dans le sac !', 'Out of rations!'), 'no-rations'));
  }
  if (getSpecies(s.species)?.resourceful) {
    if (s.inspiration) msgs.push(M('info', t('Ingénieux : Inspiration héroïque déjà acquise, donne-la à un autre PJ ou elle est perdue.',
      'Resourceful: you already have Heroic Inspiration; give it to another PC or it is lost.'), 'inspiration-already'));
    s.inspiration = true;
    extra += t(' · Inspiration héroïque (Ingénieux)', ' · Heroic Inspiration (Resourceful)');
  }
  // SRD 5.2.1 : Paladin, Ranger et Rogue changent les types d'armes choisis ; Barbarian et Fighter, un seul choix
  if (s.weapons.length || Object.keys(s.masteries).length) {
    const all = (s.classes || []).some((c) => ['paladin', 'ranger', 'rogue'].includes(c.id));
    msgs.push(M('info', all ? t('Tu peux changer les armes choisies pour Weapon Mastery (bottes d’arme).', 'You can change the kinds of weapons you chose for Weapon Mastery.')
      : t('Tu peux changer un de tes choix d’armes de Weapon Mastery (bottes d’arme).', 'You can change one of your Weapon Mastery weapon choices.'), 'weapon-mastery-swap'));
  }
  return {
    q: t('Long Rest (Repos long)', 'Long Rest'),
    d: t(`PV ${before} → ${s.hp.max}, tous les dés de vie, emplacements et ressources`, `HP ${before} → ${s.hp.max}, all Hit Point Dice, spell slots and resources`)
      + (ep ? t(`, épuisement ${ep} → ${ep - 1}`, `, Exhaustion ${ep} → ${ep - 1}`) : '') + extra,
    msgs,
  };
};

// ------------------------------------------------------------ sorts : emplacements, concentration
const slotList = (s, ctx) => Object.entries(s.slots).filter(([, v]) => v.max + (v.extra || 0) > 0)
  .map(([l, v]) => ctx.t(`niv. ${l} : ${v.max + (v.extra || 0) - v.used}/${v.max}`, `level ${l}: ${v.max + (v.extra || 0) - v.used}/${v.max}`)).join(', ') || ctx.t('aucun', 'none');

H.useSlot = (s, a, ctx) => {
  const { t } = ctx;
  const lvl = a.level === undefined || a.level === null || a.level === '' ? null : num(ctx, a.level, 'niveau d’emplacement', 'spell slot level');
  const P = s.pactSlots;
  const sl0 = lvl !== null ? s.slots[lvl] : null;
  const regular = !!sl0 && sl0.used < sl0.max + (sl0.extra || 0);
  const usePact = !!a.pact || (P.max > 0 && P.used < P.max && !regular && (lvl === null || lvl <= P.level));
  if (usePact) {
    if (!P.max) fail(t('Pas de magie de pacte sur cette fiche.', 'This sheet has no Pact Magic.'), 'no-pact');
    if (lvl !== null && lvl > P.level) fail(t(`Tes emplacements de pacte sont de niveau ${P.level}.`, `Your Pact Magic slots are level ${P.level}.`), 'pact-level');
    if (P.used >= P.max) fail(t('Plus d’emplacement de pacte : repos court ou long.', 'No Pact Magic slots left: take a Short or Long Rest.'), 'no-slot-left');
    P.used += 1;
    return { q: t(`Emplacement de pacte (niv. ${P.level})`, `Pact Magic slot (level ${P.level})`), d: t(`${P.max - P.used}/${P.max} restant(s)`, `${P.max - P.used}/${P.max} left`), msgs: [] };
  }
  if (lvl === null) fail(t('Quel niveau d’emplacement ?', 'Which spell slot level?'), 'slot-level');
  if (lvl < 1 || lvl > 9) fail(t('Niveau d’emplacement entre 1 et 9.', 'Spell slot level must be between 1 and 9.'), 'slot-level');
  const sl = s.slots[lvl];
  if (!sl || !(sl.max + (sl.extra || 0))) fail(t(`Pas d’emplacement de niveau ${lvl} (${slotList(s, ctx)}).`, `No level ${lvl} spell slots (${slotList(s, ctx)}).`), 'no-slot');
  if (sl.used >= sl.max + (sl.extra || 0)) fail(t(`Plus d’emplacement de niveau ${lvl} (${slotList(s, ctx)}).`, `No level ${lvl} spell slots left (${slotList(s, ctx)}).`), 'no-slot-left');
  sl.used += 1;
  const left = sl.max + (sl.extra || 0) - sl.used;
  return {
    q: t(`Emplacement de niveau ${lvl}`, `Level ${lvl} spell slot`), d: t(`${left}/${sl.max} restant(s)`, `${left}/${sl.max} left`),
    msgs: left === 0 ? [M('warn', t(`Plus d’emplacement de niveau ${lvl}.`, `No level ${lvl} spell slots left.`), 'slot-empty', { level: lvl })] : [],
  };
};

H.recoverSlot = (s, a, ctx) => {
  const { t } = ctx;
  const n = a.n === undefined ? 1 : num(ctx, a.n, 'nombre', 'number');
  if (n < 1) fail(t('Nombre invalide.', 'Invalid number.'), 'invalid-number');
  if (a.pact || (a.level === undefined && s.pactSlots.max)) {
    const P = s.pactSlots;
    if (!P.used) fail(t('Aucun emplacement de pacte à récupérer.', 'No expended Pact Magic slot to regain.'), 'nothing-to-recover');
    P.used = Math.max(0, P.used - n);
    return { q: t('Emplacement de pacte récupéré', 'Pact Magic slot regained'), d: `${P.max - P.used}/${P.max}`, msgs: [] };
  }
  const lvl = num(ctx, a.level, 'niveau d’emplacement', 'spell slot level');
  const sl = s.slots[lvl];
  if (!sl || !sl.used) fail(t(`Aucun emplacement de niveau ${lvl} à récupérer.`, `No expended level ${lvl} spell slot to regain.`), 'nothing-to-recover');
  sl.used = Math.max(0, sl.used - n);
  return { q: t(`Emplacement de niveau ${lvl} récupéré`, `Level ${lvl} spell slot regained`), d: `${sl.max + (sl.extra || 0) - sl.used}/${sl.max}`, msgs: [] };
};

/** Restauration magique (magicien) ou Ressourcement (druide, Cercle de la Terre) : slots {niveau: nombre}. */
H.arcaneRecovery = (s, a, ctx) => {
  const { t, lang } = ctx;
  const feat = a.feature === 'natural-recovery' || (!s.resources['arcane-recovery'] && s.resources['natural-recovery']) ? 'natural-recovery' : 'arcane-recovery';
  const r = s.resources[feat];
  if (!r) fail(t('Cette fiche n’a ni Restauration magique ni Ressourcement.', 'This sheet has neither Arcane Recovery nor Natural Recovery.'), 'no-feature');
  if (r.used >= r.max) fail(t(`${resName(r, lang)} déjà utilisée : il faut un repos long.`, `${resName(r, lang)} already used: you need a Long Rest.`), 'resource-empty');
  const cap = Math.ceil(classLevel(s, feat === 'arcane-recovery' ? 'wizard' : 'druid') / 2);
  const want = Object.entries(a.slots || {}).map(([l, n]) => [num(ctx, l, 'niveau', 'level'), num(ctx, n, 'nombre', 'number')]).filter(([, n]) => n > 0);
  if (!want.length) fail(t('Quels emplacements récupérer ? (ex. {1: 2})', 'Which spell slots should be regained? (e.g. {1: 2})'), 'slot-level');
  let total = 0;
  for (const [l, n] of want) {
    if (l >= 6) fail(t('Aucun emplacement de niveau 6 ou plus avec cette aptitude.', 'This feature can’t regain spell slots of level 6 or higher.'), 'slot-level');
    if (!s.slots[l] || s.slots[l].used < n) fail(t(`Pas assez d’emplacements de niveau ${l} dépensés.`, `Not enough expended level ${l} spell slots.`), 'nothing-to-recover');
    total += l * n;
  }
  if (total > cap) fail(t(`Total ${total} niveaux > ${cap} (moitié du niveau de classe, arrondie au supérieur).`, `Combined level ${total} > ${cap} (half your class level, rounded up).`), 'recovery-cap');
  for (const [l, n] of want) s.slots[l].used -= n;
  r.used += 1;
  const list = want.map(([l, n]) => t(`${n} × niv. ${l}`, `${n} × level ${l}`)).join(', ');
  return { q: `${resName(r, lang)}${t(' : ', ': ')}${list}`, d: slotList(s, ctx), msgs: [] };
};

/** Rouerie magique (occultiste niveau 2+) : récupère jusqu'à la moitié (arrondie au supérieur) des emplacements de pacte. */
H.magicalCunning = (s, a, ctx) => {
  const { t } = ctx;
  const r = s.resources['magical-cunning'];
  if (!r) fail(t('Cette fiche n’a pas Rouerie magique (occultiste niveau 2).', "This sheet doesn't have Magical Cunning (Warlock level 2)."), 'no-feature');
  if (r.used >= r.max) fail(t('Rouerie magique déjà utilisée : il faut un repos long.', 'Magical Cunning already used: you need a Long Rest.'), 'resource-empty');
  const P = s.pactSlots;
  if (!P.used) fail(t('Aucun emplacement de pacte dépensé.', 'No expended Pact Magic slots.'), 'nothing-to-recover');
  const n = classLevel(s, 'warlock') >= 20 ? P.used : Math.min(P.used, Math.ceil(P.max / 2));
  P.used -= n; r.used += 1;
  return { q: t(`Rouerie magique : +${n} emplacement(s) de pacte`, `Magical Cunning: +${n} Pact Magic slot(s)`), d: `${P.max - P.used}/${P.max}`, msgs: [] };
};

/** Réserve arcanique (ensorceleur) : mode 'slotToPoints' (emplacement → points) ou 'pointsToSlot' (points → emplacement, niv. 1 à 5). */
H.fontOfMagic = (s, a, ctx) => {
  const { t } = ctx;
  const pts = s.resources['sorcery-points'];
  if (!pts) fail(t('Pas de points de sorcellerie sur cette fiche.', 'This sheet has no Sorcery Points.'), 'no-feature');
  const lvl = num(ctx, a.level, 'niveau d’emplacement', 'spell slot level');
  if (a.mode === 'pointsToSlot') {
    const cost = FONT_OF_MAGIC[lvl];
    if (!cost) fail(t('On ne crée que des emplacements de niveau 1 à 5.', 'You can only create spell slots of levels 1 to 5.'), 'slot-level');
    if (classLevel(s, 'sorcerer') < cost[1]) fail(t(`Il faut être ensorceleur de niveau ${cost[1]} pour créer un emplacement de niveau ${lvl}.`, `You must be a level ${cost[1]} Sorcerer to create a level ${lvl} spell slot.`), 'class-level');
    if (pts.max - pts.used < cost[0]) fail(t(`Il faut ${cost[0]} points de sorcellerie (il en reste ${pts.max - pts.used}).`, `You need ${cost[0]} Sorcery Points (${pts.max - pts.used} left).`), 'resource-empty');
    pts.used += cost[0];
    const sl = s.slots[lvl] || (s.slots[lvl] = { max: 0, used: 0 });
    if (sl.used > 0) sl.used -= 1; else sl.extra = (sl.extra || 0) + 1; // un emplacement créé en plus disparaît au repos long
    return {
      q: t(`Réserve arcanique : emplacement de niveau ${lvl} (−${cost[0]} points)`, `Font of Magic: level ${lvl} spell slot (−${cost[0]} points)`),
      d: t(`${pts.max - pts.used}/${pts.max} points`, `${pts.max - pts.used}/${pts.max} Sorcery Points`), msgs: [],
    };
  }
  const sl = s.slots[lvl];
  if (!sl || sl.used >= sl.max + (sl.extra || 0)) fail(t(`Pas d’emplacement de niveau ${lvl} disponible.`, `No level ${lvl} spell slot available.`), 'no-slot-left');
  const gain = Math.min(lvl, pts.used);
  sl.used += 1; pts.used -= gain;
  const msgs = gain < lvl ? [M('info', t('Les points de sorcellerie ne dépassent pas le maximum de la table.', "Sorcery Points can't exceed the maximum shown on your table."), 'points-capped')] : [];
  return {
    q: t(`Réserve arcanique : emplacement de niveau ${lvl} → +${gain} points`, `Font of Magic: level ${lvl} spell slot → +${gain} points`),
    d: t(`${pts.max - pts.used}/${pts.max} points`, `${pts.max - pts.used}/${pts.max} Sorcery Points`), msgs,
  };
};

H.concentration = (s, a, ctx) => {
  const { t } = ctx;
  const on = a.on === undefined ? (a.spell ? true : !s.concentration) : !!a.on;
  const msgs = [];
  if (on) {
    if (isIncapacitated(s)) fail(t('Impossible de se concentrer en étant Incapable d’agir.', "You can't concentrate while Incapacitated."), 'incapacitated');
    const spell = str(a.spell) || t('sort', 'spell');
    if (s.concentration) msgs.push(M('info', t(`Fin de la concentration sur ${s.concentration.spell}.`, `Concentration on ${s.concentration.spell} ends.`), 'concentration-replaced', { spell: s.concentration.spell }));
    s.concentration = { spell, since: now(ctx) };
    combatLog(s, `Concentration${t(' : ', ': ')}${spell}`);
    return { q: `Concentration${t(' : ', ': ')}${spell}`, d: t('dégâts = sauvegarde de Constitution DD max(10, moitié des dégâts)', 'damage = Constitution save, DC max(10, half the damage)'), msgs };
  }
  if (!s.concentration) fail(t('Aucune concentration en cours.', 'Not concentrating on anything.'), 'no-concentration');
  const sp = s.concentration.spell;
  s.concentration = null;
  return { q: t(`Fin de concentration : ${sp}`, `Concentration ends: ${sp}`), d: '', msgs };
};

// ------------------------------------------------------------ ressources de classe
H.useResource = (s, a, ctx) => {
  const { t, lang } = ctx;
  const id = resourceId(s, a.id ?? a.name, ctx);
  const r = s.resources[id], name = resName(r, lang);
  const n = a.n === undefined ? 1 : num(ctx, a.n, 'nombre', 'number');
  if (n < 1) fail(t('Nombre invalide.', 'Invalid number.'), 'invalid-number');
  const left = r.max - r.used;
  if (left < n) fail(t(`Il ne reste que ${left} ${name} (récupération : ${recLabel(r.recover)}).`, `Only ${left} ${name} left (regained on ${recLabel(r.recover, 'en')}).`), 'resource-empty');
  r.used += n;
  combatLog(s, `${name} −${n}`);
  const msgs = r.used >= r.max ? [M('warn', t(`Plus de ${name} : récupération au ${recLabel(r.recover)}.`, `No ${name} left: regained on ${recLabel(r.recover, 'en')}.`), 'resource-depleted', { id })] : [];
  let extra = '';
  // Wild Shape (SRD 5.2.1) : en prenant une forme, PV temporaires égaux au niveau de Druide (on garde le plus haut)
  if (id === 'wild-shape') {
    const lvl = (s.classes || []).filter((c) => c.id === 'druid').reduce((x, c) => x + (Number(c.level) || 0), 0);
    if (lvl > 0 && lvl > (s.hp.temp || 0)) { s.hp.temp = lvl; extra = t(` · PV temporaires ${lvl}`, ` · Temporary HP ${lvl}`); }
  }
  return { q: `${name} −${n}`, d: `${r.max - r.used}/${r.max}${extra}`, msgs };
};
H.recoverResource = (s, a, ctx) => {
  const { t, lang } = ctx;
  const id = resourceId(s, a.id ?? a.name, ctx);
  const r = s.resources[id], name = resName(r, lang);
  const n = a.n === undefined ? r.used : num(ctx, a.n, 'nombre', 'number');
  if (!r.used) fail(t(`${name} est déjà au maximum.`, `${name} is already full.`), 'nothing-to-recover');
  r.used = Math.max(0, r.used - n);
  return { q: `${name} +${n}`, d: `${r.max - r.used}/${r.max}`, msgs: [] };
};
H.setResource = (s, a, ctx) => {
  const { t, lang } = ctx;
  const key = a.id ?? a.name;
  let id = null;
  try { id = resourceId(s, key, ctx); } catch (e) { if (!(e instanceof RuleError)) throw e; }
  if (!id) {
    // Nouvelle ressource personnalisée (objet magique, don…).
    const mx = num(ctx, a.max ?? a.value, 'maximum', 'maximum');
    if (mx < 1) fail(t('Maximum invalide.', 'Invalid maximum.'), 'invalid-number');
    id = slug(key) || uid('r');
    const rec = ['long', 'short', 'short1', 'none'].includes(a.recover) ? a.recover : 'long';
    s.resources[id] = { max: mx, used: 0, recover: rec, name: str(a.name ?? key) || id, nameEn: str(a.nameEn), auto: false };
    if (a.value !== undefined && a.max !== undefined) s.resources[id].used = mx - clamp(num(ctx, a.value, 'valeur', 'value'), 0, mx);
    const r = s.resources[id];
    return { q: t(`Nouvelle ressource : ${resName(r)}`, `New resource: ${resName(r, 'en')}`), d: `${mx - r.used}/${mx} · ${recLabel(rec, lang)}`, msgs: [] };
  }
  const r = s.resources[id], name = resName(r, lang);
  if (a.max !== undefined) {
    if (r.auto) fail(t(`Le maximum de ${name} dépend de la classe : il se recalcule tout seul.`, `${name}'s maximum comes from your class and is recalculated automatically.`), 'resource-auto');
    r.max = Math.max(0, num(ctx, a.max, 'maximum', 'maximum'));
  }
  if (a.recover !== undefined && !r.auto && ['long', 'short', 'short1', 'none'].includes(a.recover)) r.recover = a.recover;
  const before = r.max - r.used;
  if (a.value !== undefined) r.used = r.max - clamp(num(ctx, a.value, 'valeur', 'value'), 0, r.max);
  r.used = clamp(r.used, 0, r.max);
  return { q: `${name}${t(' : ', ': ')}${before} → ${r.max - r.used}`, d: `/${r.max}`, msgs: [] };
};

// ------------------------------------------------------------ états, épuisement, inspiration
const SPECIES_TRAIT = { frightened: ['Brave', 'Brave'], poisoned: ['Résilience naine', 'Dwarven Resilience'], charmed: ['Ascendance féerique', 'Fey Ancestry'] };
H.condition = (s, a, ctx) => {
  const { t, lang } = ctx;
  const q = a.id ?? a.name ?? a.q;
  const info = conditionInfo(q) || findCondition(q);
  const msgs = [];
  if (!info) {
    const name = str(q);
    if (!name) fail(t('Quelle condition ?', 'Which condition?'), 'condition-missing');
    const id = 'x-' + slug(name);
    if (a.on === false || (a.on === undefined && hasCond(s, id))) {
      if (!delCond(s, id)) fail(t(`${name} n’est pas actif.`, `${name} isn't active.`), 'condition-absent');
      return { q: t(`Condition retirée : ${name}`, `Condition removed: ${name}`), d: '', msgs };
    }
    addCond(s, id, name);
    return { q: t(`Condition ajoutée : ${name}`, `Condition added: ${name}`), d: '', msgs };
  }
  const lab = condLabel(info, lang);
  const present = hasCond(s, info.id);
  const add = a.on === undefined ? !present : !!a.on;
  if (add) {
    if (present) fail(t(`${lab} est déjà actif.`, `${lab} is already active.`), 'condition-present');
    addCond(s, info.id);
    combatLog(s, `+ ${t(info.fr, info.en)}`);
    msgs.push(M('info', info.brief[L(lang)], `condition-${info.id}`));
    const sp = getSpecies(s.species);
    if (sp?.resist?.includes(info.id)) {
      const tr0 = SPECIES_TRAIT[info.id];
      msgs.push(M('info', t(`${tr0[0]} : avantage aux jets de sauvegarde pour éviter ou terminer l’état ${info.fr}.`,
        `${tr0[1]}: Advantage on saving throws to avoid or end the ${info.en} condition.`), 'species-advantage', { condition: info.id }));
    }
    if (info.incap) endConcentration(s, msgs, ctx, [info.fr, info.en]);
    return { q: t(`Condition ajoutée : ${lab}`, `Condition added: ${lab}`), d: '', msgs };
  }
  if (!present) fail(t(`${lab} n’est pas actif.`, `${lab} isn't active.`), 'condition-absent');
  delCond(s, info.id);
  if (info.id === 'unconscious' && addCond(s, 'prone')) msgs.push(M('info', t('Fin de l’état Inconscient : on reste À terre (Prone).', 'Unconscious ends: you remain Prone.'), 'wake-prone'));
  combatLog(s, `− ${t(info.fr, info.en)}`);
  return { q: t(`Condition retirée : ${lab}`, `Condition removed: ${lab}`), d: '', msgs };
};

H.exhaustion = (s, a, ctx) => {
  const { t } = ctx;
  const before = s.exhaustion;
  s.exhaustion = clamp(a.value !== undefined ? num(ctx, a.value, 'niveau', 'level') : before + (a.delta === undefined ? 1 : num(ctx, a.delta, 'niveau', 'level')), 0, 6);
  const e = s.exhaustion;
  const msgs = e ? [M(e >= 6 ? 'danger' : 'warn', t(`Épuisement ${e} : −${2 * e} à tous les jets de d20, vitesse −${5 * e} ft.` + (e >= 6 ? ' Niveau 6 = mort.' : ''),
    `Exhaustion ${e}: −${2 * e} to every D20 Test, Speed −${5 * e} ft.` + (e >= 6 ? ' Level 6 = death.' : '')), e >= 6 ? 'dead' : 'exhaustion', { level: e })] : [];
  return { q: t(`Épuisement ${before} → ${e}`, `Exhaustion ${before} → ${e}`), d: '', msgs };
};

H.inspiration = (s, a, ctx) => {
  const { t } = ctx;
  const before = s.inspiration;
  s.inspiration = a.on === undefined ? !before : !!a.on;
  const msgs = before && a.on === true ? [M('info', t('Déjà une Inspiration héroïque : donne-la à un PJ qui n’en a pas, sinon elle est perdue.',
    'You already have Heroic Inspiration: give it to a PC who lacks it, or it is lost.'), 'inspiration-already')] : [];
  return { q: t(`Inspiration héroïque : ${s.inspiration ? 'oui' : 'non'}`, `Heroic Inspiration: ${s.inspiration ? 'yes' : 'no'}`), d: '', msgs };
};

// ------------------------------------------------------------ argent
const coin = (u, ctx) => coinId(u ?? 'gp') || fail(ctx.t(`Monnaie inconnue : « ${u} » (pc, pa, pe, po, pp).`, `Unknown currency: "${u}" (cp, sp, ep, gp, pp).`), 'unknown-coin');
H.money = (s, a, ctx) => {
  const { t, lang } = ctx;
  const n = num(ctx, a.amount ?? a.n, 'montant', 'amount');
  const u = coin(a.unit, ctx);
  if (!n) fail(t('Montant nul.', 'The amount is zero.'), 'zero-amount');
  const before = moneyStr(s.money, lang);
  if (n > 0) s.money[u] += n; else s.money = pay(s.money, -n * COIN_CP[u], lang);
  return { q: t(`Argent ${n > 0 ? '+' : '−'}${Math.abs(n)} ${COIN_ABBR.fr[u]}`, `Money ${n > 0 ? '+' : '−'}${Math.abs(n)} ${COIN_ABBR.en[u]}`), d: `${before} → ${moneyStr(s.money, lang)}` + (a.reason ? ` · ${a.reason}` : ''), msgs: [] };
};
H.convert = (s, a, ctx) => {
  const { t, lang } = ctx;
  const ab = COIN_ABBR[lang];
  const n = num(ctx, a.amount ?? a.n, 'montant', 'amount');
  const f = coin(a.from, ctx), to = coin(a.to, ctx);
  if (f === to || n <= 0) fail(t('Conversion invalide.', 'Invalid exchange.'), 'invalid-conversion');
  if (s.money[f] < n) fail(t(`Il n’y a que ${s.money[f]} ${ab[f]}.`, `You only have ${s.money[f]} ${ab[f]}.`), 'not-enough-money');
  const cp = n * COIN_CP[f];
  if (cp % COIN_CP[to]) fail(t(`${n} ${ab[f]} ne tombe pas juste en ${ab[to]}.`, `${n} ${ab[f]} doesn't convert evenly into ${ab[to]}.`), 'invalid-conversion');
  s.money[f] -= n; s.money[to] += cp / COIN_CP[to];
  return { q: t(`Change ${n} ${ab[f]} → ${cp / COIN_CP[to]} ${ab[to]}`, `Exchange ${n} ${ab[f]} → ${cp / COIN_CP[to]} ${ab[to]}`), d: moneyStr(s.money, lang), msgs: [] };
};
H.buy = (s, a, ctx) => {
  const { t, lang } = ctx;
  const cost = num(ctx, a.cost ?? a.amount ?? 0, 'prix', 'price');
  const u = coin(a.unit, ctx);
  if (cost < 0) fail(t('Prix invalide.', 'Invalid price.'), 'invalid-number');
  const before = moneyStr(s.money, lang);
  s.money = pay(s.money, cost * COIN_CP[u], lang);
  const r = H.itemAdd(s, { ...a, value: a.value ?? (a.qty ? cost / Math.max(1, int(a.qty, 1)) : cost) * COIN_CP[u] / 100 }, ctx);
  return {
    q: t(`Achat : ${r.q.replace(/^Ajouté : /, '')}`, `Bought: ${r.q.replace(/^Added: /, '')}`),
    d: `${cost} ${COIN_ABBR[lang][u]} · ${before} → ${moneyStr(s.money, lang)}`, msgs: r.msgs, data: r.data,
  };
};
H.sell = (s, a, ctx) => {
  const { t, lang } = ctx;
  const it = findItem(s.inventory, a.id ?? a.query ?? a.name, true, lang);
  const price = num(ctx, a.price ?? a.amount ?? 0, 'prix', 'price');
  const u = coin(a.unit, ctx);
  const lab = itemLabel(it, lang);
  H.itemUse(s, { id: it.id, n: a.qty ?? a.n ?? 1, reason: t('vendu', 'sold') }, ctx);
  if (price > 0) s.money[u] += price;
  return { q: t(`Vente : ${lab}`, `Sold: ${lab}`), d: t(`+${price} ${COIN_ABBR.fr[u]} · bourse ${moneyStr(s.money)}`, `+${price} ${COIN_ABBR.en[u]} · purse ${moneyStr(s.money, 'en')}`), msgs: [] };
};

// ------------------------------------------------------------ inventaire
H.itemAdd = (s, a, ctx) => {
  const { t, lang } = ctx;
  const name = str(a.name ?? a.nom);
  if (!name) fail(t('Nom d’objet manquant.', 'The item needs a name.'), 'item-name');
  const qty = a.qty === undefined || a.qty === '' ? 1 : num(ctx, a.qty, 'quantité', 'quantity');
  if (qty <= 0) fail(t('Quantité invalide.', 'Invalid quantity.'), 'invalid-number');
  const en = str(a.nameEn ?? a.en);
  const ex = s.inventory.find((x) => norm(x.name) === norm(name) || (en && norm(x.nameEn) === norm(en)) || (x.nameEn && norm(x.nameEn) === norm(name)));
  if (ex) {
    ex.qty += qty;
    if (a.note) ex.note = str(a.note);
    return { q: `${itemLabel(ex, lang)} +${qty}`, d: `→ ${ex.qty}`, msgs: [], data: { id: ex.id } };
  }
  const it = normItem({ id: a.id, name, nameEn: en, qty, cat: a.cat, note: a.note, tracked: a.tracked, value: a.value });
  s.inventory.push(it);
  const cat = ITEM_CATEGORIES.find((c) => c.id === it.cat);
  return { q: t(`Ajouté : ${itemLabel(it)} ×${qty}`, `Added: ${itemLabel(it, 'en')} ×${qty}`), d: (cat ? cat[L(lang)] : it.cat) + (it.note ? ` · ${it.note}` : ''), msgs: [], data: { id: it.id } };
};
H.itemUse = (s, a, ctx) => {
  const { t, lang } = ctx;
  const it = findItem(s.inventory, a.id ?? a.query ?? a.name, true, lang);
  const n = a.n === undefined && a.qty === undefined ? 1 : num(ctx, a.n ?? a.qty, 'quantité', 'quantity');
  if (n <= 0) fail(t('Quantité invalide.', 'Invalid quantity.'), 'invalid-number');
  const lab = itemLabel(it, lang), name = itemName(it, lang);
  if (it.qty < n) fail(t(`Il ne reste que ${it.qty} × ${lab}.`, `Only ${it.qty} × ${lab} left.`), 'item-qty');
  it.qty -= n;
  const msgs = [];
  let q = `${lab} −${n}`;
  if (it.qty === 0 && !it.tracked) {
    s.inventory = s.inventory.filter((x) => x !== it);
    s.attuned = s.attuned.filter((x) => x !== it.id);
    q = t(`Retiré : ${lab}`, `Removed: ${lab}`);
  } else if (it.qty === 0) msgs.push(M('warn', t(`Plus aucun(e) ${name} !`, `No ${name} left!`), 'item-empty'));
  else if (it.tracked && it.qty <= 3) msgs.push(M('warn', t(`Attention : plus que ${it.qty} ${name}.`, `Careful: only ${it.qty} ${name} left.`), 'item-low', { qty: it.qty }));
  combatLog(s, `${name} −${n}`);
  return { q, d: `→ ${it.qty}` + (a.reason ? ` · ${a.reason}` : ''), msgs };
};
H.itemSet = (s, a, ctx) => {
  const { t, lang } = ctx;
  const it = findItem(s.inventory, a.id ?? a.query ?? a.name, true, lang);
  const n = num(ctx, a.qty ?? a.n, 'quantité', 'quantity');
  if (n < 0) fail(t('Quantité invalide.', 'Invalid quantity.'), 'invalid-number');
  const before = it.qty;
  it.qty = n;
  return { q: `${itemLabel(it, lang)}${t(' : ', ': ')}${before} → ${n}`, d: '', msgs: [] };
};
H.itemUpdate = (s, a, ctx) => {
  const { t } = ctx;
  const it = s.inventory.find((x) => x.id === a.id) || fail(t('Objet introuvable.', 'Item not found.'), 'item-not-found');
  const f = a.fields || a;
  for (const k of ['name', 'nameEn', 'note']) if (f[k] !== undefined) it[k] = str(f[k]);
  if (f.cat !== undefined) it.cat = CAT_IDS.has(f.cat) ? f.cat : 'misc';
  if (f.value !== undefined) { if (f.value === null || f.value === '') delete it.value; else it.value = Number(f.value) || 0; }
  if (f.qty !== undefined) it.qty = Math.max(0, num(ctx, f.qty, 'quantité', 'quantity'));
  if (f.tracked !== undefined) it.tracked = !!f.tracked;
  if (!it.name) fail(t('Nom d’objet manquant.', 'The item needs a name.'), 'item-name');
  return { q: t(`Objet modifié : ${itemLabel(it)}`, `Item edited: ${itemLabel(it, 'en')}`), d: '', msgs: [] };
};
H.itemRemove = (s, a, ctx) => {
  const { t, lang } = ctx;
  const it = a.id ? s.inventory.find((x) => x.id === a.id) || fail(t('Objet introuvable.', 'Item not found.'), 'item-not-found') : findItem(s.inventory, a.query ?? a.name, true, lang);
  s.inventory = s.inventory.filter((x) => x !== it);
  s.attuned = s.attuned.filter((x) => x !== it.id);
  return { q: t(`Retiré : ${itemLabel(it)}`, `Removed: ${itemLabel(it, 'en')}`), d: `×${it.qty}`, msgs: [] };
};
H.attune = (s, a, ctx) => {
  const { t, lang } = ctx;
  const it = findItem(s.inventory, a.id ?? a.query ?? a.name, true, lang);
  const lab = itemLabel(it, lang);
  const on = a.on === undefined ? !s.attuned.includes(it.id) : !!a.on;
  if (on) {
    if (s.attuned.includes(it.id)) fail(t(`${lab} est déjà harmonisé.`, `${lab} is already attuned.`), 'attuned');
    const max = derive(s).attunementMax;
    if (s.attuned.length >= max) fail(t(`Maximum ${max} objets harmonisés.`, `You can be attuned to at most ${max} items.`), 'attune-max');
    s.attuned.push(it.id);
    return { q: t(`Harmonisation : ${lab}`, `Attuned: ${lab}`), d: `${s.attuned.length}/${max}`, msgs: [] };
  }
  if (!s.attuned.includes(it.id)) fail(t(`${lab} n’est pas harmonisé.`, `${lab} isn't attuned.`), 'not-attuned');
  s.attuned = s.attuned.filter((x) => x !== it.id);
  return { q: t(`Fin d’harmonisation : ${lab}`, `Attunement ended: ${lab}`), d: '', msgs: [] };
};
H.drinkPotion = (s, a, ctx) => {
  const { t, lang } = ctx;
  const it = a.id || a.query ? findItem(s.inventory, a.id ?? a.query, true, lang)
    : findItem(s.inventory, 'potion de soins', false, lang) || findItem(s.inventory, 'potion of healing', false, lang) || findItem(s.inventory, 'potion', true, lang);
  let amount = a.amount;
  let detail = '';
  if (amount === undefined) { const r = rollExpr(a.expr || '2d4+2', { rng: ctx.rng, now: ctx.now, lang }); amount = r.total; detail = ` (${r.detail})`; }
  amount = num(ctx, amount, 'nombre de PV', 'number of Hit Points');
  const lab = itemLabel(it, lang);
  const u = H.itemUse(s, { id: it.id, n: 1, reason: t('bue', 'drunk') }, ctx);
  const h = H.heal(s, { amount, reason: lab }, ctx);
  return { q: `${lab}${t(' : ', ': ')}+${amount} ${t('PV', 'HP')}`, d: h.d + detail, msgs: [...u.msgs, ...h.msgs], data: { amount } };
};

// ------------------------------------------------------------ combat, effets
H.combatStart = (s, a, ctx) => {
  const { t } = ctx;
  if (s.combat.active) fail(t(`Combat déjà en cours (round ${s.combat.round}).`, `Combat already in progress (round ${s.combat.round}).`), 'combat-active');
  const init = a.init === undefined || a.init === null || a.init === '' ? null : num(ctx, a.init, 'initiative', 'Initiative');
  s.combat = { ...DEF_COMBAT(), active: true, round: 1, start: now(ctx), stats: { hpStart: s.hp.current }, init, last: s.combat.last };
  return { q: t('Début du combat', 'Combat begins'), d: init !== null ? t(`initiative ${init}`, `Initiative ${init}`) : '', msgs: [] };
};
const closeTurn = (s) => {
  for (const [k, v] of Object.entries(s.combat.turn)) if (v) cstat(s, `flag:${k}`, 1);
  cstat(s, 'turns', 1);
};
H.combatRound = (s, a, ctx) => {
  const { t } = ctx;
  const c = s.combat;
  if (!c.active) fail(t('Aucun combat en cours.', 'No combat in progress.'), 'no-combat');
  closeTurn(s);
  c.round += 1; c.turn = {};
  const ended = [];
  s.effects = s.effects.filter((ef) => {
    if (!ef.rounds) return true;
    ef.rounds -= 1;
    if (ef.rounds <= 0) { ended.push(ef.name); return false; }
    return true;
  });
  const msgs = ended.length ? [M('warn', t(`Fin d’effet : ${ended.join(', ')}.`, `Effect ended: ${ended.join(', ')}.`), 'effect-ended')] : [];
  return { q: `Round ${c.round}`, d: ended.length ? t(`fin : ${ended.join(', ')}`, `ended: ${ended.join(', ')}`) : '', msgs };
};
H.combatFlag = (s, a, ctx) => {
  const { t } = ctx;
  if (!s.combat.active) fail(t('Aucun combat en cours.', 'No combat in progress.'), 'no-combat');
  const k = str(a.key ?? a.k) || fail(t('Quel indicateur ?', 'Which flag?'), 'flag-missing');
  s.combat.turn[k] = a.on === undefined ? !s.combat.turn[k] : !!a.on;
  return { q: '', d: '', msgs: [], undoable: false };
};
H.shoot = (s, a, ctx) => {
  const { t, lang } = ctx;
  const n = a.n === undefined ? 1 : num(ctx, a.n, 'nombre de projectiles', 'number of shots');
  let it = null;
  const key = norm(a.ammo || '');
  const names = AMMO[key] || (key ? [key] : null);
  if (names) for (const q of names) { it = findItem(s.inventory, q, false, lang); if (it) break; }
  else {
    const ammo = s.inventory.filter((x) => x.cat === 'ammo' && x.qty > 0);
    it = ammo.length === 1 ? ammo[0] : findItem(s.inventory, 'fleches', false, lang) || findItem(s.inventory, 'arrows', false, lang);
  }
  if (!it) fail(t('Aucune munition correspondante dans l’inventaire.', 'No matching ammunition in the inventory.'), 'no-ammo');
  const r = H.itemUse(s, { id: it.id, n }, ctx);
  if (s.combat.active) s.combat.shots[it.id] = (s.combat.shots[it.id] || 0) + n;
  return { ...r, q: t(`${n} × ${itemName(it)} tiré(s)`, `${n} × ${itemName(it, 'en')} shot`) };
};
H.combatEnd = (s, a, ctx) => {
  const { t } = ctx;
  const c = s.combat;
  if (!c.active) fail(t('Aucun combat en cours.', 'No combat in progress.'), 'no-combat');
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
  const msgs = recovered ? [M('info', t(`${recovered} munition(s) récupérée(s) (la moitié des ${shots} tirées).`, `${recovered} piece(s) of ammunition recovered (half of the ${shots} shot).`), 'ammo-recovered', { recovered, shots })] : [];
  return {
    q: t('Fin du combat', 'Combat ends'),
    d: t(`${summary.rounds} round(s), −${summary.taken} PV`, `${summary.rounds} round(s), −${summary.taken} HP`)
      + (shots ? t(`, ${shots} tir(s), ${recovered} récupéré(s)`, `, ${shots} shot(s), ${recovered} recovered`) : ''),
    msgs, data: { summary },
  };
};
H.effectAdd = (s, a, ctx) => {
  const { t } = ctx;
  const name = str(a.name ?? a.nom);
  if (!name) fail(t('Nom de l’effet manquant.', 'The effect needs a name.'), 'effect-name');
  const r = a.rounds === '' || a.rounds === undefined || a.rounds === null ? 0 : num(ctx, a.rounds, 'durée', 'duration');
  const ef = { id: str(a.id) || uid('e'), name, rounds: r, note: str(a.note) };
  s.effects.push(ef);
  return { q: t(`Effet : ${name}`, `Effect: ${name}`), d: r ? `${r} round(s)` : t('sans durée', 'no duration'), msgs: [], data: { id: ef.id } };
};
H.effectRemove = (s, a, ctx) => {
  const { t } = ctx;
  const ef = s.effects.find((x) => x.id === a.id) || fail(t('Effet introuvable.', 'Effect not found.'), 'effect-not-found');
  s.effects = s.effects.filter((x) => x !== ef);
  return { q: t(`Fin d’effet : ${ef.name}`, `Effect ended: ${ef.name}`), d: '', msgs: [] };
};

// ------------------------------------------------------------ session, niveau, champs
H.sessionStart = (s, a, ctx) => {
  const { t } = ctx;
  const nb = a.number ?? a.n;
  if (nb === undefined || nb === null || nb === '') fail(t('Numéro de session manquant.', 'Session number missing.'), 'session-number');
  s.session = { number: String(nb), date: a.date || today(), active: true, id: a.id || null };
  return { q: t(`Début de session ${nb}`, `Session ${nb} begins`), d: s.session.date, msgs: [] };
};
H.sessionEnd = (s, a, ctx) => {
  const { t } = ctx;
  if (!s.session.active) fail(t('Aucune session en cours.', 'No session in progress.'), 'no-session');
  s.session.active = false;
  return { q: t(`Fin de session ${s.session.number}`, `Session ${s.session.number} ends`), d: '', msgs: [] };
};

/**
 * Montée de niveau. a : { classId (défaut : 1re classe ; nouvelle classe = multiclassage), subclass,
 *   hp: 'fixed' | 'roll' | nombre (PV gagnés), roll (résultat du dé), hpMax (PV max imposés), level (contrôle) }.
 */
H.levelUp = (s, a, ctx) => {
  const { t } = ctx;
  const before = s.level;
  if (before >= 20) fail(t('Niveau 20 atteint.', 'Already level 20.'), 'max-level');
  if (a.level !== undefined && num(ctx, a.level, 'niveau', 'level') !== before + 1) fail(t(`On monte d’un niveau à la fois : ${before} → ${before + 1}.`, `One level at a time: ${before} → ${before + 1}.`), 'level-step');
  const md = mods(s), msgs = [];
  let gain;
  let note = '';
  if (!s.classes.length) {
    // Suivi léger : pas de classe, PV à indiquer.
    if (a.classId) fail(t('Fiche sans classe : renseigne d’abord ses classes (setField classes).', 'This sheet has no class: set its classes first (setField classes).'), 'no-class');
    if (a.hpMax === undefined && typeof a.hp !== 'number') fail(t('Suivi léger : indique les PV gagnés (hp) ou le nouveau maximum (hpMax).', 'Light tracking: give the HP gained (hp) or the new maximum (hpMax).'), 'hp-needed');
    s.level = before + 1;
    gain = a.hpMax !== undefined ? num(ctx, a.hpMax, 'PV max', 'Hit Point maximum') - s.hp.max : num(ctx, a.hp, 'PV', 'Hit Points');
  } else {
    const c = getClass(a.classId || s.classes[0].id) || fail(t(`Classe inconnue : « ${a.classId} ».`, `Unknown class: "${a.classId}".`), 'unknown-class');
    const cName = t(c.fr, c.en);
    let e = s.classes.find((x) => x.id === c.id);
    if (!e) {
      // Multiclassage : 13 dans la caractéristique principale des deux classes (règle 2024), signalé seulement.
      const ok = (k) => (k.id === 'fighter' ? k.primary.some((ab) => s.abilities[ab] >= 13) : k.primary.every((ab) => s.abilities[ab] >= 13));
      const low = [...new Set([...s.classes.map((x) => getClass(x.id)).filter(Boolean), c].filter((k) => !ok(k)).map((k) => t(k.fr, k.en)))];
      if (low.length) msgs.push(M('warn', t(`Multiclassage : il faut normalement 13 ou plus dans la caractéristique principale (${low.join(', ')}). Vois avec le MJ.`,
        `Multiclassing: you normally need 13 or more in the primary ability (${low.join(', ')}). Check with the GM.`), 'multiclass-prereq'));
      e = { id: c.id, level: 0, subclass: '' };
      s.classes.push(e);
      msgs.push(M('info', t(`Multiclassage en ${cName} : pas de nouvelles maîtrises de sauvegarde.`, `Multiclassing into ${cName}: no new saving throw proficiencies.`), 'multiclass'));
    }
    e.level += 1;
    if (a.subclass) e.subclass = subclassId(c.id, a.subclass);
    const faces = c.hd;
    const method = a.hpMax !== undefined ? 'max' : typeof a.hp === 'number' ? 'n' : a.hp || (a.roll !== undefined ? 'roll' : s.hpMethod);
    if (method === 'max') gain = num(ctx, a.hpMax, 'PV max', 'Hit Point maximum') - s.hp.max;
    else if (method === 'n') gain = num(ctx, a.hp, 'PV', 'Hit Points');
    else if (method === 'roll') {
      const r = a.roll === undefined ? (ctx.rng || rand)(faces) : num(ctx, a.roll, 'résultat de dé', 'die result');
      if (r < 1 || r > faces) fail(t(`Le d${faces} donne un résultat entre 1 et ${faces}.`, `A d${faces} rolls between 1 and ${faces}.`), 'hit-die-range');
      gain = Math.max(1, r + md.con) + extraHp(s, 1);
      note = ` (d${faces}${t(' : ', ': ')}${r})`;
    } else gain = fixedHp(c.id, md.con) + extraHp(s, 1);
    if (method !== 'max' && method !== 'n' && c.id === 'sorcerer' && e.subclass === 'draconic-sorcery' && e.level >= 3) gain += e.level === 3 ? 3 : 1; // Résistance draconique
    if (e.level === 3 && !e.subclass) msgs.push(M('info', t(`Niveau 3 de ${cName} : choisis une sous-classe.`, `${cName} level 3: choose a subclass.`), 'choose-subclass'));
    if (c.asi.includes(e.level)) msgs.push(M('info', t('Amélioration de caractéristique ou don.', 'Ability Score Improvement or another feat.'), 'asi'));
    if (e.level === 19) msgs.push(M('info', t('Faveur épique (don).', 'Epic Boon (feat).'), 'epic-boon'));
  }
  const newMax = s.hp.max + gain;
  if (newMax < 1) fail(t('PV max invalide.', 'Invalid Hit Point maximum.'), 'invalid-number');
  s.hp.max = newMax;
  s.hp.current = clamp(s.hp.current + Math.max(0, gain), 0, newMax);
  sync(s);
  const d2 = derive(s);
  // termes de jeu « anglais (français) » en français, comme le reste de l'appli
  const extras = Object.values(d2.classStats).map((st) => (st.sneakAttack ? `${t('Sneak Attack (Attaque sournoise)', 'Sneak Attack')} ${st.sneakAttack}`
    : st.rageDamage ? `${t('Rage Damage (dégâts de Rage)', 'Rage Damage')} +${st.rageDamage}` : st.martialArts ? `${t('Martial Arts (Arts martiaux)', 'Martial Arts')} ${st.martialArts}` : '')).filter(Boolean);
  const slots = d2.slots.map((x) => x.max).join('/');
  return {
    q: t(`Niveau ${before} → ${s.level}`, `Level ${before} → ${s.level}`),
    d: t(`PV max ${newMax} (${sign(gain)}${note}) · bonus de maîtrise +${d2.pb}`, `HP maximum ${newMax} (${sign(gain)}${note}) · Proficiency Bonus +${d2.pb}`)
      + (extras.length ? ` · ${extras.join(' · ')}` : '') + (slots ? t(` · emplacements ${slots}`, ` · spell slots ${slots}`) : ''),
    msgs, data: { gain },
  };
};

/** Modifie un champ de la fiche (liste blanche, valeurs validées). a : { path, value }. */
const FIELD_STR = ['name', 'player', 'background', 'alignment', 'notes', 'vision', 'size'];
H.setField = (s, a, ctx) => {
  const { t } = ctx;
  const path = str(a.path ?? a.field);
  const v = a.value;
  let m;
  if (FIELD_STR.includes(path)) {
    if (path === 'name' && !str(v)) fail(t('Le nom ne peut pas être vide.', "The name can't be empty."), 'name-empty');
    s[path] = str(v);
  } else if (path === 'species') s.species = getSpecies(v)?.id || slug(v);
  else if (['speed', 'acBonus', 'initBonus', 'shield'].includes(path)) s[path] = clamp(v === true ? 2 : num(ctx, v, 'nombre', 'number'), path === 'speed' || path === 'shield' ? 0 : -20, 200);
  else if (path === 'ac') {
    if (v === null || v === 'auto' || v === '') s.acMode = 'auto';
    else { s.ac = clamp(num(ctx, v, 'CA', 'AC'), 0, 50); s.acMode = 'manual'; }
  } else if (path === 'armor') s.armor = normArmor(v);
  else if ((m = /^abilities\.(str|dex|con|int|wis|cha)$/.exec(path))) s.abilities[m[1]] = clamp(num(ctx, v, 'valeur de caractéristique', 'ability score'), 1, 30);
  else if (path === 'abilities') { for (const ab of ABILITY_IDS) if (v && v[ab] !== undefined) s.abilities[ab] = clamp(num(ctx, v[ab], 'valeur', 'value'), 1, 30); }
  else if ((m = /^skills\.([a-z]+)$/.exec(path))) {
    if (!SKILLS.some((x) => x.id === m[1])) fail(t(`Compétence inconnue : ${m[1]}.`, `Unknown skill: ${m[1]}.`), 'unknown-skill');
    s.skills[m[1]] = clamp(v === true ? 1 : num(ctx, v, 'niveau de maîtrise', 'proficiency level'), 0, 2);
  } else if (path === 'saveProfs') s.saveProfs = v === null ? null : (Array.isArray(v) ? v : []).filter((x) => ABILITY_IDS.includes(x));
  else if (['feats', 'languages', 'tools', 'weapons'].includes(path)) {
    if (!Array.isArray(v)) fail(t(`${path} : liste attendue.`, `${path}: a list is expected.`), 'invalid-value');
    s[path] = path === 'feats' ? v.map(slug).filter(Boolean) : clone(v);
  } else if (path === 'masteries' || path === 'speeds') {
    if (!v || typeof v !== 'object') fail(t(`${path} : objet attendu.`, `${path}: an object is expected.`), 'invalid-value');
    s[path] = clone(v);
  } else if (path === 'classes') {
    const list = (Array.isArray(v) ? v : []).map(normClassEntry).filter(Boolean);
    if (list.reduce((tot, e) => tot + e.level, 0) > 20) fail(t('Niveau total maximal : 20.', 'Maximum total level: 20.'), 'max-level');
    s.classes = list;
  } else if ((m = /^classes\.([a-z-]+)\.subclass$/.exec(path))) {
    const e = s.classes.find((x) => x.id === m[1]) || fail(t(`Classe absente de la fiche : ${m[1]}.`, `Class not on this sheet: ${m[1]}.`), 'unknown-class');
    e.subclass = subclassId(e.id, v);
  } else if (path === 'hp.max') {
    s.hp.max = Math.max(1, num(ctx, v, 'PV max', 'Hit Point maximum'));
    s.hp.current = Math.min(s.hp.current, s.hp.max);
  } else if (path === 'hpMethod') s.hpMethod = v === 'roll' ? 'roll' : 'fixed';
  else if (path === 'level') {
    if (s.classes.length) fail(t('Le niveau découle des classes : utilise levelUp.', 'The level comes from the classes: use levelUp.'), 'level-from-classes');
    s.level = clamp(num(ctx, v, 'niveau', 'level'), 1, 20);
  } else fail(t(`Champ non modifiable : « ${path} ».`, `This field can't be edited: "${path}".`), 'field-forbidden');
  const shown = v !== null && typeof v === 'object' ? '…' : String(v);
  return { q: t(`Fiche : ${path} = `, `Sheet: ${path} = `) + (shown.length > 40 ? shown.slice(0, 40) + '…' : shown), d: '', msgs: [] };
};

// ------------------------------------------------------------ actions des modules sorts et progression (spells.js, progression.js)
// Chaque module décrit ses actions { name, fr, en, args, run(s, a, ctx, api) } ; elles passent par apply() comme les autres.
const EXT_ACTIONS = [...SPELL_ACTIONS, ...PROGRESSION_ACTIONS];
const EXT_API = Object.freeze({ H, M, num, derive, sync, log: combatLog, speciesSpells });
for (const x of EXT_ACTIONS) H[x.name] = (s, a, ctx) => x.run(s, a, ctx, EXT_API);

// ------------------------------------------------------------ API
/** Actions acceptées par apply(), avec une courte description FR/EN et les arguments (noms techniques anglais, neutres). */
export const ACTIONS = Object.freeze([
  ['damage', 'Dégâts (PV temporaires d’abord, 0 PV, dégâts massifs, concentration)', 'Damage (Temporary HP first, 0 HP, massive damage, Concentration)', 'amount, type?, crit?, reason?, resist?, vuln?'],
  ['heal', 'Soins (depuis 0 PV : réveil, À terre)', 'Healing (from 0 HP: wake up Prone)', 'amount, reason?'],
  ['setHp', 'Fixer les PV actuels', 'Set current Hit Points', 'value'],
  ['tempHp', 'PV temporaires (on garde le plus haut, 0 efface)', 'Temporary Hit Points (keep the higher, 0 clears)', 'amount, mode?: max|replace'],
  ['deathSave', 'Jet contre la mort', 'Death Saving Throw', 'result: success|failure|nat1|nat20|stable|reset | roll: 1-20'],
  ['revive', 'Retour à la vie', 'Return to life', 'hp?'],
  ['spendHitDice', 'Dépenser des dés de vie', 'Spend Hit Point Dice', 'rolls?: number[] | {die, value}[], die?, count?'],
  ['shortRest', 'Repos court', 'Short Rest', 'rolls?, die?, count?'],
  ['longRest', 'Repos long', 'Long Rest', 'ration?'],
  ['useSlot', 'Dépenser un emplacement de sort', 'Expend a spell slot', 'level, pact?'],
  ['recoverSlot', 'Récupérer un emplacement de sort', 'Regain a spell slot', 'level, pact?, n?'],
  ['arcaneRecovery', 'Restauration magique / Ressourcement', 'Arcane Recovery / Natural Recovery', 'slots: {level: count}, feature?: arcane-recovery|natural-recovery'],
  ['magicalCunning', 'Rouerie magique (occultiste)', 'Magical Cunning (Warlock)', ''],
  ['fontOfMagic', 'Réserve arcanique (ensorceleur)', 'Font of Magic (Sorcerer)', 'mode: slotToPoints|pointsToSlot, level'],
  ['concentration', 'Concentration sur un sort (ou fin)', 'Concentrate on a spell (or stop)', 'spell?, on?'],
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
  ['drinkPotion', 'Boire une potion de soins', 'Drink a Potion of Healing', 'query?, amount?, expr?'],
  ['shoot', 'Tirer des munitions', 'Shoot ammunition', 'n?, ammo?'],
  ['combatStart', 'Début du combat', 'Start combat', 'init?'],
  ['combatRound', 'Round suivant', 'Next round', ''],
  ['combatFlag', 'Indicateur du tour', 'Turn flag', 'key, on?'],
  ['combatEnd', 'Fin du combat', 'End combat', 'recover?'],
  ['effectAdd', 'Ajouter un effet', 'Add an effect', 'name, rounds?, note?'],
  ['effectRemove', 'Retirer un effet', 'Remove an effect', 'id'],
  ['sessionStart', 'Début de session', 'Start a session', 'number, date?'],
  ['sessionEnd', 'Fin de session', 'End the session', ''],
  ['levelUp', 'Monter de niveau (PV fixes ou dé)', 'Level up (fixed or rolled HP)', 'classId?, subclass?, hp?: fixed|roll|number, roll?, hpMax?, level?'],
  ['setField', 'Modifier un champ de la fiche', 'Edit a sheet field', 'path, value'],
  ...EXT_ACTIONS.map((x) => [x.name, x.fr, x.en, x.args]),
].map(([name, fr, en, args]) => Object.freeze({ name, fr, en, args })));
const ACTION_SET = new Set(ACTIONS.map((x) => x.name));
const ACTION_BY_NAME = Object.fromEntries(ACTIONS.map((x) => [x.name, x]));
/** Vrai si `name` est une action de apply(). */
export const isAction = (name) => ACTION_SET.has(name);
/** Arguments d'une action (notation technique neutre, identique dans les deux langues) ; '' si inconnue. */
export const actionArgs = (name, lang = 'fr') => (ACTION_BY_NAME[name] ? ACTION_BY_NAME[name].args : '');
/** Libellé court d'une action dans une langue ('fr' par défaut) ; le nom technique si inconnue. */
export const actionLabel = (name, lang = 'fr') => (ACTION_BY_NAME[name] ? ACTION_BY_NAME[name][L(lang)] : String(name ?? ''));

/**
 * Applique une action à une fiche sans la modifier. opts : { lang: 'fr' | 'en', now (ISO), rng (fn(n) → 1..n) }.
 * Renvoie { sheet, q, d, msgs: [{t: 'info'|'warn'|'danger', m, code?, params?}], undoable, data? }.
 * Lève RuleError (message dans la langue demandée, `code` identique dans les deux langues).
 */
export function apply(sheet, action, args = {}, opts = {}) {
  const lang = L(opts?.lang);
  const ctx = { ...(opts || {}), lang, t: tr(lang) };
  const h = ACTION_SET.has(action) ? H[action] : null;
  if (!h) throw new RuleError(ctx.t(`Action inconnue : « ${action} ».`, `Unknown action: "${action}".`), 'unknown-action');
  const s = normalize(clone(sheet || {}));
  sync(s);
  const r = h(s, args || {}, ctx);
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

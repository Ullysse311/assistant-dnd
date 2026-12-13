/* Fiche de personnage générique (règles SRD 5.2.1) : modèle, valeurs dérivées et actions pures.
   - newSheet(opts) : fiche complète ou suivi léger (juste PV et CA) ;
   - derive(sheet) : bonus de maîtrise, sauvegardes, compétences, CA, sorts, emplacements, ressources… (libellés en et fr) ;
   - apply(sheet, action, args, { lang }) → { sheet, q, d, msgs, undoable, data? } : la fiche d'entrée n'est jamais modifiée
     (une seule copie par action) ; une saisie invalide lève RuleError.
   Textes : français par défaut (termes anglais + français entre parenthèses), anglais natif si lang === 'en'.
   La langue passe par le contexte de l'action (ctx.t), jamais par un état global ; chaque message porte un `code`. */
import { RuleError, fail, norm, uid, clone, clamp, sign, mod as abilityMod, today, toInt, rand } from './util.js';
import { roll as rollExpr } from './dice.js';
// 2.0 (chantier B1) : bonus sourcés, objets v2, effets sur les jets, attaques, aptitudes en un geste, XP
import { normBonuses, collect as collectBonuses, bonusAction, declaredResistances, explain as explainParts, bonusFactor } from './bonuses.js';
import { normItemV2, updateItemV2, itemActions, acInfo, longRestCharges, potionExpr, srdProfile, srdArmor, worn as wornGear } from './items.js';
import { rollMods, modsContext, speedInfo, initiativeInfo, incapacitated as isIncap, hasEffect, d20Test } from './effects.js';
import { buildAttacks } from './attacks.js';
import { featureAction, featureList, initiativeOffers, initiativeRules } from './features.js';
import { normXpLog, xpInfo, xpAction } from './xp.js';
import {
  getClass, getSpecies, subclassId, profBonus, spellSlots, spellAbility, casterType, registerClassic,
  characterResources, classStats, fixedHp, findResourceDefs, getSubclass,
} from './classes.js';
import { registerMaison } from './maison.js'; // 4.0 (atelier-import) : sous-classes maison (instantané de la fiche)
import { ABILITIES, ABILITY_IDS, SKILLS, conditionInfo, findCondition, findDamageType, COINS, ITEM_CATEGORIES, coinId } from '../i18n-terms.js';
import { SPELL_ACTIONS } from './spells.js';
import { TOOLS, toolEntry } from './tools.js';
import { PROGRESSION_ACTIONS } from './progression.js';
import { speciesSpells, speciesResistance } from './species.js';
import { cleanRolls, validFormula, ROLL_LIMITS, ROLL_KINDS } from '../savedrolls.js';
import { normalizeCreatures } from '../creatures.js';
import { CREATURE_ACTIONS } from './creatures.js';
import { CHRONICLE_ACTIONS } from './chronicle.js'; // 2.8 (J7) : chronique du personnage
import { REACTION_ACTIONS } from './reactions.js'; // 3.0 (JO3) : réactions proposées hors tour
import { moteurIncremental } from './incremental.js'; // 2.13 (BK10) : calcul incrémental de derive()
import { isClassicRuleset, isClassicId, classicSheetInfo, MULTICLASS_REFUSED } from './classic.js'; // 2.10 (T4) : fiches des versions de 2014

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
/** Message d'action ; offer = proposition { action, args } que l'interface présente comme un bouton (jamais appliquée seule). */
const M = (t, m, code, params, offer) => ({ t, m, ...(code ? { code } : {}), ...(params ? { params } : {}), ...(offer ? { offer } : {}) });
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
function normClassEntry(e, rules) {
  if (!e) return null;
  const raw = typeof e === 'string' ? e : e.id;
  // 2.10 (T4) : une classe qualifiée (« srd51/wizard ») n'est reconnue que si l'instantané de la fiche la porte
  const c = isClassicId(raw) && !rules?.classes?.[raw] ? null : getClass(raw);
  const id = c ? c.id : slug(raw);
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
  return normItemV2(o, it); // objets v2 : description, poids, rareté, harmonisation, équipé, charges, arme, armure, entryId
}
const DEF_COMBAT = () => ({ active: false, round: 0, turn: {}, shots: {}, start: null, log: [], stats: {}, init: null });

/** Complète une fiche (modifiée sur place : n'appeler que sur une copie) avec toutes les valeurs par défaut. */
function normalize(s, defaultName = 'Sans nom') {
  s.v = 1;
  s.name = str(s.name) || defaultName;
  for (const k of ['player', 'background', 'alignment', 'notes', 'vision']) s[k] = str(s[k]);
  // 2.10 (T4) : version de règles d'une fiche classique et instantané de ses définitions (classic.js), inscrit avant tout calcul
  const rules = s.rules && typeof s.rules === 'object' && isClassicRuleset(s.rules.ruleset) && Object.keys(s.rules.classes || {}).length && registerClassic(s.rules) ? s.rules : null;
  if (rules) s.ruleset = rules.ruleset; else { delete s.rules; if (s.ruleset !== undefined) s.ruleset = 'srd52'; }
  // 4.0 (atelier-import) : sous-classes maison de la campagne (instantané posé par le serveur), inscrites avant tout calcul
  const maison = rules ? null : registerMaison(s.maison);
  if (maison) s.maison = maison; else { if (rules) registerMaison(null); delete s.maison; }
  const sp = isClassicId(s.species) && rules?.species?.id !== s.species ? null : getSpecies(s.species);
  s.species = sp ? sp.id : slug(s.species);
  s.size = str(s.size) || sp?.size || 'Medium';
  s.classes = (Array.isArray(s.classes) ? s.classes : []).map((e) => normClassEntry(e, rules)).filter(Boolean);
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
  s.rolls = cleanRolls(s.rolls); // jets enregistrés (2.3, J6)
  if (s.creatures !== undefined) s.creatures = normalizeCreatures(s.creatures); // créatures du personnage (2.5, J3)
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
  // 2.0 : bonus sourcés, part des PV max venue des bonus, XP, formation aux armures déclarée
  s.bonuses = normBonuses(s.bonuses);
  s.hpMaxBonus = int(s.hpMaxBonus);
  s.xp = Math.max(0, int(s.xp));
  s.xpLog = normXpLog(s.xpLog);
  if (s.armorTraining !== undefined) s.armorTraining = (Array.isArray(s.armorTraining) ? s.armorTraining : []).filter((x) => ['light', 'medium', 'heavy', 'shield'].includes(x));
  if (s.lastDrop !== undefined && (!s.lastDrop || typeof s.lastDrop !== 'object')) delete s.lastDrop;
  // aptitudes « une fois par repos long » sans ressource de classe (Rage persistante, p. 30) : { id: true }
  if (s.featureUses !== undefined) s.featureUses = s.featureUses && typeof s.featureUses === 'object' ? Object.fromEntries(Object.entries(s.featureUses).filter(([, v]) => v === true)) : {};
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
    if (r.kind === 'stock') Object.assign(next[id], stockFields(r, mx)); // R8 : réserve (pain, flèches de rechange…)
  }
  s.resources = next;
  // bonus sourcés de PV max (R5) : la part qui en vient est suivie dans hpMaxBonus pour que hp.max reste le maximum effectif
  const hpB = collectBonuses(s, 'hpMax', { level: s.level }).total;
  if (hpB !== s.hpMaxBonus) {
    s.hp.max = Math.max(1, s.hp.max + hpB - s.hpMaxBonus);
    s.hp.current = clamp(s.hp.current, 0, s.hp.max);
    s.hpMaxBonus = hpB;
  }
  if (s.acMode === 'auto') s.ac = computeAc(s, md);
  return s;
}
/** Champs d'une réserve (R8) : la valeur peut dépasser le plafond, qui ne règle que la jauge ; humeurs saisies par le joueur. */
function stockFields(r, mx) {
  const o = { kind: 'stock', value: Math.max(0, int(r.value, mx - int(r.used))), recover: 'none' };
  if (str(r.icon)) o.icon = str(r.icon).slice(0, 8);
  if (r.moods && typeof r.moods === 'object') {
    const m = {};
    for (const k of ['zero', 'one', 'other']) if (str(r.moods[k])) m[k] = str(r.moods[k]).slice(0, 200);
    if (Object.keys(m).length) o.moods = m;
  }
  o.used = clamp(mx - o.value, 0, mx);
  return o;
}

/** CA calculée (voir items.js acInfo) : armure portée ou meilleure Défense sans armure, bouclier, bonus. */
const acDetail = (s, md) => acInfo(s, md, { classLevel: (id) => classLevel(s, id), hasFeat: (id) => hasFeat(s, id), bonuses: collectBonuses(s, 'ac', { legacy: false }) });
function computeAc(s, md) { return acDetail(s, md).value; }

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
/** PV supplémentaires par niveau gagné (Ténacité naine). Le don Tough n'est pas dans le SRD 5.2.1 (audit B1) : à déclarer
 *  comme bonus de PV max (perLevel) si la table l'utilise. */
const extraHp = (s, levels) => levels * (getSpecies(s.species)?.hpPerLevel || 0);
/**
 * Détail des PV maximum (QA joueur J-14) : la décomposition du SRD (« Hit Points » de chaque classe, p. 19 et pages de
 * classe : dé de vie maximal au niveau 1, puis valeur fixe par niveau, + modificateur de Constitution par niveau,
 * Dwarven Toughness, Draconic Resilience) quand elle donne bien le maximum de la fiche ; sinon (dés lancés, fiche importée
 * ou saisie à la main) une seule part « valeur saisie ». Les bonus sourcés de PV max (bonusParts) s'ajoutent.
 */
function hpMaxParts(s, md, bonusParts) {
  const entered = s.hp.max - s.hpMaxBonus;
  const typed = [{ en: 'Entered value (rolled or imported sheet)', fr: 'Valeur saisie (dés lancés ou fiche importée)', value: entered, kind: 'base' }, ...bonusParts];
  if (!s.classes.length || entered !== defaultMaxHp(s)) return typed;
  const parts = [];
  s.classes.forEach((e, i) => {
    const c = getClass(e.id);
    if (!c) return;
    const lv = Number(e.level) || 0;
    if (i === 0 && lv >= 1) parts.push({ en: `Level 1 ${c.en}: d${c.hd} maximum`, fr: `Niveau 1 ${c.fr} : d${c.hd} au maximum`, value: c.hd, ...(parts.length ? {} : { kind: 'base' }) });
    const more = i === 0 ? lv - 1 : lv;
    if (more > 0) parts.push({ en: `${more} × ${c.fixed} ${c.en}, fixed`, fr: `${more} × ${c.fixed} ${c.fr}, fixes`, value: more * c.fixed });
  });
  if (s.level) parts.push({ en: `${s.level} × Constitution ${sign(md.con)}`, fr: `${s.level} × Constitution ${sign(md.con)}`, value: s.level * md.con });
  const tough = extraHp(s, s.level);
  if (tough) parts.push({ en: 'Dwarven Toughness', fr: 'Ténacité naine', value: tough });
  const draco = s.classes.filter((e) => e.id === 'sorcerer' && e.subclass === 'draconic-sorcery' && e.level >= 3).reduce((t, e) => t + e.level, 0);
  if (draco) parts.push({ en: 'Draconic Resilience', fr: 'Résilience draconique', value: draco });
  // un minimum de 1 PV par niveau (Constitution très basse) casse la décomposition : on garde alors la valeur
  if (parts.reduce((t, p) => t + p.value, 0) !== entered) return typed;
  return [...parts, ...bonusParts];
}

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
  if (!givenMax) s.hp.max = defaultMaxHp(s) + s.hpMaxBonus;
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
/** Bonus de sauvegarde complet (maîtrise, Aura of Protection, bonus sourcés) : celui que derive() affiche. */
const saveBonus = (s, ab) => derive(s).saves[ab].bonus;
const ABILITY_NAMES = Object.fromEntries(ABILITIES.map((a) => [a.id, { en: a.en, fr: a.fr }]));

/** Valeurs dérivées d'une fiche (ne la modifie pas). Chaque élément nommé porte `en` et `fr` (voir label()).
 *  2.0 : détail des calculs (breakdown), bonus sourcés, effets des états et aptitudes sur les jets (adv, dis, autoFail),
 *  frappe à mains nues, Arts martiaux, options d'attaque, aptitudes en un geste, XP, équipement porté.
 *  2.13 (BK10) : calcul incrémental (incremental.js) : une fiche déjà calculée est reprise, et après un geste seules les
 *  étapes qui lisent un champ changé sont recalculées ; mêmes résultats exactement (deriveDirect = calcul complet). */
export function derive(sheet) { return MOTEUR_FICHE.calculer(sheet); }
/** Calcul complet de derive(), sans mémoire (référence du test d'équivalence et du banc) ; `{ geler: true }` (tests) : la
 *  fiche complétée est gelée pendant le calcul, pour prouver qu'aucune étape ne la modifie. */
export function deriveDirect(sheet, opts) { return MOTEUR_FICHE.direct(sheet, opts); }

/** Bases communes aux étapes : niveau de personnage, bonus de maîtrise, modificateurs. */
const bases = (s) => { const lvl = s.classes.length ? clamp(s.classes.reduce((t, e) => t + e.level, 0), 1, 20) : s.level; return { lvl, pb: profBonus(lvl), md: mods(s) }; };
const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'], CARRY = { Tiny: 7.5, Small: 15, Medium: 15, Large: 30, Huge: 60, Gargantuan: 120 };

/** Étapes de derive() : chacune ne lit que la fiche complétée (jamais une autre étape), et ne la modifie pas. */
const ETAPES_FICHE = [
  // sauvegardes, compétences, perceptions passives et jets contre la mort (effets sur les jets calculés une fois)
  { nom: 'jets', f(s) {
    const { pb, md } = bases(s);
    const profs = saveProfList(s);
    const incap = isIncap(s);
    const mcx = modsContext(s); // effets sur les jets : calculés une fois pour toute la fiche
    // Aura of Protection (paladin 6, p. 55) : + Cha (min +1) aux sauvegardes du paladin, sauf s'il est Incapable d'agir
    const aura = classLevel(s, 'paladin') >= 6 ? Math.max(1, md.cha) : 0;
    const allSaves = collectBonuses(s, 'saves');
    const saves = Object.fromEntries(ABILITY_IDS.map((a) => {
      const parts = [{ en: ABILITY_NAMES[a].en, fr: ABILITY_NAMES[a].fr, value: md[a] }];
      if (profs.has(a)) parts.push({ en: 'Proficiency', fr: 'Maîtrise', value: pb });
      if (aura && !incap) parts.push({ en: 'Aura of Protection', fr: 'Aura de protection', value: aura });
      parts.push(...allSaves.parts, ...collectBonuses(s, `save.${a}`).parts);
      const m = rollMods(s, { kind: 'save', ability: a }, mcx);
      return [a, { bonus: parts.reduce((t, p) => t + p.value, 0), prof: profs.has(a), ...ABILITY_NAMES[a], parts,
        ...(m.adv ? { adv: true } : {}), ...(m.dis ? { dis: true } : {}), ...(m.autoFail ? { autoFail: true } : {}), why: [...m.advWhy, ...m.disWhy, ...m.failWhy].map((w) => w.id) }];
    }));
    const joat = classLevel(s, 'bard') >= 2 ? Math.floor(pb / 2) : 0; // Touche-à-tout
    // Ordre divin « Thaumaturge » (clerc 1, p. 37) : tests d'Intelligence (Arcanes ou Religion) ; Ordre primitif « Mage »
    // (druide 1, p. 42) : Arcanes ou Nature ; bonus = modificateur de Sagesse (minimum +1), sans condition (audit 2.0, N2)
    const orders = (s.build && s.build.options) || {};
    const orderB = {};
    const orderPart = (en, fr) => ({ id: `order-${en.toLowerCase()}`, en, fr, value: Math.max(1, md.wis), source: 'class' });
    const addOrder = (k, part) => { (orderB[k] = orderB[k] || []).push(part); };
    if (classLevel(s, 'cleric') && orders['divine-order'] === 'thaumaturge') for (const k of ['arcana', 'religion']) addOrder(k, orderPart('Thaumaturge', 'Thaumaturge'));
    if (classLevel(s, 'druid') && orders['primal-order'] === 'magician') for (const k of ['arcana', 'nature']) addOrder(k, orderPart('Magician', 'Mage'));
    const skills = {};
    for (const sk of SKILLS) {
      const p = s.skills[sk.id] || 0;
      const extra = collectBonuses(s, `skill.${sk.id}`);
      const ob = orderB[sk.id] || [];
      const m = rollMods(s, { kind: 'check', ability: sk.ab, skill: sk.id, proficient: p > 0 }, mcx);
      skills[sk.id] = { bonus: md[sk.ab] + p * pb + (p ? 0 : joat) + extra.total + ob.reduce((t, x) => t + x.value, 0), prof: p, ab: sk.ab, en: sk.en, fr: sk.fr,
        ...(extra.parts.length || ob.length ? { bonusParts: [...extra.parts, ...ob] } : {}), ...(m.adv ? { adv: true } : {}), ...(m.dis ? { dis: true } : {}), ...(m.minD20 ? { minD20: m.minD20 } : {}) };
    }
    // Perception passive (p. 186) : 10 + bonus du test ; +5 avec avantage, −5 avec désavantage ; bonus « passive.<id> »
    const passive = {};
    for (const id of ['perception', 'insight', 'investigation']) {
      const k = skills[id];
      passive[id] = 10 + k.bonus + (k.adv ? 5 : k.dis ? -5 : 0) + collectBonuses(s, `passive.${id}`).total;
    }
    const deathB = [...allSaves.parts, ...(aura && !incap ? [{ en: 'Aura of Protection', fr: 'Aura de protection', value: aura }] : [])];
    const dm = rollMods(s, { kind: 'death' }, mcx);
    return { saves, skills, passive, aura, incap, deathB, dm };
  } },
  { nom: 'vitesse', f(s) { return speedInfo(s, { level: bases(s).lvl }); } },
  { nom: 'sorts', f(s) {
    void s.maison; // 4.0 : type de lanceur d'une sous-classe maison (lu par le moteur incrémental comme un champ de la fiche)
    const { pb, md } = bases(s);
    const innate = hasEffect(s, 'innate-sorcery') ? 1 : 0; // Innate Sorcery (p. 65) : DD des sorts d'ensorceleur +1
    const dcB = collectBonuses(s, 'spellDc'), saB = collectBonuses(s, 'spellAttack');
    const spellcasting = s.classes.filter((e) => spellAbility(e) && casterType(e)).map((e) => {
      const ab = spellAbility(e);
      const c = getClass(e.id);
      return { classId: e.id, en: c?.en || e.id, fr: c?.fr || e.id, ability: ab, dc: 8 + md[ab] + pb + dcB.total + (e.id === 'sorcerer' ? innate : 0), attack: md[ab] + pb + saB.total };
    });
    const sp = s.classes.length ? spellSlots(s.classes) : null;
    const slots = Object.entries(s.slots).map(([l, v]) => {
      const max = sp ? sp.slots[Number(l) - 1] || 0 : v.max;
      return { level: Number(l), max, extra: v.extra || 0, used: v.used, available: Math.max(0, max + (v.extra || 0) - v.used) };
    }).filter((x) => x.max + x.extra > 0).sort((a, b) => a.level - b.level);
    const ps = s.pactSlots;
    return { dcB, saB, spellcasting, casterLevel: sp ? sp.casterLevel : 0, slots, pact: { max: ps.max, used: ps.used, available: Math.max(0, ps.max - ps.used), level: ps.level } };
  } },
  { nom: 'classes', f(s) {
    const { pb, md } = bases(s);
    const classStatsOut = {};
    for (const e of s.classes) {
      const st = classStats(e.id, e.level);
      if (e.id === 'rogue') Object.assign(st, { sneakAttack: `${st.sneakAttack}d6`, sneakDice: st.sneakAttack, dc: 8 + md.dex + pb });
      if (e.id === 'monk') Object.assign(st, { martialArts: `d${st.martialArts}`, dc: 8 + md.wis + pb });
      if (e.id === 'bard') st.inspirationDie = `d${st.inspirationDie}`;
      if (e.id === 'cleric' && st.divineSparkDice) st.divineSpark = `${st.divineSparkDice}d8`;
      classStatsOut[e.id] = st;
    }
    return classStatsOut;
  } },
  { nom: 'attaques', f(s) { const { lvl, pb, md } = bases(s); return buildAttacks(s, { mods: md, pb, level: lvl }); } },
  { nom: 'defense', f(s) {
    const { pb, md } = bases(s);
    const ini = initiativeInfo(s, { mods: md, pb });
    const acD = acDetail(s, md);
    const acManual = s.acMode === 'manual';
    const acParts = acManual ? [{ en: 'AC (entered)', fr: 'CA saisie', value: s.ac, kind: 'base' }, ...collectBonuses(s, 'ac', { legacy: false }).parts] : acD.parts;
    const ac = acManual ? acParts.reduce((t, p) => t + p.value, 0) : acD.value;
    const resist = declaredResistances(s).map((x) => x.type);
    const { armor: wornArmor, shield: wornShield } = wornGear(s);
    return { ini, acD, acParts, ac, resist, wornArmor, wornShield };
  } },
  // le reste, en petites étapes : un geste courant (PV, argent, XP, aptitude utilisée) n'en recalcule qu'une
  { nom: 'pv', f(s) {
    const { lvl, md } = bases(s);
    const hpParts = [{ en: 'Hit Points', fr: 'Points de vie', value: s.hp.max - s.hpMaxBonus, kind: 'base' }, ...collectBonuses(s, 'hpMax', { level: lvl }).parts];
    return hpMaxParts(s, md, hpParts.slice(1));
  } },
  { nom: 'portage', f(s) {
    const species = getSpecies(s.species);
    const weight = (s.inventory || []).reduce((t, it) => t + (Number(it.weight) || 0) * (it.qty || 0), 0) + COIN_ORDER.reduce((t, c) => t + (s.money[c] || 0), 0) / 50;
    // capacité de port (p. 178) ; Powerful Build du Goliath (p. 86) : « count as one size larger » (audit 2.0, N19)
    let sizeKey = SIZES.find((z) => norm(str(s.size)).startsWith(z.toLowerCase())) || 'Medium';
    if (species?.id === 'goliath') sizeKey = SIZES[Math.min(SIZES.length - 1, SIZES.indexOf(sizeKey) + 1)];
    const mult = CARRY[sizeKey] || 15;
    return { weight: Math.round(weight * 100) / 100, capacity: abilityCapacity(s.abilities.str, mult), drag: abilityCapacity(s.abilities.str, mult * 2) };
  } },
  { nom: 'xp', f(s) { return xpInfo(s, bases(s).lvl); } },
  { nom: 'aptitudes', f(s) { return featureList(s); } },
  { nom: 'fiche', f(s) {
    void s.maison; // 4.0 : nom d'une sous-classe maison
    const { pb, md } = bases(s);
    return {
      species: getSpecies(s.species),
      classes: s.classes.map((e) => { const c = getClass(e.id); const sub = getSubclass(e.id, e.subclass); return { ...e, en: c?.en || e.id, fr: c?.fr || e.id, hd: c?.hd || 8, subclassEn: sub?.en || e.subclass, subclassFr: sub?.fr || sub?.en || e.subclass, ...(sub?.cls ? { homebrew: true } : {}) }; }),
      tools: s.tools.map((t) => { const ab = t.ability || t.ab || 'dex'; return { ...t, bonus: md[ab] + int(t.prof) * pb, en: t.nameEn || t.en || t.name || t.fr || '', fr: t.name || t.fr || t.nameEn || t.en || '' }; }),
      attunementMax: s.classes.some((e) => e.id === 'rogue' && e.subclass === 'thief' && e.level >= 13) ? 4 : 3,
      // 4.0.2 : valeur effective d'un bonus « par niveau » ou « × bonus de maîtrise » (affichée à côté de la valeur saisie)
      bonuses: [...(s.bonuses || []), ...legacyBonusList(s)].map((b) => ({ ...b, active: b.legacy || bonusIsActive(b, s), ...((b.perLevel || b.perPb) && typeof b.value === 'number' ? { effective: b.value * bonusFactor(b, s, { level: s.level }) } : {}) })),
      tough: hasFeat(s, 'tough'),
    };
  } },
];

/** Résultat de derive() à partir de la fiche complétée et des étapes (mêmes clés, même ordre qu'avant la 2.13). */
function assemblerFiche(s, r) {
  const { lvl, pb, md } = bases(s);
  const { saves, skills, passive, aura, incap, deathB, dm } = r.jets;
  const sp0 = r.vitesse, so = r.sorts, atk = r.attaques, de = r.defense, dv = r.fiche;
  const species = dv.species;
  const warnings = [...de.acD.warnings, ...atk.warnings];
  if (dv.tough) warnings.push({ code: 'tough-not-srd', en: 'Tough is not in the SRD 5.2.1: its Hit Points are not added automatically (declare an hpMax bonus if your table uses it).', fr: 'Tough (Robuste) n’est pas dans le SRD 5.2.1 : ses PV ne sont pas ajoutés automatiquement (déclare un bonus de PV max si ta table l’utilise).' });
  return {
    level: lvl, pb, mods: md, abilities: { ...s.abilities }, saves, skills,
    ruleset: s.ruleset || 'srd52', classic: classicSheetInfo(s), // 2.10 (T4) : version de règles de la fiche
    init: de.ini.bonus, initiative: de.ini,
    passive,
    ac: de.ac, acMode: s.acMode,
    speed: sp0.value, speeds: sp0.speeds, speedZero: sp0.zero,
    hp: { ...s.hp }, hpState: hpState(s), exhaustion: s.exhaustion, d20malus: s.rules ? 0 : 2 * s.exhaustion, // 2014 (T4) : effets par palier, sans −2 par niveau
    dead: isDead(s), dying: s.hp.current === 0 && !isDead(s) && !s.deathSaves.stable, stable: s.hp.current === 0 && s.deathSaves.stable,
    deathSave: { bonus: deathB.reduce((t, p) => t + p.value, 0), parts: deathB, ...(dm.adv ? { adv: true } : {}), ...(dm.dis ? { dis: true } : {}), nat20On: dm.advWhy.some((w) => w.id === 'survivor') ? 18 : 20 },
    spellcasting: so.spellcasting, spellDc: so.spellcasting[0]?.dc ?? null, spellAttack: so.spellcasting[0]?.attack ?? null,
    casterLevel: so.casterLevel, slots: so.slots,
    pact: so.pact,
    resources: Object.entries(s.resources).map(([id, r]) => ({ id, name: r.name, nameEn: r.nameEn, en: r.nameEn || r.name, fr: r.name || r.nameEn, max: r.max, used: r.used,
      value: r.kind === 'stock' ? r.value : r.max - r.used, recover: r.recover, pool: !!r.pool, auto: !!r.auto,
      ...(r.kind === 'stock' ? { kind: 'stock', ...(r.icon ? { icon: r.icon } : {}), ...(r.moods ? { moods: r.moods, mood: r.value <= 0 ? r.moods.zero || '' : r.value === 1 ? r.moods.one || '' : r.moods.other || '' } : {}) } : {}) })),
    hitDice: Object.entries(s.hitDice).map(([die, v]) => ({ die, max: v.max, used: v.used, available: v.max - v.used })),
    classes: dv.classes,
    // 4.0 (finitions-b) : espèce maison choisie à la création : son nom noté dans build.origin.speciesHb
    species: species ? { id: species.id, en: species.en, fr: species.fr } : (s.species ? (s.build?.origin?.speciesHb?.n ? { id: s.species, en: String(s.build.origin.speciesHb.n), fr: String(s.build.origin.speciesHb.fr || s.build.origin.speciesHb.n), hb: true } : { id: s.species, en: s.species, fr: s.species }) : null),
    classStats: r.classes, attacks: atk.attacks, unarmed: atk.unarmed, grapple: atk.grapple, attackOptions: atk.options, critOn: atk.critOn, attacksPerAction: atk.attacksPerAction,
    tools: dv.tools,
    attunementMax: dv.attunementMax,
    luck: !!species?.luck, concentration: s.concentration,
    conditions: s.conditions.map((c) => { const i = conditionInfo(c.id); return { ...c, en: i ? i.en : c.name, fr: i ? i.fr : c.name }; }),
    auraOfProtection: aura && !incap ? aura : 0,
    // 2.0
    bonuses: dv.bonuses,
    breakdown: { ac: de.acParts, speed: sp0.parts, init: de.ini.parts, hpMax: r.pv, saves: Object.fromEntries(ABILITY_IDS.map((a) => [a, saves[a].parts])),
      spellDc: so.dcB.parts, spellAttack: so.saB.parts },
    armor: { worn: de.wornArmor, shield: de.wornShield, trained: de.acD.trained },
    features: r.aptitudes, effects: s.effects, resistances: de.resist,
    xp: r.xp,
    carry: r.portage,
    warnings,
  };
}

/** Règles d'une fiche classique (2014) inscrites par normalize() : rejouées quand un résultat est repris tel quel. */
const reglesClassiques = (s) => (s.rules && typeof s.rules === 'object' && isClassicRuleset(s.rules.ruleset) && Object.keys(s.rules.classes || {}).length ? s.rules : null);
// 4.0 (atelier-import) : avec l'instantané des sous-classes maison, rejoué de même
const souvenirFiche = (s) => { const regles = reglesClassiques(s); return regles || s.maison ? { regles, maison: s.maison || null } : null; };
const MOTEUR_FICHE = moteurIncremental({
  // copie complétée : tolère les fiches anciennes ou partielles (`copie` : relue depuis la clé exacte, identique à clone)
  preparer: (sheet, copie) => sync(normalize(sheet ? copie ?? clone(sheet) : {})),
  etapes: ETAPES_FICHE,
  assembler: assemblerFiche,
  souvenir: souvenirFiche,
  apresReprise: (m) => { registerMaison(m?.maison || null); if (m?.regles) registerClassic(m.regles); },
});
const abilityCapacity = (str0, mult) => Math.round(str0 * mult * 10) / 10;
const legacyBonusList = (s) => [
  ...(s.acBonus && s.acMode !== 'manual' ? [{ id: 'legacy-acBonus', target: 'ac', value: s.acBonus, label: '', source: 'other', legacy: true }] : []),
  ...(s.initBonus ? [{ id: 'legacy-initBonus', target: 'init', value: s.initBonus, label: '', source: 'other', legacy: true }] : []),
];
function bonusIsActive(b, s) {
  if (!b.itemId) return true;
  const it = s.inventory.find((x) => x.id === b.itemId);
  return !!it && it.qty > 0 && (!b.requires?.equipped || !!it.equipped) && (!b.requires?.attuned || s.attuned.includes(it.id));
}
/**
 * Jet de d20 d'une fiche, avec dés physiques possibles (voir effects.js d20Test) : la fiche n'est pas modifiée.
 * spec : { kind: 'attack'|'check'|'save'|'death'|'init', ability?, skill?, tool?, attack?, adv?, dis?, surprised? } ;
 * opts : { given: [n] | [n1, n2], rng, lang }.
 */
export function test(sheet, spec, opts = {}) {
  const s = sync(normalize(clone(sheet || {})));
  return d20Test(s, derive(s), spec, opts);
}
/** Fiche complétée (valeurs par défaut, ressources et emplacements recalculés) : copie, l'entrée n'est pas modifiée. */
export const normalizeSheet = (sheet) => sync(normalize(clone(sheet || {})));
/** Détail lisible d'un calcul de derive().breakdown (« 30 (Orc) + 10 (Unarmored Movement) + 20 (accordé par le MJ) = 60 ft »). */
export const explain = explainParts;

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
/** Effets d'aptitude qui s'arrêtent avec l'état Incapable d'agir (Rage p. 29, Superior Defense p. 52, Wild Shape p. 42) ;
 *  la Rage persistante (barbare 15, p. 30) seulement avec l'état Inconscient (endsOn: 'unconscious'). Renvoie les effets retirés. */
function endIncapEffects(s, msgs, ctx, condId) {
  const ends = (e) => e.endsOnIncap || (e.endsOn === 'unconscious' && condId === 'unconscious');
  const gone = (s.effects || []).filter(ends);
  if (!gone.length) return [];
  s.effects = s.effects.filter((e) => !ends(e));
  msgs.push(M('warn', ctx.t(`Fin d’effet (Incapable d’agir) : ${gone.map((e) => e.name).join(', ')}.`, `Effect ended (Incapacitated): ${gone.map((e) => e.nameEn || e.name).join(', ')}.`), 'effect-ended'));
  return gone;
}
const BPS = ['bludgeoning', 'piercing', 'slashing'];
/**
 * Réductions avant la résistance (p. 17) : Slow Fall (moine 4, p. 51 : réaction, chute − 5 × niveau de moine) et
 * Deflect Attacks (moine 3, p. 51 : réaction, 1d10 + Dex + niveau de moine contre une attaque contondante, perforante ou
 * tranchante ; tout type dès Deflect Energy, niveau 13). Demandées par le joueur (a.slowFall, a.deflect) : « you can ».
 */
function reduceDamage(s, a, n, dtype, msgs, ctx) {
  const { t } = ctx;
  const monk = classLevel(s, 'monk');
  const reaction = () => { if (s.combat.active) { if (s.combat.turn.reaction) msgs.push(M('warn', t('Réaction déjà utilisée ce round.', 'Reaction already used this round.'), 'reaction-used')); s.combat.turn.reaction = true; } };
  // Incapacitated (p. 184) : « You can't take any action, Bonus Action, or Reaction » (audit 2.0, N6)
  if ((a.slowFall || a.deflect) && isIncapacitated(s)) fail(t('Réaction impossible en étant Incapable d’agir.', "You can't take a Reaction while Incapacitated."), 'incapacitated');
  if (a.slowFall) {
    if (monk < 4) fail(t('Slow Fall (Chute ralentie) : moine de niveau 4.', 'Slow Fall: level 4 Monk.'), 'no-feature');
    const r = 5 * monk;
    reaction();
    msgs.push(M('info', t(`Slow Fall (Chute ralentie) : dégâts de chute −${r}.`, `Slow Fall: falling damage −${r}.`), 'slow-fall', { reduction: r }));
    n = Math.max(0, n - r);
  }
  if (a.deflect) {
    if (monk < 3) fail(t('Deflect Attacks (Déviation d’assaut) : moine de niveau 3.', 'Deflect Attacks: level 3 Monk.'), 'no-feature');
    if (dtype && !BPS.includes(dtype.id) && monk < 13) fail(t('Deflect Attacks (Déviation d’assaut) : seulement contre des dégâts contondants, perforants ou tranchants (tout type au niveau 13).', 'Deflect Attacks: only against Bludgeoning, Piercing or Slashing damage (any type at level 13).'), 'deflect-type');
    const md = mods(s);
    const r = rollExpr(`1d10+${md.dex + monk}`, { rng: ctx.rng, lang: ctx.lang, kind: 'damage', ...(a.deflectRoll !== undefined ? { dice: [num(ctx, a.deflectRoll, 'résultat du d10', 'd10 result')] } : {}) });
    reaction();
    const before = n;
    n = Math.max(0, n - r.total);
    msgs.push(M('info', t(`Deflect Attacks (Déviation d’assaut) : −${r.total} (${r.detail}), dégâts ${before} → ${n}.`, `Deflect Attacks: −${r.total} (${r.detail}), damage ${before} → ${n}.`), 'deflect', { reduction: r.total }));
    const f = s.resources.focus;
    if (n === 0 && f && f.used < f.max) msgs.push(M('info', t('Dégâts réduits à 0 : renvoyer l’attaque pour 1 point de Credo ?', 'Damage reduced to 0: redirect the attack for 1 Focus Point?'), 'offer-deflect-redirect', null, { action: 'feature', args: { id: 'deflect-redirect' } }));
  }
  return n;
}
/** Résistance sans condition autre que le type : Petrified (tout, p. 186), Rage (B/P/S, p. 29), Superior Defense (tout sauf
 *  force, p. 52), résistance déclarée (bonus resist.<type>). Renvoie [fr, en, id] ou null. */
function resistanceFrom(s, dtype) {
  if (hasCond(s, 'petrified')) return ['Pétrifié', 'Petrified', 'petrified'];
  if (!dtype) return null;
  if (hasEffect(s, 'rage') && BPS.includes(dtype.id)) return ['Rage', 'Rage', 'rage'];
  if (hasEffect(s, 'superior-defense') && dtype.id !== 'force') return ['Défense supérieure', 'Superior Defense', 'superior-defense'];
  const dec = declaredResistances(s).find((x) => x.type === dtype.id);
  if (dec) { const it = dec.b.itemId ? s.inventory.find((x) => x.id === dec.b.itemId) : null; const lab = dec.b.label || (it ? it.name : 'bonus'); return [lab, dec.b.label || (it ? it.nameEn || it.name : 'bonus'), 'declared']; }
  return null;
}
/** Relentless Endurance appliquée (après une proposition acceptée) : 1 PV au lieu de 0, comme si on n'était pas tombé. */
function relentless(s, msgs, ctx) {
  const { t } = ctx;
  if (s.hp.current !== 0 || isDead(s)) fail(t('Relentless Endurance (Acharnement) : seulement quand tu tombes à 0 PV sans être tué.', 'Relentless Endurance: only when you drop to 0 HP without being killed outright.'), 'not-down');
  const drop = s.lastDrop || {};
  s.hp.current = 1;
  s.deathSaves = { success: 0, failure: 0, stable: false };
  delCond(s, 'unconscious');
  if (!drop.prone) delCond(s, 'prone');
  let d = t(`${s.name} reste à 1 PV`, `${s.name} stays at 1 HP`);
  // le personnage n'est jamais tombé Inconscient (p. 86) : les effets terminés par la chute reviennent (audit 2.0, N15)
  const back = (drop.effects || []).filter((e) => e && e.feature && !(s.effects || []).some((x) => x.feature === e.feature));
  if (back.length) {
    s.effects = [...(s.effects || []), ...back];
    d += t(` · de retour : ${back.map((e) => e.name).join(', ')}`, ` · ${back.map((e) => e.nameEn || e.name).join(', ')} restored`);
  }
  if (drop.concentration && !s.concentration) {
    s.concentration = drop.concentration;
    const dc = Math.min(30, Math.max(10, Math.floor((drop.damage || 0) / 2)));
    msgs.push(M('warn', t(`Concentration (${s.concentration.spell}) : jet de sauvegarde de Constitution DD ${dc} (${sign(saveBonus(s, 'con'))}).`, `Concentration (${s.concentration.spell}): Constitution saving throw, DC ${dc} (${sign(saveBonus(s, 'con'))}).`), 'concentration-save', { dc, spell: s.concentration.spell }));
  }
  delete s.lastDrop;
  return { d };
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
/** « restant » / « restants » (QA joueur J-22 : plus de « restant(s) »). */
const restants = (n) => (Math.abs(n) > 1 ? 'restants' : 'restant');
// une réserve (kind: 'stock') porte le nom choisi par le joueur : « Pain », jamais « Bread (Pain) » (QA joueur J-29)
const resName = (r, lang = 'fr') => (lang === 'en' ? r.nameEn || r.name : r.kind !== 'stock' && r.nameEn && r.name && r.nameEn !== r.name ? bi(r.nameEn, r.name) : r.name || r.nameEn);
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
  // propriété PROPRE seulement (audit 2.0, H-1) : « __proto__ », « constructor »… ne désignent jamais une ressource
  if (q && q !== '__proto__' && Object.hasOwn(s.resources, q) && s.resources[q]) return q;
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
  // Réductions d'abord, puis résistance, puis vulnérabilité (SRD 5.2.1 p. 17, « Order of Application »)
  n = reduceDamage(s, a, n, dtype, msgs, ctx);
  let resist = !!a.resist;
  if (!resist && dtype && sp?.damageResist?.includes(dtype.id)) {
    resist = true;
    msgs.push(M('info', t(`Résistance (${sp.fr}) aux dégâts de ${dtype.fr.toLowerCase()} : dégâts divisés par deux.`, `${sp.en} Resistance to ${dtype.en} damage: damage halved.`), 'species-resistance', { type: dtype.id }));
  }
  // Drakéide « Damage Resistance » (SRD 5.2.1 p. 84 : type de l'ascendance draconique) et Tieffelin « Fiendish Legacy »
  // (p. 86, table Fiendish Legacies : poison, nécrotique ou feu) : le type vient du choix d'origine (sheet.build.origin)
  if (!resist && dtype && speciesResistance(s.species, s.build?.origin || {}) === dtype.id) {
    resist = true;
    msgs.push(M('info', t(`Résistance (${sp.fr}) aux dégâts de ${dtype.fr.toLowerCase()} : dégâts divisés par deux.`, `${sp.en} Resistance to ${dtype.en} damage: damage halved.`), 'species-resistance', { type: dtype.id }));
  }
  if (!resist) {
    const why = resistanceFrom(s, dtype);
    if (why) { resist = true; msgs.push(M('info', t(`Résistance (${why[0]}) : dégâts divisés par deux.`, `Resistance (${why[1]}): damage halved.`), 'resistance', { from: why[2] })); }
  }
  if (resist) n = Math.floor(n / 2);
  if (a.vuln) n *= 2;
  const hp = s.hp;
  const before = hp.current, tempBefore = hp.temp;
  const abs = Math.min(hp.temp, n);
  hp.temp -= abs;
  const rest = n - abs;
  if (abs) msgs.push(M('info', t(`${abs} ${abs > 1 ? 'absorbés' : 'absorbé'} par les PV temporaires.`, `${abs} absorbed by Temporary Hit Points.`), 'temp-absorbed', { n: abs }));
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
        s.lastDrop = { at: now(ctx), damage: n, ...(s.concentration ? { concentration: { ...s.concentration } } : {}), prone: hasCond(s, 'prone') };
        addCond(s, 'unconscious');
        s.deathSaves = { success: 0, failure: 0, stable: false };
        msgs.push(M('danger', t(`${s.name} tombe à 0 PV : Unconscious (inconscient). À son tour : jet de sauvegarde contre la mort (d20, 10+ = succès).`,
          `${s.name} drops to 0 HP and is Unconscious. On their turn: Death Saving Throw (d20, 10+ = success).`), 'down'));
        // Relentless Endurance (Orc, p. 86) : « you can drop to 1 Hit Point instead » → proposé, jamais imposé
        const re = s.resources['relentless-endurance'];
        if (re && re.used < re.max) msgs.push(M('info', t('Relentless Endurance (Acharnement) : rester à 1 PV au lieu de 0 ?', 'Relentless Endurance: drop to 1 Hit Point instead of 0?'), 'offer-relentless-endurance', null, { action: 'feature', args: { id: 'relentless-endurance' } }));
      }
    } else if (2 * hp.current <= hp.max && 2 * before > hp.max) {
      msgs.push(M('warn', t(`${s.name} est Bloodied (en péril) : il lui reste la moitié de ses PV ou moins.`, `${s.name} is Bloodied: at half their Hit Points or fewer.`), 'bloodied'));
    }
  }
  if (hp.current === 0 && before > 0) {
    const gone = endIncapEffects(s, msgs, ctx, 'unconscious');
    if (s.lastDrop && gone.length) s.lastDrop.effects = gone.map((e) => ({ ...e }));
  }
  if (s.concentration) {
    if (hp.current === 0) endConcentration(s, msgs, ctx, isDead(s) ? ['mort', 'dead'] : ['inconscient', 'unconscious']);
    else if (classLevel(s, 'ranger') >= 13 && /\bhunter ?s mark\b|\bmarque du chasseur\b/.test(norm(s.concentration.spell).replace(/-/g, ' '))) {
      // Relentless Hunter (rôdeur 13, p. 59) : « Taking damage can't break your Concentration on Hunter's Mark » (N18)
    } else {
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
  // QA joueur J-31 : pas de nom d'action interne dans le message ; la fiche propose « Annuler » et « Ramené à la vie »
  if (isDead(s)) fail(t(`${s.name} est mort : seul un retour à la vie (un sort, ou le MJ) y remédie. Une erreur de saisie ? Annule la dernière modification.`, `${s.name} is dead: only a return to life (a spell, or the GM) can bring them back. A typo? Undo the last change.`), 'dead');
  const hp = s.hp, msgs = [];
  const before = hp.current;
  if (before === 0) wake(s, msgs, ctx);
  delete s.lastDrop;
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
  let rollNote = '';
  if (!kind && (a.roll !== undefined || Array.isArray(a.given))) {
    // a.roll : d20 naturel (gardé, après avantage) ; a.given : [n] ou [n1, n2] lus sur la table. Le 1 et le 20 naturels
    // gardent leur règle (p. 18) ; sinon on compare à 10 le total : épuisement (p. 181), Aura of Protection (p. 55),
    // bonus aux sauvegardes déclarés ; Survivor du Champion (p. 49) : avantage, et 18-20 comptent comme 20.
    const dd = derive(s);
    let r;
    if (Array.isArray(a.given)) {
      const g = a.given.map((x) => num(ctx, x, 'résultat du d20', 'd20 result'));
      if (!g.length || g.some((x) => x < 1 || x > 20)) fail(t('Le d20 donne un résultat entre 1 et 20.', 'A d20 rolls between 1 and 20.'), 'd20-range');
      r = g.length > 1 && dd.deathSave.adv ? Math.max(g[0], g[1]) : g.length > 1 && dd.deathSave.dis ? Math.min(g[0], g[1]) : g[0];
    } else r = num(ctx, a.roll, 'résultat du d20', 'd20 result');
    if (r < 1 || r > 20) fail(t('Le d20 donne un résultat entre 1 et 20.', 'A d20 rolls between 1 and 20.'), 'd20-range');
    const total = r + dd.deathSave.bonus - dd.d20malus;
    kind = r === 1 ? 'nat1' : r >= dd.deathSave.nat20On ? 'nat20' : total >= 10 ? 'success' : 'failure';
    if (total !== r && kind !== 'nat1' && kind !== 'nat20') rollNote = ` (${r} ${total - r >= 0 ? '+' : '−'} ${Math.abs(total - r)} = ${total})`;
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
  const what = t({ success: 'succès', failure: 'échec', nat1: '1 naturel (2 échecs)' }[kind], { success: 'success', failure: 'failure', nat1: 'natural 1 (2 failures)' }[kind]) + rollNote;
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
  // glossaire « Dead » (p. 180) : « If the creature died with any Exhaustion levels, it returns with 1 fewer level. If the
  // creature had Attunement to one or more magic items, it is no longer attuned to them. » (audit 2.0, B5)
  const msgs = [M('info', t(`${s.name} revient à la vie avec ${n} PV.`, `${s.name} comes back to life with ${n} HP.`), 'revived')];
  const ex0 = s.exhaustion;
  if (ex0 > 0) s.exhaustion = ex0 - 1;
  if (s.attuned.length) {
    msgs.push(M('info', t(`Plus aucune harmonisation (${s.attuned.length} ${s.attuned.length > 1 ? 'objets' : 'objet'}).`, `No longer attuned to any item (${s.attuned.length}).`), 'attunement-lost', { n: s.attuned.length }));
    s.attuned = [];
  }
  delCond(s, 'unconscious');
  s.hp.current = n;
  const parts = [a.reason || '', ex0 > 0 ? t(`épuisement ${ex0} → ${s.exhaustion}`, `Exhaustion ${ex0} → ${s.exhaustion}`) : ''].filter(Boolean);
  return { q: t(`Retour à la vie (${n} PV)`, `Back to life (${n} HP)`), d: parts.join(' · '), msgs };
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
    if (c > avail(d)) fail(t(avail(d) > 1 ? `Seulement ${avail(d)} dés de vie ${d} disponibles.` : avail(d) === 1 ? `Seulement 1 dé de vie ${d} disponible.` : `Plus aucun dé de vie ${d} disponible.`, avail(d) === 1 ? `Only 1 ${d} Hit Point Die left.` : `Only ${avail(d)} ${d} Hit Point Dice left.`), 'hit-dice-left');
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
  // 2024 comme 2014 (« at least 1 hit point at the start of the rest ») : le message ne nomme la règle 2024 que sur une fiche 2024
  if (s.hp.current === 0) fail(s.rules ? t('Il faut au moins 1 PV pour bénéficier d’un repos long. Fais-toi stabiliser et soigner d’abord.', 'You need at least 1 HP to benefit from a Long Rest. Get stabilized and healed first.')
    : t('Règle 2024 : il faut au moins 1 PV pour bénéficier d’un repos long. Fais-toi stabiliser et soigner d’abord.', '2024 rules: you need at least 1 HP to benefit from a Long Rest. Get stabilized and healed first.'), 'need-1hp');
  const msgs = [], before = s.hp.current, ep = s.exhaustion;
  s.hp.current = s.hp.max; s.hp.temp = 0;
  // 2024 : tous les dés de vie ; 2014 (fiche d'une version classique, 2.10) : la moitié du total (1 au moins)
  if (s.rules) { const tot = Object.values(s.hitDice).reduce((t, v) => t + v.max, 0); let back = Math.max(1, Math.floor(tot / 2)); for (const v of Object.values(s.hitDice)) { const k = Math.min(v.used, back); v.used -= k; back -= k; } } else for (const v of Object.values(s.hitDice)) v.used = 0;
  s.deathSaves = { success: 0, failure: 0, stable: false };
  delCond(s, 'unconscious');
  if (ep) s.exhaustion = ep - 1;
  for (const v of Object.values(s.slots)) { v.used = 0; delete v.extra; }
  s.pactSlots.used = 0;
  for (const r of Object.values(s.resources)) if (r.recover !== 'none' && r.kind !== 'stock') r.used = 0;
  const charged = longRestCharges(s); // charges déclarées « au repos long » par le joueur
  if (s.featureUses) s.featureUses = {}; // aptitudes une fois par repos long (Rage persistante)
  s.effects = [];
  delete s.lastDrop;
  if (s.concentration) endConcentration(s, msgs, ctx, ['repos long', 'Long Rest']);
  if (s.combat.active) s.combat = { ...DEF_COMBAT(), last: s.combat.last };
  let extra = '';
  if (a.ration) {
    const r = findItem(s.inventory, 'rations', false, ctx.lang) || findItem(s.inventory, 'ration', false, ctx.lang);
    if (r && r.qty > 0) { r.qty -= 1; extra = t(` · ration mangée (reste ${r.qty})`, ` · ate a ration (${r.qty} left)`); } else msgs.push(M('warn', t('Plus de rations dans le sac !', 'Out of rations!'), 'no-rations'));
  }
  if (getSpecies(s.species)?.resourceful) {
    if (s.inspiration) msgs.push(M('info', t('Ingénieux : Inspiration héroïque déjà acquise, donne-la à un autre personnage ou elle est perdue.',
      'Resourceful: you already have Heroic Inspiration; give it to another character or it is lost.'), 'inspiration-already'));
    s.inspiration = true;
    extra += t(' · Inspiration héroïque (Ingénieux)', ' · Heroic Inspiration (Resourceful)');
  }
  if (charged.length) extra += t(` · charges : ${charged.map((x) => itemLabel(x)).join(', ')}`, ` · charges: ${charged.map((x) => itemLabel(x, 'en')).join(', ')}`);
  // SRD 5.2.1 : Paladin, Ranger et Rogue changent les types d'armes choisis ; Barbarian et Fighter, un seul choix ;
  // seules ces cinq classes ont Weapon Mastery (p. 29, 48, 54, 58, 62 ; audit B3)
  if ((s.weapons.length || Object.keys(s.masteries).length) && s.classes.some((c) => ['barbarian', 'fighter', 'paladin', 'ranger', 'rogue'].includes(c.id))) {
    const all = (s.classes || []).some((c) => ['paladin', 'ranger', 'rogue'].includes(c.id));
    msgs.push(M('info', all ? t('Tu peux changer les armes choisies pour Weapon Mastery (bottes d’arme).', 'You can change the kinds of weapons you chose for Weapon Mastery.')
      : t('Tu peux changer un de tes choix d’armes de Weapon Mastery (bottes d’arme).', 'You can change one of your Weapon Mastery weapon choices.'), 'weapon-mastery-swap'));
  }
  return {
    q: t('Long Rest (Repos long)', 'Long Rest'),
    d: (s.rules ? t(`PV ${before} → ${s.hp.max}, la moitié des dés de vie, emplacements et ressources`, `HP ${before} → ${s.hp.max}, half your Hit Dice, spell slots and resources`)
      : t(`PV ${before} → ${s.hp.max}, tous les dés de vie, emplacements et ressources`, `HP ${before} → ${s.hp.max}, all Hit Point Dice, spell slots and resources`))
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
    return { q: t(`Emplacement de pacte (niv. ${P.level})`, `Pact Magic slot (level ${P.level})`), d: t(`${P.max - P.used}/${P.max} ${restants(P.max - P.used)}`, `${P.max - P.used}/${P.max} left`), msgs: [] };
  }
  if (lvl === null) fail(t('Quel niveau d’emplacement ?', 'Which spell slot level?'), 'slot-level');
  if (lvl < 1 || lvl > 9) fail(t('Niveau d’emplacement entre 1 et 9.', 'Spell slot level must be between 1 and 9.'), 'slot-level');
  const sl = s.slots[lvl];
  if (!sl || !(sl.max + (sl.extra || 0))) fail(t(`Pas d’emplacement de niveau ${lvl} (${slotList(s, ctx)}).`, `No level ${lvl} spell slots (${slotList(s, ctx)}).`), 'no-slot');
  if (sl.used >= sl.max + (sl.extra || 0)) fail(t(`Plus d’emplacement de niveau ${lvl} (${slotList(s, ctx)}).`, `No level ${lvl} spell slots left (${slotList(s, ctx)}).`), 'no-slot-left');
  sl.used += 1;
  const left = sl.max + (sl.extra || 0) - sl.used;
  return {
    q: t(`Emplacement de niveau ${lvl}`, `Level ${lvl} spell slot`), d: t(`${left}/${sl.max} ${restants(left)}`, `${left}/${sl.max} left`),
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
  return { q: t(`Rouerie magique : +${n} ${n > 1 ? 'emplacements' : 'emplacement'} de pacte`, `Magical Cunning: +${n} Pact Magic ${n > 1 ? 'slots' : 'slot'}`), d: `${P.max - P.used}/${P.max}`, msgs: [] };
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
  // A12 : « You can't have more Sorcery Points than the number shown in the table » (p. 66) → points perdus : confirmation
  if (gain < lvl && !a.confirm) fail(t(`Tu ne gagnerais que ${gain} ${gain > 1 ? 'points' : 'point'} sur ${lvl} (maximum de la table) : confirme pour convertir quand même.`, `You would gain only ${gain} of ${lvl} ${lvl > 1 ? 'points' : 'point'} (table maximum): confirm to convert anyway.`), 'points-capped');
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
  if (r.kind === 'stock') return H.stock(s, { id, delta: -n }, ctx);
  const left = r.max - r.used;
  if (left < n) fail(t(`Il ne reste que ${left} ${name} (récupération : ${recLabel(r.recover)}).`, `Only ${left} ${name} left (regained on ${recLabel(r.recover, 'en')}).`), 'resource-empty');
  r.used += n;
  combatLog(s, `${name} −${n}`);
  const msgs = r.used >= r.max ? [M('warn', t(`Plus de ${name} : récupération au ${recLabel(r.recover)}.`, `No ${name} left: regained on ${recLabel(r.recover, 'en')}.`), 'resource-depleted', { id })] : [];
  // Wild Shape (SRD 5.2.1 p. 43) : les PV temporaires ne viennent qu'en prenant une forme (action feature wild-shape) ;
  // une utilisation dépensée pour autre chose (Wild Companion, Wild Resurgence) n'en donne pas (audit B6).
  if (id === 'wild-shape') msgs.push(M('info', t('Pour prendre une forme (PV temporaires = niveau de druide), utilise l’aptitude Wild Shape.', 'To assume a form (Temporary HP = Druid level), use the Wild Shape feature.'), 'hint-wild-shape', null, { action: 'feature', args: { id: 'wild-shape' } }));
  return { q: `${name} −${n}`, d: `${r.max - r.used}/${r.max}`, msgs };
};
H.recoverResource = (s, a, ctx) => {
  const { t, lang } = ctx;
  const id = resourceId(s, a.id ?? a.name, ctx);
  const r = s.resources[id], name = resName(r, lang);
  if (r.kind === 'stock') return H.stock(s, { id, delta: a.n === undefined ? 1 : num(ctx, a.n, 'nombre', 'number') }, ctx);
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
    if (a.kind === 'stock') {
      // réserve (R8) : la valeur peut dépasser le plafond ; récupération manuelle ; humeurs saisies par le joueur
      Object.assign(s.resources[id], stockFields({ value: a.value !== undefined && a.max !== undefined ? num(ctx, a.value, 'valeur', 'value') : mx, icon: a.icon, moods: a.moods }, mx));
      const r = s.resources[id];
      return { q: t(`Nouvelle réserve : ${resName(r)}`, `New stock: ${resName(r, 'en')}`), d: `${r.value}/${mx}`, msgs: [] };
    }
    if (a.value !== undefined && a.max !== undefined) s.resources[id].used = mx - clamp(num(ctx, a.value, 'valeur', 'value'), 0, mx);
    const r = s.resources[id];
    return { q: t(`Nouvelle ressource : ${resName(r)}`, `New resource: ${resName(r, 'en')}`), d: `${mx - r.used}/${mx} · ${recLabel(rec, lang)}`, msgs: [] };
  }
  const r = s.resources[id], name = resName(r, lang);
  if (r.kind === 'stock') {
    const before = r.value;
    if (a.max !== undefined) r.max = Math.max(1, num(ctx, a.max, 'maximum', 'maximum'));
    if (a.value !== undefined) r.value = Math.max(0, num(ctx, a.value, 'valeur', 'value'));
    if (a.icon !== undefined || a.moods !== undefined) Object.assign(r, stockFields({ value: r.value, icon: a.icon ?? r.icon, moods: a.moods ?? r.moods }, r.max));
    r.used = clamp(r.max - r.value, 0, r.max);
    return { q: `${name}${t(' : ', ': ')}${before} → ${r.value}`, d: `/${r.max}`, msgs: [] };
  }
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

/**
 * Réserve (R8) : ajoute (delta > 0) ou retire (delta < 0). Le plafond ne règle que la jauge : on peut le dépasser.
 * Fonctionne aussi avec une ressource ordinaire (dépense ou récupération bornées). a : { id | name, delta } ou { id, set }.
 */
H.stock = (s, a, ctx) => {
  const { t, lang } = ctx;
  const id = resourceId(s, a.id ?? a.name, ctx);
  const r = s.resources[id], name = resName(r, lang);
  if (r.kind !== 'stock') {
    const d0 = num(ctx, a.delta ?? a.n, 'nombre', 'number');
    if (!d0) fail(t('Nombre nul.', 'The number is zero.'), 'zero-amount');
    return d0 < 0 ? H.useResource(s, { id, n: -d0 }, ctx) : H.recoverResource(s, { id, n: d0 }, ctx);
  }
  const before = r.value;
  if (a.set !== undefined) r.value = Math.max(0, num(ctx, a.set, 'valeur', 'value'));
  else {
    const d0 = num(ctx, a.delta ?? a.n, 'nombre', 'number');
    if (!d0) fail(t('Nombre nul.', 'The number is zero.'), 'zero-amount');
    if (d0 < 0 && r.value + d0 < 0) fail(t(`Il ne reste que ${r.value} ${name}.`, `Only ${r.value} ${name} left.`), 'resource-empty');
    r.value += d0;
  }
  r.used = clamp(r.max - r.value, 0, r.max);
  const mood = r.moods ? (r.value <= 0 ? r.moods.zero : r.value === 1 ? r.moods.one : r.moods.other) : '';
  return { q: `${name} ${r.value >= before ? '+' : '−'}${Math.abs(r.value - before)}`, d: `${before} → ${r.value}/${r.max}${mood ? ` · ${mood}` : ''}`, msgs: [] };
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
    // Petrified : immunité à l'état Empoisonné (p. 186, audit A9)
    if (info.id === 'poisoned' && hasCond(s, 'petrified')) fail(t('Pétrifié : immunité à l’état Empoisonné.', 'Petrified: Immunity to the Poisoned condition.'), 'condition-immune');
    if (info.id === 'petrified' && delCond(s, 'poisoned')) msgs.push(M('info', t('Pétrifié : immunité à l’état Empoisonné, qui prend fin.', 'Petrified: Immunity to the Poisoned condition, which ends.'), 'condition-immune'));
    // Aura of Courage (paladin 10, p. 55) : immunité à Effrayé tant que l'aura est active (pas Incapable d'agir) ;
    // Mindless Rage (Berserker 6, p. 30) : immunité à Charmé et Effrayé pendant la Rage (audit 2.0, N17)
    if (info.id === 'frightened' && classLevel(s, 'paladin') >= 10 && !isIncapacitated(s)) fail(t('Aura de courage : immunité à l’état Effrayé.', 'Aura of Courage: Immunity to the Frightened condition.'), 'condition-immune');
    if (['charmed', 'frightened'].includes(info.id) && hasEffect(s, 'rage') && s.classes.some((e) => e.id === 'barbarian' && e.subclass === 'path-of-the-berserker' && e.level >= 6)) {
      fail(t(`Rage aveugle : immunité à l’état ${info.fr} pendant la Rage.`, `Mindless Rage: Immunity to the ${info.en} condition while raging.`), 'condition-immune');
    }
    addCond(s, info.id);
    combatLog(s, `+ ${t(info.fr, info.en)}`);
    msgs.push(M('info', info.brief[L(lang)], `condition-${info.id}`));
    const sp = getSpecies(s.species);
    if (sp?.resist?.includes(info.id)) {
      const tr0 = SPECIES_TRAIT[info.id];
      msgs.push(M('info', t(`${tr0[0]} : avantage aux jets de sauvegarde pour éviter ou terminer l’état ${info.fr}.`,
        `${tr0[1]}: Advantage on saving throws to avoid or end the ${info.en} condition.`), 'species-advantage', { condition: info.id }));
    }
    if (info.incap) { endConcentration(s, msgs, ctx, [info.fr, info.en]); endIncapEffects(s, msgs, ctx, info.id); }
    return { q: t(`Condition ajoutée : ${lab}`, `Condition added: ${lab}`), d: '', msgs };
  }
  if (!present) fail(t(`${lab} n’est pas actif.`, `${lab} isn't active.`), 'condition-absent');
  delCond(s, info.id);
  if (info.id === 'unconscious' && addCond(s, 'prone')) msgs.push(M('info', t('Fin de l’état Inconscient : on reste À terre (Prone).', 'Unconscious ends: you remain Prone.'), 'wake-prone'));
  combatLog(s, `− ${t(info.fr, info.en)}`);
  return { q: t(`Condition retirée : ${lab}`, `Condition removed: ${lab}`), d: '', msgs };
};

// Épuisement des règles de 2014 (fiche d'une version classique, 2.10) : effets cumulés par palier ; les PV max réduits de moitié restent à la main
const EX14_TEXT = [['Disadvantage on ability checks', 'désavantage aux tests de caractéristique'], ['Speed halved', 'vitesse divisée par deux'],
  ['Disadvantage on attack rolls and saving throws', 'désavantage aux attaques et aux sauvegardes'], ['Hit Point maximum halved (to apply by hand)', 'PV maximum réduits de moitié (à appliquer à la main)'],
  ['Speed reduced to 0', 'vitesse réduite à 0'], ['death', 'mort']];
H.exhaustion = (s, a, ctx) => {
  const { t } = ctx;
  const before = s.exhaustion;
  s.exhaustion = clamp(a.value !== undefined ? num(ctx, a.value, 'niveau', 'level') : before + (a.delta === undefined ? 1 : num(ctx, a.delta, 'niveau', 'level')), 0, 6);
  const e = s.exhaustion;
  const msgs = e && s.rules ? [M(e >= 6 ? 'danger' : 'warn', t(`Épuisement ${e} (règles 2014) : ${EX14_TEXT.slice(0, e).map((x) => x[1]).join(', ')}.`, `Exhaustion ${e} (2014 rules): ${EX14_TEXT.slice(0, e).map((x) => x[0]).join(', ')}.`), e >= 6 ? 'dead' : 'exhaustion', { level: e })]
    : e ? [M(e >= 6 ? 'danger' : 'warn', t(`Épuisement ${e} : −${2 * e} à tous les jets de d20, vitesse −${5 * e} ft.` + (e >= 6 ? ' Niveau 6 = mort.' : ''),
      `Exhaustion ${e}: −${2 * e} to every D20 Test, Speed −${5 * e} ft.` + (e >= 6 ? ' Level 6 = death.' : '')), e >= 6 ? 'dead' : 'exhaustion', { level: e })] : [];
  return { q: t(`Épuisement ${before} → ${e}`, `Exhaustion ${before} → ${e}`), d: '', msgs };
};

H.inspiration = (s, a, ctx) => {
  const { t } = ctx;
  const before = s.inspiration;
  s.inspiration = a.on === undefined ? !before : !!a.on;
  const msgs = before && a.on === true ? [M('info', t('Déjà une Inspiration héroïque : donne-la à un personnage qui n’en a pas, sinon elle est perdue.',
    'You already have Heroic Inspiration: give it to a character who lacks it, or it is lost.'), 'inspiration-already')] : [];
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
  const r = H.itemAdd(s, { ...a, unit: 'gp', value: a.value ?? (a.qty ? cost / Math.max(1, int(a.qty, 1)) : cost) * COIN_CP[u] / 100 }, ctx);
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
  const msgs = [];
  // B-01 : les champs inconnus ne sont plus jetés sans rien dire : on les signale
  const ignored = Object.keys(a).filter((k) => !ITEM_ADD_KEYS.has(k));
  if (ignored.length) msgs.push(M('warn', t(`Champs ignorés : ${ignored.join(', ')}.`, `Ignored fields: ${ignored.join(', ')}.`), 'fields-ignored', { fields: ignored }));
  // valeur dans une autre pièce (« 5 pa ») : convertie en po
  let value = a.value;
  if (value !== undefined && value !== null && value !== '' && a.unit && a.unit !== 'gp') value = Number(value) * COIN_CP[coin(a.unit, ctx)] / 100;
  const v2 = ['desc', 'description', 'weight', 'rarity', 'attunement', 'equipped', 'charges', 'weapon', 'armor', 'entryId', 'unidentified'].some((k) => a[k] !== undefined && a[k] !== null && a[k] !== '');
  // 3.1 (JO11) : un objet non identifié ne se fusionne jamais avec un autre (chacun a son vrai objet caché)
  const same = s.inventory.filter((x) => !x.unidentified && (norm(x.name) === norm(name) || (en && norm(x.nameEn) === norm(en)) || (x.nameEn && norm(x.nameEn) === norm(name))));
  // B-20 : on ne fusionne qu'un objet de même nom ET de même catégorie (sans caractéristiques v2 nouvelles)
  const ex = !v2 && !a.bonuses ? same.find((x) => !a.cat || x.cat === a.cat) : null;
  if (ex) {
    ex.qty += qty;
    if (a.note) ex.note = str(a.note);
    return { q: `${itemLabel(ex, lang)} +${qty}`, d: `→ ${ex.qty}`, msgs, data: { id: ex.id } };
  }
  if (same.length) msgs.push(M('info', t(`« ${name} » existe déjà dans une autre catégorie ou avec d’autres caractéristiques : nouvelle ligne.`, `"${name}" already exists in another category or with other details: added as a new line.`), 'item-not-merged', { id: same[0].id }));
  const it = normItem({ ...a, id: a.id, name, nameEn: en, qty, value });
  // arme ou armure du SRD reconnue par son nom : profil rempli (le joueur l'équipe ensuite ; weapon: null pour refuser)
  if (!it.weapon && !it.armor && a.weapon !== null && a.armor !== null && (a.cat === 'weapon' || a.cat === 'armor' || a.cat === 'magic')) {
    const prof = srdProfile({ ...it, cat: a.cat });
    if (prof) normItemV2(it, prof);
  }
  s.inventory.push(it);
  // effets déclarés de l'objet (bonus sourcés liés à l'objet, R5) : [{ target, value, requires? }]
  for (const b of Array.isArray(a.bonuses) ? a.bonuses : []) {
    const nb = normBonuses([{ ...b, itemId: it.id, source: 'item', requires: b.requires ?? (it.attunement ? { attuned: true } : it.armor || it.weapon ? { equipped: true } : undefined) }])[0];
    if (nb) s.bonuses.push(nb);
  }
  const cat = ITEM_CATEGORIES.find((c) => c.id === it.cat);
  return { q: t(`Ajouté : ${itemLabel(it)} ×${qty}`, `Added: ${itemLabel(it, 'en')} ×${qty}`), d: (cat ? cat[L(lang)] : it.cat) + (it.note ? ` · ${it.note}` : ''), msgs, data: { id: it.id } };
};
/** Champs acceptés par itemAdd (les autres sont signalés, B-01). */
const ITEM_ADD_KEYS = new Set(['id', 'name', 'nom', 'nameEn', 'en', 'qty', 'qte', 'cat', 'note', 'tracked', 'suivi', 'value', 'valeur', 'unit', 'cost', 'amount', 'query',
  'desc', 'description', 'weight', 'poids', 'rarity', 'attunement', 'equipped', 'charges', 'weapon', 'armor', 'entryId', 'bonuses', 'unidentified', 'unknownId', 'identify']);
/** Retire ce qui pointe vers un objet disparu du sac : harmonisation, bonus liés (sauf ceux du MJ). */
function dropItemRefs(s, id) {
  s.attuned = s.attuned.filter((x) => x !== id);
  s.bonuses = s.bonuses.filter((b) => b.itemId !== id || b.source === 'gm');
}
H.itemUse = (s, a, ctx) => {
  const { t, lang } = ctx;
  const it = findItem(s.inventory, a.id ?? a.query ?? a.name, true, lang);
  const n = a.n === undefined && a.qty === undefined ? 1 : num(ctx, a.n ?? a.qty, 'quantité', 'quantity');
  if (n <= 0) fail(t('Quantité invalide.', 'Invalid quantity.'), 'invalid-number');
  const lab = itemLabel(it, lang), name = itemName(it, lang);
  if (it.qty < n) fail(t(`Il ne reste que ${it.qty} × ${lab}.`, `Only ${it.qty} × ${lab} left.`), 'item-qty');
  const before = it.qty;
  it.qty -= n;
  const msgs = [];
  // QA joueur J-25 : « Potion de mal de mer : 3 → 2 », puis « plus que 2 dans le sac » (sans accorder un nom saisi)
  let q = `${lab}${t(' : ', ': ')}${before} → ${it.qty}`;
  if (it.qty === 0 && !it.tracked) {
    s.inventory = s.inventory.filter((x) => x !== it);
    dropItemRefs(s, it.id);
    q = t(`Retiré : ${lab}`, `Removed: ${lab}`);
  } else if (it.qty === 0) msgs.push(M('warn', t('Plus aucun exemplaire dans le sac !', 'None left in the bag!'), 'item-empty'));
  else if (it.tracked && it.qty <= 3) msgs.push(M('warn', t(`Plus que ${it.qty} dans le sac.`, `Only ${it.qty} left in the bag.`), 'item-low', { qty: it.qty }));
  combatLog(s, `${name} −${n}`);
  return { q, d: a.reason ? String(a.reason) : '', msgs };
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
  // 3.1 (QA3) : une valeur non finie (« 1e400 ») devenait Infinity, refusée ensuite par le schéma de la fiche : 0, comme NaN
  if (f.value !== undefined) { if (f.value === null || f.value === '') delete it.value; else { const v = Number(f.value); it.value = Number.isFinite(v) ? v : 0; } }
  if (f.qty !== undefined) it.qty = Math.max(0, num(ctx, f.qty, 'quantité', 'quantity'));
  if (f.tracked !== undefined) it.tracked = !!f.tracked;
  updateItemV2(it, { ...f, ...(f.description !== undefined && f.desc === undefined ? { desc: f.description } : {}) }); // objets v2
  if (!it.name) fail(t('Nom d’objet manquant.', 'The item needs a name.'), 'item-name');
  // effets déclarés de l'objet (éditeur d'objet, chantier G1) : la liste remplace les bonus liés à l'objet (sauf ceux du MJ)
  if (Array.isArray(f.bonuses)) {
    s.bonuses = s.bonuses.filter((b) => b.itemId !== it.id || b.source === 'gm');
    for (const b of f.bonuses) {
      // 4.0.2 : un bonus de don lié à l'objet (« × bonus de maîtrise ») reste un bonus de don
      const nb = normBonuses([{ ...b, itemId: it.id, source: b.source === 'feat' ? 'feat' : 'item', requires: b.requires ?? (it.attunement ? { attuned: true } : { equipped: true }) }])[0];
      if (nb) s.bonuses.push(nb);
    }
  }
  return { q: t(`Objet modifié : ${itemLabel(it)}`, `Item edited: ${itemLabel(it, 'en')}`), d: '', msgs: [] };
};
/**
 * QA joueur J-15 : relier l'armure (et le bouclier) de l'ancienne fiche (sheet.armor / sheet.shield, réglés dans « Combat »
 * en 1.x) au sac, en un geste annulable : l'objet du sac correspondant (même armure du SRD ou même nom) reçoit le profil
 * d'armure et devient équipé ; sans objet correspondant, il est créé. L'ancien réglage est alors vidé : une seule source
 * de vérité. La CA ne change pas (même base, même type). Aucune règle nouvelle.
 */
H.armorLink = (s, a, ctx) => {
  const { t } = ctx;
  if (!s.armor && !(s.shield > 0)) fail(t('Pas d’armure ni de bouclier réglés dans l’ancienne fiche.', 'No armor or Shield set in the old sheet.'), 'no-legacy-armor');
  const before = derive(s).ac;
  const done = [];
  const nm = (x) => [norm(x.name), norm(x.nameEn)].filter(Boolean);
  const freeId = (base) => { let id = slug(base) || 'armure', k = 1; while (s.inventory.some((x) => x.id === id)) id = `${slug(base) || 'armure'}-${++k}`; return id; };
  const link = (profile, names, srdId, fallback) => {
    const want = names.map(norm).filter(Boolean);
    const it = s.inventory.find((x) => x.qty > 0 && !x.weapon && (!x.armor || x.armor.type === profile.type) && ((srdId && (x.armor?.srd === srdId || srdProfile({ ...x, cat: 'armor' })?.armor?.srd === srdId)) || nm(x).some((n) => want.includes(n))));
    for (const x of s.inventory) if (x !== it && x.equipped && x.armor && (x.armor.type === 'shield') === (profile.type === 'shield')) delete x.equipped;
    if (it) {
      normItemV2(it, { armor: { ...(it.armor || {}), ...profile } });
      it.equipped = true;
      if (!it.cat || it.cat === 'misc' || it.cat === 'treasure' || it.cat === 'gear') it.cat = 'armor';
      done.push(itemLabel(it, ctx.lang));
      return;
    }
    const nu = normItem({ id: freeId(fallback.nameEn || fallback.name), name: fallback.name, nameEn: fallback.nameEn, qty: 1, cat: 'armor' });
    normItemV2(nu, { armor: profile });
    nu.equipped = true;
    s.inventory.push(nu);
    done.push(itemLabel(nu, ctx.lang));
  };
  if (s.armor) {
    const k = srdArmor(s.armor.id) || srdArmor(s.armor.name) || srdArmor(s.armor.nameEn);
    const type = ['light', 'medium', 'heavy'].includes(s.armor.type) ? s.armor.type : k?.type || 'light';
    link({ type, base: int(s.armor.base, k?.base ?? 10), ...(k ? { srd: k.id } : {}) }, [s.armor.name, s.armor.nameEn, k?.en, k?.fr], k?.id, { name: str(s.armor.name) || k?.fr || 'Armure', nameEn: k?.en || '' });
    s.armor = null;
  }
  if (s.shield > 0) {
    link({ type: 'shield', base: int(s.shield, 2), srd: 'shield' }, ['Shield', 'Bouclier'], 'shield', { name: 'Bouclier', nameEn: 'Shield' });
    s.shield = 0;
  }
  const after = derive(s).ac;
  const msgs = after !== before ? [M('warn', t(`CA ${before} → ${after} : vérifie l’objet dans le sac.`, `AC ${before} → ${after}: check the item in your bag.`), 'armor-ac-changed', { before, after })] : [];
  return { q: t(`Relié au sac et équipé : ${done.join(', ')}`, `Linked to the bag and equipped: ${done.join(', ')}`), d: t(`CA ${after}`, `AC ${after}`), msgs };
};
H.itemRemove = (s, a, ctx) => {
  const { t, lang } = ctx;
  const it = a.id ? s.inventory.find((x) => x.id === a.id) || fail(t('Objet introuvable.', 'Item not found.'), 'item-not-found') : findItem(s.inventory, a.query ?? a.name, true, lang);
  s.inventory = s.inventory.filter((x) => x !== it);
  dropItemRefs(s, it.id);
  return { q: t(`Retiré : ${itemLabel(it)}`, `Removed: ${itemLabel(it, 'en')}`), d: `×${it.qty}`, msgs: [] };
};
// 2.4 (lot 3, J4) : « Donner à… ». L'objet quitte le sac avec ses effets déclarés (bonus liés à l'objet, sauf ceux du MJ) ;
// le serveur garde ce qui part (data) et le remet par itemReceive chez celui qui accepte, ou chez le donneur s'il est refusé.
// Ni « équipé » ni l'harmonisation ne suivent : celui qui reçoit équipe ou s'harmonise lui-même.
const GIFT_KEYS = ['name', 'nameEn', 'cat', 'note', 'tracked', 'value', 'desc', 'weight', 'rarity', 'attunement', 'charges', 'weapon', 'armor', 'entryId', 'unidentified', 'unknownId', 'identify'];
const BONUS_GIFT_KEYS = ['target', 'value', 'label', 'note', 'requires', 'perLevel', 'perPb'];
H.itemGive = (s, a, ctx) => {
  const { t, lang } = ctx;
  const it = a.id ? s.inventory.find((x) => x.id === a.id) || fail(t('Objet introuvable.', 'Item not found.'), 'item-not-found') : findItem(s.inventory, a.query ?? a.name, true, lang);
  const n = a.n === undefined && a.qty === undefined ? 1 : num(ctx, a.n ?? a.qty, 'quantité', 'quantity');
  if (n <= 0 || !Number.isInteger(n)) fail(t('Quantité invalide.', 'Invalid quantity.'), 'invalid-number');
  const lab = itemLabel(it, lang);
  if (it.qty < n) fail(t(`Il ne reste que ${it.qty} × ${lab}.`, `Only ${it.qty} × ${lab} left.`), 'item-qty');
  const item = { qty: n };
  for (const k of GIFT_KEYS) if (it[k] !== undefined && it[k] !== null && it[k] !== '' && it[k] !== false) item[k] = clone(it[k]);
  const bonuses = s.bonuses.filter((b) => b.itemId === it.id && b.source !== 'gm').map((b) => Object.fromEntries(BONUS_GIFT_KEYS.filter((k) => b[k] !== undefined).map((k) => [k, clone(b[k])])));
  it.qty -= n;
  if (it.qty === 0 && !it.tracked) { s.inventory = s.inventory.filter((x) => x !== it); dropItemRefs(s, it.id); }
  combatLog(s, `${itemName(it, lang)} −${n}`);
  const to = str(a.to).slice(0, 80);
  return { q: to ? t(`Donné à ${to} : ${lab} ×${n}`, `Given to ${to}: ${lab} ×${n}`) : t(`Donné : ${lab} ×${n}`, `Given away: ${lab} ×${n}`), d: a.reason ? str(a.reason).slice(0, 200) : '', msgs: [], data: { item, bonuses } };
};
H.itemReceive = (s, a, ctx) => {
  const { t, lang } = ctx;
  const src = a.item && typeof a.item === 'object' ? a.item : fail(t('Objet manquant.', 'The item is missing.'), 'item-name');
  const args = {};
  for (const k of GIFT_KEYS) if (src[k] !== undefined && src[k] !== null && src[k] !== '') args[k] = src[k];
  args.qty = a.qty ?? src.qty ?? 1;
  const bon = (Array.isArray(a.bonuses) ? a.bonuses : []).filter((b) => b && typeof b === 'object').map((b) => Object.fromEntries(BONUS_GIFT_KEYS.filter((k) => b[k] !== undefined).map((k) => [k, b[k]])));
  if (bon.length) args.bonuses = bon;
  const r = H.itemAdd(s, args, ctx);
  const it = s.inventory.find((x) => x.id === r.data?.id);
  const lab = it ? itemLabel(it, lang) : str(args.name);
  const from = str(a.from).slice(0, 80);
  return { q: from ? t(`Reçu de ${from} : ${lab} ×${args.qty}`, `Received from ${from}: ${lab} ×${args.qty}`) : t(`Reçu : ${lab} ×${args.qty}`, `Received: ${lab} ×${args.qty}`), d: a.reason ? str(a.reason).slice(0, 200) : '', msgs: r.msgs, data: r.data };
};
// ------------------------------------------------------------ 2.4 (J1) : intermèdes entre les sorties (services/downtime.js)
/** Apprendre un outil (maîtrise) ou une langue au terme d'une formation. a : { kind: tool|language, id?, name, nameEn?, reason? }. */
H.learn = (s, a, ctx) => {
  const { t } = ctx;
  const kind = a.kind === 'language' || a.kind === 'tool' ? a.kind : fail(t('Apprendre : un outil ou une langue.', 'Learn: a tool or a language.'), 'invalid-value');
  const reason = str(a.reason).slice(0, 200);
  if (kind === 'tool') {
    const known = a.id && Object.prototype.hasOwnProperty.call(TOOLS, a.id) ? toolEntry(a.id) : null;
    const name = known?.name || str(a.name).slice(0, 80);
    const en = known?.nameEn || str(a.nameEn).slice(0, 80) || name;
    if (!name) fail(t('Nom de l’outil manquant.', 'The tool needs a name.'), 'invalid-value');
    const keys = new Set([known?.id, name, en].filter(Boolean).map(norm));
    const same = s.tools.find((x) => [x.id, x.name, x.nameEn, x.fr, x.en].some((n) => n && keys.has(norm(n))));
    if (same && (Number(same.prof) || 0) >= 1) fail(t(`${name} : outil déjà maîtrisé.`, `${en}: already proficient.`), 'already-known');
    if (same) same.prof = 1;
    else s.tools.push(known || { name, nameEn: en, ability: ['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(a.ability) ? a.ability : 'int', prof: 1 });
    return { q: t(`Maîtrise d’outil : ${name}`, `Tool proficiency: ${en}`), d: reason, msgs: [] };
  }
  const name = str(a.name).slice(0, 80);
  const en = str(a.nameEn).slice(0, 80) || name;
  if (!name) fail(t('Nom de la langue manquant.', 'The language needs a name.'), 'invalid-value');
  const keys = new Set([name, en].map(norm));
  if (s.languages.some((x) => keys.has(norm(typeof x === 'object' ? x?.name || x?.en : x)))) fail(t(`${name} : langue déjà connue.`, `${en}: language already known.`), 'already-known');
  s.languages.push(en); // nom anglais, comme à la création (affiché en français par le glossaire)
  return { q: t(`Langue apprise : ${name}`, `Language learned: ${en}`), d: reason, msgs: [] };
};
/** Ligne d'historique d'un intermède validé (la fiche ne change pas ; les effets passent par leurs propres actions). */
H.downtime = (s, a, ctx) => {
  const { t } = ctx;
  const title = a.title && typeof a.title === 'object' ? a.title : { fr: str(a.title), en: str(a.title) };
  const fr = str(title.fr || title.en).slice(0, 120), en = str(title.en || title.fr).slice(0, 120);
  if (!fr) fail(t('Intermède sans titre.', 'The downtime activity needs a title.'), 'invalid-value');
  const days = Math.max(0, Math.min(999, Math.trunc(Number(a.days)) || 0));
  const st = a.status === 'progress' ? t(' · en cours', ' · in progress') : '';
  return { q: t(`Intermède : ${fr} (${days} j)${st}`, `Downtime: ${en} (${days} d)${st}`), d: str(a.note).slice(0, 200), msgs: [] };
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
    : findItem(s.inventory, 'potion de guérison', false, lang) || findItem(s.inventory, 'potion de soins', false, lang) || findItem(s.inventory, 'potion of healing', false, lang) || findItem(s.inventory, 'potion', true, lang);
  const lab = itemLabel(it, lang);
  // B-10 : à PV max, la potion serait gaspillée → confirmation demandée (confirm: true pour la boire quand même)
  if (s.hp.current >= s.hp.max && !a.confirm) fail(t(`${s.name} est déjà à ses PV max : boire ${lab} ne rendrait aucun PV (confirme pour la boire quand même).`, `${s.name} is already at maximum HP: drinking ${lab} would restore nothing (confirm to drink it anyway).`), 'hp-full');
  let amount = a.amount;
  let detail = '';
  if (amount === undefined) {
    // Potions of Healing (p. 236) : 2d4+2, 4d4+4 (greater), 8d4+8 (superior), 10d4+20 (supreme), d'après le nom (audit A10)
    const expr = a.expr || potionExpr(it);
    if (!expr) fail(t(`${lab} : quelle quantité de PV ? (donne le jet ou l’expression de dés)`, `${lab}: how many Hit Points? (give the roll or the dice expression)`), 'potion-expr');
    const r = rollExpr(expr, { rng: ctx.rng, now: ctx.now, lang, kind: 'damage', ...(Array.isArray(a.given) ? { dice: a.given } : {}) });
    amount = r.total; detail = ` (${expr} : ${r.detail})`.replace(' : ', t(' : ', ': '));
  }
  amount = num(ctx, amount, 'nombre de PV', 'number of Hit Points');
  const u = H.itemUse(s, { id: it.id, n: 1, reason: t('bue', 'drunk') }, ctx);
  const before = s.hp.current;
  const h = H.heal(s, { amount, reason: lab }, ctx);
  const gain = s.hp.current - before;
  const capped = gain < amount ? t(` (jet ${amount}, PV max atteints)`, ` (rolled ${amount}, HP maximum reached)`) : '';
  return { q: `${lab}${t(' : ', ': ')}+${gain} ${t('PV', 'HP')}${capped}`, d: h.d + detail, msgs: [...u.msgs, ...h.msgs], data: { amount, gain } };
};

// ------------------------------------------------------------ combat, effets
H.combatStart = (s, a, ctx) => {
  const { t } = ctx;
  if (s.combat.active) fail(t(`Combat déjà en cours (round ${s.combat.round}).`, `Combat already in progress (round ${s.combat.round}).`), 'combat-active');
  const init = a.init === undefined || a.init === null || a.init === '' ? null : num(ctx, a.init, 'initiative', 'Initiative');
  s.combat = { ...DEF_COMBAT(), active: true, round: 1, start: now(ctx), stats: { hpStart: s.hp.current }, init, last: s.combat.last };
  // jet d'initiative : règles sans choix (Perfect Focus, Superior Inspiration), puis propositions (Uncanny Metabolism)
  const auto = initiativeRules(s, a, ctx);
  const msgs = [];
  if (a.uncannyMetabolism) {
    const r = featureAction(featureTools)(s, { id: 'uncanny-metabolism', atInitiative: true, given: a.given }, ctx);
    auto.push(`${r.q} : ${r.d}`.replace(' : ', t(' : ', ': '))); msgs.push(...r.msgs);
  } else msgs.push(...initiativeOffers(s, featureTools, ctx));
  return { q: t('Début du combat', 'Combat begins'), d: [init !== null ? t(`initiative ${init}`, `Initiative ${init}`) : '', ...auto].filter(Boolean).join(' · '), msgs };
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
  // Munitions (p. 89) : « After a fight, you can spend 1 minute to recover half the ammunition (round down) » :
  // proposé (offer-recover-ammo), appliqué seulement si le joueur le demande (recover: true) — audit 2.0, N13
  const recover = a.recover === true;
  let shots = 0, recovered = 0;
  const ammoOffers = [];
  for (const [id, n] of Object.entries(c.shots)) {
    shots += n;
    const it = s.inventory.find((x) => x.id === id);
    const k = it ? Math.floor(n / 2) : 0;
    if (k && recover) { it.qty += k; recovered += k; } else if (k) ammoOffers.push([it, k, n]);
  }
  const st = c.stats;
  const flags = Object.fromEntries(Object.entries(st).filter(([k]) => k.startsWith('flag:')).map(([k, v]) => [k.slice(5), v]));
  const thrown = Object.fromEntries(Object.entries(c.thrown || {}).filter(([, n]) => n > 0));
  const ammo = Object.fromEntries(ammoOffers.map(([it, k]) => [it.id, k]));
  const summary = { rounds: c.round, taken: st.taken || 0, healed: st.healed || 0, shots, recovered, turns: st.turns || 0, flags, log: c.log, hpStart: st.hpStart, hpEnd: s.hp.current, start: c.start, end: now(ctx), ...(Object.keys(thrown).length ? { thrown } : {}), ...(Object.keys(ammo).length ? { ammo } : {}) };
  s.combat = { ...DEF_COMBAT(), last: summary };
  s.effects = s.effects.filter((ef) => !ef.rounds);
  const msgs = recovered ? [M('info', t(`${recovered} ${recovered > 1 ? 'munitions récupérées' : 'munition récupérée'} (la moitié des ${shots} tirées).`, `${recovered} ${recovered > 1 ? 'pieces' : 'piece'} of ammunition recovered (half of the ${shots} shot).`), 'ammo-recovered', { recovered, shots })] : [];
  for (const [it, k, n] of ammoOffers) {
    msgs.push(M('info', t(`1 minute pour récupérer ${k} × ${itemLabel(it)} (la moitié des ${n} tirées) ?`, `Spend 1 minute to recover ${k} × ${itemLabel(it, 'en')} (half of the ${n} shot)?`), 'offer-recover-ammo', { id: it.id, n: k, shots: n }, { action: 'pickUp', args: { id: it.id, n: k } }));
  }
  // R22 : armes lancées → ramassage proposé (aucune règle « moitié » pour elles dans le SRD, p. 89)
  for (const [id, n] of Object.entries(thrown)) {
    const it = s.inventory.find((x) => x.id === id);
    if (it) msgs.push(M('info', t(`Ramasser ${n} × ${itemLabel(it)} ?`, `Pick up ${n} × ${itemLabel(it, 'en')}?`), 'offer-pickup', { id, n }, { action: 'pickUp', args: { id, n } }));
  }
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
  return { q: t(`Fin d’effet : ${ef.name}`, `Effect ended: ${ef.nameEn || ef.name}`), d: '', msgs: [] };
};

// ------------------------------------------------------------ jets enregistrés (2.3, J6 ; shared/savedrolls.js)
H.rollSave = (s, a, ctx) => {
  const { t } = ctx;
  const name = str(a.name).replace(/\s+/g, ' ').slice(0, ROLL_LIMITS.name);
  if (!name) fail(t('Nom du jet manquant.', 'The roll needs a name.'), 'roll-name');
  const expr = str(a.expr).slice(0, ROLL_LIMITS.expr);
  if (!expr || !validFormula(expr)) fail(t(`Formule illisible : ${expr || '—'} (ex. 1d20+@dex+@maitrise).`, `Unreadable formula: ${expr || '—'} (e.g. 1d20+@dex+@pb).`), 'roll-formula');
  const kind = ROLL_KINDS.includes(a.kind) ? a.kind : 'other';
  const cur = a.id ? s.rolls.find((x) => x.id === a.id) : null;
  if (!cur && s.rolls.length >= ROLL_LIMITS.items) fail(t(`Au plus ${ROLL_LIMITS.items} jets enregistrés.`, `At most ${ROLL_LIMITS.items} saved rolls.`), 'roll-many');
  const r = { id: cur?.id || str(a.id) || uid('r'), name, expr, kind };
  s.rolls = cur ? s.rolls.map((x) => (x === cur ? r : x)) : [...s.rolls, r];
  return { q: t(`Jet enregistré : ${name}`, `Saved roll: ${name}`), d: expr, msgs: [], data: { id: r.id } };
};
H.rollRemove = (s, a, ctx) => {
  const { t } = ctx;
  const r = s.rolls.find((x) => x.id === a.id) || fail(t('Jet enregistré introuvable.', 'Saved roll not found.'), 'roll-not-found');
  s.rolls = s.rolls.filter((x) => x !== r);
  return { q: t(`Jet retiré : ${r.name}`, `Saved roll removed: ${r.name}`), d: '', msgs: [] };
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
    // 2.10 (T4) : une fiche classique ne monte que dans les classes de son instantané, et sans multiclassage
    if (!!c.classic !== !!s.rules || (c.classic && !s.rules.classes?.[c.id])) fail(t(`Classe inconnue : « ${a.classId} ».`, `Unknown class: "${a.classId}".`), 'unknown-class');
    if (c.classic && !e) fail(t(MULTICLASS_REFUSED.fr, MULTICLASS_REFUSED.en), 'classic-multiclass');
    if (c.classic) {
      // choix impossibles refusés : sous-classe inconnue ou hors de son niveau, PV saisis hors du dé de vie
      if (a.subclass && (!c.subclasses?.[a.subclass] || e.subclass || e.level + 1 !== c.subclassLevel)) fail(t(`Sous-classe impossible ici (${cName} : ${c.subclassName?.en || 'sous-classe'} au niveau ${c.subclassLevel || '—'}).`, `Subclass not possible here (${c.en}: ${c.subclassName?.en || 'subclass'} at level ${c.subclassLevel || '—'}).`), 'subclass-not-now');
      if (a.hpMax !== undefined) fail(t('Fiche d’une version de 2014 : PV par la valeur fixe, le dé ou un nombre du dé de vie.', 'Rules version from 2014: Hit Points by the fixed value, the die or a number within the Hit Die.'), 'hp-out-of-range');
      if (typeof a.hp === 'number' && (a.hp < 1 || a.hp > c.hd + Math.max(0, md.con) + extraHp(s, 1))) fail(t(`PV gagnés : entre 1 et ${c.hd + Math.max(0, md.con) + extraHp(s, 1)} (d${c.hd}).`, `Hit Points gained: between 1 and ${c.hd + Math.max(0, md.con) + extraHp(s, 1)} (d${c.hd}).`), 'hp-out-of-range');
    }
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
    const subAt = c.classic ? c.subclassLevel : 3;
    if (subAt && e.level === subAt && !e.subclass) msgs.push(M('info', t(`Niveau ${subAt} de ${cName} : choisis une sous-classe.`, `${cName} level ${subAt}: choose a subclass.`), 'choose-subclass'));
    if (c.classic && c.asi.includes(e.level)) msgs.push(M('info', t('Amélioration de caractéristique (+2 ou +1/+1), ou un don si le MJ les autorise.', 'Ability Score Improvement (+2 or +1/+1), or a feat if the GM allows feats.'), 'asi'));
    else if (c.asi.includes(e.level)) msgs.push(M('info', t('Amélioration de caractéristique ou don.', 'Ability Score Improvement or another feat.'), 'asi'));
    if (e.level === 19 && !c.classic) msgs.push(M('info', t('Faveur épique (don).', 'Epic Boon (feat).'), 'epic-boon'));
  }
  const newMax = s.hp.max + gain;
  if (newMax < 1) fail(t('PV max invalide.', 'Invalid Hit Point maximum.'), 'invalid-number');
  s.hp.max = newMax;
  s.hp.current = clamp(s.hp.current + Math.max(0, gain), 0, newMax);
  capstone(s, a.classId || s.classes[0]?.id, msgs, ctx);
  const hpB0 = s.hpMaxBonus;
  sync(s);
  // 4.0.2 : bonus de PV max qui suivent le niveau (« 2 par niveau », « × bonus de maîtrise ») : ce qu'ils ajoutent au
  // nouveau niveau compte aussi dans les PV actuels, comme le gain du dé de vie (sync n'ajuste que le maximum)
  const hpBonusGain = method0(a) === 'max' ? 0 : s.hpMaxBonus - hpB0;
  if (hpBonusGain > 0 && gain >= 0) s.hp.current = clamp(s.hp.current + hpBonusGain, 0, s.hp.max);
  const total = gain + Math.max(0, hpBonusGain);
  const bonusNote = hpBonusGain > 0 ? t(` dont ${sign(hpBonusGain)} de bonus`, ` incl. ${sign(hpBonusGain)} from bonuses`) : '';
  const d2 = derive(s);
  // termes de jeu « anglais (français) » en français, comme le reste de l'appli
  const extras = Object.values(d2.classStats).map((st) => (st.sneakAttack ? `${t('Sneak Attack (Attaque sournoise)', 'Sneak Attack')} ${st.sneakAttack}`
    : st.rageDamage ? `${t('Rage Damage (dégâts de Rage)', 'Rage Damage')} +${st.rageDamage}` : st.martialArts ? `${t('Martial Arts (Arts martiaux)', 'Martial Arts')} ${st.martialArts}` : '')).filter(Boolean);
  const slots = d2.slots.map((x) => x.max).join('/');
  return {
    q: t(`Niveau ${before} → ${s.level}`, `Level ${before} → ${s.level}`),
    d: t(`PV max ${s.hp.max} (${sign(total)}${note}${bonusNote}) · bonus de maîtrise +${d2.pb}`, `HP maximum ${s.hp.max} (${sign(total)}${note}${bonusNote}) · Proficiency Bonus +${d2.pb}`)
      + (extras.length ? ` · ${extras.join(' · ')}` : '') + (slots ? t(` · emplacements ${slots}`, ` · spell slots ${slots}`) : ''),
    msgs, data: { gain, ...(hpBonusGain ? { hpBonusGain } : {}) },
  };
};
/** Méthode de PV d'une montée de niveau (« max » : nouveau maximum saisi, suivi léger). */
const method0 = (a) => (a.hpMax !== undefined ? 'max' : 'other');

/**
 * Aptitudes du niveau 20 qui augmentent deux caractéristiques de 4 (maximum 25) : Primal Champion (barbare, p. 30 : For et
 * Con) et Body and Mind (moine, p. 52 : Dex et Sag). Sans choix : appliquées à la montée au niveau 20 de la classe, avec les
 * PV rétroactifs si la Constitution change (p. 23 : +1 PV max par niveau et par point de modificateur). Audit 2.0, C9.
 */
const CAPSTONES = { barbarian: ['str', 'con', 'Primal Champion', 'Champion primitif'], monk: ['dex', 'wis', 'Body and Mind', 'Esprit et corps'] };
function capstone(s, classId, msgs, ctx) {
  const cap = CAPSTONES[getClass(classId)?.id];
  const e = s.classes.find((x) => x.id === getClass(classId)?.id);
  if (!cap || !e || e.level !== 20) return;
  const { t } = ctx;
  const conBefore = abilityMod(s.abilities.con);
  const done = [];
  for (const ab of cap.slice(0, 2)) {
    const before = s.abilities[ab];
    s.abilities[ab] = Math.max(before, Math.min(25, before + 4));
    if (s.abilities[ab] !== before) done.push(`${ABILITY_NAMES[ab][L(ctx.lang)]} ${before} → ${s.abilities[ab]}`);
  }
  const delta = (abilityMod(s.abilities.con) - conBefore) * s.classes.reduce((t, x) => t + x.level, 0);
  if (delta) { s.hp.max = Math.max(1, s.hp.max + delta); s.hp.current = clamp(s.hp.current + Math.max(0, delta), 0, s.hp.max); }
  msgs.push(M('info', t(`${cap[2]} (${cap[3]}) : ${done.join(', ') || 'déjà au maximum (25)'}${delta ? `, PV max +${delta}` : ''}.`, `${cap[2]}: ${done.join(', ') || 'already at the maximum (25)'}${delta ? `, Hit Point maximum +${delta}` : ''}.`), 'capstone', { feature: cap[2], delta }));
}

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
  } else if (path === 'species') s.species = (isClassicId(v) && s.rules?.species?.id !== v ? null : getSpecies(v)?.id) || slug(v);
  else if (['speed', 'acBonus', 'initBonus', 'shield'].includes(path)) s[path] = clamp(v === true ? 2 : num(ctx, v, 'nombre', 'number'), path === 'speed' || path === 'shield' ? 0 : -20, 200);
  else if (path === 'ac') {
    if (v === null || v === 'auto' || v === '') s.acMode = 'auto';
    else { s.ac = clamp(num(ctx, v, 'CA', 'AC'), 0, 50); s.acMode = 'manual'; }
  } else if (path === 'armor') {
    s.armor = normArmor(v);
    if (s.armor?.type === 'heavy' && hasEffect(s, 'rage')) s.effects = s.effects.filter((e) => e.feature !== 'rage'); // Rage : fin en armure lourde (p. 29)
  }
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
    const list = (Array.isArray(v) ? v : []).map((e) => normClassEntry(e, s.rules)).filter(Boolean);
    if (s.rules && list.length > 1) fail(t(MULTICLASS_REFUSED.fr, MULTICLASS_REFUSED.en), 'classic-multiclass');
    if (list.reduce((tot, e) => tot + e.level, 0) > 20) fail(t('Niveau total maximal : 20.', 'Maximum total level: 20.'), 'max-level');
    s.classes = list;
  } else if ((m = /^classes\.([a-z0-9/-]+)\.subclass$/.exec(path))) {
    const e = s.classes.find((x) => x.id === m[1]) || fail(t(`Classe absente de la fiche : ${m[1]}.`, `Class not on this sheet: ${m[1]}.`), 'unknown-class');
    e.subclass = subclassId(e.id, v);
  } else if (path === 'hp.max') {
    s.hp.max = Math.max(1, num(ctx, v, 'PV max', 'Hit Point maximum'));
    s.hp.current = Math.min(s.hp.current, s.hp.max);
  } else if (path === 'hpMethod') s.hpMethod = v === 'roll' ? 'roll' : 'fixed';
  else if (path === 'armorTraining') s.armorTraining = (Array.isArray(v) ? v : []).filter((x) => ['light', 'medium', 'heavy', 'shield'].includes(x));
  else if (path === 'level') {
    if (s.classes.length) fail(t('Le niveau découle des classes : utilise levelUp.', 'The level comes from the classes: use levelUp.'), 'level-from-classes');
    s.level = clamp(num(ctx, v, 'niveau', 'level'), 1, 20);
  } else fail(t(`Champ non modifiable : « ${path} ».`, `This field can't be edited: "${path}".`), 'field-forbidden');
  const shown = v !== null && typeof v === 'object' ? '…' : String(v);
  return { q: t(`Fiche : ${path} = `, `Sheet: ${path} = `) + (shown.length > 40 ? shown.slice(0, 40) + '…' : shown), d: '', msgs: [] };
};

// ------------------------------------------------------------ 2.0 : actions des nouveaux modules (outils injectés)
const featureTools = {
  M, fail, num, mods, roll: rollExpr, combatLog, endConcentration, relentless,
  heal: (s, a, ctx) => H.heal(s, a, ctx), useResource: (s, a, ctx) => H.useResource(s, a, ctx),
};
Object.assign(H, itemActions({ M, fail, num, findItem, itemLabel, combatLog }));
H.bonus = bonusAction({ M, fail, num });
H.feature = featureAction(featureTools);
H.xp = xpAction({ M, fail, num });
// ------------------------------------------------------------ actions des modules sorts et progression (spells.js, progression.js)
// Chaque module décrit ses actions { name, fr, en, args, run(s, a, ctx, api) } ; elles passent par apply() comme les autres.
const EXT_ACTIONS = [...SPELL_ACTIONS, ...PROGRESSION_ACTIONS, ...CREATURE_ACTIONS, ...CHRONICLE_ACTIONS, ...REACTION_ACTIONS]; // 2.5 (J3) : créatures ; 2.8 (J7) : chronique ; 3.0 (JO3) : réactions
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
  // 2.4 (J4) : donner un objet à un autre personnage (services/gifts.js)
  ['itemGive', 'Donner un objet (il quitte le sac avec ses effets)', 'Give an item away (it leaves the bag with its effects)', 'id|query, n?, to?, reason?'],
  ['itemReceive', 'Recevoir un objet donné', 'Receive a given item', 'item, bonuses?, qty?, from?, reason?'],
  // 2.4 (J1) : intermèdes entre les sorties (services/downtime.js)
  ['learn', 'Apprendre un outil ou une langue (fin de formation)', 'Learn a tool or a language (end of training)', 'kind: tool|language, id?, name, nameEn?, ability?, reason?'],
  ['downtime', 'Noter un intermède validé dans l’historique', 'Record an approved downtime activity in the history', 'title, days, status?, note?'],
  ['attune', 'Harmonisation', 'Attunement', 'id|query, on?'],
  ['drinkPotion', 'Boire une potion de guérison', 'Drink a Potion of Healing', 'query?, amount?, expr?'],
  ['shoot', 'Tirer des munitions', 'Shoot ammunition', 'n?, ammo?'],
  ['combatStart', 'Début du combat', 'Start combat', 'init?'],
  ['combatRound', 'Round suivant', 'Next round', ''],
  ['combatFlag', 'Indicateur du tour', 'Turn flag', 'key, on?'],
  ['combatEnd', 'Fin du combat', 'End combat', 'recover?'],
  ['effectAdd', 'Ajouter un effet', 'Add an effect', 'name, rounds?, note?'],
  ['effectRemove', 'Retirer un effet', 'Remove an effect', 'id'],
  // 2.3 (J6) : jets enregistrés, formules avec références à la fiche (shared/savedrolls.js)
  ['rollSave', 'Enregistrer un jet (formule avec @dex, @maitrise…)', 'Save a roll (formula with @dex, @pb…)', 'name, expr, kind?: check|attack|damage|other, id?'],
  ['rollRemove', 'Retirer un jet enregistré', 'Remove a saved roll', 'id'],
  ['sessionStart', 'Début de session', 'Start a session', 'number, date?'],
  ['sessionEnd', 'Fin de session', 'End the session', ''],
  ['levelUp', 'Monter de niveau (PV fixes ou dé)', 'Level up (fixed or rolled HP)', 'classId?, subclass?, hp?: fixed|roll|number, roll?, hpMax?, level?'],
  ['setField', 'Modifier un champ de la fiche', 'Edit a sheet field', 'path, value'],
  // 2.0 (chantier B1)
  ['bonus', 'Bonus sourcé (ajout, modification, retrait ; bonus du MJ : option gm)', 'Sourced bonus (add, edit, remove; GM bonus: gm option)', 'op?: add|edit|remove, id?, target, value, label?, source?: gm|item|feat|other, note?, requires?: {equipped?, attuned?}, itemId?, perLevel?, perPb? (valeur × bonus de maîtrise / value × Proficiency Bonus)'],
  ['itemEquip', 'Équiper ou retirer un objet (armure, bouclier, arme, objet porté ; emplacement facultatif)', 'Equip or unequip an item (armor, Shield, weapon, worn item; optional slot)', 'id|query, on?, slot?: head|neck|shoulders|body|wrists|hands|waist|ring|feet|main|off|other'],
  ['armorLink', 'Relier l’armure de l’ancienne fiche au sac (objet équipé)', 'Link the old sheet’s armor to the bag (equipped item)', ''],
  ['itemCharges', 'Charges d’un objet', 'Item charges', 'id|query, op?: use|recover|set|reset, n?, value?, max?, reset?: manual|long'],
  ['throwWeapon', 'Lancer une arme (suivie pour le ramassage)', 'Throw a weapon (tracked for pick-up)', 'id|query, n?'],
  ['pickUp', 'Ramasser des armes lancées', 'Pick up thrown weapons', 'id|query, n?'],
  ['feature', 'Utiliser une aptitude du SRD (dépense, soins, PV temporaires, effet)', 'Use an SRD feature (spend, heal, Temporary HP, effect)', 'id, given?: number[], focus?, n?, cure?, target?: self|other, mode?: heal|harm, atInitiative?, form?, creature?'],
  ['stock', 'Réserve : ajouter ou retirer (pain +3)', 'Stock: add or remove (bread +3)', 'id|name, delta | set'],
  ['xp', 'Points d’expérience (ajout, correction, retrait d’une ligne)', 'Experience Points (add, correct, remove an entry)', 'amount, reason?, session?, by? | set | remove'],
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
  // opts.gm : action faite par le MJ de la campagne (seul cas où il écrit dans la fiche d'un joueur : bonus 'gm')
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

// ------------------------------------------------------------ reprise des données de Tobin HQ (et des sauvegardes « … HQ »)
// La conversion vit dans tobin.js (2.0, chantier B1) ; on la réexporte ici pour les anciens appels.
export { migrateTobin } from './tobin.js';

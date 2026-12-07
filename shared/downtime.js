/* 2.4 (lot 3, J1) : intermèdes entre les sorties. Module pur, partagé par le serveur (services/downtime.js) et le client
   (views/intermedes.js).

   Un intermède est une entrée « downtime » d'un joueur (visibilité gm : lui et les MJ), écrite seulement par les routes
   /downtime : le joueur déclare une activité pour un de ses personnages et une durée en jours de jeu, un MJ valide (en
   ajustant durée, coût, gain) ou refuse ; à la validation, le serveur applique les effets par les actions du moteur.

   Règles de référence (jamais de texte hors licence ouverte) :
   - 2024 (SRD 5.2.1, « Crafting Nonmagical Items ») : matières premières = moitié du prix (arrondi inférieur), durée =
     prix en po ÷ 10 jours de 8 heures (arrondi supérieur), un seul aide en principe (le temps se divise par le nombre
     d'artisans) ; Potion of Healing : Herbalism Kit, 25 po, 1 jour ; Spell Scroll : table « Spell Scroll Costs ».
     Les outils et ce qu'ils fabriquent viennent de la section « Tools » (CRAFT ci-dessous).
   - 2014 (SRD 5.1, « Downtime Activities ») : fabrication à 5 po de progrès par jour, matières = moitié de la valeur,
     chaque aide ajoute 5 po par jour ; formation (outil ou langue) : 250 jours à 1 po par jour ; recherche : 1 po par
     jour ; exercer un métier couvre un train de vie modeste.
   - Salaire de référence pour « Travailler » : celui d'un employé, dans les deux versions : table « Hirelings » du
     SRD 5.2.1 (p. 102 : Skilled hireling 2 GP per day, Untrained hireling 2 SP per day ; absente de web/data, vérifiée
     contre le PDF par test/shared/srd-pdf.test.js) et table « Services » des versions de 2014 (dans leurs données).
   - Ce que le SRD 5.2.1 ne règle pas (apprendre un outil ou une langue, chercher des rumeurs) reprend les valeurs du
     SRD 5.1 : règles maison par défaut, que le MJ ajuste dans les réglages de l'intermède (settings.downtime). */
import { rulesetOf } from './rulesets.js';

export const DT_ACTIVITIES = Object.freeze(['craft', 'learn', 'work', 'rumors', 'shop', 'other']);
export const DT_STATUS = Object.freeze(['pending', 'progress', 'done', 'rejected', 'cancelled']);
export const DT_RECIPES = Object.freeze(['item', 'potion', 'scroll']);
export const DT_LIMITS = Object.freeze({ days: 999, need: 9999, text: 1000, topic: 200, rumors: 5, rumor: 500, note: 500, shopLines: 20, maxCp: 1e8, helpers: 10, log: 50 });
/** Table « Spell Scroll Costs » du SRD 5.2.1 : [jours, po] par niveau de sort (0 = sort mineur). */
export const SCROLL_COSTS = Object.freeze([[1, 15], [1, 25], [3, 100], [5, 150], [10, 1000], [25, 1500], [40, 10000], [50, 12500], [60, 15000], [120, 50000]]);
/** Potion of Healing (SRD 5.2.1) : 25 po de matières, 1 jour, Herbalism Kit. */
export const POTION = Object.freeze({ days: 1, cp: 2500, tool: 'herbalism-kit' });

/** Réglages de l'intermède (valeurs numériques que le MJ peut changer) et bornes. */
export const DT_RULE_KEYS = Object.freeze(['craftGpPerDay', 'maxHelpers', 'learnDays', 'learnGpPerDay', 'researchGpPerDay', 'skilledCp', 'untrainedCp']);
export const DT_RULE_BOUNDS = Object.freeze({ craftGpPerDay: [1, 1000], maxHelpers: [0, 10], learnDays: [1, 999], learnGpPerDay: [0, 1000], researchGpPerDay: [0, 1000], skilledCp: [0, 100000], untrainedCp: [0, 100000] });
const DEFAULTS = Object.freeze({
  2024: Object.freeze({ craftGpPerDay: 10, maxHelpers: 1, learnDays: 250, learnGpPerDay: 1, researchGpPerDay: 1, skilledCp: 200, untrainedCp: 20, recipes: true }),
  2014: Object.freeze({ craftGpPerDay: 5, maxHelpers: 10, learnDays: 250, learnGpPerDay: 1, researchGpPerDay: 1, skilledCp: 200, untrainedCp: 20, recipes: false }),
});
/** Origine de chaque valeur par défaut : 'rules' (texte du SRD de la version) ou 'house' (règle maison du Grimoire). */
export const DT_SOURCES = Object.freeze({
  2024: Object.freeze({ craftGpPerDay: 'rules', maxHelpers: 'rules', learnDays: 'house', learnGpPerDay: 'house', researchGpPerDay: 'house', skilledCp: 'rules', untrainedCp: 'rules' }),
  2014: Object.freeze({ craftGpPerDay: 'rules', maxHelpers: 'house', learnDays: 'rules', learnGpPerDay: 'rules', researchGpPerDay: 'rules', skilledCp: 'rules', untrainedCp: 'rules' }),
});

const int = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));
const clampInt = (v, lo, hi, d) => { const n = int(v); return n === null ? d : Math.max(lo, Math.min(hi, n)); };
const str = (v, max = 200) => (v === undefined || v === null ? '' : String(v).trim().slice(0, max));

/** Édition de la campagne ('2014' | '2024') selon sa version de règles. */
export const dtEdition = (settings) => (rulesetOf(settings)?.edition === '2014' ? '2014' : '2024');
/** Valeurs par défaut d'une édition. */
export const dtDefaults = (edition) => DEFAULTS[edition === '2014' ? '2014' : '2024'];
/** Réglages propres au MJ, nettoyés (clés connues, entiers bornés) ; {} si rien. */
export function cleanDtRules(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const k of DT_RULE_KEYS) {
    if (v[k] === undefined || v[k] === null || v[k] === '') continue;
    const n = int(v[k]);
    if (n === null) continue;
    const [lo, hi] = DT_RULE_BOUNDS[k];
    out[k] = Math.max(lo, Math.min(hi, n));
  }
  return out;
}
/** Règles de l'intermède d'une campagne : valeurs par défaut de l'édition, puis réglages du MJ. */
export function dtRules(settings) {
  const edition = dtEdition(settings);
  const own = cleanDtRules(settings?.downtime);
  return { edition, ...dtDefaults(edition), ...own, custom: Object.keys(own) };
}

/** Plan de fabrication : { needDays, materialsCp }. o : { recipe, priceCp, helpers, spellLevel }. */
export function craftPlan(o = {}, rules = dtRules({})) {
  const recipe = DT_RECIPES.includes(o.recipe) ? o.recipe : 'item';
  if (recipe === 'potion') return { needDays: POTION.days, materialsCp: POTION.cp };
  if (recipe === 'scroll') {
    const [days, gp] = SCROLL_COSTS[clampInt(o.spellLevel, 0, 9, 1)];
    return { needDays: days, materialsCp: gp * 100 };
  }
  const price = clampInt(o.priceCp, 0, DT_LIMITS.maxCp, 0);
  const helpers = clampInt(o.helpers, 0, rules.maxHelpers, 0);
  const perDay = Math.max(1, rules.craftGpPerDay) * 100 * (1 + helpers);
  return { needDays: Math.max(1, Math.ceil(price / perDay)), materialsCp: Math.floor(price / 2) };
}

/** Argent d'une étape de `days` jours : { costCp, earnedCp } (estimation ; le MJ ajuste à la validation). */
export function stepMoney(d = {}, rules = dtRules({}), days = d.ask) {
  const n = clampInt(days, 0, DT_LIMITS.days, 0);
  switch (d.activity) {
    case 'craft': return { costCp: (int(d.done) || 0) === 0 ? clampInt(d.materialsCp, 0, DT_LIMITS.maxCp, 0) : 0, earnedCp: 0 };
    case 'learn': return { costCp: n * rules.learnGpPerDay * 100, earnedCp: 0 };
    case 'work': return { costCp: 0, earnedCp: n * (d.skilled ? rules.skilledCp : rules.untrainedCp) };
    case 'rumors': return { costCp: n * rules.researchGpPerDay * 100, earnedCp: 0 };
    default: return { costCp: 0, earnedCp: 0 };
  }
}
/** Activités qui avancent en plusieurs étapes jusqu'à un nombre de jours (fabriquer, apprendre). */
export const hasProgress = (activity) => activity === 'craft' || activity === 'learn';
/** Avancement : { done, need, left, pct } (need null sans objectif de jours). */
export function dtProgress(d = {}) {
  const done = Math.max(0, int(d.done) || 0);
  const need = hasProgress(d.activity) ? Math.max(1, int(d.need) || 1) : null;
  return { done, need, left: need === null ? null : Math.max(0, need - done), pct: need === null ? null : Math.min(100, Math.round((done / need) * 100)) };
}

/** Nom d'un objet ou d'une chose dans une langue. */
const nameIn = (o, lang) => str(lang === 'en' ? o?.nameEn || o?.name : o?.name || o?.nameEn, 120);
/** Titre d'un intermède dans une langue (même règle partout : liste, notification, historique de la fiche). */
export function dtTitle(d = {}, lang = 'fr') {
  const en = lang === 'en';
  switch (d.activity) {
    case 'craft': return en ? `Craft: ${nameIn(d.item, lang) || '?'}` : `Fabriquer : ${nameIn(d.item, lang) || '?'}`;
    case 'learn': return en ? `Learn: ${nameIn(d.learn, lang) || '?'}` : `Apprendre : ${nameIn(d.learn, lang) || '?'}`;
    case 'work': return d.skilled ? (en ? 'Work (skilled trade)' : 'Travailler (métier qualifié)') : (en ? 'Work' : 'Travailler');
    case 'rumors': return d.topic ? `${en ? 'Look for rumours:' : 'Chercher des rumeurs :'} ${str(d.topic, 80)}` : (en ? 'Look for rumours' : 'Chercher des rumeurs');
    case 'shop': return d.shopName ? `${en ? 'Shopping:' : 'Achats :'} ${str(d.shopName, 80)}` : (en ? 'Shopping' : 'Achats');
    default: return str(d.text, 80) || (en ? 'Other activity' : 'Autre activité');
  }
}

// ------------------------------------------------------------ outils de fabrication (SRD 5.2.1, section « Tools »)
/**
 * Ce que fabrique chaque outil : noms anglais des objets, et familles (armes de mêlée ou à distance, armures).
 * @type {Readonly<Record<string, { items?: string[], melee?: { except?: string[] }, ranged?: { except?: string[] }, armor?: { kinds: string[], except?: string[] } }>>}
 */
export const CRAFT = Object.freeze({
  'alchemists-supplies': { items: ['Acid', "Alchemist's Fire", 'Component Pouch', 'Oil', 'Paper', 'Perfume'] },
  'brewers-supplies': { items: ['Antitoxin'] },
  'calligraphers-supplies': { items: ['Ink', 'Spell Scroll'] },
  'carpenters-tools': { items: ['Club', 'Greatclub', 'Quarterstaff', 'Barrel', 'Chest', 'Ladder', 'Pole', 'Portable Ram', 'Torch'] },
  'cartographers-tools': { items: ['Map'] },
  'cobblers-tools': { items: ["Climber's Kit"] },
  'cooks-utensils': { items: ['Rations'] },
  'glassblowers-tools': { items: ['Glass Bottle', 'Magnifying Glass', 'Spyglass', 'Vial'] },
  'jewelers-tools': { items: ['Arcane Focus', 'Holy Symbol'] },
  'leatherworkers-tools': { items: ['Sling', 'Whip', 'Hide Armor', 'Leather Armor', 'Studded Leather Armor', 'Backpack', 'Crossbow Bolt Case', 'Map or Scroll Case', 'Parchment', 'Pouch', 'Quiver', 'Waterskin'] },
  'masons-tools': { items: ['Block and Tackle'] },
  'painters-supplies': { items: ['Druidic Focus', 'Holy Symbol'] },
  'potters-tools': { items: ['Jug', 'Lamp'] },
  'smiths-tools': { melee: { except: ['Club', 'Greatclub', 'Quarterstaff', 'Whip'] }, armor: { kinds: ['Medium Armor', 'Heavy Armor'], except: ['Hide Armor'] }, items: ['Ball Bearings', 'Bucket', 'Caltrops', 'Chain', 'Crowbar', 'Firearm Bullets', 'Grappling Hook', 'Iron Pot', 'Iron Spikes', 'Sling Bullets'] },
  'tinkers-tools': { items: ['Musket', 'Pistol', 'Bell', 'Bullseye Lantern', 'Flask', 'Hooded Lantern', 'Hunting Trap', 'Lock', 'Manacles', 'Mirror', 'Shovel', 'Signal Whistle', 'Tinderbox'] },
  'weavers-tools': { items: ['Padded Armor', 'Basket', 'Bedroll', 'Blanket', 'Fine Clothes', 'Net', 'Robe', 'Rope', 'Sack', 'String', 'Tent', "Traveler's Clothes"] },
  'woodcarvers-tools': { ranged: { except: ['Pistol', 'Musket', 'Sling'] }, items: ['Club', 'Greatclub', 'Quarterstaff', 'Arcane Focus', 'Arrows', 'Bolts', 'Druidic Focus', 'Ink Pen', 'Needles'] },
  'disguise-kit': { items: ['Costume'] },
  'herbalism-kit': { items: ['Antitoxin', 'Candle', "Healer's Kit", 'Potion of Healing'] },
  'poisoners-kit': { items: ['Basic Poison'] },
});
const nrm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
/** Noms possibles d'un objet du SRD : « Case, Map or Scroll » se lit aussi « Map or Scroll Case », « Spell Scroll (Level 1) » → « Spell Scroll ». */
function namesOf(rec) {
  const n = String(rec?.n || rec?.nameEn || rec?.name || '');
  const out = new Set([nrm(n), nrm(n.replace(/\s*\(.*\)\s*$/, ''))]);
  const m = /^([^,]+),\s*(.+)$/.exec(n);
  if (m) out.add(nrm(`${m[2]} ${m[1]}`));
  return out;
}
const catsOf = (rec) => (Array.isArray(rec?.cat) ? rec.cat : [rec?.cat]).filter(Boolean).map(String);
const FAMILY = { 'Arcane Focus': 'Arcane Foci', 'Holy Symbol': 'Holy Symbols', 'Druidic Focus': 'Druidic Foci' };
/** Outils (identifiants de shared/rules/tools.js) qui fabriquent un objet du SRD ({ n, cat }) ; [] si aucun connu. */
export function craftTools(rec) {
  if (!rec) return [];
  const names = namesOf(rec);
  const cats = catsOf(rec);
  const has = (list) => (list || []).some((x) => names.has(nrm(x)) || (FAMILY[x] && cats.includes(FAMILY[x])));
  const out = [];
  for (const [id, c] of Object.entries(CRAFT)) {
    let ok = has(c.items);
    if (!ok && c.melee && cats.includes('Melee Weapons') && !has(c.melee.except)) ok = true;
    if (!ok && c.ranged && cats.includes('Ranged Weapons') && !has(c.ranged.except)) ok = true;
    if (!ok && c.armor && c.armor.kinds.some((k) => cats.includes(k)) && !has(c.armor.except)) ok = true;
    if (ok) out.push(id);
  }
  return out;
}
/** Vrai si la fiche maîtrise l'outil (ligne de sheet.tools par identifiant ou par nom, maîtrise ≥ 1). */
export function knowsTool(sheet, toolId, names = []) {
  const want = new Set([toolId, ...names].filter(Boolean).map(nrm));
  return (Array.isArray(sheet?.tools) ? sheet.tools : []).some((t) => (Number(t?.prof) || 0) >= 1 && [t.id, t.name, t.nameEn, t.fr, t.en].some((x) => x && want.has(nrm(x))));
}
/** Vrai si la fiche parle déjà la langue (noms anglais ou français). */
export function knowsLanguage(sheet, names = []) {
  const want = new Set(names.filter(Boolean).map(nrm));
  return (Array.isArray(sheet?.languages) ? sheet.languages : []).some((x) => want.has(nrm(typeof x === 'object' ? x?.name || x?.en : x)));
}

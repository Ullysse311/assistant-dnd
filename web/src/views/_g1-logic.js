/* Chantier G1 « Personnage » : logique pure (sans DOM ni API), testée par test/web/g1.test.js.
   - propositions du moteur (msgs[].offer) : offersOf ;
   - objets v2 : saisie du formulaire → arguments de itemAdd / itemUpdate (itemArgs), valeur dans une autre pièce,
     objet d'une fiche « objet » du wiki ou d'une ligne de butin (itemFromEntry, itemFromLoot), objet du SRD
     (srdItemArgs, srdSearch) ;
   - bonus : cibles proposées (bonusTargets), libellé d'un bonus, conditions (équipé / harmonisé) ;
   - détail des calculs (explainRows) : CA, vitesse, initiative, PV max, sauvegardes, DD et attaque de sort ;
   - réserves : jauge (stockGauge) ; port (carryInfo).
   Aucune règle de jeu ici : les chiffres viennent de derive() ; un objet maison n'a que les effets déclarés. */
import {
  ITEM_CATEGORIES, COINS, DAMAGE_TYPES, ABILITIES, SKILLS, WEAPONS, ARMOR_RULES, srdWeapon, srdArmor, explain,
} from '../../../shared/rules/index.js';
import { dist, distNum, usesFeet } from '../core/units.js'; // J-08 : distances selon la préférence du compte

const CAT_IDS = new Set(ITEM_CATEGORIES.map((c) => c.id));
const COIN_CP = Object.fromEntries(COINS.map((c) => [c.id, c.cp]));
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const numOrNull = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(String(v).replace(',', '.'))) ? null : Number(String(v).replace(',', '.')));
const nrm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, ' ').replace(/[^a-z0-9+]+/g, ' ').trim();

// ------------------------------------------------------------ propositions du moteur
/**
 * Propositions d'une réponse du moteur : messages { code: 'offer-…', m, offer: { action, args } }. Les autres messages
 * qui portent une action (rappels « hint-… ») restent du texte : rien n'est proposé sans question.
 * Renvoie [{ code, text, action, args }].
 */
export function offersOf(msgs) {
  return (Array.isArray(msgs) ? msgs : []).filter((m) => m && m.offer && typeof m.offer.action === 'string' && /^offer-/.test(String(m.code || '')))
    .map((m) => ({ code: String(m.code), text: str(m.m), action: m.offer.action, args: m.offer.args && typeof m.offer.args === 'object' ? { ...m.offer.args } : {} }));
}
/** Codes d'erreur du moteur qui demandent une confirmation (l'action est rejouée avec confirm: true). */
export const CONFIRM_CODES = Object.freeze(['hp-full', 'points-capped']);

// ------------------------------------------------------------ pièces et poids
/** Valeur en po d'un montant dans une pièce (« 5 », 'sp' → 0,5 po). */
export function toGp(amount, unit = 'gp') {
  const n = numOrNull(amount);
  if (n === null) return null;
  return Math.round((n * (COIN_CP[unit] || 100)) / 100 * 10000) / 10000;
}
/** Meilleure pièce pour afficher une valeur en po : [montant, pièce] (0,5 po → [5, 'sp'] ; 0,03 po → [3, 'cp']). */
export function bestUnit(gp) {
  const v = Number(gp);
  if (!Number.isFinite(v) || v <= 0) return [v || 0, 'gp'];
  if (Number.isInteger(Math.round(v * 10000) / 10000)) return [v, 'gp'];
  const sp = Math.round(v * 10 * 1000) / 1000;
  if (Number.isInteger(sp)) return [sp, 'sp'];
  return [Math.round(v * 100 * 100) / 100, 'cp'];
}
/** Poids lisible (« 3 lb », « 0,5 lb »). */
export const fmtWeight = (lb, lang = 'fr') => `${String(Math.round((Number(lb) || 0) * 100) / 100).replace('.', lang === 'en' ? '.' : ',')} lb`;
/**
 * Port (SRD 5.2.1 p. 178, « Carrying Capacity ») : derive().carry → { weight, capacity, pct, tone } ; tone 'bad' au-delà
 * de la capacité, 'warn' à partir de 80 % (simple repère visuel : la règle ne parle que de la capacité).
 */
/** Munitions vendues par lot (SRD 5.2.1, table « Adventuring Gear » : « Arrows (20) » 1 lb…) : poids d'une pièce. */
export const AMMO_BUNDLE = Object.freeze({ arrows: 20, bolts: 20, 'sling-bullets': 20, 'firearm-bullets': 10, needles: 50 });
export function srdUnitWeight(rec) {
  const w = numOrNull(rec?.w);
  return w === null ? null : Math.round((w / (AMMO_BUNDLE[rec.id] || 1)) * 1000) / 1000;
}
/** Nom simplifié pour rapprocher un objet saisi d'un objet du SRD : minuscules, sans accents, sans parenthèses. */
export const plainName = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\(.*?\)/g, '').replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
/**
 * Objets du sac sans poids (fiches 1.x, imports) : ceux dont le nom correspond exactement à un équipement du SRD
 * reçoivent son poids (proposé, jamais écrit d'office) ; les autres sont comptés comme « poids inconnu » (QA J-02).
 * index : Map plainName → objet du SRD. Retour : { fill: [{ id, weight, qty }], extra (lb), unknown (nombre d'objets) }.
 */
export function missingWeights(inventory, index) {
  const fill = []; let extra = 0, unknown = 0;
  for (const it of inventory || []) {
    if (!it || (it.weight !== undefined && it.weight !== null && it.weight !== '')) continue;
    const rec = index && [it.nameEn, it.name].map(plainName).map((k) => index.get(k)).find(Boolean);
    const w = rec ? srdUnitWeight(rec) : null;
    if (w === null) { unknown++; continue; }
    fill.push({ id: it.id, weight: w, qty: Number(it.qty) || 0 });
    extra += w * (Number(it.qty) || 0);
  }
  return { fill, extra: Math.round(extra * 100) / 100, unknown };
}
export function carryInfo(carry) {
  const w = Number(carry?.weight) || 0, cap = Number(carry?.capacity) || 0;
  const pct = cap ? Math.round((100 * w) / cap) : 0;
  return { weight: w, capacity: cap, drag: Number(carry?.drag) || 0, pct, tone: cap && w > cap ? 'bad' : pct >= 80 ? 'warn' : '' };
}

// ------------------------------------------------------------ objets v2 : formulaire → arguments du moteur
export const RARITIES = Object.freeze(['common', 'uncommon', 'rare', 'very-rare', 'legendary', 'artifact', 'varies']);
export const ARMOR_TYPES = Object.freeze(['light', 'medium', 'heavy', 'shield']);
export const PROP_IDS = Object.freeze(['finesse', 'light', 'heavy', 'thrown', 'ammunition', 'versatile', 'two-handed', 'reach', 'loading']);
export const MASTERY_IDS = Object.freeze(['cleave', 'graze', 'nick', 'push', 'sap', 'slow', 'topple', 'vex']);
const DIE = /^(\d+d\d+|\d+)$/i;

/**
 * Valeurs du formulaire d'objet (chaînes et cases) → champs v2 pour itemAdd / itemUpdate.
 * v : { name, nameEn?, qty, cat, value, unit, weight, desc, note, tracked, rarity, attunement, chargesOn, chargesMax,
 *   chargesValue, chargesReset, isWeapon, wDie, wVersatile, wType, wProps: [], wCategory, wKind, wRange, wMastery, wMagic,
 *   wAbility, isArmor, aType, aBase, aMaxDex, aStr, aStealth, aMagic, bonuses: [{ target, value, label, when, scale?, source? }] }.
 * o.update : vrai pour itemUpdate (un bloc décoché vaut null, ce qui l'efface).
 * Renvoie { args, errors: [codes] }.
 */
export function itemArgs(v, { update = false } = {}) {
  const errors = [];
  const a = {};
  a.name = str(v.name).slice(0, 80);
  if (!a.name) errors.push('name');
  if (str(v.nameEn)) a.nameEn = str(v.nameEn).slice(0, 80);
  const qty = numOrNull(v.qty);
  a.qty = qty === null ? 1 : Math.trunc(qty);
  if (!(a.qty >= 0 && a.qty <= 9999) || (!update && a.qty < 1)) errors.push('qty');
  a.cat = CAT_IDS.has(v.cat) ? v.cat : 'misc';
  const val = toGp(v.value, v.unit || 'gp');
  if (val !== null && val < 0) errors.push('value');
  if (val !== null) a.value = val; else if (update) a.value = null;
  const w = numOrNull(v.weight);
  if (w !== null && w < 0) errors.push('weight');
  if (w !== null) a.weight = w; else if (update) a.weight = null;
  a.desc = str(v.desc).slice(0, 4000);
  if (!a.desc && !update) delete a.desc;
  a.note = str(v.note).slice(0, 500);
  a.tracked = !!v.tracked;
  if (RARITIES.includes(v.rarity)) a.rarity = v.rarity; else if (update) a.rarity = null;
  a.attunement = !!v.attunement;
  if (!a.attunement && !update) delete a.attunement;
  if (v.chargesOn) {
    const mx = Math.trunc(numOrNull(v.chargesMax) ?? 0);
    if (!(mx >= 1 && mx <= 999)) errors.push('charges');
    const cur = numOrNull(v.chargesValue);
    a.charges = { max: mx, value: cur === null ? mx : Math.max(0, Math.min(mx, Math.trunc(cur))), reset: v.chargesReset === 'long' ? 'long' : 'manual' };
  } else if (update) a.charges = null;
  if (v.isWeapon) {
    const die = str(v.wDie).replace(/\s+/g, '').toLowerCase() || '1d4';
    if (!DIE.test(die)) errors.push('die');
    const vers = str(v.wVersatile).replace(/\s+/g, '').toLowerCase();
    if (vers && !DIE.test(vers)) errors.push('versatile');
    const props = (Array.isArray(v.wProps) ? v.wProps : []).filter((p) => PROP_IDS.includes(p));
    if (vers && !props.includes('versatile')) props.push('versatile');
    const magic = Math.trunc(numOrNull(v.wMagic) ?? 0);
    if (magic < -10 || magic > 10) errors.push('magic');
    a.weapon = {
      die, ...(vers ? { versatile: vers } : {}), dmgType: DAMAGE_TYPES.some((d) => d.id === v.wType) ? v.wType : str(v.wType).slice(0, 30),
      props, category: v.wCategory === 'martial' ? 'martial' : 'simple', kind: v.wKind === 'ranged' ? 'ranged' : 'melee',
      ...(str(v.wRange) ? { range: str(v.wRange).slice(0, 20) } : {}), ...(MASTERY_IDS.includes(v.wMastery) ? { mastery: v.wMastery } : {}),
      ...(magic ? { magic } : {}), ...(['str', 'dex'].includes(v.wAbility) ? { ability: v.wAbility } : {}),
      ...(v.wSrd ? { srd: str(v.wSrd) } : {}),
    };
  } else if (update || v.isWeapon === false) a.weapon = null;
  if (v.isArmor) {
    const type = ARMOR_TYPES.includes(v.aType) ? v.aType : 'light';
    const base = Math.trunc(numOrNull(v.aBase) ?? (type === 'shield' ? 2 : 10));
    if (!(base >= 0 && base <= 30)) errors.push('base');
    const md = numOrNull(v.aMaxDex);
    const st = Math.trunc(numOrNull(v.aStr) ?? 0);
    const magic = Math.trunc(numOrNull(v.aMagic) ?? 0);
    if (magic < -10 || magic > 10) errors.push('magic');
    a.armor = { type, base, ...(md !== null && type !== 'heavy' && type !== 'shield' ? { maxDex: Math.max(0, Math.min(10, Math.trunc(md))) } : {}),
      ...(st > 0 ? { str: Math.min(30, st) } : {}), ...(v.aStealth ? { stealth: true } : {}), ...(magic ? { magic } : {}), ...(v.aSrd ? { srd: str(v.aSrd) } : {}) };
  } else if (update || v.isArmor === false) a.armor = null;
  const bonuses = [];
  for (const b of Array.isArray(v.bonuses) ? v.bonuses : []) {
    const target = str(b.target);
    if (!target) continue;
    const isRes = target.startsWith('resist.');
    const raw = str(b.value).replace(/\s+/g, '');
    let value;
    if (isRes) value = 1;
    else if (target === 'damage' && /^\+?\d*d\d+$/i.test(raw)) value = raw.replace(/^\+/, '').toLowerCase();
    else {
      const n = numOrNull(raw);
      if (n === null || !Number.isInteger(n) || n === 0) { errors.push('bonus'); continue; }
      value = n;
    }
    const when = ['always', 'equipped', 'attuned', 'both'].includes(b.when) ? b.when : 'equipped';
    const requires = when === 'equipped' ? { equipped: true } : when === 'attuned' ? { attuned: true } : when === 'both' ? { equipped: true, attuned: true } : {};
    // 4.0.2 : un bonus « par niveau » ou « × bonus de maîtrise » (et sa source « don ») garde son calcul quand on modifie l'objet
    const scale = typeof value === 'number' ? (b.scale === 'level' ? { perLevel: true } : b.scale === 'pb' ? { perPb: true } : {}) : {};
    bonuses.push({ target, value, ...scale, ...(b.source === 'feat' ? { source: 'feat' } : {}), ...(str(b.label) ? { label: str(b.label).slice(0, 80) } : {}), requires, ...(b.id ? { id: str(b.id) } : {}) });
  }
  a.bonuses = bonuses;
  return { args: a, errors: [...new Set(errors)] };
}
/** Condition d'un bonus d'objet pour le formulaire : 'always' | 'equipped' | 'attuned' | 'both'. */
export function bonusWhen(b) {
  const e = !!b?.requires?.equipped, t = !!b?.requires?.attuned;
  return e && t ? 'both' : e ? 'equipped' : t ? 'attuned' : 'always';
}
/** Valeurs du formulaire pour un objet existant (inverse de itemArgs). bonuses : bonus liés à l'objet (hors MJ). */
export function itemFormValues(it, bonuses = [], lang = 'fr') {
  const [amount, unit] = it?.value !== undefined && it?.value !== null ? bestUnit(it.value) : ['', 'gp'];
  const w = it?.weapon || null, ar = it?.armor || null;
  return {
    name: lang === 'en' ? it?.nameEn || it?.name || '' : it?.name || it?.nameEn || '', nameEn: it?.nameEn || '', qty: it?.qty ?? 1, cat: it?.cat || 'misc',
    value: amount === 0 && unit === 'gp' && !it?.value ? '' : amount, unit, weight: it?.weight ?? '', desc: it?.desc || '', note: it?.note || '', tracked: !!it?.tracked,
    rarity: it?.rarity || '', attunement: !!it?.attunement,
    chargesOn: !!it?.charges, chargesMax: it?.charges?.max ?? '', chargesValue: it?.charges?.value ?? '', chargesReset: it?.charges?.reset || 'manual',
    isWeapon: !!w, wDie: w?.die || '', wVersatile: w?.versatile || '', wType: w?.dmgType || '', wProps: w?.props || [], wCategory: w?.category || 'simple',
    wKind: w?.kind || 'melee', wRange: w?.range || '', wMastery: w?.mastery || '', wMagic: w?.magic || '', wAbility: w?.ability || '', wSrd: w?.srd || '',
    isArmor: !!ar, aType: ar?.type || 'light', aBase: ar?.base ?? '', aMaxDex: ar?.maxDex ?? '', aStr: ar?.str || '', aStealth: !!ar?.stealth, aMagic: ar?.magic || '', aSrd: ar?.srd || '',
    bonuses: (bonuses || []).map((b) => ({ id: b.id, target: b.target, value: b.value, label: b.label || '', when: bonusWhen(b), ...(bonusScale(b) !== 'fixed' ? { scale: bonusScale(b) } : {}), ...(b.source === 'feat' ? { source: 'feat' } : {}) })),
  };
}
/** Profil d'arme ou d'armure du SRD par son nom (pour pré-remplir le formulaire) : { weapon } | { armor } | null. */
export function srdGearProfile(name) {
  const w = srdWeapon(name);
  if (w) return { weapon: { srd: w.id, die: w.die, ...(w.versatile ? { versatile: w.versatile } : {}), dmgType: w.type, props: [...w.props], category: w.cat, kind: w.kind, ...(w.range ? { range: w.range } : {}), mastery: w.mastery } };
  const a = srdArmor(name);
  if (a) return { armor: { srd: a.id, type: a.type, base: a.base, ...(a.type === 'medium' ? { maxDex: 2 } : {}), ...(a.str ? { str: a.str } : {}), ...(a.stealth ? { stealth: true } : {}) } };
  return null;
}

// ------------------------------------------------------------ objets de la campagne (fiche « objet » du wiki, butin)
/** Texte d'une fiche du wiki sans la syntaxe des liens internes ([[entry:ID|Nom]] → Nom). */
export const plainLinks = (s) => String(s || '').replace(/\[\[entry:[A-Za-z0-9_-]+\|([^\]]+)\]\]/g, '$1').replace(/\[\[entry:[A-Za-z0-9_-]+\]\]/g, '').replace(/\[\[([^\]|]+)\]\]/g, '$1');
/**
 * Objet du sac (arguments de itemAdd) d'après une fiche « objet » du wiki (type 'item', chantier H) :
 * données structurées dans entry.data.item (mêmes formes que les objets v2 du moteur), description = entry.body,
 * nom anglais facultatif dans entry.data.nameEn. Seuls les effets DÉCLARÉS sur la fiche sont repris.
 */
export function itemFromEntry(entry, { qty = 1 } = {}) {
  const d = entry?.data && typeof entry.data === 'object' ? entry.data : {};
  const src = d.item && typeof d.item === 'object' ? d.item : d;
  const out = { name: str(entry?.title).slice(0, 80) || '?', qty: Math.max(1, Math.trunc(Number(qty) || 1)) };
  if (str(d.nameEn || src.nameEn)) out.nameEn = str(d.nameEn || src.nameEn).slice(0, 80);
  out.cat = CAT_IDS.has(src.cat) ? src.cat : src.weapon ? 'weapon' : src.armor ? 'armor' : (RARITIES.includes(src.rarity) || d.magic) ? 'magic' : 'gear';
  if (RARITIES.includes(src.rarity)) out.rarity = src.rarity;
  if (src.attunement === true) out.attunement = true;
  const w = numOrNull(src.weight); if (w !== null && w >= 0) out.weight = w;
  const v = numOrNull(src.value); if (v !== null && v >= 0) out.value = v;
  const ch = src.charges;
  const mx = Math.trunc(numOrNull(typeof ch === 'object' && ch ? ch.max : ch) ?? 0);
  if (mx > 0) out.charges = { max: mx, value: mx, reset: ch?.reset === 'long' ? 'long' : 'manual' };
  if (src.weapon && typeof src.weapon === 'object') out.weapon = { ...src.weapon };
  if (src.armor && typeof src.armor === 'object') out.armor = { ...src.armor };
  const bonuses = (Array.isArray(src.bonuses) ? src.bonuses : []).filter((b) => b && b.target && b.value !== undefined && b.value !== '' && b.value !== 0)
    .map((b) => ({ target: String(b.target), value: b.value, ...(b.label ? { label: str(b.label).slice(0, 80) } : {}), ...(b.requires && typeof b.requires === 'object' ? { requires: { ...b.requires } } : {}) }));
  if (bonuses.length) out.bonuses = bonuses;
  const desc = [plainLinks(entry?.body).trim(), str(src.attunementNote || d.attunementNote)].filter(Boolean).join('\n\n');
  if (desc) out.desc = desc.slice(0, 4000);
  if (entry?.id) out.entryId = String(entry.id);
  return out;
}
/**
 * Ligne de butin (entrée 'loot', data.items[i]) : { entryId } (objet maison lié : la fiche du wiki fait foi) ou les
 * arguments de itemAdd (nom, quantité, valeur, catégorie ; entryId = le butin). null si la ligne n'existe pas.
 */
export function itemFromLoot(loot, i, { qty } = {}) {
  const row = loot?.data?.items?.[Number(i)];
  if (!row || !str(row.name)) return null;
  const n = Math.max(1, Math.trunc(Number(qty ?? row.qty) || 1));
  if (str(row.entryId)) return { entryId: str(row.entryId), qty: n, fromLoot: loot.id };
  const out = { name: str(row.name).slice(0, 80), qty: n, cat: row.magic ? 'magic' : 'treasure', entryId: String(loot.id) };
  const v = numOrNull(row.value); if (v !== null && v >= 0) out.value = v;
  return out;
}

// ------------------------------------------------------------ objets du SRD (autocomplétion)
const EQUIP_CAT = [
  [/weapon/i, 'weapon'], [/armor|shield/i, 'armor'], [/ammunition/i, 'ammo'], [/tools|gaming|instrument/i, 'tool'],
];
const CONSUMABLE = new Set(['acid', 'alchemists-fire', 'antitoxin', 'oil', 'rations', 'holy-water', 'basic-poison', 'potion-of-healing', 'caltrops', 'ball-bearings', 'candle', 'torch', 'paper', 'parchment']);
const RARITY_OF = (s) => {
  const n = nrm(s);
  if (!n) return '';
  if (/[(),]| or /.test(String(s))) return 'varies';
  return { common: 'common', uncommon: 'uncommon', rare: 'rare', 'very rare': 'very-rare', legendary: 'legendary', artifact: 'artifact', varies: 'varies' }[n] || '';
};
/**
 * Objet du SRD (équipement : srd-equipement.json ; objet magique : srd-objets.json) → arguments de itemAdd :
 * nom (FR et EN), catégorie, poids, valeur en po, profil d'arme ou d'armure, rareté et harmonisation des objets magiques,
 * description (texte du SRD). Les effets des objets magiques ne sont pas devinés : le joueur les déclare s'il le souhaite.
 */
export function srdItemArgs(rec, kind = 'equip', lang = 'fr') {
  if (!rec) return null;
  const en = str(rec.n), fr = str(rec.fr) || en;
  // nom français et nom anglais (le sac montre l'un ou l'autre selon la langue de chacun) ; lang : réservé
  const out = { name: lang === 'en' && !str(rec.fr) ? en : fr, nameEn: en, qty: 1 };
  if (kind === 'magic') {
    out.cat = /potion/i.test(rec.cat) || /^potion/i.test(en) ? 'consumable' : 'magic';
    const r = RARITY_OF(rec.rar); if (r) out.rarity = r;
    if (rec.att) out.attunement = true;
  } else {
    const cats = Array.isArray(rec.cat) ? rec.cat.join(' ') : String(rec.cat || '');
    out.cat = CONSUMABLE.has(rec.id) ? 'consumable' : (EQUIP_CAT.find(([re]) => re.test(cats)) || [null, 'gear'])[1];
    const w = srdUnitWeight(rec); if (w !== null) out.weight = w; // munitions : poids d'une pièce, pas du lot de 20
    const v = toGp(rec.q, rec.u || 'gp'); if (v !== null) out.value = v;
    const prof = srdGearProfile(en);
    if (prof && (out.cat === 'weapon' || out.cat === 'armor')) Object.assign(out, prof);
  }
  const d = str(rec.d);
  if (d && d.length <= 1500) out.desc = d;
  return out;
}
/** Recherche dans une liste du SRD (noms EN et FR, sans accents) : les débuts de nom d'abord. Renvoie [{ rec, score }]. */
export function srdSearch(list, q, limit = 8) {
  const n = nrm(q);
  if (n.length < 2) return [];
  const out = [];
  for (const rec of Array.isArray(list) ? list : []) {
    const names = [nrm(rec.n), nrm(rec.fr)].filter(Boolean);
    let score = null;
    if (names.some((x) => x === n)) score = 0;
    else if (names.some((x) => x.startsWith(n))) score = 1;
    else if (names.some((x) => x.split(' ').some((wd) => wd.startsWith(n)))) score = 2;
    else if (names.some((x) => x.includes(n))) score = 3;
    if (score !== null) out.push({ rec, score });
  }
  return out.sort((a, b) => a.score - b.score || String(a.rec.n).length - String(b.rec.n).length).slice(0, limit);
}

// ------------------------------------------------------------ bonus
const deFr = (fr) => (/^[aeiouyàâéèêîôûh]/i.test(String(fr || '')) ? `d’${fr}` : `de ${fr}`);
/** Libellé d'une cible de bonus : { en, fr } (sauvegardes, compétences, passives et résistances nommées en entier). */
export function bonusTargetLabel(t) {
  const [k, p] = String(t || '').split('.');
  const simple = {
    speed: ['Speed', 'Vitesse'], ac: ['Armor Class', 'Classe d’armure'], init: ['Initiative', 'Initiative'], hpMax: ['Hit Point maximum', 'PV maximum'],
    attack: ['Weapon attack rolls', 'Jets d’attaque d’arme'], damage: ['Weapon damage', 'Dégâts d’arme'], saves: ['All saving throws', 'Tous les jets de sauvegarde'],
    spellDc: ['Spell save DC', 'DD des sorts'], spellAttack: ['Spell attack', 'Attaque de sort'],
  }[t];
  if (simple) return { en: simple[0], fr: simple[1] };
  if (k === 'save') { const a = ABILITIES.find((x) => x.id === p); if (a) return { en: `${a.en} saving throw`, fr: `Sauvegarde ${deFr(a.fr)}` }; }
  if (k === 'skill') { const s = SKILLS.find((x) => x.id === p); if (s) return { en: s.en, fr: s.fr, term: true }; }
  if (k === 'passive') { const s = SKILLS.find((x) => x.id === p); if (s) return { en: `Passive ${s.en}`, fr: `${s.fr} passive` }; }
  if (k === 'resist') { const d = DAMAGE_TYPES.find((x) => x.id === p); if (d) return { en: `Resistance to ${d.en} damage`, fr: `Résistance aux dégâts ${d.fr === 'Acide' ? 'd’acide' : `de ${d.fr.toLowerCase()}`}` }; }
  return { en: String(t || ''), fr: String(t || '') };
}
/** Cibles proposées dans l'éditeur, par groupe : [{ group, items: [[id, { en, fr }]] }]. */
export function bonusTargets() {
  const L = (id) => [id, bonusTargetLabel(id)];
  return [
    { group: 'main', items: ['ac', 'speed', 'init', 'hpMax', 'attack', 'damage', 'saves', 'spellDc', 'spellAttack'].map(L) },
    { group: 'save', items: ABILITIES.map((a) => L(`save.${a.id}`)) },
    { group: 'skill', items: SKILLS.map((s) => L(`skill.${s.id}`)) },
    { group: 'passive', items: ['perception', 'insight', 'investigation'].map((x) => L(`passive.${x}`)) },
    { group: 'resist', items: DAMAGE_TYPES.map((d) => L(`resist.${d.id}`)) },
  ];
}
/**
 * 4.0.2 : précision d'un bonus qui suit le niveau : « par niveau (soit +10) », « × bonus de maîtrise (soit +3) » ; '' sinon.
 * t : fonction de traduction (clés n5.bon.*) ; b.effective (derive) donne la valeur du moment quand elle est connue.
 */
export function bonusScaleText(b, t) {
  if (!b || typeof b.value !== 'number' || (!b.perLevel && !b.perPb)) return '';
  const eff = Number.isFinite(b.effective) ? `${b.effective >= 0 ? '+' : '−'}${Math.abs(b.effective)}` : '';
  if (b.perLevel) return eff ? t('n5.bon.perLevelNow', { n: eff }) : t('n5.bon.perLevel');
  return eff ? t('n5.bon.perPbNow', { n: eff }) : t('n5.bon.perPb');
}
/** Échelle d'un bonus pour l'éditeur : 'fixed' | 'level' | 'pb'. */
export const bonusScale = (b) => (b?.perLevel ? 'level' : b?.perPb ? 'pb' : 'fixed');
/** Valeur affichée d'un bonus (« +1 », « −2 », « +1d6 », « » pour une résistance). Vitesse selon la préférence d'unités (J-08). */
export function bonusValueText(b, lang = 'fr') {
  if (/^resist\./.test(String(b?.target))) return '';
  if (typeof b?.value === 'string') return `+${b.value}`;
  const v = Number(b?.value) || 0;
  const s = `${v >= 0 ? '+' : '−'}${Math.abs(v)}`;
  if (b?.target === 'speed') return dist(v, { lang, sign: true });
  return s;
}

// ------------------------------------------------------------ butin pris (QA joueur J-36)
/** Quantité encore à prendre d'une ligne de butin (qty moins les prises notées par le serveur, server/services/loottake.js). */
export const lootLeft = (it) => Math.max(0, Math.max(1, Math.trunc(Number(it?.qty ?? 1)) || 1) - (Array.isArray(it?.taken) ? it.taken : []).reduce((t, x) => t + (Number(x?.qty) || 0), 0));
/** Qui a pris quoi : « Tobin (2), Mass Baf (1) » (quantités seulement si la ligne en a plusieurs) ; '' si rien. */
export function lootTakers(it) {
  const list = Array.isArray(it?.taken) ? it.taken : [];
  if (!list.length) return '';
  const by = new Map();
  for (const x of list) by.set(x.name || '?', (by.get(x.name || '?') || 0) + (Number(x.qty) || 0));
  return [...by].map(([n, q]) => (Number(it.qty) > 1 ? `${n} (${q})` : n)).join(', ');
}

// ------------------------------------------------------------ armure de l'ancienne fiche (QA joueur J-15)
/** Objet du sac qui correspond à l'armure 1.x (sheet.armor, réglée dans « Combat ») : même armure du SRD ou même nom ;
    null s'il n'y en a pas (l'action armorLink du moteur le créera alors). Ne regarde pas un objet qui a déjà un profil. */
export function legacyArmorItem(sheet) {
  const a = sheet?.armor;
  if (!a) return null;
  const k = srdArmor(a.id) || srdArmor(a.name) || srdArmor(a.nameEn);
  const want = new Set([a.name, a.nameEn, k?.en, k?.fr].map(nrm).filter(Boolean));
  return (sheet.inventory || []).find((x) => x && x.qty > 0 && !x.armor && !x.weapon && ([x.name, x.nameEn].some((n) => want.has(nrm(n))) || (k && [x.name, x.nameEn].some((n) => srdArmor(n)?.id === k.id)))) || null;
}

// ------------------------------------------------------------ détail des calculs
/** Valeurs qui sont des modificateurs (toujours signées : « +4 ») et non des totaux à partir d'une base (CA 10, vitesse). */
export const signedKey = (key) => key === 'init' || key === 'spellAttack' || /^save\./.test(String(key));
const sgnTxt = (n) => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;
const NAMES = Object.fromEntries(ABILITIES.map((a) => [a.id, a]));
/**
 * Lignes du détail d'un calcul (derive().breakdown et valeurs associées) :
 * key : 'ac' | 'speed' | 'init' | 'hpMax' | 'save.<ab>' | 'spellDc' | 'spellAttack'.
 * Renvoie { total, parts: [{ en, fr, value, source? }], line (texte « 30 (Orc) + 10 (…) = 40 ft »), unit } ou null.
 * La vitesse suit la préférence d'unités (J-08) : en mètres (« selon la langue » en français), sinon en pieds.
 */
export function explainRows(d, key, lang = 'fr') {
  if (!d) return null;
  const en = lang === 'en';
  let parts, total, unit = '';
  if (key === 'ac') { parts = d.breakdown?.ac || []; total = d.ac; }
  else if (key === 'speed') { parts = d.breakdown?.speed || []; total = d.speed; unit = usesFeet(lang) ? 'ft' : 'm'; }
  else if (key === 'init') {
    parts = [...(d.initiative?.parts || d.breakdown?.init || [])];
    if (d.initiative?.malus) parts.push({ en: `Exhaustion ${d.exhaustion}`, fr: `Épuisement ${d.exhaustion}`, value: -d.initiative.malus });
    total = d.initiative ? d.initiative.total : d.init;
  } else if (key === 'hpMax') { parts = d.breakdown?.hpMax || []; total = d.hp?.max; }
  else if (/^save\./.test(key)) { const ab = key.slice(5); parts = d.breakdown?.saves?.[ab] || d.saves?.[ab]?.parts || []; total = d.saves?.[ab]?.bonus; }
  else if (key === 'spellDc' || key === 'spellAttack') {
    const sc = d.spellcasting?.[0];
    if (!sc) return null;
    const a = NAMES[sc.ability];
    parts = [...(key === 'spellDc' ? [{ en: 'Base', fr: 'Base', value: 8, kind: 'base' }] : []), { en: a?.en || sc.ability, fr: a?.fr || sc.ability, value: d.mods?.[sc.ability] || 0 },
      { en: 'Proficiency Bonus', fr: 'Bonus de maîtrise', value: d.pb }, ...(d.breakdown?.[key] || [])];
    total = key === 'spellDc' ? sc.dc : sc.attack;
  } else return null;
  parts = parts.filter(Boolean).map((p) => ({ ...p, value: Number(p.value) || 0 }));
  // la première part (base, caractéristique) reste affichée même à 0 : « +0 (Dextérité) = +0 »
  if (parts.length && !parts.some((p) => p.kind === 'base')) parts[0] = { ...parts[0], kind: 'base' };
  const sum = parts.reduce((t, p) => t + p.value, 0);
  if (Number.isFinite(total) && key !== 'speed' && sum !== total) parts.push({ en: 'Other effects', fr: 'Autres effets', value: total - sum });
  if (key === 'speed' && d.speedZero?.length) parts.push({ en: 'Speed 0 (condition)', fr: 'Vitesse 0 (état)', value: -Math.max(0, sum), kind: 'zero' });
  let line;
  if (key === 'speed' && unit === 'm') {
    const nz = parts.filter((p) => p.value !== 0 || p.kind === 'base');
    const nm = (p) => (en ? p.en || p.fr : p.fr || p.en);
    line = `${nz.map((p, i) => `${i ? (p.value < 0 ? '− ' : '+ ') : ''}${distNum(i ? Math.abs(p.value) : p.value, { lang })} (${nm(p)})`).join(' ')} = ${distNum(total, { lang })} m`;
  } else if (signedKey(key)) {
    // J-26 : un modificateur (initiative, sauvegarde, attaque de sort) est toujours signé, au début comme au total
    const nz = parts.filter((p) => p.value !== 0 || p.kind === 'base');
    const nm = (p) => (en ? p.en || p.fr : p.fr || p.en);
    const sum = nz.reduce((t, p) => t + p.value, 0);
    line = nz.length ? `${nz.map((p, i) => `${i ? `${p.value < 0 ? '−' : '+'} ${Math.abs(p.value)}` : sgnTxt(p.value)} (${nm(p)})`).join(' ')} = ${sgnTxt(sum)}` : '';
  } else line = explain(parts, lang, unit);
  return { total, parts, line, unit };
}

// ------------------------------------------------------------ réserves
/** Jauge d'une réserve (derive().resources[i] de kind 'stock') : { pct (0-100, plafonné), over (au-delà du plafond) }. */
export function stockGauge(r) {
  const v = Number(r?.value) || 0, mx = Number(r?.max) || 0;
  return { pct: mx ? Math.max(0, Math.min(100, Math.round((100 * v) / mx))) : 0, over: mx > 0 && v > mx, empty: v <= 0 };
}

// ------------------------------------------------------------ armes du SRD (listes du formulaire)
export const SRD_WEAPON_IDS = Object.freeze(Object.keys(WEAPONS));
export const SRD_ARMOR_IDS = Object.freeze(Object.keys(ARMOR_RULES));

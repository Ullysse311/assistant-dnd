/* Objets v2 du moteur de règles (SRD 5.2.1) : armes et armures du SRD, maîtrise des armures et des armes par classe,
   CA calculée depuis l'équipement porté, champs facultatifs des objets du sac (description, poids, rareté,
   harmonisation, équipé, charges, arme, armure, lien vers une fiche du wiki) et actions sur les objets.
   Module pur : aucune dépendance à character.js (les actions reçoivent leurs outils par injection, voir itemActions). */
import { norm, clamp } from './util.js';
import { getClass } from './classes.js';
import { EMPLACEMENTS, SLOT_IDS, emplacementDe, emplacementNaturel, emplacementsPossibles, aRetirer } from './emplacements.js'; // 3.1 (JO1)

const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const int = (v, d = 0) => (Number.isFinite(Number(v)) && v !== '' && v !== null ? Math.trunc(Number(v)) : d);
const num = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

// ------------------------------------------------------------ armes du SRD (p. 91)
/**
 * Propriétés d'arme reconnues (SRD 5.2.1 p. 89-90) : identifiant → [EN, FR, motif de reconnaissance].
 * @type {Readonly<Record<string, [string, string, RegExp]>>}
 */
export const WEAPON_PROPS = Object.freeze({
  ammunition: ['Ammunition', 'Munitions', /ammunition|munition/i],
  finesse: ['Finesse', 'Finesse', /finesse/i],
  heavy: ['Heavy', 'Lourde', /heavy|lourde/i],
  light: ['Light', 'Légère', /\blight\b|l[ée]g[èe]re/i],
  loading: ['Loading', 'Chargement', /loading|chargement/i],
  reach: ['Reach', 'Allonge', /reach|allonge/i],
  thrown: ['Thrown', 'Lancer', /thrown|lancer/i],
  'two-handed': ['Two-Handed', 'À deux mains', /two-handed|deux mains/i],
  versatile: ['Versatile', 'Polyvalente', /versatile|polyvalente/i],
});
const W = (en, fr, cat, kind, die, type, props, mastery, extra = {}) => Object.freeze({ en, fr, cat, kind, die, type, props: Object.freeze(props), mastery, ...extra });
/** Table « Weapons » du SRD 5.2.1 (p. 91) : catégorie, mêlée/distance, dégâts, propriétés, botte. */
export const WEAPONS = Object.freeze({
  club: W('Club', 'Gourdin', 'simple', 'melee', '1d4', 'bludgeoning', ['light'], 'slow'),
  dagger: W('Dagger', 'Dague', 'simple', 'melee', '1d4', 'piercing', ['finesse', 'light', 'thrown'], 'nick', { range: '20/60' }),
  greatclub: W('Greatclub', 'Massue', 'simple', 'melee', '1d8', 'bludgeoning', ['two-handed'], 'push'),
  handaxe: W('Handaxe', 'Hachette', 'simple', 'melee', '1d6', 'slashing', ['light', 'thrown'], 'vex', { range: '20/60' }),
  javelin: W('Javelin', 'Javeline', 'simple', 'melee', '1d6', 'piercing', ['thrown'], 'slow', { range: '30/120' }),
  'light-hammer': W('Light Hammer', 'Marteau léger', 'simple', 'melee', '1d4', 'bludgeoning', ['light', 'thrown'], 'nick', { range: '20/60' }),
  mace: W('Mace', 'Masse d’armes', 'simple', 'melee', '1d6', 'bludgeoning', [], 'sap'),
  quarterstaff: W('Quarterstaff', 'Bâton', 'simple', 'melee', '1d6', 'bludgeoning', ['versatile'], 'topple', { versatile: '1d8' }),
  sickle: W('Sickle', 'Serpe', 'simple', 'melee', '1d4', 'slashing', ['light'], 'nick'),
  spear: W('Spear', 'Lance', 'simple', 'melee', '1d6', 'piercing', ['thrown', 'versatile'], 'sap', { range: '20/60', versatile: '1d8' }),
  dart: W('Dart', 'Fléchette', 'simple', 'ranged', '1d4', 'piercing', ['finesse', 'thrown'], 'vex', { range: '20/60' }),
  'light-crossbow': W('Light Crossbow', 'Arbalète légère', 'simple', 'ranged', '1d8', 'piercing', ['ammunition', 'loading', 'two-handed'], 'slow', { range: '80/320', ammo: 'bolt' }),
  shortbow: W('Shortbow', 'Arc court', 'simple', 'ranged', '1d6', 'piercing', ['ammunition', 'two-handed'], 'vex', { range: '80/320', ammo: 'arrow' }),
  sling: W('Sling', 'Fronde', 'simple', 'ranged', '1d4', 'bludgeoning', ['ammunition'], 'slow', { range: '30/120', ammo: 'bullet' }),
  battleaxe: W('Battleaxe', 'Hache d’armes', 'martial', 'melee', '1d8', 'slashing', ['versatile'], 'topple', { versatile: '1d10' }),
  flail: W('Flail', 'Fléau d’armes', 'martial', 'melee', '1d8', 'bludgeoning', [], 'sap'),
  glaive: W('Glaive', 'Coutille', 'martial', 'melee', '1d10', 'slashing', ['heavy', 'reach', 'two-handed'], 'graze'),
  greataxe: W('Greataxe', 'Hache à deux mains', 'martial', 'melee', '1d12', 'slashing', ['heavy', 'two-handed'], 'cleave'),
  greatsword: W('Greatsword', 'Épée à deux mains', 'martial', 'melee', '2d6', 'slashing', ['heavy', 'two-handed'], 'graze'),
  halberd: W('Halberd', 'Hallebarde', 'martial', 'melee', '1d10', 'slashing', ['heavy', 'reach', 'two-handed'], 'cleave'),
  lance: W('Lance', 'Lance d’arçon', 'martial', 'melee', '1d10', 'piercing', ['heavy', 'reach', 'two-handed'], 'topple'),
  longsword: W('Longsword', 'Épée longue', 'martial', 'melee', '1d8', 'slashing', ['versatile'], 'sap', { versatile: '1d10' }),
  maul: W('Maul', 'Maillet d’armes', 'martial', 'melee', '2d6', 'bludgeoning', ['heavy', 'two-handed'], 'topple'),
  morningstar: W('Morningstar', 'Morgenstern', 'martial', 'melee', '1d8', 'piercing', [], 'sap'),
  pike: W('Pike', 'Pique', 'martial', 'melee', '1d10', 'piercing', ['heavy', 'reach', 'two-handed'], 'push'),
  rapier: W('Rapier', 'Rapière', 'martial', 'melee', '1d8', 'piercing', ['finesse'], 'vex'),
  scimitar: W('Scimitar', 'Cimeterre', 'martial', 'melee', '1d6', 'slashing', ['finesse', 'light'], 'nick'),
  shortsword: W('Shortsword', 'Épée courte', 'martial', 'melee', '1d6', 'piercing', ['finesse', 'light'], 'vex'),
  trident: W('Trident', 'Trident', 'martial', 'melee', '1d8', 'piercing', ['thrown', 'versatile'], 'topple', { range: '20/60', versatile: '1d10' }),
  warhammer: W('Warhammer', 'Marteau de guerre', 'martial', 'melee', '1d8', 'bludgeoning', ['versatile'], 'push', { versatile: '1d10' }),
  'war-pick': W('War Pick', 'Pic de guerre', 'martial', 'melee', '1d8', 'piercing', ['versatile'], 'sap', { versatile: '1d10' }),
  whip: W('Whip', 'Fouet', 'martial', 'melee', '1d4', 'slashing', ['finesse', 'reach'], 'slow'),
  blowgun: W('Blowgun', 'Sarbacane', 'martial', 'ranged', '1', 'piercing', ['ammunition', 'loading'], 'vex', { range: '25/100', ammo: 'needle' }),
  'hand-crossbow': W('Hand Crossbow', 'Arbalète de poing', 'martial', 'ranged', '1d6', 'piercing', ['ammunition', 'light', 'loading'], 'vex', { range: '30/120', ammo: 'bolt' }),
  'heavy-crossbow': W('Heavy Crossbow', 'Arbalète lourde', 'martial', 'ranged', '1d10', 'piercing', ['ammunition', 'heavy', 'loading', 'two-handed'], 'push', { range: '100/400', ammo: 'bolt' }),
  longbow: W('Longbow', 'Arc long', 'martial', 'ranged', '1d8', 'piercing', ['ammunition', 'heavy', 'two-handed'], 'slow', { range: '150/600', ammo: 'arrow' }),
  musket: W('Musket', 'Mousquet', 'martial', 'ranged', '1d12', 'piercing', ['ammunition', 'loading', 'two-handed'], 'slow', { range: '40/120', ammo: 'bullet' }),
  pistol: W('Pistol', 'Pistolet', 'martial', 'ranged', '1d10', 'piercing', ['ammunition', 'loading'], 'vex', { range: '30/90', ammo: 'bullet' }),
});
const stripQualifier = (s) => norm(s).replace(/\(.*?\)/g, ' ').replace(/\s*[,+].*$/, '').replace(/\b(lancee?s?|thrown|2e attaque|nick)\b/g, ' ').replace(/\s+/g, ' ').trim();
/** Arme du SRD par identifiant ou nom EN/FR (« Dague (lancée) », « Dagues » et « Dagger (thrown) » sont reconnus). */
export function srdWeapon(q) {
  if (!q) return null;
  if (WEAPONS[q]) return { id: q, ...WEAPONS[q] };
  const n = stripQualifier(q);
  if (!n) return null;
  const sing = n.replace(/s$/, '').replace(/x$/, '');
  for (const [id, w] of Object.entries(WEAPONS)) {
    const names = [norm(w.en), norm(w.fr), id.replace(/-/g, ' ')];
    if (names.includes(n) || names.includes(sing)) return { id, ...w };
  }
  return null;
}
/** Propriétés d'une arme saisie (chaîne « Finesse, Light, Thrown (20/60) » ou liste d'identifiants). */
export function parseProps(p) {
  if (Array.isArray(p)) return [...new Set(p.map((x) => String(x).toLowerCase()).filter((x) => WEAPON_PROPS[x]))];
  const s = String(p || '');
  return Object.entries(WEAPON_PROPS).filter(([, v]) => v[2].test(s)).map(([k]) => k);
}
/** Dé « à deux mains » écrit dans les propriétés (« Versatile (1d8) »). */
export const versatileDie = (p) => (/(?:versatile|polyvalente)\s*\(\s*(\d*d\d+)\s*\)/i.exec(String(p || ''))?.[1] || null);

// ------------------------------------------------------------ armures du SRD (p. 92)
/** Table « Armor » du SRD 5.2.1 (p. 92) : type, CA de base, Dex max, Force requise, désavantage en Discrétion. */
export const ARMOR_RULES = Object.freeze({
  padded: { en: 'Padded Armor', fr: 'Armure matelassée', type: 'light', base: 11, stealth: true },
  leather: { en: 'Leather Armor', fr: 'Armure de cuir', type: 'light', base: 11 },
  'studded-leather': { en: 'Studded Leather Armor', fr: 'Armure de cuir clouté', type: 'light', base: 12 },
  hide: { en: 'Hide Armor', fr: 'Armure de peau', type: 'medium', base: 12 },
  'chain-shirt': { en: 'Chain Shirt', fr: 'Chemise de mailles', type: 'medium', base: 13 },
  'scale-mail': { en: 'Scale Mail', fr: 'Armure d’écailles', type: 'medium', base: 14, stealth: true },
  breastplate: { en: 'Breastplate', fr: 'Cuirasse', type: 'medium', base: 14 },
  'half-plate': { en: 'Half Plate Armor', fr: 'Demi-plate', type: 'medium', base: 15, stealth: true },
  'ring-mail': { en: 'Ring Mail', fr: 'Broigne', type: 'heavy', base: 14, stealth: true },
  'chain-mail': { en: 'Chain Mail', fr: 'Cotte de mailles', type: 'heavy', base: 16, str: 13, stealth: true },
  splint: { en: 'Splint Armor', fr: 'Clibanion', type: 'heavy', base: 17, str: 15, stealth: true },
  plate: { en: 'Plate Armor', fr: 'Harnois', type: 'heavy', base: 18, str: 15, stealth: true },
  shield: { en: 'Shield', fr: 'Bouclier', type: 'shield', base: 2 },
});
/** Armure du SRD par identifiant ou nom EN/FR (« Half-Plate Armor » et « Half Plate Armor » sont reconnus). */
export function srdArmor(q) {
  if (!q) return null;
  if (ARMOR_RULES[q]) return { id: q, ...ARMOR_RULES[q] };
  const n = norm(q).replace(/-/g, ' ');
  for (const [id, a] of Object.entries(ARMOR_RULES)) {
    if ([norm(a.en).replace(/-/g, ' '), norm(a.fr).replace(/-/g, ' '), id.replace(/-/g, ' ')].includes(n)) return { id, ...a };
  }
  return null;
}

// ------------------------------------------------------------ maîtrises par classe (« Core … Traits », p. 28-77)
/** Formation aux armures et maîtrises d'armes : classe de départ (full) et en multiclassage (multi). */
export const CLASS_TRAINING = Object.freeze({
  barbarian: { armor: ['light', 'medium', 'shield'], weapons: ['simple', 'martial'], multi: { armor: ['shield'], weapons: ['martial'] }, page: 28 },
  bard: { armor: ['light'], weapons: ['simple'], multi: { armor: ['light'], weapons: [] }, page: 31 },
  cleric: { armor: ['light', 'medium', 'shield'], weapons: ['simple'], multi: { armor: ['light', 'medium', 'shield'], weapons: [] }, page: 36 },
  druid: { armor: ['light', 'shield'], weapons: ['simple'], multi: { armor: ['light', 'shield'], weapons: [] }, page: 41 },
  fighter: { armor: ['light', 'medium', 'heavy', 'shield'], weapons: ['simple', 'martial'], multi: { armor: ['light', 'medium', 'shield'], weapons: ['martial'] }, page: 47 },
  monk: { armor: [], weapons: ['simple', 'martial-light'], multi: { armor: [], weapons: [] }, page: 49 },
  paladin: { armor: ['light', 'medium', 'heavy', 'shield'], weapons: ['simple', 'martial'], multi: { armor: ['light', 'medium', 'shield'], weapons: ['martial'] }, page: 53 },
  ranger: { armor: ['light', 'medium', 'shield'], weapons: ['simple', 'martial'], multi: { armor: ['light', 'medium', 'shield'], weapons: ['martial'] }, page: 57 },
  rogue: { armor: ['light'], weapons: ['simple', 'martial-finesse-light'], multi: { armor: ['light'], weapons: [] }, page: 61 },
  sorcerer: { armor: [], weapons: ['simple'], multi: { armor: [], weapons: [] }, page: 64 },
  warlock: { armor: ['light'], weapons: ['simple'], multi: { armor: ['light'], weapons: [] }, page: 70 },
  wizard: { armor: [], weapons: ['simple'], multi: { armor: [], weapons: [] }, page: 77 },
});
const ARMOR_KINDS = ['light', 'medium', 'heavy', 'shield'];
/**
 * Formation d'une fiche : { known, armor: Set, weapons: Set }. Classe de départ = première classe de la fiche ;
 * les suivantes donnent leur part « As a Multiclass Character ». sheet.armorTraining (liste) ajoute une formation
 * venue d'ailleurs (don, objet, décision du MJ). Fiche sans classe connue : known = false (on ne juge pas).
 */
export function training(s) {
  const armor = new Set(), weapons = new Set();
  let known = false;
  (s.classes || []).forEach((e, i) => {
    const def = getClass(e.id);
    // 2.10 (T4) : classe classique (2014) : formation lue dans ses maîtrises (armes nommées « w:<id> »), sans multiclassage
    const t = def?.classic ? { armor: def.training?.armor || [], weapons: def.training?.weapons || [], multi: { armor: [], weapons: [] } } : CLASS_TRAINING[def?.id];
    if (!t) return;
    known = true;
    const src = i === 0 ? t : t.multi;
    src.armor.forEach((x) => armor.add(x));
    src.weapons.forEach((x) => weapons.add(x));
  });
  // Ordre divin « Protecteur » (clerc 1, p. 37 : armes de guerre et armures lourdes) et Ordre primitif « Gardien »
  // (druide 1, p. 42 : armes de guerre et armures intermédiaires), choisis à la création ou au multiclassage (sheet.build.options)
  const opt = (s.build && typeof s.build === 'object' && s.build.options) || {};
  const hasClass = (id) => (s.classes || []).some((e) => getClass(e.id)?.id === id);
  if (hasClass('cleric') && opt['divine-order'] === 'protector') { armor.add('heavy'); weapons.add('martial'); }
  if (hasClass('druid') && opt['primal-order'] === 'warden') { armor.add('medium'); weapons.add('martial'); }
  for (const x of Array.isArray(s.armorTraining) ? s.armorTraining : []) if (ARMOR_KINDS.includes(x)) armor.add(x);
  return { known, armor, weapons };
}
/** Maîtrise d'une arme de catégorie connue (null si on ne peut pas juger : catégorie ou classes inconnues). */
export function weaponProficient(s, w, tr = training(s)) {
  if (!tr.known || !w.category) return null;
  const props = w.propIds || parseProps(w.props);
  if (tr.weapons.has(w.category)) return true;
  if ([...tr.weapons].some((x) => x.startsWith('w:'))) { // arme nommée (maîtrises de 2014 : « daggers, darts, slings… »)
    const id = srdWeapon(w.srdId || w.id || '')?.id || srdWeapon(w.nameEn || w.name || '')?.id;
    if (id && tr.weapons.has(`w:${id}`)) return true;
  }
  if (w.category === 'martial' && tr.weapons.has('martial-light') && props.includes('light')) return true;
  if (w.category === 'martial' && tr.weapons.has('martial-finesse-light') && (props.includes('light') || props.includes('finesse'))) return true;
  return false;
}

// ------------------------------------------------------------ objets v2 : champs facultatifs
const RARITIES = ['common', 'uncommon', 'rare', 'very-rare', 'legendary', 'artifact', 'varies'];
/** Moyens d'identifier un objet inconnu laissés au joueur (JO11) : repos court passé à l'étudier, sort Identify. */
export const IDENTIFY_WAYS = Object.freeze(['study', 'spell']);
/** Nom générique d'un objet non identifié, dans les deux langues (le nom n'est jamais celui du vrai objet). */
export const UNKNOWN_ITEM_NAME = Object.freeze({ fr: 'Objet inconnu', en: 'Unknown item' });

/**
 * Objet générique posé dans le sac pour un objet non identifié (JO11) : ce que l'on voit à l'œil (catégorie, poids,
 * apparence décrite par le MJ, profil d'arme ou d'armure de base s'il se voit), jamais le nom, la rareté, les charges ni
 * les effets du vrai. look : { cat?, weight?, desc?, qty?, base? (arme ou armure du SRD visible) }.
 * @param {Record<string, any>} look
 * @param {{ unknownId: string, identify?: string[] }} o
 */
export function unknownItem(look = {}, o) {
  const it = { name: UNKNOWN_ITEM_NAME.fr, nameEn: UNKNOWN_ITEM_NAME.en, qty: Math.max(1, Math.min(99, int(look.qty, 1))), cat: str(look.cat) || 'misc', unidentified: true, unknownId: o.unknownId, identify: o.identify || [] };
  const wt = num(look.weight);
  if (wt !== null && wt >= 0) it.weight = Math.round(Math.min(wt, 10000) * 100) / 100;
  if (str(look.desc)) it.desc = str(look.desc).slice(0, 600);
  if (str(look.base)) {
    const w = srdWeapon(str(look.base)), a = !w ? srdArmor(str(look.base)) : null;
    if (w) it.weapon = { srd: w.id, die: w.die, ...(w.versatile ? { versatile: w.versatile } : {}), dmgType: w.type, props: [...w.props], category: w.cat, kind: w.kind, ...(w.range ? { range: w.range } : {}), mastery: w.mastery };
    else if (a) it.armor = { srd: a.id, type: a.type };
  }
  return it;
}
/** Champs du vrai objet (secret du MJ) recopiés à la révélation. */
const SECRET_KEYS = ['name', 'nameEn', 'cat', 'note', 'value', 'desc', 'weight', 'rarity', 'attunement', 'charges', 'weapon', 'armor', 'entryId'];
/**
 * L'objet révélé (JO11) : le vrai objet (secret) à la place de l'objet générique, qui garde son identifiant, sa
 * quantité et « équipé » ; plus aucune marque d'objet inconnu. Pur : `ph` n'est pas modifié.
 * @param {Record<string, any>} ph objet générique du sac
 * @param {Record<string, any>} secret vrai objet (format d'itemAdd)
 */
export function revealedItem(ph, secret) {
  const out = { id: ph.id, qty: ph.qty ?? 1 };
  for (const k of SECRET_KEYS) if (secret?.[k] !== undefined && secret[k] !== null && secret[k] !== '') out[k] = typeof secret[k] === 'object' ? JSON.parse(JSON.stringify(secret[k])) : secret[k];
  if (!out.name) out.name = ph.name;
  if (!out.cat) out.cat = ph.cat || 'misc';
  if (out.weight === undefined && ph.weight !== undefined) out.weight = ph.weight;
  if (ph.equipped) out.equipped = true;
  return out;
}
function normWeaponFields(w) {
  if (!w || typeof w !== 'object') return null;
  const o = {};
  if (str(w.die)) o.die = str(w.die);
  const vd = str(w.versatile ?? w.dieVersatile);
  if (vd) o.versatile = vd;
  if (str(w.dmgType ?? w.type)) o.dmgType = str(w.dmgType ?? w.type);
  o.props = parseProps(w.props);
  if (['simple', 'martial'].includes(w.category)) o.category = w.category;
  if (['melee', 'ranged'].includes(w.kind)) o.kind = w.kind;
  if (str(w.range)) o.range = str(w.range);
  if (str(w.mastery)) o.mastery = str(w.mastery);
  if (int(w.magic ?? w.bonus)) o.magic = clamp(int(w.magic ?? w.bonus), -10, 10);
  if (['str', 'dex', 'con', 'int', 'wis', 'cha', 'finesse'].includes(w.ability)) o.ability = w.ability;
  if (str(w.srd)) o.srd = str(w.srd);
  if (w.monk === true) o.monk = true;
  if (w.prof === true || w.prof === false) o.prof = w.prof;
  return o;
}
function normArmorFields(a) {
  if (!a || typeof a !== 'object') return null;
  const known = srdArmor(a.srd || a.id);
  const type = ARMOR_KINDS.includes(a.type) ? a.type : known ? known.type : null;
  if (!type) return null;
  const o = { type, base: clamp(int(a.base, known ? known.base : type === 'shield' ? 2 : 10), 0, 30) };
  const md = num(a.maxDex);
  if (md !== null) o.maxDex = clamp(Math.trunc(md), 0, 10);
  if (int(a.magic ?? a.bonus)) o.magic = clamp(int(a.magic ?? a.bonus), -10, 10);
  const st = int(a.str, known?.str || 0);
  if (st > 0) o.str = clamp(st, 1, 30);
  if (a.stealth === true || (a.stealth === undefined && known?.stealth)) o.stealth = true;
  if (known) o.srd = known.id;
  return o;
}
/**
 * Champs v2 d'un objet du sac (tous facultatifs ; les anciennes fiches n'en ont aucun) :
 * desc (Markdown court), weight (lb), rarity, attunement (harmonisation requise), equipped, charges {value, max, reset:
 * 'manual'|'long'}, weapon {die, versatile, dmgType, props[], category, kind, range, mastery, magic, ability?, monk?, prof?},
 * armor {type: light|medium|heavy|shield, base, maxDex?, magic?, str?, stealth?}, entryId (fiche « objet » du wiki).
 * Complète `o` (objet déjà normalisé par la fiche) depuis la saisie `it`.
 */
export function normItemV2(o, it) {
  if (!it || typeof it !== 'object') return o;
  const desc = str(it.desc ?? it.description);
  if (desc) o.desc = desc.slice(0, 4000);
  const wt = num(it.weight ?? it.poids);
  if (wt !== null && wt >= 0) o.weight = Math.round(wt * 100) / 100;
  if (RARITIES.includes(it.rarity)) o.rarity = it.rarity;
  if (it.attunement === true) o.attunement = true;
  if (it.equipped === true) o.equipped = true;
  if (it.charges && typeof it.charges === 'object') {
    const mx = Math.max(0, int(it.charges.max));
    if (mx > 0) o.charges = { value: clamp(int(it.charges.value, mx), 0, mx), max: mx, reset: it.charges.reset === 'long' ? 'long' : 'manual' };
  }
  const w = normWeaponFields(it.weapon);
  if (w) o.weapon = w;
  const a = normArmorFields(it.armor);
  if (a) o.armor = a;
  if (str(it.entryId)) o.entryId = str(it.entryId).slice(0, 80);
  // 3.1 (lot 5, JO11) : objet non identifié donné par le MJ : la fiche ne porte que l'objet générique (« Objet inconnu »,
  // ce qui se voit à l'œil) et le lien vers le vrai, gardé par le serveur (unidentified_items) ; jamais son nom ni ses effets
  if (it.unidentified === true) {
    o.unidentified = true;
    if (str(it.unknownId)) o.unknownId = str(it.unknownId).slice(0, 40);
    const ways = Array.isArray(it.identify) ? it.identify.filter((w) => IDENTIFY_WAYS.includes(w)) : [];
    if (ways.length) o.identify = [...new Set(ways)];
  }
  // 3.1 (JO1) : emplacement choisi par le joueur (objet porté qui n'est ni arme ni armure ; arme dans l'autre main)
  if (SLOT_IDS.includes(it.slot)) o.slot = it.slot;
  return o;
}
/** Applique une modification (champs v2) à un objet existant ; null ou '' efface un champ. */
export function updateItemV2(it, f) {
  for (const k of ['desc', 'weight', 'rarity', 'attunement', 'equipped', 'charges', 'weapon', 'armor', 'entryId', 'slot']) {
    if (f[k] === undefined) continue;
    delete it[k];
    if (f[k] === null || f[k] === '' || f[k] === false) continue;
    normItemV2(it, { [k]: f[k] });
  }
  return it;
}

/**
 * Profil SRD proposé pour un objet ajouté au sac (B-01) : arme ou armure reconnue par son nom (EN ou FR), si la catégorie
 * est « weapon »/« armor » (ou absente). Un « +1 » dans le nom est lu comme le bonus magique déclaré par le joueur
 * (objets « Weapon, +1, +2, or +3 » et « Armor, +1… », SRD p. 210-211). Renvoie { weapon } | { armor } | null.
 */
export function srdProfile(it) {
  const names = [it.nameEn, it.name].filter(Boolean);
  const plus = /\+\s*([1-3])\b/.exec(names.join(' '));
  const magic = plus ? Number(plus[1]) : 0;
  if (!it.cat || it.cat === 'weapon' || (it.cat === 'magic' && plus)) {
    for (const n of names) {
      const w = srdWeapon(n);
      if (w) return { weapon: { srd: w.id, die: w.die, ...(w.versatile ? { versatile: w.versatile } : {}), dmgType: w.type, props: [...w.props], category: w.cat, kind: w.kind, ...(w.range ? { range: w.range } : {}), mastery: w.mastery, ...(magic ? { magic } : {}) } };
    }
  }
  if (!it.cat || it.cat === 'armor' || (it.cat === 'magic' && plus)) {
    for (const n of names) {
      const a = srdArmor(String(n).replace(/\+\s*[1-3]\b/, '').trim());
      if (a) return { armor: { srd: a.id, type: a.type, ...(magic ? { magic } : {}) } };
    }
  }
  return null;
}

// ------------------------------------------------------------ équipement porté, CA
/**
 * Armure et bouclier portés : un objet du sac équipé (armor) l'emporte sur les champs historiques sheet.armor
 * et sheet.shield (fiches 1.x). Renvoie { armor: {type, base, maxDex, magic, str, stealth, name, nameEn, itemId?} | null,
 * shield: {bonus, magic, name, nameEn, itemId?} | null }.
 */
export function worn(s) {
  const inv = Array.isArray(s.inventory) ? s.inventory : [];
  const ai = inv.find((x) => x.equipped && x.armor && x.armor.type !== 'shield' && x.qty > 0);
  const si = inv.find((x) => x.equipped && x.armor && x.armor.type === 'shield' && x.qty > 0);
  let armor = null, shield = null;
  if (ai) armor = { ...ai.armor, name: ai.name, nameEn: ai.nameEn, itemId: ai.id };
  else if (s.armor) {
    const k = srdArmor(s.armor.id) || srdArmor(s.armor.name);
    armor = { type: s.armor.type, base: s.armor.base, ...(k?.str ? { str: k.str } : {}), ...(k?.stealth ? { stealth: true } : {}),
      name: s.armor.name || k?.fr || '', nameEn: k?.en || '' };
  }
  if (si) shield = { bonus: si.armor.base, magic: si.armor.magic || 0, name: si.name, nameEn: si.nameEn, itemId: si.id };
  else if (s.shield) shield = { bonus: s.shield, magic: 0, name: 'Bouclier', nameEn: 'Shield' };
  return { armor, shield };
}
/**
 * CA détaillée (SRD 5.2.1 p. 92 « Armor », p. 177 « Armor Class ») : { value, parts: [{en, fr, value, kind}], warnings }.
 * Armure portée (+ Dex selon le type, Dex max 2 en intermédiaire), sinon meilleure Défense sans armure (barbare p. 28,
 * moine p. 50 sans bouclier, Sorcellerie draconique p. 67) ; bouclier seulement avec la formation (p. 92) ;
 * Defense (+1 en armure, p. 88) ; ancien « autre bonus » (acBonus) ; bonus sourcés (cible « ac »).
 * opts : { classLevel(id), hasFeat(id), bonuses: { total, parts } }.
 */
export function acInfo(s, md, opts) {
  const parts = [], warnings = [];
  const { armor, shield } = worn(s);
  const tr = training(s);
  const P = (en, fr, value, kind) => parts.push({ en, fr, value, kind });
  if (armor) {
    P(armor.nameEn || armor.name || 'Armor', armor.name || armor.nameEn || 'Armure', armor.base, 'armor');
    if (armor.magic) P('Magic armor bonus', 'Bonus magique de l’armure', armor.magic, 'item');
    const cap = armor.maxDex ?? (armor.type === 'medium' ? 2 : null);
    const dex = armor.type === 'heavy' ? 0 : cap !== null && cap !== undefined ? Math.min(cap, md.dex) : md.dex;
    if (armor.type !== 'heavy') P('Dexterity', 'Dextérité', dex, 'ability');
    if (opts.hasFeat('defense')) P('Defense', 'Défense', 1, 'feat');
  } else {
    const opt = [[10 + md.dex, [['Unarmored', 'Sans armure', 10], ['Dexterity', 'Dextérité', md.dex]]]];
    if (opts.classLevel('barbarian')) opt.push([10 + md.dex + md.con, [['Unarmored Defense (Barbarian)', 'Défense sans armure (barbare)', 10], ['Dexterity', 'Dextérité', md.dex], ['Constitution', 'Constitution', md.con]]]);
    if (opts.classLevel('monk') && !shield) opt.push([10 + md.dex + md.wis, [['Unarmored Defense (Monk)', 'Défense sans armure (moine)', 10], ['Dexterity', 'Dextérité', md.dex], ['Wisdom', 'Sagesse', md.wis]]]);
    if ((s.classes || []).some((e) => e.id === 'sorcerer' && e.subclass === 'draconic-sorcery' && e.level >= 3)) opt.push([10 + md.dex + md.cha, [['Draconic Resilience', 'Résilience draconique', 10], ['Dexterity', 'Dextérité', md.dex], ['Charisma', 'Charisme', md.cha]]]);
    // 2.10 (T4) : Défense sans armure d'une classe classique, lue dans son texte (10 + Dex + car., ou 13 + Con du Black Flag)
    const AB_FR = { str: ['Strength', 'Force'], dex: ['Dexterity', 'Dextérité'], con: ['Constitution', 'Constitution'], int: ['Intelligence', 'Intelligence'], wis: ['Wisdom', 'Sagesse'], cha: ['Charisma', 'Charisme'] };
    for (const e of s.classes || []) {
      const u = getClass(e.id)?.classic ? getClass(e.id).unarmored : null;
      if (!u || e.level < (u.lv || 1) || (u.noShield && shield) || !AB_FR[u.ability]) continue;
      const rows = [[u.en || 'Unarmored Defense', u.fr || u.en || 'Défense sans armure', u.base || 10], ...(u.dex !== false ? [['Dexterity', 'Dextérité', md.dex]] : []), [...AB_FR[u.ability], md[u.ability]]];
      opt.push([rows.reduce((t, r) => t + r[2], 0), rows]);
    }
    let best = opt[0];
    for (const o of opt) if (o[0] > best[0]) best = o;
    best[1].forEach(([en, fr, v], i) => P(en, fr, v, i === 0 ? 'base' : 'ability'));
  }
  const classic = !!s.rules; // fiche d'une version de 2014 (revue 2.10)
  if (armor && tr.known && !tr.armor.has(armor.type)) {
    warnings.push(classic ? { code: 'armor-untrained', en: `No proficiency with ${armor.type} armor: Disadvantage on ability checks, saving throws and attack rolls that involve Strength or Dexterity, and you can't cast spells.`,
      fr: `Pas de maîtrise des armures ${({ light: 'légères', medium: 'intermédiaires', heavy: 'lourdes' })[armor.type]} : désavantage aux tests, sauvegardes et attaques de Force ou de Dextérité, et pas de sorts.` }
      : { code: 'armor-untrained', en: `No training with ${armor.type} armor: Disadvantage on D20 Tests using Strength or Dexterity, and you can't cast spells (SRD p. 92).`,
        fr: `Pas de formation aux armures ${({ light: 'légères', medium: 'intermédiaires', heavy: 'lourdes' })[armor.type]} : désavantage aux jets de d20 de Force et de Dextérité, et pas de sorts (SRD p. 92).` });
  }
  if (shield) {
    // 2014 (« Armor Proficiency », SRD 5.1) : le bouclier sans maîtrise protège quand même, avec le désavantage de l'armure non maîtrisée
    if (classic && tr.known && !tr.armor.has('shield')) warnings.push({ code: 'shield-untrained', en: 'No Shield proficiency: Disadvantage on ability checks, saving throws and attack rolls that involve Strength or Dexterity, and you can\'t cast spells.', fr: 'Pas de maîtrise du bouclier : désavantage aux tests, sauvegardes et attaques de Force ou de Dextérité, et pas de sorts.' });
    if (!classic && tr.known && !tr.armor.has('shield')) {
      warnings.push({ code: 'shield-untrained', en: 'No Shield training: the Shield gives no AC (SRD p. 92).', fr: 'Pas de formation au bouclier : il n’apporte pas de CA (SRD p. 92).' });
    } else {
      P(shield.nameEn || 'Shield', shield.name || 'Bouclier', shield.bonus, 'shield');
      if (shield.magic) P('Magic shield bonus', 'Bonus magique du bouclier', shield.magic, 'item');
    }
  }
  if (s.acBonus) P('Other AC bonus', 'Autre bonus de CA', s.acBonus, 'legacy');
  // 3.0 (JO3) : sort Shield pris en réaction (effet « shield-spell », jusqu'au début du prochain tour) : +5 CA
  if ((s.effects || []).some((e) => e && e.feature === 'shield-spell')) P('Shield (spell)', 'Bouclier (sort)', 5, 'spell');
  for (const p of opts.bonuses?.parts || []) parts.push({ ...p, kind: 'bonus' });
  const value = parts.reduce((t, p) => t + (Number(p.value) || 0), 0);
  return { value, parts, warnings, armor, shield, trained: !(armor && tr.known && !tr.armor.has(armor.type)) && !(classic && shield && tr.known && !tr.armor.has('shield')) };
}
/** Pénalité de vitesse d'une armure lourde sans la Force requise (−10 ft, SRD p. 92) : { penalty, need } ou null. */
export function armorSpeedPenalty(s, armor = worn(s).armor) {
  const need = armor?.str || 0;
  return need && (s.abilities?.str ?? 10) < need ? { penalty: 10, need } : null;
}

// ------------------------------------------------------------ potions de guérison (A10)
/** Potions of Healing (SRD 5.2.1 p. 236) : expression des PV rendus d'après le nom de l'objet, ou null si inconnu. */
export function potionExpr(it) {
  const n = norm(`${it?.name || ''} ${it?.nameEn || ''}`);
  if (!/potion/.test(n)) return null;
  if (/supreme|suprem/.test(n)) return '10d4+20';
  if (/superior|majeur/.test(n)) return '8d4+8';
  if (/greater|superieur/.test(n)) return '4d4+4';
  if (/healing|soins?|guerison/.test(n)) return '2d4+2';
  return null;
}

// ------------------------------------------------------------ actions (injection : K = outils de character.js)
/**
 * Actions sur les objets v2. K : { M, t (ctx.t), findItem, itemLabel, combatLog, fail, num, uid }.
 * Chaque gestionnaire : (s, a, ctx) → { q, d, msgs, data? }.
 */
export function itemActions(K) {
  const { M, findItem, itemLabel, fail, num } = K;
  return {
    /**
     * Équiper / déséquiper (armure, bouclier, arme, objet porté). Une seule armure et un seul bouclier portés à la fois ;
     * 3.1 (JO1) : un seul objet à la fois aux emplacements exclusifs (coiffe, cape, bracelets, gants, bottes :
     * shared/rules/emplacements.js), et `slot` facultatif pour choisir l'emplacement (silhouette du sac, « Équiper sur… »).
     */
    itemEquip(s, a, ctx) {
      const { t, lang } = ctx;
      const it = findItem(s.inventory, a.id ?? a.query ?? a.name, true, lang);
      const lab = itemLabel(it, lang);
      const on = a.on === undefined ? !it.equipped : !!a.on;
      const msgs = [];
      if (on) {
        if (it.qty < 1) fail(t(`${lab} : plus aucun exemplaire dans le sac.`, `${lab}: none left in the bag.`), 'item-qty');
        if (a.slot !== undefined && a.slot !== null && a.slot !== '') {
          const ok = emplacementsPossibles(it);
          const def = EMPLACEMENTS.find((e) => e.id === a.slot);
          if (!def || !ok.includes(a.slot)) fail(t(`${lab} ne se porte pas là${def ? ` (${def.fr.toLowerCase()})` : ''}.`, `${lab} can't be worn there${def ? ` (${def.en.toLowerCase()})` : ''}.`), 'slot-invalid');
          if (a.slot === emplacementNaturel(it) || (it.weapon && a.slot === 'main')) delete it.slot; else it.slot = a.slot;
        }
        const slot = emplacementDe(it);
        for (const x of slot ? aRetirer(s.inventory, it, slot) : []) {
          if (x.armor) continue; // armure et bouclier : la règle historique ci-dessous (même message)
          delete x.equipped;
          const def = EMPLACEMENTS.find((e) => e.id === slot);
          msgs.push(M('info', t(`Retiré : ${itemLabel(x)} (un seul objet à la fois : ${def.fr.toLowerCase()}).`, `${itemLabel(x, 'en')} taken off: only one item at a time (${def.en.toLowerCase()}).`), 'item-unequipped', { id: x.id, slot }));
        }
        if (it.armor) {
          const shieldSlot = it.armor.type === 'shield';
          for (const x of s.inventory) {
            if (x !== it && x.equipped && x.armor && (x.armor.type === 'shield') === shieldSlot) {
              delete x.equipped;
              msgs.push(M('info', t(`Retiré : ${itemLabel(x)} (une seule ${shieldSlot ? 'protection de ce type' : 'armure'} à la fois).`,
                `${itemLabel(x, 'en')} taken off: you can wear only one ${shieldSlot ? 'Shield' : 'suit of armor'} at a time.`), 'item-unequipped', { id: x.id }));
            }
          }
          if (!shieldSlot && it.armor.str && s.abilities.str < it.armor.str) {
            msgs.push(M('warn', t(`Force ${s.abilities.str} < ${it.armor.str} : vitesse −10 ft avec cette armure (SRD p. 92).`,
              `Strength ${s.abilities.str} < ${it.armor.str}: Speed −10 ft in this armor (SRD p. 92).`), 'armor-str', { need: it.armor.str }));
          }
          // Rage (p. 29) : « it ends early if you don Heavy armor » (Rage persistante comprise, p. 30)
          if (it.armor.type === 'heavy' && (s.effects || []).some((e) => e.feature === 'rage')) {
            s.effects = s.effects.filter((e) => e.feature !== 'rage');
            msgs.push(M('warn', t('Armure lourde enfilée : la Rage prend fin.', 'Heavy armor donned: your Rage ends.'), 'rage-ended', { why: 'heavy-armor' }));
          }
        }
        it.equipped = true;
        return { q: t(`Équipé : ${lab}`, `Equipped: ${lab}`), d: '', msgs };
      }
      if (!it.equipped) fail(t(`${lab} n’est pas équipé.`, `${lab} isn't equipped.`), 'not-equipped');
      delete it.equipped;
      return { q: t(`Retiré : ${lab}`, `Unequipped: ${lab}`), d: '', msgs };
    },
    /** Charges d'un objet : op 'use' (−n), 'recover' (+n), 'set' (value, max ?), 'reset' (au maximum). */
    itemCharges(s, a, ctx) {
      const { t, lang } = ctx;
      const it = findItem(s.inventory, a.id ?? a.query ?? a.name, true, lang);
      const lab = itemLabel(it, lang);
      const op = ['use', 'recover', 'set', 'reset'].includes(a.op) ? a.op : 'use';
      if (op === 'set' && a.max !== undefined) {
        const mx = Math.max(0, num(ctx, a.max, 'maximum', 'maximum'));
        if (!mx) { delete it.charges; return { q: t(`${lab} : plus de charges`, `${lab}: no charges`), d: '', msgs: [] }; }
        it.charges = { value: mx, reset: 'manual', ...(it.charges || {}), max: mx };
        it.charges.value = clamp(it.charges.value, 0, mx);
        if (a.reset !== undefined) it.charges.reset = a.reset === 'long' ? 'long' : 'manual';
      }
      const c = it.charges || fail(t(`${lab} n’a pas de charges.`, `${lab} has no charges.`), 'no-charges');
      const before = c.value;
      if (op === 'use') {
        const n = a.n === undefined ? 1 : num(ctx, a.n, 'nombre', 'number');
        if (n < 1) fail(t('Nombre invalide.', 'Invalid number.'), 'invalid-number');
        if (c.value < n) fail(t(`${lab} : ${c.value ? `il ne reste que ${c.value} ${c.value > 1 ? 'charges' : 'charge'}` : 'plus aucune charge'}.`, `${lab} has ${c.value ? `only ${c.value} ${c.value > 1 ? 'charges' : 'charge'}` : 'no charges'} left.`), 'charges-empty');
        c.value -= n;
      } else if (op === 'recover') {
        const n = a.n === undefined ? 1 : num(ctx, a.n, 'nombre', 'number');
        c.value = clamp(c.value + Math.max(0, n), 0, c.max);
      } else if (op === 'reset') c.value = c.max;
      else c.value = clamp(a.value === undefined ? c.value : num(ctx, a.value, 'valeur', 'value'), 0, c.max);
      K.combatLog(s, `${itemLabel(it)} ${before} → ${c.value}`); // journal du combat : forme « EN (FR) », indépendante de la langue
      // QA joueur J-25 : « Anneau de Lefty : 2/3 charges · 3 → 2 » (et non « charges 3 → 2 · /3 ») ; le passage reste
      // dans le détail (connecteur, historique)
      const unit = c.max > 1 ? 'charges' : 'charge';
      return { q: t(`${lab} : ${c.value}/${c.max} ${unit}`, `${lab}: ${c.value}/${c.max} ${unit}`), d: before !== c.value ? `${before} → ${c.value}` : '', msgs: [] };
    },
    /**
     * Arme lancée (R22) : retire n exemplaires du sac (l'objet reste, même à 0) et les compte dans le combat en cours.
     * En fin de combat, le ramassage est proposé (pas de règle « moitié », réservée aux munitions, SRD p. 89).
     */
    throwWeapon(s, a, ctx) {
      const { t, lang } = ctx;
      const it = findItem(s.inventory, a.id ?? a.query ?? a.name, true, lang);
      const lab = itemLabel(it, lang);
      const n = a.n === undefined ? 1 : num(ctx, a.n, 'nombre', 'number');
      if (n < 1) fail(t('Nombre invalide.', 'Invalid number.'), 'invalid-number');
      if (it.qty < n) fail(t(`Il ne reste que ${it.qty} × ${lab}.`, `Only ${it.qty} × ${lab} left.`), 'item-qty');
      it.qty -= n;
      if (it.qty === 0) it.tracked = true; // on garde la ligne : le ramassage la remplira
      const where = s.combat.active ? s.combat : null;
      if (where) {
        where.thrown = where.thrown && typeof where.thrown === 'object' ? where.thrown : {};
        where.thrown[it.id] = (where.thrown[it.id] || 0) + n;
      }
      K.combatLog(s, `${itemLabel(it)} −${n}`);
      const msgs = where ? [] : [M('info', t(`Pense à ramasser ${lab} après le combat (action pickUp).`, `Remember to pick up ${lab} after the fight (pickUp action).`), 'pickup-later', { id: it.id, n })];
      return { q: t(`Lancer : ${n} × ${lab}`, `${n} × ${lab} thrown`), d: `→ ${it.qty}`, msgs, data: { id: it.id } };
    },
    /** Ramasser des armes lancées (ou tout objet) : +n au sac. Sans n : tout ce qui a été lancé pendant le dernier combat. */
    pickUp(s, a, ctx) {
      const { t, lang } = ctx;
      const it = findItem(s.inventory, a.id ?? a.query ?? a.name, true, lang);
      const lab = itemLabel(it, lang);
      // à ramasser : armes lancées (R22) et, après le combat, munitions récupérables (moitié des tirs, p. 89 — N13)
      const bags = s.combat.active ? [s.combat.thrown] : [s.combat.last?.thrown, s.combat.last?.ammo];
      const pending = bags.reduce((t0, b) => t0 + ((b && b[it.id]) || 0), 0);
      const n = a.n === undefined ? pending : num(ctx, a.n, 'nombre', 'number');
      if (n < 1) fail(t(`Rien à ramasser pour ${lab}.`, `Nothing to pick up for ${lab}.`), 'nothing-to-recover');
      it.qty += n;
      let rest = n;
      for (const bag of bags) {
        if (!rest || !bag || !bag[it.id]) continue;
        const k = Math.min(rest, bag[it.id]);
        bag[it.id] -= k; rest -= k;
        if (!bag[it.id]) delete bag[it.id];
      }
      return { q: t(`Ramassé : ${n} × ${lab}`, `Picked up: ${n} × ${lab}`), d: `→ ${it.qty}`, msgs: [] };
    },
  };
}
/** Remise à neuf des charges « au repos long » (déclarées par le joueur). Renvoie les objets touchés. */
export function longRestCharges(s) {
  const done = [];
  for (const it of s.inventory || []) if (it.charges && it.charges.reset === 'long' && it.charges.value < it.charges.max) { it.charges.value = it.charges.max; done.push(it); }
  return done;
}

/* Espèces du SRD 5.2.1 : choix d'origine (taille, ascendance draconique, lignages elfique et gnome, ascendance gigante,
   héritage fiélon, Sens aiguisés, Compétent, Polyvalent) et sorts d'espèce par niveau de personnage.
   Complète SPECIES de classes.js (vitesse, ressources, résistances) sans le modifier. Noms FR : VF 2024 (AideDD).
   Les choix sont rangés dans la fiche sous sheet.build.origin (voir creation.js) : { ancestry, lineage, giant, legacy,
   spellAbility, size, keenSenses, skillful, versatileFeat }. */
import { getSpecies } from './classes.js';

const O = (id, en, fr, extra = {}) => Object.freeze({ id, en, fr, ...extra });

/** Ascendances draconiques (table Draconic Ancestors) : type de dégâts du Souffle et de la résistance. */
export const DRACONIC_ANCESTRIES = Object.freeze([
  O('black', 'Black', 'Noir', { damage: 'acid' }), O('blue', 'Blue', 'Bleu', { damage: 'lightning' }),
  O('brass', 'Brass', 'Airain', { damage: 'fire' }), O('bronze', 'Bronze', 'Bronze', { damage: 'lightning' }),
  O('copper', 'Copper', 'Cuivre', { damage: 'acid' }), O('gold', 'Gold', 'Or', { damage: 'fire' }),
  O('green', 'Green', 'Vert', { damage: 'poison' }), O('red', 'Red', 'Rouge', { damage: 'fire' }),
  O('silver', 'Silver', 'Argent', { damage: 'cold' }), O('white', 'White', 'Blanc', { damage: 'cold' }),
]);
/** Lignages elfiques (table Elven Lineages) : sort mineur au niveau 1, sorts aux niveaux de personnage 3 et 5. */
export const ELVEN_LINEAGES = Object.freeze([
  O('drow', 'Drow', 'Drow', { cantrips: ['dancing-lights'], spells: { 3: 'faerie-fire', 5: 'darkness' }, darkvision: 120 }),
  O('high-elf', 'High Elf', 'Haut-elfe', { cantrips: ['prestidigitation'], spells: { 3: 'detect-magic', 5: 'misty-step' }, cantripSwap: 'Wizard' }),
  O('wood-elf', 'Wood Elf', 'Elfe des bois', { cantrips: ['druidcraft'], spells: { 3: 'longstrider', 5: 'pass-without-trace' }, speed: 35 }),
]);
/** Lignages gnomes (Gnomish Lineage). */
export const GNOMISH_LINEAGES = Object.freeze([
  O('forest-gnome', 'Forest Gnome', 'Gnome des forêts', { cantrips: ['minor-illusion'], always: ['speak-with-animals'], freeUses: 'pb' }),
  O('rock-gnome', 'Rock Gnome', 'Gnome des roches', { cantrips: ['mending', 'prestidigitation'] }),
]);
/** Ascendances gigantes (Giant Ancestry) : une option, utilisable un nombre de fois égal au bonus de maîtrise par repos long. */
export const GIANT_ANCESTRIES = Object.freeze([
  O('cloud', "Cloud's Jaunt (Cloud Giant)", 'Saut des nuées (géants des nuages)'),
  O('fire', "Fire's Burn (Fire Giant)", 'Brûlure ignée (géants du feu)'),
  O('frost', "Frost's Chill (Frost Giant)", 'Froid mordant (géants du givre)'),
  O('hill', "Hill's Tumble (Hill Giant)", 'Renversement des coteaux (géants des collines)'),
  O('stone', "Stone's Endurance (Stone Giant)", 'Endurance de la pierre (géants des pierres)'),
  O('storm', "Storm's Thunder (Storm Giant)", 'Tonnerre des cieux (géants des tempêtes)'),
]);
/** Héritages fiélons (table Fiendish Legacies) : résistance et sort mineur au niveau 1, sorts aux niveaux 3 et 5. */
export const FIENDISH_LEGACIES = Object.freeze([
  O('abyssal', 'Abyssal', 'Abyssal', { resist: 'poison', cantrips: ['poison-spray'], spells: { 3: 'ray-of-sickness', 5: 'hold-person' } }),
  O('chthonic', 'Chthonic', 'Chtonien', { resist: 'necrotic', cantrips: ['chill-touch'], spells: { 3: 'false-life', 5: 'ray-of-enfeeblement' } }),
  O('infernal', 'Infernal', 'Infernal', { resist: 'fire', cantrips: ['fire-bolt'], spells: { 3: 'hellish-rebuke', 5: 'darkness' } }),
]);

/**
 * Origine des 9 espèces : type de créature, tailles possibles, vision dans le noir, choix à faire à la création
 * (clé de sheet.build.origin → options) et traits avec leur nom FR (VF 2024).
 */
export const SPECIES_ORIGINS = Object.freeze({
  dragonborn: { sizes: ['Medium'], darkvision: 60, choices: { ancestry: DRACONIC_ANCESTRIES },
    traits: [['Draconic Ancestry', 'Ascendance draconique'], ['Breath Weapon', 'Souffle'], ['Damage Resistance', 'Résistance aux dégâts'], ['Darkvision', 'Vision dans le noir'], ['Draconic Flight', 'Vol draconique']] },
  dwarf: { sizes: ['Medium'], darkvision: 120, choices: {},
    traits: [['Darkvision', 'Vision dans le noir'], ['Dwarven Resilience', 'Résilience naine'], ['Dwarven Toughness', 'Ténacité naine'], ['Stonecunning', 'Connaissance de la pierre']] },
  elf: { sizes: ['Medium'], darkvision: 60, choices: { lineage: ELVEN_LINEAGES, spellAbility: ['int', 'wis', 'cha'], keenSenses: ['insight', 'perception', 'survival'] },
    traits: [['Darkvision', 'Vision dans le noir'], ['Elven Lineage', 'Lignage elfique'], ['Fey Ancestry', 'Ascendance féerique'], ['Keen Senses', 'Sens aiguisés'], ['Trance', 'Transe']] },
  gnome: { sizes: ['Small'], darkvision: 60, choices: { lineage: GNOMISH_LINEAGES, spellAbility: ['int', 'wis', 'cha'] },
    traits: [['Darkvision', 'Vision dans le noir'], ['Gnomish Cunning', 'Ruse gnome'], ['Gnomish Lineage', 'Lignage gnome']] },
  goliath: { sizes: ['Medium'], darkvision: 0, choices: { giant: GIANT_ANCESTRIES },
    traits: [['Giant Ancestry', 'Ascendance gigante'], ['Large Form', 'Forme de géant'], ['Powerful Build', 'Forte carrure']] },
  halfling: { sizes: ['Small'], darkvision: 0, choices: {},
    traits: [['Brave', 'Brave'], ['Halfling Nimbleness', 'Agilité halfeline'], ['Luck', 'Chance'], ['Naturally Stealthy', 'Discrétion naturelle']] },
  human: { sizes: ['Medium', 'Small'], darkvision: 0, choices: { skillful: 'skill', versatileFeat: 'origin-feat' },
    traits: [['Resourceful', 'Ingénieux'], ['Skillful', 'Compétent'], ['Versatile', 'Polyvalent']] },
  orc: { sizes: ['Medium'], darkvision: 120, choices: {},
    traits: [['Adrenaline Rush', 'Poussée d’adrénaline'], ['Darkvision', 'Vision dans le noir'], ['Relentless Endurance', 'Acharnement']] },
  tiefling: { sizes: ['Medium', 'Small'], darkvision: 60, choices: { legacy: FIENDISH_LEGACIES, spellAbility: ['int', 'wis', 'cha'] },
    traits: [['Darkvision', 'Vision dans le noir'], ['Fiendish Legacy', 'Héritage fiélon'], ['Otherworldly Presence', 'Présence d’Outremonde']] },
});

/** Origine d'une espèce (par id ou nom FR/EN), ou null. */
export function speciesOrigin(q) {
  const sp = getSpecies(q);
  return sp ? { id: sp.id, en: sp.en, fr: sp.fr, speed: sp.speed, ...SPECIES_ORIGINS[sp.id] } : null;
}

const pick = (list, id) => (Array.isArray(list) ? list.find((x) => x.id === id) || null : null);
/**
 * Sorts donnés par l'espèce à un niveau de personnage, d'après les choix d'origine :
 * [{ id, level: 0 (sort mineur) | niveau du sort ?, from (niveau de personnage), always: true, free?: 'long' | 'pb' }].
 * Le niveau du sort n'est pas connu ici (les données des sorts sont à part) : `spellLevel` vaut null pour les sorts
 * de niveau 1+ (Faerie Fire, Darkness…), 0 pour les sorts mineurs.
 */
export function speciesSpells(speciesId, origin = {}, charLevel = 1) {
  const sp = getSpecies(speciesId);
  if (!sp) return [];
  const out = [];
  let lin = null;
  if (sp.id === 'elf') lin = pick(ELVEN_LINEAGES, origin.lineage);
  if (sp.id === 'gnome') lin = pick(GNOMISH_LINEAGES, origin.lineage);
  if (sp.id === 'tiefling') lin = pick(FIENDISH_LEGACIES, origin.legacy);
  if (sp.id === 'tiefling') out.push({ id: 'thaumaturgy', spellLevel: 0, from: 1, always: true }); // Présence d'Outremonde
  if (!lin) return out;
  for (const c of lin.cantrips || []) out.push({ id: c, spellLevel: 0, from: 1, always: true });
  for (const c of lin.always || []) out.push({ id: c, spellLevel: null, from: 1, always: true, free: lin.freeUses || 'long' });
  for (const [lv, id] of Object.entries(lin.spells || {})) if (charLevel >= Number(lv)) out.push({ id, spellLevel: null, from: Number(lv), always: true, free: 'long' });
  return out;
}
/** Type de dégâts de la résistance draconique ou fiélonne choisie, ou null. */
export function speciesResistance(speciesId, origin = {}) {
  const sp = getSpecies(speciesId);
  if (sp?.id === 'dragonborn') return pick(DRACONIC_ANCESTRIES, origin.ancestry)?.damage || null;
  if (sp?.id === 'tiefling') return pick(FIENDISH_LEGACIES, origin.legacy)?.resist || null;
  return null;
}
/** Vision dans le noir (en pieds) d'une espèce et de son lignage (le Drow passe à 120). */
export function speciesDarkvision(speciesId, origin = {}) {
  const o = speciesOrigin(speciesId);
  if (!o) return 0;
  if (o.id === 'elf' && origin.lineage === 'drow') return 120;
  return o.darkvision || 0;
}
/** Vitesse d'une espèce et de son lignage (l'Elfe des bois passe à 35). */
export function speciesSpeed(speciesId, origin = {}) {
  const o = speciesOrigin(speciesId);
  if (!o) return 30;
  if (o.id === 'elf' && origin.lineage === 'wood-elf') return 35;
  return o.speed;
}

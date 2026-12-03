/* Création de personnage complète (SRD 5.2.1, « Character Creation ») : espèce, historique (augmentations de
   caractéristiques, don d'origine, compétences, outil, équipement), classe (compétences, équipement de départ, sorts),
   caractéristiques (tableau standard, achat de points à 27, tirage, saisie libre), langues.
   - creationOptions(classId, backgroundId, speciesId) : ce qu'il faut choisir (pour la création guidée) ;
   - validateCreation(choices, opts) : erreurs et avertissements FR/EN ;
   - buildCharacter(choices, opts) : fiche complète (newSheet), avec sheet.spells et sheet.build.
   Les choix « recommandés » sont ceux que le SRD recommande lui-même (texte d'aide, jamais une règle).
   Noms FR : VF 2024 (AideDD). Aucune mécanique inventée : la création ne fait que recopier les choix du joueur. */
import { RuleError, norm } from './util.js';
import { getClass, getSpecies, CLASSES } from './classes.js';
import { newSheet, derive } from './character.js';
import { SPELLCASTING, cantripsMax, preparedMax, spellEntry, BONUS_CANTRIPS } from './spells.js';
import { speciesOrigin, speciesSpells, speciesSpeed, speciesDarkvision } from './species.js';
import { FEATS, sheetSkillId } from './progression.js';

const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const AB = { str: ['Strength', 'Force'], dex: ['Dexterity', 'Dextérité'], con: ['Constitution', 'Constitution'], int: ['Intelligence', 'Intelligence'], wis: ['Wisdom', 'Sagesse'], cha: ['Charisma', 'Charisme'] };

// ------------------------------------------------------------ caractéristiques
/** Tableau standard (SRD) : 15, 14, 13, 12, 10, 8. */
export const STANDARD_ARRAY = Object.freeze([15, 14, 13, 12, 10, 8]);
/** Achat de points (table Ability Score Point Costs) : 27 points, valeurs de 8 à 15. */
export const POINT_BUY = Object.freeze({ budget: 27, min: 8, max: 15, cost: Object.freeze({ 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 }) });
/** Répartition suggérée du tableau standard par classe (table Standard Array by Class du SRD). */
export const STANDARD_ARRAY_BY_CLASS = Object.freeze({
  barbarian: { str: 15, dex: 13, con: 14, int: 10, wis: 12, cha: 8 }, bard: { str: 8, dex: 14, con: 12, int: 13, wis: 10, cha: 15 },
  cleric: { str: 14, dex: 8, con: 13, int: 10, wis: 15, cha: 12 }, druid: { str: 8, dex: 12, con: 14, int: 13, wis: 15, cha: 10 },
  fighter: { str: 15, dex: 14, con: 13, int: 8, wis: 10, cha: 12 }, monk: { str: 12, dex: 15, con: 13, int: 10, wis: 14, cha: 8 },
  paladin: { str: 15, dex: 10, con: 13, int: 8, wis: 12, cha: 14 }, ranger: { str: 12, dex: 15, con: 13, int: 8, wis: 14, cha: 10 },
  rogue: { str: 12, dex: 15, con: 13, int: 14, wis: 10, cha: 8 }, sorcerer: { str: 10, dex: 13, con: 14, int: 8, wis: 12, cha: 15 },
  warlock: { str: 8, dex: 14, con: 13, int: 12, wis: 10, cha: 15 }, wizard: { str: 8, dex: 12, con: 13, int: 15, wis: 14, cha: 10 },
});
/** Coût total d'un achat de points (null si une valeur sort de 8 à 15). */
export function pointBuyCost(scores) {
  let t = 0;
  for (const ab of ABS) {
    const v = Number(scores?.[ab]);
    if (!(v in POINT_BUY.cost)) return null;
    t += POINT_BUY.cost[v];
  }
  return t;
}

// ------------------------------------------------------------ outils, langues, objets
const I = (en, fr, cat, gp, extra = {}) => Object.freeze({ en, fr, cat, ...(gp !== undefined ? { gp } : {}), ...extra });
/** Outils du SRD : caractéristique associée (tables Tools). */
export const TOOLS = Object.freeze({
  'alchemists-supplies': I("Alchemist's Supplies", 'Matériel d’alchimiste', 'tool', 50, { ab: 'int', kind: 'artisan' }),
  'brewers-supplies': I("Brewer's Supplies", 'Matériel de brasseur', 'tool', 20, { ab: 'int', kind: 'artisan' }),
  'calligraphers-supplies': I("Calligrapher's Supplies", 'Matériel de calligraphe', 'tool', 10, { ab: 'dex', kind: 'artisan' }),
  'carpenters-tools': I("Carpenter's Tools", 'Outils de charpentier', 'tool', 8, { ab: 'str', kind: 'artisan' }),
  'cartographers-tools': I("Cartographer's Tools", 'Outils de cartographe', 'tool', 15, { ab: 'wis', kind: 'artisan' }),
  'cobblers-tools': I("Cobbler's Tools", 'Outils de cordonnier', 'tool', 5, { ab: 'dex', kind: 'artisan' }),
  'cooks-utensils': I("Cook's Utensils", 'Ustensiles de cuisinier', 'tool', 1, { ab: 'wis', kind: 'artisan' }),
  'glassblowers-tools': I("Glassblower's Tools", 'Outils de souffleur de verre', 'tool', 30, { ab: 'int', kind: 'artisan' }),
  'jewelers-tools': I("Jeweler's Tools", 'Outils de joaillier', 'tool', 25, { ab: 'int', kind: 'artisan' }),
  'leatherworkers-tools': I("Leatherworker's Tools", 'Outils de tanneur', 'tool', 5, { ab: 'dex', kind: 'artisan' }),
  'masons-tools': I("Mason's Tools", 'Outils de maçon', 'tool', 10, { ab: 'str', kind: 'artisan' }),
  'painters-supplies': I("Painter's Supplies", 'Matériel de peintre', 'tool', 10, { ab: 'wis', kind: 'artisan' }),
  'potters-tools': I("Potter's Tools", 'Outils de potier', 'tool', 10, { ab: 'int', kind: 'artisan' }),
  'smiths-tools': I("Smith's Tools", 'Outils de forgeron', 'tool', 20, { ab: 'str', kind: 'artisan' }),
  'tinkers-tools': I("Tinker's Tools", 'Outils de bricoleur', 'tool', 50, { ab: 'dex', kind: 'artisan' }),
  'weavers-tools': I("Weaver's Tools", 'Outils de tisserand', 'tool', 1, { ab: 'dex', kind: 'artisan' }),
  'woodcarvers-tools': I("Woodcarver's Tools", 'Outils de sculpteur sur bois', 'tool', 1, { ab: 'dex', kind: 'artisan' }),
  'disguise-kit': I('Disguise Kit', 'Kit de déguisement', 'tool', 25, { ab: 'cha' }),
  'forgery-kit': I('Forgery Kit', 'Kit de contrefaçon', 'tool', 15, { ab: 'dex' }),
  'herbalism-kit': I('Herbalism Kit', 'Matériel d’herboriste', 'tool', 5, { ab: 'int' }),
  'navigators-tools': I("Navigator's Tools", 'Instruments de navigateur', 'tool', 25, { ab: 'wis' }),
  'poisoners-kit': I("Poisoner's Kit", 'Kit d’empoisonneur', 'tool', 50, { ab: 'int' }),
  'thieves-tools': I("Thieves' Tools", 'Outils de voleur', 'tool', 25, { ab: 'dex' }),
  dice: I('Dice', 'Dés', 'tool', 0.1, { ab: 'wis', kind: 'gaming' }), dragonchess: I('Dragonchess', 'Échecs draconiques', 'tool', 1, { ab: 'wis', kind: 'gaming' }),
  'playing-cards': I('Playing Cards', 'Cartes à jouer', 'tool', 0.5, { ab: 'wis', kind: 'gaming' }), 'three-dragon-ante': I('Three-Dragon Ante', 'Jeu des trois dragons', 'tool', 1, { ab: 'wis', kind: 'gaming' }),
  bagpipes: I('Bagpipes', 'Cornemuse', 'tool', 30, { ab: 'cha', kind: 'instrument' }), drum: I('Drum', 'Tambour', 'tool', 6, { ab: 'cha', kind: 'instrument' }),
  dulcimer: I('Dulcimer', 'Tympanon', 'tool', 25, { ab: 'cha', kind: 'instrument' }), flute: I('Flute', 'Flûte', 'tool', 2, { ab: 'cha', kind: 'instrument' }),
  horn: I('Horn', 'Cor', 'tool', 3, { ab: 'cha', kind: 'instrument' }), lute: I('Lute', 'Luth', 'tool', 35, { ab: 'cha', kind: 'instrument' }),
  lyre: I('Lyre', 'Lyre', 'tool', 30, { ab: 'cha', kind: 'instrument' }), 'pan-flute': I('Pan Flute', 'Flûte de Pan', 'tool', 12, { ab: 'cha', kind: 'instrument' }),
  shawm: I('Shawm', 'Chalemie', 'tool', 2, { ab: 'cha', kind: 'instrument' }), viol: I('Viol', 'Viole', 'tool', 30, { ab: 'cha', kind: 'instrument' }),
});
/** Objets de l'équipement de départ (noms EN/FR, catégorie de sac, prix en po d'après les tables du SRD). */
export const ITEMS = Object.freeze({
  ...TOOLS,
  greataxe: I('Greataxe', 'Hache à deux mains', 'weapon', 30), handaxe: I('Handaxe', 'Hachette', 'weapon', 5), dagger: I('Dagger', 'Dague', 'weapon', 2),
  mace: I('Mace', 'Masse d’armes', 'weapon', 5), sickle: I('Sickle', 'Serpe', 'weapon', 1), quarterstaff: I('Quarterstaff', 'Bâton', 'weapon', 0.2),
  spear: I('Spear', 'Lance', 'weapon', 1), javelin: I('Javelin', 'Javeline', 'weapon', 0.5), longsword: I('Longsword', 'Épée longue', 'weapon', 15),
  greatsword: I('Greatsword', 'Épée à deux mains', 'weapon', 50), flail: I('Flail', 'Fléau d’armes', 'weapon', 10), scimitar: I('Scimitar', 'Cimeterre', 'weapon', 25),
  shortsword: I('Shortsword', 'Épée courte', 'weapon', 10), longbow: I('Longbow', 'Arc long', 'weapon', 50), shortbow: I('Shortbow', 'Arc court', 'weapon', 25),
  arrows: I('Arrows', 'Flèches', 'ammo', 0.05, { tracked: true }),
  'leather-armor': I('Leather Armor', 'Armure de cuir', 'armor', 10, { armor: 'leather' }), 'studded-leather-armor': I('Studded Leather Armor', 'Armure de cuir clouté', 'armor', 45, { armor: 'studded-leather' }),
  'chain-shirt': I('Chain Shirt', 'Chemise de mailles', 'armor', 50, { armor: 'chain-shirt' }), 'chain-mail': I('Chain Mail', 'Cotte de mailles', 'armor', 75, { armor: 'chain-mail' }),
  shield: I('Shield', 'Bouclier', 'armor', 10, { shield: true }),
  amulet: I('Amulet', 'Amulette', 'gear', 5), emblem: I('Emblem', 'Emblème', 'gear', 5), reliquary: I('Reliquary', 'Reliquaire', 'gear', 5),
  crystal: I('Crystal', 'Cristal', 'gear', 10), orb: I('Orb', 'Orbe', 'gear', 20), 'sprig-of-mistletoe': I('Sprig of Mistletoe', 'Branche de gui', 'gear', 1),
  backpack: I('Backpack', 'Sac à dos', 'gear', 2), bedroll: I('Bedroll', 'Sac de couchage', 'gear', 1), oil: I('Oil', 'Huile', 'consumable', 0.1, { tracked: true }),
  rations: I('Rations', 'Rations', 'consumable', 0.5, { tracked: true }), rope: I('Rope', 'Corde', 'gear', 1), tinderbox: I('Tinderbox', 'Boîte à amadou', 'gear', 0.5),
  torch: I('Torch', 'Torche', 'consumable', 0.01, { tracked: true }), waterskin: I('Waterskin', 'Outre', 'gear', 0.2), bell: I('Bell', 'Clochette', 'gear', 1),
  'lantern-bullseye': I('Bullseye Lantern', 'Lanterne sourde', 'gear', 10), costume: I('Costume', 'Costume', 'gear', 5), mirror: I('Mirror', 'Miroir', 'gear', 5),
  blanket: I('Blanket', 'Couverture', 'gear', 0.5), 'holy-water': I('Holy Water', 'Eau bénite', 'consumable', 25), lamp: I('Lamp', 'Lampe', 'gear', 0.5),
  robe: I('Robe', 'Robe', 'gear', 1), caltrops: I('Caltrops', 'Chausse-trappes', 'gear', 1), crowbar: I('Crowbar', 'Pied-de-biche', 'gear', 2),
  'ball-bearings': I('Ball Bearings', 'Billes', 'gear', 1), candle: I('Candle', 'Bougie', 'consumable', 0.01, { tracked: true }), 'lantern-hooded': I('Hooded Lantern', 'Lanterne à capote', 'gear', 5),
  book: I('Book', 'Livre', 'gear', 25), ink: I('Ink', 'Encre', 'gear', 10), 'ink-pen': I('Ink Pen', 'Plume', 'gear', 0.02), parchment: I('Parchment', 'Parchemin', 'gear', 0.1),
  quiver: I('Quiver', 'Carquois', 'gear', 1), pouch: I('Pouch', 'Bourse', 'gear', 0.5), 'clothes-travelers': I("Traveler's Clothes", 'Vêtements de voyage', 'gear', 2),
  'healers-kit': I("Healer's Kit", 'Trousse de soins', 'consumable', 5, { tracked: true, uses: 10 }), spellbook: I('Spellbook', 'Grimoire', 'gear', undefined),
});
/** Contenu des sacs d'équipement (SRD, « Adventuring Gear ») : [objet, quantité]. */
export const PACKS = Object.freeze({
  'burglars-pack': { en: "Burglar's Pack", fr: 'Sac de cambrioleur', items: [['backpack', 1], ['ball-bearings', 1], ['bell', 1], ['candle', 10], ['crowbar', 1], ['lantern-hooded', 1], ['oil', 7], ['rations', 5], ['rope', 1], ['tinderbox', 1], ['waterskin', 1]] },
  'dungeoneers-pack': { en: "Dungeoneer's Pack", fr: 'Sac d’exploration souterraine', items: [['backpack', 1], ['caltrops', 1], ['crowbar', 1], ['oil', 2], ['rations', 10], ['rope', 1], ['tinderbox', 1], ['torch', 10], ['waterskin', 1]] },
  'entertainers-pack': { en: "Entertainer's Pack", fr: 'Sac d’artiste', items: [['backpack', 1], ['bedroll', 1], ['bell', 1], ['lantern-bullseye', 1], ['costume', 3], ['mirror', 1], ['oil', 8], ['rations', 9], ['tinderbox', 1], ['waterskin', 1]] },
  'explorers-pack': { en: "Explorer's Pack", fr: 'Sac d’explorateur', items: [['backpack', 1], ['bedroll', 1], ['oil', 2], ['rations', 10], ['rope', 1], ['tinderbox', 1], ['torch', 10], ['waterskin', 1]] },
  'priests-pack': { en: "Priest's Pack", fr: 'Sac d’ecclésiastique', items: [['backpack', 1], ['blanket', 1], ['holy-water', 1], ['lamp', 1], ['rations', 7], ['robe', 1], ['tinderbox', 1]] },
  'scholars-pack': { en: "Scholar's Pack", fr: 'Sac d’érudit', items: [['backpack', 1], ['book', 1], ['ink', 1], ['ink-pen', 1], ['lamp', 1], ['oil', 10], ['parchment', 10], ['tinderbox', 1]] },
});
/** Armes de l'équipement de départ : ligne d'attaque (format sheet.weapons de la fiche 1.x). */
const WEAPONS = {
  greataxe: { die: '1d12', type: 'Slashing', props: 'Heavy, Two-Handed', mastery: 'Cleave' },
  handaxe: { die: '1d6', type: 'Slashing', props: 'Light, Thrown (Range 20/60)', mastery: 'Vex', range: '20/60' },
  dagger: { die: '1d4', type: 'Piercing', props: 'Finesse, Light, Thrown (Range 20/60)', mastery: 'Nick', range: '20/60', ability: 'finesse' },
  mace: { die: '1d6', type: 'Bludgeoning', props: '', mastery: 'Sap' },
  sickle: { die: '1d4', type: 'Slashing', props: 'Light', mastery: 'Nick' },
  quarterstaff: { die: '1d6', type: 'Bludgeoning', props: 'Versatile (1d8)', mastery: 'Topple' },
  spear: { die: '1d6', type: 'Piercing', props: 'Thrown (Range 20/60), Versatile (1d8)', mastery: 'Sap', range: '20/60' },
  javelin: { die: '1d6', type: 'Piercing', props: 'Thrown (Range 30/120)', mastery: 'Slow', range: '30/120' },
  longsword: { die: '1d8', type: 'Slashing', props: 'Versatile (1d10)', mastery: 'Sap' },
  greatsword: { die: '2d6', type: 'Slashing', props: 'Heavy, Two-Handed', mastery: 'Graze' },
  flail: { die: '1d8', type: 'Bludgeoning', props: '', mastery: 'Sap' },
  scimitar: { die: '1d6', type: 'Slashing', props: 'Finesse, Light', mastery: 'Nick', ability: 'finesse' },
  shortsword: { die: '1d6', type: 'Piercing', props: 'Finesse, Light', mastery: 'Vex', ability: 'finesse' },
  longbow: { die: '1d8', type: 'Piercing', props: 'Ammunition (Range 150/600; Arrow), Heavy, Two-Handed', mastery: 'Slow', range: '150/600', ability: 'dex', ranged: true, ammo: 'arrows' },
  shortbow: { die: '1d6', type: 'Piercing', props: 'Ammunition (Range 80/320; Arrow), Two-Handed', mastery: 'Vex', range: '80/320', ability: 'dex', ranged: true, ammo: 'arrows' },
};
/** Langues standard (table Standard Languages) et rares (Rare Languages). */
export const LANGUAGES = Object.freeze({
  standard: Object.freeze([['common', 'Common', 'Commun'], ['common-sign-language', 'Common Sign Language', 'Langue des signes commune'], ['draconic', 'Draconic', 'Draconique'],
    ['dwarvish', 'Dwarvish', 'Nain'], ['elvish', 'Elvish', 'Elfique'], ['giant', 'Giant', 'Géant'], ['gnomish', 'Gnomish', 'Gnome'], ['goblin', 'Goblin', 'Gobelin'],
    ['halfling', 'Halfling', 'Halfelin'], ['orc', 'Orc', 'Orc']].map(([id, en, fr]) => Object.freeze({ id, en, fr }))),
  rare: Object.freeze([['abyssal', 'Abyssal', 'Abyssal'], ['celestial', 'Celestial', 'Céleste'], ['deep-speech', 'Deep Speech', 'Profond'], ['druidic', 'Druidic', 'Druidique'],
    ['infernal', 'Infernal', 'Infernal'], ['primordial', 'Primordial', 'Primordial'], ['sylvan', 'Sylvan', 'Sylvestre'], ['thieves-cant', "Thieves' Cant", 'Argot des voleurs'],
    ['undercommon', 'Undercommon', 'Commun des profondeurs']].map(([id, en, fr]) => Object.freeze({ id, en, fr }))),
});

// ------------------------------------------------------------ historiques et classes
/**
 * Historiques du SRD 5.2.1 (Acolyte, Criminal, Sage, Soldier) : caractéristiques augmentables, don d'origine, compétences,
 * outil, équipement (A : objets + po ; B : 50 po). Les autres historiques restent en saisie libre.
 */
export const BACKGROUNDS = Object.freeze({
  acolyte: { id: 'acolyte', en: 'Acolyte', fr: 'Acolyte', abilities: ['int', 'wis', 'cha'], feat: 'magic-initiate', featList: 'cleric', skills: ['insight', 'religion'],
    tool: 'calligraphers-supplies', equipment: { A: { items: [['calligraphers-supplies', 1], ['book', 1, 'prayers', 'prières'], ['holy-symbol', 1], ['parchment', 10], ['robe', 1]], gp: 8 }, B: { items: [], gp: 50 } } },
  criminal: { id: 'criminal', en: 'Criminal', fr: 'Criminel', abilities: ['dex', 'con', 'int'], feat: 'alert', skills: ['sleight-of-hand', 'stealth'],
    tool: 'thieves-tools', equipment: { A: { items: [['dagger', 2], ['thieves-tools', 1], ['crowbar', 1], ['pouch', 2], ['clothes-travelers', 1]], gp: 16 }, B: { items: [], gp: 50 } } },
  sage: { id: 'sage', en: 'Sage', fr: 'Sage', abilities: ['con', 'int', 'wis'], feat: 'magic-initiate', featList: 'wizard', skills: ['arcana', 'history'],
    tool: 'calligraphers-supplies', equipment: { A: { items: [['quarterstaff', 1], ['calligraphers-supplies', 1], ['book', 1, 'history', 'histoire'], ['parchment', 8], ['robe', 1]], gp: 8 }, B: { items: [], gp: 50 } } },
  soldier: { id: 'soldier', en: 'Soldier', fr: 'Soldat', abilities: ['str', 'dex', 'con'], feat: 'savage-attacker', skills: ['athletics', 'intimidation'],
    tool: 'gaming-set', equipment: { A: { items: [['spear', 1], ['shortbow', 1], ['arrows', 20], ['gaming-set', 1], ['healers-kit', 1], ['quiver', 1], ['clothes-travelers', 1]], gp: 14 }, B: { items: [], gp: 50 } } },
});
const S = (n, from) => ({ n, from });
/**
 * Départ de chaque classe (tables « Core … Traits ») : compétences (nombre, liste ou 'any'), armes, armures, outils
 * (fixes ou à choisir), équipement de départ (options A, B, C).
 */
export const CLASS_START = Object.freeze({
  barbarian: { skills: S(2, ['animal-handling', 'athletics', 'intimidation', 'nature', 'perception', 'survival']), weapons: ['simple', 'martial'], armor: ['light', 'medium', 'shield'],
    equipment: { A: { items: [['greataxe', 1], ['handaxe', 4], ['explorers-pack', 1]], gp: 15 }, B: { items: [], gp: 75 } } },
  bard: { skills: S(3, 'any'), weapons: ['simple'], armor: ['light'], tools: { choose: 3, kind: 'instrument' },
    equipment: { A: { items: [['leather-armor', 1], ['dagger', 2], ['instrument', 1], ['entertainers-pack', 1]], gp: 19 }, B: { items: [], gp: 90 } } },
  cleric: { skills: S(2, ['history', 'insight', 'medicine', 'persuasion', 'religion']), weapons: ['simple'], armor: ['light', 'medium', 'shield'],
    equipment: { A: { items: [['chain-shirt', 1], ['shield', 1], ['mace', 1], ['holy-symbol', 1], ['priests-pack', 1]], gp: 7 }, B: { items: [], gp: 110 } } },
  druid: { skills: S(2, ['animal-handling', 'arcana', 'insight', 'medicine', 'nature', 'perception', 'religion', 'survival']), weapons: ['simple'], armor: ['light', 'shield'], tools: { fixed: ['herbalism-kit'] },
    languages: ['druidic'], equipment: { A: { items: [['leather-armor', 1], ['shield', 1], ['sickle', 1], ['quarterstaff', 1, 'druidic focus', 'focaliseur druidique'], ['explorers-pack', 1], ['herbalism-kit', 1]], gp: 9 }, B: { items: [], gp: 50 } } },
  fighter: { skills: S(2, ['acrobatics', 'animal-handling', 'athletics', 'history', 'insight', 'intimidation', 'persuasion', 'perception', 'survival']), weapons: ['simple', 'martial'], armor: ['light', 'medium', 'heavy', 'shield'],
    equipment: { A: { items: [['chain-mail', 1], ['greatsword', 1], ['flail', 1], ['javelin', 8], ['dungeoneers-pack', 1]], gp: 4 },
      B: { items: [['studded-leather-armor', 1], ['scimitar', 1], ['shortsword', 1], ['longbow', 1], ['arrows', 20], ['quiver', 1], ['dungeoneers-pack', 1]], gp: 11 }, C: { items: [], gp: 155 } } },
  monk: { skills: S(2, ['acrobatics', 'athletics', 'history', 'insight', 'religion', 'stealth']), weapons: ['simple', 'martial-light'], armor: [], tools: { choose: 1, kind: 'artisan-or-instrument' },
    equipment: { A: { items: [['spear', 1], ['dagger', 5], ['monk-tool', 1], ['explorers-pack', 1]], gp: 11 }, B: { items: [], gp: 50 } } },
  paladin: { skills: S(2, ['athletics', 'insight', 'intimidation', 'medicine', 'persuasion', 'religion']), weapons: ['simple', 'martial'], armor: ['light', 'medium', 'heavy', 'shield'],
    equipment: { A: { items: [['chain-mail', 1], ['shield', 1], ['longsword', 1], ['javelin', 6], ['holy-symbol', 1], ['priests-pack', 1]], gp: 9 }, B: { items: [], gp: 150 } } },
  ranger: { skills: S(3, ['animal-handling', 'athletics', 'insight', 'investigation', 'nature', 'perception', 'stealth', 'survival']), weapons: ['simple', 'martial'], armor: ['light', 'medium', 'shield'],
    equipment: { A: { items: [['studded-leather-armor', 1], ['scimitar', 1], ['shortsword', 1], ['longbow', 1], ['arrows', 20], ['quiver', 1], ['sprig-of-mistletoe', 1], ['explorers-pack', 1]], gp: 7 }, B: { items: [], gp: 150 } } },
  rogue: { skills: S(4, ['acrobatics', 'athletics', 'deception', 'insight', 'intimidation', 'investigation', 'perception', 'persuasion', 'sleight-of-hand', 'stealth']), weapons: ['simple', 'martial-finesse-light'], armor: ['light'],
    tools: { fixed: ['thieves-tools'] }, languages: ['thieves-cant'],
    equipment: { A: { items: [['leather-armor', 1], ['dagger', 2], ['shortsword', 1], ['shortbow', 1], ['arrows', 20], ['quiver', 1], ['thieves-tools', 1], ['burglars-pack', 1]], gp: 8 }, B: { items: [], gp: 100 } } },
  sorcerer: { skills: S(2, ['arcana', 'deception', 'insight', 'intimidation', 'persuasion', 'religion']), weapons: ['simple'], armor: [],
    equipment: { A: { items: [['spear', 1], ['dagger', 2], ['crystal', 1], ['dungeoneers-pack', 1]], gp: 28 }, B: { items: [], gp: 50 } } },
  warlock: { skills: S(2, ['arcana', 'deception', 'history', 'intimidation', 'investigation', 'nature', 'religion']), weapons: ['simple'], armor: ['light'],
    equipment: { A: { items: [['leather-armor', 1], ['sickle', 1], ['dagger', 2], ['orb', 1], ['book', 1, 'occult lore', 'savoir occulte'], ['scholars-pack', 1]], gp: 15 }, B: { items: [], gp: 100 } } },
  wizard: { skills: S(2, ['arcana', 'history', 'insight', 'investigation', 'medicine', 'nature', 'religion']), weapons: ['simple'], armor: [],
    equipment: { A: { items: [['dagger', 2], ['quarterstaff', 1, 'arcane focus', 'focaliseur arcanique'], ['robe', 1], ['spellbook', 1], ['scholars-pack', 1]], gp: 5 }, B: { items: [], gp: 55 } } },
});
/** Choix « recommandés » par le SRD lui-même (aide pour débuter) : style de combat, Polyvalent, expertise. */
export const RECOMMENDED = Object.freeze({
  fightingStyle: { fighter: 'defense' }, humanVersatile: 'skilled', expertise: { rogue: ['sleight-of-hand', 'stealth'], bard: ['performance', 'persuasion'] },
  druidForms: ['rat', 'riding-horse', 'spider', 'wolf'],
});
/** Maîtrises données par Ordre divin (Protecteur) et Ordre primitif (Gardien). */
const ORDER_PROFS = { protector: { weapons: ['martial'], armor: ['heavy'] }, warden: { weapons: ['martial'], armor: ['medium'] } };
const SKILLS = ['acrobatics', 'animal-handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature',
  'perception', 'performance', 'persuasion', 'religion', 'sleight-of-hand', 'stealth', 'survival'];
const HOLY_SYMBOLS = ['amulet', 'emblem', 'reliquary'];
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const toolsOf = (kind) => Object.entries(TOOLS).filter(([, t]) => (kind === 'artisan-or-instrument' ? t.kind === 'artisan' || t.kind === 'instrument' : t.kind === kind)).map(([id]) => id);

// ------------------------------------------------------------ ce qu'il faut choisir
/**
 * Choix de création pour une combinaison classe / historique / espèce (chacun facultatif) :
 * { class: { skills, equipment, tools, cantrips, prepared, spellbook, recommended, standardArray, options },
 *   background: { abilities, feat, featList, skills, tool, toolChoices?, equipment }, species: { sizes, choices }, languages }.
 */
export function creationOptions(classId, backgroundId, speciesId) {
  const c = getClass(classId), bg = BACKGROUNDS[slug(backgroundId)] || null, sp = speciesOrigin(speciesId);
  const out = { languages: { known: ['common'], choose: 2, from: LANGUAGES.standard.filter((l) => l.id !== 'common').map((l) => l.id) } };
  if (c) {
    const st = CLASS_START[c.id], sc = SPELLCASTING[c.id];
    const t = st.tools || {};
    out.class = {
      id: c.id, en: c.en, fr: c.fr, hd: c.hd, saves: c.saves, skills: { n: st.skills.n, from: st.skills.from === 'any' ? SKILLS : st.skills.from },
      weapons: st.weapons, armor: st.armor, tools: t.fixed ? { fixed: t.fixed } : t.choose ? { choose: t.choose, from: toolsOf(t.kind) } : null,
      equipment: Object.keys(st.equipment), standardArray: STANDARD_ARRAY_BY_CLASS[c.id],
      ...(sc ? { cantrips: cantripsMax(c.id, 1), prepared: preparedMax(c.id, 1), spellbook: sc.spellbook ? sc.spellbook.start : 0, recommended: sc.recommended, lists: [sc.list] } : {}),
      options: c.id === 'cleric' ? ['divine-order'] : c.id === 'druid' ? ['primal-order'] : c.id === 'fighter' ? ['fighting-style'] : [],
      ...(RECOMMENDED.fightingStyle[c.id] ? { recommendedFightingStyle: RECOMMENDED.fightingStyle[c.id] } : {}),
    };
  }
  if (bg) out.background = { ...bg, ...(bg.tool === 'gaming-set' ? { toolChoices: toolsOf('gaming') } : {}) };
  if (sp) out.species = { id: sp.id, sizes: sp.sizes, speed: sp.speed, darkvision: sp.darkvision, choices: sp.choices, traits: sp.traits };
  return out;
}

// ------------------------------------------------------------ validation
const E = (list, code, fr, en, params) => list.push({ code, fr, en, ...(params ? { params } : {}) });
const abName = (ab, lang) => AB[ab][lang === 'en' ? 0 : 1];
/** Augmentations d'historique valides : +2 et +1 sur deux caractéristiques différentes, ou +1 sur les trois. */
export function checkBackgroundBonus(bg, bonus) {
  const entries = Object.entries(bonus || {}).map(([k, v]) => [k, Number(v) || 0]).filter(([, v]) => v);
  if (!bg) return false;
  if (!entries.every(([k]) => bg.abilities.includes(k))) return false;
  const vals = entries.map(([, v]) => v).sort();
  return (vals.length === 2 && vals[0] === 1 && vals[1] === 2) || (vals.length === 3 && vals.every((v) => v === 1));
}

/**
 * Contrôle des choix de création. choices :
 * { name, species, origin: { size, ancestry, lineage, giant, legacy, spellAbility, keenSenses, skillful, versatileFeat },
 *   background, backgroundBonus: { car: 2|1 }, backgroundTool?, classId, skills: [ids], abilities: { method: 'standard'|'pointbuy'|'random'|'manual', base: {…} },
 *   equipment: { class: 'A'|'B'|'C', background: 'A'|'B', instrument?, instruments?: [3], holySymbol?, tool? (moine), gamingSet? },
 *   cantrips: [ids], spells: [ids] (préparés), spellbook: [ids] (magicien), feat: { cantrips, spell, ability } (Initié à la magie), versatile: {…} (Initié choisi par Polyvalent),
 *   options: { 'divine-order', 'primal-order' }, fightingStyle (guerrier), languages: [ids] }.
 * opts.spells : fiches SRD des sorts (srd-sorts.json) pour vérifier listes et niveaux. Renvoie { ok, errors, warnings } (messages FR et EN).
 */
export function validateCreation(choices = {}, opts = {}) {
  const errors = [], warnings = [];
  const ch = choices || {};
  const c = getClass(ch.classId), bg = BACKGROUNDS[slug(ch.background)] || null, sp = speciesOrigin(ch.species);
  const origin = ch.origin || {};
  if (!String(ch.name || '').trim()) E(errors, 'name-missing', 'Donne un nom au personnage.', 'Give the character a name.');
  if (!c) E(errors, 'class-missing', 'Choisis une classe.', 'Choose a class.');
  if (!sp) E(errors, 'species-missing', 'Choisis une espèce.', 'Choose a species.');
  if (!bg) {
    if (ch.background) E(warnings, 'background-custom', 'Historique hors SRD : saisis toi-même ses augmentations, son don et ses maîtrises avec le MJ.', 'Non-SRD background: enter its increases, feat and proficiencies yourself with the GM.');
    else E(errors, 'background-missing', 'Choisis un historique.', 'Choose a background.');
  }
  // caractéristiques
  const a = ch.abilities || {};
  const base = a.base || {};
  const method = a.method || 'standard';
  if (!ABS.every((ab) => Number.isInteger(Number(base[ab])))) E(errors, 'abilities-missing', 'Indique les six valeurs de caractéristique.', 'Enter all six ability scores.');
  else if (method === 'standard') {
    const v = ABS.map((ab) => Number(base[ab])).sort((x, y) => y - x);
    if (v.join() !== STANDARD_ARRAY.join()) E(errors, 'standard-array', 'Tableau standard : utilise une fois chacune des valeurs 15, 14, 13, 12, 10 et 8.', 'Standard Array: use each of 15, 14, 13, 12, 10 and 8 once.');
  } else if (method === 'pointbuy') {
    const cost = pointBuyCost(base);
    if (cost === null) E(errors, 'point-buy-range', 'Achat de points : chaque valeur va de 8 à 15.', 'Point Cost: each score must be between 8 and 15.');
    else if (cost > POINT_BUY.budget) E(errors, 'point-buy-budget', `Achat de points : ${cost} points dépensés sur 27.`, `Point Cost: ${cost} of 27 points spent.`, { cost });
    else if (cost < POINT_BUY.budget) E(warnings, 'point-buy-left', `Achat de points : il te reste ${POINT_BUY.budget - cost} points.`, `Point Cost: ${POINT_BUY.budget - cost} points left.`, { left: POINT_BUY.budget - cost });
  } else if (method === 'random' || method === 'manual') {
    if (!ABS.every((ab) => Number(base[ab]) >= 3 && Number(base[ab]) <= 18)) E(errors, 'random-range', 'Tirage (4d6, on garde les trois meilleurs) : chaque valeur va de 3 à 18.', 'Random Generation (4d6, keep the highest three): each score is between 3 and 18.');
    if (method === 'manual') E(warnings, 'abilities-manual', 'Valeurs saisies librement : vérifie la méthode avec le MJ.', 'Scores entered freely: check the method with the GM.');
  } else E(errors, 'abilities-method', 'Méthode de caractéristiques inconnue.', 'Unknown ability score method.');
  if (bg) {
    if (!checkBackgroundBonus(bg, ch.backgroundBonus)) {
      E(errors, 'background-bonus', `Historique ${bg.fr} : +2 à une et +1 à une autre de ces caractéristiques (${bg.abilities.map((x) => abName(x, 'fr')).join(', ')}), ou +1 aux trois.`,
        `${bg.en} background: +2 to one and +1 to another of ${bg.abilities.map((x) => abName(x, 'en')).join(', ')}, or +1 to all three.`);
    } else for (const [ab, n] of Object.entries(ch.backgroundBonus)) if ((Number(base[ab]) || 0) + Number(n) > 20) E(errors, 'ability-over-20', `${abName(ab, 'fr')} ne peut pas dépasser 20.`, `${abName(ab, 'en')} can't go above 20.`);
    if (bg.tool === 'gaming-set' && !(TOOLS[ch.backgroundTool]?.kind === 'gaming')) E(errors, 'background-tool', 'Soldat : choisis un jeu (dés, échecs draconiques, cartes, jeu des trois dragons).', 'Soldier: choose a Gaming Set (dice, dragonchess, playing cards, three-dragon ante).');
  }
  // espèce
  if (sp) {
    if (origin.size && !sp.sizes.includes(origin.size)) E(errors, 'species-size', `Taille possible : ${sp.sizes.join(' ou ')}.`, `Possible size: ${sp.sizes.join(' or ')}.`);
    if (sp.sizes.length > 1 && !origin.size) E(warnings, 'species-size-default', 'Taille non choisie : Moyenne par défaut.', 'No size chosen: Medium by default.');
    for (const [k, list] of Object.entries(sp.choices || {})) {
      const v = origin[k];
      if (Array.isArray(list) && !list.some((x) => (typeof x === 'string' ? x : x.id) === v)) E(errors, `species-${k}`, `Espèce : choix « ${k} » manquant ou invalide.`, `Species: choice "${k}" is missing or invalid.`, { choice: k });
      if (list === 'skill' && !SKILLS.includes(v)) E(errors, 'species-skillful', 'Humain (Compétent) : choisis une compétence.', 'Human (Skillful): choose a skill.');
      if (list === 'origin-feat' && FEATS[slug(v)]?.cat !== 'origin') E(errors, 'species-versatile', 'Humain (Polyvalent) : choisis un don d’origine (Doué est recommandé).', 'Human (Versatile): choose an Origin feat (Skilled is recommended).');
    }
  }
  // classe : compétences, équipement, outils, options
  if (c) {
    const st = CLASS_START[c.id];
    const from = st.skills.from === 'any' ? SKILLS : st.skills.from;
    const sk = (ch.skills || []).map(slug);
    if (sk.length !== st.skills.n || new Set(sk).size !== sk.length || !sk.every((x) => from.includes(x))) {
      E(errors, 'class-skills', `${c.fr} : choisis ${st.skills.n} compétences différentes dans la liste de la classe.`, `${c.en}: choose ${st.skills.n} different skills from the class list.`, { n: st.skills.n });
    }
    const dup = sk.filter((x) => (bg?.skills || []).includes(x) || x === origin.keenSenses || x === origin.skillful);
    if (dup.length) E(warnings, 'skill-duplicate', `Compétence déjà donnée par l’historique ou l’espèce : ${dup.join(', ')} (la maîtrise ne se cumule pas : choisis-en une autre).`, `Skill already granted by your background or species: ${dup.join(', ')} (proficiency doesn't stack: pick another).`);
    const eq = ch.equipment || {};
    if (!st.equipment[eq.class || 'A']) E(errors, 'class-equipment', `${c.fr} : option d’équipement inconnue.`, `${c.en}: unknown equipment option.`);
    const items = st.equipment[eq.class || 'A']?.items || [];
    if (items.some(([id]) => id === 'instrument') && !(TOOLS[eq.instrument]?.kind === 'instrument')) E(errors, 'equipment-instrument', 'Choisis ton instrument de musique.', 'Choose your Musical Instrument.');
    if ((items.some(([id]) => id === 'holy-symbol') || (bg && (bg.equipment[eq.background || 'A']?.items || []).some(([id]) => id === 'holy-symbol'))) && !HOLY_SYMBOLS.includes(eq.holySymbol)) {
      E(errors, 'equipment-holy-symbol', 'Choisis la forme de ton symbole sacré (amulette, emblème, reliquaire).', 'Choose your Holy Symbol (amulet, emblem, reliquary).');
    }
    if (st.tools?.choose) {
      const tl = (ch.tools || []).map(slug);
      const ok = toolsOf(st.tools.kind);
      if (tl.length !== st.tools.choose || !tl.every((x) => ok.includes(x))) E(errors, 'class-tools', `${c.fr} : choisis ${st.tools.choose} outil(s) ou instrument(s) de la classe.`, `${c.en}: choose ${st.tools.choose} tool(s) or instrument(s) for the class.`);
    }
    if (c.id === 'fighter') {
      const fs = slug(ch.fightingStyle);
      if (FEATS[fs]?.cat !== 'fighting-style') E(errors, 'fighting-style', 'Guerrier : choisis un don de style de combat (Défense est recommandé).', 'Fighter: choose a Fighting Style feat (Defense is recommended).');
    }
    if (c.id === 'cleric' && !['protector', 'thaumaturge'].includes(ch.options?.['divine-order'])) E(errors, 'divine-order', 'Clerc : choisis ton Ordre divin (Protecteur ou Thaumaturge).', 'Cleric: choose your Divine Order (Protector or Thaumaturge).');
    if (c.id === 'druid' && !['magician', 'warden'].includes(ch.options?.['primal-order'])) E(errors, 'primal-order', 'Druide : choisis ton Ordre primitif (Mage ou Gardien).', 'Druid: choose your Primal Order (Magician or Warden).');
    // sorts de départ
    const sc = SPELLCASTING[c.id];
    if (sc) {
      const lib = new Map((opts.spells || []).map((r) => [r.id, r]));
      const extraLists = Object.entries(ch.options || {}).map(([k, v]) => BONUS_CANTRIPS[`${k}:${v}`]).filter((b) => b && b.classId === c.id).map((b) => b.list);
      const check = (ids, lvl, what, lists) => {
        for (const id of ids) {
          const r = lib.get(id);
          if (!r) { if (lib.size) E(errors, 'spell-unknown', `Sort inconnu : ${id}.`, `Unknown spell: ${id}.`); continue; }
          if (r.lvl !== lvl || !r.cls.some((x) => lists.includes(x))) E(errors, 'spell-not-allowed', `${r.fr || r.n} : pas un ${what} de la liste ${c.fr === 'Occultiste' ? 'd’occultiste' : `de ${c.fr.toLowerCase()}`}.`, `${r.n}: not a ${what === 'sort mineur' ? 'cantrip' : 'level 1 spell'} on the ${c.en} list.`);
        }
      };
      const cmax = cantripsMax(c.id, 1, ch.options || {});
      const cans = ch.cantrips || [];
      if (cans.length !== cmax || new Set(cans).size !== cans.length) E(errors, 'cantrips-count', `${c.fr} : choisis ${cmax} sorts mineurs.`, `${c.en}: choose ${cmax} cantrips.`, { n: cmax });
      check(cans, 0, 'sort mineur', [sc.list, ...extraLists]);
      const prep = ch.spells || [];
      const pmax = preparedMax(c.id, 1);
      if (prep.length !== pmax || new Set(prep).size !== prep.length) E(errors, 'prepared-count', `${c.fr} : prépare ${pmax} sorts de niveau 1.`, `${c.en}: prepare ${pmax} level 1 spells.`, { n: pmax });
      check(prep, 1, 'sort de niveau 1', [sc.list]);
      if (sc.spellbook) {
        const book = ch.spellbook || [];
        if (book.length !== sc.spellbook.start || new Set(book).size !== book.length) E(errors, 'spellbook-count', `Magicien : ton grimoire commence avec ${sc.spellbook.start} sorts de niveau 1.`, `Wizard: your spellbook starts with ${sc.spellbook.start} level 1 spells.`);
        check(book, 1, 'sort de niveau 1', [sc.list]);
        if (!prep.every((x) => book.includes(x))) E(errors, 'prepared-not-in-book', 'Magicien : les sorts préparés viennent de ton grimoire.', 'Wizard: prepared spells come from your spellbook.');
      }
    }
  }
  // dons d'origine qui demandent des choix (Initié à la magie, Doué)
  const featChecks = [];
  if (bg?.feat) featChecks.push([bg.feat, bg.featList, ch.feat || {}, 'background']);
  if (sp?.id === 'human' && origin.versatileFeat) featChecks.push([slug(origin.versatileFeat), slug(ch.versatile?.list || ''), ch.versatile || {}, 'versatile']);
  const lib = new Map((opts.spells || []).map((r) => [r.id, r]));
  for (const [fid, list, fc, where] of featChecks) {
    if (fid === 'magic-initiate') {
      const L = { cleric: 'Cleric', druid: 'Druid', wizard: 'Wizard' }[list];
      if (!L) { E(errors, 'magic-initiate-list', 'Initié à la magie : choisis la liste (clerc, druide ou magicien).', 'Magic Initiate: choose the list (Cleric, Druid or Wizard).', { where }); continue; }
      if ((fc.cantrips || []).length !== 2 || !fc.spell) E(errors, 'magic-initiate-spells', 'Initié à la magie : choisis 2 sorts mineurs et 1 sort de niveau 1 de la liste.', 'Magic Initiate: choose 2 cantrips and 1 level 1 spell from the list.', { where });
      if (!['int', 'wis', 'cha'].includes(fc.ability)) E(errors, 'magic-initiate-ability', 'Initié à la magie : choisis Intelligence, Sagesse ou Charisme comme caractéristique d’incantation.', 'Magic Initiate: choose Intelligence, Wisdom or Charisma as your spellcasting ability.', { where });
      for (const [id, lvl] of [...(fc.cantrips || []).map((x) => [x, 0]), ...(fc.spell ? [[fc.spell, 1]] : [])]) {
        const r = lib.get(id);
        if (r && (r.lvl !== lvl || !r.cls.includes(L))) E(errors, 'magic-initiate-spell', `${r.fr || r.n} n’est pas un sort de niveau ${lvl} de la liste ${L}.`, `${r.n} isn't a level ${lvl} ${L} spell.`, { where });
      }
    }
    if (fid === 'skilled' && (fc.skills || []).length !== 3) E(errors, 'skilled-choices', 'Doué : choisis trois compétences ou outils.', 'Skilled: choose three skills or tools.', { where });
  }
  const langs = (ch.languages || []).map(slug);
  if (langs.length !== 2) E(warnings, 'languages', 'Langues : le Commun et deux langues standard au choix.', 'Languages: Common plus two standard languages of your choice.');
  return { ok: !errors.length, errors, warnings };
}

// ------------------------------------------------------------ construction de la fiche
const toolEntry = (id) => { const t = TOOLS[id]; return t ? { id, name: t.fr, nameEn: t.en, ability: t.ab, prof: 1 } : null; };
function addItems(inv, list, eq, bgTool) {
  const put = (id, qty, noteEn, noteFr) => {
    const it = ITEMS[id];
    if (!it) return;
    const name = noteFr ? `${it.fr} (${noteFr})` : it.fr, nameEn = noteEn ? `${it.en} (${noteEn})` : it.en;
    const ex = inv.find((x) => x.nameEn === nameEn);
    const q = it.uses ? it.uses * qty : qty;
    if (ex) { ex.qty += q; return; }
    inv.push({ name, nameEn, qty: q, cat: it.cat, ...(it.tracked ? { tracked: true } : {}), ...(it.gp !== undefined && !it.uses ? { value: it.gp } : {}), ...(it.uses ? { note: `${it.uses} utilisations / uses` } : {}) });
  };
  for (const [id0, qty, noteEn, noteFr] of list) {
    let id = id0;
    if (id === 'instrument') id = eq.instrument;
    if (id === 'holy-symbol') id = eq.holySymbol;
    if (id === 'gaming-set') id = bgTool;
    if (id === 'monk-tool') id = eq.tool;
    if (PACKS[id]) { for (const [x, n] of PACKS[id].items) put(x, n * qty); continue; }
    put(id, qty, noteEn, noteFr);
  }
}

/**
 * Fiche complète depuis les choix de création (voir validateCreation). opts : { spells (srd-sorts.json), lang, force (construire
 * malgré les erreurs), attacks (true par défaut : lignes d'attaque pour les armes de départ) }.
 * Renvoie { sheet, warnings } ; lève RuleError (code 'creation-invalid', `errors` attaché) si les choix sont invalides.
 */
export function buildCharacter(choices = {}, opts = {}) {
  const v = validateCreation(choices, opts);
  if (!v.ok && !opts.force) {
    const e = new RuleError(v.errors.map((x) => (opts.lang === 'en' ? x.en : x.fr)).join(' '), 'creation-invalid');
    e.errors = v.errors;
    throw e;
  }
  const ch = choices;
  const c = getClass(ch.classId) || CLASSES.fighter, bg = BACKGROUNDS[slug(ch.background)] || null, sp = getSpecies(ch.species);
  const origin = { ...(ch.origin || {}) };
  const st = CLASS_START[c.id];
  const eq = ch.equipment || {};
  // caractéristiques : base + historique
  const abilities = Object.fromEntries(ABS.map((ab) => [ab, Math.min(20, (Number(ch.abilities?.base?.[ab]) || 10) + (Number(ch.backgroundBonus?.[ab]) || 0))]));
  // compétences : classe, historique, espèce (Sens aiguisés, Compétent), don Doué
  const skills = {};
  const prof = (id) => { const k = slug(id); if (SKILLS.includes(k)) skills[sheetSkillId(k)] = 1; }; // identifiants de la fiche (G2)
  (ch.skills || []).forEach(prof); (bg?.skills || []).forEach(prof);
  if (origin.keenSenses) prof(origin.keenSenses);
  if (origin.skillful) prof(origin.skillful);
  // dons : don d'origine de l'historique, Polyvalent (humain), style de combat (guerrier)
  const feats = [];
  const buildFeats = {};
  if (bg?.feat) { feats.push(bg.feat); if (bg.feat === 'magic-initiate') buildFeats['magic-initiate'] = [{ list: bg.featList, ability: ch.feat?.ability || null, source: 'background' }]; }
  const vf = sp?.id === 'human' ? slug(origin.versatileFeat) : '';
  if (vf && !(vf === 'magic-initiate' && feats.includes(vf) && slug(ch.versatile?.list) === bg?.featList)) {
    if (!feats.includes(vf) || FEATS[vf]?.repeatable) feats.push(vf);
    if (vf === 'magic-initiate') (buildFeats['magic-initiate'] = buildFeats['magic-initiate'] || []).push({ list: slug(ch.versatile?.list), ability: ch.versatile?.ability || null, source: 'species' });
    if (vf === 'skilled') for (const k of ch.versatile?.skills || []) prof(k);
  }
  if (bg?.feat === 'skilled') for (const k of ch.feat?.skills || []) prof(k);
  if (c.id === 'fighter' && FEATS[slug(ch.fightingStyle)]?.cat === 'fighting-style') feats.push(slug(ch.fightingStyle));
  // outils et langues
  const tools = [];
  const addTool = (id) => { const t = toolEntry(id); if (t && !tools.some((x) => x.id === id)) tools.push(t); };
  if (bg) addTool(bg.tool === 'gaming-set' ? ch.backgroundTool : bg.tool);
  (st.tools?.fixed || []).forEach(addTool);
  (ch.tools || []).map(slug).forEach(addTool);
  const langName = (id) => { const l = [...LANGUAGES.standard, ...LANGUAGES.rare].find((x) => x.id === slug(id)); return l ? l.en : String(id); };
  const languages = [...new Set(['Common', ...(ch.languages || []).map(langName), ...(st.languages || []).map(langName)])];
  // équipement : classe + historique, armure et bouclier portés, attaques
  const inventory = [];
  const classEq = st.equipment[eq.class || 'A'] || st.equipment.A;
  const bgEq = bg ? bg.equipment[eq.background || 'A'] || bg.equipment.A : { items: [], gp: 0 };
  addItems(inventory, classEq.items, eq, ch.backgroundTool);
  addItems(inventory, bgEq.items, eq, ch.backgroundTool);
  const armorItem = classEq.items.map(([id]) => ITEMS[id]).find((x) => x?.armor);
  const shield = classEq.items.some(([id]) => id === 'shield') ? 2 : 0;
  const weapons = [];
  if (opts.attacks !== false) {
    for (const [id] of [...classEq.items, ...bgEq.items]) {
      const w = WEAPONS[id];
      if (!w || weapons.some((x) => x.id === `w-${id}`)) continue;
      weapons.push({ id: `w-${id}`, name: ITEMS[id].fr, nameEn: ITEMS[id].en, die: w.die, ability: w.ability || 'str', type: w.type, props: w.props, mastery: w.mastery,
        ...(w.range ? { range: w.range } : {}), ...(w.ranged ? { ranged: true } : {}), ...(w.ammo ? { ammo: w.ammo } : {}) });
    }
  }
  // sorts : classe (sorts mineurs, préparés, grimoire), Initié à la magie, espèce
  const lib = new Map((opts.spells || []).map((r) => [r.id, r]));
  const rec = (id, lvl) => lib.get(id) || { id, name: id, nameEn: id, level: lvl };
  const spells = [];
  const pushSpell = (e) => { if (e && !spells.some((x) => x.id === e.id && (x.classId || '') === (e.classId || ''))) spells.push(e); };
  const sc = SPELLCASTING[c.id];
  if (sc) {
    for (const id of ch.cantrips || []) pushSpell(spellEntry(rec(id, 0), { classId: c.id, source: 'class' }));
    if (sc.spellbook) for (const id of ch.spellbook || []) pushSpell(spellEntry(rec(id, 1), { classId: c.id, book: true, prepared: (ch.spells || []).includes(id), source: 'class' }));
    for (const id of ch.spells || []) pushSpell(spellEntry(rec(id, 1), { classId: c.id, prepared: true, source: 'class', ...(sc.spellbook ? { book: true } : {}) }));
  }
  const resources = {};
  const pbResources = [];
  for (const fc of [bg?.feat === 'magic-initiate' ? ch.feat : null, vf === 'magic-initiate' ? ch.versatile : null]) {
    if (!fc) continue;
    for (const id of fc.cantrips || []) pushSpell(spellEntry(rec(id, 0), { always: true, source: 'feat', ability: fc.ability }));
    if (fc.spell) {
      const rid = `magic-initiate-${fc.spell}`;
      const r = rec(fc.spell, 1);
      resources[rid] = { max: 1, used: 0, recover: 'long', name: `Initié à la magie : ${r.fr || r.name || fc.spell}`, nameEn: `Magic Initiate: ${r.n || r.nameEn || fc.spell}`, auto: false };
      pushSpell(spellEntry(r, { always: true, source: 'feat', ability: fc.ability, free: rid }));
    }
  }
  for (const x of sp ? speciesSpells(sp.id, origin, 1) : []) {
    const e = spellEntry(rec(x.id, x.spellLevel ?? 1), { always: true, source: 'species', ability: origin.spellAbility });
    if (x.free === 'pb') {
      const rid = `species-${x.id}`;
      resources[rid] = { max: 2, used: 0, recover: 'long', name: `${speciesOrigin(sp.id).fr} : ${e.name}`, nameEn: `${speciesOrigin(sp.id).en}: ${e.nameEn}`, auto: false };
      pbResources.push(rid); // autant de lancements que le bonus de maîtrise : mis à jour par l'action advance
      e.free = rid;
    }
    pushSpell(e);
  }
  // vision et taille
  const dv = sp ? speciesDarkvision(sp.id, origin) : 0;
  const sheet = newSheet({
    name: String(ch.name || '').trim() || (opts.lang === 'en' ? 'Unnamed' : 'Sans nom'), player: ch.player, species: sp?.id || ch.species,
    size: origin.size || speciesOrigin(sp?.id)?.sizes?.[0] || 'Medium', speed: sp ? speciesSpeed(sp.id, origin) : 30,
    vision: dv ? `Darkvision ${dv} ft.` : '', background: bg ? bg.en : String(ch.background || ''), alignment: ch.alignment, notes: ch.notes,
    classes: [{ id: c.id, level: 1 }], abilities, skills, feats, tools, languages, inventory, weapons,
    ...(armorItem ? { armor: armorItem.armor } : {}), shield,
    money: { gp: (classEq.gp || 0) + (bgEq.gp || 0) }, resources,
  }, { lang: opts.lang });
  for (const rid of pbResources) if (sheet.resources[rid]) sheet.resources[rid].max = derive(sheet).pb;
  sheet.spells = spells;
  sheet.build = {
    origin: { ...origin, background: bg?.id || null, backgroundBonus: { ...(ch.backgroundBonus || {}) }, method: ch.abilities?.method || 'standard', base: { ...(ch.abilities?.base || {}) },
      equipment: { class: eq.class || 'A', background: eq.background || 'A' } },
    options: { ...Object.fromEntries(Object.entries(ch.options || {}).map(([k, x]) => [slug(k), slug(x)])), ...(c.id === 'fighter' && ch.fightingStyle ? { 'fighting-style': slug(ch.fightingStyle) } : {}) },
    feats: buildFeats, ...(pbResources.length ? { pbResources } : {}),
    proficiencies: { weapons: [...new Set([...st.weapons, ...(ORDER_PROFS[ch.options?.['divine-order']]?.weapons || []), ...(ORDER_PROFS[ch.options?.['primal-order']]?.weapons || [])])],
      armor: [...new Set([...st.armor, ...(ORDER_PROFS[ch.options?.['divine-order']]?.armor || []), ...(ORDER_PROFS[ch.options?.['primal-order']]?.armor || [])])] },
    levels: [{ level: 1, classId: c.id, classLevel: 1, hp: sheet.hp.max, created: true, at: opts.now || new Date().toISOString() }],
  };
  return { sheet, warnings: v.warnings };
}

/* Termes de jeu partagés EN/FR (VF 2024 d'AideDD) : caractéristiques, compétences, états, actions, dégâts, monnaie.
   Module pur, utilisé par le moteur de règles, le serveur et le client. */
import { norm } from './rules/util.js';

export const ABILITIES = Object.freeze([
  { id: 'str', en: 'Strength', fr: 'Force', abbr: { en: 'STR', fr: 'FOR' } },
  { id: 'dex', en: 'Dexterity', fr: 'Dextérité', abbr: { en: 'DEX', fr: 'DEX' } },
  { id: 'con', en: 'Constitution', fr: 'Constitution', abbr: { en: 'CON', fr: 'CON' } },
  { id: 'int', en: 'Intelligence', fr: 'Intelligence', abbr: { en: 'INT', fr: 'INT' } },
  { id: 'wis', en: 'Wisdom', fr: 'Sagesse', abbr: { en: 'WIS', fr: 'SAG' } },
  { id: 'cha', en: 'Charisma', fr: 'Charisme', abbr: { en: 'CHA', fr: 'CHA' } },
]);
export const ABILITY_IDS = Object.freeze(ABILITIES.map((a) => a.id));

export const SKILLS = Object.freeze([
  { id: 'acrobatics', en: 'Acrobatics', fr: 'Acrobaties', ab: 'dex' },
  { id: 'animal', en: 'Animal Handling', fr: 'Dressage', ab: 'wis' },
  { id: 'arcana', en: 'Arcana', fr: 'Arcanes', ab: 'int' },
  { id: 'athletics', en: 'Athletics', fr: 'Athlétisme', ab: 'str' },
  { id: 'deception', en: 'Deception', fr: 'Tromperie', ab: 'cha' },
  { id: 'history', en: 'History', fr: 'Histoire', ab: 'int' },
  { id: 'insight', en: 'Insight', fr: 'Intuition', ab: 'wis' },
  { id: 'intimidation', en: 'Intimidation', fr: 'Intimidation', ab: 'cha' },
  { id: 'investigation', en: 'Investigation', fr: 'Investigation', ab: 'int' },
  { id: 'medicine', en: 'Medicine', fr: 'Médecine', ab: 'wis' },
  { id: 'nature', en: 'Nature', fr: 'Nature', ab: 'int' },
  { id: 'perception', en: 'Perception', fr: 'Perception', ab: 'wis' },
  { id: 'performance', en: 'Performance', fr: 'Représentation', ab: 'cha' },
  { id: 'persuasion', en: 'Persuasion', fr: 'Persuasion', ab: 'cha' },
  { id: 'religion', en: 'Religion', fr: 'Religion', ab: 'int' },
  { id: 'sleight', en: 'Sleight of Hand', fr: 'Escamotage', ab: 'dex' },
  { id: 'stealth', en: 'Stealth', fr: 'Discrétion', ab: 'dex' },
  { id: 'survival', en: 'Survival', fr: 'Survie', ab: 'wis' },
]);

/** Les 14 états du SRD 5.2.1 (l'Épuisement est suivi à part, par niveau). incap : inclut Incapable d'agir (rompt la Concentration). */
export const CONDITIONS = Object.freeze([
  { id: 'blinded', en: 'Blinded', fr: 'Aveuglé',
    brief: { fr: 'Échoue ce qui demande la vue ; tes attaques avec désavantage, celles contre toi avec avantage.', en: 'Fail checks needing sight; your attacks have Disadvantage, attacks against you Advantage.' } },
  { id: 'charmed', en: 'Charmed', fr: 'Charmé',
    brief: { fr: 'Ne peut pas attaquer le charmeur ; il a l’avantage aux tests sociaux contre toi.', en: "Can't attack the charmer; it has Advantage on social checks against you." } },
  { id: 'deafened', en: 'Deafened', fr: 'Assourdi',
    brief: { fr: 'N’entend rien ; échoue ce qui demande l’ouïe.', en: "Can't hear; fail checks needing hearing." } },
  { id: 'frightened', en: 'Frightened', fr: 'Effrayé',
    brief: { fr: 'Désavantage aux tests et attaques tant que la source est visible ; ne peut pas s’en approcher.', en: "Disadvantage on checks and attacks while the source is in sight; can't move closer to it." } },
  { id: 'grappled', en: 'Grappled', fr: 'Agrippé',
    brief: { fr: 'Vitesse 0 ; désavantage aux attaques contre autre chose que l’agrippeur.', en: 'Speed 0; Disadvantage on attacks against targets other than the grappler.' } },
  { id: 'incapacitated', en: 'Incapacitated', fr: 'Incapable d’agir', alias: ['neutralise', 'incapable'], incap: true,
    brief: { fr: 'Pas d’action, pas d’action bonus, pas de réaction ; ne peut pas parler ; Concentration rompue ; désavantage à l’initiative.', en: "No actions, Bonus Actions or Reactions; can't speak; Concentration is broken; Disadvantage on Initiative." } },
  { id: 'invisible', en: 'Invisible', fr: 'Invisible',
    brief: { fr: 'Avantage à l’initiative ; avantage à tes attaques et désavantage aux attaques contre toi, sauf face à une créature qui peut te voir.', en: 'Advantage on Initiative; Advantage on your attacks and Disadvantage on attacks against you, except against a creature that can see you.' } },
  { id: 'paralyzed', en: 'Paralyzed', fr: 'Paralysé', incap: true,
    brief: { fr: 'Incapable d’agir, vitesse 0, rate les sauvegardes For/Dex ; attaques contre toi avec avantage ; un coup à 1,5 m = critique.', en: 'Incapacitated, Speed 0, fail Str/Dex saves; attacks against you have Advantage; hits within 5 ft are Critical Hits.' } },
  { id: 'petrified', en: 'Petrified', fr: 'Pétrifié', incap: true,
    brief: { fr: 'Changé en pierre : incapable d’agir, vitesse 0, rate les sauvegardes For/Dex, attaques contre toi avec avantage, résistance à tous les dégâts, immunité à l’état Empoisonné.', en: 'Turned to stone: Incapacitated, Speed 0, fail Str/Dex saves, attacks against you have Advantage, Resistance to all damage, Immunity to the Poisoned condition.' } },
  { id: 'poisoned', en: 'Poisoned', fr: 'Empoisonné',
    brief: { fr: 'Désavantage aux jets d’attaque et aux tests de caractéristique.', en: 'Disadvantage on attack rolls and ability checks.' } },
  { id: 'prone', en: 'Prone', fr: 'À terre',
    brief: { fr: 'Désavantage à tes attaques ; attaques à 1,5 m contre toi avec avantage, à distance avec désavantage. Se relever = moitié de la vitesse.', en: 'Disadvantage on your attacks; attacks within 5 ft have Advantage, ranged ones Disadvantage. Standing up costs half your Speed.' } },
  { id: 'restrained', en: 'Restrained', fr: 'Entravé',
    brief: { fr: 'Vitesse 0 ; désavantage à tes attaques et sauvegardes de Dex ; attaques contre toi avec avantage.', en: 'Speed 0; Disadvantage on your attacks and Dex saves; attacks against you have Advantage.' } },
  { id: 'stunned', en: 'Stunned', fr: 'Étourdi', incap: true,
    brief: { fr: 'Incapable d’agir, rate les sauvegardes For/Dex, attaques contre toi avec avantage.', en: 'Incapacitated, fail Str/Dex saves, attacks against you have Advantage.' } },
  { id: 'unconscious', en: 'Unconscious', fr: 'Inconscient', incap: true,
    brief: { fr: 'À terre et incapable d’agir, lâche ce qu’il tient ; vitesse 0, rate les sauvegardes For/Dex ; attaques contre toi avec avantage, un coup à 1,5 m = critique. Reste à terre en se réveillant.', en: 'Prone and Incapacitated, drops held items; Speed 0, fail Str/Dex saves; attacks against you have Advantage, hits within 5 ft are Critical Hits. Remains Prone on waking.' } },
]);
export const EXHAUSTION = Object.freeze({ id: 'exhaustion', en: 'Exhaustion', fr: 'Épuisement',
  brief: { fr: '−2 par niveau à tous les jets de d20, vitesse −1,5 m par niveau ; niveau 6 = mort ; un repos long retire 1 niveau.', en: '−2 per level to every D20 Test, Speed −5 ft per level; level 6 = death; a Long Rest removes 1 level.' } });

/** Actions de combat (VF 2024). */
export const ACTIONS_COMBAT = Object.freeze([
  { id: 'attack', en: 'Attack', fr: 'Attaque' }, { id: 'dash', en: 'Dash', fr: 'Pointe' },
  { id: 'disengage', en: 'Disengage', fr: 'Désengagement' }, { id: 'dodge', en: 'Dodge', fr: 'Esquive' },
  { id: 'help', en: 'Help', fr: 'Soutien' }, { id: 'hide', en: 'Hide', fr: 'Furtivité' },
  { id: 'influence', en: 'Influence', fr: 'Influence' }, { id: 'magic', en: 'Magic', fr: 'Magie' },
  { id: 'ready', en: 'Ready', fr: 'Intention' }, { id: 'search', en: 'Search', fr: 'Observation' },
  { id: 'study', en: 'Study', fr: 'Étude' }, { id: 'utilize', en: 'Utilize', fr: 'Utilisation' },
  { id: 'bonus-action', en: 'Bonus Action', fr: 'Action bonus' }, { id: 'reaction', en: 'Reaction', fr: 'Réaction' },
  { id: 'opportunity-attack', en: 'Opportunity Attack', fr: 'Attaque d’opportunité' },
]);

export const DAMAGE_TYPES = Object.freeze([
  { id: 'acid', en: 'Acid', fr: 'Acide' }, { id: 'bludgeoning', en: 'Bludgeoning', fr: 'Contondant' },
  { id: 'cold', en: 'Cold', fr: 'Froid' }, { id: 'fire', en: 'Fire', fr: 'Feu' }, { id: 'force', en: 'Force', fr: 'Force' },
  { id: 'lightning', en: 'Lightning', fr: 'Foudre' }, { id: 'necrotic', en: 'Necrotic', fr: 'Nécrotique' },
  { id: 'piercing', en: 'Piercing', fr: 'Perforant' }, { id: 'poison', en: 'Poison', fr: 'Poison' },
  { id: 'psychic', en: 'Psychic', fr: 'Psychique' }, { id: 'radiant', en: 'Radiant', fr: 'Radiant' },
  { id: 'slashing', en: 'Slashing', fr: 'Tranchant' }, { id: 'thunder', en: 'Thunder', fr: 'Tonnerre' },
]);

/** Pièces : clé de stockage (EN), abréviations, valeur en pièces de cuivre. */
export const COINS = Object.freeze([
  { id: 'pp', en: 'pp', fr: 'pp', cp: 1000, name: { en: 'platinum piece', fr: 'pièce de platine' } },
  { id: 'gp', en: 'gp', fr: 'po', cp: 100, name: { en: 'gold piece', fr: 'pièce d’or' } },
  { id: 'ep', en: 'ep', fr: 'pe', cp: 50, name: { en: 'electrum piece', fr: 'pièce d’électrum' } },
  { id: 'sp', en: 'sp', fr: 'pa', cp: 10, name: { en: 'silver piece', fr: 'pièce d’argent' } },
  { id: 'cp', en: 'cp', fr: 'pc', cp: 1, name: { en: 'copper piece', fr: 'pièce de cuivre' } },
]);

/** Catégories d'objets d'inventaire. */
export const ITEM_CATEGORIES = Object.freeze([
  { id: 'weapon', en: 'Weapons', fr: 'Armes' }, { id: 'ammo', en: 'Ammunition', fr: 'Munitions' },
  { id: 'armor', en: 'Armor', fr: 'Armures' }, { id: 'tool', en: 'Tools', fr: 'Outils' },
  { id: 'consumable', en: 'Consumables', fr: 'Consommables' }, { id: 'gear', en: 'Gear', fr: 'Équipement' },
  { id: 'magic', en: 'Magic Items', fr: 'Objets magiques' }, { id: 'treasure', en: 'Treasure', fr: 'Trésor et objets à vendre' },
  { id: 'quest', en: 'Quest Items', fr: 'Objets de quête' }, { id: 'personal', en: 'Personal', fr: 'Effets personnels' },
  { id: 'misc', en: 'Misc', fr: 'Divers' },
]);

/** Glossaire courant. */
export const TERMS = Object.freeze([
  { id: 'hp', en: 'Hit Points', fr: 'Points de vie' }, { id: 'temp-hp', en: 'Temporary Hit Points', fr: 'Points de vie temporaires' },
  { id: 'hit-dice', en: 'Hit Point Dice', fr: 'Dés de vie' }, { id: 'ac', en: 'Armor Class', fr: 'Classe d’armure' },
  { id: 'bloodied', en: 'Bloodied', fr: 'En péril' }, { id: 'heroic-inspiration', en: 'Heroic Inspiration', fr: 'Inspiration héroïque' },
  { id: 'death-save', en: 'Death Saving Throw', fr: 'Jet de sauvegarde contre la mort' }, { id: 'stable', en: 'Stable', fr: 'Stabilisé' },
  { id: 'short-rest', en: 'Short Rest', fr: 'Repos court' }, { id: 'long-rest', en: 'Long Rest', fr: 'Repos long' },
  { id: 'concentration', en: 'Concentration', fr: 'Concentration' }, { id: 'spell-slot', en: 'Spell Slot', fr: 'Emplacement de sort' },
  { id: 'pact-magic', en: 'Pact Magic', fr: 'Magie de pacte' }, { id: 'proficiency-bonus', en: 'Proficiency Bonus', fr: 'Bonus de maîtrise' },
  { id: 'expertise', en: 'Expertise', fr: 'Expertise' }, { id: 'initiative', en: 'Initiative', fr: 'Initiative' },
  { id: 'passive-perception', en: 'Passive Perception', fr: 'Perception passive' }, { id: 'saving-throw', en: 'Saving Throw', fr: 'Jet de sauvegarde' },
  { id: 'ability-check', en: 'Ability Check', fr: 'Test de caractéristique' }, { id: 'attack-roll', en: 'Attack Roll', fr: 'Jet d’attaque' },
  { id: 'd20-test', en: 'D20 Test', fr: 'Jet de d20' }, { id: 'advantage', en: 'Advantage', fr: 'Avantage' },
  { id: 'disadvantage', en: 'Disadvantage', fr: 'Désavantage' }, { id: 'critical-hit', en: 'Critical Hit', fr: 'Coup critique' },
  { id: 'spell-save-dc', en: 'Spell Save DC', fr: 'DD de sauvegarde des sorts' }, { id: 'spell-attack', en: 'Spell Attack', fr: 'Attaque de sort' },
  { id: 'weapon-mastery', en: 'Weapon Mastery', fr: 'Bottes d’arme' }, { id: 'cover', en: 'Cover', fr: 'Abri' },
  { id: 'difficult-terrain', en: 'Difficult Terrain', fr: 'Terrain difficile' }, { id: 'attunement', en: 'Attunement', fr: 'Harmonisation' },
  { id: 'cantrip', en: 'Cantrip', fr: 'Sort mineur' }, { id: 'ritual', en: 'Ritual', fr: 'Rituel' },
  { id: 'resistance', en: 'Resistance', fr: 'Résistance' }, { id: 'vulnerability', en: 'Vulnerability', fr: 'Vulnérabilité' },
  { id: 'immunity', en: 'Immunity', fr: 'Immunité' }, { id: 'surprise', en: 'Surprise', fr: 'Surprise' },
]);

/** Alignements (VF 2024 d'AideDD, « Création de personnage »). */
export const ALIGNMENTS = Object.freeze([
  { id: 'lg', en: 'Lawful Good', fr: 'Loyal Bon' }, { id: 'ng', en: 'Neutral Good', fr: 'Neutre Bon' }, { id: 'cg', en: 'Chaotic Good', fr: 'Chaotique Bon' },
  { id: 'ln', en: 'Lawful Neutral', fr: 'Loyal Neutre' }, { id: 'n', en: 'Neutral', fr: 'Neutre', alias: ['true neutral', 'neutre strict'] }, { id: 'cn', en: 'Chaotic Neutral', fr: 'Chaotique Neutre' },
  { id: 'le', en: 'Lawful Evil', fr: 'Loyal Mauvais' }, { id: 'ne', en: 'Neutral Evil', fr: 'Neutre Mauvais' }, { id: 'ce', en: 'Chaotic Evil', fr: 'Chaotique Mauvais' },
  { id: 'unaligned', en: 'Unaligned', fr: 'Sans alignement' },
]);
/** Historiques du PHB 2024 (VF d'AideDD, « Description des historiques » ; le SRD 5.2.1 en donne quatre). */
export const BACKGROUNDS = Object.freeze([
  { id: 'acolyte', en: 'Acolyte', fr: 'Acolyte' }, { id: 'artisan', en: 'Artisan', fr: 'Artisan' }, { id: 'charlatan', en: 'Charlatan', fr: 'Charlatan' },
  { id: 'criminal', en: 'Criminal', fr: 'Criminel' }, { id: 'entertainer', en: 'Entertainer', fr: 'Artiste' }, { id: 'farmer', en: 'Farmer', fr: 'Fermier' },
  { id: 'guard', en: 'Guard', fr: 'Garde' }, { id: 'guide', en: 'Guide', fr: 'Guide' }, { id: 'hermit', en: 'Hermit', fr: 'Ermite' },
  { id: 'merchant', en: 'Merchant', fr: 'Marchand' }, { id: 'noble', en: 'Noble', fr: 'Noble' }, { id: 'sage', en: 'Sage', fr: 'Sage' },
  { id: 'sailor', en: 'Sailor', fr: 'Marin' }, { id: 'scribe', en: 'Scribe', fr: 'Scribe' }, { id: 'soldier', en: 'Soldier', fr: 'Soldat' },
  { id: 'wayfarer', en: 'Wayfarer', fr: 'Voyageur' },
]);
/** Langues (VF 2024 d'AideDD, « Création de personnage » : langues courantes et rares). */
export const LANGUAGES = Object.freeze([
  { id: 'common', en: 'Common', fr: 'Commun' }, { id: 'common-sign', en: 'Common Sign Language', fr: 'Langue des signes commune', alias: ['sign language', 'langue des signes'] },
  { id: 'draconic', en: 'Draconic', fr: 'Draconique' }, { id: 'dwarvish', en: 'Dwarvish', fr: 'Nain' }, { id: 'elvish', en: 'Elvish', fr: 'Elfique' },
  { id: 'giant', en: 'Giant', fr: 'Géant' }, { id: 'gnomish', en: 'Gnomish', fr: 'Gnome' }, { id: 'goblin', en: 'Goblin', fr: 'Gobelin' },
  { id: 'halfling', en: 'Halfling', fr: 'Halfelin' }, { id: 'orc', en: 'Orc', fr: 'Orc' },
  { id: 'abyssal', en: 'Abyssal', fr: 'Abyssal' }, { id: 'celestial', en: 'Celestial', fr: 'Céleste' }, { id: 'deep-speech', en: 'Deep Speech', fr: 'Profond' },
  { id: 'druidic', en: 'Druidic', fr: 'Druidique' }, { id: 'infernal', en: 'Infernal', fr: 'Infernal' }, { id: 'primordial', en: 'Primordial', fr: 'Primordial' },
  { id: 'sylvan', en: 'Sylvan', fr: 'Sylvestre' }, { id: 'thieves-cant', en: "Thieves' Cant", fr: 'Argot des voleurs' }, { id: 'undercommon', en: 'Undercommon', fr: 'Commun des profondeurs' },
]);
/** Propriétés d'armes et bottes d'arme (VF 2024 d'AideDD). */
export const WEAPON_PROPERTIES = Object.freeze([
  { id: 'ammunition', en: 'Ammunition', fr: 'Munitions' }, { id: 'finesse', en: 'Finesse', fr: 'Finesse' }, { id: 'heavy', en: 'Heavy', fr: 'Lourde' },
  { id: 'light', en: 'Light', fr: 'Légère' }, { id: 'loading', en: 'Loading', fr: 'Chargement' }, { id: 'range', en: 'Range', fr: 'Portée' },
  { id: 'reach', en: 'Reach', fr: 'Allonge' }, { id: 'thrown', en: 'Thrown', fr: 'Lancer' }, { id: 'two-handed', en: 'Two-Handed', fr: 'Deux mains' },
  { id: 'versatile', en: 'Versatile', fr: 'Polyvalente' },
  { id: 'cleave', en: 'Cleave', fr: 'Enchaînement' }, { id: 'graze', en: 'Graze', fr: 'Écorchure' }, { id: 'nick', en: 'Nick', fr: 'Coup double' },
  { id: 'push', en: 'Push', fr: 'Poussée' }, { id: 'sap', en: 'Sap', fr: 'Sape' }, { id: 'slow', en: 'Slow', fr: 'Ralentissement' },
  { id: 'topple', en: 'Topple', fr: 'Renversement' }, { id: 'vex', en: 'Vex', fr: 'Ouverture' },
]);

/** Libellés des valeurs de classe exposées par derive().classStats. */
export const CLASS_STATS = Object.freeze({
  sneakAttack: { en: 'Sneak Attack', fr: 'Attaque sournoise' }, sneakDice: { en: 'Sneak Attack dice', fr: 'Dés d’attaque sournoise' },
  dc: { en: 'Save DC', fr: 'DD de sauvegarde' }, rageDamage: { en: 'Rage Damage', fr: 'Dégâts de Rage' },
  weaponMastery: { en: 'Weapon Mastery', fr: 'Bottes d’arme' }, attacks: { en: 'Attacks per Attack action', fr: 'Attaques par action Attaque' },
  martialArts: { en: 'Martial Arts die', fr: 'Dé d’arts martiaux' }, unarmoredMovement: { en: 'Unarmored Movement', fr: 'Déplacement sans armure' },
  inspirationDie: { en: 'Bardic Inspiration die', fr: 'Dé d’inspiration bardique' }, invocations: { en: 'Eldritch Invocations', fr: 'Manifestations occultes' },
  divineSpark: { en: 'Divine Spark', fr: 'Étincelle divine' }, divineSparkDice: { en: 'Divine Spark dice', fr: 'Dés d’étincelle divine' },
});

// ------------------------------------------------------------ libellés
/**
 * Libellé d'un objet dans une langue : accepte { en, fr }, { name, nameEn } (fiche : name = FR) ou une chaîne.
 * 'en' → anglais seul (repli sur le nom saisi), 'fr' (défaut) → français seul (repli sur l'anglais). Jamais de parenthèse.
 */
export function label(obj, lang = 'fr') {
  if (obj === null || obj === undefined) return '';
  if (typeof obj !== 'object') return String(obj);
  const en = obj.en ?? obj.nameEn ?? '', fr = obj.fr ?? obj.name ?? '';
  return (lang === 'en' ? en || fr : fr || en) || obj.id || '';
}
/**
 * Terme de jeu en texte brut. lang 'en' → « EN » ; lang 'fr' : style 'bilingual' (défaut) → « EN (FR) »,
 * style 'french' → « FR ». Si les deux noms sont identiques (« Initiative »), un seul est donné.
 */
export function term(en, fr, lang = 'fr', style = 'bilingual') {
  en = en || ''; fr = fr || '';
  if (lang === 'en') return en || fr;
  if (style === 'french') return fr || en;
  return en && fr && norm(en) !== norm(fr) ? `${en} (${fr})` : fr || en;
}

// ------------------------------------------------------------ recherche
const find = (list, q, partial = false) => {
  const n = norm(q).replace(/-/g, ' ');
  if (n.length < 2) return null;
  const keys = (e) => [e.id.replace(/-/g, ' '), norm(e.en), norm(e.fr), ...(e.alias || [])];
  return list.find((e) => keys(e).includes(n)) ||
    (partial ? list.find((e) => keys(e).some((x) => n.length >= 4 && (x.startsWith(n) || n.startsWith(x)))) : null) || null;
};
/** État par id ou nom FR/EN (préfixe accepté dès 4 lettres : « empois », « a terre »). */
export const findCondition = (q) => find(CONDITIONS, q, true);
export const conditionInfo = (id) => CONDITIONS.find((c) => c.id === id) || null;
export const findSkill = (q) => find(SKILLS, q);
export const findAbility = (q) => find(ABILITIES, q) || ABILITIES.find((a) => [norm(a.abbr.en), norm(a.abbr.fr)].includes(norm(q))) || null;
export const findDamageType = (q) => find(DAMAGE_TYPES, q);
export const findCombatAction = (q) => find(ACTIONS_COMBAT, q);
/** Alignement, historique, langue, propriété d'arme ou état saisi librement (FR ou EN) → { id, en, fr } ou null. */
export const findAlignment = (q) => find(ALIGNMENTS, q);
export const findBackground = (q) => find(BACKGROUNDS, q);
export const findLanguage = (q) => find(LANGUAGES, q);
export const findWeaponProperty = (q) => find(WEAPON_PROPERTIES, q) || find(DAMAGE_TYPES, q);
/**
 * Terme connu d'une saisie libre (« Lawful Neutral », « Criminal », « Thieves' Cant », « Piercing »…) : { en, fr } pour
 * term(), ou null si inconnu (le texte saisi s'affiche alors tel quel).
 */
export function knownTerm(q) {
  return findAlignment(q) || findBackground(q) || findLanguage(q) || findWeaponProperty(q) || null;
}
/** Pièce par clé ou abréviation FR/EN (« po », « gp », « or »…) → clé de stockage ('gp'…), ou null. */
export function coinId(q) {
  const n = norm(q);
  if (/^(or|gold|pieces? d or|gold pieces?)$/.test(n)) return 'gp';
  const c = COINS.find((x) => x.id === n || x.fr === n || x.en === n);
  return c ? c.id : null;
}

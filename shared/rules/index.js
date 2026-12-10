/* Moteur de règles (SRD 5.2.1) de Grimoire de la Guilde : point d'entrée unique.
   Modules ES purs (sans DOM ni API Node), utilisables dans le navigateur et dans Node 22. */
export * from './util.js';
export * from './classes.js';
export {
  newSheet, derive, apply, hpState, ACTIONS, isAction, actionLabel, actionArgs, migrateTobin, findItem, ARMORS,
  COIN_ORDER, COIN_CP, totalCp, moneyStr, cpStr, pay, splitLoot, test as d20Roll, explain, normalizeSheet,
  deriveDirect,
} from './character.js';
// 2.13 (BK10) : moteur incrémental (mémoire de derive, compteurs du banc)
export { statsMoteur, memoireMoteur, cleExacte, copieExacte } from './incremental.js';
// 2.0 (chantier B1) : bonus sourcés, objets v2, effets sur les jets, attaques, aptitudes, XP, initiative des monstres
export { BONUS_TARGETS, BONUS_SOURCES, isBonusTarget, normTarget, targetLabel, sourceLabel, preserveGmBonuses } from './bonuses.js';
export { WEAPONS, ARMOR_RULES, CLASS_TRAINING, srdWeapon, srdArmor, potionExpr, training, IDENTIFY_WAYS, UNKNOWN_ITEM_NAME, unknownItem, revealedItem } from './items.js';
export { rollMods, modsLabel } from './effects.js';
export { FEATURES, featureList } from './features.js';
export { XP_THRESHOLDS, levelForXp, effectiveXp } from './xp.js';
export { MONSTER_INITIATIVE, monsterInitiative, monsterInitMod } from './monsters.js';
export { tobinArmor } from './tobin.js';
export { parseCommand, HELP, helpFor } from './parser.js';
export * from './spells.js';
export * from './species.js';
export * from './progression.js';
export * from './creation.js';
export { parse as parseDice, roll, roll as rollDice, stats as diceStats, avgDice, avgDiceOnly, hitProb, dpr, savageRoll } from './dice.js';
export * as terms from '../i18n-terms.js';
export { ABILITIES, SKILLS, CONDITIONS, EXHAUSTION, ACTIONS_COMBAT, DAMAGE_TYPES, COINS, ITEM_CATEGORIES, findCondition, findSkill, findAbility, coinId, label, term, CLASS_STATS, TERMS } from '../i18n-terms.js';
// 2.10 (chantier T4) : fiches des versions de règles de 2014 (SRD 5.1, A5E, BFRD) : adaptateur et création guidée
export * from './classic.js';
export * from './classic-creation.js';
// 4.0 (chantier atelier-import) : sous-classes maison de la campagne dans le moteur (instantané de la fiche)
export { subclassDef, cleanDef, resourceMaxOf, resourceMaxText, withMaison, matchSubclass, maisonSubclass, isMaisonId } from './maison.js';

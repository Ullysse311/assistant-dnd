/* Progression des classes (SRD 5.2.1) et montée de niveau avec ses choix.
   - CLASS_TABLE : aptitudes de chaque niveau (1 à 20), recopiées des tables « … Features » du SRD (vérifiées contre le PDF
     par test/shared/srd-pdf.test.js), et aptitudes des sous-classes du SRD ; noms FR : VF 2024 (AideDD).
   - classProgression() : table de classe sur 20 niveaux (pour affichage), colonnes calculées par le moteur.
   - levelUpOptions() : ce qu'il faut choisir au prochain niveau (PV, sous-classe, amélioration ou don, compétences,
     expertise, sorts…), sans rien décider à la place du joueur.
   - FEATS : catégories, prérequis et augmentations de caractéristique des dons du SRD ; checkFeat().
   - Actions (ajoutées à apply() par character.js) : advance (montée de niveau + choix + récapitulatif avant → après)
     et featTake (prendre un don, par ex. accordé par le MJ).
   Module pur ; n'importe pas character.js (les fonctions du moteur arrivent par l'argument `api` des actions). */
import { fail, norm, clamp, mod as abilityMod } from './util.js';
import { CLASSES, getClass, getSpecies, profBonus, fixedHp, classStats, characterResources, casterType, spellAbility, useRules, step } from './classes.js';
import { SPELLCASTING, SPELL_ACTIONS, FEATURE_SPELLS, spellStatus, cantripsMax, preparedMax, maxSpellLevel, normSpells, spellChangeHints, spellEntry } from './spells.js';
import { speciesSpells } from './species.js';
import { TOOLS, toolEntry, toolsOf } from './tools.js';
import { WEAPONS, training, weaponProficient, srdWeapon } from './items.js';
import { DAMAGE_TYPES } from '../i18n-terms.js';
import { classicLevelUpOptions, classicFeaturesAt, tableCantrips, tablePact, featLevel, MULTICLASS_REFUSED } from './classic.js'; // 2.10 (T4)
import { maisonSubclass, isMaisonId } from './maison.js'; // 4.0 (atelier-import) : sous-classes maison de la campagne
import { normBonuses, collect as collectBonuses } from './bonuses.js';

// ------------------------------------------------------------ noms français des aptitudes (VF 2024, AideDD)
/** Nom anglais du SRD → nom français (VF 2024). Les sous-classes sont dans classes.js. */
export const FEATURE_FR = Object.freeze({
  'Ability Score Improvement': 'Amélioration de caractéristique', 'Epic Boon': 'Faveur épique', 'Subclass feature': 'Capacité de sous-classe',
  'Extra Attack': 'Attaque supplémentaire', 'Weapon Mastery': 'Bottes d’arme', Spellcasting: 'Sorts', 'Unarmored Defense': 'Défense sans armure',
  Expertise: 'Expertise', Evasion: 'Esquive totale', 'Fighting Style': 'Style de combat', 'Channel Divinity': 'Conduit divin',
  // Barbare
  Rage: 'Rage', 'Danger Sense': 'Sens du danger', 'Reckless Attack': 'Témérité', 'Barbarian Subclass': 'Sous-classe de Barbare', 'Primal Knowledge': 'Savoir primal',
  'Fast Movement': 'Déplacement rapide', 'Feral Instinct': 'Instinct sauvage', 'Instinctive Pounce': 'Bond instinctif', 'Brutal Strike': 'Coup brutal',
  'Relentless Rage': 'Rage implacable', 'Improved Brutal Strike': 'Coup brutal amélioré', 'Persistent Rage': 'Rage persistante',
  'Indomitable Might': 'Puissance indomptable', 'Primal Champion': 'Champion primitif',
  Frenzy: 'Frénésie', 'Mindless Rage': 'Rage aveugle', Retaliation: 'Représailles', 'Intimidating Presence': 'Présence intimidante',
  // Barde
  'Bardic Inspiration': 'Inspiration bardique', 'Jack of All Trades': 'Touche-à-tout', 'Bard Subclass': 'Sous-classe de Barde', 'Font of Inspiration': 'Source d’inspiration',
  Countercharm: 'Contre-charme', 'Magical Secrets': 'Secrets magiques', 'Superior Inspiration': 'Inspiration supérieure', 'Words of Creation': 'Verbe de la création',
  'Bonus Proficiencies': 'Maîtrises supplémentaires', 'Cutting Words': 'Mots cinglants', 'Magical Discoveries': 'Découvertes magiques', 'Peerless Skill': 'Compétence hors pair',
  // Clerc
  'Divine Order': 'Ordre divin', 'Cleric Subclass': 'Sous-classe de Clerc', 'Sear Undead': 'Calcination de Mort-vivant', 'Blessed Strikes': 'Impacts bénis',
  'Divine Intervention': 'Intervention divine', 'Improved Blessed Strikes': 'Impacts bénis améliorés', 'Greater Divine Intervention': 'Intervention divine suprême',
  'Disciple of Life': 'Disciple de la Vie', 'Life Domain Spells': 'Sorts du Domaine de la Vie', 'Preserve Life': 'Survivance', 'Blessed Healer': 'Guérisseur béni',
  'Supreme Healing': 'Guérison suprême', Protector: 'Protecteur', Thaumaturge: 'Thaumaturge', 'Divine Spark': 'Étincelle divine', 'Turn Undead': 'Renvoi des morts-vivants',
  // Druide
  Druidic: 'Druidique', 'Primal Order': 'Ordre primitif', 'Wild Shape': 'Forme sauvage', 'Wild Companion': 'Compagnon sauvage', 'Druid Subclass': 'Sous-classe de Druide',
  'Wild Resurgence': 'Regain sauvage', 'Elemental Fury': 'Fureur élémentaire', 'Improved Elemental Fury': 'Fureur élémentaire améliorée', 'Beast Spells': 'Incantation animale',
  Archdruid: 'Archidruide', 'Circle of the Land Spells': 'Sorts du Cercle de la Terre', "Land's Aid": 'Aval de la terre', 'Natural Recovery': 'Ressourcement',
  "Nature's Ward": 'Protégé de dame Nature', "Nature's Sanctuary": 'Sanctuaire de dame Nature', Magician: 'Mage', Warden: 'Gardien',
  // Guerrier
  'Second Wind': 'Second souffle', 'Action Surge': 'Fougue', 'Tactical Mind': 'Sens tactique', 'Fighter Subclass': 'Sous-classe de Guerrier', 'Tactical Shift': 'Décalage tactique',
  Indomitable: 'Inflexible', 'Tactical Master': 'Botte tactique', 'Two Extra Attacks': 'Double attaque supplémentaire', 'Studied Attacks': 'Attaques avisées',
  'Three Extra Attacks': 'Triple attaque supplémentaire', 'Improved Critical': 'Critique amélioré', 'Remarkable Athlete': 'Athlète accompli',
  'Additional Fighting Style': 'Style de combat supplémentaire', 'Heroic Warrior': 'Héros du champ d’honneur', 'Superior Critical': 'Critique supérieur', Survivor: 'Survivant',
  // Moine
  'Martial Arts': 'Arts martiaux', "Monk's Focus": 'Credo du Moine', 'Unarmored Movement': 'Déplacement sans armure', 'Uncanny Metabolism': 'Métabolisme surnaturel',
  'Deflect Attacks': 'Déviation d’assaut', 'Monk Subclass': 'Sous-classe de Moine', 'Slow Fall': 'Chute ralentie', 'Stunning Strike': 'Frappe étourdissante',
  'Empowered Strikes': 'Frappes renforcées', 'Acrobatic Movement': 'Mouvement acrobatique', 'Heightened Focus': 'Credo accru', 'Self-Restoration': 'Autosubsistance',
  'Deflect Energy': 'Parade énergétique', 'Disciplined Survivor': 'Survivant discipliné', 'Perfect Focus': 'Credo parachevé', 'Superior Defense': 'Défense supérieure',
  'Body and Mind': 'Esprit et corps', 'Open Hand Technique': 'Technique de la Paume', 'Wholeness of Body': 'Plénitude physique', 'Fleet Step': 'Foulée preste',
  'Quivering Palm': 'Paume vibratoire', 'Flurry of Blows': 'Déluge de coups', 'Patient Defense': 'Patience défensive', 'Step of the Wind': 'Porté par le vent',
  // Paladin
  'Lay On Hands': 'Imposition des mains', "Paladin's Smite": 'Châtiment de paladin', 'Paladin Subclass': 'Sous-classe de Paladin', 'Faithful Steed': 'Fidèle destrier',
  'Aura of Protection': 'Aura de protection', 'Abjure Foes': 'Abjuration d’ennemis', 'Aura of Courage': 'Aura de courage', 'Radiant Strikes': 'Frappes radiantes',
  'Restoring Touch': 'Toucher réparateur', 'Aura Expansion': 'Aura étendue', 'Oath of Devotion Spells': 'Sorts du Serment de Dévotion', 'Sacred Weapon': 'Arme sacrée',
  'Aura of Devotion': 'Aura de dévotion', 'Smite of Protection': 'Châtiment de protection', 'Holy Nimbus': 'Nimbe sacré',
  // Rôdeur
  'Favored Enemy': 'Ennemi juré', 'Deft Explorer': 'Fin explorateur', 'Ranger Subclass': 'Sous-classe de Rôdeur', Roving: 'Arpenteur', Tireless: 'Infatigable',
  'Relentless Hunter': 'Chasseur implacable', "Nature's Veil": 'Voile de la nature', 'Precise Hunter': 'Chasseur précis', 'Feral Senses': 'Sens sauvages',
  'Foe Slayer': 'Tueur implacable', "Hunter's Lore": 'Savoir du Chasseur', "Hunter's Prey": 'Proie du chasseur', 'Defensive Tactics': 'Tactiques défensives',
  "Superior Hunter's Prey": 'Proie du chasseur supérieure', "Superior Hunter's Defense": 'Défense de chasseur supérieure',
  // Roublard
  'Sneak Attack': 'Attaque sournoise', "Thieves' Cant": 'Argot des voleurs', 'Cunning Action': 'Ruse', 'Rogue Subclass': 'Sous-classe de Roublard', 'Steady Aim': 'Visée appliquée',
  'Cunning Strike': 'Frappe malicieuse', 'Uncanny Dodge': 'Esquive instinctive', 'Reliable Talent': 'Savoir-faire', 'Improved Cunning Strike': 'Frappe malicieuse améliorée',
  'Devious Strikes': 'Coups vicieux', 'Slippery Mind': 'Esprit fuyant', Elusive: 'Insaisissable', 'Stroke of Luck': 'Coup de chance', 'Fast Hands': 'Mains lestes',
  'Second-Story Work': 'Monte-en-l’air', 'Supreme Sneak': 'Furtivité suprême', 'Use Magic Device': 'Utilisation d’objets magiques', "Thief's Reflexes": 'Réflexes de voleur',
  // Ensorceleur
  'Innate Sorcery': 'Sorcellerie innée', 'Font of Magic': 'Réserve arcanique', Metamagic: 'Métamagie', 'Sorcerer Subclass': 'Sous-classe d’Ensorceleur',
  'Sorcerous Restoration': 'Restauration ensorcelée', 'Sorcery Incarnate': 'Sorcellerie incarnée', 'Arcane Apotheosis': 'Apothéose arcanique',
  'Draconic Resilience': 'Résistance draconique', 'Draconic Spells': 'Sorts draconiques', 'Elemental Affinity': 'Affinité élémentaire', 'Dragon Wings': 'Ailes draconiques',
  'Dragon Companion': 'Compagnon draconique',
  // Occultiste
  'Eldritch Invocations': 'Manifestations occultes', 'Pact Magic': 'Magie de pacte', 'Magical Cunning': 'Rouerie magique', 'Warlock Subclass': 'Sous-classe d’Occultiste',
  'Contact Patron': 'Communication avec le protecteur', 'Mystic Arcanum': 'Arcanum mystique', 'Eldritch Master': 'Maître de l’occulte',
  "Dark One's Blessing": 'Bénédiction du ténébreux', 'Fiend Spells': 'Sorts du Fiélon', "Dark One's Own Luck": 'Chance du ténébreux', 'Fiendish Resilience': 'Résistance fiélonne',
  'Hurl Through Hell': 'Traversée des enfers',
  // Magicien
  'Ritual Adept': 'Savoir rituel', 'Arcane Recovery': 'Restauration magique', Scholar: 'Érudition', 'Wizard Subclass': 'Sous-classe de Magicien', 'Memorize Spell': 'Mémorisation de sort',
  'Spell Mastery': 'Maîtrise des sorts', 'Signature Spells': 'Sorts de prédilection', 'Evocation Savant': 'Évocateur érudit', 'Potent Cantrip': 'Sort mineur appuyé',
  'Sculpt Spells': 'Façonneur de sorts', 'Empowered Evocation': 'Évocation améliorée', Overchannel: 'Surcharge magique',
});
const USES_FR = { 'one use': 'une utilisation', 'two uses': 'deux utilisations', 'three uses': 'trois utilisations' };
/** Nom français d'une aptitude du SRD (« Action Surge (one use) » → « Fougue (une utilisation) »), '' si inconnu. */
export function featureFr(en) {
  const s = String(en || '').trim();
  if (FEATURE_FR[s]) return FEATURE_FR[s];
  let m = /^(.*) \((one use|two uses|three uses)\)$/.exec(s);
  if (m && FEATURE_FR[m[1]]) return `${FEATURE_FR[m[1]]} (${USES_FR[m[2]]})`;
  m = /^Mystic Arcanum \(level (\d) spell\)$/.exec(s);
  if (m) return `Arcanum mystique (sort de niveau ${m[1]})`;
  return '';
}

// ------------------------------------------------------------ tables de classe (colonne « Class Features » du SRD)
const ASI = 'Ability Score Improvement', SUB = 'Subclass feature', BOON = 'Epic Boon';
/** Aptitudes par niveau de classe (index 0 = niveau 1), telles qu'écrites dans la table de la classe ('—' = aucune). */
export const CLASS_TABLE = Object.freeze({
  barbarian: ['Rage, Unarmored Defense, Weapon Mastery', 'Danger Sense, Reckless Attack', 'Barbarian Subclass, Primal Knowledge', ASI, 'Extra Attack, Fast Movement', SUB,
    'Feral Instinct, Instinctive Pounce', ASI, 'Brutal Strike', SUB, 'Relentless Rage', ASI, 'Improved Brutal Strike', SUB, 'Persistent Rage', ASI, 'Improved Brutal Strike',
    'Indomitable Might', BOON, 'Primal Champion'],
  bard: ['Bardic Inspiration, Spellcasting', 'Expertise, Jack of All Trades', 'Bard Subclass', ASI, 'Font of Inspiration', SUB, 'Countercharm', ASI, 'Expertise',
    'Magical Secrets', '—', ASI, '—', SUB, '—', ASI, '—', 'Superior Inspiration', BOON, 'Words of Creation'],
  cleric: ['Spellcasting, Divine Order', 'Channel Divinity', 'Cleric Subclass', ASI, 'Sear Undead', SUB, 'Blessed Strikes', ASI, '—', 'Divine Intervention', '—', ASI, '—',
    'Improved Blessed Strikes', '—', ASI, SUB, '—', BOON, 'Greater Divine Intervention'],
  druid: ['Spellcasting, Druidic, Primal Order', 'Wild Shape, Wild Companion', 'Druid Subclass', ASI, 'Wild Resurgence', SUB, 'Elemental Fury', ASI, '—', SUB, '—', ASI, '—',
    SUB, 'Improved Elemental Fury', ASI, '—', 'Beast Spells', BOON, 'Archdruid'],
  fighter: ['Fighting Style, Second Wind, Weapon Mastery', 'Action Surge (one use), Tactical Mind', 'Fighter Subclass', ASI, 'Extra Attack, Tactical Shift', ASI, SUB, ASI,
    'Indomitable (one use), Tactical Master', SUB, 'Two Extra Attacks', ASI, 'Indomitable (two uses), Studied Attacks', ASI, SUB, ASI,
    'Action Surge (two uses), Indomitable (three uses)', SUB, BOON, 'Three Extra Attacks'],
  monk: ['Martial Arts, Unarmored Defense', "Monk's Focus, Unarmored Movement, Uncanny Metabolism", 'Deflect Attacks, Monk Subclass', 'Ability Score Improvement, Slow Fall',
    'Extra Attack, Stunning Strike', 'Empowered Strikes, Subclass feature', 'Evasion', ASI, 'Acrobatic Movement', 'Heightened Focus, Self-Restoration', SUB, ASI,
    'Deflect Energy', 'Disciplined Survivor', 'Perfect Focus', ASI, SUB, 'Superior Defense', BOON, 'Body and Mind'],
  paladin: ['Lay On Hands, Spellcasting, Weapon Mastery', "Fighting Style, Paladin's Smite", 'Channel Divinity, Paladin Subclass', ASI, 'Extra Attack, Faithful Steed',
    'Aura of Protection', SUB, ASI, 'Abjure Foes', 'Aura of Courage', 'Radiant Strikes', ASI, '—', 'Restoring Touch', SUB, ASI, '—', 'Aura Expansion', BOON, SUB],
  ranger: ['Spellcasting, Favored Enemy, Weapon Mastery', 'Deft Explorer, Fighting Style', 'Ranger Subclass', ASI, 'Extra Attack', 'Roving', SUB, ASI, 'Expertise', 'Tireless',
    SUB, ASI, 'Relentless Hunter', "Nature's Veil", SUB, ASI, 'Precise Hunter', 'Feral Senses', BOON, 'Foe Slayer'],
  rogue: ["Expertise, Sneak Attack, Thieves' Cant, Weapon Mastery", 'Cunning Action', 'Rogue Subclass, Steady Aim', ASI, 'Cunning Strike, Uncanny Dodge', 'Expertise',
    'Evasion, Reliable Talent', ASI, SUB, ASI, 'Improved Cunning Strike', ASI, SUB, 'Devious Strikes', 'Slippery Mind', ASI, SUB, 'Elusive', BOON, 'Stroke of Luck'],
  sorcerer: ['Spellcasting, Innate Sorcery', 'Font of Magic, Metamagic', 'Sorcerer Subclass', ASI, 'Sorcerous Restoration', SUB, 'Sorcery Incarnate', ASI, '—', 'Metamagic',
    '—', ASI, '—', SUB, '—', ASI, 'Metamagic', SUB, BOON, 'Arcane Apotheosis'],
  warlock: ['Eldritch Invocations, Pact Magic', 'Magical Cunning', 'Warlock Subclass', ASI, '—', SUB, '—', ASI, 'Contact Patron', SUB, 'Mystic Arcanum (level 6 spell)', ASI,
    'Mystic Arcanum (level 7 spell)', SUB, 'Mystic Arcanum (level 8 spell)', ASI, 'Mystic Arcanum (level 9 spell)', '—', BOON, 'Eldritch Master'],
  wizard: ['Spellcasting, Ritual Adept, Arcane Recovery', 'Scholar', 'Wizard Subclass', ASI, 'Memorize Spell', SUB, '—', ASI, '—', SUB, '—', ASI, '—', SUB, '—', ASI, '—',
    'Spell Mastery', BOON, 'Signature Spells'],
});
/** Aptitudes des sous-classes du SRD : [niveau, nom anglais]. */
export const SUBCLASS_FEATURES = Object.freeze({
  'path-of-the-berserker': [[3, 'Frenzy'], [6, 'Mindless Rage'], [10, 'Retaliation'], [14, 'Intimidating Presence']],
  'college-of-lore': [[3, 'Bonus Proficiencies'], [3, 'Cutting Words'], [6, 'Magical Discoveries'], [14, 'Peerless Skill']],
  'life-domain': [[3, 'Disciple of Life'], [3, 'Life Domain Spells'], [3, 'Preserve Life'], [6, 'Blessed Healer'], [17, 'Supreme Healing']],
  'circle-of-the-land': [[3, 'Circle of the Land Spells'], [3, "Land's Aid"], [6, 'Natural Recovery'], [10, "Nature's Ward"], [14, "Nature's Sanctuary"]],
  champion: [[3, 'Improved Critical'], [3, 'Remarkable Athlete'], [7, 'Additional Fighting Style'], [10, 'Heroic Warrior'], [15, 'Superior Critical'], [18, 'Survivor']],
  'warrior-of-the-open-hand': [[3, 'Open Hand Technique'], [6, 'Wholeness of Body'], [11, 'Fleet Step'], [17, 'Quivering Palm']],
  'oath-of-devotion': [[3, 'Oath of Devotion Spells'], [3, 'Sacred Weapon'], [7, 'Aura of Devotion'], [15, 'Smite of Protection'], [20, 'Holy Nimbus']],
  hunter: [[3, "Hunter's Lore"], [3, "Hunter's Prey"], [7, 'Defensive Tactics'], [11, "Superior Hunter's Prey"], [15, "Superior Hunter's Defense"]],
  thief: [[3, 'Fast Hands'], [3, 'Second-Story Work'], [9, 'Supreme Sneak'], [13, 'Use Magic Device'], [17, "Thief's Reflexes"]],
  'draconic-sorcery': [[3, 'Draconic Resilience'], [3, 'Draconic Spells'], [6, 'Elemental Affinity'], [14, 'Dragon Wings'], [18, 'Dragon Companion']],
  'fiend-patron': [[3, "Dark One's Blessing"], [3, 'Fiend Spells'], [6, "Dark One's Own Luck"], [10, 'Fiendish Resilience'], [14, 'Hurl Through Hell']],
  evoker: [[3, 'Evocation Savant'], [3, 'Potent Cantrip'], [6, 'Sculpt Spells'], [10, 'Empowered Evocation'], [14, 'Overchannel']],
});

const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const bi = (en, fr) => (en && fr && norm(en) !== norm(fr) ? `${en} (${fr})` : fr || en || '');
const M = (t, m, code, params) => ({ t, m, ...(code ? { code } : {}), ...(params ? { params } : {}) });
const isSubclassRow = (n) => / Subclass$/.test(n);

/**
 * Aptitudes gagnées à un niveau de classe : [{ id, en, fr, level, sub? }]. Avec une sous-classe du SRD, la ligne
 * « Subclass feature » est remplacée par les aptitudes de la sous-classe de ce niveau ; sinon elle reste telle quelle.
 * L'identifiant suit celui de srd-classes.json (`<classe>-<nom>`) pour retrouver la description.
 */
export function featuresAt(classId, level, subclass) {
  const c = getClass(classId);
  if (!c) return [];
  if (c.classic) return classicFeaturesAt(c, Number(level), subclass); // 2.10 (T4) : aptitudes lues dans les données de la version
  const row = CLASS_TABLE[c.id][clamp(Math.trunc(Number(level) || 0), 1, 20) - 1];
  const out = [];
  // 4.0 (atelier-import) : sous-classe maison inscrite par la fiche : ses aptitudes (nom, nom français) à leur niveau
  const hb = maisonSubclass(subclass);
  const mine = hb && hb.cls === c.id ? hb.f : null;
  const subs = mine || SUBCLASS_FEATURES[subclass] || null;
  const subFeat = (lv, n, fr) => ({ id: `${c.id}-${slug(n)}`, en: n, fr: mine ? fr || n : featureFr(n), level: Number(level), sub: subclass, ...(mine ? { homebrew: true } : {}) });
  let placed = false;
  for (const raw of row === '—' ? [] : row.split(', ')) {
    if (raw === SUB && subs) {
      for (const [lv, n, fr] of subs) if (lv === Number(level)) out.push(subFeat(lv, n, fr));
      placed = true;
      continue;
    }
    out.push({ id: `${c.id}-${slug(raw.replace(/ \((one use|two uses|three uses|level \d spell)\)$/, ''))}`, en: raw, fr: featureFr(raw), level: Number(level) });
    if (isSubclassRow(raw) && subs) { for (const [lv, n, fr] of subs) if (lv === Number(level)) out.push(subFeat(lv, n, fr)); placed = true; }
  }
  // une aptitude maison à un niveau sans ligne de sous-classe dans la table : ajoutée à la fin du niveau
  if (mine && !placed) for (const [lv, n, fr] of mine) if (lv === Number(level)) out.push(subFeat(lv, n, fr));
  return out;
}

const RES_COL = (id) => (cl, lvl) => characterResources({ classes: [{ id: cl, level: lvl }], level: lvl }).find((r) => r.id === id)?.max || 0;
const dash = (v) => (v ? v : '—');
/** Colonnes propres à chaque classe (table « … Features ») : [clé, EN, FR, valeur(classe, niveau)]. */
const COLUMNS = {
  barbarian: [['rages', 'Rages', 'Rages', RES_COL('rage')], ['rageDamage', 'Rage Damage', 'Dégâts de rage', (c, l) => `+${classStats(c, l).rageDamage}`],
    ['weaponMastery', 'Weapon Mastery', 'Bottes d’arme', (c, l) => classStats(c, l).weaponMastery]],
  bard: [['bardicDie', 'Bardic Die', 'Dé bardique', (c, l) => `D${classStats(c, l).inspirationDie}`]],
  cleric: [['channelDivinity', 'Channel Divinity', 'Conduit divin', (c, l) => dash(RES_COL('channel-divinity')(c, l))]],
  druid: [['wildShape', 'Wild Shape', 'Forme sauvage', (c, l) => dash(RES_COL('wild-shape')(c, l))]],
  fighter: [['secondWind', 'Second Wind', 'Second souffle', RES_COL('second-wind')], ['weaponMastery', 'Weapon Mastery', 'Bottes d’arme', (c, l) => classStats(c, l).weaponMastery]],
  monk: [['martialArts', 'Martial Arts', 'Arts martiaux', (c, l) => `1d${classStats(c, l).martialArts}`], ['focusPoints', 'Focus Points', 'Points de Credo', (c, l) => dash(RES_COL('focus')(c, l))],
    ['unarmoredMovement', 'Unarmored Movement', 'Déplacement sans armure', (c, l) => { const v = classStats(c, l).unarmoredMovement; return v ? `+${v} ft.` : '—'; }]],
  paladin: [['channelDivinity', 'Channel Divinity', 'Conduit divin', (c, l) => dash(RES_COL('channel-divinity-paladin')(c, l))]],
  ranger: [['favoredEnemy', 'Favored Enemy', 'Ennemi juré', RES_COL('favored-enemy')]],
  rogue: [['sneakAttack', 'Sneak Attack', 'Attaque sournoise', (c, l) => `${classStats(c, l).sneakAttack}d6`]],
  sorcerer: [['sorceryPoints', 'Sorcery Points', 'Points de sorcellerie', (c, l) => dash(RES_COL('sorcery-points')(c, l))]],
  warlock: [['invocations', 'Eldritch Invocations', 'Manifestations occultes', (c, l) => classStats(c, l).invocations]],
  wizard: [],
};

/**
 * Table de progression d'une classe sur 20 niveaux (pour affichage) :
 * { classId, en, fr, columns: [{ key, en, fr }], rows: [{ level, pb, features: [{id, en, fr, sub?}], values: { key: valeur },
 *   cantrips?, prepared?, slots?: [niv. 1…], pact?: { count, level } }] }. opts : { subclass, current (niveau actuel, marqué) }.
 */
export function classProgression(classId, opts = {}) {
  const c = getClass(classId);
  if (!c) return null;
  if (c.classic) return classicProgression(c, opts);
  const cols = COLUMNS[c.id] || [];
  const sc = SPELLCASTING[c.id];
  const rows = [];
  for (let l = 1; l <= 20; l++) {
    const row = { level: l, pb: profBonus(l), features: featuresAt(c.id, l, opts.subclass), values: Object.fromEntries(cols.map(([k, , , f]) => [k, f(c.id, l)])) };
    if (sc?.cantrips) row.cantrips = cantripsMax(c.id, l);
    if (sc) row.prepared = preparedMax(c.id, l);
    if (c.caster === 'pact') {
      const lev = maxSpellLevel(c.id, l);
      row.pact = { count: [0, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4][l], level: lev };
    } else if (c.caster) {
      const t = casterType({ id: c.id });
      const n = t === 'full' ? l : Math.ceil(l / 2);
      row.slots = [...(FULL_SLOTS[n] || [])];
    }
    if (opts.current === l) row.current = true;
    rows.push(row);
  }
  return { classId: c.id, en: c.en, fr: c.fr, columns: cols.map(([key, en, fr]) => ({ key, en, fr })), rows };
}
/** Table d'une classe classique (2014) : colonnes et emplacements lus dans ses données (noms de colonnes en anglais : pas de VF inventée). */
function classicProgression(c, opts = {}) {
  const columns = (c.cols || []).map((x, i) => ({ key: `c${i}`, en: x.n, fr: x.n }));
  const rows = [];
  for (let l = 1; l <= 20; l++) {
    const row = { level: l, pb: profBonus(l), features: classicFeaturesAt(c, l, opts.subclass), values: Object.fromEntries((c.cols || []).map((x, i) => [`c${i}`, step(x.v || {}, l) || '—'])) };
    if (c.cantrips && Object.keys(c.cantrips).length) row.cantrips = tableCantrips(c, l);
    if (c.known) row.prepared = Number(step(c.known, l)) || 0;
    if (c.slots) row.slots = [...(c.slots[l] || [])];
    if (c.pact) row.pact = tablePact(c, l);
    if (opts.current === l) row.current = true;
    rows.push(row);
  }
  return { classId: c.id, en: c.en, fr: c.fr, columns, rows, classic: true };
}
const FULL_SLOTS = [[], [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1],
  [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1]];

// ------------------------------------------------------------ dons du SRD : catégories, prérequis, augmentations
/**
 * Dons du SRD 5.2.1 : { cat: 'origin'|'general'|'fighting-style'|'epic-boon', level? (prérequis de niveau), min? ({ any: [car.], score }),
 *   feature? ('fighting-style' | 'spellcasting'), repeatable?, asi? ({ abilities | 'any', n: points, max: plafond, split? }), en, fr }.
 * Ni Tough ni Lucky : ils ne sont pas dans le SRD 5.2.1.
 * @type {Readonly<Record<string, { cat: string, en: string, fr: string, level?: number, repeatable?: boolean|string, lists?: string[], skills?: number, min?: any, feature?: any, asi?: { abilities: string[]|'any', n: number, max: number, split?: boolean } }>>}
 */
export const FEATS = Object.freeze({
  alert: { cat: 'origin', en: 'Alert', fr: 'Vigilant' },
  'magic-initiate': { cat: 'origin', en: 'Magic Initiate', fr: 'Initié à la magie', repeatable: 'list', lists: ['cleric', 'druid', 'wizard'] },
  'savage-attacker': { cat: 'origin', en: 'Savage Attacker', fr: 'Sauvagerie martiale' },
  skilled: { cat: 'origin', en: 'Skilled', fr: 'Doué', repeatable: true, skills: 3 },
  'ability-score-improvement': { cat: 'general', en: 'Ability Score Improvement', fr: 'Amélioration de caractéristique', level: 4, repeatable: true, asi: { abilities: 'any', n: 2, max: 20, split: true } },
  grappler: { cat: 'general', en: 'Grappler', fr: 'Empoigneur', level: 4, min: { any: ['str', 'dex'], score: 13 }, asi: { abilities: ['str', 'dex'], n: 1, max: 20 } },
  archery: { cat: 'fighting-style', en: 'Archery', fr: 'Archerie', feature: 'fighting-style' },
  defense: { cat: 'fighting-style', en: 'Defense', fr: 'Défense', feature: 'fighting-style' },
  'great-weapon-fighting': { cat: 'fighting-style', en: 'Great Weapon Fighting', fr: 'Armes à deux mains', feature: 'fighting-style' },
  'two-weapon-fighting': { cat: 'fighting-style', en: 'Two-Weapon Fighting', fr: 'Combat à deux armes', feature: 'fighting-style' },
  'boon-of-combat-prowess': { cat: 'epic-boon', en: 'Boon of Combat Prowess', fr: 'Faveur de prouesse martiale', level: 19, asi: { abilities: 'any', n: 1, max: 30 } },
  'boon-of-dimensional-travel': { cat: 'epic-boon', en: 'Boon of Dimensional Travel', fr: 'Faveur de déplacement dimensionnel', level: 19, asi: { abilities: 'any', n: 1, max: 30 } },
  'boon-of-fate': { cat: 'epic-boon', en: 'Boon of Fate', fr: 'Faveur du destin', level: 19, asi: { abilities: 'any', n: 1, max: 30 } },
  'boon-of-irresistible-offense': { cat: 'epic-boon', en: 'Boon of Irresistible Offense', fr: 'Faveur d’attaque irrésistible', level: 19, asi: { abilities: ['str', 'dex'], n: 1, max: 30 } },
  'boon-of-spell-recall': { cat: 'epic-boon', en: 'Boon of Spell Recall', fr: 'Faveur de mémoire magique', level: 19, feature: 'spellcasting', asi: { abilities: ['int', 'wis', 'cha'], n: 1, max: 30 } },
  'boon-of-the-night-spirit': { cat: 'epic-boon', en: 'Boon of the Night Spirit', fr: 'Faveur de l’esprit nocturne', level: 19, asi: { abilities: 'any', n: 1, max: 30 } },
  'boon-of-truesight': { cat: 'epic-boon', en: 'Boon of Truesight', fr: 'Faveur de Vision lucide', level: 19, asi: { abilities: 'any', n: 1, max: 30 } },
});
const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const AB_FR = { str: 'Force', dex: 'Dextérité', con: 'Constitution', int: 'Intelligence', wis: 'Sagesse', cha: 'Charisme' };
const AB_EN = { str: 'Strength', dex: 'Dexterity', con: 'Constitution', int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma' };
const FIGHTING_STYLE_CLASSES = { fighter: 1, paladin: 2, ranger: 2 };
const featLabel = (f, lang) => (lang === 'en' ? f.en : bi(f.en, f.fr));
const levelOf = (s) => clamp((s.classes || []).reduce((t, e) => t + (Number(e.level) || 0), 0) || Number(s.level) || 1, 1, 20);
const hasFightingStyle = (s) => (s.classes || []).some((e) => FIGHTING_STYLE_CLASSES[e.id] && e.level >= FIGHTING_STYLE_CLASSES[e.id]);
const hasSpellcasting = (s) => (s.classes || []).some((e) => spellAbility(e) && casterType(e));

/**
 * Vérifie qu'une fiche peut prendre un don et que l'augmentation de caractéristique choisie est valide.
 * choice : { asi: { car: points } }. Renvoie { ok, errors: [{ code, fr, en }], asi: { car: points } (normalisé) }.
 */
/**
 * 4.0 (finitions-b) : don maison de la campagne (« hb-<slug> ») : { id, n, fr } d'après le choix ({ homebrew: { n, fr } }),
 * sans mécanique (aucune augmentation ni prérequis vérifiés par le moteur) ; son texte reste dans la fiche maison. null sinon.
 */
export function homebrewFeat(featId, choice = {}) {
  const id = String(featId || '');
  const h = choice?.homebrew;
  if (!/^hb-[a-z0-9-]{1,80}$/.test(id) || !h || typeof h !== 'object' || !String(h.n || '').trim()) return null;
  return { id, n: String(h.n).trim().slice(0, 80), fr: String(h.fr || '').trim().slice(0, 80) };
}

export function checkFeat(sheet, featId, choice = {}) {
  const id = slug(featId);
  const f = FEATS[id];
  const errors = [];
  const E = (code, fr, en) => errors.push({ code, fr, en });
  if (!f && homebrewFeat(id, choice)) return { ok: true, errors, asi: {} };
  if (!f) { E('feat-unknown', `Don inconnu du SRD : « ${featId} ».`, `Not an SRD feat: "${featId}".`); return { ok: false, errors, asi: {} }; }
  const lvl = levelOf(sheet);
  if (f.level && lvl < f.level) E('feat-level', `${featLabel(f, 'fr')} : niveau ${f.level} ou plus.`, `${f.en}: level ${f.level}+ required.`);
  if (f.min && !f.min.any.some((ab) => (Number(sheet.abilities?.[ab]) || 10) >= f.min.score)) {
    E('feat-ability', `${featLabel(f, 'fr')} : ${f.min.any.map((a) => AB_FR[a]).join(' ou ')} ${f.min.score} ou plus.`, `${f.en}: ${f.min.any.map((a) => AB_EN[a]).join(' or ')} ${f.min.score}+ required.`);
  }
  if (f.feature === 'fighting-style' && !hasFightingStyle(sheet)) E('feat-feature', `${featLabel(f, 'fr')} : il faut l’aptitude Style de combat.`, `${f.en}: requires the Fighting Style feature.`);
  if (f.feature === 'spellcasting' && !hasSpellcasting(sheet)) E('feat-feature', `${featLabel(f, 'fr')} : il faut l’aptitude Sorts.`, `${f.en}: requires the Spellcasting feature.`);
  const owned = (sheet.feats || []).map(slug);
  if (owned.includes(id) && !f.repeatable) E('feat-owned', `${featLabel(f, 'fr')} est déjà sur la fiche (non cumulable).`, `${f.en} is already on this sheet (not repeatable).`);
  if (f.repeatable === 'list') {
    // Initié à la magie (p. 87) : « you must choose a different spell list each time »
    const taken = featLists(sheet, id);
    const list = slug(choice.list || '');
    if (list && !f.lists.includes(list)) E('feat-list', `${featLabel(f, 'fr')} : liste de clerc, de druide ou de magicien.`, `${f.en}: Cleric, Druid or Wizard list.`);
    else if (list && taken.includes(list)) E('feat-list-taken', `${featLabel(f, 'fr')} : la liste ${list} est déjà prise, choisis-en une autre.`, `${f.en}: you already chose the ${list} list; choose a different one.`);
    else if (!list && owned.includes(id) && f.lists.every((x) => taken.includes(x))) E('feat-owned', `${featLabel(f, 'fr')} : les trois listes sont déjà prises.`, `${f.en}: all three lists are already taken.`);
  }
  const asi = {};
  if (f.asi) {
    const want = Object.entries(choice.asi || {}).map(([k, v]) => /** @type {[string, number]} */ ([k, Math.trunc(Number(v) || 0)])).filter(([, v]) => v);
    const allowed = f.asi.abilities === 'any' ? ABS : f.asi.abilities;
    let total = 0;
    for (const [ab, n] of want) {
      if (!allowed.includes(ab)) { E('asi-ability', `${featLabel(f, 'fr')} : augmentation possible en ${allowed.map((a) => AB_FR[a]).join(', ')}.`, `${f.en}: you can increase ${allowed.map((a) => AB_EN[a]).join(', ')}.`); continue; }
      if (n < 0 || n > (f.asi.split ? 2 : f.asi.n)) E('asi-points', 'Augmentation invalide.', 'Invalid increase.');
      const cur = Number(sheet.abilities?.[ab]) || 10;
      if (cur + n > f.asi.max) E('asi-max', `${AB_FR[ab]} ne peut pas dépasser ${f.asi.max}.`, `${AB_EN[ab]} can't go above ${f.asi.max}.`);
      total += n; asi[ab] = n;
    }
    if (total !== f.asi.n) E('asi-total', `${featLabel(f, 'fr')} : répartis ${f.asi.n} point${f.asi.n > 1 ? 's' : ''} (${f.asi.split ? '+2 à une caractéristique, ou +1 à deux' : '+1'}).`,
      `${f.en}: assign ${f.asi.n} point${f.asi.n > 1 ? 's' : ''} (${f.asi.split ? '+2 to one ability, or +1 to two' : '+1'}).`);
  }
  return { ok: !errors.length, errors, asi };
}
/** Listes déjà choisies pour un don à liste (Initié à la magie) : sheet.build.feats[id] et, à défaut, l'historique d'origine. */
function featLists(sheet, id) {
  const lines = Array.isArray(sheet?.build?.feats?.[id]) ? sheet.build.feats[id] : [];
  return lines.map((x) => slug(x?.list || '')).filter(Boolean);
}
/** Dons que la fiche peut prendre maintenant (catégorie facultative). */
export function availableFeats(sheet, cat) {
  return Object.entries(FEATS).filter(([, f]) => !cat || f.cat === cat).map(([id, f]) => {
    const r = checkFeat(sheet, id, { asi: f.asi ? fillAsi(sheet, f) : {} });
    return { id, en: f.en, fr: f.fr, cat: f.cat, ok: r.ok || r.errors.every((e) => e.code.startsWith('asi')), errors: r.errors.filter((e) => !e.code.startsWith('asi')) };
  });
}
// une répartition valide quelconque (pour tester les prérequis sans les points)
function fillAsi(sheet, f) {
  const allowed = f.asi.abilities === 'any' ? ABS : f.asi.abilities;
  const ab = allowed.find((a) => (Number(sheet.abilities?.[a]) || 10) + f.asi.n <= f.asi.max) || allowed[0];
  return { [ab]: f.asi.n };
}

// ------------------------------------------------------------ montée de niveau : ce qu'il faut choisir
/** Choix supplémentaires par classe et niveau (SRD) : [niveau, type, nombre?, détail?]. */
const LEVEL_CHOICES = {
  barbarian: [[3, 'skill', 1, 'class-list']],
  bard: [[2, 'expertise', 2], [9, 'expertise', 2]],
  cleric: [[1, 'option', 1, 'divine-order']],
  druid: [[1, 'option', 1, 'primal-order']],
  fighter: [[1, 'fighting-style', 1]],
  paladin: [[2, 'fighting-style', 1, 'blessed-warrior']],
  ranger: [[2, 'expertise', 1], [2, 'language', 2], [2, 'fighting-style', 1, 'druidic-warrior'], [9, 'expertise', 2]],
  rogue: [[1, 'expertise', 2], [1, 'language', 1], [6, 'expertise', 2]],
  sorcerer: [[2, 'metamagic', 2], [10, 'metamagic', 2], [17, 'metamagic', 2]],
  // Arcanum mystique (p. 72) : un sort d'occultiste de niveau 6, 7, 8, 9 (FEATURE_SPELLS de spells.js)
  warlock: [[11, 'feature-spells', 1, 'mystic-arcanum'], [13, 'feature-spells', 1, 'mystic-arcanum'], [15, 'feature-spells', 1, 'mystic-arcanum'], [17, 'feature-spells', 1, 'mystic-arcanum']],
  // Maîtrise des sorts (18) et Sorts de prédilection (20), p. 79
  wizard: [[2, 'expertise', 1, 'scholar'], [18, 'feature-spells', 2, 'spell-mastery'], [20, 'feature-spells', 2, 'signature-spells']],
};
/** Choix des sous-classes du SRD : [niveau, type, nombre?, détail?]. */
const SUBCLASS_CHOICES = {
  'college-of-lore': [[3, 'skill', 3, 'any'], [6, 'feature-spells', 2, 'magical-discoveries']], // Maîtrises supplémentaires, Découvertes magiques (p. 35)
  champion: [[7, 'fighting-style', 1]], // Style de combat supplémentaire (p. 49)
  evoker: [[3, 'feature-spells', 2, 'evocation-savant']], // Évocateur érudit (p. 82) ; un de plus à chaque nouveau niveau d'emplacement (levelUpOptions)
  hunter: [[3, 'option', 1, 'hunters-prey'], [7, 'option', 1, 'defensive-tactics']], // Proie du chasseur, Tactiques défensives (p. 61)
  'draconic-sorcery': [[6, 'option', 1, 'elemental-affinity']], // Affinité élémentaire (p. 70) : type et résistance
  'fiend-patron': [[10, 'option', 1, 'fiendish-resilience']], // Résistance fiélonne (p. 76) : choisie à chaque repos court ou long
};
/** Choix facultatifs à la montée de niveau (le SRD les fait choisir à un autre moment : ici, une première proposition). */
const OPTIONAL_CHOICES = new Set(['fiendish-resilience']);
/** Options qui donnent une résistance (bonus sourcé resist.<type>, voir bonuses.js). */
export const RESIST_OPTIONS = Object.freeze({
  'elemental-affinity': { en: 'Elemental Affinity', fr: 'Affinité élémentaire', page: 70 },
  'fiendish-resilience': { en: 'Fiendish Resilience', fr: 'Résistance fiélonne', page: 76 },
});
/** Premier niveau d'une classe prise en multiclassage (« As a Multiclass Character ») : choix [type, nombre, détail] et outils donnés. */
const MULTICLASS_CHOICES = { bard: [['skill', 1, 'any'], ['tool', 1, 'instrument']], ranger: [['skill', 1, 'class-list']], rogue: [['skill', 1, 'class-list']] };
const MULTICLASS_TOOLS = { rogue: ['thieves-tools'] };
/** Bottes d'arme sans colonne dans la table de classe (paladin p. 54, rôdeur p. 58, roublard p. 62) : deux types d'armes. */
const FIXED_MASTERY = { paladin: 2, ranger: 2, rogue: 2 };
/** Nombre de types d'armes de Weapon Mastery d'une classe à un niveau (0 si la classe n'a pas l'aptitude). */
export function weaponMasteryCount(classId, level) {
  const c = getClass(classId);
  const l = Math.trunc(Number(level) || 0);
  if (!c || l < 1) return 0;
  return classStats(c.id, l).weaponMastery || FIXED_MASTERY[c.id] || 0;
}
const cap = (x) => String(x || '').replace(/^./, (m) => m.toUpperCase());
/**
 * Armes permises pour Weapon Mastery d'une classe : barbare, armes de corps à corps courantes ou de guerre (p. 29) ;
 * guerrier, armes courantes ou de guerre (p. 48) ; paladin, rôdeur, roublard, armes maîtrisées (p. 54, 58, 62).
 * Renvoie [{ id, en, fr, mastery, owned }] (owned : déjà choisie sur la fiche).
 */
export function weaponMasteryOptions(sheet, classId) {
  const s = sheet || {};
  const c = getClass(classId);
  if (!c) return [];
  const after = (s.classes || []).some((e) => e.id === c.id) ? s : { ...s, classes: [...(s.classes || []), { id: c.id, level: 1 }] };
  const tr = training(after);
  const chosen = Object.keys(s.masteries || {}).map((k) => norm(k));
  return Object.entries(WEAPONS).filter(([, w]) => (c.id === 'barbarian' ? w.kind === 'melee' : c.id === 'fighter' ? true : weaponProficient(after, { category: w.cat, propIds: w.props }, tr) !== false))
    .map(([id, w]) => ({ id, en: w.en, fr: w.fr, mastery: w.mastery, owned: chosen.includes(norm(w.en)) }));
}
/** Options de classe du SRD (clé de sheet.build.options). */
export const CLASS_OPTIONS = Object.freeze({
  'divine-order': [{ id: 'protector', en: 'Protector', fr: 'Protecteur' }, { id: 'thaumaturge', en: 'Thaumaturge', fr: 'Thaumaturge' }],
  'primal-order': [{ id: 'magician', en: 'Magician', fr: 'Mage' }, { id: 'warden', en: 'Warden', fr: 'Gardien' }],
  'fighting-style': [{ id: 'feat', en: 'Fighting Style feat', fr: 'Don de style de combat' }, { id: 'blessed-warrior', en: 'Blessed Warrior', fr: 'Guerrier béni', classId: 'paladin' },
    { id: 'druidic-warrior', en: 'Druidic Warrior', fr: 'Guerrier druidique', classId: 'ranger' }],
  land: [{ id: 'arid', en: 'Arid Land', fr: 'Terre aride' }, { id: 'polar', en: 'Polar Land', fr: 'Terre polaire' }, { id: 'temperate', en: 'Temperate Land', fr: 'Terre tempérée' }, { id: 'tropical', en: 'Tropical Land', fr: 'Terre tropicale' }],
  // Chasseur (p. 61) : on peut changer d'option à chaque repos court ou long
  'hunters-prey': [{ id: 'colossus-slayer', en: 'Colossus Slayer', fr: 'Goût du sang' }, { id: 'horde-breaker', en: 'Horde Breaker', fr: 'Briseur de hordes' }],
  'defensive-tactics': [{ id: 'escape-the-horde', en: 'Escape the Horde', fr: 'Cauchemar de la horde' }, { id: 'multiattack-defense', en: 'Multiattack Defense', fr: 'Défense contre les attaques multiples' }],
  // Sorcellerie draconique 6 (p. 70) : acide, froid, feu, foudre ou poison ; Fiélon 10 (p. 76) : tout type sauf force
  'elemental-affinity': DAMAGE_TYPES.filter((d) => ['acid', 'cold', 'fire', 'lightning', 'poison'].includes(d.id)).map((d) => ({ id: d.id, en: d.en, fr: d.fr })),
  'fiendish-resilience': DAMAGE_TYPES.filter((d) => d.id !== 'force').map((d) => ({ id: d.id, en: d.en, fr: d.fr })),
});

/** PV gagnés avec la valeur fixe au prochain niveau (Ténacité naine et Résistance draconique comprises). */
export function fixedHpGain(sheet, classId) {
  const c = getClass(classId);
  if (!c) return 0;
  const con = abilityMod(Number(sheet.abilities?.con) || 10);
  const e = (sheet.classes || []).find((x) => x.id === c.id);
  const next = (e?.level || 0) + 1;
  let gain = fixedHp(c.id, con) + (getSpecies(sheet.species)?.hpPerLevel || 0);
  if (c.id === 'sorcerer' && e?.subclass === 'draconic-sorcery' && next >= 3) gain += next === 3 ? 3 : 1;
  return gain;
}

/**
 * 4.0.2 : PV max que les bonus de la fiche qui suivent le niveau (« 2 par niveau », « × bonus de maîtrise ») ajoutent au
 * passage au niveau `lvl`, quelle que soit la méthode de PV : { bonus, bonusFrom: [libellés] } ou {} s'il n'y en a pas.
 */
function hpBonusGain(s, lvl) {
  const sh = { ...s, bonuses: normBonuses(s.bonuses) };
  if (!sh.bonuses.some((b) => b.target === 'hpMax' && (b.perLevel || b.perPb))) return {};
  const after = collectBonuses(sh, 'hpMax', { level: lvl, legacy: false }), before = collectBonuses(sh, 'hpMax', { level: Math.max(1, lvl - 1), legacy: false });
  const n = after.total - before.total;
  if (n <= 0) return {};
  const from = after.parts.filter((p) => p.value !== (before.parts.find((q) => q.id === p.id)?.value ?? 0)).map((p) => ({ en: p.en, fr: p.fr }));
  return { bonus: n, bonusFrom: from };
}

/**
 * Ce que le joueur doit choisir pour passer au niveau suivant dans une classe (par défaut la première) :
 * { classId, classLevel (nouveau), level (nouveau niveau de personnage), multiclass, prereq: { ok, missing: [car.] },
 *   hp: { die, fixed, min: 1, bonus?, bonusFrom? (4.0.2 : PV des bonus qui suivent le niveau) }, features: [aptitudes gagnées],
 *   choices: [{ kind, n?, options?, detail?, missing?, total? }], spells: { cantrips, prepared, maxLevel, spellbook } }
 * Types de choix : 'subclass', 'feat' (amélioration de caractéristique ou don), 'epic-boon', 'skill', 'expertise', 'language',
 * 'fighting-style', 'option', 'metamagic', 'invocations', 'arcanum', 'cantrips', 'spells', 'spellbook', 'weapon-mastery'.
 * @param {any} sheet
 * @param {string} [classId]
 * @param {Record<string, any>} [o]
 * @returns {Record<string, any>|null}
 */
export function levelUpOptions(sheet, classId, o = {}) {
  const s = sheet || {};
  useRules(s);
  const c = getClass(classId || s.classes?.[0]?.id);
  if (!c) return null;
  // 2.10 (T4) : classe classique : choix lus dans ses données (o.feats : dons de la version, o.allowFeats : réglage du MJ)
  if (c.classic) return classicLevelUpOptions(s, c, { subclass: o.subclass, feats: o.feats ?? o.ref?.feats, allowFeats: o.allowFeats ?? o.ref?.allowFeats });
  const e = (s.classes || []).find((x) => x.id === c.id);
  const cl = (e?.level || 0) + 1;
  const lvl = levelOf(s) + ((s.classes || []).length ? 1 : 0);
  const multiclass = !e && (s.classes || []).length > 0;
  // prérequis du multiclassage (p. 24-25) : 13 dans la caractéristique principale de la classe actuelle et de la nouvelle ;
  // on ne liste que les caractéristiques sous 13 (guerrier : Force OU Dextérité)
  const below = (ab) => (Number(s.abilities?.[ab]) || 10) < 13;
  const groups = multiclass ? [...new Map([...(s.classes || []).map((x) => getClass(x.id)).filter(Boolean), c].map((k) => [k.id, k])).values()]
    .map((k) => (k.id === 'fighter' ? { classId: k.id, any: true, abilities: k.primary.every(below) ? [...k.primary] : [] } : { classId: k.id, any: false, abilities: k.primary.filter(below) }))
    .filter((g) => g.abilities.length) : [];
  const missing = [...new Set(groups.flatMap((g) => g.abilities))];
  // sous-classe : celle de la fiche, ou celle choisie dans la même montée de niveau (o.subclass, N4)
  // 4.0 (atelier-import) : o.homebrew = sous-classes maison de la campagne (définitions de maison.js) proposées avec celles du SRD
  const hbOpts = (Array.isArray(o.homebrew) ? o.homebrew : []).filter((x) => x && x.cls === c.id && isMaisonId(x.id));
  const hbPick = isMaisonId(o.subclass) && (hbOpts.some((x) => x.id === o.subclass) || maisonSubclass(o.subclass)?.cls === c.id) ? o.subclass : '';
  const subFree = cl >= 3 && !e?.subclass && o.subclass ? (hbPick || Object.keys(c.subclasses).find((id) => id === slug(o.subclass) || norm(c.subclasses[id].en) === norm(o.subclass) || norm(c.subclasses[id].fr) === norm(o.subclass)) || '') : '';
  const sub = e?.subclass || subFree;
  const choices = [];
  if (cl === 3 && !e?.subclass) choices.push({ kind: 'subclass', options: [...Object.entries(c.subclasses).map(([id, x]) => ({ id, en: x.en, fr: x.fr })), ...hbOpts.map((x) => ({ id: x.id, en: x.en, fr: x.fr || x.en, homebrew: true }))], free: true });
  if (c.asi.includes(cl)) choices.push({ kind: 'feat', default: 'ability-score-improvement' });
  if (cl === 19) choices.push({ kind: 'epic-boon' });
  const maxAfter = maxSpellLevel(c.id, cl, sub), maxBefore = cl > 1 ? maxSpellLevel(c.id, cl - 1, sub) : 0;
  const rows = [...(LEVEL_CHOICES[c.id] || []), ...(SUBCLASS_CHOICES[sub] || [])].filter(([l]) => l === cl).map((r) => [...r]);
  // Évocateur érudit : un sort d'évocation de plus à chaque nouveau niveau d'emplacement de magicien (p. 82)
  if (sub === 'evoker' && cl > 3 && maxAfter > maxBefore) rows.push([cl, 'feature-spells', 1, 'evocation-savant']);
  for (const [, kind, n, detail] of rows) {
    /** @type {Record<string, any>} */
    const ch = { kind, n, ...(detail ? { detail } : {}) };
    if (kind === 'option' || (kind === 'fighting-style' && detail)) ch.options = (CLASS_OPTIONS[detail === 'blessed-warrior' || detail === 'druidic-warrior' ? 'fighting-style' : detail] || [])
      .filter((x) => !x.classId || x.classId === c.id);
    if (kind === 'option' && OPTIONAL_CHOICES.has(detail)) ch.optional = true;
    if (kind === 'feature-spells') Object.assign(ch, featureSpellChoice(detail, cl, maxAfter));
    choices.push(ch);
  }
  if (multiclass) {
    for (const [kind, n, detail] of MULTICLASS_CHOICES[c.id] || []) {
      choices.push({ kind, n, detail, multiclass: true, ...(kind === 'tool' ? { options: toolsOf(detail).map((id) => ({ id, en: TOOLS[id].en, fr: TOOLS[id].fr })) } : {}) });
    }
  }
  const wmBefore = weaponMasteryCount(c.id, cl - 1), wmAfter = weaponMasteryCount(c.id, cl);
  // 4.0.2 : bottes d'arme qui manquaient déjà (fiche importée, choix oublié) : demandées avec celles du niveau, quand la fiche
  // en suit déjà au moins une (une fiche sans aucune ne les suit pas : rien n'est réclamé) et que cette classe est la seule de
  // la fiche à donner l'aptitude (sheet.masteries ne dit pas de quelle classe vient chaque arme)
  const wmOwned = Object.keys(s.masteries || {}).length;
  const wmSole = !(s.classes || []).some((x) => x.id !== c.id && weaponMasteryCount(x.id, x.level) > 0);
  const wmN = Math.max(wmAfter - wmBefore, wmSole && wmOwned > 0 && wmAfter > 0 ? wmAfter - wmOwned : 0);
  if (wmN > 0) choices.push({ kind: 'weapon-mastery', n: wmN, options: weaponMasteryOptions(s, c.id), ...(wmN > wmAfter - wmBefore ? { missing: wmN - Math.max(0, wmAfter - wmBefore), total: wmAfter } : {}) });
  const before = classStats(c.id, cl - 1), after = classStats(c.id, cl);
  if ((after.invocations || 0) > (before.invocations || 0)) choices.push({ kind: 'invocations', n: after.invocations - (before.invocations || 0) });
  const sc = SPELLCASTING[c.id];
  const opt = (s.build && s.build.options) || {};
  let spells = null;
  if (sc) {
    const cBefore = cl > 1 ? cantripsMax(c.id, cl - 1, opt) : 0, cAfter = cantripsMax(c.id, cl, opt);
    const pBefore = cl > 1 ? preparedMax(c.id, cl - 1) : 0, pAfter = preparedMax(c.id, cl);
    spells = { cantrips: cAfter, prepared: pAfter, maxLevel: maxSpellLevel(c.id, cl, sub), newCantrips: cAfter - cBefore, newPrepared: pAfter - pBefore,
      ...(sc.spellbook ? { spellbook: cl === 1 ? sc.spellbook.start : sc.spellbook.perLevel } : {}), change: sc.change, cantripSwap: sc.cantripSwap };
    if (cAfter > cBefore) choices.push({ kind: 'cantrips', n: cAfter - cBefore });
    if (pAfter > pBefore) choices.push({ kind: 'spells', n: pAfter - pBefore, maxLevel: spells.maxLevel });
    if (sc.spellbook) choices.push({ kind: 'spellbook', n: spells.spellbook, maxLevel: spells.maxLevel });
  }
  const sp = getSpecies(s.species);
  const speciesNew = sp ? speciesSpells(sp.id, s.build?.origin || {}, lvl).filter((x) => x.from === lvl && x.from > 1) : [];
  return {
    classId: c.id, en: c.en, fr: c.fr, classLevel: cl, level: lvl, multiclass, prereq: { ok: !missing.length, missing, groups }, subclass: sub || null,
    hp: { die: c.hd, fixed: fixedHpGain(s, c.id), min: 1, ...hpBonusGain(s, lvl) }, features: featuresAt(c.id, cl, sub), choices, spells, speciesSpells: speciesNew,
    ...(multiclass ? { proficiencies: MULTICLASS_PROFS[c.id], ...(MULTICLASS_TOOLS[c.id] ? { tools: MULTICLASS_TOOLS[c.id].map((id) => ({ id, en: TOOLS[id].en, fr: TOOLS[id].fr })) } : {}) } : {}),
  };
}
/** Détail d'un choix « feature-spells » (FEATURE_SPELLS de spells.js) au niveau de classe `cl` : listes, niveaux de sort permis… */
function featureSpellChoice(fid, cl, maxLevel) {
  const def = FEATURE_SPELLS[fid];
  if (!def) return {};
  const levels = def.arcanum ? Object.entries(def.arcanum).filter(([, from]) => from === cl).map(([l]) => Number(l))
    : def.levels ? [...def.levels] : fid === 'evocation-savant' && cl === 3 ? [1, 2]
      : [...(def.classId === 'bard' ? [0] : []), ...Array.from({ length: maxLevel }, (_, i) => i + 1)];
  return { feature: fid, classId: def.classId, en: def.en, fr: def.fr, lists: [...def.lists], levels, ...(def.school ? { school: def.school } : {}), ...(def.ct ? { ct: def.ct } : {}), ...(def.inBook ? { inBook: true } : {}), page: def.page };
}
/** Maîtrises gagnées en multiclassage (SRD 5.2.1, « Becoming a … » → As a Multiclass Character) : texte EN/FR. */
export const MULTICLASS_PROFS = Object.freeze({
  barbarian: { en: 'Martial weapons; training with Shields', fr: 'armes de guerre ; formation au maniement des boucliers' },
  bard: { en: 'Light armor; one skill of your choice; one Musical Instrument of your choice', fr: 'armures légères ; une compétence au choix ; un instrument de musique au choix' },
  cleric: { en: 'Light and Medium armor; Shields', fr: 'armures légères et intermédiaires ; boucliers' },
  druid: { en: 'Light armor; Shields', fr: 'armures légères ; boucliers' },
  fighter: { en: 'Martial weapons; Light and Medium armor; Shields', fr: 'armes de guerre ; armures légères et intermédiaires ; boucliers' },
  monk: { en: 'None', fr: 'aucune' },
  paladin: { en: 'Martial weapons; Light and Medium armor; Shields', fr: 'armes de guerre ; armures légères et intermédiaires ; boucliers' },
  ranger: { en: 'Martial weapons; Light and Medium armor; Shields; one skill from the Ranger list', fr: 'armes de guerre ; armures légères et intermédiaires ; boucliers ; une compétence de la liste du rôdeur' },
  rogue: { en: "Light armor; one skill from the Rogue list; Thieves' Tools", fr: 'armures légères ; une compétence de la liste du roublard ; outils de voleur' },
  sorcerer: { en: 'None', fr: 'aucune' },
  warlock: { en: 'Light armor', fr: 'armures légères' },
  wizard: { en: 'None', fr: 'aucune' },
});

// ------------------------------------------------------------ récapitulatif avant → après
const STAT_NAMES = {
  sneakAttack: ['Sneak Attack', 'Attaque sournoise'], rageDamage: ['Rage Damage', 'Dégâts de rage'], martialArts: ['Martial Arts die', 'Dé d’arts martiaux'],
  inspirationDie: ['Bardic Inspiration die', 'Dé d’inspiration bardique'], divineSpark: ['Divine Spark', 'Étincelle divine'], weaponMastery: ['Weapon Mastery', 'Bottes d’arme'],
  attacks: ['Attacks per Attack action', 'Attaques par action Attack'], unarmoredMovement: ['Unarmored Movement', 'Déplacement sans armure'],
  invocations: ['Eldritch Invocations', 'Manifestations occultes'], dc: ['Feature save DC', 'DD des aptitudes'],
};
/**
 * Différences entre deux derive() (avant et après une montée de niveau) : [{ key, en, fr, before, after }],
 * plus les aptitudes gagnées. Ne contient que ce qui change.
 */
export function recap(before, after, features = []) {
  const out = [];
  const add = (key, en, fr, b, a) => { if (JSON.stringify(b) !== JSON.stringify(a)) out.push({ key, en, fr, before: b, after: a }); };
  add('level', 'Level', 'Niveau', before.level, after.level);
  add('pb', 'Proficiency Bonus', 'Bonus de maîtrise', before.pb, after.pb);
  add('hpMax', 'Hit Point maximum', 'PV maximum', before.hp?.max, after.hp?.max);
  const hd = (d) => (d.hitDice || []).map((x) => `${x.max}${x.die}`).join(' + ');
  add('hitDice', 'Hit Point Dice', 'Dés de vie', hd(before), hd(after));
  add('ac', 'Armor Class', 'Classe d’armure', before.ac, after.ac);
  add('init', 'Initiative', 'Initiative', before.init, after.init);
  add('speed', 'Speed', 'Vitesse', before.speed, after.speed);
  for (const ab of ABS) add(`abilities.${ab}`, AB_EN[ab], AB_FR[ab], before.abilities?.[ab], after.abilities?.[ab]);
  // B-22 : « Sauvegarde d’Intelligence » (élision devant une voyelle), pas « de Intelligence »
  for (const ab of ABS) add(`saves.${ab}`, `${AB_EN[ab]} saving throw`, `Sauvegarde ${/^[AEIOUÉ]/.test(AB_FR[ab]) ? 'd’' : 'de '}${AB_FR[ab]}`, before.saves?.[ab]?.bonus, after.saves?.[ab]?.bonus);
  const sk = (d) => Object.fromEntries(Object.entries(d.skills || {}).map(([k, v]) => [k, v.bonus]));
  const skB = sk(before), skA = sk(after);
  for (const k of Object.keys(skA)) add(`skills.${k}`, after.skills[k].en, after.skills[k].fr, skB[k], skA[k]);
  const sc = (d) => Object.fromEntries((d.spellcasting || []).map((x) => [x.classId, `${x.dc}/${x.attack}`]));
  const scB = sc(before), scA = sc(after);
  for (const k of Object.keys(scA)) add(`spell.${k}`, `Spell save DC / attack (${getClass(k)?.en})`, `DD / attaque de sort (${getClass(k)?.fr})`, scB[k], scA[k]);
  add('slots', 'Spell slots', 'Emplacements de sorts', (before.slots || []).map((x) => x.max), (after.slots || []).map((x) => x.max));
  add('pact', 'Pact Magic slots', 'Emplacements de pacte', before.pact ? `${before.pact.max}×${before.pact.level}` : '', after.pact ? `${after.pact.max}×${after.pact.level}` : '');
  const res = (d) => Object.fromEntries((d.resources || []).map((r) => [r.id, r]));
  const rB = res(before), rA = res(after);
  for (const [id, r] of Object.entries(rA)) add(`resource.${id}`, r.en, r.fr, rB[id]?.max ?? 0, r.max);
  for (const [cid, st] of Object.entries(after.classStats || {})) {
    for (const [k, v] of Object.entries(st)) {
      if (k === 'sneakDice' || k === 'divineSparkDice') continue;
      const n = STAT_NAMES[k] || [k, k];
      add(`class.${cid}.${k}`, n[0], n[1], before.classStats?.[cid]?.[k], v);
    }
  }
  // J-06 : « +6 · 1d6+4 » (bonus d'attaque signé, dégâts), lisible tel quel dans le récapitulatif
  const sg = (n) => (Number(n) >= 0 ? '+' : '−') + Math.abs(Number(n) || 0);
  const atk = (d) => Object.fromEntries((d.attacks || []).map((x, i) => [x.id || i, `${sg(x.hit)} · ${x.dmg}`]));
  const aB = atk(before), aA = atk(after);
  for (const [k, v] of Object.entries(aA)) {
    const x = (after.attacks || []).find((y, i) => (y.id || i) === k || String(y.id || i) === String(k));
    add(`attack.${k}`, x?.en || 'Attack', x?.fr || 'Attaque', aB[k], v);
  }
  return { changes: out, features };
}

// ------------------------------------------------------------ actions
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const SKILL_IDS = ['acrobatics', 'animal-handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation', 'medicine', 'nature',
  'perception', 'performance', 'persuasion', 'religion', 'sleight-of-hand', 'stealth', 'survival'];
/** Identifiants de compétence de la fiche (shared/i18n-terms.js : « animal », « sleight ») pour les identifiants longs du SRD
    utilisés par la création et la progression (« animal-handling », « sleight-of-hand ») : sans cette conversion, normalize()
    jetait ces deux maîtrises (chantier G2). */
export const SHEET_SKILL_IDS = Object.freeze({ 'animal-handling': 'animal', 'sleight-of-hand': 'sleight' });
export const sheetSkillId = (id) => SHEET_SKILL_IDS[id] || id;
const skillId = (q) => { const n = slug(q); const long = Object.entries(SHEET_SKILL_IDS).find(([, v]) => v === n)?.[0] || n; const k = SKILL_IDS.find((x) => x === long || x.replace(/-/g, '') === long.replace(/-/g, '')); return k ? sheetSkillId(k) : null; };
function ensureBuild(s) {
  if (!s.build || typeof s.build !== 'object') s.build = {};
  if (!s.build.options || typeof s.build.options !== 'object') s.build.options = {};
  if (!Array.isArray(s.build.levels)) s.build.levels = [];
  if (!s.build.feats || typeof s.build.feats !== 'object') s.build.feats = {};
  return s.build;
}

/** Applique un don (validé) à la fiche ; renvoie { label, msgs }. */
function applyFeat(s, featId, choice, ctx, api) {
  const { t, lang } = ctx;
  const id = slug(featId);
  const r = checkFeat(s, id, choice);
  if (!r.ok && !(choice.force && r.errors.every((e) => e.code !== 'feat-unknown'))) {
    fail(r.errors.map((e) => (lang === 'en' ? e.en : e.fr)).join(' '), r.errors[0].code);
  }
  const f = FEATS[id];
  const msgs = [];
  // 4.0 (finitions-b) : don maison : noté sur la fiche (nom gardé dans build.feats), texte dans la fiche maison
  const hb = f ? null : homebrewFeat(id, choice);
  if (hb) {
    if (s.feats.includes(id)) fail(ctx.t(`Don déjà pris : ${hb.fr || hb.n}.`, `Feat already taken: ${hb.n}.`), 'feat-taken');
    s.feats.push(id);
    const b = ensureBuild(s);
    b.feats[id] = [{ hb: { n: hb.n, ...(hb.fr ? { fr: hb.fr } : {}) } }];
    msgs.push(M('info', ctx.t('Don maison : ses effets sont à appliquer à la main (texte de la fiche maison).', 'Homebrew feat: apply its effects by hand (homebrew entry text).'), 'feat-homebrew'));
    return { label: lang === 'en' ? hb.n : hb.fr || hb.n, msgs };
  }
  const conBefore = abilityMod(s.abilities.con);
  for (const [ab, n] of Object.entries(r.asi)) s.abilities[ab] = clamp(s.abilities[ab] + n, 1, f.asi.max);
  const conAfter = abilityMod(s.abilities.con);
  if (conAfter !== conBefore) {
    // SRD (Level Advancement, étape 5) : +1 au modificateur de Con = +1 PV max par niveau atteint
    const lv = levelOf(s), delta = (conAfter - conBefore) * lv;
    s.hp.max = Math.max(1, s.hp.max + delta);
    s.hp.current = clamp(s.hp.current + Math.max(0, delta), 0, s.hp.max);
    msgs.push(M('info', t(`Modificateur de Constitution ${conBefore >= 0 ? '+' : ''}${conBefore} → ${conAfter >= 0 ? '+' : ''}${conAfter} : PV max ${delta >= 0 ? '+' : ''}${delta} (1 par niveau).`,
      `Constitution modifier ${conBefore >= 0 ? '+' : ''}${conBefore} → ${conAfter >= 0 ? '+' : ''}${conAfter}: Hit Point maximum ${delta >= 0 ? '+' : ''}${delta} (1 per level).`), 'con-hp', { delta }));
  }
  if (id !== 'ability-score-improvement' || !s.feats.includes(id)) s.feats.push(id);
  const b = ensureBuild(s);
  const extra = { ...(Object.keys(r.asi).length ? { asi: r.asi } : {}), ...(choice.list ? { list: slug(choice.list) } : {}), ...(choice.ability ? { ability: choice.ability } : {}) };
  if (Object.keys(extra).length) (b.feats[id] = Array.isArray(b.feats[id]) ? b.feats[id] : []).push(extra);
  // Doué (p. 87) : « any combination of three skills or tools »
  if (f.skills && Array.isArray(choice.skills)) {
    for (const q of choice.skills.slice(0, f.skills)) {
      const k = skillId(q);
      if (k) { s.skills[k] = Math.max(1, s.skills[k] || 0); continue; }
      const te = toolEntry(slug(q));
      if (!te) fail(t(`Doué : compétence ou outil inconnu (${q}).`, `Skilled: unknown skill or tool (${q}).`), 'unknown-skill');
      if (!s.tools.some((x) => (x.id || slug(x.nameEn || x.name)) === te.id)) s.tools.push(te);
    }
  }
  // Initié à la magie (p. 87) : deux sorts mineurs et un sort de niveau 1 de la liste choisie, toujours préparés ;
  // le sort de niveau 1 se lance une fois sans emplacement par repos long (ressource magic-initiate-<sort>)
  if (id === 'magic-initiate' && choice.spells) msgs.push(...magicInitiateSpells(s, choice, ctx));
  const asiTxt = Object.entries(r.asi).map(([ab, n]) => `${t(AB_FR[ab], AB_EN[ab])} +${n}`).join(', ');
  return { label: `${featLabel(f, lang)}${asiTxt ? ` (${asiTxt})` : ''}`, msgs };
}

function magicInitiateSpells(s, choice, ctx) {
  const { t } = ctx;
  const L = { cleric: 'Cleric', druid: 'Druid', wizard: 'Wizard' }[slug(choice.list || '')];
  if (!L) fail(t('Initié à la magie : choisis la liste (clerc, druide ou magicien).', 'Magic Initiate: choose the list (Cleric, Druid or Wizard).'), 'magic-initiate-list');
  const ab = ['int', 'wis', 'cha'].includes(choice.ability) ? choice.ability : null;
  if (!ab) fail(t('Initié à la magie : choisis Intelligence, Sagesse ou Charisme.', 'Magic Initiate: choose Intelligence, Wisdom or Charisma.'), 'magic-initiate-ability');
  const sp = choice.spells || {};
  const cans = (Array.isArray(sp.cantrips) ? sp.cantrips : []).filter((x) => x && typeof x === 'object');
  const one = sp.spell && typeof sp.spell === 'object' ? sp.spell : null;
  if (cans.length !== 2 || !one) fail(t('Initié à la magie : choisis 2 sorts mineurs et 1 sort de niveau 1 de la liste.', 'Magic Initiate: choose 2 cantrips and 1 level 1 spell from the list.'), 'magic-initiate-spells');
  for (const [r, lvl] of [...cans.map((x) => [x, 0]), [one, 1]]) {
    if (Number(r.lvl ?? r.level) !== lvl || !(r.cls || r.lists || []).includes(L)) fail(t(`${r.fr || r.n || r.id} n’est pas un sort de niveau ${lvl} de la liste ${L}.`, `${r.n || r.id} isn't a level ${lvl} ${L} spell.`), 'magic-initiate-spell');
  }
  s.spells = normSpells(s.spells);
  const add = (e) => { if (e && !s.spells.some((x) => x.id === e.id && !x.classId)) s.spells.push(e); };
  for (const r of cans) add(spellEntry(r, { always: true, source: 'feat', ability: ab }));
  const rid = `magic-initiate-${one.id}`;
  if (!s.resources[rid]) s.resources[rid] = { max: 1, used: 0, recover: 'long', name: `Initié à la magie : ${one.fr || one.n}`, nameEn: `Magic Initiate: ${one.n}`, auto: false };
  add(spellEntry(one, { always: true, source: 'feat', ability: ab, free: rid }));
  return [];
}

function runFeatTake(s, a, ctx, api) {
  const { t } = ctx;
  const id = slug(a.feat ?? a.id);
  if (!id) fail(t('Quel don ?', 'Which feat?'), 'feat-missing');
  // 2.10 (T4) : fiche classique : les dons de 2024 n'ont pas cours ; ceux de sa version passent par la montée de niveau
  if (s.rules && id !== 'ability-score-improvement') fail(t('Fiche d’une autre version de règles : les dons de sa version se prennent à la montée de niveau.', 'This sheet follows another rules version: its feats are taken when levelling up.'), 'classic-feat');
  const before = api.derive(s);
  const r = applyFeat(s, id, { asi: a.asi, list: a.list, ability: a.ability, skills: a.skills, spells: a.spells, force: !!a.force, homebrew: a.homebrew }, ctx, api);
  // don pris pour une amélioration de caractéristique reportée (« plus tard ») : compté par pendingFeats (vue)
  if (a.slot) { const b = ensureBuild(s); (b.feats[id] = Array.isArray(b.feats[id]) ? b.feats[id] : []).push({ slot: true }); }
  api.sync(s);
  const after = api.derive(s);
  return { q: t(`Don : ${r.label}`, `Feat: ${r.label}`), d: '', msgs: r.msgs, data: { recap: recap(before, after) } };
}

/**
 * Montée de niveau avec ses choix. a : { classId?, subclass?, hp?, roll?, hpMax? (comme levelUp),
 *   feat?: id (dont 'ability-score-improvement'), asi?: { car: points }, featList?, featAbility?, featSkills?,
 *   skills?: [ids] (nouvelles maîtrises), expertise?: [ids], languages?: [noms], tools?: [ids], masteries?: [armes], options?: { clé: valeur },
 *   spells?: { add: [arguments de spellAdd], remove: [ids], prepare?: [ids du grimoire à préparer] }, note? }.
 * Renvoie data.recap ({ changes, features }) : le récapitulatif avant → après.
 */
function runAdvance(s, a, ctx, api) {
  const { t, lang } = ctx;
  if (getClass(a.classId || s.classes[0]?.id)?.classic || (s.rules && s.classes.length)) return runClassicAdvance(s, a, ctx, api);
  const opts = levelUpOptions(s, a.classId, { subclass: a.subclass });
  if (!opts && s.classes.length) fail(t(`Classe inconnue : « ${a.classId} ».`, `Unknown class: "${a.classId}".`), 'unknown-class');
  const before = api.derive(s);
  // 1. niveau, PV, sous-classe (moteur existant)
  const lu = api.H.levelUp(s, { classId: a.classId, subclass: a.subclass, hp: a.hp, roll: a.roll, hpMax: a.hpMax, level: a.level }, ctx);
  const msgs = lu.msgs.filter((m) => !(a.feat && (m.code === 'asi' || m.code === 'epic-boon')) && !(a.subclass && m.code === 'choose-subclass'));
  const parts = [lu.d];
  const b = ensureBuild(s);
  const done = {};
  // 2. options de classe (Ordre divin, Ordre primitif, style de combat, terrain…)
  for (const [k, v] of Object.entries(a.options || {})) if (str(v)) { b.options[slug(k)] = slug(v); done.options = { ...(done.options || {}), [slug(k)]: slug(v) }; }
  // 3. amélioration de caractéristique ou don
  if (a.feat) {
    const fr = applyFeat(s, a.feat, { asi: a.asi, list: a.featList, ability: a.featAbility, skills: a.featSkills, spells: a.featSpells, force: !!a.force, homebrew: a.featHomebrew }, ctx, api);
    msgs.push(...fr.msgs); parts.push(t(`Don : ${fr.label}`, `Feat: ${fr.label}`)); done.feat = slug(a.feat);
    if (a.asi) done.asi = a.asi;
  } else if (opts && opts.choices.some((c) => c.kind === 'feat' || c.kind === 'epic-boon')) {
    msgs.push(M('info', t('À choisir : amélioration de caractéristique ou un autre don (action featTake).', 'Still to choose: Ability Score Improvement or another feat (featTake action).'), 'asi-pending'));
  }
  // 4. compétences et expertise
  const sk = [];
  for (const q of a.skills || []) { const k = skillId(q); if (!k) fail(t(`Compétence inconnue : ${q}.`, `Unknown skill: ${q}.`), 'unknown-skill'); s.skills[k] = Math.max(1, s.skills[k] || 0); sk.push(k); }
  const ex = [];
  for (const q of a.expertise || []) {
    const k = skillId(q);
    if (!k) fail(t(`Compétence inconnue : ${q}.`, `Unknown skill: ${q}.`), 'unknown-skill');
    if (!s.skills[k]) fail(t(`Expertise : il faut d’abord la maîtrise de cette compétence (${k}).`, `Expertise: you must be proficient in that skill first (${k}).`), 'expertise-needs-prof');
    s.skills[k] = 2; ex.push(k);
  }
  if (sk.length) done.skills = sk;
  if (ex.length) done.expertise = ex;
  if (Array.isArray(a.languages) && a.languages.length) { s.languages = [...s.languages, ...a.languages.map(str).filter(Boolean)]; done.languages = a.languages.map(str).filter(Boolean); }
  // outils : donnés par le multiclassage (Thieves' Tools du roublard) ou choisis (instrument du barde), N22
  const tl = [];
  for (const q of [...(opts?.multiclass ? (opts.tools || []).map((x) => x.id) : []), ...(Array.isArray(a.tools) ? a.tools : [])]) {
    const te = toolEntry(slug(q));
    if (!te) fail(t(`Outil inconnu : ${q}.`, `Unknown tool: ${q}.`), 'unknown-tool');
    if (!s.tools.some((x) => (x.id || slug(x.nameEn || x.name)) === te.id)) { s.tools.push(te); tl.push(te.id); }
  }
  if (tl.length) done.tools = tl;
  // bottes d'arme (Weapon Mastery) : type d'arme → propriété (sheet.masteries, lue par attacks.js), N3/N22
  const wm = [];
  for (const q of Array.isArray(a.masteries) ? a.masteries : []) {
    const w = srdWeapon(q);
    if (!w || !w.mastery) fail(t(`Arme inconnue pour les bottes d’arme : ${q}.`, `Unknown weapon for Weapon Mastery: ${q}.`), 'unknown-weapon');
    s.masteries = { ...(s.masteries || {}), [w.en]: cap(w.mastery) };
    wm.push(w.id);
  }
  if (wm.length) done.masteries = wm;
  // options qui donnent une résistance (Affinité élémentaire, Résistance fiélonne) : bonus sourcé resist.<type>, N23
  for (const [k, info] of Object.entries(RESIST_OPTIONS)) {
    const v = b.options[k];
    if (!a.options?.[k] || !v) continue;
    if (!CLASS_OPTIONS[k].some((x) => x.id === v)) fail(t(`${info.fr} : type de dégâts non permis (${v}).`, `${info.en}: damage type not allowed (${v}).`), 'invalid-option');
    s.bonuses = [...(s.bonuses || []).filter((x) => x.id !== k), { id: k, target: `resist.${v}`, value: 1, label: `${info.en} (${info.fr})`, source: 'other' }];
  }
  // 5. sorts (remplacements puis ajouts, validés par le module des sorts)
  const add = SPELL_ACTIONS.find((x) => x.name === 'spellAdd'), rem = SPELL_ACTIONS.find((x) => x.name === 'spellRemove');
  for (const id of a.spells?.remove || []) { rem.run(s, { id, classId: opts?.classId }, ctx, api); (done.spellsRemoved = done.spellsRemoved || []).push(String(id)); }
  for (const x of a.spells?.add || []) {
    const r = add.run(s, { classId: opts?.classId, ...(typeof x === 'string' ? { id: x, name: x } : x) }, ctx, api);
    msgs.push(...r.msgs); (done.spellsAdded = done.spellsAdded || []).push(r.data.id);
  }
  // 4.0.2 : sorts du grimoire déjà écrits, préparés à ce niveau (magicien) : dans la même révision que la montée
  const prep = SPELL_ACTIONS.find((x) => x.name === 'spellPrepare');
  // (un sort inconnu de la fiche refuse la montée ; un sort déjà préparé, toujours préparé ou au-delà du nombre permis est
  // laissé de côté avec un message, comme le faisait l'assistant, sans bloquer la montée)
  for (const id of Array.isArray(a.spells?.prepare) ? a.spells.prepare : []) {
    if (normSpells(s.spells).some((x) => x.id === str(id) && x.prepared && (x.classId || null) === (opts?.classId || null))) continue;
    try { prep.run(s, { id: str(id), classId: opts?.classId, on: true }, ctx, api); } catch (e) {
      if (!['prepared-full', 'always-prepared', 'cantrip-always', 'spell-level-too-high'].includes(e?.code)) throw e;
      msgs.push(M('warn', e.message, 'prepare-skipped', { id: str(id) }));
      continue;
    }
    (done.spellsPrepared = done.spellsPrepared || []).push(str(id));
  }
  // 6. sorts d'espèce gagnés à ce niveau de personnage (lignage elfique, héritage fiélon) : rappel
  for (const x of opts?.speciesSpells || []) {
    msgs.push(M('info', t(`Espèce : tu gagnes le sort ${x.id} (toujours préparé, une fois sans emplacement par repos long).`, `Species: you gain the ${x.id} spell (always prepared, once without a spell slot per Long Rest).`), 'species-spell', { id: x.id }));
  }
  s.spells = normSpells(s.spells);
  // ressources dont le maximum suit le bonus de maîtrise (sorts d'espèce lancés « PB fois », voir creation.js)
  for (const rid of b.pbResources || []) if (s.resources[rid]) s.resources[rid].max = profBonus(s.level);
  // 7. journal de progression
  const ce = s.classes.find((x) => x.id === (opts?.classId || s.classes[0]?.id));
  b.levels.push({ level: s.level, classId: ce?.id || null, classLevel: ce?.level || null, hp: lu.data?.gain ?? null, ...done, ...(str(a.note) ? { note: str(a.note) } : {}), at: ctx.now || new Date().toISOString() });
  if (b.levels.length > 40) b.levels.shift();
  api.sync(s);
  const after = api.derive(s);
  const feats = opts ? featuresAt(opts.classId, ce?.level || opts.classLevel, ce?.subclass) : [];
  if (feats.length) parts.push(t(`aptitudes : ${feats.map((f) => bi(f.en, f.fr)).join(', ')}`, `features: ${feats.map((f) => f.en).join(', ')}`));
  msgs.push(...spellChangeHints(s, 'level', lang).filter((m) => m.params?.classId === opts?.classId));
  const st = spellStatus(s, { derived: after }).find((x) => x.classId === opts?.classId);
  if (st && (st.cantrips.count < st.cantrips.max || (st.prepared.max !== null && st.prepared.count < st.prepared.max))) {
    msgs.push(M('info', t(`Sorts : ${st.cantrips.count}/${st.cantrips.max} sorts mineurs, ${st.prepared.count}/${st.prepared.max} sorts préparés.`,
      `Spells: ${st.cantrips.count}/${st.cantrips.max} cantrips, ${st.prepared.count}/${st.prepared.max} prepared spells.`), 'spells-to-choose', { classId: st.classId }));
  }
  return { q: lu.q, d: parts.filter(Boolean).join(' · '), msgs, data: { gain: lu.data?.gain, recap: recap(before, after, feats) } };
}

/**
 * Montée de niveau d'une fiche classique (2.10, T4) : seuls les choix que la version propose à ce niveau passent (sous-classe
 * au niveau prévu, amélioration de caractéristique ou don de la version si le MJ les autorise, sorts de la liste de la version
 * dans les nombres de la table) ; le reste est refusé. ctx.ref (serveur) : { feats, allowFeats, spells } de la campagne.
 */
const nonEmpty = (v) => (Array.isArray(v) ? v.length > 0 : v && typeof v === 'object' ? Object.keys(v).length > 0 : !!v);
function runClassicAdvance(s, a, ctx, api) {
  const { t } = ctx;
  const ref = ctx.ref || {};
  if (a.classId && s.classes.length && !s.classes.some((e) => e.id === a.classId)) fail(t(MULTICLASS_REFUSED.fr, MULTICLASS_REFUSED.en), 'classic-multiclass');
  const c = getClass(a.classId || s.classes[0]?.id);
  if (!c?.classic || !s.rules?.classes?.[c.id]) fail(t(`Classe inconnue : « ${a.classId ?? ''} ».`, `Unknown class: "${a.classId ?? ''}".`), 'unknown-class');
  const opts = classicLevelUpOptions(s, c, { feats: ref.feats, allowFeats: ref.allowFeats });
  if (opts.multiclassRefused) fail(t(MULTICLASS_REFUSED.fr, MULTICLASS_REFUSED.en), 'classic-multiclass');
  const bad = ['skills', 'expertise', 'languages', 'tools', 'masteries', 'options', 'featList', 'featAbility', 'featSkills', 'featSpells', 'hpMax'].filter((k) => nonEmpty(a[k]));
  if (bad.length) fail(t(`Choix non proposé par cette version de règles à ce niveau : ${bad.join(', ')}.`, `Choice not offered by this rules version at this level: ${bad.join(', ')}.`), 'choice-not-offered');
  // PV : valeur fixe, dé lancé, ou nombre dans les bornes du dé de vie
  if (typeof a.hp === 'number') {
    const hi = c.hd + Math.max(0, abilityMod(s.abilities.con)) + (getSpecies(s.species)?.hpPerLevel || 0);
    if (!Number.isInteger(a.hp) || a.hp < 1 || a.hp > hi) fail(t(`PV gagnés : entre 1 et ${hi} (d${c.hd}).`, `Hit Points gained: between 1 and ${hi} (d${c.hd}).`), 'hp-out-of-range');
  }
  const subChoice = opts.choices.find((x) => x.kind === 'subclass');
  if (a.subclass) {
    if (!subChoice) fail(t(`Pas de choix de sous-classe à ce niveau (${t(c.fr, c.en)} : niveau ${c.subclassLevel || '—'}).`, `No subclass choice at this level (${c.en}: level ${c.subclassLevel || '—'}).`), 'subclass-not-now');
    if (!c.subclasses?.[a.subclass]) fail(t(`Sous-classe inconnue pour ${t(c.fr, c.en)} : « ${a.subclass} ».`, `Unknown subclass for ${c.en}: "${a.subclass}".`), 'unknown-subclass');
  }
  const featChoice = opts.choices.find((x) => x.kind === 'feat');
  const fid = a.feat ? slug(a.feat) : '';
  if (fid && !featChoice) fail(t(`Pas d’amélioration de caractéristique au niveau ${opts.classLevel} de ${t(c.fr, c.en)}.`, `No Ability Score Improvement at ${c.en} level ${opts.classLevel}.`), 'feat-not-now');
  let vfeat = null;
  if (fid && fid !== 'ability-score-improvement') {
    if (!ref.allowFeats) fail(t('Le MJ n’a pas autorisé les dons dans cette campagne : choisis une amélioration de caractéristique.', 'The GM hasn’t allowed feats in this campaign: choose an Ability Score Improvement.'), 'feats-off');
    vfeat = (ref.feats || []).find((x) => x.id === fid) || fail(t(`Don inconnu de cette version de règles : « ${a.feat} ».`, `Feat not in this rules version: "${a.feat}".`), 'feat-unknown');
    if (vfeat.min && !vfeat.min.any.some((ab) => (Number(s.abilities[ab]) || 10) >= vfeat.min.score)) fail(t(`${t(vfeat.fr || vfeat.en, vfeat.en)} : prérequis ${vfeat.pre}.`, `${vfeat.en}: prerequisite ${vfeat.pre}.`), 'feat-ability');
    // prérequis de niveau (« 8th level or higher », A5E) : niveau atteint par cette montée (revue 2.10)
    const fl = vfeat.level || featLevel(vfeat.pre);
    if (fl && opts.level < fl) fail(t(`${t(vfeat.fr || vfeat.en, vfeat.en)} : prérequis ${vfeat.pre}.`, `${vfeat.en}: prerequisite ${vfeat.pre}.`), 'feat-level');
    if ((s.build?.classicFeats || []).some((x) => x.id === vfeat.id)) fail(t(`${t(vfeat.fr || vfeat.en, vfeat.en)} est déjà sur la fiche.`, `${vfeat.en} is already on this sheet.`), 'feat-owned');
  }
  // sorts : nombres de la table, liste de la version (fiches fournies par le serveur), un remplacement au plus
  const add = Array.isArray(a.spells?.add) ? a.spells.add : [], rem = Array.isArray(a.spells?.remove) ? a.spells.remove : [];
  const sp = opts.spells;
  if ((add.length || rem.length) && !sp) fail(t(`${t(c.fr, c.en)} ne lance pas de sorts.`, `${c.en} doesn't cast spells.`), 'no-spellcasting');
  const recs = add.map((x) => {
    const id = typeof x === 'string' ? x : x?.id || x?.spell?.id;
    if (!ref.spells) return typeof x === 'object' && x?.spell ? x.spell : null;
    return ref.spells.find((r) => r.id === id) || fail(t(`Sort inconnu de cette version de règles : « ${id} ».`, `Spell not in this rules version: "${id}".`), 'spell-unknown');
  });
  if (sp) {
    const lvlOf = (r, x) => Number(r?.lvl ?? x?.level ?? x?.spell?.lvl ?? 1);
    const nC = add.filter((x, i) => lvlOf(recs[i], x) === 0).length, nL = add.length - nC;
    const maxRem = c.known ? 1 : 0;
    if (rem.length > maxRem) fail(t(`Remplacement de sorts : ${maxRem} au plus à ce niveau.`, `Spell replacement: ${maxRem} at most at this level.`), 'too-many-replacements');
    const maxL = (c.spellbook ? (opts.classLevel === 1 ? c.spellbook.start : c.spellbook.perLevel) : sp.newPrepared) + rem.length;
    if (nC > sp.newCantrips) fail(t(`Sorts mineurs : ${sp.newCantrips} nouveau(x) au plus à ce niveau.`, `Cantrips: ${sp.newCantrips} new at most at this level.`), 'too-many-cantrips');
    if (nL > maxL) fail(t(`Sorts : ${maxL} nouveau(x) au plus à ce niveau.`, `Spells: ${maxL} new at most at this level.`), 'too-many-spells');
  }
  const before = api.derive(s);
  const lu = api.H.levelUp(s, { classId: c.id, subclass: a.subclass, hp: a.hp, roll: a.roll, level: a.level }, ctx);
  const msgs = lu.msgs.filter((m) => !(fid && m.code === 'asi') && !(a.subclass && m.code === 'choose-subclass'));
  const parts = [lu.d];
  const b = ensureBuild(s);
  const done = {};
  if (fid === 'ability-score-improvement') {
    const fr = applyFeat(s, fid, { asi: a.asi }, ctx, api);
    msgs.push(...fr.msgs); parts.push(fr.label); done.feat = fid; if (a.asi) done.asi = a.asi;
  } else if (vfeat) {
    s.feats.push(slug(`${c.ruleset}-${vfeat.id}`));
    b.classicFeats = [...(Array.isArray(b.classicFeats) ? b.classicFeats : []), { id: vfeat.id, en: vfeat.en, fr: vfeat.fr, level: s.level }];
    b.classicManual = [...(Array.isArray(b.classicManual) ? b.classicManual : []), [vfeat.en, vfeat.fr]];
    parts.push(t(`Don : ${bi(vfeat.en, vfeat.fr)}`, `Feat: ${vfeat.en}`)); done.feat = vfeat.id;
    msgs.push(M('info', t(`${bi(vfeat.en, vfeat.fr)} : ses effets sont à appliquer à la main (texte du don dans le compendium).`, `${vfeat.en}: apply its effects by hand (feat text in the compendium).`), 'feat-manual'));
  } else if (featChoice) {
    msgs.push(M('info', t('À choisir : amélioration de caractéristique (+2 ou +1/+1).', 'Still to choose: Ability Score Improvement (+2 or +1/+1).'), 'asi-pending'));
  }
  const addA = SPELL_ACTIONS.find((x) => x.name === 'spellAdd'), remA = SPELL_ACTIONS.find((x) => x.name === 'spellRemove');
  for (const id of rem) { remA.run(s, { id, classId: c.id }, ctx, api); (done.spellsRemoved = done.spellsRemoved || []).push(String(id)); }
  add.forEach((x, i) => {
    const rec = recs[i];
    const lv = Number(rec?.lvl ?? 1);
    const r = addA.run(s, { classId: c.id, ...(typeof x === 'string' ? { id: x, name: x } : x), ...(rec ? { spell: rec } : {}), prepared: lv > 0 && !c.spellbook ? true : undefined }, ctx, api);
    msgs.push(...r.msgs); (done.spellsAdded = done.spellsAdded || []).push(r.data.id);
  });
  s.spells = normSpells(s.spells);
  const ce = s.classes.find((x) => x.id === c.id);
  b.levels.push({ level: s.level, classId: c.id, classLevel: ce?.level || null, hp: lu.data?.gain ?? null, ...done, ...(str(a.note) ? { note: str(a.note) } : {}), at: ctx.now || new Date().toISOString() });
  if (b.levels.length > 40) b.levels.shift();
  api.sync(s);
  const after = api.derive(s);
  const feats = classicFeaturesAt(c, ce?.level || opts.classLevel, ce?.subclass);
  if (feats.length) parts.push(t(`aptitudes : ${feats.map((f) => bi(f.en, f.fr)).join(', ')}`, `features: ${feats.map((f) => f.en).join(', ')}`));
  const manual = (after.classic?.manual || []).filter((m) => m.source === c.id && m.level === (ce?.level || 0));
  if (manual.length) msgs.push(M('info', t(`À appliquer à la main : ${manual.map((m) => bi(m.en, m.fr)).join(', ')}.`, `To apply by hand: ${manual.map((m) => m.en).join(', ')}.`), 'classic-manual'));
  const st = spellStatus(s, { derived: after }).find((x) => x.classId === c.id);
  if (st && (st.cantrips.count < st.cantrips.max || (st.prepared.max !== null && st.prepared.count < st.prepared.max))) {
    msgs.push(M('info', t(`Sorts : ${st.cantrips.count}/${st.cantrips.max} sorts mineurs, ${st.prepared.count}/${st.prepared.max} sorts préparés.`,
      `Spells: ${st.cantrips.count}/${st.cantrips.max} cantrips, ${st.prepared.count}/${st.prepared.max} prepared spells.`), 'spells-to-choose', { classId: c.id }));
  }
  return { q: lu.q, d: parts.filter(Boolean).join(' · '), msgs, data: { gain: lu.data?.gain, recap: recap(before, after, feats) } };
}

/**
 * Actions du module, ajoutées à apply() : { name, fr, en, args, run(sheet, args, ctx, api) }.
 * @type {ReadonlyArray<import('./types.js').RuleAction>}
 */
export const PROGRESSION_ACTIONS = Object.freeze([
  { name: 'advance', fr: 'Monter de niveau avec ses choix (don, compétences, sorts) et récapitulatif', en: 'Level up with choices (feat, skills, spells) and before/after summary',
    args: 'classId?, subclass?, hp?, roll?, hpMax?, feat?, asi?, featList?, featAbility?, featSkills?, featSpells?, skills?, expertise?, languages?, tools?, masteries?, options?, spells?: {add, remove, prepare?}, note?', run: runAdvance },
  { name: 'featTake', fr: 'Prendre un don du SRD (prérequis, augmentation de caractéristique)', en: 'Take an SRD feat (prerequisites, ability increase)', args: 'feat, asi?, list?, ability?, skills?, spells?, slot?, force?', run: runFeatTake },
].map((x) => Object.freeze(x)));

/** Classes du SRD (raccourci pour l'interface). */
export const CLASS_LIST = Object.freeze(Object.values(CLASSES).map((c) => ({ id: c.id, en: c.en, fr: c.fr, hd: c.hd })));

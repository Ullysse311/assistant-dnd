/* Données compactes des 12 classes du SRD 5.2.1 (règles 2024), de leurs sous-classes SRD et des espèces.
   Noms FR : VF 2024 d'AideDD (aidedd.org/regles-24). Les tables sont vérifiées par test/shared/classes.test.js.

   Ressource : { id, en, fr, max, rec, from?, pool?, alias? }
   - max : nombre | { niveau: valeur, … } (paliers sur le niveau de classe) | 'level' (= niveau de classe)
           | { per: 5 } (5 × niveau de classe) | { mod: 'cha', min: 1 } | 'pb' (bonus de maîtrise)
   - rec : 'long' (repos long) | 'short' (repos court ou long : tout) | 'short1' (repos court : 1 utilisation, long : tout)
           | 'none' (manuel) ; ou paliers { 1: 'long', 5: 'short' }
   - from : niveau minimal (de classe ; de personnage pour une espèce) ; déduit des paliers sinon. */
import { norm } from './util.js';
import { registerMaison, maisonSubclass } from './maison.js'; // 4.0 (atelier-import) : sous-classes maison de la campagne

// ------------------------------------------------------------ emplacements de sorts
/**
 * Emplacements d'un lanceur complet par niveau de lanceur (index 0 à 20) ; chaque ligne : [niv. 1, niv. 2, …].
 * @type {ReadonlyArray<ReadonlyArray<number>>}
 */
export const FULL_CASTER_SLOTS = Object.freeze([
  [], [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1],
].map((x) => Object.freeze(x)));
/**
 * Magie de pacte (Occultiste) par niveau d'occultiste : [nombre d'emplacements, niveau des emplacements].
 * @type {ReadonlyArray<ReadonlyArray<number>>}
 */
export const PACT_SLOTS = Object.freeze([
  [0, 0], [1, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [2, 4], [2, 4], [2, 5], [2, 5],
  [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [4, 5], [4, 5], [4, 5], [4, 5],
].map((x) => Object.freeze(x)));

/** Valeur d'une table à paliers { niveau: valeur } pour un niveau donné (0 sous le premier palier). */
export function step(table, lvl) {
  let v = 0, best = -1;
  for (const k in table) { const n = Number(k); if (n <= lvl && n > best) { best = n; v = table[k]; } }
  return v;
}

// ------------------------------------------------------------ classes
const R = (id, en, fr, max, rec, extra = {}) => ({ id, en, fr, max, rec, ...extra });
const ASI = [4, 8, 12, 16];

export const CLASSES = {
  barbarian: {
    id: 'barbarian', en: 'Barbarian', fr: 'Barbare', hd: 12, fixed: 7, saves: ['str', 'con'], primary: ['str'], caster: null, asi: ASI,
    resources: [R('rage', 'Rage', 'Rage', { 1: 2, 3: 3, 6: 4, 12: 5, 17: 6 }, 'short1')],
    stats: { rageDamage: { 1: 2, 9: 3, 16: 4 }, weaponMastery: { 1: 2, 4: 3, 10: 4 } },
    subclasses: {
      'path-of-the-berserker': { en: 'Path of the Berserker', fr: 'Voie du Berserker',
        resources: [R('intimidating-presence', 'Intimidating Presence', 'Présence intimidante', { 14: 1 }, 'long')] },
    },
  },
  bard: {
    id: 'bard', en: 'Bard', fr: 'Barde', hd: 8, fixed: 5, saves: ['dex', 'cha'], primary: ['cha'], caster: 'full', ability: 'cha', asi: ASI,
    resources: [R('bardic-inspiration', 'Bardic Inspiration', 'Inspiration bardique', { mod: 'cha', min: 1 }, { 1: 'long', 5: 'short' }, { from: 1 })],
    stats: { inspirationDie: { 1: 6, 5: 8, 10: 10, 15: 12 } },
    subclasses: { 'college-of-lore': { en: 'College of Lore', fr: 'Collège du Savoir' } },
  },
  cleric: {
    id: 'cleric', en: 'Cleric', fr: 'Clerc', hd: 8, fixed: 5, saves: ['wis', 'cha'], primary: ['wis'], caster: 'full', ability: 'wis', asi: ASI,
    resources: [
      R('channel-divinity', 'Channel Divinity', 'Conduit divin', { 2: 2, 6: 3, 18: 4 }, 'short1', { alias: ['canalisation divine'] }),
      R('divine-intervention', 'Divine Intervention', 'Intervention divine', { 10: 1 }, 'long'),
    ],
    stats: { divineSparkDice: { 2: 1, 7: 2, 13: 3, 18: 4 } },
    subclasses: { 'life-domain': { en: 'Life Domain', fr: 'Domaine de la Vie' } },
  },
  druid: {
    id: 'druid', en: 'Druid', fr: 'Druide', hd: 8, fixed: 5, saves: ['int', 'wis'], primary: ['wis'], caster: 'full', ability: 'wis', asi: ASI,
    resources: [
      R('wild-shape', 'Wild Shape', 'Forme sauvage', { 2: 2, 6: 3, 17: 4 }, 'short1'),
      R('wild-resurgence', 'Wild Resurgence', 'Regain sauvage', { 5: 1 }, 'long'),
    ],
    stats: {},
    subclasses: {
      'circle-of-the-land': { en: 'Circle of the Land', fr: 'Cercle de la Terre',
        resources: [R('natural-recovery', 'Natural Recovery', 'Ressourcement', { 6: 1 }, 'long')] },
    },
  },
  fighter: {
    id: 'fighter', en: 'Fighter', fr: 'Guerrier', hd: 10, fixed: 6, saves: ['str', 'con'], primary: ['str', 'dex'], caster: null, asi: [4, 6, 8, 12, 14, 16],
    resources: [
      R('second-wind', 'Second Wind', 'Second souffle', { 1: 2, 4: 3, 10: 4 }, 'short1'),
      R('action-surge', 'Action Surge', 'Fougue', { 2: 1, 17: 2 }, 'short', { alias: ['sursaut d activite'] }),
      R('indomitable', 'Indomitable', 'Inflexible', { 9: 1, 13: 2, 17: 3 }, 'long', { alias: ['indomptable'] }),
    ],
    stats: { weaponMastery: { 1: 3, 4: 4, 10: 5, 16: 6 }, attacks: { 1: 1, 5: 2, 11: 3, 20: 4 } },
    subclasses: {
      champion: { en: 'Champion', fr: 'Champion' },
    },
  },
  monk: {
    id: 'monk', en: 'Monk', fr: 'Moine', hd: 8, fixed: 5, saves: ['str', 'dex'], primary: ['dex', 'wis'], caster: null, asi: ASI,
    resources: [
      R('focus', 'Focus Points', 'Points de Credo', 'level', 'short', { from: 2, alias: ['focus', 'credo', 'ki', 'points de focus'] }),
      R('uncanny-metabolism', 'Uncanny Metabolism', 'Métabolisme surnaturel', { 2: 1 }, 'long'),
    ],
    stats: { martialArts: { 1: 6, 5: 8, 11: 10, 17: 12 }, unarmoredMovement: { 2: 10, 6: 15, 10: 20, 14: 25, 18: 30 } },
    subclasses: {
      'warrior-of-the-open-hand': { en: 'Warrior of the Open Hand', fr: 'Credo de la Paume',
        resources: [R('wholeness-of-body', 'Wholeness of Body', 'Plénitude physique', { mod: 'wis', min: 1 }, 'long', { from: 6 })] },
    },
  },
  paladin: {
    id: 'paladin', en: 'Paladin', fr: 'Paladin', hd: 10, fixed: 6, saves: ['wis', 'cha'], primary: ['str', 'cha'], caster: 'half', ability: 'cha', asi: ASI,
    resources: [
      R('lay-on-hands', 'Lay On Hands', 'Imposition des mains', { per: 5 }, 'long', { from: 1, pool: true }),
      R('channel-divinity-paladin', 'Channel Divinity (Paladin)', 'Conduit divin (paladin)', { 3: 2, 11: 3 }, 'short1', { alias: ['channel divinity', 'conduit divin', 'canalisation divine'] }),
      R('paladins-smite', "Paladin's Smite", 'Châtiment de paladin', { 2: 1 }, 'long', { alias: ['divine smite', 'chatiment divin'] }),
      R('faithful-steed', 'Faithful Steed', 'Fidèle destrier', { 5: 1 }, 'long'),
    ],
    stats: {},
    subclasses: {
      'oath-of-devotion': { en: 'Oath of Devotion', fr: 'Serment de Dévotion',
        resources: [R('holy-nimbus', 'Holy Nimbus', 'Nimbe sacré', { 20: 1 }, 'long')] },
    },
  },
  ranger: {
    id: 'ranger', en: 'Ranger', fr: 'Rôdeur', hd: 10, fixed: 6, saves: ['str', 'dex'], primary: ['dex', 'wis'], caster: 'half', ability: 'wis', asi: ASI,
    resources: [
      R('favored-enemy', 'Favored Enemy', 'Ennemi juré', { 1: 2, 5: 3, 9: 4, 13: 5, 17: 6 }, 'long', { alias: ["hunter s mark", 'marque du chasseur'] }),
      R('tireless', 'Tireless', 'Infatigable', { mod: 'wis', min: 1 }, 'long', { from: 10 }),
      R('natures-veil', "Nature's Veil", 'Voile de la nature', { mod: 'wis', min: 1 }, 'long', { from: 14 }),
    ],
    stats: {},
    subclasses: { hunter: { en: 'Hunter', fr: 'Chasseur' } },
  },
  rogue: {
    id: 'rogue', en: 'Rogue', fr: 'Roublard', hd: 8, fixed: 5, saves: ['dex', 'int'], primary: ['dex'], caster: null, asi: [4, 8, 10, 12, 16],
    resources: [R('stroke-of-luck', 'Stroke of Luck', 'Coup de chance', { 20: 1 }, 'short')],
    stats: { sneakAttack: { 1: 1, 3: 2, 5: 3, 7: 4, 9: 5, 11: 6, 13: 7, 15: 8, 17: 9, 19: 10 } },
    subclasses: {
      thief: { en: 'Thief', fr: 'Voleur' },
    },
  },
  sorcerer: {
    id: 'sorcerer', en: 'Sorcerer', fr: 'Ensorceleur', hd: 6, fixed: 4, saves: ['con', 'cha'], primary: ['cha'], caster: 'full', ability: 'cha', asi: ASI,
    resources: [
      R('sorcery-points', 'Sorcery Points', 'Points de sorcellerie', 'level', 'long', { from: 2 }),
      R('innate-sorcery', 'Innate Sorcery', 'Sorcellerie innée', { 1: 2 }, 'long'),
      R('sorcerous-restoration', 'Sorcerous Restoration', 'Restauration ensorcelée', { 5: 1 }, 'long'),
    ],
    stats: {},
    subclasses: {
      'draconic-sorcery': { en: 'Draconic Sorcery', fr: 'Sorcellerie draconique',
        resources: [
          R('dragon-wings', 'Dragon Wings', 'Ailes draconiques', { 14: 1 }, 'long'),
          R('dragon-companion', 'Dragon Companion', 'Compagnon draconique', { 18: 1 }, 'long'),
        ] },
    },
  },
  warlock: {
    id: 'warlock', en: 'Warlock', fr: 'Occultiste', hd: 8, fixed: 5, saves: ['wis', 'cha'], primary: ['cha'], caster: 'pact', ability: 'cha', asi: ASI,
    resources: [
      R('magical-cunning', 'Magical Cunning', 'Rouerie magique', { 2: 1 }, 'long'),
      R('contact-patron', 'Contact Patron', 'Communication avec le protecteur', { 9: 1 }, 'long'),
      R('mystic-arcanum-6', 'Mystic Arcanum (level 6)', 'Arcanum mystique (niv. 6)', { 11: 1 }, 'long'),
      R('mystic-arcanum-7', 'Mystic Arcanum (level 7)', 'Arcanum mystique (niv. 7)', { 13: 1 }, 'long'),
      R('mystic-arcanum-8', 'Mystic Arcanum (level 8)', 'Arcanum mystique (niv. 8)', { 15: 1 }, 'long'),
      R('mystic-arcanum-9', 'Mystic Arcanum (level 9)', 'Arcanum mystique (niv. 9)', { 17: 1 }, 'long'),
    ],
    stats: { invocations: { 1: 1, 2: 3, 5: 5, 7: 6, 9: 7, 12: 8, 15: 9, 18: 10 } },
    subclasses: {
      'fiend-patron': { en: 'Fiend Patron', fr: 'Protecteur Fiélon',
        resources: [
          R('dark-ones-own-luck', "Dark One's Own Luck", 'Chance du ténébreux', { mod: 'cha', min: 1 }, 'long', { from: 6 }),
          R('hurl-through-hell', 'Hurl Through Hell', 'Traversée des enfers', { 14: 1 }, 'long'),
        ] },
    },
  },
  wizard: {
    id: 'wizard', en: 'Wizard', fr: 'Magicien', hd: 6, fixed: 4, saves: ['int', 'wis'], primary: ['int'], caster: 'full', ability: 'int', asi: ASI,
    resources: [
      R('arcane-recovery', 'Arcane Recovery', 'Restauration magique', { 1: 1 }, 'long', { alias: ['restauration arcanique'] }),
      R('signature-spells', 'Signature Spells', 'Sorts de prédilection', { 20: 2 }, 'short'),
    ],
    stats: {},
    subclasses: { evoker: { en: 'Evoker', fr: 'Évocateur' } },
  },
};
export const CLASS_IDS = Object.freeze(Object.keys(CLASSES));

// ------------------------------------------------------------ espèces
export const SPECIES = {
  dragonborn: { id: 'dragonborn', en: 'Dragonborn', fr: 'Drakéide', size: 'Medium', speed: 30,
    resources: [R('breath-weapon', 'Breath Weapon', 'Souffle', 'pb', 'long', { from: 1 }), R('draconic-flight', 'Draconic Flight', 'Vol draconique', 1, 'long', { from: 5 })] },
  // resist : avantage aux sauvegardes contre ces états ; damageResist : résistance à ces types de dégâts (SRD 5.2.1)
  dwarf: { id: 'dwarf', en: 'Dwarf', fr: 'Nain', size: 'Medium', speed: 30, hpPerLevel: 1, resist: ['poisoned'], damageResist: ['poison'],
    resources: [R('stonecunning', 'Stonecunning', 'Connaissance de la pierre', 'pb', 'long', { from: 1 })] },
  elf: { id: 'elf', en: 'Elf', fr: 'Elfe', size: 'Medium', speed: 30, resist: ['charmed'] },
  gnome: { id: 'gnome', en: 'Gnome', fr: 'Gnome', size: 'Small', speed: 30 },
  goliath: { id: 'goliath', en: 'Goliath', fr: 'Goliath', size: 'Medium', speed: 35,
    resources: [R('giant-ancestry', 'Giant Ancestry', 'Ascendance gigante', 'pb', 'long', { from: 1 }), R('large-form', 'Large Form', 'Forme de géant', 1, 'long', { from: 5 })] },
  halfling: { id: 'halfling', en: 'Halfling', fr: 'Halfelin', size: 'Small', speed: 30, luck: true, resist: ['frightened'] },
  human: { id: 'human', en: 'Human', fr: 'Humain', size: 'Medium', speed: 30, resourceful: true },
  orc: { id: 'orc', en: 'Orc', fr: 'Orc', size: 'Medium', speed: 30,
    resources: [R('adrenaline-rush', 'Adrenaline Rush', 'Poussée d’adrénaline', 'pb', 'short', { from: 1 }), R('relentless-endurance', 'Relentless Endurance', 'Acharnement', 1, 'long', { from: 1 })] },
  tiefling: { id: 'tiefling', en: 'Tiefling', fr: 'Tieffelin', size: 'Medium', speed: 30 },
};

// ------------------------------------------------------------ recherche
const byName = (table, q) => {
  if (!q) return null;
  if (table[q]) return table[q];
  const n = norm(q).replace(/-/g, ' ');
  return Object.values(table).find((c) => [c.id.replace(/-/g, ' '), norm(c.en), norm(c.fr)].includes(n)) || null;
};
// 2.10 (chantier T4) : définitions « classiques » (versions de règles de 2014, voir classic.js) emportées par les fiches,
// identifiants qualifiés « <version>/<id> ». normalize() les inscrit ici avant tout calcul (derive est synchrone : la fiche
// calculée est toujours celle qui vient de s'inscrire) ; un identifiant non qualifié reste au moteur 2024.
const CLASSIC = { classes: new Map(), species: new Map() };
/** Inscrit l'instantané de règles d'une fiche classique ({ classes: { id: def }, species? }) ; renvoie true s'il en avait un. */
export function registerClassic(rules) {
  if (!rules || typeof rules !== 'object' || !rules.classes || typeof rules.classes !== 'object') return false;
  for (const [id, def] of Object.entries(rules.classes)) if (def && def.classic && def.id === id) CLASSIC.classes.set(id, def);
  if (rules.species && rules.species.classic && rules.species.id) CLASSIC.species.set(rules.species.id, rules.species);
  return true;
}
/** Inscrit les règles d'une fiche (raccourci des modules qui reçoivent une fiche sans passer par derive) ; 4.0 : et ses
 *  sous-classes maison (sheet.maison, maison.js). */
export const useRules = (sheet) => { registerMaison(sheet?.maison); return registerClassic(sheet?.rules); };
/** Classe par identifiant ou nom (FR/EN) ; identifiant qualifié : définition classique inscrite. */
export const getClass = (q) => (q && typeof q === 'string' && q.includes('/') ? CLASSIC.classes.get(q) || null : byName(CLASSES, q));
/** Espèce par identifiant ou nom (FR/EN) ; identifiant qualifié : définition classique inscrite. */
export const getSpecies = (q) => (q && typeof q === 'string' && q.includes('/') ? CLASSIC.species.get(q) || null : byName(SPECIES, q));
/** Une classe classique (2014) ? */
export const isClassicClass = (q) => !!getClass(q)?.classic;
/**
 * Identifiant canonique d'une sous-classe du SRD (par id ou nom FR/EN) ; une sous-classe hors SRD garde le texte saisi
 * (espaces réduits, 60 caractères au plus) : « Domaine de la Forge » reste « Domaine de la Forge » (QA B-23).
 */
export function subclassId(classId, q) {
  if (!q) return '';
  const c = getClass(classId);
  const n = norm(q).replace(/-/g, ' ');
  if (c) for (const [id, s] of Object.entries(c.subclasses)) if ([id.replace(/-/g, ' '), norm(s.en), norm(s.fr)].includes(n)) return id;
  return String(q).replace(/\s+/g, ' ').trim().slice(0, 60);
}
// 4.0 (atelier-import) : une sous-classe maison inscrite par la fiche (« hb-… », maison.js) vaut une sous-classe du SRD pour
// sa classe : ressources, type de lanceur et caractéristique d'incantation.
const subOf = (c, sub) => (c && sub ? c.subclasses[sub] || (maisonSubclass(sub)?.cls === c.id ? maisonSubclass(sub) : null) : null);
/** Sous-classe d'une classe (SRD, classique ou maison inscrite) : { en, fr, resources?, … } ou null. */
export const getSubclass = (classId, sub) => subOf(getClass(classId), sub);

// ------------------------------------------------------------ calculs
/** Bonus de maîtrise selon le niveau de personnage. */
export const profBonus = (lvl) => Math.ceil(Math.max(1, lvl) / 4) + 1;

/** Type de lanceur d'une entrée de classe {id, level, subclass} : 'full' | 'half' | 'third' | 'pact' | null. */
export function casterType(entry) {
  const c = getClass(entry.id);
  if (!c) return null;
  // une sous-classe hors SRD peut déclarer son propre type de lanceur dans la fiche : { id, level, subclass, caster: 'third' }
  // classe classique : 'table' (emplacements lus dans la table de la classe) ou null
  if (c.classic) return c.caster || null;
  return c.caster || subOf(c, entry.subclass)?.caster || (['full', 'half', 'third', 'pact'].includes(entry.caster) ? entry.caster : null);
}
/** Caractéristique d'incantation d'une entrée de classe, ou null. */
export function spellAbility(entry) {
  const c = getClass(entry.id);
  if (!c) return null;
  if (c.classic) return c.ability || null;
  return c.ability || subOf(c, entry.subclass)?.ability || (['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(entry.ability) ? entry.ability : null);
}
/** Emplacements (hors pacte) d'une classe seule à un niveau : [niv. 1, niv. 2, …]. */
export function classSlots(id, level, subclass, caster) {
  const t = casterType({ id, subclass, caster });
  const l = Math.max(0, Math.min(20, level | 0));
  if (t === 'table') return [...(getClass(id)?.slots?.[l] || [])];
  if (t === 'full') return [...FULL_CASTER_SLOTS[l]];
  if (t === 'half') return [...FULL_CASTER_SLOTS[Math.ceil(l / 2)]];
  if (t === 'third') return l >= 3 ? [...FULL_CASTER_SLOTS[Math.ceil(l / 3)]] : [];
  return [];
}
/** Niveau de lanceur multiclassé (2024) : complets en entier, demi arrondi au supérieur, tiers arrondi à l'inférieur (chaque classe séparément). */
export function casterLevel(classes) {
  let n = 0;
  for (const e of classes || []) {
    const t = casterType(e);
    if (t === 'full') n += e.level;
    else if (t === 'half') n += Math.ceil(e.level / 2);
    else if (t === 'third') n += Math.floor(e.level / 3);
    else if (t === 'table' && getClass(e.id)?.slots) n += e.level; // classe classique (multiclassage refusé) : son niveau
  }
  return Math.min(20, n);
}
/** Magie de pacte pour un niveau d'occultiste : { count, level }. */
export function pactSlots(warlockLevel) {
  const [count, level] = PACT_SLOTS[Math.max(0, Math.min(20, warlockLevel | 0))];
  return { count, level };
}
/**
 * Emplacements d'un personnage (mono ou multiclassé) : { slots: [niv. 1…], pact: {count, level}, casterLevel }.
 * Une seule classe à emplacements : sa propre table ; plusieurs : table multiclasse sur le niveau de lanceur.
 */
export function spellSlots(classes) {
  const list = (classes || []).filter((e) => getClass(e.id));
  const casters = list.filter((e) => ['full', 'half', 'third', 'table'].includes(casterType(e)));
  const cl = casterLevel(list);
  let slots = [];
  if (casters.length === 1) slots = classSlots(casters[0].id, casters[0].level, casters[0].subclass, casters[0].caster);
  else if (casters.length > 1) slots = [...FULL_CASTER_SLOTS[cl]];
  const wl = list.filter((e) => casterType(e) === 'pact').reduce((t, e) => t + e.level, 0);
  // magie de pacte d'une classe classique (occultiste de 2014) : lue dans sa table
  const tp = list.map((e) => getClass(e.id)?.pact?.[Math.max(0, Math.min(20, e.level | 0))]).find(Boolean);
  return { slots, pact: tp ? { count: tp[0], level: tp[1] } : pactSlots(wl), casterLevel: cl };
}

/** Maximum d'une ressource. ctx : { classLevel, level (personnage), pb, mods }. */
export function resourceMax(def, ctx) {
  const m = def.max, cl = ctx.classLevel ?? ctx.level ?? 1;
  if (typeof m === 'number') return m;
  if (m === 'level') return cl;
  if (m === 'pb') return ctx.pb ?? profBonus(ctx.level ?? 1);
  if (m && m.per) return m.per * cl;
  if (m && m.mod) return Math.max(m.min ?? 0, (ctx.mods?.[m.mod] ?? 0) + (m.plus || 0));
  return step(m || {}, cl);
}
/** Récupération d'une ressource à un niveau donné ('long' | 'short' | 'short1' | 'none'). */
export const resourceRec = (def, lvl) => (typeof def.rec === 'string' ? def.rec : step(def.rec, lvl) || 'long');
/** Niveau minimal d'une ressource. */
export const resourceFrom = (def) => def.from ?? (def.max && typeof def.max === 'object' && !def.max.per && !def.max.mod ? Math.min(...Object.keys(def.max).map(Number)) : 1);

/**
 * Ressources de classe, de sous-classe et d'espèce d'un personnage.
 * ctx : { classes, species, level, pb, mods }. Renvoie [{ id, en, fr, max, recover, pool, source }].
 * @param {{ classes?: any[], species?: string, level?: number, pb?: number, mods?: Record<string, number> }} o
 */
export function characterResources({ classes = [], species = '', level = 1, pb, mods = {} }) {
  const out = [];
  const add = (def, lvl, src) => {
    if (lvl < resourceFrom(def)) return;
    const max = resourceMax(def, { classLevel: lvl, level, pb: pb ?? profBonus(level), mods });
    if (max <= 0) return;
    out.push({ id: def.id, en: def.en, fr: def.fr, max, recover: resourceRec(def, lvl), pool: !!def.pool, source: src });
  };
  for (const e of classes) {
    const c = getClass(e.id);
    if (!c) continue;
    for (const def of c.resources) add(def, e.level, c.id);
    for (const def of subOf(c, e.subclass)?.resources || []) add(def, e.level, `${c.id}:${e.subclass}`);
  }
  for (const def of getSpecies(species)?.resources || []) add(def, level, `species:${getSpecies(species).id}`);
  return out;
}

/** Toutes les définitions de ressources connues (pour la recherche par nom). */
export const ALL_RESOURCES = Object.freeze([
  ...Object.values(CLASSES).flatMap((c) => [...c.resources, ...Object.values(c.subclasses).flatMap((s) => s.resources || [])]),
  ...Object.values(SPECIES).flatMap((s) => s.resources || []),
]);
/** Ressource connue par id, nom FR/EN ou alias (forme normalisée exacte). Renvoie la liste des définitions candidates. */
export function findResourceDefs(q) {
  const n = norm(q).replace(/-/g, ' ');
  if (!n) return [];
  const exact = ALL_RESOURCES.filter((d) => [d.id.replace(/-/g, ' '), norm(d.en), norm(d.fr), ...(d.alias || [])].includes(n));
  if (exact.length) return exact;
  // « wildshape », « secondwind » : mêmes mots sans espaces
  const flat = n.replace(/\s+/g, '');
  return flat.length >= 5 ? ALL_RESOURCES.filter((d) => [d.id, d.en, d.fr].some((x) => norm(x).replace(/[\s-]+/g, '') === flat)) : [];
}

/** Valeurs chiffrées d'une classe à un niveau (Attaque sournoise, dégâts de Rage, dé d'arts martiaux…). */
export function classStats(id, level) {
  const c = getClass(id);
  if (!c) return {};
  const o = {};
  for (const [k, t] of Object.entries(c.stats)) { const v = step(t, level); if (v) o[k] = v; }
  return o;
}
/** PV gagnés à un niveau (hors niveau 1 du personnage) avec la valeur fixe : fixe + mod. de Con (minimum 1). */
export const fixedHp = (id, conMod) => Math.max(1, (getClass(id)?.fixed ?? 5) + conMod);

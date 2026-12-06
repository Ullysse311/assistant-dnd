/* 2.4 (lot 4, M8) : pièges prêts à poser. Module pur, partagé par le serveur (services/dungeon.js, connecteur Claude) et
   le client (views/_carte-donjon.js).

   Deux tables, une par édition, construites à partir du texte du SRD de la version de règles de la campagne et
   vérifiées valeur par valeur contre ce texte (test/shared/traps.test.js) :
   - 2024 : « Example Traps » du SRD 5.2.1 (web/data/srd-regles.json, t-example-traps) : les 8 pièges, leur gravité
     (Nuisance, Deadly), leurs niveaux, déclencheur, durée, DD de détection et de désamorçage, et la table « At Higher
     Levels » de chacun (une ligne par tranche de niveaux : `tiers`).
   - 2014 : « Sample Traps » du SRD 5.1 (web/data/rulesets/srd51/srd-regles.json, r-traps-*) : pas de tranche de
     niveaux dans ce texte (une seule ligne). Les dégâts d'une chute de fosse suivent la règle « Falling » du SRD 5.1
     (1d6 contondants par tranche de 3 m / 10 feet). Le texte de 5.1 ne donne ni déclencheur ni durée en rubrique :
     ceux de la table 2014 sont un résumé de l'appli.
   Les noms français, les déclencheurs et durées en français et les résumés `fx` sont une traduction de l'appli (aucun
   texte officiel français) : l'interface le dit. Le texte anglais du SRD s'affiche à part (trapText).

   `like` (5.1) : la fosse qui se referme et la fosse à pieux reprennent les DD de détection de la fosse dissimulée,
   comme le dit leur texte (« identical to a hidden pit trap » ; « a simple, hidden, or locking pit trap »).
   Un piège maison du MJ (entrée « trap » de la campagne) a la même forme ; normalizeTrap le valide et le borne.
   Un piège posé sur une carte (map.data.dungeon.traps, services/dungeon.js) : normalizePlaced. */
import { ABILITY_IDS, SKILLS, DAMAGE_TYPES, CONDITIONS } from './i18n-terms.js';

export const TRAP_LIMITS = Object.freeze({
  name: 80, text: 200, fx: 2000, what: 120, checks: 8, tiers: 4, dmg: 3, conds: 3, dice: 20,
  placed: 100, log: 6, note: 300, dcMin: 1, dcMax: 40, level: 20, feet: 1000, custom: 100,
});
export const TRAP_STATES = Object.freeze(['armed', 'found', 'disarmed', 'spent']);
export const SEVERITIES = Object.freeze(['nuisance', 'deadly']);
/** Ce que fait une sauvegarde réussie : moitié des dégâts, aucun dégât, ou rien (la sauvegarde évite seulement l'état). */
export const ON_SAVE = Object.freeze(['half', 'none', 'full']);
export const CHECK_KINDS = Object.freeze(['detect', 'disarm', 'study', 'escape', 'slow', 'set', 'other']);
/** Action que demande un test (SRD 5.2.1 : Search, Study ; une action ordinaire) ; '' : non précisé. */
export const CHECK_ACTS = Object.freeze(['search', 'study', 'action', '']);
const SKILL_IDS = SKILLS.map((s) => s.id);
const DMG_IDS = DAMAGE_TYPES.map((d) => d.id);
const COND_IDS = CONDITIONS.map((c) => c.id);

// ------------------------------------------------------------ constructeurs compacts (tables ci-dessous)
const D = (avg, dice, type) => ({ avg, dice, type });
const L = (en, fr) => ({ en, fr });
/** Test : genre, caractéristique, compétence (null : test de caractéristique), DD, action, et options. */
const C = (k, ab, skill, dc, act, what, o = {}) => ({ k, ab, skill, dc, act, what, ...o });
/** Désamorçage sans jet (« no ability check required ») : seulement une description. */
const N = (k, what, o = {}) => ({ k, ab: null, skill: null, dc: null, act: o.act || '', what, none: true, ...o });

// ------------------------------------------------------------ SRD 5.2.1 (2024) : « Example Traps »
const PERC_TRIP = L('trip wire and unstable ceiling', 'fil tendu et plafond instable');
export const TRAPS_2024 = Object.freeze([
  {
    id: 'collapsing-roof', ed: '2024', rule: 't-example-traps', en: 'Collapsing Roof', fr: 'Plafond qui s’effondre', magic: false,
    trigger: L('A creature crosses a trip wire', 'Une créature franchit un fil tendu'),
    duration: L('Instantaneous', 'Instantanée'), resets: null,
    fx: L('Each creature beneath the unstable ceiling makes a Dexterity save; rubble then turns the area into Difficult Terrain.',
      'Chaque créature sous le plafond instable fait une sauvegarde de Dextérité ; les gravats rendent ensuite la zone difficile (Difficult Terrain).'),
    checks: [
      C('detect', 'wis', 'perception', 11, 'search', PERC_TRIP),
      N('disarm', L('cut or avoid the trip wire (no ability check)', 'couper ou éviter le fil (sans jet)')),
    ],
    onSave: 'half', conds: [],
    tiers: [
      { lv: [1, 4], sev: 'deadly', save: { ab: 'dex', dc: 13 }, dmg: [D(11, '2d10', 'bludgeoning')] },
      { lv: [5, 10], sev: 'deadly', save: { ab: 'dex', dc: 15 }, dmg: [D(22, '4d10', 'bludgeoning')] },
      { lv: [11, 16], sev: 'deadly', save: { ab: 'dex', dc: 17 }, dmg: [D(55, '10d10', 'bludgeoning')] },
      { lv: [17, 20], sev: 'deadly', save: { ab: 'dex', dc: 19 }, dmg: [D(99, '18d10', 'bludgeoning')] },
    ],
  },
  {
    id: 'falling-net', ed: '2024', rule: 't-example-traps', en: 'Falling Net', fr: 'Filet tombant', magic: false,
    trigger: L('A creature crosses a trip wire', 'Une créature franchit un fil tendu'),
    duration: L('Instantaneous', 'Instantanée'), resets: null,
    fx: L('A weighted 10-foot-square Net falls on the first creature that crosses the wire (Huge or larger: automatic success).',
      'Un filet lesté de 3 m de côté tombe sur la première créature qui franchit le fil (Très grande ou plus : réussite automatique).'),
    checks: [
      C('detect', 'wis', 'perception', 11, 'search', L('trip wire and suspended Net', 'fil tendu et filet suspendu')),
      N('disarm', L('cut or avoid the trip wire (no ability check)', 'couper ou éviter le fil (sans jet)')),
      C('escape', 'str', 'athletics', 10, 'action', L('free a creature from the Net', 'libérer une créature du filet'), { tier: 'esc' }),
      C('set', 'dex', 'sleight', 13, '', L('set the trap (Thieves’ Tools, 10 minutes)', 'poser le piège (outils de voleur, 10 minutes)'), { tools: true }),
    ],
    onSave: 'none', conds: [{ id: 'restrained', when: 'fail' }],
    tiers: [
      { lv: [1, 4], sev: 'nuisance', save: { ab: 'dex', dc: 10 }, dmg: [], esc: 10 },
      { lv: [5, 10], sev: 'nuisance', save: { ab: 'dex', dc: 12 }, dmg: [], esc: 12 },
      { lv: [11, 16], sev: 'nuisance', save: { ab: 'dex', dc: 14 }, dmg: [], esc: 14 },
      { lv: [17, 20], sev: 'nuisance', save: { ab: 'dex', dc: 16 }, dmg: [], esc: 16 },
    ],
  },
  {
    id: 'fire-casting-statue', ed: '2024', rule: 't-example-traps', en: 'Fire-Casting Statue', fr: 'Statue cracheuse de feu', magic: true,
    trigger: L('A creature moves onto a pressure plate', 'Une créature marche sur une plaque de pression'),
    duration: L('Instantaneous, and the trap resets at the start of the next turn', 'Instantanée, et le piège se réarme au début du tour suivant'), resets: 'turn',
    fx: L('A statue exhales a Cone of magical flame; Detect Magic reveals an aura of Evocation magic.',
      'Une statue souffle un cône de flammes magiques ; Detect Magic révèle une aura d’évocation.'),
    checks: [
      C('detect', 'wis', 'perception', 10, 'search', L('tiny glyph on the statue (within 5 feet)', 'petit glyphe sur la statue (à 1,50 m)')),
      C('study', 'int', 'arcana', 15, 'study', L('the glyph means “fire”', 'le glyphe signifie « feu »')),
      N('disarm', L('deface the glyph with a sharp tool (an action, no check)', 'gratter le glyphe avec un outil pointu (une action, sans jet)'), { act: 'action' }),
      C('detect', 'wis', 'perception', 15, 'search', L('pressure plate', 'plaque de pression')),
      N('disarm', L('wedge an Iron Spike under the pressure plate', 'caler une pointe en fer sous la plaque')),
    ],
    onSave: 'half', conds: [],
    tiers: [
      { lv: [1, 4], sev: 'deadly', save: { ab: 'dex', dc: 15 }, dmg: [D(11, '2d10', 'fire')], area: L('15-foot Cone', 'cône de 4,50 m') },
      { lv: [5, 10], sev: 'deadly', save: { ab: 'dex', dc: 15 }, dmg: [D(22, '4d10', 'fire')], area: L('30-foot Cone', 'cône de 9 m') },
      { lv: [11, 16], sev: 'deadly', save: { ab: 'dex', dc: 15 }, dmg: [D(55, '10d10', 'fire')], area: L('60-foot Cone', 'cône de 18 m') },
      { lv: [17, 20], sev: 'deadly', save: { ab: 'dex', dc: 15 }, dmg: [D(99, '18d10', 'fire')], area: L('120-foot Cone', 'cône de 36 m') },
    ],
  },
  {
    id: 'hidden-pit', ed: '2024', rule: 't-example-traps', en: 'Hidden Pit', fr: 'Fosse dissimulée', magic: false,
    trigger: L('A creature moves onto the pit’s lid', 'Une créature marche sur le couvercle de la fosse'),
    duration: L('Instantaneous', 'Instantanée'), resets: null,
    fx: L('The lid swings open and the creature falls into the pit (no save); climbing out needs a Climb Speed, climbing gear or magic.',
      'Le couvercle bascule et la créature tombe dans la fosse (sans sauvegarde) ; en sortir demande une vitesse d’escalade, du matériel ou de la magie.'),
    checks: [
      C('detect', 'int', 'investigation', 15, 'study', L('the pit’s lid', 'le couvercle de la fosse')),
      N('disarm', L('wedge an Iron Spike under the lid, or Arcane Lock', 'caler une pointe en fer sous le couvercle, ou Arcane Lock')),
    ],
    onSave: 'full', conds: [],
    tiers: [
      { lv: [1, 4], sev: 'nuisance', save: null, dmg: [D(3, '1d6', 'bludgeoning')], depth: 10 },
      { lv: [5, 10], sev: 'nuisance', save: null, dmg: [D(10, '3d6', 'bludgeoning')], depth: 30 },
      { lv: [11, 16], sev: 'nuisance', save: null, dmg: [D(21, '6d6', 'bludgeoning')], depth: 60 },
      { lv: [17, 20], sev: 'nuisance', save: null, dmg: [D(42, '12d6', 'bludgeoning')], depth: 120 },
    ],
  },
  {
    id: 'poisoned-darts', ed: '2024', rule: 't-example-traps', en: 'Poisoned Darts', fr: 'Fléchettes empoisonnées', magic: false,
    trigger: L('A creature moves onto a pressure plate', 'Une créature marche sur une plaque de pression'),
    duration: L('Instantaneous, and the trap resets at the start of the next turn if it has activated fewer than three times', 'Instantanée, et le piège se réarme au début du tour suivant s’il s’est déclenché moins de trois fois'), resets: 'turn3',
    fx: L('Darts shoot from the walls: on a failed save a creature is struck by 1d3 darts, Poison damage per dart.',
      'Des fléchettes jaillissent des murs : sur une sauvegarde ratée, la créature est touchée par 1d3 fléchettes, dégâts de poison par fléchette.'),
    checks: [
      C('detect', 'wis', 'perception', 15, 'search', L('holes in the walls', 'trous dans les murs')),
      N('disarm', L('plug all the holes (wax, cloth, detritus)', 'boucher tous les trous (cire, tissu, débris)')),
      C('detect', 'wis', 'perception', 15, 'search', L('pressure plate', 'plaque de pression')),
      N('disarm', L('wedge an Iron Spike under the pressure plate', 'caler une pointe en fer sous la plaque')),
    ],
    onSave: 'none', conds: [], per: { dice: '1d3', en: 'dart', fr: 'fléchette' },
    tiers: [
      { lv: [1, 4], sev: 'deadly', save: { ab: 'dex', dc: 13 }, dmg: [D(3, '1d6', 'poison')] },
      { lv: [5, 10], sev: 'deadly', save: { ab: 'dex', dc: 13 }, dmg: [D(7, '2d6', 'poison')] },
      { lv: [11, 16], sev: 'deadly', save: { ab: 'dex', dc: 13 }, dmg: [D(14, '4d6', 'poison')] },
      { lv: [17, 20], sev: 'deadly', save: { ab: 'dex', dc: 13 }, dmg: [D(24, '7d6', 'poison')] },
    ],
  },
  {
    id: 'poisoned-needle', ed: '2024', rule: 't-example-traps', en: 'Poisoned Needle', fr: 'Aiguille empoisonnée', magic: false,
    trigger: L('A creature opens the trap’s lock improperly or fails to disarm the trap', 'Une créature ouvre la serrure sans la bonne clé ou rate le désamorçage'),
    duration: L('Instantaneous', 'Instantanée'), resets: null,
    fx: L('A needle springs from the lock. Knock (or similar magic) opens the lock without triggering it.',
      'Une aiguille jaillit de la serrure. Knock (ou une magie semblable) ouvre la serrure sans déclencher le piège.'),
    checks: [
      C('detect', 'wis', 'perception', 15, 'search', L('the needle in the lock', 'l’aiguille dans la serrure')),
      C('disarm', 'dex', 'sleight', 15, 'action', L('disarm the trap; on a failure it triggers', 'désamorcer ; un échec déclenche le piège'), { fail: true }),
    ],
    onSave: 'half', conds: [{ id: 'poisoned', when: 'fail', dur: L('1 hour', '1 heure') }],
    tiers: [
      { lv: [1, 4], sev: 'nuisance', save: { ab: 'con', dc: 11 }, dmg: [D(5, '1d10', 'poison')] },
      { lv: [5, 10], sev: 'nuisance', save: { ab: 'con', dc: 13 }, dmg: [D(11, '2d10', 'poison')] },
      { lv: [11, 16], sev: 'nuisance', save: { ab: 'con', dc: 15 }, dmg: [D(22, '4d10', 'poison')] },
      { lv: [17, 20], sev: 'nuisance', save: { ab: 'con', dc: 17 }, dmg: [D(55, '10d10', 'poison')] },
    ],
  },
  {
    id: 'rolling-stone', ed: '2024', rule: 't-example-traps', en: 'Rolling Stone', fr: 'Rocher roulant', magic: false,
    trigger: L('A creature moves onto a pressure plate', 'Une créature marche sur une plaque de pression'),
    duration: L('Until the stone stops rolling', 'Jusqu’à ce que le rocher s’arrête'), resets: null,
    fx: L('A 5-foot-radius stone orb rolls Initiative (+8) and moves 60 feet a turn. Destroy: AC 17, HP 100, Damage Threshold 10, Immunity to Poison and Psychic.',
      'Un rocher de 1,50 m de rayon lance l’initiative (+8) et parcourt 18 m par tour. Le détruire : CA 17, 100 PV, seuil de dégâts 10, immunité au poison et aux dégâts psychiques.'),
    checks: [
      C('detect', 'int', 'investigation', 15, 'study', L('the pressure plate’s function', 'le rôle de la plaque de pression')),
      N('disarm', L('wedge an Iron Spike under the pressure plate', 'caler une pointe en fer sous la plaque')),
      C('slow', 'str', 'athletics', 20, 'action', L('slow the stone by 15 feet', 'ralentir le rocher de 4,50 m')),
    ],
    onSave: 'none', conds: [{ id: 'prone', when: 'fail' }], init: 8,
    tiers: [
      { lv: [11, 16], sev: 'deadly', save: { ab: 'dex', dc: 15 }, dmg: [D(55, '10d10', 'bludgeoning')] },
      { lv: [17, 20], sev: 'nuisance', save: { ab: 'dex', dc: 15 }, dmg: [D(55, '10d10', 'bludgeoning')] },
    ],
  },
  {
    id: 'spiked-pit', ed: '2024', rule: 't-example-traps', en: 'Spiked Pit', fr: 'Fosse à pieux', magic: false,
    trigger: L('A creature moves onto the pit’s lid', 'Une créature marche sur le couvercle de la fosse'),
    duration: L('Instantaneous', 'Instantanée'), resets: null,
    fx: L('The lid swings open and the creature falls onto spikes (no save); climbing out needs a Climb Speed, climbing gear or magic.',
      'Le couvercle bascule et la créature tombe sur des pieux (sans sauvegarde) ; en sortir demande une vitesse d’escalade, du matériel ou de la magie.'),
    checks: [
      C('detect', 'int', 'investigation', 15, 'study', L('the pit’s lid', 'le couvercle de la fosse')),
      N('disarm', L('wedge an Iron Spike under the lid, or Arcane Lock', 'caler une pointe en fer sous le couvercle, ou Arcane Lock')),
    ],
    onSave: 'full', conds: [],
    tiers: [
      { lv: [1, 4], sev: 'deadly', save: null, dmg: [D(3, '1d6', 'bludgeoning'), D(9, '2d8', 'piercing')], depth: 10 },
      { lv: [5, 10], sev: 'deadly', save: null, dmg: [D(10, '3d6', 'bludgeoning'), D(13, '3d8', 'piercing')], depth: 30 },
      { lv: [11, 16], sev: 'deadly', save: null, dmg: [D(21, '6d6', 'bludgeoning'), D(36, '8d8', 'piercing')], depth: 60 },
      { lv: [17, 20], sev: 'deadly', save: null, dmg: [D(42, '12d6', 'bludgeoning'), D(57, '13d8', 'piercing')], depth: 120 },
    ],
  },
].map(deepFreeze));

// ------------------------------------------------------------ SRD 5.1 (2014) : « Sample Traps »
const T14 = L('Summary from the app (SRD 5.1 has no trigger heading)', 'Résumé de l’appli (le SRD 5.1 n’a pas de rubrique déclencheur)');
const SPOT = (dc, what) => C('detect', 'wis', 'perception', dc, '', what);
const TOOLS = (dc, what, o = {}) => C('disarm', 'dex', null, dc, '', what, { tools: true, ...o });
const SPIKE = N('disarm', L('wedge an iron spike under the pressure plate', 'caler une pointe en fer sous la plaque'));
const LID = N('disarm', L('wedge an iron spike under the cover, or arcane lock', 'caler une pointe en fer sous le couvercle, ou arcane lock'));
export const TRAPS_2014 = Object.freeze([
  {
    id: 'collapsing-roof', ed: '2014', rule: 'r-traps-collapsing-roof', en: 'Collapsing Roof', fr: 'Plafond qui s’effondre', magic: false,
    trigger: L('A creature crosses the trip wire', 'Une créature franchit le fil tendu'), duration: L('Instantaneous', 'Instantanée'), resets: null, note: T14,
    fx: L('The unstable ceiling collapses on the area beneath it; rubble then makes it difficult terrain. Knocking over a beam (an action) also triggers it.',
      'Le plafond instable s’effondre sur la zone en dessous ; les gravats la rendent ensuite difficile. Renverser une poutre (une action) le déclenche aussi.'),
    checks: [
      SPOT(10, L('the trip wire', 'le fil tendu')),
      TOOLS(15, L('disable the trip wire (failure triggers it; edged tool: disadvantage)', 'désactiver le fil (un échec déclenche ; lame : désavantage)'), { fail: true }),
    ],
    onSave: 'half', conds: [],
    tiers: [{ lv: null, sev: null, save: { ab: 'dex', dc: 15 }, dmg: [D(22, '4d10', 'bludgeoning')] }],
  },
  {
    id: 'falling-net', ed: '2014', rule: 'r-traps-falling-net', en: 'Falling Net', fr: 'Filet tombant', magic: false,
    trigger: L('A creature crosses the trip wire', 'Une créature franchit le fil tendu'), duration: L('Until freed', 'Jusqu’à libération'), resets: null, note: T14,
    fx: L('A net covers a 10-foot square: creatures there are restrained. The net has AC 10 and 20 hit points.',
      'Un filet couvre un carré de 3 m : les créatures dessous sont entravées. Le filet a CA 10 et 20 points de vie.'),
    checks: [
      SPOT(10, L('the trip wire and net', 'le fil tendu et le filet')),
      TOOLS(15, L('break the trip wire (failure triggers it; edged tool: disadvantage)', 'casser le fil (un échec déclenche ; lame : désavantage)'), { fail: true }),
      C('escape', 'str', null, 10, 'action', L('free a creature within reach', 'libérer une créature à portée')),
    ],
    onSave: 'full', conds: [{ id: 'restrained', when: 'always' }, { id: 'prone', when: 'fail' }],
    tiers: [{ lv: null, sev: null, save: { ab: 'str', dc: 10 }, dmg: [] }],
  },
  {
    id: 'fire-breathing-statue', ed: '2014', rule: 'r-traps-fire-breathing-statue', en: 'Fire-Breathing Statue', fr: 'Statue soufflant le feu', magic: true,
    trigger: L('More than 20 pounds on the hidden pressure plate', 'Plus de 10 kg sur la plaque de pression cachée'), duration: L('Instantaneous', 'Instantanée'), resets: null, note: T14,
    fx: L('The statue releases a 30-foot cone of fire. Detect magic reveals an aura of evocation magic.',
      'La statue souffle un cône de feu de 9 m. Detect magic révèle une aura d’évocation.'),
    checks: [
      SPOT(15, L('the pressure plate and scorch marks', 'la plaque de pression et des traces de brûlure')),
      C('detect', 'int', 'arcana', 15, '', L('magic trap: Arcana, same DC', 'piège magique : Arcanes, même DD'), { magicRule: true }),
      SPIKE,
      N('disarm', L('dispel magic (DC 13) destroys the trap', 'dispel magic (DD 13) détruit le piège'), { spell: 'dispel magic', dc: 13 }),
    ],
    onSave: 'half', conds: [],
    tiers: [{ lv: null, sev: null, save: { ab: 'dex', dc: 13 }, dmg: [D(22, '4d10', 'fire')], area: L('30-foot cone', 'cône de 9 m') }],
  },
  {
    id: 'simple-pit', ed: '2014', rule: 'r-traps-pits', seg: 'Simple Pit', en: 'Simple Pit', fr: 'Fosse simple', magic: false,
    trigger: L('A creature steps on the cloth', 'Une créature marche sur la toile'), duration: L('Instantaneous', 'Instantanée'), resets: null, note: T14,
    fx: L('A camouflaged cloth hides the hole; falling damage depends on depth (usually 10 feet): 1d6 bludgeoning per 10 feet (Falling rule).',
      'Une toile camouflée cache le trou ; les dégâts de chute dépendent de la profondeur (souvent 3 m) : 1d6 contondants par 3 m (règle de chute).'),
    checks: [SPOT(10, L('the pit', 'la fosse'))],
    onSave: 'full', conds: [], fall: true,
    tiers: [{ lv: null, sev: null, save: null, dmg: [D(3, '1d6', 'bludgeoning')], depth: 10 }],
  },
  {
    id: 'hidden-pit', ed: '2014', rule: 'r-traps-pits', seg: 'Hidden Pit', en: 'Hidden Pit', fr: 'Fosse dissimulée', magic: false,
    trigger: L('A creature steps on the cover', 'Une créature marche sur le couvercle'), duration: L('Instantaneous', 'Instantanée'), resets: null, note: T14,
    fx: L('The cover swings open like a trapdoor; the pit is usually 10 or 20 feet deep: 1d6 bludgeoning per 10 feet (Falling rule).',
      'Le couvercle bascule comme une trappe ; la fosse fait souvent 3 ou 6 m : 1d6 contondants par 3 m (règle de chute).'),
    checks: [
      C('detect', 'wis', 'perception', 15, '', L('no foot traffic over the cover', 'aucune trace de passage sur le couvercle')),
      C('detect', 'int', 'investigation', 15, '', L('confirm the cover of a pit', 'confirmer le couvercle d’une fosse')),
      LID,
    ],
    onSave: 'full', conds: [], fall: true,
    tiers: [{ lv: null, sev: null, save: null, dmg: [D(3, '1d6', 'bludgeoning')], depth: 10 }],
  },
  {
    id: 'locking-pit', ed: '2014', rule: 'r-traps-pits', seg: 'Locking Pit', like: 'Hidden Pit', en: 'Locking Pit', fr: 'Fosse qui se referme', magic: false,
    trigger: L('A creature steps on the cover', 'Une créature marche sur le couvercle'), duration: L('Until opened', 'Jusqu’à ouverture'), resets: null, note: T14,
    fx: L('Like a hidden pit, but the spring-loaded cover snaps shut on the victim. Falling: 1d6 bludgeoning per 10 feet.',
      'Comme une fosse dissimulée, mais le couvercle à ressort se referme sur la victime. Chute : 1d6 contondants par 3 m.'),
    checks: [
      C('detect', 'wis', 'perception', 15, '', L('no foot traffic over the cover', 'aucune trace de passage sur le couvercle')),
      C('detect', 'int', 'investigation', 15, '', L('confirm the cover of a pit', 'confirmer le couvercle d’une fosse')),
      LID,
      C('escape', 'str', null, 20, '', L('pry the cover open', 'forcer le couvercle')),
      C('other', 'dex', null, 15, '', L('disable the spring from inside (thieves’ tools)', 'désactiver le ressort de l’intérieur (outils de voleur)'), { tools: true }),
    ],
    onSave: 'full', conds: [], fall: true,
    tiers: [{ lv: null, sev: null, save: null, dmg: [D(3, '1d6', 'bludgeoning')], depth: 10 }],
  },
  {
    id: 'spiked-pit', ed: '2014', rule: 'r-traps-pits', seg: 'Spiked Pit', like: 'Hidden Pit', en: 'Spiked Pit', fr: 'Fosse à pieux', magic: false,
    trigger: L('A creature steps on the cover', 'Une créature marche sur le couvercle'), duration: L('Instantaneous', 'Instantanée'), resets: null, note: T14,
    fx: L('A simple, hidden or locking pit with spikes at the bottom (detection here: hidden pit). Poisoned variant: DC 13 Constitution save, 22 (4d10) poison, half on a success.',
      'Une fosse simple, dissimulée ou qui se referme, avec des pieux au fond (détection ici : fosse dissimulée). Variante empoisonnée : sauvegarde de Constitution DD 13, 22 (4d10) poison, moitié si réussite.'),
    checks: [
      C('detect', 'wis', 'perception', 15, '', L('no foot traffic over the cover', 'aucune trace de passage sur le couvercle')),
      C('detect', 'int', 'investigation', 15, '', L('confirm the cover of a pit', 'confirmer le couvercle d’une fosse')),
      LID,
    ],
    onSave: 'full', conds: [], fall: true,
    tiers: [{ lv: null, sev: null, save: null, dmg: [D(3, '1d6', 'bludgeoning'), D(11, '2d10', 'piercing')], depth: 10 }],
  },
  {
    id: 'poison-darts', ed: '2014', rule: 'r-traps-poison-darts', en: 'Poison Darts', fr: 'Fléchettes empoisonnées', magic: false,
    trigger: L('More than 20 pounds on the hidden pressure plate', 'Plus de 10 kg sur la plaque de pression cachée'), duration: L('Instantaneous', 'Instantanée'), resets: null, note: T14,
    fx: L('Four darts each make a ranged attack (+8) against a random target within 10 feet of the plate; a hit deals 2 (1d4) piercing, then the Constitution save below.',
      'Quatre fléchettes attaquent chacune (+8) une cible au hasard à 3 m de la plaque ; un touché inflige 2 (1d4) perforants, puis la sauvegarde de Constitution ci-dessous.'),
    checks: [
      SPOT(15, L('tiny holes in the walls', 'petits trous dans les murs')),
      C('detect', 'int', 'investigation', 15, '', L('the pressure plate', 'la plaque de pression')),
      SPIKE,
      N('disarm', L('stuff the holes with cloth or wax', 'boucher les trous avec du tissu ou de la cire')),
    ],
    onSave: 'half', conds: [], atk: { bonus: 8, n: 4, dmg: [D(2, '1d4', 'piercing')] },
    tiers: [{ lv: null, sev: null, save: { ab: 'con', dc: 15 }, dmg: [D(11, '2d10', 'poison')] }],
  },
  {
    id: 'poison-needle', ed: '2014', rule: 'r-traps-poison-needle', en: 'Poison Needle', fr: 'Aiguille empoisonnée', magic: false,
    trigger: L('Opening the lock without the proper key, or failing to pick it', 'Ouvrir la serrure sans la bonne clé, ou rater le crochetage'), duration: L('Instantaneous', 'Instantanée'), resets: null, note: T14,
    fx: L('The needle extends 3 inches from the lock: damage in any case, the save only avoids the poisoned condition.',
      'L’aiguille sort de 7,5 cm de la serrure : les dégâts s’appliquent toujours, la sauvegarde évite seulement l’état empoisonné.'),
    checks: [
      C('detect', 'int', 'investigation', 20, '', L('alterations made to the lock', 'les modifications de la serrure')),
      TOOLS(15, L('remove the needle (a failed lock-picking triggers it)', 'retirer l’aiguille (un crochetage raté déclenche)')),
    ],
    onSave: 'full', conds: [{ id: 'poisoned', when: 'fail', dur: L('1 hour', '1 heure') }],
    tiers: [{ lv: null, sev: null, save: { ab: 'con', dc: 15 }, dmg: [D(1, '', 'piercing'), D(11, '2d10', 'poison')] }],
  },
  {
    id: 'rolling-sphere', ed: '2014', rule: 'r-traps-rolling-sphere', en: 'Rolling Sphere', fr: 'Sphère roulante', magic: false,
    trigger: L('20 or more pounds on the pressure plate', 'Au moins 10 kg sur la plaque de pression'), duration: L('Until the sphere stops', 'Jusqu’à ce que la sphère s’arrête'), resets: null, note: T14,
    fx: L('A 10-foot-diameter stone sphere rolls initiative (+8) and moves 60 feet in a straight line on its turn.',
      'Une sphère de pierre de 3 m de diamètre lance l’initiative (+8) et parcourt 18 m en ligne droite à son tour.'),
    checks: [
      C('detect', 'wis', 'perception', 15, '', L('the trapdoor and pressure plate', 'la trappe et la plaque de pression')),
      C('detect', 'int', 'investigation', 15, '', L('the pressure plate or trapdoor (searching)', 'la plaque ou la trappe (en fouillant)')),
      SPIKE,
      C('slow', 'str', null, 20, 'action', L('slow the sphere by 15 feet (within 5 feet)', 'ralentir la sphère de 4,50 m (à 1,50 m)')),
    ],
    onSave: 'none', conds: [{ id: 'prone', when: 'fail' }], init: 8,
    tiers: [{ lv: null, sev: null, save: { ab: 'dex', dc: 15 }, dmg: [D(55, '10d10', 'bludgeoning')] }],
  },
  {
    id: 'sphere-of-annihilation', ed: '2014', rule: 'r-traps-sphere-of-annihilation', en: 'Sphere of Annihilation', fr: 'Sphère d’annihilation', magic: true,
    trigger: L('Any matter that enters the stone mouth', 'Toute matière qui entre dans la bouche de pierre'), duration: L('Permanent', 'Permanente'), resets: null, note: T14,
    fx: L('Magical darkness fills a stone mouth: matter entering it is obliterated. Some versions compel creatures to approach (dispel magic DC 18 removes that enchantment).',
      'Des ténèbres magiques emplissent une bouche de pierre : la matière qui y entre est anéantie. Certaines versions attirent les créatures (dispel magic DD 18 retire cet enchantement).'),
    checks: [
      C('detect', 'int', 'arcana', 20, '', L('a sphere of annihilation in the mouth', 'une sphère d’annihilation dans la bouche')),
      N('disarm', L('dispel magic (DC 18) removes the compelling enchantment', 'dispel magic (DD 18) retire l’enchantement d’attirance'), { spell: 'dispel magic', dc: 18 }),
    ],
    onSave: 'full', conds: [],
    tiers: [{ lv: null, sev: null, save: null, dmg: [] }],
  },
].map(deepFreeze));

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}

/** Table de l'édition ('2014' | '2024'). */
export const trapsOf = (edition) => (edition === '2014' ? TRAPS_2014 : TRAPS_2024);
/** Piège du SRD d'une édition par identifiant, ou null. */
export const srdTrap = (edition, id) => trapsOf(edition).find((t) => t.id === id) || null;

/**
 * Passage du texte du SRD (champ d de la fiche de règles) propre à un piège : 2024, de son titre « **Name** » au titre
 * du piège suivant ; 2014, la fiche entière, ou le paragraphe « **_Name_** » des fosses. '' si introuvable.
 */
export function trapText(d, trap) {
  const txt = String(d || '');
  if (!trap || !txt) return '';
  if (trap.ed === '2024') {
    const start = txt.indexOf(`**${trap.en}** `);
    if (start < 0) return '';
    let end = txt.length;
    for (const o of TRAPS_2024) {
      if (o.id === trap.id) continue;
      const i = txt.indexOf(`**${o.en}** `, start + 1);
      if (i > start && i < end) end = i;
    }
    return txt.slice(start, end).trim();
  }
  if (trap.seg) {
    const start = txt.indexOf(`**_${trap.seg}_**`);
    if (start < 0) return '';
    const next = txt.indexOf('**_', start + 4);
    return txt.slice(start, next < 0 ? txt.length : next).trim();
  }
  return txt.trim();
}

// ------------------------------------------------------------ tranches, dégâts
/** Niveau de groupe (moyenne arrondie des niveaux, 1 à 20) ; 1 sans personnage. */
export function partyLevel(levels) {
  const l = (levels || []).map(Number).filter((n) => Number.isFinite(n) && n > 0);
  if (!l.length) return 1;
  return Math.max(1, Math.min(20, Math.round(l.reduce((a, b) => a + b, 0) / l.length)));
}
/** Index de la tranche d'un niveau (la dernière tranche sous ce niveau, ou la première au-dessus) ; 0 sans tranche. */
export function tierIndex(trap, level) {
  const tiers = trap?.tiers || [];
  if (tiers.length <= 1) return 0;
  const n = Number(level) || 1;
  const at = tiers.findIndex((t) => t.lv && n >= t.lv[0] && n <= t.lv[1]);
  if (at >= 0) return at;
  if (tiers[0].lv && n < tiers[0].lv[0]) return 0;
  return tiers.length - 1;
}
/** Tranche bornée (index invalide : tranche 0). */
export const tierOf = (trap, i) => { const t = trap?.tiers || []; return t[Number.isInteger(i) && i >= 0 && i < t.length ? i : 0] || null; };
/** DD d'un test pour une tranche (l'échappée du filet monte avec la tranche). */
export const checkDc = (trap, c, i) => (c?.tier && tierOf(trap, i)?.[c.tier] != null ? tierOf(trap, i)[c.tier] : c?.dc ?? null);
/** Test demandé au joueur pour un test de piège : { type: skill|ability, id } (null : pas de jet). */
export const checkRequest = (c) => (!c || c.none || !c.ab ? null : c.skill ? { type: 'skill', id: c.skill } : { type: 'ability', id: c.ab });
/** Expression de dés d'une ligne de dégâts (1d6+2d8 ; un dégât fixe : son nombre). `darts` : nombre de fléchettes. */
export function damageExpr(dmg, { darts = 1 } = {}) {
  const parts = (dmg || []).map((x) => {
    const m = /^(\d+)d(\d+)$/.exec(String(x.dice || ''));
    if (m) return `${Number(m[1]) * Math.max(1, darts)}d${m[2]}`;
    return String((Number(x.avg) || 0) * Math.max(1, darts));
  }).filter((s) => s && s !== '0');
  return parts.join('+');
}
/** Type de dégâts principal (moyenne la plus haute) ; '' sans dégâts. */
export function mainType(dmg) {
  let best = null;
  for (const x of dmg || []) if (!best || (Number(x.avg) || 0) > (Number(best.avg) || 0)) best = x;
  return best?.type || '';
}
/** Le piège se déclenche-t-il encore après un déclenchement ? (réarmement au tour suivant) */
export const resetsAfter = (trap, fired) => (trap?.resets === 'turn' ? true : trap?.resets === 'turn3' ? fired < 3 : false);

/**
 * Proposition de déclenchement pour une tranche : sauvegarde (ab, dc), expression de dégâts, type principal, ce que
 * fait une réussite (half → moitié, none → rien, full → la sauvegarde n'enlève pas les dégâts) et états.
 * `darts` : fléchettes tirées (Poisoned Darts : 1d3, lancé par l'appelant).
 */
export function triggerPlan(trap, i, { darts = 1 } = {}) {
  const t = tierOf(trap, i);
  if (!t) return null;
  const onSave = t.save ? trap.onSave || 'half' : 'full';
  return {
    ab: t.save?.ab || '', dc: t.save?.dc ?? null, expr: damageExpr(t.dmg, { darts: trap.per ? darts : 1 }), type: mainType(t.dmg),
    onSave, half: onSave === 'half', conds: trap.conds || [], parts: t.dmg.length,
  };
}

// ------------------------------------------------------------ pièges maison (entrée « trap »)
const s = (v, max) => (v === undefined || v === null ? '' : String(v).replace(/\r\n/g, '\n').trim().slice(0, max));
const intIn = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) && Number.isInteger(n) && n >= lo && n <= hi ? n : null; };
const bilingual = (v, max) => {
  if (v && typeof v === 'object') return { en: s(v.en, max), fr: s(v.fr, max) };
  const t = s(v, max);
  return { en: t, fr: t };
};
class TrapError extends Error {}
const fail = (m) => { throw new TrapError(m); };
const DICE = /^(\d{1,2}d\d{1,3})(\+\d{1,2}d\d{1,3})*$|^\d{1,3}$/;

function cleanDmg(list, where) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) fail(`${where} : liste de dégâts attendue.`);
  if (list.length > TRAP_LIMITS.dmg) fail(`${where} : ${TRAP_LIMITS.dmg} lignes de dégâts au plus.`);
  return list.map((x) => {
    const dice = s(x?.dice, TRAP_LIMITS.dice).replace(/\s+/g, '').toLowerCase();
    if (!dice || !DICE.test(dice)) fail('Dégâts du piège : dés au format 2d10 (ou un nombre).');
    const type = s(x?.type, 20);
    if (!DMG_IDS.includes(type)) fail('Dégâts du piège : type de dégâts inconnu.');
    const avg = /^\d+$/.test(dice) ? Number(dice) : dice.split('+').reduce((a, p) => { const [n, f] = p.split('d').map(Number); return a + Math.floor(n * (f + 1) / 2); }, 0);
    return { avg, dice: /^\d+$/.test(dice) ? '' : dice, type };
  });
}
function cleanCheck(c) {
  const k = CHECK_KINDS.includes(c?.k) ? c.k : 'other';
  const what = bilingual(c?.what, TRAP_LIMITS.what);
  if (c?.none || (!c?.ab && !c?.skill)) return { k, ab: null, skill: null, dc: null, act: '', what, none: true };
  const skill = c.skill ? (SKILL_IDS.includes(c.skill) ? c.skill : fail('Test du piège : compétence inconnue.')) : null;
  const ab = skill ? (SKILLS.find((x) => x.id === skill).ab || c.ab) : c.ab;
  if (!ABILITY_IDS.includes(ab)) fail('Test du piège : caractéristique inconnue.');
  const dc = intIn(c.dc, TRAP_LIMITS.dcMin, TRAP_LIMITS.dcMax);
  if (dc === null) fail(`Test du piège : DD entre ${TRAP_LIMITS.dcMin} et ${TRAP_LIMITS.dcMax}.`);
  const out = { k, ab, skill, dc, act: CHECK_ACTS.includes(c.act) ? c.act : '', what };
  if (c.tools) out.tools = true;
  if (c.fail) out.fail = true;
  return out;
}
function cleanTier(t, i) {
  const where = `Tranche ${i + 1}`;
  let lv = null;
  if (Array.isArray(t?.lv)) {
    const a = intIn(t.lv[0], 1, TRAP_LIMITS.level); const b = intIn(t.lv[1], 1, TRAP_LIMITS.level);
    if (a === null || b === null || a > b) fail(`${where} : niveaux de 1 à 20 (du plus petit au plus grand).`);
    lv = [a, b];
  }
  let save = null;
  if (t?.save && t.save.ab) {
    if (!ABILITY_IDS.includes(t.save.ab)) fail('Sauvegarde du piège : caractéristique inconnue.');
    const dc = intIn(t.save.dc, TRAP_LIMITS.dcMin, TRAP_LIMITS.dcMax);
    if (dc === null) fail(`Sauvegarde du piège : DD entre ${TRAP_LIMITS.dcMin} et ${TRAP_LIMITS.dcMax}.`);
    save = { ab: t.save.ab, dc };
  }
  const out = { lv, sev: SEVERITIES.includes(t?.sev) ? t.sev : null, save, dmg: cleanDmg(t?.dmg, where) };
  const area = t?.area ? bilingual(t.area, TRAP_LIMITS.what) : null;
  if (area && (area.en || area.fr)) out.area = area;
  const depth = intIn(t?.depth, 1, TRAP_LIMITS.feet);
  if (depth !== null) out.depth = depth;
  return out;
}
/**
 * Piège maison validé et borné, à la forme des tables du SRD (champs inconnus retirés). Le nom est obligatoire ; le
 * reste a des valeurs par défaut. Lève une erreur au message français (traduite par server/lib/i18n.js).
 */
export function normalizeTrap(input) {
  const d = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const name = s(d.name ?? d.fr ?? d.en, TRAP_LIMITS.name);
  if (!name) fail('Piège maison : nom obligatoire.');
  const checks = Array.isArray(d.checks) ? d.checks : [];
  if (checks.length > TRAP_LIMITS.checks) fail(`Piège maison : ${TRAP_LIMITS.checks} tests au plus.`);
  const tiers = Array.isArray(d.tiers) && d.tiers.length ? d.tiers : [{}];
  if (tiers.length > TRAP_LIMITS.tiers) fail(`Piège maison : ${TRAP_LIMITS.tiers} tranches au plus.`);
  const conds = Array.isArray(d.conds) ? d.conds : [];
  if (conds.length > TRAP_LIMITS.conds) fail(`Piège maison : ${TRAP_LIMITS.conds} états au plus.`);
  return {
    name,
    magic: !!d.magic,
    trigger: bilingual(d.trigger, TRAP_LIMITS.text),
    duration: bilingual(d.duration, TRAP_LIMITS.text),
    resets: ['turn', 'turn3'].includes(d.resets) ? d.resets : null,
    fx: bilingual(d.fx, TRAP_LIMITS.fx),
    checks: checks.map(cleanCheck),
    onSave: ON_SAVE.includes(d.onSave) ? d.onSave : 'half',
    conds: conds.filter((c) => COND_IDS.includes(c?.id)).map((c) => ({ id: c.id, when: c.when === 'always' ? 'always' : 'fail' })),
    tiers: tiers.map(cleanTier),
  };
}
export const isTrapError = (e) => e instanceof TrapError;
/** Piège maison (données d'entrée normalisées) à la forme d'un piège du SRD : id « hb:<entrée> », nom des deux langues. */
export const homebrewTrap = (entryId, data) => ({ ...data, id: `hb:${entryId}`, ed: 'hb', hb: true, en: data.name, fr: data.name });

// ------------------------------------------------------------ pièges posés (map.data.dungeon.traps)
const ID = /^[A-Za-z0-9_-]{1,40}$/;
/** Référence d'un piège posé : « srd:<id> » ou « hb:<id d'entrée> ». */
export const validRef = (ref) => /^(srd|hb):[A-Za-z0-9_-]{1,40}$/.test(String(ref || ''));
/** Ligne de journal d'un piège posé (bornée). */
function cleanLog(l) {
  if (!l || typeof l !== 'object') return null;
  const k = ['search', 'disarm', 'trigger', 'found', 'disarmed', 'armed', 'note'].includes(l.k) ? l.k : null;
  if (!k) return null;
  const out = { k, at: s(l.at, 40) };
  if (l.req && ID.test(String(l.req))) out.req = String(l.req);
  if (l.combat && ID.test(String(l.combat))) out.combat = String(l.combat);
  if (Number.isFinite(Number(l.total))) out.total = Math.max(0, Math.trunc(Number(l.total)));
  if (l.detail) out.detail = s(l.detail, 120);
  if (l.dc != null && intIn(l.dc, 1, 40) !== null) out.dc = Number(l.dc);
  if (l.ab && ABILITY_IDS.includes(l.ab)) out.ab = l.ab;
  if (l.type && DMG_IDS.includes(l.type)) out.type = l.type;
  if (ON_SAVE.includes(l.onSave)) out.onSave = l.onSave;
  if (Array.isArray(l.chars)) out.chars = l.chars.filter((x) => ID.test(String(x))).slice(0, 20).map(String);
  if (Number.isFinite(Number(l.n))) out.n = Math.max(0, Math.min(99, Math.trunc(Number(l.n))));
  return out;
}
/** Piège posé, borné (null si la référence est invalide). */
export function normalizePlaced(p) {
  if (!p || typeof p !== 'object' || !ID.test(String(p.id || '')) || !validRef(p.ref)) return null;
  const out = { id: String(p.id), ref: String(p.ref), tier: intIn(p.tier, 0, TRAP_LIMITS.tiers - 1) ?? 0, st: TRAP_STATES.includes(p.st) ? p.st : 'armed' };
  if (p.room && ID.test(String(p.room))) out.room = String(p.room); // identifiant de salle (shared/rooms.js)
  if (p.tok && ID.test(String(p.tok))) out.tok = String(p.tok);
  if (Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 0 && p.y >= 0 && p.x < 400 && p.y < 400) { out.x = p.x; out.y = p.y; }
  const name = s(p.name, TRAP_LIMITS.name); if (name) out.name = name;
  const note = s(p.note, TRAP_LIMITS.note); if (note) out.note = note;
  const fired = intIn(p.fired, 0, 999); if (fired) out.fired = fired;
  const log = Array.isArray(p.log) ? p.log.map(cleanLog).filter(Boolean).slice(-TRAP_LIMITS.log) : [];
  if (log.length) out.log = log;
  return out;
}

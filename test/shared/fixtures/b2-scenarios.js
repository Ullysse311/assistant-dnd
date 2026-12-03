/* Scénarios bilingues des actions des modules sorts et progression (chantier B2), repris par i18n-en.test.js :
   [action, fabrique de fiche, arguments]. Fiches SRD de sorts minimales (champs de srd-sorts.json). */
import * as R from '../../../shared/rules/index.js';

export const SPELLS = {
  bless: { id: 'bless', n: 'Bless', fr: 'Bénédiction', lvl: 1, sch: 'Enchantment', conc: true, rit: false, cls: ['Cleric', 'Paladin'] },
  'magic-missile': { id: 'magic-missile', n: 'Magic Missile', fr: 'Projectile magique', lvl: 1, sch: 'Evocation', conc: false, rit: false, cls: ['Sorcerer', 'Wizard'] },
  'detect-magic': { id: 'detect-magic', n: 'Detect Magic', fr: 'Détection de la magie', lvl: 1, sch: 'Divination', conc: true, rit: true, cls: ['Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger', 'Sorcerer', 'Wizard'] },
  'fire-bolt': { id: 'fire-bolt', n: 'Fire Bolt', fr: 'Trait de feu', lvl: 0, sch: 'Evocation', conc: false, rit: false, cls: ['Sorcerer', 'Wizard'] },
  hex: { id: 'hex', n: 'Hex', fr: 'Maléfice', lvl: 1, sch: 'Enchantment', conc: true, rit: false, cls: ['Warlock'] },
  'divine-smite': { id: 'divine-smite', n: 'Divine Smite', fr: 'Châtiment divin', lvl: 1, sch: 'Evocation', conc: false, rit: false, cls: ['Paladin'] },
  aid: { id: 'aid', n: 'Aid', fr: 'Aide', lvl: 2, sch: 'Abjuration', conc: false, rit: false, cls: ['Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger'] },
  'cure-wounds': { id: 'cure-wounds', n: 'Cure Wounds', fr: 'Soins', lvl: 1, sch: 'Abjuration', conc: false, rit: false, cls: ['Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger'] },
  'lesser-restoration': { id: 'lesser-restoration', n: 'Lesser Restoration', fr: 'Restauration partielle', lvl: 2, sch: 'Abjuration', conc: false, rit: false, cls: ['Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger'] },
};
const NOW = '2026-12-02T20:00:00.000Z';
const after = (sheet, ...steps) => steps.reduce((s, [a, args]) => R.apply(s, a, args, { now: NOW, rng: () => 3 }).sheet, sheet);
export const wizard = (lvl = 3) => after(R.newSheet({ name: 'Brin', species: 'elf', classes: [{ id: 'wizard', level: lvl }], abilities: { int: 16, con: 14 } }),
  ['spellAdd', { spell: SPELLS['magic-missile'], classId: 'wizard', prepared: true }], ['spellAdd', { spell: SPELLS['detect-magic'], classId: 'wizard' }],
  ['spellAdd', { spell: SPELLS['fire-bolt'], classId: 'wizard' }]);
export const cleric = (lvl = 3) => after(R.newSheet({ name: 'Ysolde', classes: [{ id: 'cleric', level: lvl, subclass: 'life-domain' }], abilities: { wis: 16, con: 14 } }),
  ['spellAdd', { spell: SPELLS.bless, classId: 'cleric', prepared: true }]);

export const B2_SCENARIOS = [
  ['cast', () => wizard(), { id: 'magic-missile', level: 2 }],
  ['cast', () => wizard(), { id: 'detect-magic', ritual: true }],
  ['cast', () => wizard(), { id: 'fire-bolt' }],
  ['cast', () => after(cleric(), ['concentration', { spell: 'Shield of Faith' }]), { id: 'bless' }],
  ['cast', () => after(R.newSheet({ name: 'Wyl', classes: [{ id: 'warlock', level: 5 }], abilities: { cha: 16 } }), ['spellAdd', { spell: SPELLS.hex, classId: 'warlock', prepared: true }]), { id: 'hex' }],
  ['cast', () => after(R.newSheet({ name: 'Pal', classes: [{ id: 'paladin', level: 2 }], abilities: { cha: 16 } }), ['spellAdd', { spell: SPELLS['divine-smite'], classId: 'paladin' }]), { id: 'divine-smite', free: true }],
  ['cast', () => cleric(), { spell: SPELLS.aid }],
  ['spellAdd', () => wizard(), { spell: SPELLS['detect-magic'], classId: 'wizard', prepared: true, replace: 'detect-magic' }],
  ['spellAdd', () => wizard(1), { spell: { ...SPELLS['magic-missile'], id: 'mm2', n: 'Magic Missile Two' }, classId: 'wizard', prepared: true }],
  ['spellRemove', () => after(wizard(), ['cast', { id: 'detect-magic', ritual: true }]), { id: 'detect-magic' }],
  ['spellPrepare', () => wizard(), { id: 'detect-magic' }],
  ['spellPrepare', () => wizard(), { id: 'magic-missile', on: false }],
  ['spellSync', () => cleric(), { spells: Object.values(SPELLS) }],
  ['advance', () => cleric(3), { hp: 'fixed', feat: 'ability-score-improvement', asi: { wis: 2 }, spells: { add: [{ spell: SPELLS['cure-wounds'], prepared: true }] } }],
  ['advance', () => R.newSheet({ name: 'Gor', species: 'dwarf', classes: [{ id: 'fighter', level: 3 }], abilities: { con: 15, str: 16 }, skills: { athletics: 1 } }),
    { hp: 'fixed', feat: 'ability-score-improvement', asi: { con: 1, str: 1 } }],
  ['advance', () => R.newSheet({ name: 'Ro', classes: [{ id: 'rogue', level: 5 }], abilities: { dex: 16 }, skills: { stealth: 1, perception: 1 } }), { hp: 'fixed', expertise: ['stealth', 'perception'] }],
  ['featTake', () => R.newSheet({ name: 'Gor', classes: [{ id: 'fighter', level: 4 }], abilities: { str: 15 } }), { feat: 'grappler', asi: { str: 1 } }],
];

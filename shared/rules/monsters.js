/* Initiative des créatures du SRD 5.2.1 (« Initiative +X (score) » de chaque bloc, p. 258 à 364).
   SRD 5.2.1 p. 254 (« Initiative ») : « Use the modifier when you roll to determine a monster's Initiative. A monster's
   Initiative modifier is typically equal to its Dexterity modifier, but some monsters have additional modifiers, such as
   Proficiency Bonus » : 106 des créatures du SRD ont un modificateur différent de leur Dextérité (audit A2).
   Table extraite du PDF du SRD (pdftotext) ; clé = identifiant de web/data/srd-monstres.json (nom en minuscules, tirets).
   Module pur, sans dépendance. */

/** id → [modificateur d'initiative, score d'initiative] tels qu'imprimés dans le SRD 5.2.1. */
export const MONSTER_INITIATIVE = Object.freeze({
  'aboleth': [7, 17], 'adult-black-dragon': [12, 22], 'adult-blue-dragon': [10, 20], 'adult-brass-dragon': [10, 20],
  'adult-bronze-dragon': [10, 20], 'adult-copper-dragon': [11, 21], 'adult-gold-dragon': [14, 24],
  'adult-green-dragon': [11, 21], 'adult-red-dragon': [12, 22], 'adult-silver-dragon': [10, 20],
  'adult-white-dragon': [10, 20], 'air-elemental': [5, 15], 'allosaurus': [1, 11], 'ancient-black-dragon': [16, 26],
  'ancient-blue-dragon': [14, 24], 'ancient-brass-dragon': [12, 22], 'ancient-bronze-dragon': [14, 24],
  'ancient-copper-dragon': [15, 25], 'ancient-gold-dragon': [16, 26], 'ancient-green-dragon': [15, 25],
  'ancient-red-dragon': [14, 24], 'ancient-silver-dragon': [14, 24], 'ancient-white-dragon': [12, 22],
  'animated-armor': [2, 12], 'animated-flying-sword': [4, 14], 'animated-rug-of-smothering': [4, 14],
  'ankheg': [0, 10], 'ankylosaurus': [0, 10], 'ape': [2, 12], 'archelon': [3, 13], 'archmage': [7, 17],
  'assassin': [10, 20], 'avatar-of-death': [3, 13], 'awakened-shrub': [-1, 9], 'awakened-tree': [-2, 8],
  'axe-beak': [1, 11], 'azer-sentinel': [1, 11], 'baboon': [2, 12], 'badger': [0, 10], 'balor': [14, 24],
  'bandit': [1, 11], 'bandit-captain': [3, 13], 'barbed-devil': [3, 13], 'basilisk': [-1, 9], 'bat': [2, 12],
  'bearded-devil': [2, 12], 'behir': [3, 13], 'berserker': [1, 11], 'black-bear': [1, 11],
  'black-dragon-wyrmling': [4, 14], 'black-pudding': [-3, 7], 'blink-dog': [3, 13], 'blood-hawk': [2, 12],
  'blue-dragon-wyrmling': [2, 12], 'boar': [0, 10], 'bone-devil': [7, 17], 'brass-dragon-wyrmling': [2, 12],
  'bronze-dragon-wyrmling': [2, 12], 'brown-bear': [1, 11], 'bugbear-stalker': [2, 12], 'bugbear-warrior': [2, 12],
  'bulette': [0, 10], 'camel': [-1, 9], 'cat': [2, 12], 'centaur-trooper': [2, 12], 'chain-devil': [5, 15],
  'chimera': [0, 10], 'chuul': [0, 10], 'clay-golem': [3, 13], 'cloaker': [5, 15], 'cloud-giant': [4, 14],
  'cockatrice': [1, 11], 'commoner': [0, 10], 'constrictor-snake': [2, 12], 'copper-dragon-wyrmling': [3, 13],
  'couatl': [5, 15], 'crab': [0, 10], 'crocodile': [0, 10], 'cultist': [1, 11], 'cultist-fanatic': [2, 12],
  'darkmantle': [3, 13], 'death-dog': [2, 12], 'deer': [3, 13], 'deva': [4, 14], 'dire-wolf': [2, 12],
  'djinni': [2, 12], 'doppelganger': [4, 14], 'draft-horse': [0, 10], 'dragon-turtle': [6, 16], 'dretch': [0, 10],
  'drider': [4, 14], 'druid': [1, 11], 'dryad': [1, 11], 'dust-mephit': [2, 12], 'eagle': [2, 12],
  'earth-elemental': [-1, 9], 'efreeti': [1, 11], 'elephant': [-1, 9], 'elk': [0, 10], 'erinyes': [7, 17],
  'ettercap': [2, 12], 'ettin': [-1, 9], 'fire-elemental': [3, 13], 'fire-giant': [3, 13], 'flesh-golem': [-1, 9],
  'flying-snake': [2, 12], 'frog': [1, 11], 'frost-giant': [2, 12], 'gargoyle': [2, 12], 'gelatinous-cube': [-4, 6],
  'ghast': [3, 13], 'ghost': [1, 11], 'ghoul': [2, 12], 'giant-ape': [5, 15], 'giant-badger': [0, 10],
  'giant-bat': [3, 13], 'giant-boar': [0, 10], 'giant-centipede': [2, 12], 'giant-constrictor-snake': [2, 12],
  'giant-crab': [1, 11], 'giant-crocodile': [-1, 9], 'giant-eagle': [3, 13], 'giant-elk': [6, 16],
  'giant-fire-beetle': [0, 10], 'giant-fly': [1, 11], 'giant-frog': [1, 11], 'giant-goat': [1, 11],
  'giant-hyena': [2, 12], 'giant-lizard': [1, 11], 'giant-octopus': [1, 11], 'giant-owl': [2, 12],
  'giant-rat': [3, 13], 'giant-scorpion': [1, 11], 'giant-seahorse': [1, 11], 'giant-shark': [3, 13],
  'giant-spider': [3, 13], 'giant-toad': [1, 11], 'giant-venomous-snake': [4, 14], 'giant-vulture': [0, 10],
  'giant-wasp': [2, 12], 'giant-weasel': [3, 13], 'giant-wolf-spider': [3, 13], 'gibbering-mouther': [-1, 9],
  'glabrezu': [6, 16], 'gladiator': [5, 15], 'gnoll-warrior': [1, 11], 'goat': [0, 10], 'goblin-boss': [2, 12],
  'goblin-minion': [2, 12], 'goblin-warrior': [2, 12], 'gold-dragon-wyrmling': [4, 14], 'gorgon': [0, 10],
  'gray-ooze': [-2, 13], 'green-dragon-wyrmling': [3, 13], 'green-hag': [1, 11], 'grick': [2, 12], 'griffon': [2, 12],
  'grimlock': [1, 11], 'guard': [1, 11], 'guard-captain': [4, 14], 'guardian-naga': [4, 14], 'half-dragon': [5, 15],
  'harpy': [1, 11], 'hawk': [3, 13], 'hell-hound': [1, 11], 'hezrou': [6, 16], 'hill-giant': [2, 12],
  'hippogriff': [1, 11], 'hippopotamus': [-2, 8], 'hobgoblin-captain': [4, 14], 'hobgoblin-warrior': [3, 13],
  'homunculus': [2, 12], 'horned-devil': [7, 17], 'hunter-shark': [2, 12], 'hydra': [4, 14], 'hyena': [1, 11],
  'ice-devil': [7, 17], 'ice-mephit': [1, 11], 'imp': [3, 13], 'incubus': [3, 13], 'invisible-stalker': [7, 22],
  'iron-golem': [9, 19], 'jackal': [2, 12], 'killer-whale': [2, 12], 'knight': [0, 10], 'kobold-warrior': [2, 12],
  'kraken': [14, 24], 'lamia': [1, 11], 'lemure': [-3, 7], 'lich': [17, 27], 'lion': [2, 12], 'lizard': [0, 10],
  'mage': [2, 12], 'magma-mephit': [1, 11], 'magmin': [2, 12], 'mammoth': [2, 12], 'manticore': [3, 13],
  'marilith': [10, 20], 'mastiff': [2, 12], 'medusa': [6, 16], 'merfolk-skirmisher': [1, 11], 'merrow': [2, 12],
  'mimic': [3, 13], 'minotaur-of-baphomet': [0, 10], 'minotaur-skeleton': [0, 10], 'mule': [0, 10], 'mummy': [-1, 9],
  'mummy-lord': [10, 20], 'nalfeshnee': [5, 15], 'night-hag': [5, 15], 'nightmare': [2, 12], 'noble': [1, 11],
  'ochre-jelly': [-2, 8], 'octopus': [2, 12], 'ogre': [-1, 9], 'ogre-zombie': [-2, 8], 'oni': [0, 10],
  'otyugh': [0, 10], 'owl': [1, 11], 'owlbear': [1, 11], 'panther': [3, 13], 'pegasus': [2, 12],
  'phase-spider': [3, 13], 'piranha': [3, 13], 'pirate': [5, 15], 'pirate-captain': [7, 17], 'pit-fiend': [14, 24],
  'planetar': [10, 20], 'plesiosaurus': [2, 12], 'polar-bear': [2, 12], 'pony': [0, 10], 'priest': [0, 10],
  'priest-acolyte': [0, 10], 'pseudodragon': [2, 12], 'pteranodon': [2, 12], 'purple-worm': [3, 13], 'quasit': [3, 13],
  'rakshasa': [8, 18], 'rat': [0, 10], 'raven': [2, 12], 'red-dragon-wyrmling': [2, 12], 'reef-shark': [2, 12],
  'remorhaz': [5, 15], 'rhinoceros': [-1, 9], 'riding-horse': [1, 11], 'roc': [8, 18], 'roper': [5, 15],
  'rust-monster': [1, 11], 'saber-toothed-tiger': [3, 13], 'sahuagin-warrior': [0, 10], 'salamander': [2, 12],
  'satyr': [3, 13], 'scorpion': [0, 10], 'scout': [2, 12], 'sea-hag': [1, 11], 'seahorse': [1, 11], 'shadow': [2, 12],
  'shambling-mound': [-1, 9], 'shield-guardian': [-1, 9], 'shrieker-fungus': [-5, 5],
  'silver-dragon-wyrmling': [2, 12], 'skeleton': [3, 13], 'solar': [20, 30], 'specter': [2, 12],
  'sphinx-of-lore': [10, 20], 'sphinx-of-valor': [12, 22], 'sphinx-of-wonder': [3, 13], 'spider': [2, 12],
  'spirit-naga': [3, 13], 'sprite': [4, 14], 'spy': [4, 14], 'steam-mephit': [0, 10], 'stirge': [3, 13],
  'stone-giant': [5, 15], 'stone-golem': [3, 13], 'storm-giant': [7, 17], 'succubus': [3, 13],
  'swarm-of-bats': [2, 12], 'swarm-of-crawling-claws': [2, 12], 'swarm-of-insects': [1, 11],
  'swarm-of-piranhas': [3, 13], 'swarm-of-rats': [0, 10], 'swarm-of-ravens': [2, 12],
  'swarm-of-venomous-snakes': [4, 14], 'tarrasque': [18, 28], 'tiger': [3, 13], 'tough': [1, 11],
  'tough-boss': [2, 12], 'treant': [3, 13], 'triceratops': [-1, 9], 'troll': [1, 11], 'troll-limb': [1, 11],
  'tyrannosaurus-rex': [3, 13], 'unicorn': [8, 18], 'vampire': [14, 24], 'vampire-familiar': [5, 15],
  'vampire-spawn': [3, 13], 'venomous-snake': [2, 12], 'violet-fungus': [-5, 5], 'vrock': [2, 12], 'vulture': [0, 10],
  'warhorse': [1, 11], 'warhorse-skeleton': [1, 11], 'warrior-infantry': [0, 10], 'warrior-veteran': [3, 13],
  'water-elemental': [2, 12], 'weasel': [3, 13], 'werebear': [3, 13], 'wereboar': [2, 12], 'wererat': [3, 13],
  'weretiger': [2, 12], 'werewolf': [4, 14], 'white-dragon-wyrmling': [2, 12], 'wight': [4, 14],
  'will-o-wisp': [9, 19], 'winter-wolf': [1, 11], 'wolf': [2, 12], 'worg': [1, 11], 'wraith': [3, 13],
  'wyvern': [0, 10], 'xorn': [0, 10], 'young-black-dragon': [5, 15], 'young-blue-dragon': [4, 14],
  'young-brass-dragon': [3, 13], 'young-bronze-dragon': [3, 13], 'young-copper-dragon': [4, 14],
  'young-gold-dragon': [6, 16], 'young-green-dragon': [4, 14], 'young-red-dragon': [4, 14],
  'young-silver-dragon': [4, 14], 'young-white-dragon': [3, 13], 'zombie': [-2, 8],
});

// SRD 5.2.1 : un seul bloc pour le Vampire et chaque lycanthrope (p. 335-339) ; les données de l'appli les découpent par forme.
const VARIANTS = new Set(['vampire', 'werebear', 'wereboar', 'wererat', 'weretiger', 'werewolf']);
const modOf = (score) => Math.floor(((Number(score) || 10) - 10) / 2);
/** Entrée de la table pour un identifiant (les formes « vampire-bat », « werewolf-hybrid »… prennent le bloc unique du SRD). */
function lookup(id) {
  const k = String(id || '').toLowerCase();
  if (!k) return null;
  if (MONSTER_INITIATIVE[k]) return MONSTER_INITIATIVE[k];
  const head = k.split('-')[0];
  return VARIANTS.has(head) ? MONSTER_INITIATIVE[head] : null;
}
/**
 * Initiative d'une fiche de monstre ({ id, init?, initScore?, ab: [For, Dex, …] }) : { mod, score, source }.
 * Ordre : champ `init` de la fiche s'il existe (données SRD enrichies), table du SRD, sinon modificateur de Dextérité.
 */
export function monsterInitiative(rec) {
  if (rec && rec.init !== undefined && rec.init !== null && rec.init !== '' && Number.isFinite(Number(rec.init))) {
    const mod = Math.trunc(Number(rec.init));
    return { mod, score: Number.isFinite(Number(rec.initScore)) ? Number(rec.initScore) : 10 + mod, source: 'data' };
  }
  const t = lookup(rec?.id);
  if (t) return { mod: t[0], score: t[1], source: 'srd' };
  const dex = Array.isArray(rec?.ab) ? Number(rec.ab[1]) : Number(rec?.dex);
  const mod = modOf(Number.isFinite(dex) ? dex : 10);
  return { mod, score: 10 + mod, source: 'dex' };
}
/** Modificateur d'initiative d'un monstre (voir monsterInitiative). */
export const monsterInitMod = (rec) => monsterInitiative(rec).mod;

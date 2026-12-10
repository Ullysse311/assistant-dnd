/* Visuels des fiches de règles (4.0, lot B, chantier visuels) : logique pure partagée par le serveur
   (services/visuels.js : carte des icônes, droits de lecture d'un visuel) et le client (vignettes, recadrage).
   Aucun DOM, aucun accès à Node.

   - Base d'icônes : chaque fiche de règles a une icône par défaut, tirée de game-icons.net (CC BY 3.0, auteur cité) :
     d'abord une icône précise d'après le nom anglais de la fiche (« Owlbear », « Fireball », « Longsword »…), sinon
     par type de monstre, catégorie d'objet, école de sort (ou type de dégâts), puis par genre de fiche. Les fichiers
     sont copiés dans web/icones/<nom>.svg par scripts/icones.mjs (seulement les icônes citées ici) avec leur auteur
     dans web/icones/credits.json.
   - Aucune illustration de l'éditeur, aucune image distante : un visuel est une icône ou un fichier de la campagne. */

import { ICONES_PLAN } from './plan.js';

/** Auteurs des icônes game-icons.net utilisées (dossier du dépôt game-icons → nom affiché). Licence : CC BY 3.0. */
export const AUTEURS = Object.freeze({
  lorc: 'Lorc', delapouite: 'Delapouite', 'john-colburn': 'John Colburn', felbrigg: 'Felbrigg', 'john-redman': 'John Redman',
  'carl-olsen': 'Carl Olsen', sbed: 'Sbed', priorblue: 'PriorBlue', willdabeast: 'Willdabeast', 'viscious-speed': 'Viscious Speed',
  'lord-berandas': 'Lord Berandas', irongamer: 'Irongamer', 'heavenly-dog': 'HeavenlyDog', lucasms: 'Lucas', faithtoken: 'Faithtoken',
  skoll: 'Skoll', andymeneely: 'Andy Meneely', cathelineau: 'Cathelineau', 'kier-heyl': 'Kier Heyl', aussiesim: 'Aussiesim',
  sparker: 'Sparker', zeromancer: 'Zeromancer', rihlsul: 'Rihlsul', quoting: 'Quoting', guard13007: 'Guard13007',
  darkzaitzev: 'DarkZaitzev', spencerdub: 'SpencerDub', generalace135: 'GeneralAce135', zajkonur: 'Zajkonur', catsu: 'Catsu',
  starseeker: 'Starseeker', 'pepijn-poolman': 'Pepijn Poolman', 'pierre-leducq': 'Pierre Leducq', 'caro-asercion': 'Caro Asercion',
  seregacthtuf: 'SeregaCthtuf', badges: 'Delapouite', 'various-artists': 'Various artists',
});
/** Auteurs publiés sous CC0 d'après la licence du dépôt game-icons (les autres : CC BY 3.0). */
export const AUTEURS_CC0 = Object.freeze(['viscious-speed', 'zeromancer']);
export const LICENCE_ICONES = 'CC BY 3.0';
export const LICENCE_ICONES_URL = 'https://creativecommons.org/licenses/by/3.0/';
export const SOURCE_ICONES = 'https://game-icons.net';

/** Genres de fiche de la référence (services/srd.js KINDS) qui peuvent porter un visuel de campagne. */
export const GENRES_VISUELS = Object.freeze(['sort', 'monstre', 'objet', 'equipement', 'glossaire', 'action', 'etat', 'regle', 'outil', 'aptitude', 'sousclasse', 'don', 'espece', 'historique', 'maitrise', 'propriete', 'poison', 'classe']);

// ------------------------------------------------------------ correspondances (nom anglais → icône), dans l'ordre
/** @typedef {[RegExp, string]} Regle */
/** @type {Regle[]} Monstres d'après leur nom (le premier qui correspond). */
const MONSTRES = [
  [/owlbear/, 'bear-head'], [/dragon turtle/, 'turtle-shell'], [/pseudodragon|wyrmling|half-(red )?dragon|dragon|drake|wyvern|wyrdling/, 'dragon-head'],
  [/goblin/, 'goblin-head'], [/hobgoblin/, 'goblin-head'], [/bugbear/, 'goblin-head'], [/orc\b|orc warlord/, 'orc-head'], [/kobold/, 'lizardman'],
  [/lizardfolk|lizard/, 'lizardman'], [/troll/, 'troll'], [/ogre|oni|ettin/, 'ogre'], [/giant(?! (ape|badger|bat|boar|centipede|constrictor|crab|crocodile|eagle|elk|fire|fly|frog|goat|hyena|lizard|octopus|owl|poisonous|rat|scorpion|sea|shark|spider|toad|venomous|vulture|wasp|weasel|wolf))|cyclops|colossus/, 'giant'],
  [/spider|ettercap|drider/, 'spider-face'], [/scorpion/, 'scorpion'], [/centipede/, 'centipede'], [/beetle/, 'beetle-shell'], [/wasp|bee\b|insect|fly\b|stirge/, 'bee'],
  [/snake|naga|couatl/, 'snake'], [/wolf|worg/, 'wolf-head'], [/bear\b|bear,|werebear/, 'bear-head'], [/boar|wereboar/, 'boar'], [/rat\b|rat,|rats\b|wererat/, 'rat'],
  [/tiger|lion|panther|cat\b|saber/, 'lion'], [/bat\b|bat,|bats\b/, 'bat'], [/owl/, 'owl'], [/eagle|hawk|vulture|raven|crow|roc\b|axe beak/, 'eagle-head'],
  [/griff|hippogriff|pegasus/, 'griffin-symbol'], [/unicorn/, 'unicorn'], [/horse|pony|warhorse|nightmare|mule|donkey|camel|hippocampus/, 'horse-head'],
  [/shark|quipper|piranha|hagfish/, 'shark-jaws'], [/octopus|kraken|squid/, 'octopus'], [/crab/, 'crab'], [/frog|toad/, 'frog'], [/crocodile/, 'horned-reptile'],
  [/elephant|mammoth/, 'elephant-head'], [/tyrannosaurus|allosaurus|velociraptor|dinosaur/, 't-rex-skull'], [/triceratops|ankylosaurus/, 'triceratops-head'],
  [/deer|elk|goat/, 'deer-head'], [/hyena|jackal|mastiff|hound|dog\b|death dog/, 'hound'], [/ape|baboon/, 'monkey'], [/badger|weasel/, 'badger'],
  [/whale|orca|plesiosaurus|archelon|sea horse|seahorse/, 'whale-tail'], [/hydra/, 'hydra'], [/chimera|manticore|gorgon|cockatrice|basilisk/, 'horned-reptile'],
  [/sphinx/, 'egyptian-sphinx'], [/harpy/, 'harpy'], [/medusa/, 'medusa-head'], [/centaur/, 'centaur'], [/minotaur/, 'minotaur'], [/merfolk|merrow|sahuagin/, 'mermaid'],
  [/vampire/, 'vampire-dracula'], [/lich/, 'crowned-skull'], [/skeleton/, 'skeleton'], [/zombie/, 'shambling-zombie'], [/mummy/, 'mummy-head'],
  [/ghost|specter|spectre|wraith|shadow|banshee|wight|will-o/, 'spectre'], [/ghoul|ghast/, 'raise-zombie'], [/death knight/, 'black-knight-helm'],
  [/golem|animated armor|shield guardian|homunculus|robot|mechanist/, 'robot-golem'], [/gargoyle/, 'gargoyle'], [/mimic/, 'mimic-chest'],
  [/jelly|pudding|ooze|cube/, 'slime'], [/fung|shrieker|mycolid|bloom|blossom/, 'mushroom-gills'], [/treant|tree|shrub|wood herald|shambling mound/, 'tree-face'],
  [/dryad|sprite|pixie|satyr|fairy/, 'fairy'], [/hag/, 'witch-face'], [/djinni|efreeti|genie/, 'djinn'], [/mephit|magmin|salamander|azer/, 'fire-silhouette'],
  [/air elemental|invisible stalker/, 'tornado'], [/water elemental/, 'water-splash'], [/earth elemental|xorn/, 'rock-golem'], [/fire elemental/, 'flame'],
  [/devil|imp\b|lemure|erinyes|pit fiend/, 'devil-mask'], [/demon|balor|vrock|hezrou|glabrezu|marilith|nalfeshnee|dretch|quasit|succubus|incubus|rakshasa/, 'imp-laugh'],
  [/deva|planetar|solar|angel/, 'angel-wings'], [/aboleth|chuul|otyugh|gibbering|cloaker|roper|grick|darkmantle|tentacle/, 'tentacle-strike'],
  [/purple worm|bulette|remorhaz|ankheg|rust monster|tarrasque|worm/, 'worm-mouth'], [/mage|archmage|wizard|apprentice|alchemist/, 'wizard-face'],
  [/priest|acolyte|cult|druid|archdruid/, 'cowled'], [/assassin|spy|thug|bandit|pirate|scout/, 'hood'], [/knight|guard|veteran|warrior|gladiator|berserker|soldier|infantry|captain|champion|tough/, 'visored-helm'],
  [/noble|bard|virtuoso/, 'crown'], [/commoner/, 'person'], [/drow|elf|gnome|duergar/, 'elf-ear'], [/doppelganger/, 'duality-mask'],
];
/** Monstres d'après leur type (`ty` des données). */
const TYPES_MONSTRES = { aberration: 'tentacle-strike', beast: 'paw', celestial: 'angel-wings', construct: 'robot-golem', dragon: 'dragon-head', elemental: 'fire-silhouette',
  fey: 'fairy', fiend: 'devil-mask', giant: 'giant', humanoid: 'person', monstrosity: 'hydra', ooze: 'slime', plant: 'carnivorous-plant', undead: 'skull-crossed-bones', swarm: 'bee' };

/** Objets magiques d'après leur nom. */
const OBJETS = [
  [/potion|elixir|philter|oil of|oil\b/, 'potion-ball'], [/ring\b|ring of/, 'ring'], [/wand/, 'fairy-wand'], [/staff/, 'wizard-staff'], [/rod\b|rod of|scepter/, 'orb-wand'],
  [/cloak|cape|mantle|robe/, 'cloak'], [/boots|slippers|horseshoe/, 'boots'], [/gloves|gauntlets/, 'gauntlet'], [/bracers/, 'bracers'], [/belt|girdle/, 'belt'],
  [/helm|hat|circlet|headband|cap\b|crown|diadem/, 'visored-helm'], [/amulet|necklace|periapt|medallion|brooch|scarab|talisman|pendant/, 'gem-pendant'],
  [/bag|sack|pouch|haversack|portable hole/, 'swap-bag'], [/carpet|rug/, 'red-carpet'], [/broom/, 'broom'], [/rope/, 'rope-coil'], [/deck/, 'card-random'],
  [/figurine|statuette/, 'stone-bust'], [/horn\b|horn of|pipes|drum|lyre|harp|instrument|chime/, 'lyre'], [/orb|crystal ball|sphere|ioun|stone\b|gem\b|jewel/, 'crystal-ball'],
  [/mirror/, 'mirror-mirror'], [/lantern|candle|lamp/, 'lantern-flame'], [/book|tome|manual|libram|scroll|spell scroll/, 'spell-book'], [/eyes? of|goggles|lenses/, 'crystal-eye'],
  [/shield/, 'shield'], [/armor|plate|mail|breastplate/, 'breastplate'], [/arrow|bolt|ammunition/, 'arrowhead'], [/bow\b|bow of|longbow|shortbow/, 'bow-arrow'],
  [/axe/, 'battle-axe'], [/hammer|maul/, 'warhammer'], [/dagger/, 'stiletto'], [/trident/, 'harpoon-trident'], [/mace|morningstar/, 'mace-head'], [/spear|javelin/, 'spears'],
  [/sword|blade|brand|scimitar|rapier|holy avenger|vorpal|vicious|sun blade|nine lives/, 'broadsword'], [/weapon/, 'crossed-swords'],
  [/cube|box|chest|coffer/, 'locked-chest'], [/key/, 'key'], [/dust|powder|beads|marbles/, 'powder-bag'], [/feather|token/, 'feather'], [/apparatus|machine/, 'gears'],
];
/** Objets magiques d'après leur catégorie (`cat`). */
const CATS_OBJETS = { armor: 'breastplate', weapons: 'broadsword', weapon: 'broadsword', potions: 'potion-ball', potion: 'potion-ball', rings: 'ring', ring: 'ring', rods: 'orb-wand', rod: 'orb-wand',
  staffs: 'wizard-staff', staff: 'wizard-staff', wands: 'fairy-wand', wand: 'fairy-wand', scrolls: 'scroll-unfurled', scroll: 'scroll-unfurled', 'wondrous items': 'crystal-ball', 'wondrous item': 'crystal-ball', ammunition: 'arrowhead' };

/** Équipement d'après son nom. */
const EQUIPEMENT = [
  [/greatsword|longsword|shortsword|sword/, 'broadsword'], [/scimitar/, 'crossed-sabres'], [/rapier/, 'sparkling-sabre'], [/greataxe|battleaxe|handaxe|axe/, 'battle-axe'], [/dagger/, 'stiletto'],
  [/warhammer|light hammer|maul/, 'warhammer'], [/mace|morningstar/, 'mace-head'], [/flail/, 'flail'], [/glaive|halberd|pike|lance/, 'halberd'], [/spear|javelin/, 'spears'],
  [/trident/, 'harpoon-trident'], [/whip/, 'whip'], [/sickle/, 'sickle'], [/club|greatclub/, 'wood-club'], [/quarterstaff|staff/, 'wizard-staff'], [/war pick/, 'war-pick'],
  [/crossbow/, 'crossbow'], [/longbow|shortbow|\bbow\b/, 'bow-arrow'], [/sling/, 'sling'], [/dart/, 'dart'], [/net\b/, 'fishing-net'], [/musket|pistol/, 'musket'],
  [/arrows?\b|bolts?\b|needles|bullets?|ammunition/, 'arrowhead'], [/shield/, 'shield'], [/chain mail|chain shirt|ring mail/, 'chain-mail'], [/scale mail/, 'scale-mail'],
  [/leather|padded|studded|hide/, 'leather-armor'], [/plate|breastplate|half plate|splint/, 'breastplate'], [/torch/, 'torch'], [/lantern|lamp/, 'lantern'], [/candle/, 'candle-light'],
  [/backpack/, 'backpack'], [/rope|chain\b/, 'rope-coil'], [/ration|food/, 'meal'], [/bedroll|blanket/, 'blanket'], [/tent/, 'camping-tent'], [/book|journal/, 'book-cover'],
  [/scroll|paper|parchment|map/, 'scroll-unfurled'], [/ink|quill|calligrapher/, 'quill-ink'], [/potion|antitoxin|acid|alchemist'?s fire|oil|perfume|holy water|vial|flask|bottle|jug/, 'flask'],
  [/spyglass|magnifying/, 'spyglass'], [/mirror/, 'mirror-mirror'], [/bell/, 'ringing-bell'], [/whistle|horn\b|bagpipes|flute|pan flute|shawm|drum|dulcimer|lute|lyre|viol|harp/, 'lyre'],
  [/caltrops/, 'caltrops'], [/ball bearings/, 'stone-sphere'], [/hunting trap|trap/, 'wolf-trap'], [/crowbar/, 'crowbar'], [/grappling/, 'grapple'], [/ladder|pole/, 'ladder'],
  [/lock|thieves'? tools|manacles/, 'lockpicks'], [/chest|case|box|barrel|basket|bucket|pot\b|pouch|sack|quiver|bag/, 'swap-bag'], [/holy symbol|amulet|emblem|reliquary/, 'holy-symbol'],
  [/arcane focus|crystal|orb|rod|wand/, 'crystal-ball'], [/druidic|sprig|mistletoe|totem|yew/, 'oak-leaf'], [/component pouch/, 'powder-bag'], [/clothes|costume|robe|cloak/, 'robe'],
  [/dice|playing card|dragonchess|three-dragon|gaming/, 'dice-six-faces-five'], [/smith|tinker|mason|carpenter|woodcarver|cobbler|leatherworker|potter|weaver|glassblower|jeweler|cartographer|painter|brewer|cook|herbalism|poisoner|navigator|disguise|forgery|tools|kit/, 'hammer-nails'],
  [/abacus/, 'abacus'], [/shovel|pick\b|miner/, 'spade'], [/tinderbox/, 'fire-bowl'], [/chalk/, 'chalk-outline-murder'], [/soap/, 'soap'], [/signet ring|ring/, 'ring'], [/string|net/, 'fishing-net'],
  [/pack\b/, 'backpack'], [/sling bullets/, 'stone-sphere'], [/mount|horse|saddle|cart|wagon|ship|boat/, 'horse-head'],
];
/** Équipement d'après sa catégorie (`cat`, liste). */
const CATS_EQUIPEMENT = [['Weapons', 'crossed-swords'], ['Armor', 'breastplate'], ['Ammunition', 'arrowhead'], ['Musical Instruments', 'lyre'], ['Gaming Sets', 'dice-six-faces-five'],
  ['Tools', 'hammer-nails'], ['Holy Symbols', 'holy-symbol'], ['Arcane Foci', 'crystal-ball'], ['Druidic Foci', 'oak-leaf'], ['Equipment Packs', 'backpack'], ['Adventuring Gear', 'knapsack']];

/** Sorts d'après leur nom. */
const SORTS = [
  [/fireball|fire|flame|burning|scorching|immolation|incendiary|meteor|sunburst|sunbeam/, 'fireball'], [/lightning|thunder|shocking|storm|call lightning|witch bolt/, 'lightning-arc'],
  [/cold|ice|frost|freezing|snow|sleet|chill/, 'ice-bolt'], [/acid/, 'acid-blob'], [/poison|cloudkill|stinking/, 'poison-bottle'], [/heal|cure|healing|regenerate|revivify|raise dead|resurrection|life/, 'healing'],
  [/shield|protection|ward|sanctuary|armor/, 'shield-reflect'], [/teleport|dimension door|misty step|gate|plane shift|portal|blink/, 'portal'], [/invisib/, 'invisible'],
  [/light\b|daylight|dancing lights|continual flame/, 'sun'], [/charm|suggestion|command|dominate|geas|friends/, 'charm'], [/fear|cause fear|phantasmal/, 'terror'],
  [/sleep/, 'sleepy'], [/summon|conjure|find familiar|find steed|animate/, 'magic-swirl'], [/wall of/, 'stone-wall'], [/detect|identify|scry|clairvoyance|see|true seeing|locate/, 'crystal-eye'],
  [/speak|tongues|message|sending|comprehend/, 'talk'], [/dead|death|necro|blight|finger of death|harm|inflict|chill touch|vampiric/, 'death-skull'], [/disguise|illusion|mirror image|image/, 'duality-mask'],
  [/missile|ray|bolt|blast|beam/, 'bolt-spell-cast'], [/fly|levitate|feather fall|jump|spider climb/, 'feathered-wing'], [/plant|entangle|thorn|vine|tree|barkskin|goodberry/, 'vine-flower'],
  [/water|tidal|tsunami|wave/, 'water-splash'], [/earth|stone|earthquake|mold earth/, 'stone-block'], [/wind|gust|whirlwind/, 'tornado'], [/bless|aid|heroism|holy|divine|spirit guardians/, 'holy-symbol'],
];
/** Sorts d'après le type de dégâts lu dans leur texte (« … Fire damage »). */
const DEGATS = { acid: 'acid-blob', cold: 'ice-bolt', fire: 'fireball', force: 'bolt-spell-cast', lightning: 'lightning-arc', necrotic: 'death-skull', poison: 'poison-bottle',
  psychic: 'brain', radiant: 'sun', thunder: 'sonic-boom' };
/** Sorts d'après leur école (`sch`). */
const ECOLES = { abjuration: 'shield-reflect', conjuration: 'magic-swirl', divination: 'crystal-eye', enchantment: 'charm', evocation: 'fireball', illusion: 'duality-mask',
  necromancy: 'death-skull', transmutation: 'transform' };

/** Espèces d'après leur nom. */
const ESPECES = [[/dragonborn/, 'dragon-head'], [/dwarf/, 'dwarf-face'], [/elf|eladrin/, 'woman-elf-face'], [/gnome/, 'bad-gnome'], [/goliath|giant/, 'giant'], [/halfling/, 'hobbit-dwelling'],
  [/half-orc|orc/, 'orc-head'], [/tiefling/, 'horned-helm'], [/human/, 'person'], [/aasimar/, 'angel-wings'], [/half-elf/, 'woman-elf-face']];
/** Classes (et leurs sous-classes et aptitudes) d'après le nom anglais de la classe. */
const CLASSES = [[/barbarian|berserker/, 'barbarian'], [/bard/, 'lyre'], [/cleric/, 'holy-symbol'], [/druid/, 'oak-leaf'], [/fighter|champion|marshal/, 'crossed-swords'], [/monk/, 'fist'],
  [/paladin/, 'templar-shield'], [/ranger|hunter/, 'bow-arrow'], [/rogue|thief/, 'cloak-dagger'], [/sorcer/, 'fire-ray'], [/warlock|fiend/, 'pentacle'], [/wizard|mage|evoker/, 'wizard-face']];
/** États (conditions) d'après leur nom. */
const ETATS = [[/blind/, 'blindfold'], [/charm/, 'charm'], [/deaf/, 'hearing-disabled'], [/exhaust/, 'tired-eye'], [/frighten/, 'terror'], [/grappl/, 'grab'], [/incapacit/, 'knockout'],
  [/invisib/, 'invisible'], [/paralyz/, 'invisible-face'], [/petrif/, 'stone-bust'], [/poison/, 'poison-bottle'], [/prone/, 'falling'], [/restrain/, 'manacles'], [/stun/, 'stars-stack'],
  [/unconscious/, 'sleepy'], [/bloodied/, 'bleeding-wound'], [/concentrat/, 'concentration-orb']];
/** Icône de chaque genre de fiche, en dernier recours (toute fiche a une icône). */
export const ICONES_GENRES = Object.freeze({ sort: 'spell-book', monstre: 'paw', objet: 'crystal-ball', equipement: 'knapsack', glossaire: 'bookmarklet', action: 'run', etat: 'heart-beats',
  regle: 'scroll-unfurled', outil: 'toolbox', aptitude: 'upgrade', sousclasse: 'upgrade', don: 'laurel-crown', espece: 'person', historique: 'scroll-quill', maitrise: 'sword-clash',
  propriete: 'sword-spin', poison: 'poison-bottle', classe: 'upgrade' });

const nomDe = (rec) => String(rec?.n || rec?.name || '').toLowerCase().replace(/[’']/g, "'");
const premier = (regles, s) => { for (const [re, ic] of regles) if (re.test(s)) return ic; return null; };
const classeDe = (rec) => String(rec?.cls || '').toLowerCase();

/** Type de dégâts le plus cité par le texte d'une fiche (« 8d6 Fire damage »), ou null. */
export function degatsDe(texte) {
  const m = String(texte || '').match(/\b(acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder) damage\b/gi);
  if (!m) return null;
  const n = new Map();
  for (const x of m) { const k = x.split(' ')[0].toLowerCase(); n.set(k, (n.get(k) || 0) + 1); }
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0][0];
}

/**
 * Icône par défaut d'une fiche de règles (nom d'un fichier de web/icones/, sans extension). Jamais vide : le genre
 * donne une icône en dernier recours. rec : la fiche au format des données (champs n, ty, cat, sch, d, cls…).
 * @param {string} kind
 * @param {any} rec
 * @returns {string}
 */
export function iconeDe(kind, rec) {
  const nom = nomDe(rec);
  let ic = null;
  if (kind === 'monstre') {
    ic = premier(MONSTRES, nom);
    const ty = String(rec?.ty || '').toLowerCase();
    if (!ic) ic = TYPES_MONSTRES[ty] || (ty.startsWith('swarm') ? TYPES_MONSTRES.swarm : null) || Object.entries(TYPES_MONSTRES).find(([k]) => ty.includes(k))?.[1] || null;
  } else if (kind === 'objet') {
    ic = premier(OBJETS, nom) || CATS_OBJETS[String(Array.isArray(rec?.cat) ? rec.cat[0] : rec?.cat || '').toLowerCase()] || null;
  } else if (kind === 'equipement') {
    ic = premier(EQUIPEMENT, nom);
    const cats = Array.isArray(rec?.cat) ? rec.cat : [rec?.cat].filter(Boolean);
    if (!ic) ic = CATS_EQUIPEMENT.find(([c]) => cats.includes(c))?.[1] || null;
  } else if (kind === 'sort') {
    ic = premier(SORTS, nom) || DEGATS[degatsDe(rec?.d)] || ECOLES[String(rec?.sch || '').toLowerCase()] || null;
  } else if (kind === 'espece') ic = premier(ESPECES, nom);
  else if (kind === 'classe') ic = premier(CLASSES, nom);
  else if (kind === 'sousclasse' || kind === 'aptitude') ic = premier(CLASSES, classeDe(rec)) || premier(CLASSES, nom);
  else if (kind === 'etat') ic = premier(ETATS, nom);
  else if (kind === 'poison') ic = 'poison-bottle';
  return ic || ICONES_GENRES[kind] || 'scroll-unfurled';
}

/** Toutes les icônes que ces correspondances peuvent donner (scripts/icones.mjs les copie, les tests vérifient). */
export function iconesCitees() {
  /** @type {Set<string>} */
  const s = new Set(Object.values(ICONES_GENRES));
  for (const l of [MONSTRES, OBJETS, EQUIPEMENT, SORTS, ESPECES, CLASSES, ETATS]) for (const [, ic] of l) s.add(String(ic));
  for (const o of [TYPES_MONSTRES, CATS_OBJETS, DEGATS, ECOLES]) for (const ic of Object.values(o)) s.add(ic);
  for (const [, ic] of CATS_EQUIPEMENT) s.add(ic);
  s.add('poison-bottle');
  // 4.0 (plans-lieux) : pictogrammes du mobilier des plans de bâtiments (shared/plan.js)
  for (const ic of ICONES_PLAN) s.add(ic);
  return [...s].sort();
}

// ------------------------------------------------------------ visuels de campagne
/** Statuts d'un visuel : actif (affiché), proposé (attend le MJ), refusé, remplacé, retiré. */
export const STATUTS_VISUELS = Object.freeze(['active', 'pending', 'refused', 'replaced', 'removed']);

/**
 * Un joueur peut-il voir ce visuel de campagne ? (le MJ voit tout). Le visuel suit sa fiche : fiche masquée par le MJ,
 * contenu maison en brouillon, statistiques d'un monstre cachées → non ; « montrer aux joueurs » coupé → non.
 * @param {{ status: string, showPlayers: boolean }} v
 * @param {{ hidden?: boolean, draft?: boolean, statsHidden?: boolean }} fiche
 */
export function visibleDuJoueur(v, fiche = {}) {
  return v?.status === 'active' && !!v.showPlayers && !fiche.hidden && !fiche.draft && !fiche.statsHidden;
}

/**
 * Recadrage d'une image avant l'envoi (Canvas, dans le navigateur) : zone source { sx, sy, sw, sh } et taille de sortie
 * { w, h } (côté le plus long ≤ max). cadre : 'carre' (carré centré) ou 'entier' (image entière).
 */
export function recadrage(largeur, hauteur, { cadre = 'entier', max = 1024 } = {}) {
  const W = Math.max(1, Math.round(Number(largeur) || 1));
  const H = Math.max(1, Math.round(Number(hauteur) || 1));
  let sx = 0, sy = 0, sw = W, sh = H;
  if (cadre === 'carre') { const c = Math.min(W, H); sx = Math.floor((W - c) / 2); sy = Math.floor((H - c) / 2); sw = c; sh = c; }
  const k = Math.min(1, max / Math.max(sw, sh));
  return { sx, sy, sw, sh, w: Math.max(1, Math.round(sw * k)), h: Math.max(1, Math.round(sh * k)) };
}

/** Licences proposées pour un visuel : celles des portraits du wiki (shared/statuts.js). */
export { IMAGE_LICENSES } from './statuts.js';
import { IMAGE_LICENSES as LICENCES } from './statuts.js';
/** Adresse de source acceptée : https seulement (jamais javascript:, data:, http:) ; '' si refusée. */
export function sourceHttps(url) {
  const s = String(url ?? '').trim();
  if (!s) return '';
  try { const u = new globalThis.URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`); return u.protocol === 'https:' && u.hostname.includes('.') ? u.href : ''; } catch { return ''; }
}
/**
 * Crédit d'un visuel comme celui d'un portrait du wiki : { alt, credit, source, license } → { data, error }.
 * error : 'source' (adresse non https) | 'credit' (source sans crédit) | 'license' (licence inconnue) | null.
 */
export function nettoyerCredit({ alt = '', credit = '', source = '', license = '' } = {}) {
  const data = { alt: String(alt || '').trim().slice(0, 300), credit: String(credit || '').trim().slice(0, 300), source: '', license: String(license || '').trim() };
  const src = String(source || '').trim();
  data.source = src ? sourceHttps(src) : '';
  if (src && !data.source) return { data, error: 'source' };
  if (data.source && !data.credit) return { data, error: 'credit' };
  if (data.license && !LICENCES.includes(data.license)) return { data, error: 'license' };
  return { data, error: null };
}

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
  // 4.0.2 (visuels-fideles) : croquis originaux du Grimoire (web/icones/croquis/), crédités à part des auteurs de game-icons
  grimoire: 'Grimoire de la Guilde',
});
/** Auteurs publiés sous CC0 d'après la licence du dépôt game-icons (les autres : CC BY 3.0). */
export const AUTEURS_CC0 = Object.freeze(['viscious-speed', 'zeromancer']);
export const LICENCE_ICONES = 'CC BY 3.0';
export const LICENCE_ICONES_URL = 'https://creativecommons.org/licenses/by/3.0/';
export const SOURCE_ICONES = 'https://game-icons.net';
/** Croquis originaux du Grimoire (4.0.2, visuels-fideles) : « croquis/<nom> », fichier web/icones/croquis/<nom>.svg dessiné
 *  d'après le SRD 5.2.1 (sources : scripts/croquis/, tracé par scripts/croquis.py), crédité au Grimoire, pas à game-icons. */
export const AUTEUR_CROQUIS = 'grimoire';
export const LICENCE_CROQUIS = 'croquis original du Grimoire';
/** @param {string} nom */
export const estCroquis = (nom) => String(nom || '').startsWith('croquis/');

/** Genres de fiche de la référence (services/srd.js KINDS) qui peuvent porter un visuel de campagne. */
export const GENRES_VISUELS = Object.freeze(['sort', 'monstre', 'objet', 'equipement', 'glossaire', 'action', 'etat', 'regle', 'outil', 'aptitude', 'sousclasse', 'don', 'espece', 'historique', 'maitrise', 'propriete', 'poison', 'classe']);

// ------------------------------------------------------------ correspondances (nom → icône), dans l'ordre
// 4.0.2 (chantier visuels-fideles) : chaque correspondance a été revue fiche par fiche d'après la description du SRD
// (suivi : grimoire/v4/suivi/visuels-fideles-audit.md). Règles : une créature nommée ne reçoit jamais l'icône d'une autre
// créature nommée (test : paires interdites et icônes propres) ; quand aucune icône de game-icons.net ne la représente,
// un croquis original du Grimoire (web/icones/croquis/<nom>.svg, sources dans scripts/croquis/) ; à défaut, l'icône de
// sa famille. Les expressions lisent le nom anglais puis le nom français (« Owlbear | Hibours ») : le contenu maison
// écrit en français trouve aussi son icône. Mots entiers (\b) : « Devouring » n'est pas un anneau, « Blight » pas une lumière.
/** @typedef {[RegExp, string]} Regle */
/** @type {Regle[]} Monstres d'après leur nom (le premier qui correspond). */
const MONSTRES = [
  // formes et variantes qui portent le nom d'une autre créature : d'abord
  [/vampire, bat form|forme de chauve-souris/, 'bat'], [/vampire, mist form|forme de brume/, 'fog'],
  [/werewolf, wolf form|forme de loup/, 'wolf-head'], [/werewolf|loup-garou/, 'werewolf'], [/wererat|rat-garou/, 'rat'],
  [/weretiger|tigre-garou/, 'tiger-head'], [/wereboar|sanglier-garou/, 'boar'], [/werebear|ours-garou/, 'bear-head'],
  [/minotaur skeleton|minotaure squelette/, 'horned-skull'], [/warhorse skeleton|destrier squelette/, 'horse-head'],
  [/ogre zombie|ogre zombi/, 'shambling-zombie'], [/troll limb|abattis de troll/, 'troll'],
  [/swarm of ravens|nuée de corbeaux/, 'crow-dive'], [/crawling claws?|sénestres?/, 'severed-hand'], [/hell hound|molosses? infern/, 'croquis/molosse-infernal'], [/swarm of insects|nuée d'insectes/, 'bee'],
  [/dragon turtle|dragon-tortue/, 'turtle-shell'], [/owlbear|hibours|ours-hibou/, 'croquis/hibours'],
  // dragons
  [/wyvern|vouivre/, 'wyvern'], [/dragon|wyrmling|\bdrake/, 'dragon-head'],
  // gobelinoïdes, kobolds, gnolls, petits peuples
  [/kobold/, 'croquis/kobold'], [/hobgoblin|hobgobelin/, 'croquis/hobgobelin'], [/bugbear|gobelours/, 'croquis/gobelours'], [/\bgoblin|gobelin/, 'goblin-head'],
  [/\borcs?\b/, 'orc-head'], [/gnoll/, 'croquis/gnoll'], [/lizardfolk|homme-lézard|hommes-lézards/, 'lizardman'], [/red-haired gnome|gnomes? roux/, 'croquis/gnome-roux'], [/\bgnomes?\b/, 'bad-gnome'],
  // géants
  [/\btrolls?\b/, 'troll'], [/\boni\b/, 'oni'], [/\bogres?\b/, 'ogre'], [/ettin/, 'giant'],
  [/\bgiant\b(?! (ape|badger|bat|boar|centipede|constrictor|crab|crocodile|eagle|elk|fire|fly|frog|goat|hyena|lizard|octopus|owl|poisonous|rat|scorpion|sea|shark|spider|toad|venomous|vulture|wasp|weasel|wolf))|(^|\| )géant\b|colossus/, 'giant'],
  // insectes, arachnides
  [/drider|ettercap/, 'spider-face'], [/spider|araignée/, 'spider-alt'], [/scorpion/, 'scorpion'], [/centipede|mille-pattes/, 'centipede'],
  [/beetle|scarabée/, 'beetle-shell'], [/ankheg/, 'insect-jaws'], [/\bfly\b|mouche/, 'fly'], [/wasp|guêpe/, 'wasp-sting'], [/\bbees?\b|abeille|insect/, 'bee'],
  // serpents
  [/naga|couatl/, 'snake'], [/venomous|venimeu|cobra|viper|vipère/, 'cobra'], [/snake|serpent/, 'snake'],
  // canidés
  [/wolf-like|semblable à un loup|bête-loup/, 'croquis/bete-loup'], [/dire wolf|loup sanguinaire/, 'direwolf'], [/\bwolf|\bloups?\b|worg/, 'wolf-head'], [/hyena|hyène/, 'hyena-head'],
  [/jackal|chacal|mastiff|molosse|\bdogs?\b|hound|\bchiens?\b/, 'hound'],
  // ours, sangliers, rats, félins, chauves-souris
  [/polar bear|ours polaire/, 'polar-bear'], [/\bbears?\b|\bours\b/, 'bear-head'], [/\bboars?\b|sanglier/, 'boar'], [/\brats?\b/, 'rat'],
  [/saber-tooth|dents de sabre/, 'saber-toothed-cat-head'], [/tiger|tigre/, 'tiger-head'], [/panther|panthère|leopard|léopard/, 'feline'],
  [/\blions?\b/, 'lion'], [/\bcats?\b|\bchats?\b/, 'cat'], [/\bbats?\b|chauves?-souris/, 'bat'],
  // oiseaux, montures volantes
  [/\bowls?\b|chouette|hibou/, 'owl'], [/raven|corbeau|\bcrows?\b|corneille/, 'raven'], [/vulture|vautour/, 'vulture'], [/hawk|faucon/, 'falcon-moon'],
  [/eagle|aigle|\broc\b|rukh/, 'eagle-head'], [/axe beak|autrache/, 'ostrich'], [/griff/, 'griffin-symbol'], [/pegasus|pégase/, 'pegasus'],
  [/unicorn|licorne/, 'unicorn'],
  // équidés et animaux de bât
  [/seahorse|hippocampe/, 'seahorse'], [/\bmules?\b|donkey|\bânes?\b/, 'donkey'], [/camel|chameau|dromadaire/, 'camel'],
  [/horse|\bpony|nightmare|horriflamme|\bcheval\b|chevaux|poney|destrier/, 'horse-head'],
  // vie aquatique
  [/piranha|quipper/, 'piranha'], [/shark|requin/, 'shark-jaws'], [/kraken|squid|calmar/, 'giant-squid'], [/octopus|pieuvre/, 'octopus'],
  [/\bcrabs?\b|crabe/, 'crab'], [/toad|crapaud/, 'toad-teeth'], [/frog|grenouille/, 'frog'], [/crocodile|alligator/, 'croc-jaws'],
  [/killer whale|épaulard|orca/, 'dolphin'], [/archelon|archélon|sea turtle|tortue/, 'sea-turtle'], [/plesiosaur|plésiosaure/, 'plesiosaurus'], [/whale|baleine/, 'whale-tail'],
  // grands animaux, dinosaures
  [/mammoth|mammouth/, 'mammoth'], [/elephant|éléphant/, 'elephant'], [/rhinoceros|rhinocéros/, 'rhinoceros-horn'], [/tyrannosaur/, 'dinosaur-rex'],
  [/allosaur|velociraptor|vélociraptor/, 'velociraptor'], [/triceratops|tricératops/, 'triceratops-head'], [/pteranodon|ptéranodon|pterodactyl/, 'pterodactylus'],
  [/ankylosaur|dinosaur|dinosaure/, 'dinosaur-bones'],
  [/\bdeer\b|petit cervidé|biche/, 'deer'], [/\belk\b|cervidé|\bstag\b|\bcerfs?\b/, 'stag-head'], [/\bgoats?\b|chèvre|\bbouc/, 'goat'],
  [/gorilla|\bapes?\b|singe/, 'gorilla'], [/baboon|babouin/, 'mandrill-head'], [/badger|blaireau|weasel|belette/, 'badger'], [/lizard|lézard/, 'gecko'],
  // monstruosités
  [/hydra|hydre/, 'hydra'], [/sphinx/, 'egyptian-sphinx'], [/harpy|harpie/, 'harpy'], [/medusa|méduse/, 'medusa-head'], [/centaur/, 'centaur'],
  [/minotaur/, 'minotaur'], [/sahuagin/, 'fish-monster'], [/merfolk|thalasséen|mermaid|sirène|triton/, 'mermaid'], [/gorgon/, 'charging-bull'],
  [/cockatrice/, 'rooster'], [/basilisk|basilic/, 'horned-reptile'], [/doppelganger/, 'duality-mask'], [/mimic|mimique/, 'mimic-chest'],
  [/purple worm|ver pourpre|\bworms?\b/, 'worm-mouth'],
  [/stirge|strige/, 'croquis/strige'],
  [/merrow|chimera|chimère|manticore|behir|béhir|lamia|lamie|bulette|remorhaz|rust monster|oxydeur|tarrasque|tarasque/, 'monster-grasp'],
  // morts-vivants
  [/vampire/, 'vampire-dracula'], [/\blich|liche/, 'crowned-skull'], [/skeleton|squelette/, 'skeleton'], [/zombie|zombi/, 'shambling-zombie'],
  [/mummy|momie/, 'mummy-head'], [/ghoul|goule|ghast|blême/, 'croquis/goule'], [/wight|nécronte|nécrophage/, 'croquis/necronte'], [/ghost|fantôme/, 'ghost'],
  [/wraith|âme-en-peine/, 'haunting'], [/shadow|\bombres?\b/, 'shadow-follower'], [/will-o|feu follet/, 'ball-glow'], [/specter|spectre|banshee/, 'spectre'],
  [/death knight|chevalier de la mort/, 'black-knight-helm'],
  // créatures artificielles
  [/flesh golem|golem de chair/, 'frankenstein-creature'], [/iron golem|golem de fer/, 'metal-golem-head'], [/golem/, 'golem-head'],
  [/animated armor|armure animée/, 'spiked-armor'], [/flying sword|épée volante/, 'flying-dagger'], [/rug of smothering|tapis étrangleur/, 'rolled-cloth'],
  [/shield guardian|garde animé|homunculus|homoncule|robot|mechanist/, 'robot-golem'], [/gargoyle|gargouille/, 'gargoyle'],
  // vases et plantes
  [/jelly|pudding|\booze|\bcube|\bvase|gelée|pouding/, 'slime'], [/fung|shrieker|mycolid|criard|thallophyte|champignon/, 'mushroom-gills'],
  [/shambling mound|tertre errant/, 'shambling-mound'], [/treant|sylvanien|\btree\b|\barbres?\b|shrub|arbuste|blight/, 'tree-face'],
  // fées
  [/\bhags?\b|guenaude/, 'croquis/guenaude'], [/meenlock/, 'croquis/meenlock'], [/dryad|dryade|sprite|pixie|satyr|satyre|fairy|\bfée|follet/, 'fairy'],
  // élémentaires
  [/djinn/, 'djinn'], [/efreeti|éfrit|ifrit/, 'ifrit'], [/salamander|salamandre/, 'salamander'], [/mephit|méphite/, 'croquis/mephite'],
  [/magmin|magmatique/, 'spark-spirit'], [/azer/, 'fire-silhouette'], [/invisible stalker|traqueur invisible/, 'invisible'],
  [/air elemental|élémentaire de l'air/, 'tornado'], [/water elemental|élémentaire de l'eau/, 'water-splash'],
  [/earth elemental|élémentaire de la terre|xorn/, 'rock-golem'], [/fire elemental|élémentaire du feu/, 'fire-silhouette'],
  // fiélons
  [/succub/, 'croquis/succube'], [/incub/, 'croquis/incube'], [/\bimps?\b|diablotin/, 'imp'],
  [/devil|diable|lemure|lémure|erinyes|érinye|pit fiend|diantrefosse|rakshasa/, 'devil-mask'],
  [/demon|démon|balor|vrock|hezrou|glabrezu|marilith|nalfeshn|quasit|dretch/, 'daemon-skull'],
  // célestes, aberrations
  [/\bdeva|déva|planetar|planétar|\bsolar\b|angel|\bange\b/, 'angel-wings'],
  [/chuul|chtuul/, 'crab-claw'], [/cloaker|manteleur/, 'manta-ray'], [/darkmantle|mante obscure/, 'squid'], [/grimlock|torve/, 'blindfold'],
  [/gibbering mouther|babélien/, 'fleshy-mass'], [/aboleth|otyugh|roper|enlaceur|grick|tentacle/, 'tentacle-strike'],
  // humanoïdes (PNJ)
  [/archmage|archimage|\bmages?\b|wizard|magicien|apprentice|alchemist/, 'wizard-face'], [/cultist|sectateur|fanatic|fanatique/, 'cultist'],
  [/priest|prêtre|acolyte|druid/, 'cowled'], [/assassin/, 'hooded-assassin'], [/\bspy\b|espion/, 'spy'], [/pirate captain|capitaine pirate/, 'pirate-captain'],
  [/pirate/, 'pirate-hat'], [/bandit|chef de bande|brigand/, 'bandit'], [/scout|éclaireur/, 'hood'], [/\bthug|tough|gros-bras|brute/, 'brass-knuckles'],
  [/gladiator|gladiateur/, 'spartan'], [/berserker/, 'viking-head'],
  [/knight|chevalier|guard|garde|veteran|vétéran|warrior|infantry|fantassin|soldier|soldat|captain|capitaine|champion/, 'visored-helm'],
  [/noble/, 'crown'], [/commoner|roturier|villager|villageois/, 'person'], [/drow|\belf|elfe|duergar/, 'elf-ear'],
];
/** Monstres d'après leur type (`ty` des données) : icône de la famille, jamais celle d'une créature nommée. */
const TYPES_MONSTRES = { aberration: 'tentacle-strike', beast: 'paw', celestial: 'angel-wings', construct: 'robot-golem', dragon: 'dragon-head', elemental: 'fire-silhouette',
  fey: 'fairy', fiend: 'devil-mask', giant: 'giant', humanoid: 'person', monstrosity: 'monster-grasp', ooze: 'slime', plant: 'carnivorous-plant', undead: 'skull-crossed-bones', swarm: 'bee' };

/** Objets magiques d'après leur nom. */
const OBJETS = [
  [/\bhorn\b/, 'hunting-horn'], [/potions? of healing|elixir of health|potion de soins/, 'health-potion'], [/philter of love|philtre/, 'heart-bottle'],
  [/potion of poison/, 'poison-bottle'], [/potion|elixir|\boils? of|\boil\b/, 'potion-ball'], [/\brings?\b/, 'ring'], [/\bwands?\b|baguette/, 'fairy-wand'],
  [/quarterstaff/, 'bo'], [/staff of withering/, 'skull-staff'], [/\bstaff|bâton/, 'wizard-staff'], [/\brods?\b|scepter|sceptre/, 'orb-wand'], [/wings of flying/, 'wing-cloak'],
  [/\brobes?\b/, 'robe'], [/\bcapes?\b/, 'cape'], [/cloak|mantle|manteau/, 'cloak'], [/winged boots|bottes ailées/, 'wingfoot'], [/winterlands/, 'fur-boot'],
  [/slippers/, 'slippers'], [/horseshoe/, 'horseshoe'], [/boots|bottes/, 'boots'], [/gauntlets/, 'gauntlet'], [/gloves|gants/, 'gloves'], [/bracers|brassards/, 'bracers'],
  [/\bbelt|girdle|ceinturon/, 'belt'], [/headband/, 'headband-knot'], [/circlet|diadem|tiara/, 'tiara'], [/many spells/, 'pointy-hat'], [/\bhats?\b|chapeau/, 'robin-hood-hat'],
  [/\bhelm|heaume|\bcrown|\bcap\b/, 'visored-helm'], [/prayer beads/, 'prayer-beads'], [/scarab/, 'gold-scarab'],
  [/amulet|amulette|necklace|collier|periapt|medallion|brooch|broche|talisman|pendant/, 'gem-pendant'], [/haversack/, 'knapsack'], [/portable hole/, 'hole'],
  [/\bbags?\b|\bsacks?\b|pouch|\bsac\b/, 'swap-bag'], [/carpet|\brug\b|tapis/, 'red-carpet'], [/broom|balai/, 'broom'], [/\bropes?\b|corde/, 'rope-coil'],
  [/\bdeck\b/, 'card-random'], [/figurine|statuette/, 'stone-bust'], [/pipes of/, 'pan-flute'], [/chime/, 'windchimes'], [/\bdrum|\blyre|\bharp\b|instrument/, 'lyre'],
  [/dragon orb/, 'dragon-orb'], [/ioun stone/, 'floating-crystal'], [/\bpearl/, 'oyster-pearl'], [/\bbeads? of/, 'glass-ball'], [/iron bands/, 'caged-ball'],
  [/sphere of annihilation/, 'blackball'], [/crystal ball|\borbs?\b/, 'crystal-ball'], [/gem of seeing/, 'crystal-eye'], [/\bgems?\b|jewel/, 'cut-diamond'],
  [/controlling earth/, 'rock'], [/sending stones/, 'rune-stone'], [/luckstone|good luck|\bstones?\b/, 'stone-sphere'], [/mirror|miroir/, 'mirror-mirror'],
  [/lantern|\blamp/, 'lantern-flame'], [/candle|bougie/, 'candle-light'], [/\bscrolls?\b|parchemin/, 'scroll-unfurled'], [/\bbook|\btome|manual|libram|grimoire/, 'spell-book'],
  [/goggles/, 'steampunk-goggles'], [/eyes? of|lenses/, 'spectacle-lenses'], [/arrow-catching/, 'arrows-shield'], [/spellguard/, 'magic-shield'],
  [/shield|bouclier/, 'shield'], [/dragon scale/, 'scale-mail'], [/elven chain|mithral/, 'mail-shirt'], [/leather|cuir/, 'leather-armor'],
  [/armor|armure|\bplate|\bmail\b|breastplate/, 'breastplate'], [/thunderbolts/, 'thor-hammer'], [/dwarven thrower/, 'warhammer'],
  [/ammunition|munition|\barrows?\b|\bbolts?\b|flèche/, 'arrowhead'], [/energy bow/, 'lightning-bow'], [/\bbows?\b|oathbow|\barc\b/, 'bow-arrow'],
  [/greatclub|\bclub|massue|gourdin/, 'wood-club'], [/\baxe|hache/, 'battle-axe'], [/hammer|\bmaul|marteau|maillet/, 'warhammer'],
  [/dagger of venom/, 'dripping-knife'], [/dagger|dague/, 'stiletto'], [/trident/, 'harpoon-trident'], [/\bmace|morningstar|masse/, 'mace-head'],
  [/javelin|spear|javeline|lance/, 'spears'], [/scimitar|cimeterre/, 'crossed-sabres'], [/flame tongue|langue de feu|arme ardente|épée ardente/, 'croquis/arme-ardente'], [/sun blade/, 'energy-sword'], [/dancing sword/, 'spinning-sword'],
  [/holy avenger|vengeresse/, 'winged-sword'], [/luck blade/, 'relic-blade'], [/life stealing/, 'bloody-sword'], [/nine lives/, 'dripping-sword'],
  [/sword of wounding/, 'sword-wound'], [/vorpal/, 'sword-slice'], [/sword of sharpness/, 'pointy-sword'], [/\bdefender\b/, 'shining-sword'],
  [/sword|blade|brand|rapier|holy avenger|vorpal|nine lives|defender|slayer|tongue|épée|lame/, 'broadsword'], [/weapon|arme/, 'crossed-swords'],
  [/cube of force/, 'cubeforce'], [/cubic gate/, 'cube'], [/\bchest|coffer|\bbox\b|coffre/, 'locked-chest'], [/\bkey\b|clé/, 'key'],
  [/\bdust\b|powder|marbles|poussière/, 'powder-bag'], [/feather|token|plume/, 'feather'], [/apparatus of the crab/, 'crab'], [/apparatus|machine/, 'gears'],
  [/bowl of commanding/, 'bubbling-bowl'], [/brazier/, 'brasero'], [/censer/, 'incense'], [/decanter|\bjug\b|pitcher|carafe/, 'pouring-pot'],
  [/shackles|manacles|menottes/, 'manacles'], [/quiver|carquois/, 'quiver'], [/eversmoking/, 'bottle-vapors'], [/efreeti bottle|bottle|bouteille/, 'spiral-bottle'],
  [/folding boat|\bboat\b|bateau/, 'sailboat'], [/fortress|forteresse|\btower/, 'stone-tower'], [/iron flask|\bflask|flasque/, 'flask'],
  [/pigments|\bpaint/, 'palette'], [/\bglue|colle/, 'corked-tube'], [/solvent/, 'bubbling-flask'], [/well of many worlds/, 'magic-portal'], [/\bfan\b|éventail/, 'handheld-fan'],
];
/** Objets magiques d'après leur catégorie (`cat`). */
const CATS_OBJETS = { armor: 'breastplate', weapons: 'broadsword', weapon: 'broadsword', potions: 'potion-ball', potion: 'potion-ball', rings: 'ring', ring: 'ring', rods: 'orb-wand', rod: 'orb-wand',
  staffs: 'wizard-staff', staff: 'wizard-staff', wands: 'fairy-wand', wand: 'fairy-wand', scrolls: 'scroll-unfurled', scroll: 'scroll-unfurled', 'wondrous items': 'crystal-ball', 'wondrous item': 'crystal-ball', ammunition: 'arrowhead' };

/** Équipement d'après son nom. */
const EQUIPEMENT = [
  [/^case, crossbow/, 'quiver'], [/^case, map/, 'tied-scroll'],
  [/greatsword/, 'two-handed-sword'], [/shortsword/, 'gladius'], [/longsword|\bsword/, 'broadsword'], [/scimitar/, 'crossed-sabres'], [/rapier/, 'sparkling-sabre'],
  [/greataxe/, 'sharp-axe'], [/handaxe/, 'hatchet'], [/battleaxe|\baxe/, 'battle-axe'], [/dagger/, 'stiletto'], [/light hammer/, 'claw-hammer'],
  [/warhammer/, 'warhammer'], [/\bmaul\b/, 'flat-hammer'], [/morningstar/, 'spiked-mace'], [/\bmace\b/, 'flanged-mace'], [/flail/, 'flail'], [/glaive/, 'glaive'],
  [/halberd/, 'halberd'], [/\bpike\b/, 'pikeman'], [/^lance\b/, 'mounted-knight'], [/javelin/, 'thrown-spear'], [/\bspear/, 'spears'], [/trident/, 'harpoon-trident'],
  [/\bwhip\b/, 'whip'], [/sickle/, 'sickle'], [/greatclub|\bclub\b/, 'wood-club'], [/quarterstaff/, 'bo'], [/\bstaff\b/, 'wizard-staff'], [/war pick/, 'war-pick'],
  [/crossbow/, 'crossbow'], [/longbow|shortbow|\bbow\b/, 'bow-arrow'], [/blowgun/, 'straight-pipe'], [/bullets, sling|sling bullets/, 'stone-pile'],
  [/\bsling\b/, 'sling'], [/\bdarts?\b/, 'dart'], [/\bnet\b/, 'fishing-net'], [/musket/, 'musket'], [/pistol/, 'blunderbuss'], [/firearm/, 'bullets'],
  [/needles/, 'triple-needle'], [/\barrows?\b|\bbolts?\b|ammunition/, 'arrowhead'],
  [/shield/, 'shield'], [/chain shirt/, 'mail-shirt'], [/chain mail|ring mail/, 'chain-mail'], [/scale mail/, 'scale-mail'], [/hide armor/, 'fur-shirt'],
  [/splint/, 'lamellar'], [/half plate/, 'chest-armor'], [/padded|leather armor|studded/, 'leather-armor'], [/plate|breastplate/, 'breastplate'],
  [/alchemist's supplies/, 'erlenmeyer'], [/brewer's/, 'beer-stein'], [/calligrapher's|\bink\b/, 'quill-ink'], [/carpenter's/, 'hand-saw'],
  [/cartographer/, 'compass'], [/cobbler's/, 'leather-boot'], [/cook's/, 'cooking-pot'], [/glassblower's/, 'round-bottom-flask'], [/jeweler's/, 'cut-diamond'],
  [/leatherworker's/, 'animal-hide'], [/mason's/, 'trowel'], [/painter's/, 'palette'], [/potter's/, 'painted-pottery'], [/smith's/, 'anvil'], [/tinker's/, 'tinker'],
  [/weaver's/, 'spinning-wheel'], [/woodcarver's/, 'chisel'], [/disguise kit/, 'carnival-mask'], [/forgery kit/, 'wax-seal'], [/herbalism kit/, 'herbs-bundle'],
  [/navigator's/, 'sextant'], [/poison/, 'poison-bottle'], [/thieves'? tools|lockpick/, 'lockpicks'], [/healer's kit/, 'bandage-roll'], [/climber's kit/, 'carabiner'],
  [/bagpipes/, 'bagpipes'], [/\bdrum/, 'drum'], [/pan flute/, 'pan-flute'], [/flute/, 'flute'], [/\bhorn\b/, 'hunting-horn'], [/\blute\b/, 'guitar'],
  [/\bviol\b|violin/, 'viola'], [/shawm/, 'clarinet'], [/lyre|dulcimer|harp/, 'lyre'], [/whistle/, 'whistle'],
  [/dragonchess|chess/, 'chess-knight'], [/playing cards|three-dragon ante|\bcards\b/, 'card-play'], [/\bdice\b/, 'dice-six-faces-five'],
  [/\bacid\b/, 'acid'], [/alchemist's fire/, 'fire-bottle'], [/holy water/, 'holy-water'], [/perfume/, 'perfume-bottle'], [/potion of healing/, 'health-potion'],
  [/antitoxin|\bvial\b/, 'vial'], [/\bjug\b/, 'jug'], [/\boil\b|bottle|\bflask/, 'flask'],
  [/torch/, 'torch'], [/lantern|\blamp\b/, 'lantern'], [/candle/, 'candle-light'], [/backpack|\bpack\b/, 'backpack'], [/\bropes?\b/, 'rope-coil'],
  [/\bchain\b/, 'crossed-chains'], [/rations|\bfood\b/, 'meal'], [/bedroll/, 'sleeping-bag'], [/blanket/, 'blanket'], [/\btent\b/, 'camping-tent'],
  [/spellbook|\bbook\b|journal/, 'book-cover'], [/\bmap\b/, 'treasure-map'], [/scroll|paper|parchment/, 'scroll-unfurled'],
  [/spyglass/, 'spyglass'], [/magnifying/, 'magnifying-glass'], [/mirror/, 'mirror-mirror'], [/\bbell\b/, 'ringing-bell'], [/caltrops/, 'caltrops'],
  [/ball bearings/, 'marbles'], [/trap/, 'wolf-trap'], [/crowbar/, 'crowbar'], [/grappling/, 'grapple'], [/ladder/, 'ladder'], [/\bpole\b/, 'wood-stick'],
  [/spikes/, 'nails'], [/manacles/, 'manacles'], [/block and tackle/, 'pulley-hook'], [/\block\b/, 'padlock'], [/barrel/, 'barrel'], [/basket/, 'basket'],
  [/bucket/, 'empty-wood-bucket'], [/\bchest\b/, 'chest'], [/\bpot\b/, 'cauldron'], [/quiver/, 'quiver'], [/waterskin/, 'waterskin'], [/tinderbox/, 'flint-spark'],
  [/\bram\b/, 'siege-ram'], [/pouch|\bsack\b|\bcase\b|\bbox\b/, 'swap-bag'], [/holy symbol|amulet|emblem|reliquary/, 'holy-symbol'],
  [/mistletoe|druidic|totem|\byew\b/, 'oak-leaf'], [/\bwand\b/, 'crystal-wand'], [/\brod\b/, 'orb-wand'], [/\borb\b/, 'crystal-ball'], [/crystal/, 'crystal-shine'],
  [/clothes, fine|fine clothes/, 'shirt'], [/costume/, 'carnival-mask'], [/\brobes?\b/, 'robe'], [/clothes|cloak/, 'cloak'], [/string/, 'sewing-string'],
  [/shovel|spade|\bpick\b/, 'spade'], [/soap/, 'soap'], [/abacus/, 'abacus'], [/\bring\b/, 'ring'], [/mount|horse|saddle|cart|wagon|ship|boat/, 'horse-head'],
];
/** Équipement d'après sa catégorie (`cat`, liste). */
const CATS_EQUIPEMENT = [['Weapons', 'crossed-swords'], ['Armor', 'breastplate'], ['Ammunition', 'arrowhead'], ['Musical Instruments', 'lyre'], ['Gaming Sets', 'dice-six-faces-five'],
  ['Tools', 'hammer-nails'], ['Holy Symbols', 'holy-symbol'], ['Arcane Foci', 'crystal-ball'], ['Druidic Foci', 'oak-leaf'], ['Equipment Packs', 'backpack'], ['Adventuring Gear', 'knapsack']];

/** Sorts d'après leur nom (avant le type de dégâts et l'école). */
const SORTS = [
  [/hellish rebuke/, 'flaming-claw'], [/sacred flame/, 'fire-shrine'], [/flaming sphere/, 'flame-spin'], [/fire storm/, 'wildfires'], [/\bmending\b/, 'sewing-needle'],
  [/thaumaturgy/, 'shouting'], [/\bbane\b/, 'cursed-star'], [/arcane sword/, 'shining-sword'], [/banishment/, 'magic-portal'], [/telekinesis/, 'magic-palm'],
  [/\bfire bolt|scorching ray/, 'fire-ray'], [/burning hands|produce flame/, 'fire-spell-cast'], [/fire shield/, 'fire-shield'], [/wall of fire/, 'firewall'],
  [/wall of thorns|ensnaring strike/, 'thorny-vine'], [/wall of ice/, 'icicles-fence'], [/wall of force/, 'energy-shield'], [/forcecage/, 'circle-cage'],
  [/\bwall of\b/, 'stone-wall'], [/wind wall/, 'tornado'], [/heat metal/, 'melting-metal'], [/sunbeam/, 'sunbeams'],
  [/sunburst|daylight|\blight\b|dancing lights/, 'sun'], [/continual flame/, 'candle-flame'], [/moonbeam/, 'moon'], [/faerie fire|\bwish\b/, 'sparkles'],
  [/dragon's breath/, 'dragon-breath'], [/fireball|\bfire\b|flame|burning|immolation|incendiary|meteor/, 'fireball'],
  [/sleet storm|ice storm/, 'snowing'], [/thunderwave|thunderclap/, 'sonic-boom'], [/lightning|thunder|shocking|\bstorm|witch bolt/, 'lightning-arc'],
  [/chill touch/, 'shadow-grasp'], [/\bcold\b|\bice\b|frost|freezing|\bsnow|chill/, 'ice-bolt'], [/\bacid/, 'acid-blob'],
  [/heroes' feast|create food|purify food/, 'meal'], [/\bpoison|cloudkill|stinking/, 'poison-bottle'],
  [/raise dead|resurrection|revivify/, 'ankh'], [/spare the dying/, 'heart-beats'],
  [/\bheal|\bcure\b|regenerate|aura of life|false life|restoration/, 'healing'], [/antilife shell/, 'shield-reflect'],
  [/\bshield|protection|\bward|sanctuary|mage armor/, 'shield-reflect'],
  [/teleport|dimension door|misty step|\bgate\b|plane shift|portal|\bblink\b|word of recall/, 'portal'],
  [/invisib|unseen servant/, 'invisible'], [/charm|suggestion|command|dominate|geas|friends/, 'charm'], [/\bfear\b|phantasmal/, 'terror'], [/\bsleep\b/, 'sleepy'],
  [/animate dead/, 'raise-skeleton'], [/create undead/, 'raise-zombie'], [/summon|conjure|find familiar|find steed|animate objects/, 'magic-swirl'],
  [/nondetection/, 'sight-disabled'], [/darkvision/, 'night-vision'], [/detect|identify|scry|clairvoyance|\bsee\b|true seeing|locate/, 'crystal-eye'],
  [/magic mouth/, 'lips'], [/\bspeak|tongues|message|sending|comprehend/, 'talk'], [/telepath/, 'telepathy'],
  [/magic jar/, 'skull-in-jar'], [/vampiric touch/, 'life-tap'], [/contagion/, 'biohazard'], [/eyebite/, 'evil-eyes'], [/bestow curse|\bhex\b/, 'cursed-star'],
  [/forbiddance/, 'interdiction'], [/gentle repose/, 'coffin'], [/blight/, 'dead-wood'],
  [/\bdead\b|death|necro|\bharm\b|inflict|power word kill/, 'death-skull'],
  [/disguise|illusion|mirror image|\bimage\b|seeming/, 'duality-mask'], [/prismatic|color spray/, 'rainbow-star'], [/disintegrate/, 'disintegrate'],
  [/hunter's mark|true strike/, 'on-target'], [/shillelagh/, 'wood-club'], [/spiritual weapon/, 'winged-sword'], [/magic weapon/, 'rune-sword'],
  [/arcane hand|mage hand/, 'magic-palm'], [/blade barrier/, 'spinning-blades'], [/chromatic orb/, 'unstable-orb'], [/starry wisp/, 'star-swirl'],
  [/missile|\bray\b|\bbolt\b|blast|beam/, 'bolt-spell-cast'],
  [/feather fall/, 'feather'], [/\bjump\b/, 'jump-across'], [/spider climb|\bweb\b/, 'spider-web'], [/\bfly\b|levitate/, 'feathered-wing'],
  [/spike growth/, 'spiky-field'], [/plant|entangle|thorn|\bvines?\b|\btree|barkskin|goodberry/, 'vine-flower'],
  [/earthquake/, 'earth-crack'], [/flesh to stone/, 'stone-bust'], [/\bwater\b|tidal|tsunami|\bwave/, 'water-splash'], [/\bearth\b|\bstone|mold earth/, 'stone-block'],
  [/\bwind\b|gust|whirlwind/, 'tornado'], [/bless|\baid\b|heroism|\bholy\b|divine|spirit guardians/, 'holy-symbol'],
  [/darkness/, 'eclipse'], [/tiny hut/, 'camping-tent'], [/silence/, 'silence'], [/etherealness|gaseous form|fog cloud/, 'fog'], [/faithful hound/, 'hound'],
  [/astral projection/, 'inner-self'], [/reincarnate/, 'cycle'], [/\bclone\b/, 'body-swapping'], [/\bsymbol\b/, 'rune-stone'], [/hideous laughter/, 'delighted'],
  [/irresistible dance/, 'ballerina-shoes'], [/hold (person|monster)/, 'manacles'], [/\bdream\b/, 'night-sleep'], [/black tentacles/, 'tentacle-strike'],
  [/grease/, 'grease-trap'], [/insect plague|giant insect/, 'bee'], [/\bmaze\b/, 'maze'], [/secret chest/, 'locked-chest'], [/floating disk/, 'floating-platforms'],
  [/demiplane|passwall|magnificent mansion/, 'doorway'], [/\bknock\b/, 'unlocking'], [/rope trick/, 'rope-coil'], [/haste|expeditious retreat/, 'run'],
  [/\bslow\b/, 'snail'], [/longstrider/, 'walking-boot'], [/enlarge/, 'resize'], [/time stop/, 'empty-hourglass'], [/control weather/, 'raining'],
  [/prestidigitation/, 'magick-trick'], [/druidcraft/, 'oak-leaf'], [/\bawaken\b/, 'tree-face'], [/blindness/, 'blindfold'], [/\balarm\b/, 'ringing-bell'],
  [/arcane lock/, 'padlock'], [/imprisonment/, 'imprisoned'], [/pass without trace/, 'boot-prints'], [/resilient sphere|globe of invulnerability/, 'bubble-field'],
  [/freedom of movement/, 'breaking-chain'], [/power word stun/, 'stars-stack'], [/vicious mockery/, 'jester-hat'],
];
/** Sorts d'après le type de dégâts lu dans leur texte (« … Fire damage »). */
const DEGATS = { acid: 'acid-blob', cold: 'ice-bolt', fire: 'fireball', force: 'bolt-spell-cast', lightning: 'lightning-arc', necrotic: 'death-skull', poison: 'poison-bottle',
  psychic: 'brain', radiant: 'sun', thunder: 'sonic-boom' };
/** Sorts d'après leur école (`sch`) : une évocation sans dégâts n'est pas une boule de feu. */
const ECOLES = { abjuration: 'shield-reflect', conjuration: 'magic-swirl', divination: 'crystal-eye', enchantment: 'charm', evocation: 'bolt-spell-cast', illusion: 'duality-mask',
  necromancy: 'death-skull', transmutation: 'transform' };

/** Espèces d'après leur nom (anglais ou français). */
const ESPECES = [[/dragonborn|drakéide/, 'dragon-head'], [/dwarf|\bnain/, 'dwarf-face'], [/half-elf|demi-elfe/, 'woman-elf-face'], [/\belf|elfe|eladrin/, 'woman-elf-face'],
  [/gnome/, 'bad-gnome'], [/goliath|giant|géant/, 'giant'], [/halfling|halfelin/, 'croquis/halfelin'], [/half-orc|demi-orc|\borcs?\b/, 'orc-head'],
  [/tiefling|tieffelin/, 'croquis/tieffelin'], [/human|humain/, 'person'], [/aasimar/, 'angel-wings']];
/** Classes (et leurs aptitudes) d'après le nom de la classe : anglais, français ou identifiant. */
const CLASSES = [[/barbarian|barbare|berserker/, 'barbarian'], [/\bbard|barde/, 'lyre'], [/cleric|clerc/, 'holy-symbol'], [/druid/, 'oak-leaf'],
  [/fighter|guerrier|champion|marshal|battle master|maître de guerre/, 'crossed-swords'], [/\bmonk|moine/, 'fist'], [/paladin/, 'templar-shield'],
  [/ranger|rôdeur|\bhunter|chasseur/, 'bow-arrow'], [/rogue|roublard|\bthief|voleur/, 'cloak-dagger'], [/sorcer|ensorceleu/, 'fire-ray'],
  [/warlock|occultiste|\bfiend/, 'pentacle'], [/wizard|magicien|\bmage\b|evoker|évocateur/, 'wizard-face']];
/** Sous-classes d'après leur propre nom : une icône par sous-classe (sinon celle de la classe parente). */
const SOUSCLASSES = [[/berserker/, 'enrage'], [/college of lore|collège du savoir/, 'book-aura'], [/life domain|domaine de la vie/, 'healing'],
  [/circle of the land|cercle de la terre/, 'valley'], [/\bchampion/, 'champions'], [/open hand|paume/, 'palm'], [/oath of devotion|serment de dévotion|dévotion/, 'holy-grail'],
  [/\bhunter|chasseur/, 'crosshair-arrow'], [/\bthief|voleur/, 'snatch'], [/draconic|draconique/, 'dragon-spiral'], [/fiend patron|fiélon/, 'evil-fork'],
  [/evoker|évocat/, 'bolt-spell-cast'], [/battle master|maître de guerre/, 'master-of-arms']];
/** Dons d'après leur nom, puis leur type (`ty`). */
const DONS = [[/\balert|vigilant/, 'awareness'], [/magic initiate|initié à la magie/, 'magic-swirl'], [/savage attacker|attaquant sauvage/, 'saber-slash'],
  [/\bskilled|\bdoué/, 'skills'], [/ability score|amélioration de caractéristique/, 'upgrade'], [/grappler|lutteur/, 'grab'], [/archery|archerie/, 'archery-target'],
  [/\bdefen[cs]e|défense/, 'checked-shield'], [/great weapon|arme lourde|armes à deux mains/, 'two-handed-sword'], [/two-weapon|deux armes/, 'dervish-swords'],
  [/combat prowess/, 'mailed-fist'], [/dimensional travel/, 'portal'], [/boon of fate|\bfate\b/, 'rolling-dices'], [/irresistible offense/, 'piercing-sword'],
  [/spell recall/, 'book-storm'], [/night spirit/, 'shadow-follower'], [/truesight|vision véritable/, 'third-eye'], [/\btough|robuste|costaud/, 'muscle-up'],
  [/mage slayer|tueur de mages/, 'sword-wound'], [/sentinel|sentinelle/, 'watchtower'], [/heavy armor master|maître des armures lourdes/, 'closed-barbute'],
  [/war caster|mage de guerre/, 'magic-shield'], [/\blucky|chanceux/, 'clover'], [/\bhealer|guérisseur/, 'bandage-roll'], [/sharpshooter|tireur d'élite/, 'crosshair-arrow']];
const TYPES_DONS = [[/fighting[- ]style|style de combat/, 'crossed-swords'], [/epic[- ]boon|faveur épique/, 'laurel-crown']];
/** Historiques d'après leur nom (anglais ou français). */
const HISTORIQUES = [[/acolyte/, 'prayer'], [/criminal|criminel/, 'robber-mask'], [/\bsage\b/, 'philosopher-bust'], [/soldier|soldat/, 'spartan-helmet'],
  [/farmer|fermier|paysan/, 'farmer'], [/\bguide\b/, 'compass'], [/noble/, 'crown'], [/sailor|\bmarin\b/, 'anchor'], [/artisan/, 'anvil'], [/charlatan/, 'card-joker'],
  [/entertainer|\bartiste/, 'jester-hat'], [/hermit|ermite/, 'hood'], [/merchant|marchand/, 'shop'], [/scribe/, 'quill-ink'], [/wayfarer|vagabond|voyageur/, 'walking-boot'],
  [/\bguard|garde/, 'visored-helm']];
/** États (conditions) d'après leur nom. */
const ETATS = [[/blind/, 'blindfold'], [/charm/, 'charm'], [/deaf/, 'hearing-disabled'], [/exhaust/, 'tired-eye'], [/frighten/, 'terror'], [/grappl/, 'grab'], [/incapacit/, 'knockout'],
  [/invisib/, 'invisible'], [/paralyz/, 'invisible-face'], [/petrif/, 'stone-bust'], [/poison/, 'poison-bottle'], [/prone/, 'falling'], [/restrain/, 'manacles'], [/stun/, 'stars-stack'],
  [/unconscious/, 'sleepy'], [/bloodied/, 'bleeding-wound'], [/concentrat/, 'concentration-orb']];
/** Icône de chaque genre de fiche, en dernier recours (toute fiche a une icône). */
export const ICONES_GENRES = Object.freeze({ sort: 'spell-book', monstre: 'paw', objet: 'crystal-ball', equipement: 'knapsack', glossaire: 'bookmarklet', action: 'run', etat: 'heart-beats',
  regle: 'scroll-unfurled', outil: 'toolbox', aptitude: 'upgrade', sousclasse: 'upgrade', don: 'laurel-crown', espece: 'person', historique: 'scroll-quill', maitrise: 'sword-clash',
  propriete: 'sword-spin', poison: 'poison-bottle', classe: 'upgrade' });

const bas = (s) => String(s || '').toLowerCase().replace(/[’']/g, "'");
/** Nom cherché : anglais puis français (« owlbear | hibours ») ; le nom seul si la fiche n'a pas de nom français. */
const nomDe = (rec) => { const n = bas(rec?.n || rec?.name); const fr = bas(rec?.fr); return fr && fr !== n ? `${n} | ${fr}` : n; };
const premier = (regles, s) => { for (const [re, ic] of regles) if (re.test(s)) return ic; return null; };
const classeDe = (rec) => bas(rec?.cls);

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
  // une sous-classe a son icône propre, sinon celle de sa classe parente (contenu maison : « Guerrier », « fighter »…)
  else if (kind === 'sousclasse') ic = premier(SOUSCLASSES, nom) || premier(CLASSES, classeDe(rec)) || premier(CLASSES, nom);
  else if (kind === 'aptitude') ic = premier(CLASSES, classeDe(rec)) || premier(CLASSES, nom);
  else if (kind === 'don') ic = premier(DONS, nom) || premier(TYPES_DONS, bas(rec?.ty));
  else if (kind === 'historique') ic = premier(HISTORIQUES, nom);
  else if (kind === 'etat') ic = premier(ETATS, nom);
  else if (kind === 'poison') ic = 'poison-bottle';
  return ic || ICONES_GENRES[kind] || 'scroll-unfurled';
}

/** Toutes les icônes que ces correspondances peuvent donner (scripts/icones.mjs les copie, les tests vérifient). */
export function iconesCitees() {
  /** @type {Set<string>} */
  const s = new Set(Object.values(ICONES_GENRES));
  for (const l of [MONSTRES, OBJETS, EQUIPEMENT, SORTS, ESPECES, CLASSES, SOUSCLASSES, DONS, TYPES_DONS, HISTORIQUES, ETATS]) for (const [, ic] of l) s.add(String(ic));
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

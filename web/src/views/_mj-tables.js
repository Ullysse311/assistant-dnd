/* Générateurs du MJ : tables aléatoires ORIGINALES, hors ligne, écrites nativement en français et en anglais
   (pas de traduction mot à mot, pas de contenu sous droits). Logique pure (sans DOM) : testée par test/web/mj.test.js.
   generate(kind, lang, rng) → { title, body, type, data } ; type = type d'entrée proposé à l'enregistrement. */

export const KINDS = ['npc', 'tavern', 'rumor', 'treasure'];
/** Type d'entrée créé quand on enregistre un résultat (fiche privée). */
export const ENTRY_TYPE = { npc: 'npc', tavern: 'place', rumor: 'rumor', treasure: 'item' };

// prénoms inventés, sans accents (lisibles dans les deux langues)
const FIRST = ['Aldra', 'Bertil', 'Corwen', 'Dagny', 'Elric', 'Fenna', 'Garrow', 'Hesta', 'Ivo', 'Jorund', 'Kestra', 'Lorcan', 'Maelis', 'Nerys', 'Osric',
  'Perrin', 'Quilla', 'Rhosyn', 'Sabine', 'Tamsin', 'Ulric', 'Vesna', 'Wendel', 'Yorick', 'Zora', 'Anouk', 'Bastien', 'Clotaire', 'Doriane', 'Eudes',
  'Faustine', 'Gaspard', 'Hermine', 'Isolde', 'Jehan', 'Lothaire', 'Mahaut', 'Oriane', 'Thibalt', 'Ysolde'];

const T = {
  en: {
    surname: ['Ashcombe', 'Coldwater', 'Dunmore', 'Fairweather', 'Grimsby', 'Hollowell', 'Ironvale', 'Larkspur', 'Mournwood', 'Oakhart', 'Pennywhistle',
      'Quickfoot', 'Ravensworth', 'Saltmarsh', 'Thistledown', 'Underbough', 'Vintner', 'Whitlock', 'Yarrow', 'Brackenridge', 'Copperkettle', 'Duskmantle'],
    job: ['ferryman', 'candle-maker', 'retired soldier', 'temple scribe', 'rat-catcher', 'herbalist', 'toll keeper', 'beekeeper', 'cartographer',
      'fence for stolen goods', 'stable hand', 'glassblower', 'gravedigger', 'lamplighter', 'moneylender', 'tanner', 'wandering tinker', 'falconer',
      'washer at the river', 'ship’s cook without a ship'],
    trait: ['hums when lying', 'never sits with their back to a door', 'collects teeth', 'asks questions instead of answering them', 'owes money to half the town',
      'smells faintly of smoke', 'laughs far too loudly', 'can secretly read', 'keeps a tame crow', 'quotes a long-forgotten poet', 'is terrified of horses',
      'bites every coin to test it', 'always has a cold', 'talks endlessly about a cousin’s wedding', 'pretends to be hard of hearing', 'counts things under their breath'],
    npcLine: (name, job, trait) => ({ title: name, body: `${cap(job)} who ${trait}.` }),
    tavernAdj: ['Sleeping', 'Drunken', 'Gilded', 'Crooked', 'Laughing', 'Rusty', 'Wandering', 'Silent', 'Three-Legged', 'Lucky', 'Soggy', 'Howling', 'Blind', 'Copper', 'Hungry'],
    tavernNoun: ['Goose', 'Lantern', 'Badger', 'Anchor', 'Kettle', 'Mule', 'Crown', 'Boot', 'Owl', 'Barrel', 'Wyvern', 'Candle', 'Herring', 'Ram', 'Fiddle'],
    tavernSpecial: ['turnip stew that nobody admits to liking', 'a cellar that floods every spring', 'a bard who only knows one song', 'a dartboard pinned with old wanted posters',
      'a parrot that swears in three languages', 'cider strong enough to strip paint', 'a fireplace big enough to roast an ox', 'a back room for card games',
      'a landlady who remembers every debt', 'rooms that are suspiciously cheap', 'a well in the middle of the common room', 'a cat that sleeps on the money box'],
    tavern: (adj, noun, special, keeper) => ({ title: `The ${adj} ${noun}`, body: `Known for ${special}. Kept by ${keeper}.` }),
    tavernPair: (a, b) => `The ${a} and ${b}`,
    who: ['A tipsy miner', 'The miller’s daughter', 'A pilgrim with only one boot', 'A guard coming off night watch', 'A tinker from the south', 'Two fishermen, arguing',
      'A temple acolyte', 'The blacksmith’s widow', 'A child selling apples', 'A drover covered in mud'],
    what: ['a light moves on the water at midnight', 'the old well has started to sing', 'wolves were seen walking on their hind legs',
      'a stranger paid for a round with coins nobody recognises', 'the bridge toll doubled overnight, on nobody knows whose orders',
      'a wagon left the mine loaded and arrived empty', 'drowned chapel bells ring at low tide', 'someone is buying every candle in town',
      'a hermit has been leaving maps on doorsteps', 'a scarecrow moved between dawn and dusk', 'the ravens have stopped nesting in the bell tower',
      'a sealed barrel washed ashore with a living voice inside'],
    where: ['near the old mill', 'out on the salt flats', 'along the north road', 'at the ruined watchtower', 'deep in the fens', 'in the cliff caves',
      'at the crossroads shrine', 'by the abandoned quarry', 'under the stone bridge', 'behind the tannery'],
    rumor: (who, what, where) => ({ title: cap(`${what} ${where}`), body: `${who} swears that ${what} ${where}.` }),
    truth: { true: 'True', false: 'False', half: 'Half true' },
    truthLine: (x) => `GM only: ${x}.`,
    treasure: ['a tin locket holding a lock of red hair', 'a brass key with no teeth', 'a pouch of seven polished river stones', 'a wooden die with a 7 painted on every face',
      'a silver thimble engraved with a ship', 'a half-burnt letter sealed with green wax', 'a bone whistle that makes no sound', 'a map of a village that does not exist',
      'a jar of honey that never crystallises', 'a glass eye that is always warm', 'a deck of cards missing all the kings', 'a ring carved from a single acorn',
      'a comb with three teeth missing', 'a pressed flower that smells of rain', 'a copper coin stamped with an unknown face', 'a tiny bell that rings only indoors'],
    treasureLine: (what, value) => ({ title: cap(what), body: `Worth about ${value}.` }),
    coin: { gp: 'gp', sp: 'sp', cp: 'cp' },
  },
  fr: {
    surname: ['Bellecombe', 'Courtepaille', 'Dorval', 'Fauconnier', 'Lamarre', 'Malbec', 'Peyrol', 'Rochefort', 'Sauveterre', 'Valmont', 'Verdier', 'Corbel',
      'Duroc', 'Brisebois', 'Chantepie', 'Mortelune', 'Grisolles', 'Hautecour', 'Pierrefeu', 'Vieillecombe', 'Boisrouge', 'Tournevent'],
    job: ['passeur', 'ciergier', 'vieux soldat', 'scribe du temple', 'chasseur de rats', 'herboriste', 'péager', 'apiculteur', 'cartographe', 'receleur',
      'palefrenier', 'souffleur de verre', 'fossoyeur', 'allumeur de lanternes', 'usurier', 'tanneur', 'rétameur ambulant', 'fauconnier', 'blanchisseur au lavoir',
      'cuisinier de bord sans navire'],
    trait: ['fredonne quand il ment', 'ne s’assoit jamais dos à une porte', 'collectionne les dents', 'répond aux questions par d’autres questions',
      'doit de l’argent à tout le quartier', 'sent vaguement la fumée', 'rit beaucoup trop fort', 'sait lire en cachette', 'garde un corbeau apprivoisé',
      'cite un poète oublié', 'a une peur bleue des chevaux', 'mord chaque pièce pour la vérifier', 'renifle sans arrêt', 'parle sans fin du mariage de sa cousine',
      'fait mine de ne rien entendre', 'compte tout à voix basse'],
    npcLine: (name, job, trait) => ({ title: name, body: `${cap(job)} qui ${trait}.` }),
    // noms de taverne : genre et élision pour accorder l'adjectif et l'article
    tavernNounFr: [['Oie', 'f', 1], ['Lanterne', 'f'], ['Blaireau', 'm'], ['Ancre', 'f', 1], ['Chaudron', 'm'], ['Mulet', 'm'], ['Couronne', 'f'], ['Botte', 'f'],
      ['Hibou', 'm'], ['Tonneau', 'm'], ['Vouivre', 'f'], ['Chandelle', 'f'], ['Hareng', 'm'], ['Bélier', 'm'], ['Violon', 'm']],
    tavernAdjFr: [['endormi', 'endormie'], ['ivre', 'ivre'], ['doré', 'dorée'], ['tordu', 'tordue'], ['rieur', 'rieuse'], ['rouillé', 'rouillée'], ['errant', 'errante'],
      ['muet', 'muette'], ['boiteux', 'boiteuse'], ['chanceux', 'chanceuse'], ['trempé', 'trempée'], ['hurlant', 'hurlante'], ['aveugle', 'aveugle'], ['cuivré', 'cuivrée'], ['affamé', 'affamée']],
    tavernSpecial: ['son ragoût de navets que personne n’avoue aimer', 'sa cave inondée à chaque printemps', 'son barde qui ne connaît qu’une chanson',
      'sa cible de fléchettes couverte de vieux avis de recherche', 'son perroquet qui jure en trois langues', 'son cidre à décaper les volets',
      'sa cheminée où rôtirait un bœuf entier', 'son arrière-salle pour les parties de cartes', 'sa patronne qui n’oublie aucune ardoise',
      'ses chambres étrangement bon marché', 'le puits au milieu de la grande salle', 'son chat qui dort sur la caisse'],
    tavern: (name, special, keeper) => ({ title: name, body: `Connue pour ${special}. Tenue par ${keeper}.` }),
    who: ['Un mineur éméché', 'La fille du meunier', 'Un pèlerin qui n’a plus qu’une botte', 'Un garde qui sort de sa ronde de nuit', 'Un rétameur venu du sud',
      'Deux pêcheurs en pleine dispute', 'Une acolyte du temple', 'La veuve du forgeron', 'Une gamine qui vend des pommes', 'Un bouvier couvert de boue'],
    what: ['une lumière glisse sur l’eau à minuit', 'le vieux puits s’est mis à chanter', 'des loups marchent debout sur leurs pattes arrière',
      'un inconnu a payé sa tournée avec des pièces que personne ne reconnaît', 'le péage du pont a doublé dans la nuit, sur ordre de on ne sait qui',
      'un chariot est parti plein de la mine et arrivé vide', 'les cloches d’une chapelle engloutie sonnent à marée basse', 'quelqu’un achète toutes les chandelles de la ville',
      'un ermite dépose des cartes sur le pas des portes', 'un épouvantail a changé de place entre l’aube et le soir', 'les corbeaux ne nichent plus dans le clocher',
      'un tonneau scellé s’est échoué, et une voix parle dedans'],
    where: ['près du vieux moulin', 'sur les marais salants', 'le long de la route du nord', 'à la tour de guet en ruine', 'au fond des tourbières', 'dans les grottes de la falaise',
      'au calvaire du carrefour', 'à la carrière abandonnée', 'sous le pont de pierre', 'derrière la tannerie'],
    rumor: (who, what, where) => ({ title: cap(`${what} ${where}`), body: `${who} jure qu${/^[aeiouyéèêh]/i.test(what) ? '’' : 'e '}${what} ${where}.` }),
    truth: { true: 'Vraie', false: 'Fausse', half: 'À moitié vraie' },
    truthLine: (x) => `Pour le MJ seulement : ${x.toLowerCase()}.`,
    treasure: ['un médaillon d’étain contenant une mèche de cheveux roux', 'une clé de laiton sans dents', 'une bourse de sept galets polis', 'un dé de bois avec un 7 peint sur chaque face',
      'un dé à coudre en argent gravé d’un navire', 'une lettre à moitié brûlée, scellée de cire verte', 'un sifflet en os qui ne produit aucun son', 'la carte d’un village qui n’existe pas',
      'un pot de miel qui ne cristallise jamais', 'un œil de verre toujours tiède', 'un jeu de cartes sans aucun roi', 'une bague taillée dans un seul gland',
      'un peigne auquel il manque trois dents', 'une fleur séchée qui sent la pluie', 'une pièce de cuivre frappée d’un visage inconnu', 'une clochette qui ne sonne qu’à l’intérieur'],
    treasureLine: (what, value) => ({ title: cap(what), body: `Vaut environ ${value}.` }),
    coin: { gp: 'po', sp: 'pa', cp: 'pc' },
  },
};

function cap(s) { const x = String(s || ''); return x ? x[0].toUpperCase() + x.slice(1) : x; }
/** Générateur pseudo-aléatoire reproductible (tests) : mulberry32. */
export function seeded(seed = 1) {
  let a = seed >>> 0;
  return () => { a += 0x6d2b79f5; let r = Math.imul(a ^ (a >>> 15), 1 | a); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
}
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length) % arr.length];

function npcName(L, rng) { return `${pick(FIRST, rng)} ${pick(L.surname, rng)}`; }
/** Nom de PNJ seul (marchand, aubergiste…), dans la langue voulue. */
export const personName = (lang = 'fr', rng = Math.random) => npcName(T[lang === 'en' ? 'en' : 'fr'], rng);

function frTavernName(L, rng) {
  const [n, g, el] = pick(L.tavernNounFr, rng);
  const [am, af] = pick(L.tavernAdjFr, rng);
  const adj = g === 'f' ? af : am;
  const art = el ? 'À l’' : g === 'f' ? 'À la ' : 'Au ';
  return `${art}${n} ${adj}`;
}

/** Un résultat. lang : 'fr' | 'en'. rng : () → [0,1). */
export function generate(kind, lang = 'fr', rng = Math.random) {
  const L = T[lang === 'en' ? 'en' : 'fr'];
  let out;
  switch (kind) {
    case 'npc': {
      out = L.npcLine(npcName(L, rng), pick(L.job, rng), pick(L.trait, rng));
      out.data = { tags: ['generated'], attitude: '' };
      break;
    }
    case 'tavern': {
      const keeper = npcName(L, rng);
      if (lang === 'en') {
        const title = rng() < 0.25 ? L.tavernPair(pick(L.tavernNoun, rng), pick(L.tavernNoun, rng)) : null;
        out = L.tavern(pick(L.tavernAdj, rng), pick(L.tavernNoun, rng), pick(L.tavernSpecial, rng), keeper);
        if (title) out.title = title;
      } else out = L.tavern(frTavernName(L, rng), pick(L.tavernSpecial, rng), keeper);
      out.data = { tags: ['generated', 'tavern'] };
      break;
    }
    case 'rumor': {
      out = L.rumor(pick(L.who, rng), pick(L.what, rng), pick(L.where, rng));
      const truth = pick(['true', 'false', 'half'], rng);
      out.truth = L.truth[truth];
      out.body += `\n\n_${L.truthLine(L.truth[truth])}_`;
      out.data = { tags: ['generated'], status: 'open', truth };
      break;
    }
    case 'treasure': {
      const r = rng();
      const value = r < 0.45 ? `${1 + Math.floor(rng() * 9)} ${L.coin.sp}` : r < 0.9 ? `${1 + Math.floor(rng() * 10)} ${L.coin.gp}` : `${10 + 5 * Math.floor(rng() * 9)} ${L.coin.gp}`;
      out = L.treasureLine(pick(L.treasure, rng), value);
      out.data = { tags: ['generated', 'trinket'], value };
      break;
    }
    default: throw new Error('unknown generator: ' + kind);
  }
  return { kind, type: ENTRY_TYPE[kind], ...out };
}
/** Plusieurs résultats distincts (titres différents). */
export function generateMany(kind, lang, n = 5, rng = Math.random) {
  const out = [];
  const seen = new Set();
  for (let i = 0; i < n * 6 && out.length < n; i++) {
    const r = generate(kind, lang, rng);
    if (seen.has(r.title)) continue;
    seen.add(r.title);
    out.push(r);
  }
  return out;
}
/** Tailles des tables (vérifiées par les tests : chaque langue a sa propre matière). */
export const TABLE_SIZES = Object.fromEntries(Object.entries(T).map(([l, x]) => [l, Object.fromEntries(Object.entries(x).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length]))]));

/* Rencontres aléatoires (MJ) : logique pure (sans DOM), testée par test/web/rencontres-aleatoires.test.js ; 4.3 : partagée
   avec le serveur (peupler un donjon, services/peuplement.js), réexportée par views/_mj-random.js.
   - Milieux : classement ORIGINAL du Grimoire, déduit du nom anglais, du type et des vitesses de chaque créature (les
     données SRD n'indiquent pas d'habitat) ; une créature peut vivre dans plusieurs milieux.
   - Tirage dans le budget d'XP 2024 du groupe (table du SRD 5.2.1, _mj-enc.js) : une difficulté donne une fenêtre
     d'XP (faible : jusqu'au budget « Low », modérée : jusqu'à « Moderate », élevée : jusqu'à « High ») et le tirage
     choisit une forme (créature seule, groupe de créatures identiques, chef et sa suite) qui y tient.
   generate({ monsters, env, budget, level, difficulty }, rng) → { lines: [{ srd, name, count, hp, ac }], xp, pattern } | null */

export const ENVIRONMENTS = ['any', 'forest', 'grassland', 'hills', 'mountain', 'swamp', 'desert', 'arctic', 'coast', 'underwater', 'underdark', 'urban', 'dungeon', 'planar'];
export const DIFFICULTIES = ['low', 'moderate', 'high'];
export const PATTERNS = ['solo', 'pack', 'leader'];
export const MAX_CREATURES = 8;

// nom anglais → milieux (première correspondance de chaque ligne ; plusieurs lignes peuvent s'appliquer)
/** @type {[RegExp, string[]][]} */
const KEYWORDS = [
  [/\b(polar|ice|frost|winter|white dragon|yeti|mammoth|remorhaz|saber-toothed|arctic)\b/i, ['arctic']],
  [/\b(camel|jackal|vulture|scorpion|desert|blue dragon|brass dragon|mummy|lamia|sphinx|androsphinx|gynosphinx|dust mephit|sand)\b/i, ['desert']],
  [/\b(crocodile|frog|toad|lizardfolk|black dragon|hag|shambling|swamp|bog|will-o'-wisp|hydra|mire|lizard)\b/i, ['swamp']],
  [/\b(shark|octopus|reef|quipper|sahuagin|merfolk|merrow|kraken|plesiosaurus|orca|killer whale|water elemental|dragon turtle|seahorse|hippocampus|sea hag|eel)\b/i, ['underwater', 'coast']],
  [/\b(crab|bronze dragon|harpy|pteranodon|pirate|sea|gull|turtle)\b/i, ['coast']],
  [/\b(wolf|owlbear|dryad|treant|sprite|pixie|satyr|centaur|elk|deer|boar|bear|panther|green dragon|blink dog|ape|unicorn|spider|ettercap|tiger|badger|weasel|stirge|feral|owl|wood|druid|awakened|pseudodragon|faerie|dryad)\b/i, ['forest']],
  [/\b(lion|horse|pony|hyena|gnoll|ankheg|bulette|gold dragon|axe beak|wereboar|rhinoceros|elephant|triceratops|tyrannosaurus|velociraptor|hawk|mule|centaur|wild warrior)\b/i, ['grassland']],
  [/\b(goblin|hobgoblin|bugbear|ogre|hill giant|wyvern|griffon|hippogriff|copper dragon|worg|ettin|orc|troll|werewolf|giant goat|boar|bandit)\b/i, ['hills']],
  [/\b(red dragon|silver dragon|stone giant|cloud giant|storm giant|frost giant|fire giant|roc|eagle|goat|manticore|chimera|basilisk|gargoyle|azer|cockatrice|peryton|griffon|wyvern|salamander|magma)\b/i, ['mountain']],
  [/\b(drow|duergar|deep gnome|hook horror|grick|darkmantle|cloaker|roper|piercer|myconid|mycolid|purple worm|umber|aboleth|chuul|otyugh|gibbering|grimlock|xorn|phase spider|shrieker|violet fungus|spore|kuo|troglodyte|bat)\b/i, ['underdark']],
  [/\b(guard|noble|commoner|thug|spy|assassin|cultist|priest|knight|veteran|mage|acolyte|bandit|wererat|rat|imp|doppelganger|vampire|ghoul|ghast|gladiator|scout|archmage|berserker|mastiff|cat|raven|pickpocket|tough|warrior|apprentice|alchemist|bard|vampire spawn|thrall)\b/i, ['urban']],
  [/\b(skeleton|zombie|ghoul|wight|wraith|specter|lich|mimic|gelatinous|ooze|pudding|jelly|animated|golem|gargoyle|minotaur|kobold|rust monster|flying sword|rug of smothering|shadow|shield guardian|homunculus|death dog|mummy|ghost|helmed|carrion|basilisk|medusa|cube)\b/i, ['dungeon']],
];
// type (premier mot significatif) → milieux par défaut, quand le nom ne dit rien
const TYPE_DEFAULT = {
  fiend: ['planar'], celestial: ['planar'], elemental: ['planar'], aberration: ['underdark'], ooze: ['dungeon', 'underdark'],
  construct: ['dungeon', 'urban'], undead: ['dungeon', 'swamp'], fey: ['forest'], plant: ['forest', 'swamp'], dragon: ['mountain'],
  giant: ['hills', 'mountain'], beast: ['forest', 'grassland'], monstrosity: ['hills', 'forest'], humanoid: ['urban', 'grassland'],
};

const typeKey = (ty) => {
  const t = String(ty || '').toLowerCase();
  return Object.keys(TYPE_DEFAULT).find((k) => t.includes(k)) || '';
};

/** Milieux d'une créature (Set). Une créature aquatique sans vitesse au sol vit sous l'eau. */
export function habitatsOf(m) {
  const out = new Set();
  const name = String(m?.n || '');
  for (const [re, envs] of KEYWORDS) if (re.test(name)) for (const e of envs) out.add(e);
  const spd = String(m?.spd || '');
  const walk = Number((/^(\d+)\s*ft/.exec(spd) || [])[1] ?? 30);
  if (/swim/i.test(spd) && walk <= 10) { out.add('underwater'); out.add('coast'); }
  if (!out.size) for (const e of TYPE_DEFAULT[typeKey(m?.ty)] || ['dungeon']) out.add(e);
  return out;
}

/** Créatures d'un milieu (« any » : toutes), avec des XP. */
export function poolFor(monsters, env = 'any') {
  return (Array.isArray(monsters) ? monsters : []).filter((m) => m && m.id && Number(m.xp) > 0 && !m.statsHidden && (env === 'any' || habitatsOf(m).has(env)));
}

/** Fenêtre d'XP [lo, hi] d'une difficulté pour un budget { low, moderate, high } (fenêtres disjointes). */
export function windowOf(budget, diff = 'moderate') {
  if (!budget) return null;
  if (diff === 'low') return [Math.round(budget.low * 0.4), budget.low];
  if (diff === 'high') return [budget.moderate + 1, budget.high];
  return [budget.low + 1, budget.moderate];
}

const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
const rint = (a, b, rng) => a + Math.floor(rng() * (b - a + 1));
const line = (m, count) => ({ srd: m.id, name: m.n, count, hp: m.hp, ac: m.ac });

function attempt(pool, lo, hi, pattern, rng, level) {
  // pas de créature seule dont le FP dépasse de loin le niveau du groupe (une seule attaque pourrait tuer)
  const capCr = Math.max(1, level + 3);
  const usable = pool.filter((m) => Number(m.cr) <= capCr);
  if (pattern === 'solo') {
    const c = usable.filter((m) => m.xp >= lo && m.xp <= hi);
    return c.length ? [line(pick(c, rng), 1)] : null;
  }
  if (pattern === 'pack') {
    const c = usable.filter((m) => m.xp * 2 <= hi && Math.floor(hi / m.xp) >= Math.max(2, Math.ceil(lo / m.xp)));
    if (!c.length) return null;
    const m = pick(c, rng);
    const nmin = Math.max(2, Math.ceil(lo / m.xp));
    const nmax = Math.min(MAX_CREATURES, Math.floor(hi / m.xp));
    return nmin <= nmax ? [line(m, rint(nmin, nmax, rng))] : null;
  }
  // chef et sa suite : un chef qui pèse entre le tiers et les trois quarts du plafond, puis 2+ créatures plus faibles
  // du même milieu (de même type de préférence)
  const leaders = usable.filter((m) => m.xp >= hi * 0.3 && m.xp <= hi * 0.75);
  if (!leaders.length) return null;
  const L = pick(leaders, rng);
  const rest = hi - L.xp;
  // la suite vit au même endroit que le chef (utile en « tous milieux »)
  const home = habitatsOf(L);
  const minions = usable.filter((m) => m.id !== L.id && m.xp * 2 <= rest && Number(m.cr) < Number(L.cr) && [...habitatsOf(m)].some((e) => home.has(e)));
  if (!minions.length) return null;
  const kin = minions.filter((m) => typeKey(m.ty) && typeKey(m.ty) === typeKey(L.ty));
  const M = pick(kin.length && rng() < 0.7 ? kin : minions, rng);
  const kmin = Math.max(2, Math.ceil(Math.max(0, lo - L.xp) / M.xp));
  const kmax = Math.min(MAX_CREATURES - 1, Math.floor(rest / M.xp));
  return kmin <= kmax ? [line(L, 1), line(M, rint(kmin, kmax, rng))] : null;
}

export function generate({ monsters = [], env = 'any', budget = null, level = 1, difficulty = 'moderate' } = {}, rng = Math.random) {
  const w = windowOf(budget, DIFFICULTIES.includes(difficulty) ? difficulty : 'moderate');
  if (!w) return null;
  const [lo, hi] = w;
  const pool = poolFor(monsters, ENVIRONMENTS.includes(env) ? env : 'any');
  if (!pool.length) return null;
  for (let i = 0; i < 300; i++) {
    const pattern = pick(['solo', 'pack', 'pack', 'leader', 'leader'], rng);
    const lines = attempt(pool, lo, hi, pattern, rng, Math.max(1, Number(level) || 1));
    if (!lines) continue;
    const xp = lines.reduce((a, l) => a + l.count * (pool.find((m) => m.id === l.srd)?.xp || 0), 0);
    if (xp >= lo && xp <= hi) return { lines, xp, pattern };
  }
  return null;
}

// Synergies (v2) : ce que mes alliés présents apportent à mon personnage, déduit de leurs fiches (classe, sous-classe, espèce, sorts).
// Pur et sans dépendance : utilisé par le client (module « Synergies ») et par l'IA. Heuristiques, pas des règles : le MJ tranche.

/** Capacités repérées. Chaque capacité : libellés FR/EN, et pour qui elle compte le plus (classes intéressées, ou '*'). */
export const CAPS = {
  healer: { fr: 'Soigne (sorts ou imposition des mains)', en: 'Heals (spells or Lay on Hands)', for: ['*'] },
  revive: { fr: 'Peut relever un allié à 0 PV à distance (Healing Word)', en: 'Can pick up a downed ally at range (Healing Word)', for: ['*'] },
  darkvision: { fr: 'Voit dans le noir', en: 'Has Darkvision', for: ['*'] },
  frontliner: { fr: 'Se bat au contact : un ennemi à côté de lui = Sneak Attack possible', en: 'Fights in melee: an enemy next to them enables Sneak Attack', for: ['rogue'] },
  advantage: { fr: 'Donne l’avantage contre une cible (Faerie Fire, Prone au corps à corps, Restrained, Help…)', en: 'Grants advantage against a target (Faerie Fire, Prone in melee, Restrained, Help…)', for: ['rogue', 'fighter', 'barbarian', 'monk', 'paladin', 'ranger'] },
  bless: { fr: 'Bless / Guidance : un dé en plus sur tes jets', en: 'Bless / Guidance: an extra die on your rolls', for: ['*'] },
  inspiration: { fr: 'Inspiration bardique : un dé à ajouter à un jet', en: 'Bardic Inspiration: a die to add to a roll', for: ['*'] },
  control: { fr: 'Contrôle (immobiliser, faire tomber, ralentir)', en: 'Control (restrain, knock prone, slow)', for: ['*'] },
  scout: { fr: 'Éclaireur, pisteur ou survie', en: 'Scout, tracker or survival', for: ['*'] },
  ranged: { fr: 'Attaque à distance', en: 'Ranged attacker', for: ['wizard', 'sorcerer', 'warlock'] },
  tank: { fr: 'Encaisse et protège (CA ou PV élevés)', en: 'Tanks and protects (high AC or HP)', for: ['wizard', 'sorcerer', 'warlock', 'bard', 'rogue'] },
  utility: { fr: 'Magie utilitaire (Detect Magic, Dispel, rituels)', en: 'Utility magic (Detect Magic, Dispel, rituals)', for: ['*'] },
  aura: { fr: 'Aura de protection (bonus aux sauvegardes à proximité)', en: 'Aura of Protection (save bonus nearby)', for: ['*'] },
};

const BY_CLASS = {
  barbarian: ['frontliner', 'tank'], fighter: ['frontliner', 'tank'], paladin: ['frontliner', 'tank', 'healer'], monk: ['frontliner', 'advantage'],
  cleric: ['healer', 'revive', 'bless'], druid: ['healer', 'advantage', 'control', 'scout'], bard: ['inspiration', 'healer', 'revive', 'control', 'advantage'],
  ranger: ['scout', 'ranged'], rogue: ['scout'], sorcerer: ['ranged', 'control'], warlock: ['ranged', 'control'], wizard: ['ranged', 'control', 'utility'],
};
const BY_SUBCLASS = {
  'warrior-of-the-open-hand': ['advantage', 'control'], 'circle-of-the-shepherd': ['healer'], 'college-of-glamour': ['control'],
  'gloom-stalker': ['darkvision', 'scout'], 'aberrant-sorcery': ['control'], 'oath-of-the-noble-genies': ['frontliner'],
  'life-domain': ['healer'], 'battle-master': ['advantage', 'control'],
};
// le Goliath n'a pas Darkvision dans le SRD 5.2.1 (p. 85-86, audit B8)
const DARKVISION = ['dwarf', 'elf', 'gnome', 'orc', 'tiefling', 'dragonborn', 'drow', 'half-elf', 'half-orc', 'aasimar'];
const SPELLS = { 'faerie-fire': 'advantage', 'bless': 'bless', 'guidance': 'bless', 'healing-word': 'revive', 'cure-wounds': 'healer', 'hold-person': 'control', 'web': 'control', 'entangle': 'control', 'sleep': 'control', 'detect-magic': 'utility', 'dispel-magic': 'utility', 'command': 'control', 'pass-without-trace': 'scout', 'darkvision': 'darkvision', 'aid': 'healer', 'mass-healing-word': 'revive' };

const slug = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Capacités d'une fiche (accepte des fiches partielles). */
export function capabilities(sheet = {}) {
  const caps = new Set();
  for (const c of sheet.classes || []) {
    for (const k of BY_CLASS[slug(c.id)] || []) caps.add(k);
    for (const k of BY_SUBCLASS[slug(c.subclass)] || []) caps.add(k);
    if (slug(c.id) === 'paladin' && Number(c.level) >= 6) caps.add('aura');
  }
  if (DARKVISION.some((s) => slug(sheet.species).includes(s))) caps.add('darkvision');
  for (const sp of [...(sheet.spells?.known || []), ...(sheet.spells?.prepared || []), ...(Array.isArray(sheet.spells) ? sheet.spells : [])]) {
    const k = SPELLS[slug(sp?.id || sp?.name || sp)];
    if (k) caps.add(k);
  }
  if (Number(sheet.ac) >= 18 || (Number(sheet.hp?.max) >= 12 * Math.max(1, Number(sheet.level) || 1))) caps.add('tank');
  return [...caps];
}

/**
 * Pour mon personnage et des alliés ({ id, name, sheet }), liste « qui m'apporte quoi », les apports pertinents pour ma classe d'abord.
 * @returns {{ list: { cap: any, fr: any, en: any, allies: string[], relevant: boolean }[], missing: any[] }}
 */
export function synergiesFor(me, allies) {
  const myClasses = (me?.sheet?.classes || []).map((c) => slug(c.id));
  const mine = new Set(capabilities(me?.sheet || {}));
  const byCap = new Map();
  for (const a of allies || []) {
    if (!a?.sheet || a.id === me?.id) continue;
    for (const k of capabilities(a.sheet)) {
      if (!byCap.has(k)) byCap.set(k, []);
      byCap.get(k).push(a.name);
    }
  }
  const out = [];
  for (const [cap, names] of byCap) {
    const def = CAPS[cap];
    if (!def) continue;
    const relevant = def.for.includes('*') ? !mine.has(cap) || cap === 'healer' : def.for.some((c) => myClasses.includes(c));
    out.push({ cap, fr: def.fr, en: def.en, allies: names, relevant });
  }
  // ce qui manque au groupe (personne ne l'apporte, ni moi)
  const missing = ['healer', 'darkvision', 'scout'].filter((k) => !byCap.has(k) && !mine.has(k)).map((cap) => ({ cap, fr: CAPS[cap].fr, en: CAPS[cap].en }));
  out.sort((x, y) => Number(y.relevant) - Number(x.relevant) || y.allies.length - x.allies.length);
  return { list: out, missing };
}

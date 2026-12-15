/* Trésor selon le facteur de puissance (FP) : logique pure (sans DOM), testée par test/web/tresor.test.js ; 4.3 : partagée
   avec le serveur (peupler un donjon, services/peuplement.js), réexportée par views/_tresor-logic.js.
   Tables ORIGINALES écrites pour le Grimoire (montants, chances, gemmes, objets d'art), natives en français et en
   anglais ; aucune table d'un livre. Les objets magiques sont tirés des objets de la version de règles de la campagne
   et du contenu maison (fiches au format srd-objets.json : { id, n, fr, rar, att }).

   roll({ band, kind, items, lang }, rng) → { band, kind, coins: { cp, sp, ep, gp, pp }, gems: [{ name, value }],
   art: [{ name, value }], magic: [{ id, n, fr, rar, hb }], total } ; total = valeur en po des pièces, gemmes et objets d'art. */

export const BANDS = ['0-4', '5-10', '11-16', '17+'];
export const KINDS = ['individual', 'hoard'];
export const COINS = ['pp', 'gp', 'ep', 'sp', 'cp'];
const GP = { cp: 0.01, sp: 0.1, ep: 0.5, gp: 1, pp: 10 };

/** Tranche de FP d'un facteur de puissance (nombre, « 1/2 »…). */
export function bandOf(cr) {
  const n = typeof cr === 'string' && cr.includes('/') ? Number(cr.split('/')[0]) / Number(cr.split('/')[1]) : Number(cr);
  if (!Number.isFinite(n) || n <= 4) return '0-4';
  return n <= 10 ? '5-10' : n <= 16 ? '11-16' : '17+';
}

// [nombre de dés, faces, multiplicateur, pièce, chance]
const COIN_TABLE = {
  individual: {
    '0-4': [[5, 6, 1, 'cp', 0.7], [3, 6, 1, 'sp', 0.6], [1, 6, 1, 'gp', 0.35]],
    '5-10': [[4, 6, 10, 'sp', 0.6], [3, 6, 5, 'gp', 0.8], [1, 4, 1, 'pp', 0.2]],
    '11-16': [[4, 6, 25, 'gp', 0.9], [2, 6, 5, 'pp', 0.6], [2, 6, 20, 'ep', 0.25]],
    '17+': [[6, 6, 50, 'gp', 0.9], [4, 6, 20, 'pp', 0.8]],
  },
  hoard: {
    '0-4': [[6, 6, 100, 'cp', 1], [4, 6, 100, 'sp', 1], [3, 6, 10, 'gp', 1]],
    '5-10': [[3, 6, 100, 'sp', 1], [5, 6, 100, 'gp', 1], [3, 6, 10, 'pp', 0.7]],
    '11-16': [[4, 6, 500, 'gp', 1], [5, 6, 50, 'pp', 1]],
    '17+': [[10, 6, 1000, 'gp', 1], [8, 6, 300, 'pp', 1]],
  },
};
// gemmes et objets d'art d'un magot : [nombre de dés, faces, valeur unitaire en po, chance]
const VALUABLES = {
  '0-4': { gems: [[2, 4, 10, 0.5], [1, 4, 50, 0.3]], art: [[1, 4, 25, 0.25]] },
  '5-10': { gems: [[2, 4, 50, 0.5], [2, 4, 100, 0.35]], art: [[1, 4, 250, 0.35]] },
  '11-16': { gems: [[2, 4, 500, 0.4], [1, 4, 1000, 0.3]], art: [[1, 4, 750, 0.4]] },
  '17+': { gems: [[2, 6, 1000, 0.5], [1, 4, 5000, 0.4]], art: [[1, 6, 2500, 0.5]] },
};
// objets magiques d'un magot : [nombre de dés, faces, bonus] et poids des raretés
const MAGIC = {
  '0-4': { count: [1, 4, -2], rar: { Common: 55, Uncommon: 40, Rare: 5 } },
  '5-10': { count: [1, 4, -1], rar: { Common: 15, Uncommon: 50, Rare: 30, 'Very Rare': 5 } },
  '11-16': { count: [1, 4, 0], rar: { Uncommon: 20, Rare: 45, 'Very Rare': 30, Legendary: 5 } },
  '17+': { count: [1, 4, 1], rar: { Rare: 25, 'Very Rare': 45, Legendary: 30 } },
};

const GEMS = {
  10: { fr: ['agate mousse', 'quartz bleu', 'hématite', 'obsidienne', 'œil-de-tigre', 'malachite'], en: ['moss agate', 'blue quartz', 'hematite', 'obsidian', 'tiger eye', 'malachite'] },
  50: { fr: ['cornaline', 'jaspe sanguin', 'onyx', 'citrine', 'pierre de lune', 'calcédoine'], en: ['carnelian', 'bloodstone', 'onyx', 'citrine', 'moonstone', 'chalcedony'] },
  100: { fr: ['ambre', 'améthyste', 'grenat', 'jade', 'perle', 'tourmaline'], en: ['amber', 'amethyst', 'garnet', 'jade', 'pearl', 'tourmaline'] },
  500: { fr: ['alexandrite', 'aigue-marine', 'perle noire', 'topaze', 'spinelle', 'péridot'], en: ['alexandrite', 'aquamarine', 'black pearl', 'topaz', 'spinel', 'peridot'] },
  1000: { fr: ['opale de feu', 'saphir étoilé', 'émeraude', 'rubis', 'opale noire'], en: ['fire opal', 'star sapphire', 'emerald', 'ruby', 'black opal'] },
  5000: { fr: ['diamant bleu', 'rubis étoilé', 'émeraude sans défaut', 'saphir noir'], en: ['blue diamond', 'star ruby', 'flawless emerald', 'black sapphire'] },
};
const ART = {
  fr: ['une statuette de héron en bronze patiné', 'un gobelet d’argent ciselé de vignes', 'une broche en forme de renard aux yeux de grenat', 'un miroir à main au cadre d’os sculpté',
    'une tapisserie brodée d’une chasse au cerf', 'un coffret de laque noire incrusté de nacre', 'un masque de cérémonie en feuille d’or', 'une couronne de fer sertie de cristaux',
    'un jeu d’échecs en ivoire et jais', 'une lyre de bois précieux aux cordes d’argent', 'un calice d’or orné de serpents entrelacés', 'un portrait de noble dans un cadre doré'],
  en: ['a patinated bronze heron statuette', 'a silver goblet chased with vines', 'a fox brooch with garnet eyes', 'a hand mirror framed in carved bone',
    'a tapestry embroidered with a stag hunt', 'a black lacquer box inlaid with mother-of-pearl', 'a ceremonial mask of gold leaf', 'an iron circlet set with crystals',
    'an ivory and jet chess set', 'a lyre of fine wood strung with silver', 'a gold chalice wrought with twined serpents', 'a portrait of a noble in a gilded frame'],
};

const d = (n, s, rng) => { let t = 0; for (let i = 0; i < n; i++) t += 1 + Math.floor(rng() * s); return t; };
const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
function weighted(weights, rng) {
  const entries = Object.entries(weights);
  let r = rng() * entries.reduce((a, [, w]) => a + w, 0);
  for (const [k, w] of entries) { r -= w; if (r < 0) return k; }
  return entries[entries.length - 1][0];
}

const RARITIES = ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary'];
/**
 * Objets magiques candidats par rareté (artefacts et raretés variables écartés). Revue 2.10 : une rareté suivie de son
 * bonus (« Uncommon (+1) » : Ammunition, +1, +2, +3) compte comme la rareté simple ; une rareté composée (« Uncommon (+1),
 * Rare (+2), or Very Rare (+3) ») reste écartée, chaque variante ayant sa propre fiche (Weapon +1, Shield +2…).
 */
export function poolOf(items) {
  const pool = {};
  for (const it of items || []) {
    if (!it || !it.id || !it.n || !it.rar) continue;
    const rar = String(it.rar).replace(/\s*\(\+\d\)$/, '');
    if (!RARITIES.includes(rar)) continue; // rareté composée ou inconnue : jamais tirée
    (pool[rar] ||= []).push(rar === it.rar ? it : { ...it, rar });
  }
  return pool;
}

export function roll({ band = '0-4', kind = 'hoard', items = [], lang = 'fr' } = {}, rng = Math.random) {
  const b = BANDS.includes(band) ? band : '0-4';
  const k = KINDS.includes(kind) ? kind : 'hoard';
  const L = lang === 'en' ? 'en' : 'fr';
  const coins = { pp: 0, gp: 0, ep: 0, sp: 0, cp: 0 };
  for (const [n, s, mult, c, chance] of COIN_TABLE[k][b]) if (rng() < chance) coins[c] += d(n, s, rng) * mult;
  if (k === 'individual' && !COINS.some((c) => coins[c])) { const [n, s, mult, c] = COIN_TABLE[k][b][0]; coins[c] = d(n, s, rng) * mult; }
  const gems = [];
  const art = [];
  const magic = [];
  if (k === 'hoard') {
    for (const [n, s, value, chance] of VALUABLES[b].gems) if (rng() < chance) for (let i = d(n, s, rng); i > 0; i--) gems.push({ name: pick(GEMS[value][L], rng), value });
    for (const [n, s, value, chance] of VALUABLES[b].art) if (rng() < chance) for (let i = d(n, s, rng); i > 0; i--) art.push({ name: pick(ART[L], rng), value });
    const pool = poolOf(items);
    const [n, s, bonus] = MAGIC[b].count;
    const count = Math.max(0, d(n, s, rng) + bonus);
    const taken = new Set();
    for (let i = 0; i < count; i++) {
      const avail = Object.fromEntries(Object.entries(MAGIC[b].rar).filter(([r]) => pool[r]?.some((x) => !taken.has(x.id))));
      if (!Object.keys(avail).length) break;
      const list = pool[weighted(avail, rng)].filter((x) => !taken.has(x.id));
      const it = pick(list, rng);
      taken.add(it.id);
      magic.push({ id: it.id, n: it.n, fr: it.fr || '', rar: it.rar, rarfr: it.rarfr || '', ...(it.hb ? { hb: true } : {}) });
    }
  }
  const total = Math.round((COINS.reduce((a, c) => a + coins[c] * GP[c], 0) + gems.reduce((a, g) => a + g.value, 0) + art.reduce((a, g) => a + g.value, 0)) * 100) / 100;
  return { band: b, kind: k, coins, gems, art, magic, total };
}

/** Regroupe les gemmes ou objets d'art identiques : [{ name, value, qty }]. */
export function group(list) {
  const m = new Map();
  for (const x of list) { const key = `${x.name}\u0000${x.value}`; const g = m.get(key); if (g) g.qty++; else m.set(key, { ...x, qty: 1 }); }
  return [...m.values()];
}

/** Données d'une entrée « loot » (voir docs/API.md) à partir d'un tirage ; nameOf(item magique) donne le libellé. */
export function toLoot(t, nameOf = (x) => x.n) {
  const items = [
    ...group(t.gems).map((g) => ({ name: g.name, value: g.value, qty: g.qty, carrier: 'guild', magic: false })),
    ...group(t.art).map((g) => ({ name: g.name, value: g.value, qty: g.qty, carrier: 'guild', magic: false })),
    // 3.2 (VP27) : la rareté suit l'objet tiré (lueur du butin qui s'ouvre)
    ...t.magic.map((x) => ({ name: nameOf(x), value: 0, qty: 1, carrier: 'guild', magic: true, srd: { kind: 'objet', id: x.id }, ...(x.rar ? { rarity: String(x.rar).toLowerCase().replace(/\s+/g, '-') } : {}) })),
  ];
  const coins = Object.fromEntries(COINS.filter((c) => t.coins[c]).map((c) => [c, t.coins[c]]));
  return { coins, items, participants: [], settled: false };
}

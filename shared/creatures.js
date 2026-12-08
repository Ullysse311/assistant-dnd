/* Créatures d'un personnage (2.5, J3) : familier (Find Familiar), destrier (Find Steed), formes de la Forme sauvage
   (Wild Shape), morts-vivants animés (Animate Dead) et toute autre créature tirée d'un bloc de stats de la campagne.
   Logique pure partagée par le moteur de fiche (shared/rules/creatures.js), le serveur (services/creatures.js,
   combat) et le client ; écrite pour resservir aux suivants et mercenaires d'une expédition (fiche de créature
   autonome : bloc figé à l'ajout, PV, états).

   sheet.creatures : [{ id, kind (CREATURE_KINDS), name, ref (monstre de la version de règles ou maison, « hb-… »),
     hp: { current, max, temp } (sauf forme sauvage : le druide garde ses PV, SRD 5.2.1 p. 43), ac, conditions: [id|nom],
     active (présente : un familier renvoyé dans sa poche dimensionnelle, une créature disparue ne l'est plus), notes,
     type? (céleste, fée, fiélon : familier et destrier), level? (niveau du sort du destrier), stats (bloc figé) }]

   Règles lues dans les données du dépôt (SRD 5.2.1) :
   - Find Familiar : une bête de FP 0 (Bat, Cat, Frog, Hawk…), céleste, fée ou fiélon au choix ; un seul familier (le
     relancer change sa forme) ; il a sa propre initiative ; il ne peut pas attaquer ; à 0 PV il disparaît.
   - Find Steed : bloc « Otherworldly Steed » du sort (CA 10 + niveau, PV 5 + 10 × niveau, vol à partir du niveau 4,
     attaque au bonus d'attaque des sorts du lanceur) ; un seul destrier ; il partage l'initiative du lanceur ; à 0 PV
     il disparaît.
   - Wild Shape : formes connues (bêtes) selon le niveau de druide (table « Beast Shapes » : 4 formes FP 1/4 sans vol au
     niveau 2, 6 formes FP 1/2 au niveau 4, 8 formes FP 1 avec vol au niveau 8) ; le bloc de la bête remplace CA,
     vitesses, attaques, Force, Dextérité et Constitution ; le druide garde ses PV (et gagne des PV temporaires).
   - Animate Dead : Skeleton (os) ou Zombie (cadavre) ; ordre mental en action bonus ; sans ordre, Dodge.
   Ce que le SRD dit qu'on « peut » faire reste une proposition : rien n'est appliqué tout seul. */

export const CREATURE_KINDS = Object.freeze(['familiar', 'steed', 'wildshape', 'undead', 'other']);
export const CREATURE_TYPES = Object.freeze(['celestial', 'fey', 'fiend']);
export const CREATURE_LIMITS = Object.freeze({ list: 24, name: 60, notes: 500, conds: 15, attacks: 8, traits: 8, acts: 6, text: 400, hp: 9999, ac: 40 });
/** Noms des genres et des types (anglais, français). */
export const KIND_NAMES = Object.freeze({
  familiar: ['Familiar', 'Familier'], steed: ['Steed', 'Destrier'], wildshape: ['Wild Shape form', 'Forme sauvage'],
  undead: ['Undead', 'Mort-vivant'], other: ['Creature', 'Créature'],
});
export const TYPE_NAMES = Object.freeze({ celestial: ['Celestial', 'Céleste'], fey: ['Fey', 'Fée'], fiend: ['Fiend', 'Fiélon'], beast: ['Beast', 'Bête'], undead: ['Undead', 'Mort-vivant'] });
/** Sorts et aptitude d'origine (identifiants des données SRD) : texte complet dans les Règles. */
export const KIND_SOURCE = Object.freeze({ familiar: { kind: 'sort', id: 'find-familiar', en: 'Find Familiar', fr: 'Appel de familier' }, steed: { kind: 'sort', id: 'find-steed', en: 'Find Steed', fr: 'Appel de destrier' }, wildshape: { kind: 'aptitude', id: 'druid-wild-shape', en: 'Wild Shape', fr: 'Forme sauvage' }, undead: { kind: 'sort', id: 'animate-dead', en: 'Animate Dead', fr: 'Animation des morts' } });
/** Créatures proposées par Animate Dead (SRD 5.2.1). */
export const UNDEAD_FORMS = Object.freeze(['skeleton', 'zombie']);
/** Formes nommées par Find Familiar (SRD 5.2.1), toutes des bêtes de FP 0. */
export const FAMILIAR_FORMS = Object.freeze(['bat', 'cat', 'frog', 'hawk', 'lizard', 'octopus', 'owl', 'rat', 'raven', 'spider', 'weasel']);

const str = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const int = (v, d = 0) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? n : d; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const isId = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v);
const isRef = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(v);
const abMod = (score) => Math.floor(((Number(score) || 10) - 10) / 2);
/** Nombre lu d'un texte (« −2 » typographique compris). */
const numOf = (s) => Number(String(s).replace(/[−–]/g, '-').replace(/\s+/g, ''));
const crNum = (cr) => { if (typeof cr === 'number') return cr; const m = /^(\d+)\s*\/\s*(\d+)$/.exec(String(cr || '').trim()); return m ? Number(m[1]) / Number(m[2]) : Number(cr) || 0; };
/** FP lisible : 0.25 → « 1/4 ». */
export const crText = (cr) => ({ 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' }[crNum(cr)] || String(crNum(cr)));

// ------------------------------------------------------------ lecture d'un bloc de stats
/** Vitesses d'un bloc (« 40 ft., Climb 30 ft., Fly 60 ft. (hover) ») : { walk, climb, fly, swim, burrow, hover? }. */
export function parseSpeeds(spd) {
  const out = {};
  const txt = String(spd || '');
  for (const part of txt.split(/[,;]/)) {
    const m = /^\s*(walk|climb|fly|swim|burrow)?\s*(\d+)\s*(?:ft|feet|pieds|m\b)/i.exec(part);
    if (!m) continue;
    const k = (m[1] || 'walk').toLowerCase();
    if (out[k] === undefined) out[k] = Number(m[2]);
    if (/hover/i.test(part)) out.hover = true;
  }
  return out;
}
const DMG_WORDS = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder'];
const dmgType = (w) => { const k = String(w || '').toLowerCase(); return DMG_WORDS.includes(k) ? k : null; };
const cleanDice = (s) => String(s || '').replace(/[−–]/g, '-').replace(/\s+/g, '').replace(/^\+/, '');
/**
 * Attaque lue dans une action d'un bloc (format 2024 « Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Piercing
 * damage » et format 2014 « Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing
 * damage ») : { n, k: melee|ranged|both, hit, reach?, range?, dmg, avg, type, plus: [{ dmg, avg, type }] } ou null.
 * Les dégâts fixes (« Hit: 1 Slashing damage ») donnent dmg « 1 ».
 */
export function parseAttack(name, text) {
  const t = String(text || '').replace(/_/g, '');
  const m = /\b(Melee or Ranged|Melee|Ranged)\s+(?:Weapon\s+|Spell\s+)?Attack(?:\s+Roll)?\s*:\s*([+−–-]\s?\d+)/i.exec(t);
  if (!m) return null;
  const k = /or/i.test(m[1]) ? 'both' : /ranged/i.test(m[1]) ? 'ranged' : 'melee';
  const out = { n: str(name, 80), k, hit: numOf(m[2]) };
  const reach = /reach\s+(\d+)\s*(?:ft|feet)/i.exec(t);
  if (reach) out.reach = Number(reach[1]);
  const range = /range\s+(\d+)(?:\s*\/\s*(\d+))?\s*(?:ft|feet)/i.exec(t);
  if (range) out.range = range[2] ? `${range[1]}/${range[2]}` : range[1];
  const at = t.search(/\bHit\s*:/i);
  // « 12 (2d8+3) piercing and 3 (1d6) fire damage » se lit comme « … piercing damage plus 3 (1d6) fire damage »
  const hit = at >= 0 ? t.slice(at).replace(/^Hit\s*:\s*/i, '').replace(/^(\d+\s*\([^)]*\)\s+[A-Za-z]+)\s+and\s+(\d+\s*\([^)]*\)\s+[A-Za-z]+\s+damage)/i, '$1 damage plus $2') : '';
  // « 5 (1d6 + 2) Piercing damage », « 1 Slashing damage », « 27 (5d8+5) cold, fire, or thunder damage » (type au choix)
  const one = /^(\d+)\s*(?:\(([^)]*\d+d\d+[^)]*)\))?(?:\s+((?:[A-Za-z]+,?\s+(?:or\s+)?)*[A-Za-z]+))?\s+damage/i;
  const read = (m) => { const words = String(m[3] || '').split(/[\s,]+/).filter((w) => w && !/^or$/i.test(w)); return { dmg: m[2] ? cleanDice(m[2]) : String(Number(m[1])), avg: Number(m[1]), type: words.length === 1 ? dmgType(words[0]) : null }; };
  const first = one.exec(hit.trim());
  // un mot qui n'est pas un type de dégâts (« 1 creature … damage ») : pas une ligne de dégâts ; sans type : type choisi ailleurs
  if (!first || (first[3] && !dmgType(first[3]) && !/,|\bor\b/i.test(first[3])) || (!first[3] && !first[2])) return { ...out, dmg: '', avg: 0, type: null, plus: [], txt: str(t, 300) };
  const parts = [read(first)];
  let rest = hit.trim().slice(first[0].length);
  // variante « , or 8 (1d10 + 3) Piercing damage if used with two hands » : notée, pas ajoutée
  const alt = /^\s*,?\s*or\s+\d+\s*(?:\([^)]*\))?\s+[A-Za-z]+\s+damage[^.]*/i.exec(rest);
  if (alt) { out.alt = str(alt[0].replace(/^\s*,?\s*or\s+/i, ''), 120); rest = rest.slice(alt[0].length); }
  // dégâts en plus, seulement « plus 2 (1d4) Poison damage » juste après (un bonus sous condition reste dans le texte)
  let pm;
  while (parts.length < 3 && (pm = /^\s*,?\s*plus\s+(\d+\s*(?:\([^)]*\d+d\d+[^)]*\))?\s+(?:[A-Za-z]+,?\s+(?:or\s+)?)*[A-Za-z]+\s+damage)/i.exec(rest))) {
    const m2 = one.exec(pm[1]);
    if (!m2) break;
    // 3.0 (MJ2) : « plus 2 (1d4) Slashing damage if the attack roll had Advantage » est un bonus sous condition
    if (/^\s*(?:if|when|while|against)\b/i.test(rest.slice(pm[0].length))) break;
    parts.push(read(m2));
    rest = rest.slice(pm[0].length);
  }
  out.dmg = parts[0].dmg; out.avg = parts[0].avg; out.type = parts[0].type;
  out.plus = parts.slice(1);
  out.txt = str(t, 300);
  return out;
}
/** Attaques d'un bloc (actions, puis actions bonus marquées bonus: true). */
export function blockAttacks(block) {
  const out = [];
  for (const [list, bonus] of [[block?.ac_, false], [block?.ba, true]]) {
    for (const row of Array.isArray(list) ? list : []) {
      if (!Array.isArray(row) || out.length >= CREATURE_LIMITS.attacks) continue;
      const a = parseAttack(row[0], row[1]);
      if (a) out.push(bonus ? { ...a, bonus: true } : a);
    }
  }
  return out;
}
const pairs = (list, max) => (Array.isArray(list) ? list : []).filter((x) => Array.isArray(x) && x[0]).slice(0, max).map((x) => [str(x[0], 80), str(x[1], CREATURE_LIMITS.text)]);
/**
 * Bloc figé d'une créature, tiré d'un bloc de stats au format des données SRD (version de règles ou contenu maison) :
 * ce qu'il faut pour la jouer (CA, PV, vitesses, caractéristiques, initiative, attaques, traits et autres actions).
 */
export function creatureStats(block, ref = null) {
  const b = block && typeof block === 'object' ? block : {};
  const ab = Array.isArray(b.ab) && b.ab.length === 6 ? b.ab.map((x) => clamp(int(x, 10), 1, 30)) : [10, 10, 10, 10, 10, 10];
  const attacks = blockAttacks(b);
  const atkNames = new Set(attacks.map((a) => a.n));
  const init = b.init !== undefined && b.init !== null && b.init !== '' && Number.isFinite(Number(b.init)) ? int(b.init) : abMod(ab[1]);
  const out = {
    ref: isRef(ref ?? b.id) ? String(ref ?? b.id) : null,
    n: str(b.n, 80), fr: str(b.fr, 80), sz: str(b.sz, 30) || 'Medium', ty: str(b.ty, 40).toLowerCase(),
    ac: clamp(int(b.ac, 10), 0, CREATURE_LIMITS.ac), hp: clamp(int(b.hp, 1), 1, CREATURE_LIMITS.hp), hd: str(b.hd, 30),
    spd: str(b.spd, 120), speeds: parseSpeeds(b.spd), ab, init, pb: clamp(int(b.pb, 2), 0, 12), cr: crNum(b.cr),
    sen: str(b.sen, 160), sk: str(b.sk, 160), sv: str(b.sv, 120),
    res: str(b.res, 160), imm: str(b.imm, 160), vul: str(b.vul, 160), ci: str(b.ci, 160),
    tr: pairs(b.tr, CREATURE_LIMITS.traits),
    atk: attacks,
    acts: pairs((Array.isArray(b.ac_) ? b.ac_ : []).filter((x) => Array.isArray(x) && !atkNames.has(str(x[0], 80))), CREATURE_LIMITS.acts),
    ba: pairs((Array.isArray(b.ba) ? b.ba : []).filter((x) => Array.isArray(x) && !atkNames.has(str(x[0], 80))), 4),
  };
  return out;
}

// ------------------------------------------------------------ Find Steed : bloc « Otherworldly Steed » du sort
const STEED_DMG = { celestial: 'radiant', fey: 'psychic', fiend: 'necrotic' };
const STEED_BA = {
  fiend: ['Fell Glare (Fiend Only; Recharges after a Long Rest)', 'Wisdom Saving Throw: DC equals your spell save DC, one creature within 60 feet the steed can see. Failure: The target has the Frightened condition until the end of your next turn.'],
  fey: ['Fey Step (Fey Only; Recharges after a Long Rest)', 'The steed teleports, along with its rider, to an unoccupied space of your choice up to 60 feet away from itself.'],
  celestial: ['Healing Touch (Celestial Only; Recharges after a Long Rest)', 'One creature within 5 feet of the steed regains a number of Hit Points equal to 2d8 plus the spell\'s level.'],
};
/**
 * Bloc du destrier d'outre-monde (sort Find Steed, SRD 5.2.1) pour un niveau de sort (2 à 9) et un type : CA 10 +
 * niveau, PV 5 + 10 × niveau, vitesse 60 ft (vol 60 ft à partir du niveau 4), For 18 Dex 12 Con 14 Int 6 Sag 12
 * Cha 8, Otherworldly Slam (bonus : attaque des sorts du lanceur, hitFrom: 'spell') 1d8 + niveau.
 */
export function steedStats(level = 2, type = 'celestial') {
  const lv = clamp(int(level, 2), 2, 9);
  const ty = CREATURE_TYPES.includes(type) ? type : 'celestial';
  const fly = lv >= 4;
  return {
    ref: null, n: 'Otherworldly Steed', fr: '', sz: 'Large', ty, steed: true,
    ac: 10 + lv, hp: 5 + 10 * lv, hd: `${lv}d10`, spd: fly ? '60 ft., Fly 60 ft.' : '60 ft.', speeds: fly ? { walk: 60, fly: 60 } : { walk: 60 },
    ab: [18, 12, 14, 6, 12, 8], init: 1, pb: 0, cr: 0, sen: 'Passive Perception 11', sk: '', sv: '', res: '', imm: '', vul: '', ci: '',
    tr: [['Life Bond', 'When you regain Hit Points from a level 1+ spell, the steed regains the same number of Hit Points if you\'re within 5 feet of it.']],
    atk: [{ n: 'Otherworldly Slam', k: 'melee', hit: null, hitFrom: 'spell', reach: 5, dmg: `1d8+${lv}`, avg: 4 + lv, type: STEED_DMG[ty], plus: [] }],
    acts: [], ba: [STEED_BA[ty]],
  };
}

// ------------------------------------------------------------ éligibilité (proposée, jamais imposée)
/** Table « Beast Shapes » de la Forme sauvage (SRD 5.2.1) : { forms, maxCr, fly } pour un niveau de druide, ou null. */
export function wildShapeRules(druidLevel) {
  const lv = int(druidLevel);
  if (lv < 2) return null;
  if (lv >= 8) return { forms: 8, maxCr: 1, fly: true };
  if (lv >= 4) return { forms: 6, maxCr: 0.5, fly: false };
  return { forms: 4, maxCr: 0.25, fly: false };
}
const isBeast = (b) => String(b?.ty || '').toLowerCase().startsWith('beast');
const hasFly = (b) => parseSpeeds(b?.spd).fly > 0 || (b?.speeds?.fly > 0);
/**
 * Un bloc convient-il à ce genre de créature ? { ok, why: [codes] } — familier : bête de FP 0 ; forme sauvage : bête
 * de FP ≤ maximum, sans vol avant le niveau 8 ; mort-vivant : Skeleton ou Zombie. Les autres genres : toujours.
 */
export function eligible(kind, block, { druidLevel = 0 } = {}) {
  const why = [];
  if (!block) return { ok: kind === 'other' || kind === 'steed', why };
  if (kind === 'familiar') {
    if (!isBeast(block)) why.push('not-beast');
    if (crNum(block.cr) > 0) why.push('cr');
  } else if (kind === 'wildshape') {
    const r = wildShapeRules(druidLevel);
    if (!isBeast(block)) why.push('not-beast');
    if (!r) why.push('no-wild-shape');
    else {
      if (crNum(block.cr) > r.maxCr) why.push('cr');
      if (!r.fly && hasFly(block)) why.push('fly');
    }
  } else if (kind === 'undead') {
    const id = String(block.id || block.ref || '').toLowerCase();
    if (!UNDEAD_FORMS.includes(id)) why.push('not-animate-dead');
  }
  return { ok: !why.length, why };
}

// ------------------------------------------------------------ normalisation (forme stockée)
function cleanAttack(a) {
  if (!a || typeof a !== 'object') return null;
  const out = { n: str(a.n, 80), k: ['melee', 'ranged', 'both'].includes(a.k) ? a.k : 'melee' };
  if (!out.n) return null;
  out.hit = a.hitFrom === 'spell' ? null : clamp(int(a.hit), -10, 30);
  if (a.hitFrom === 'spell') out.hitFrom = 'spell';
  if (a.reach !== undefined) out.reach = clamp(int(a.reach), 0, 300);
  if (a.range !== undefined && /^\d{1,4}(\/\d{1,4})?$/.test(String(a.range))) out.range = String(a.range);
  out.dmg = /^[0-9d+\-*/() ]{0,40}$/i.test(String(a.dmg ?? '')) ? cleanDice(a.dmg) : '';
  out.avg = clamp(int(a.avg), 0, 999);
  out.type = dmgType(a.type);
  out.plus = (Array.isArray(a.plus) ? a.plus : []).slice(0, 2).map((p) => ({ dmg: /^[0-9d+\-*/() ]{1,40}$/i.test(String(p?.dmg ?? '')) ? cleanDice(p.dmg) : '', avg: clamp(int(p?.avg), 0, 999), type: dmgType(p?.type) })).filter((p) => p.dmg);
  if (a.alt) out.alt = str(a.alt, 120);
  if (a.txt) out.txt = str(a.txt, 300);
  if (a.bonus) out.bonus = true;
  return out;
}
/** Bloc figé vérifié et borné (forme stockée) ; null s'il est illisible. */
export function cleanStats(st) {
  if (!st || typeof st !== 'object') return null;
  const ab = Array.isArray(st.ab) && st.ab.length === 6 ? st.ab.map((x) => clamp(int(x, 10), 1, 30)) : [10, 10, 10, 10, 10, 10];
  const sp = st.speeds && typeof st.speeds === 'object' ? st.speeds : parseSpeeds(st.spd);
  const speeds = {};
  for (const k of ['walk', 'climb', 'fly', 'swim', 'burrow']) if (Number(sp[k]) > 0) speeds[k] = clamp(int(sp[k]), 0, 1000);
  if (sp.hover) speeds.hover = true;
  const out = {
    ref: isRef(st.ref) ? st.ref : null, n: str(st.n, 80), fr: str(st.fr, 80), sz: str(st.sz, 30) || 'Medium', ty: str(st.ty, 40).toLowerCase(),
    ac: clamp(int(st.ac, 10), 0, CREATURE_LIMITS.ac), hp: clamp(int(st.hp, 1), 1, CREATURE_LIMITS.hp), hd: str(st.hd, 30), spd: str(st.spd, 120), speeds,
    ab, init: clamp(int(st.init, abMod(ab[1])), -10, 30), pb: clamp(int(st.pb, 2), 0, 12), cr: clamp(crNum(st.cr), 0, 30),
    sen: str(st.sen, 160), sk: str(st.sk, 160), sv: str(st.sv, 120), res: str(st.res, 160), imm: str(st.imm, 160), vul: str(st.vul, 160), ci: str(st.ci, 160),
    tr: pairs(st.tr, CREATURE_LIMITS.traits), atk: (Array.isArray(st.atk) ? st.atk : []).slice(0, CREATURE_LIMITS.attacks).map(cleanAttack).filter(Boolean),
    acts: pairs(st.acts, CREATURE_LIMITS.acts), ba: pairs(st.ba, 4),
  };
  if (st.steed) out.steed = true;
  return out;
}
const cleanConds = (list) => [...new Set((Array.isArray(list) ? list : []).map((x) => str(typeof x === 'object' && x ? x.id || x.name : x, 40)).filter(Boolean))].slice(0, CREATURE_LIMITS.conds);
/** Une créature vérifiée (forme stockée) ; null si elle est illisible. */
export function normalizeCreature(c) {
  if (!c || typeof c !== 'object' || !isId(c.id) || !CREATURE_KINDS.includes(c.kind)) return null;
  const stats = cleanStats(c.stats);
  // nom donné par le joueur, sinon vide : le nom affiché vient du bloc dans la langue du lecteur (creatureName), la fiche
  // ne dépend pas de la langue ; num : numéro d'une créature de même bloc sans nom (« Skeleton 2 »)
  const out = { id: c.id, kind: c.kind, name: str(c.name, CREATURE_LIMITS.name) };
  if (!out.name && int(c.num) >= 2) out.num = clamp(int(c.num), 2, 99);
  out.ref = isRef(c.ref) ? c.ref : stats?.ref || null;
  if (c.kind !== 'wildshape') {
    const hp = c.hp && typeof c.hp === 'object' ? c.hp : {};
    const max = clamp(int(hp.max, stats?.hp || 1), 1, CREATURE_LIMITS.hp);
    out.hp = { current: clamp(int(hp.current, max), 0, max), max, temp: clamp(int(hp.temp), 0, CREATURE_LIMITS.hp) };
  }
  out.ac = clamp(int(c.ac, stats?.ac ?? 10), 0, CREATURE_LIMITS.ac);
  out.conditions = cleanConds(c.conditions);
  out.active = c.active !== false;
  out.notes = str(c.notes, CREATURE_LIMITS.notes);
  if ((c.kind === 'familiar' || c.kind === 'steed') && CREATURE_TYPES.includes(c.type)) out.type = c.type;
  if (c.kind === 'steed') out.level = clamp(int(c.level, 2), 2, 9);
  if (typeof c.since === 'string' && /^\d{4}-\d\d-\d\dT/.test(c.since)) out.since = c.since.slice(0, 30);
  out.stats = stats;
  return out;
}
/** Liste des créatures d'une fiche (forme stockée) : illisibles et doublons retirés, 24 au plus. */
export function normalizeCreatures(list) {
  const seen = new Set();
  const out = [];
  for (const c of Array.isArray(list) ? list : []) {
    const n = normalizeCreature(c);
    if (!n || seen.has(n.id)) continue;
    seen.add(n.id); out.push(n);
    if (out.length >= CREATURE_LIMITS.list) break;
  }
  return out;
}

// ------------------------------------------------------------ jeu
/** État de santé d'une créature (comme hpState d'un personnage) : unhurt | hurt | bloodied | down, ou null (forme sauvage). */
export function creatureHpState(c) {
  const hp = c?.hp;
  if (!hp || !hp.max) return null;
  if (hp.current <= 0) return 'down';
  if (hp.current * 2 <= hp.max) return 'bloodied';
  if (hp.current < hp.max) return 'hurt';
  return 'unhurt';
}
/**
 * Change les PV d'une créature (en place) : damage (PV temporaires d'abord, plancher 0), heal (plafond max, rien à
 * 0 PV pour une créature disparue : c'est au joueur de la rappeler), temp (on garde le plus haut), set.
 * Renvoie { before, after, taken, healed, temp }.
 */
export function creatureHpOp(c, op, amount) {
  if (!c.hp) return { before: null, after: null, taken: 0, healed: 0, temp: 0 };
  const n = Math.max(0, int(amount));
  const before = c.hp.current, beforeTemp = c.hp.temp || 0;
  let taken = 0, healed = 0;
  if (op === 'damage') {
    const fromTemp = Math.min(beforeTemp, n);
    c.hp.temp = beforeTemp - fromTemp;
    c.hp.current = Math.max(0, before - (n - fromTemp));
    taken = n;
  } else if (op === 'heal') {
    c.hp.current = Math.min(c.hp.max, before + n);
    healed = c.hp.current - before;
  } else if (op === 'temp') {
    c.hp.temp = Math.max(beforeTemp, n);
  } else if (op === 'set') {
    c.hp.current = clamp(n, 0, c.hp.max);
  }
  return { before, after: c.hp.current, taken, healed, temp: c.hp.temp - beforeTemp };
}
/** Modificateur d'initiative d'une créature (bloc : champ init, sinon Dextérité). */
export const creatureInitMod = (c) => (Number.isFinite(Number(c?.stats?.init)) ? Number(c.stats.init) : abMod(c?.stats?.ab?.[1]));
/** Bonus d'une attaque : celui du bloc, ou l'attaque des sorts du lanceur (destrier). */
export function attackBonus(att, { spellAttack = null } = {}) {
  const ok = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
  if (att?.hitFrom === 'spell') return ok(spellAttack) ? Number(spellAttack) : null;
  return ok(att?.hit) ? Number(att.hit) : null;
}
/** Expression du jet d'attaque (« 1d20+4 ») ou null. */
export function attackExpr(att, o = {}) {
  const b = attackBonus(att, o);
  return b === null ? null : `1d20${b >= 0 ? '+' : ''}${b}`;
}
/** Expression des dégâts (dégâts en plus compris ; critique : dés doublés, SRD 5.2.1 p. 9). */
export function damageExpr(att, { crit = false } = {}) {
  const parts = [att?.dmg, ...(att?.plus || []).map((p) => p.dmg)].filter(Boolean);
  if (!parts.length) return '';
  const all = parts.join('+').replace(/\+-/g, '-');
  return crit ? all.replace(/(\d*)d(\d+)/g, (x, n, f) => `${(Number(n) || 1) * 2}d${f}`) : all;
}
/** Forme sauvage en cours d'une fiche : { effect, creature } (la créature connue liée à l'effet), ou null. */
export function wildFormOf(sheet) {
  const fx = (Array.isArray(sheet?.effects) ? sheet.effects : []).find((e) => e && e.feature === 'wild-shape');
  if (!fx) return null;
  const c = (Array.isArray(sheet?.creatures) ? sheet.creatures : []).find((x) => x && x.kind === 'wildshape' && x.id === fx.creature) || null;
  return { effect: fx, creature: c };
}
/** Créatures qui peuvent entrer dans un combat : présentes, à plus de 0 PV, hors formes sauvages. */
export const fightable = (sheet) => (Array.isArray(sheet?.creatures) ? sheet.creatures : []).filter((c) => c && c.kind !== 'wildshape' && c.active !== false && (!c.hp || c.hp.current > 0));
/** Nom affiché d'une créature : celui du joueur, sinon celui du bloc dans la langue (« Chat », « Cat », « Squelette 2 »). */
export function creatureName(c, lang = 'fr') {
  if (c?.name) return c.name;
  const st = c?.stats || {};
  const base = (lang === 'en' ? st.n : st.fr || st.n) || (KIND_NAMES[c?.kind] || KIND_NAMES.other)[lang === 'en' ? 0 : 1];
  return c?.num ? `${base} ${c.num}` : base;
}
/** Nom libre suivant (« Skeleton », « Skeleton 2 »…) parmi les noms déjà pris. */
export function nextCreatureName(base, names) {
  const b = String(base || '').trim().replace(/\s+\d+$/, '');
  if (!b) return '';
  let max = 0;
  for (const n of names || []) {
    const s = String(n || '').trim();
    if (s === b) max = Math.max(max, 1);
    const m = s.startsWith(b + ' ') ? /^(\d+)$/.exec(s.slice(b.length + 1)) : null;
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max ? `${b} ${max + 1}` : b;
}
/** Référence d'une créature pour un jeton ou un combattant : « idDuPersonnage:idDeLaCréature ». */
export const creatureKey = (charId, crId) => `${charId}:${crId}`;
export function parseCreatureKey(k) {
  const m = /^([A-Za-z0-9_-]{1,40}):([A-Za-z0-9_-]{1,40})$/.exec(String(k || ''));
  return m ? { charId: m[1], id: m[2] } : null;
}
/** Résumé d'une créature pour qui ne voit que l'état d'une fiche (partage « état ») : nom, genre, santé en mot. */
export const creatureSummary = (c, lang = 'fr') => ({ id: c.id, kind: c.kind, name: creatureName(c, lang), active: c.active !== false, hpState: creatureHpState(c), conditions: [...(c.conditions || [])] });
/**
 * Créatures après l'annulation d'une action du joueur quand d'autres (le MJ) ont écrit la fiche depuis : seules les
 * créatures que l'action annulée a changées reprennent leur état d'avant ; les autres gardent l'état actuel (des
 * dégâts infligés par le MJ en combat ne s'effacent pas parce que le joueur annule son dernier geste).
 * before : avant l'action annulée ; after : juste après ; current : maintenant. Renvoie la liste ou undefined.
 */
export function undoCreatures(before, after, current) {
  const B = new Map((Array.isArray(before) ? before : []).map((c) => [c?.id, c]));
  const A = new Map((Array.isArray(after) ? after : []).map((c) => [c?.id, c]));
  const same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
  const changed = new Set([...B.keys(), ...A.keys()].filter((id) => !same(B.get(id), A.get(id))));
  if (!changed.size) return Array.isArray(current) ? current : before;
  const out = [];
  for (const c of Array.isArray(current) ? current : []) {
    if (!changed.has(c?.id)) out.push(c);
    else if (B.has(c.id)) out.push(B.get(c.id));
  }
  // créature retirée par l'action annulée : elle revient (à sa place d'avant quand c'est possible)
  const list = Array.isArray(before) ? before : [];
  list.forEach((c, i) => { if (changed.has(c?.id) && !out.some((x) => x?.id === c.id)) out.splice(Math.min(i, out.length), 0, c); });
  return out;
}

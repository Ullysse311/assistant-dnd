/* Moteur « classique » (2.10, chantier T4) : la fiche suit la version de règles 2014 de la campagne (SRD 5.1, Level Up
   A5E, Black Flag BFRD et leur contenu maison).
   Couche d'adaptation PURE : elle lit les fiches de la version (srd-classes.json : classes avec leurs colonnes `cols` et
   leurs aptitudes `f`, espèces, historiques, dons) et en tire des définitions de la même forme que celles du moteur 2024
   (classes.js : hd, saves, caster, ability, asi, resources, subclasses…). Le reste du moteur (derive, actions, sorts,
   montée de niveau) s'en sert sans être dupliqué.
   - Identifiants qualifiés « <version>/<id> » (« srd51/wizard », « bfrd/mechanist ») : aucune règle 2024 codée sur un
     identifiant (« wizard », « rogue »…) ne s'applique par erreur à une classe 2014.
   - La fiche emporte ses définitions (sheet.ruleset, sheet.rules : instantané compact, recalculé par le serveur depuis ses
     données) : elle calcule la même chose partout (client, serveur, connecteur) et garde sa version si le MJ change celle
     de la campagne.
   - Ce que les données ne décrivent pas de façon exploitable (manœuvres, talents, cultures…) reste du texte d'aptitude,
     listé « à appliquer à la main » ; rien n'est inventé.
   Module sans import de character.js (pas de cycle) ; la construction de la fiche vit dans classic-creation.js. */
import { norm, clamp, mod as abilityMod } from './util.js';
import { step, profBonus, getClass } from './classes.js';
import { TOOLS, toolsOf } from './tools.js';
import { srdWeapon } from './items.js';
import { RULESETS, rulesetId } from '../rulesets.js';

export const ABS = Object.freeze(['str', 'dex', 'con', 'int', 'wis', 'cha']);
/** Compétences du moteur (identifiants longs de la création ; la fiche les convertit par sheetSkillId). */
export const CLASSIC_SKILLS = Object.freeze(['acrobatics', 'animal-handling', 'arcana', 'athletics', 'deception', 'history', 'insight', 'intimidation', 'investigation',
  'medicine', 'nature', 'perception', 'performance', 'persuasion', 'religion', 'sleight-of-hand', 'stealth', 'survival']);
const WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20 };
const AB_WORD = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha', str: 'str', dex: 'dex', con: 'con', int: 'int', wis: 'wis', cha: 'cha' };
const numWord = (w) => WORDS[String(w || '').toLowerCase()] ?? (Number.parseInt(w, 10) || 0);
const abOf = (w) => AB_WORD[String(w || '').toLowerCase().replace(/[^a-z]/g, '')] || null;
const slug = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const flat = (s) => norm(s).replace(/ s\b/g, '').replace(/[^a-z]/g, '');
const str = (v) => (v === undefined || v === null ? '' : String(v).trim());

// ------------------------------------------------------------ identifiants qualifiés
/** Une version de règles à moteur classique (règles de 2014 lues dans ses données) ? */
export const isClassicRuleset = (id) => RULESETS[rulesetId(id)].engine === 'classic';
/** Identifiant qualifié « <version>/<id> ». */
export const qid = (ruleset, id) => `${ruleset}/${id}`;
/** Identifiant qualifié d'une classe ou d'une espèce classique ? */
export const isClassicId = (id) => /^[a-z0-9]+\/[a-z0-9-]+$/.test(String(id || ''));
/** « srd51/wizard » → { ruleset: 'srd51', id: 'wizard' }. */
export const splitQid = (q) => { const [ruleset, id] = String(q || '').split('/'); return { ruleset, id }; };
/** La fiche suit-elle une version classique ? */
export const isClassicSheet = (s) => !!s && isClassicRuleset(s.ruleset) && s.ruleset !== 'srd52';

// ------------------------------------------------------------ lecture des textes
/** Champs « **Armor:** … » (2014) ou lignes de tableau « |Armor Training|…| » (Black Flag) d'un texte d'aptitude. */
export function profFields(text) {
  const out = {};
  for (const raw of String(text || '').split(/\n+/)) {
    const line = raw.trim();
    let m = /^\*\*([^*]+?):?\*\*\s*:?\s*(.*)$/.exec(line);
    if (!m) m = /^\|\s*([^|]+?)\s*\|\s*([^|]*?)\s*\|$/.exec(line);
    if (m && m[2] && !/^-+$/.test(m[2])) out[norm(m[1]).replace(/[^a-z ]/g, '').trim()] = m[2].trim();
  }
  return out;
}
const field = (pf, ...keys) => { for (const k of keys) if (pf[k]) return pf[k]; return ''; };
/** Compétences au choix : « Choose two from A, B, and C », « Choose any three », « Choose 2: A, B ». */
export function parseSkillChoice(text) {
  const t = str(text);
  if (!t) return { n: 0, from: [] };
  let m = /choose\s+any\s+(\w+)/i.exec(t) || /^any\s+(\w+)\s+skills?/i.exec(t);
  if (m) return { n: numWord(m[1]), from: [...CLASSIC_SKILLS] };
  m = /choose\s+(\w+)(?:\s+skills?)?\s*(?:from|:)\s*(.+)$/i.exec(t);
  if (!m) return { n: 0, from: [] };
  const from = m[2].replace(/\band\b/gi, ',').split(/[,;]/).map((x) => slug(x.replace(/\.$/, ''))).filter((x) => CLASSIC_SKILLS.includes(x));
  return { n: numWord(m[1]), from };
}
/** Formation aux armures : light, medium, heavy, shield. */
export function parseArmor(text) {
  const t = norm(text);
  if (!t || /^none/.test(t)) return [];
  const out = new Set();
  if (/all armor/.test(t)) ['light', 'medium', 'heavy'].forEach((x) => out.add(x));
  for (const k of ['light', 'medium', 'heavy']) if (new RegExp(`\\b${k}\\b`).test(t)) out.add(k);
  if (/shield/.test(t)) out.add('shield');
  return [...out];
}
/** Armes : catégories (simple, martial) et armes nommées (« w:dagger »). */
export function parseWeapons(text) {
  const t = str(text);
  if (!t || /^none/i.test(t)) return [];
  const out = new Set();
  for (const part of t.replace(/\band\b/gi, ',').split(/[,;]/).map((x) => x.trim()).filter(Boolean)) {
    const n = norm(part);
    if (/^simple( melee| ranged)? weapons?/.test(n)) { out.add('simple'); continue; }
    if (/^martial( melee| ranged)? weapons?/.test(n)) { out.add('martial'); continue; }
    const w = srdWeapon(n.replace(/s$/, '')) || srdWeapon(n);
    if (w) out.add(`w:${w.id}`);
  }
  return [...out];
}
/** Outil du moteur pour un nom (« Tinker tools », « Thieves’ tools », « herbalism kit »), ou null. */
export function toolId(name) {
  const k = flat(name);
  if (!k) return null;
  return Object.keys(TOOLS).find((id) => flat(TOOLS[id].en) === k || flat(TOOLS[id].en) === k.replace(/s$/, '')) || null;
}
/** Outils : fixes (identifiants du moteur) et au choix ({ n, kind }), texte gardé pour ce qui ne se lit pas. */
export function parseTools(text) {
  const t = str(text);
  const out = { fixed: [], choose: 0, kind: null, text: t };
  if (!t || /^none/i.test(t)) return out;
  for (const part of t.replace(/\band\b/gi, ',').split(/[,;]/).map((x) => x.trim()).filter(Boolean)) {
    const m = /^(?:choose\s+|either\s+)?(one|two|three|four|\d)\s+(?:type of\s+|additional\s+|other\s+)?(.*)$/i.exec(part);
    if (m && /choice|instrument|artisan|gaming|tool/i.test(part) && !toolId(part)) {
      out.choose += numWord(m[1]);
      const rest = norm(t);
      out.kind = /artisan/.test(rest) && /instrument/.test(rest) ? 'artisan-or-instrument' : /instrument/.test(rest) ? 'instrument' : /artisan/.test(rest) ? 'artisan' : /gaming/.test(rest) ? 'gaming' : 'any';
      continue;
    }
    const id = toolId(part);
    if (id && !out.fixed.includes(id)) out.fixed.push(id);
  }
  return out;
}
/** Outils proposables pour un choix ('any' : tous). */
export const toolChoices = (kind) => (kind === 'any' || !kind ? Object.keys(TOOLS) : toolsOf(kind));
/** Sauvegardes du champ `sv` (« CON », « INT ») ou d'un texte (« Strength, Constitution »). */
export function parseSaves(sv, text = '') {
  const list = Array.isArray(sv) && sv.length ? sv : str(text).replace(/\band\b/gi, ',').split(/[,;]/);
  return [...new Set(list.map(abOf).filter(Boolean))];
}
const ORD = /(\d+)(?:st|nd|rd|th)/g;
/** Niveaux d'Amélioration de caractéristique lus dans le texte (« at 4th, 8th, 12th… ») ; 2014 par défaut. */
export function parseAsiLevels(features) {
  const f = (features || []).filter((x) => !x.sub && /^(ability score improvement|improvement)$/i.test(str(x.n)));
  if (!f.length) return [];
  const lv = new Set(f.map((x) => Number(x.lv)).filter(Boolean));
  for (const x of f) for (const m of str(x.d).matchAll(ORD)) { const n = Number(m[1]); if (n >= 1 && n <= 20) lv.add(n); }
  // un seul niveau lu (Black Flag : « Improvement » sans liste) : les niveaux de 2014 à partir de celui-ci
  if (lv.size === 1) { const first = [...lv][0]; for (const n of [4, 8, 12, 16, 19]) if (n >= first) lv.add(n); }
  return [...lv].sort((a, b) => a - b);
}
/** Caractéristique d'incantation lue dans les aptitudes (« Intelligence is your spellcasting ability »). */
export function parseSpellAbility(features) {
  const all = (features || []).filter((x) => !x.sub).map((x) => str(x.d)).join('\n');
  const m = /(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)(?:\s*\(\w+\))?\s+is\s+your\s+spellcasting\s+ability/i.exec(all)
    || /spellcasting\s+ability[.*:#\s]*\**\s*(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)/i.exec(all)
    || /spellcasting\s+ability\s+(?:for\s+[^.]*?\s+)?is\s+(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma|STR|DEX|CON|INT|WIS|CHA)\b/i.exec(all)
    || /your\s+(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma|STR|DEX|CON|INT|WIS|CHA)\s+(?:modifier\s+)?(?:\+|whenever a spell refers)/i.exec(all);
  return m ? abOf(m[1]) : null;
}
/** Formule des sorts préparés (« equal to your Wisdom modifier + your cleric level », « + half your paladin level »). */
export function parsePrepared(features) {
  const all = (features || []).filter((x) => !x.sub).map((x) => str(x.d)).join('\n');
  const m = /equal to your (\w+)(?:\s*\(\w+\))? modifier \+ (half )?your [\w ]*?level/i.exec(all);
  return m && abOf(m[1]) ? { ability: abOf(m[1]), half: !!m[2] } : null;
}
/** Grimoire : sorts au départ et par niveau (« contains six 1st-level wizard spells », « add two »). */
export function parseSpellbook(features) {
  const all = (features || []).filter((x) => !x.sub).map((x) => str(x.d)).join('\n');
  if (!/spellbook/i.test(all)) return null;
  const a = /spellbook\s+(?:that\s+)?contains?\s+(\w+)\s+1st[- ](?:level|circle)/i.exec(all);
  const b = /(?:gain a [\w ]*?level|each time you gain a [\w ]*?level)[^.]*?add\s+(\w+)/i.exec(all);
  return { start: numWord(a?.[1]) || 6, perLevel: numWord(b?.[1]) || 2 };
}
/** Valeur numérique d'une case de table (« +2 », « 4 », « 1d6 » → null). */
const cellNum = (v) => { const m = /^\s*\+?(\d+)\s*$/.exec(str(v)); return m ? Number(m[1]) : null; };
const ORDINAL_COL = { '1st': 1, '2nd': 2, '3rd': 3, '4th': 4, '5th': 5, '6th': 6, '7th': 7, '8th': 8, '9th': 9 };
/** Colonnes de la table qui sont des ressources à cocher (récupération lue dans les règles des classes de 2014). */
const RESOURCE_COLS = { rages: ['long', 'Rage', 'Rage'], 'ki points': ['short', 'Ki Points', 'Points de ki'], 'sorcery points': ['long', 'Sorcery Points', 'Points de sorcellerie'],
  'technique points': ['short', 'Technique Points', 'Points de technique'] };
/** Colonnes de table « techniques » (déjà lues ailleurs) : jamais montrées comme valeur de classe. */
const SKIP_COLS = /^(proficiency bonus|\d(st|nd|rd|th)|cantrips known|spells known|spell slots|slot level)$/i;

/** Nombre d'utilisations écrit en toutes lettres (« twice », « three times ») : 0 sinon. */
const timesWord = (w) => ({ once: 1, twice: 2, 'three times': 3, 'four times': 4, 'five times': 5 })[String(w || '').toLowerCase().replace(/\s+/g, ' ')] || 0;
const TIMES = 'twice|three times|four times|five times';
/**
 * Paliers d'utilisations lus dans le texte d'une aptitude (revue 2.10) : « Starting at 17th level, you can use it twice »
 * (Fougue), « twice between long rests starting at 13th level and three times … starting at 17th level » (Inflexible),
 * « Beginning at 6th level, you can use your Channel Divinity twice …, and beginning at 18th level, … three times » :
 * { niveau: nombre }. Une phrase qui commence par le niveau associe chaque niveau au nombre qui le suit ; sinon chaque
 * nombre au niveau qui le suit.
 */
function usesByLevel(text) {
  const out = {};
  for (const sent of str(text).split(/(?<=\.)\s+/)) {
    const toks = [...sent.matchAll(new RegExp(`(\\d+)(?:st|nd|rd|th)\\s+level|\\b(${TIMES})\\b`, 'gi'))].map((m) => (m[1] ? { lv: Number(m[1]) } : { n: timesWord(m[2]) }));
    if (!toks.some((x) => x.lv) || !toks.some((x) => x.n)) continue;
    const levelFirst = !!toks[0].lv;
    for (let i = 0; i < toks.length; i++) {
      const a = toks[i];
      if (levelFirst ? !a.lv : !a.n) continue;
      const b = toks.slice(i + 1).find((x) => (levelFirst ? x.n : x.lv));
      if (b) out[levelFirst ? a.lv : b.lv] = levelFirst ? b.n : a.n;
    }
  }
  return out;
}
/**
 * Ressources lues dans les aptitudes : « Once you use this feature, you must finish a short or long rest… », « a number of
 * times equal to your Charisma modifier », « you can't use this feature again until you finish a long rest », « You must
 * then finish a short or long rest to use your Channel Divinity again », « You can use this feature twice », réserve
 * « pool … equal to your paladin level × 5 » ; paliers d'utilisations (usesByLevel) et passage au repos court à un niveau
 * (« Beginning when you reach 5th level, you regain all of your expended uses of Bardic Inspiration when you finish a short
 * or long rest »). Revue 2.10 : paliers, repos court à un niveau, Inflexible, Conduit divin, Forme sauvage, réserve.
 */
function featureResources(cls) {
  const out = [];
  const feats = (cls.f || []).filter((x) => !x.sub);
  for (const f of feats) {
    // seulement le texte d'ouverture de l'aptitude : les listes d'options (dons épiques, leçons…) parlent d'autre chose
    const d = str(f.d).split(/\n\s*(?:[-*•]\s|#{1,4}\s|\*\*|\|)/)[0];
    const rec = /finish a short or long rest|short or long rest/i.test(d) ? 'short' : 'long';
    const lv = Number(f.lv) || 1;
    let max = null, pool = false;
    let m = /a number of times equal to (1 \+ )?your (\w+) modifier(?: \(a minimum of once\))?/i.exec(d);
    const pm = /\bpool\b[^#|]{0,200}?equal to your [\w ]*?level\s*[×x*]\s*(\d+)/i.exec(d);
    if (m && abOf(m[2])) max = { mod: abOf(m[2]), min: 1, ...(m[1] ? { plus: 1 } : {}) };
    else if (pm) { max = { per: Number(pm[1]) }; pool = true; }
    else if (/once you use (this feature|it)[^.]*?(must finish|can't use it again until you finish|until you finish)[^.]*rest/i.test(d)
      || /can't use (?:this feature|it) again until you finish a (?:short or )?long rest/i.test(d)
      || /must then finish a short or long rest to use (?:your |this )?[\w' ]*? again/i.test(d)) max = { [lv]: 1 };
    // « You can use this feature twice. » (Forme sauvage) ; pas « twice … starting at 13th level » (palier, lu plus bas)
    else if ((m = new RegExp(`you can use this feature (${TIMES})\\b(?![^.]*\\d+(?:st|nd|rd|th) level)`, 'i').exec(d))) max = { [lv]: timesWord(m[1]) };
    if (max === null) continue;
    if (!max.mod && !max.per) Object.assign(max, Object.fromEntries(Object.entries(usesByLevel(d)).filter(([l]) => Number(l) > lv)));
    const id = `c-${slug(f.n)}`;
    if (out.some((x) => x.id === id)) continue;
    out.push({ id, en: str(f.n), fr: str(f.fr) || '', max, rec, from: lv, ...(pool ? { pool: true } : {}) });
  }
  return out;
}
/** Passages d'une ressource au repos court à partir d'un niveau (« you regain all of your expended uses of X when you finish a short or long rest », au niveau écrit ou à celui de l'aptitude) : [[niveau, nom]]. */
function shortRestFrom(cls) {
  const out = [];
  for (const f of (cls.f || []).filter((x) => !x.sub)) {
    for (const sent of str(f.d).split(/(?<=\.)\s+/)) {
      const m = /regain all (?:of )?(?:your )?expended uses of (?:your )?([A-Z][\w' ]*?)(?: feature)? when you finish a short or long rest/.exec(sent);
      if (!m) continue;
      const at = /(\d+)(?:st|nd|rd|th)\s+level/i.exec(sent.slice(0, m.index));
      out.push([at ? Number(at[1]) : Number(f.lv) || 1, m[1].trim()]);
    }
  }
  return out;
}
/** Défense sans armure lue dans le texte (« 10 + your Dexterity modifier + your Constitution modifier ») : { abilities, noShield }. */
function parseUnarmored(cls) {
  const f = (cls.f || []).find((x) => !x.sub && /unarmored defense/i.test(str(x.n)));
  if (!f) return null;
  const d = str(f.d);
  const noShield = /not\s+(?:wielding|using)\s+a\s+shield|no\s+shield|without\s+a\s+shield/i.test(d);
  const base = { noShield, lv: Number(f.lv) || 1, en: str(f.n), fr: str(f.fr) };
  // 2014 : « 10 + your Dexterity modifier + your Constitution modifier »
  const m = /10\s*\+\s*your\s+(?:Dexterity|DEX)\s+modifier\s*\+\s*your\s+(\w+)\s+modifier/i.exec(d);
  if (m && abOf(m[1])) return { ...base, base: 10, dex: true, ability: abOf(m[1]) };
  // Black Flag : « your AC equals 13 + your CON modifier » (la Dextérité ne compte pas)
  const b = /AC\s+equals\s+(\d+)\s*\+\s*your\s+(\w+)\s+modifier/i.exec(d);
  if (b && abOf(b[2])) return { ...base, base: Number(b[1]), dex: false, ability: abOf(b[2]) };
  return null;
}
/** Attaques par action Attack lues dans « Extra Attack » ou « Multiattack » : { niveau: nombre } (« three when you reach 11th level … and to four when you reach 20th level » : les deux paliers, revue 2.10). */
function parseAttacks(cls) {
  const out = {};
  for (const f of (cls.f || []).filter((x) => !x.sub && /^(extra attack|multiattack)$/i.test(str(x.n)))) {
    out[Number(f.lv) || 5] = 2;
    for (const sent of str(f.d).split(/(?<=\.)\s+/)) {
      for (const m of sent.matchAll(/\b(three|four)\b[^.]*?(\d+)(?:st|nd|rd|th)\s+level/gi)) out[Number(m[2])] = numWord(m[1]);
      for (const m of sent.matchAll(/(\d+)(?:st|nd|rd|th)\s+level,?\s+you can make\s+(three|four)\b/gi)) out[Number(m[1])] = numWord(m[2]);
      const at = /^at (\d+)(?:st|nd|rd|th) level, you can make (three|four)\b/i.exec(sent.trim());
      if (at) out[Number(at[1])] = numWord(at[2]);
    }
  }
  return out;
}
/** Équipement de départ : [{ options: [texte], fixed? }] et or du texte (« You begin the game with 200 gp »). */
export function parseEquipment(text) {
  const t = str(text);
  const lines = [];
  let gold = null;
  const g = /begin(?:s)? the game with (\d+)\s*gp/i.exec(t);
  if (g) gold = Number(g[1]);
  const packages = /following equipment packages/i.test(t);
  const pkg = [];
  let body = t;
  const ab = /choose a or b for each:\s*(.*)$/is.exec(t);
  if (ab) body = ab[1].split(/;\s*/).map((x) => `- ${x}`).join('\n');
  for (const raw of body.split(/\n+/)) {
    let line = raw.trim();
    if (!/^[-*•]/.test(line) && !ab) continue;
    line = line.replace(/^[-*•]\s*/, '').trim();
    if (!line) continue;
    if (packages) { const m = /^\*\*([^*]+?)\*\*:?\s*(.*)$/.exec(line); pkg.push(m ? `${m[1].replace(/\s*\(cost[^)]*\)\s*:?/i, '').replace(/:$/, '')}: ${m[2]}` : line); continue; }
    const plus = /^plus\s+(.*)$/i.exec(line);
    if (plus) { lines.push({ options: [plus[1].trim()], fixed: true }); continue; }
    const parts = line.split(/\s*(?:,\s*)?(?:or\s+)?\(\s*\**\s*\(?\*?([a-cA-C])\*?\)?\s*\**\s*\)\s*|\s*(?:,\s*)?(?:or\s+)?\*\*\(([a-cA-C])\)\*\*\s*/).filter((x) => x !== undefined);
    const opts = [];
    for (const p of parts) { const x = str(p).replace(/^or\s+/i, '').replace(/,?\s+or$/i, '').replace(/,$/, '').trim(); if (x && !/^[a-cA-C]$/.test(x)) opts.push(x); }
    if (opts.length > 1) lines.push({ options: opts });
    else if (opts.length === 1) lines.push({ options: opts, fixed: true });
  }
  if (packages && pkg.length) lines.unshift({ options: pkg, packages: true });
  return { lines, gold };
}
/** Objets d'un texte d'équipement : « a light crossbow and 20 bolts » → [{ qty, name }]. */
export function equipmentItems(text) {
  const out = [];
  const t = str(text).replace(/^[^:]*?(?:set|pack(?:age)?)\s*:\s*/i, (m) => (/:\s*$/.test(m) && /set/i.test(m) ? '' : m));
  for (let part of t.replace(/\(if proficient\)/gi, '').replace(/\band\b/gi, ',').split(/[,;]/)) {
    part = part.trim().replace(/^(?:a|an|the)\s+/i, '').replace(/\.$/, '');
    if (!part) continue;
    let qty = 1;
    const m = /^(\d+|two|three|four|five|six|seven|eight|nine|ten|twenty)\s+(.*)$/i.exec(part);
    if (m) { qty = numWord(m[1]); part = m[2]; }
    const q = /^quiver (?:of|with) (\d+) (.*)$/i.exec(part);
    if (q) { out.push({ qty: 1, name: 'Quiver' }); out.push({ qty: Number(q[1]), name: cap(q[2]) }); continue; }
    out.push({ qty, name: cap(part) });
  }
  return out;
}
const cap = (x) => String(x || '').replace(/^./, (m) => m.toUpperCase());

// ------------------------------------------------------------ classes
/**
 * Définition de classe classique (forme du moteur) depuis une fiche de srd-classes.json ou du contenu maison :
 * { id (qualifié), base, ruleset, classic, en, fr, hd, fixed, saves, primary, caster ('table' | null), ability, slots {niveau: [..]},
 *   pact {niveau: [nombre, niveau]}, cantrips {niveau: n}, known {niveau: n} | null, prepared { ability, half } | null, spellbook,
 *   list (liste `cls` des sorts, null = aucune dans les données), asi, subclassLevel, subclassName, subclasses { id: { en, fr, f } },
 *   features [[niveau, nom, nom FR]], training { armor, weapons }, skills { n, from }, tools, equipment, resources, unarmored,
 *   attacks { niveau: n }, cols [{ n, v }] (colonnes de valeurs montrées), stats {} }.
 * spells : fiches des sorts de la version (pour savoir si la classe a une liste dans les données) ; subclasses : fiches
 * `subclasses` (et sous-classes maison) de la version.
 * @param {any} rec
 * @param {{ ruleset?: string, spells?: any[], subclasses?: any[] }} [options]
 */
export function classicClass(rec, { ruleset, spells = [], subclasses = [] } = {}) {
  if (!rec || !rec.id) return null;
  const f = Array.isArray(rec.f) ? rec.f : [];
  const lv1 = f.filter((x) => !x.sub && Number(x.lv) <= 1).map((x) => str(x.d)).join('\n');
  const pf = profFields(lv1);
  const hd = clamp(Number(rec.hd) || Number(/D(\d+)/i.exec(field(pf, 'hit point die', 'hit dice'))?.[1]) || 8, 4, 20);
  const cols = Array.isArray(rec.cols) ? rec.cols : [];
  const col = (re) => cols.find((c) => re.test(str(c.n)));
  const table = (c, fn = cellNum) => { const o = {}; for (const [k, v] of Object.entries(c?.v || {})) { const n = fn(v); if (n !== null && n !== undefined) o[Number(k)] = n; } return o; };
  // emplacements : colonnes « 1st » … « 9th » (niveau de classe → [niv. 1, niv. 2…]) ; magie de pacte 2014 : « Spell Slots » + « Slot Level »
  const slotCols = cols.filter((c) => ORDINAL_COL[str(c.n)]).sort((a, b) => ORDINAL_COL[a.n] - ORDINAL_COL[b.n]);
  const slots = {};
  if (slotCols.length) {
    for (let l = 1; l <= 20; l++) {
      const row = slotCols.map((c) => cellNum(c.v?.[l]) || 0);
      while (row.length && !row[row.length - 1]) row.pop();
      if (row.length) slots[l] = row;
    }
  }
  const pact = {};
  const pc = col(/^spell slots$/i), pl = col(/^slot level$/i);
  if (pc && pl) for (let l = 1; l <= 20; l++) { const n = cellNum(pc.v?.[l]); const lvTxt = /(\d+)/.exec(str(pl.v?.[l])); if (n && lvTxt) pact[l] = [n, Number(lvTxt[1])]; }
  const ability = parseSpellAbility(f);
  const hasSlots = Object.keys(slots).length > 0 || Object.keys(pact).length > 0;
  const caster = hasSlots && ability ? 'table' : null;
  const known = col(/^spells known$/i) ? table(col(/^spells known$/i)) : null;
  const prepared = caster && !known ? parsePrepared(f) || { ability, half: Object.values(slots).every((r) => r.length <= 5) } : null;
  const listName = str(rec.n);
  const list = caster ? ((spells || []).some((s) => Array.isArray(s.cls) && s.cls.includes(listName)) ? listName : null) : null;
  const subs = {};
  for (const sc of subclasses || []) {
    if (norm(sc.cls) !== norm(rec.n) && sc.cls !== rec.id) continue;
    const sid = str(sc.id);
    if (!sid) continue;
    subs[sid] = { en: str(sc.n) || sid, fr: str(sc.fr), f: [] };
  }
  for (const x of f.filter((y) => y.sub)) {
    const sid = Object.keys(subs).find((k) => norm(subs[k].en) === norm(x.sub)) || slug(x.sub);
    if (!subs[sid]) subs[sid] = { en: str(x.sub), fr: '', f: [] };
    subs[sid].f.push([Number(x.lv) || 1, str(x.n), str(x.fr)]);
  }
  for (const sc of subclasses || []) {
    if (!subs[sc.id] || subs[sc.id].f.length) continue;
    for (const x of sc.f || []) subs[sc.id].f.push([Number(x.lv) || 1, str(x.n), str(x.fr)]);
  }
  const subLvls = Object.values(subs).flatMap((s) => s.f.map((x) => x[0]));
  const subclassLevel = subLvls.length ? Math.min(...subLvls) : 0;
  const subRow = subclassLevel ? f.find((x) => !x.sub && Number(x.lv) === subclassLevel && /(subclass|archetype|path|college|domain|circle|tradition|oath|origin|patron|conclave)$/i.test(str(x.n))) : null;
  const resources = [];
  for (const c of cols) {
    const r = RESOURCE_COLS[norm(c.n)];
    if (!r) continue;
    const max = table(c);
    if (Object.keys(max).length) resources.push({ id: `c-${slug(c.n)}`, en: r[1], fr: r[2], max, rec: r[0] });
  }
  for (const r of featureResources(rec)) if (!resources.some((x) => x.id === r.id || norm(x.en).startsWith(norm(r.en)))) resources.push(r);
  // ressource qui passe au repos court à un niveau (Inspiration bardique au niveau 5 en 2014)
  for (const [lv, name] of shortRestFrom(rec)) { const r = resources.find((x) => norm(x.en) === norm(name)); if (r && r.rec === 'long') r.rec = { 1: 'long', [lv]: 'short' }; }
  const shown = cols.filter((c, i) => !SKIP_COLS.test(str(c.n)) && !RESOURCE_COLS[norm(c.n)] && cols.findIndex((x) => str(x.n) === str(c.n)) === i).map((c) => ({ n: str(c.n), v: Object.fromEntries(Object.entries(c.v || {}).map(([k, v]) => [Number(k), str(v)])) }));
  const tools = parseTools(field(pf, 'tools', 'tool proficiencies'));
  const eqText = f.find((x) => !x.sub && Number(x.lv) <= 1 && /equipment/i.test(str(x.n)))?.d || field(pf, 'starting equipment');
  return {
    id: qid(ruleset, rec.id), base: rec.id, ruleset, classic: true, en: str(rec.n) || rec.id, fr: str(rec.fr) || str(rec.n) || rec.id, hd, fixed: Math.floor(hd / 2) + 1,
    saves: parseSaves(rec.sv, field(pf, 'saving throws', 'saving throw proficiencies')), primary: [], caster, ability: caster ? ability : null,
    ...(Object.keys(slots).length ? { slots } : {}), ...(Object.keys(pact).length ? { pact } : {}),
    cantrips: col(/^cantrips known$/i) ? table(col(/^cantrips known$/i)) : {}, known, prepared, spellbook: caster ? parseSpellbook(f) : null, list,
    asi: parseAsiLevels(f), subclassLevel, subclassName: subRow ? { en: str(subRow.n), fr: str(subRow.fr) } : null, subclasses: subs,
    features: f.filter((x) => !x.sub).map((x) => [Number(x.lv) || 1, str(x.n), str(x.fr)]),
    training: { armor: parseArmor(field(pf, 'armor', 'armor training')), weapons: parseWeapons(field(pf, 'weapons', 'weapon proficiencies')) },
    skills: parseSkillChoice(field(pf, 'skills', 'skill proficiencies')), tools, equipment: parseEquipment(eqText),
    resources, unarmored: parseUnarmored(rec), attacks: parseAttacks(rec), cols: shown, stats: {},
  };
}
/** Instantané compact d'une définition pour la fiche (sans ce qui ne sert qu'à la création). */
export function compactClass(def) {
  if (!def) return null;
  const { equipment: _e, skills: _s, tools: _t, ...rest } = def;
  return rest;
}
/** Emplacements d'une classe classique à un niveau de classe : [niv. 1, niv. 2, …]. */
export const tableSlots = (def, level) => [...(def?.slots?.[clamp(Math.trunc(Number(level) || 0), 0, 20)] || [])];
/** Magie de pacte (2014) : { count, level }. */
export function tablePact(def, level) {
  const p = def?.pact?.[clamp(Math.trunc(Number(level) || 0), 0, 20)];
  return p ? { count: p[0], level: p[1] } : { count: 0, level: 0 };
}
/** Niveau de sort le plus haut d'une classe classique à un niveau de classe. */
export const tableMaxSpellLevel = (def, level) => Math.max(tableSlots(def, level).length, tablePact(def, level).level);
/** Sorts mineurs connus (colonne « Cantrips Known »). */
export const tableCantrips = (def, level) => (Number(level) >= 1 ? Number(step(def?.cantrips || {}, Number(level))) || 0 : 0);
/** Sorts connus (colonne « Spells Known ») ou sorts préparés (formule du texte, minimum 1) ; null si la classe ne lance pas de sorts. */
export function tableSpells(def, level, abilities = {}) {
  if (!def?.caster) return null;
  const l = clamp(Math.trunc(Number(level) || 0), 0, 20);
  if (!l) return 0;
  if (def.known) return Number(step(def.known, l)) || 0;
  const p = def.prepared;
  if (!p) return null;
  return Math.max(1, abilityMod(Number(abilities?.[p.ability]) || 10) + (p.half ? Math.floor(l / 2) : l));
}
/** Valeurs des colonnes montrées d'une classe classique à un niveau : [{ n, v }]. */
export const tableCols = (def, level) => (def?.cols || []).map((c) => ({ n: c.n, v: step(c.v || {}, Number(level)) || '—' }));
/** Aptitudes d'une classe classique gagnées à un niveau (sous-classe comprise) : [{ id, en, fr, level, sub? }]. */
export function classicFeaturesAt(def, level, subclass) {
  if (!def) return [];
  const l = Number(level);
  const out = (def.features || []).filter(([lv]) => lv === l).map(([lv, en, fr]) => ({ id: `${def.base}-${slug(en)}`, en, fr, level: lv }));
  const sub = subclass && def.subclasses?.[subclass];
  if (sub) for (const [lv, en, fr] of sub.f || []) if (lv === l) out.push({ id: `${subclass}-${slug(en)}`, en, fr, level: lv, sub: subclass });
  return out;
}

// ------------------------------------------------------------ espèces
/** Augmentations de caractéristiques lues dans le trait « Ability Score Increase » : { fixed: { car: n }, choose: { n, amount, exclude } } | null. */
export function parseAbilityIncrease(text) {
  const t = str(text);
  if (!t) return null;
  const fixed = {};
  let choose = { n: 0, amount: 1, exclude: [] };
  if (/ability scores each increase by (\d)/i.test(t)) { const n = Number(/each increase by (\d)/i.exec(t)[1]); for (const ab of ABS) fixed[ab] = n; return { fixed, choose }; }
  for (const m of t.matchAll(/(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+score\s+increases\s+by\s+(\d)/gi)) fixed[abOf(m[1])] = Number(m[2]);
  for (const m of t.matchAll(/\+(\d)\s+(?:to\s+)?(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)/gi)) fixed[abOf(m[2])] = (fixed[abOf(m[2])] || 0) + Number(m[1]);
  const c = /(\w+)\s+other\s+ability\s+scores?\s*(?:of\s+your\s+choice\s*)?(?:increase\s*)?(?:by\s+(\d))?/i.exec(t);
  if (c) choose = { n: numWord(c[1]) || 1, amount: Number(c[2]) || 1, exclude: Object.keys(fixed) };
  if (!Object.keys(fixed).length && !choose.n) return null;
  return { fixed, choose };
}
const traitText = (tr, re) => (tr || []).filter((x) => re.test(str(x.n))).map((x) => str(x.d)).join('\n');
const TRAIT_RESIST = { 'dwarven resilience': [['poisoned'], ['poison']], 'fey ancestry': [['charmed'], []], brave: [['frightened'], []], 'hellish resistance': [[], ['fire']] };
const HANDLED_TRAITS = /^(ability score increases?|speed|size|age|alignment|languages|darkvision|dwarven toughness|dwarven resilience|fey ancestry|brave|hellish resistance|lucky|keen senses|menacing|skill versatility|relentless endurance|breath weapon|superior darkvision)$/i;
const LANG_NAMES = ['Common', 'Dwarvish', 'Elvish', 'Giant', 'Gnomish', 'Goblin', 'Halfling', 'Orc', 'Abyssal', 'Celestial', 'Draconic', 'Deep Speech', 'Infernal', 'Primordial', 'Sylvan', 'Undercommon'];
/** Langues : fixes (noms anglais lus dans le texte) et au choix. */
export function parseLanguages(text) {
  const t = str(text);
  // langues fixes : seulement la phrase « You can speak, read, and write Common and Elvish » (le reste du trait cite des exemples)
  const sent = t.split(/(?<=\.)\s+/).filter((x) => /speak,?\s+read,?\s+and\s+write|you know|languages?:/i.test(x)).join(' ') || (t.length < 80 ? t : '');
  const fixed = LANG_NAMES.filter((l) => new RegExp(`\\b${l}\\b`).test(sent) && !new RegExp(`other than ${l}`, 'i').test(sent));
  const m = /(one|two|three|four|any \w+)\s+(?:extra\s+|other\s+|additional\s+)?languages?\s+of\s+your\s+choice|(one|two|three|four)\s+of\s+your\s+choice|any\s+(one|two|three|four|six)/i.exec(t);
  const n = m ? numWord(m[1] || m[2] || m[3]) || 1 : 0;
  return { fixed, choose: n };
}
/**
 * Définition d'espèce classique (forme du moteur : size, speed, hpPerLevel, resist, damageResist, luck, resources) depuis
 * srd-classes.json → species ; une sous-espèce (`of`) reprend les traits de son espèce parente avant les siens.
 * @param {any} rec
 * @param {any} [parent]
 * @param {{ ruleset?: string }} [options]
 */
export function classicSpecies(rec, parent = null, { ruleset } = {}) {
  if (!rec || !rec.id) return null;
  const tr = [...(parent?.tr || []), ...(rec.tr || [])];
  const asiP = parseAbilityIncrease(traitText(parent?.tr, /ability score increase/i));
  const asiS = parseAbilityIncrease(traitText(rec.tr, /ability score increase/i));
  const asi = asiP || asiS ? { fixed: { ...(asiP?.fixed || {}) }, choose: { n: 0, amount: 1, exclude: [] } } : null;
  if (asi) {
    for (const [k, v] of Object.entries(asiS?.fixed || {})) asi.fixed[k] = (asi.fixed[k] || 0) + v;
    const ch = (asiS?.choose?.n ? asiS.choose : asiP?.choose) || null;
    if (ch?.n) asi.choose = { ...ch, exclude: Object.keys(asi.fixed) };
  }
  const names = tr.map((x) => norm(x.n));
  const dv = /within\s+(\d+)\s+feet/i.exec(traitText(tr, /darkvision/i));
  const resist = new Set(), damageResist = new Set();
  for (const n of names) for (const [k, [c, d]] of Object.entries(TRAIT_RESIST)) if (n === k) { c.forEach((x) => resist.add(x)); d.forEach((x) => damageResist.add(x)); }
  const skills = { fixed: [], choose: 0 };
  for (const x of tr) {
    const m = /proficiency in the (\w[\w ]*?) skill/i.exec(str(x.d));
    if (m && CLASSIC_SKILLS.includes(slug(m[1]))) skills.fixed.push(slug(m[1]));
    const c = /proficiency in (\w+) skills of your choice/i.exec(str(x.d));
    if (c) skills.choose += numWord(c[1]);
  }
  const resources = [];
  if (names.includes('relentless endurance')) resources.push({ id: 'c-relentless-endurance', en: 'Relentless Endurance', fr: 'Endurance implacable', max: 1, rec: 'long', from: 1 });
  if (names.includes('breath weapon')) resources.push({ id: 'c-breath-weapon', en: 'Breath Weapon', fr: 'Souffle', max: 1, rec: /short or long rest/i.test(traitText(tr, /breath weapon/i)) ? 'short' : 'long', from: 1 });
  const seen = new Set();
  const manual = tr.filter((x) => !HANDLED_TRAITS.test(str(x.n)) && !/table$/i.test(str(x.n))).filter((x) => { const k = norm(x.n); if (seen.has(k)) return false; seen.add(k); return true; }).map((x) => [str(x.n), str(x.fr)]);
  const sizes = /small/i.test(str(rec.sz || parent?.sz)) ? 'Small' : str(rec.sz || parent?.sz) || 'Medium';
  return {
    id: qid(ruleset, rec.id), base: rec.id, ruleset, classic: true, parent: parent?.id || null, en: str(rec.n) || rec.id, fr: str(rec.fr), size: /medium|small|large|tiny/i.test(sizes) ? cap(norm(sizes).split(' ')[0]) : 'Medium',
    speed: Number(rec.spd) || Number(parent?.spd) || Number(/(\d+)\s*feet/i.exec(traitText(tr, /^speed$/i))?.[1]) || 30,
    darkvision: dv ? Number(dv[1]) : 0, asi, hpPerLevel: names.includes('dwarven toughness') ? 1 : 0, resist: [...resist], damageResist: [...damageResist], luck: names.includes('lucky'),
    skills, languages: parseLanguages(traitText(tr, /^languages$/i)), resources, manual, traits: [...seen].length ? tr.filter((x) => !/table$/i.test(str(x.n))).map((x) => [str(x.n), str(x.fr)]) : [],
  };
}
/** Instantané compact d'une espèce pour la fiche. */
export function compactSpecies(def) {
  if (!def) return null;
  const { traits: _t, skills: _s, languages: _l, asi: _a, ...rest } = def;
  return rest;
}

// ------------------------------------------------------------ historiques et dons
/**
 * Historique classique : compétences (fixes, au choix), outils, langues, équipement (texte et po), augmentations (A5E).
 * @param {any} rec
 * @param {{ ruleset?: string }} [options]
 */
export function classicBackground(rec, { ruleset } = {}) {
  if (!rec || !rec.id) return null;
  const tr = rec.tr || [];
  const sk = traitText(tr, /^skill proficienc/i);
  const fixed = [], choice = [];
  // « Religion, and either Insight or Persuasion » ; « Insight, Religion »
  const [head, either] = sk.split(/,?\s*and\s+either\s+|,?\s*and\s+one\s+of\s+/i);
  for (const p of str(head).replace(/\band\b/gi, ',').split(/[,;]/)) { const k = slug(p.replace(/\.$/, '')); if (CLASSIC_SKILLS.includes(k)) fixed.push(k); }
  for (const p of str(either).replace(/\bor\b/gi, ',').split(/[,;]/)) { const k = slug(p.replace(/\.$/, '').replace(/ based on.*$/i, '')); if (CLASSIC_SKILLS.includes(k)) choice.push(k); }
  const lostSkills = [...str(head).split(/[,;]/), ...str(either).split(/,|\bor\b/)].map((x) => str(x).replace(/\.$/, '').replace(/^and\s+/i, '').replace(/ based on.*$/i, '')).filter((x) => x && !CLASSIC_SKILLS.includes(slug(x)));
  // « Two of your choice », « any one skill of your choice » : au choix parmi toutes les compétences
  const free = /(?:any\s+)?(one|two|three|four)\s+(?:skills?\s+)?of\s+your\s+choice/i.exec(sk);
  const freeN = free ? numWord(free[1]) : 0;
  const eq = traitText(tr, /^(suggested )?equipment$/i);
  const gp = /(\d+)\s*gp/i.exec(eq);
  const asi = parseAbilityIncrease(traitText(tr, /ability score increase/i));
  return {
    id: qid(ruleset, rec.id), base: rec.id, ruleset, classic: true, en: str(rec.n) || rec.id, fr: str(rec.fr),
    skills: freeN && !choice.length ? { fixed, choose: freeN, from: [...CLASSIC_SKILLS].filter((k) => !fixed.includes(k)) } : { fixed, choose: choice.length ? 1 : 0, from: choice },
    unknownSkills: lostSkills.filter((x) => !/of\s+your\s+choice/i.test(x)),
    tools: parseTools(traitText(tr, /^tool proficienc/i)), languages: parseLanguages(traitText(tr, /^languages?$/i)),
    equipment: eq ? equipmentItems(eq.replace(/,?\s*(?:and\s+)?a (?:belt )?pouch containing \d+\s*gp/i, '').replace(/\d+\s*gp/i, '')) : [], gp: gp ? Number(gp[1]) : 0,
    asi: asi && (Object.keys(asi.fixed).length || asi.choose.n) ? asi : null,
    features: tr.filter((x) => !/^(skill proficienc|tool proficienc|languages?|(suggested )?equipment|ability score increases?|suggested characteristics|connection and memento|adventures and advancement)/i.test(str(x.n))).map((x) => [str(x.n), str(x.fr)]),
  };
}
/** Prérequis de caractéristique d'un don (« Strength 13 or higher ») : { any: [car.], score } | null. */
export function featPrereq(pre) {
  const t = str(pre);
  const abs = [...t.matchAll(/(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)/gi)].map((m) => abOf(m[1]));
  const s = /(\d+)\s+or\s+higher/i.exec(t);
  return abs.length && s ? { any: [...new Set(abs)], score: Number(s[1]) } : null;
}
/** Prérequis de niveau d'un don (« 8th level or higher », A5E) : niveau de personnage minimal, ou 0. */
export function featLevel(pre) {
  const m = /(\d+)(?:st|nd|rd|th)\s+level\s+or\s+higher/i.exec(str(pre));
  return m ? Number(m[1]) : 0;
}
/**
 * Don classique : { id, en, fr, pre, min, level? } (level : niveau de personnage minimal, revue 2.10).
 * @type {(rec: any, o?: { ruleset?: string }) => Record<string, any>|null}
 */
export const classicFeat = (rec, { ruleset } = {}) => (rec?.id ? { id: rec.id, ruleset, en: str(rec.n) || rec.id, fr: str(rec.fr), pre: str(rec.pre), min: featPrereq(rec.pre), ...(featLevel(rec.pre) ? { level: featLevel(rec.pre) } : {}) } : null);

// ------------------------------------------------------------ catalogue d'une version
/**
 * Catalogue d'une version classique : { ruleset, classes, species, backgrounds, feats } depuis ses données (srd-classes.json,
 * et fiches maison au même format : { classes, subclasses, species, backgrounds, feats } avec des identifiants « hb-… »).
 * Une espèce parente de sous-espèces n'est pas proposée seule (on choisit la sous-espèce, qui reprend ses traits).
 * @param {Record<string, any>} [data]
 * @param {{ ruleset?: string, spells?: any[] }} [options]
 */
export function classicCatalog(data = {}, { ruleset, spells = [] } = {}) {
  const subclasses = data.subclasses || [];
  const classes = (data.classes || []).map((c) => classicClass(c, { ruleset, spells, subclasses })).filter(Boolean);
  const sp = data.species || [];
  const parents = new Set(sp.map((x) => x.of).filter(Boolean));
  const species = sp.filter((x) => !parents.has(x.id)).map((x) => classicSpecies(x, x.of ? sp.find((y) => y.id === x.of) : null, { ruleset })).filter(Boolean);
  const backgrounds = (data.backgrounds || []).map((b) => classicBackground(b, { ruleset })).filter(Boolean);
  const feats = (data.feats || []).map((f) => classicFeat(f, { ruleset })).filter(Boolean);
  return { ruleset, classes, species, backgrounds, feats };
}
/** Instantané des règles pour une fiche : { v, ruleset, classes: { id: def }, species: def? }. */
export function rulesSnapshot(ruleset, classDefs = [], speciesDef = null) {
  const classes = {};
  for (const d of classDefs) if (d) classes[d.id] = compactClass(d);
  return { v: 1, ruleset, classes, ...(speciesDef ? { species: compactSpecies(speciesDef) } : {}) };
}

// ------------------------------------------------------------ montée de niveau
/**
 * Ce qu'il faut choisir pour passer au niveau suivant d'une classe classique (même forme que levelUpOptions du 2024) :
 * { classId, classLevel, level, multiclass, classic, prereq, hp: { die, fixed, min }, features, manual, choices, spells, cols }.
 * Le multiclassage n'est pas pris en charge dans les versions classiques (refus clair : `multiclassRefused`).
 * o : { feats (dons de la version, si le MJ les autorise), allowFeats }.
 */
export function classicLevelUpOptions(sheet, def, o = {}) {
  const s = sheet || {};
  if (!def) return null;
  const e = (s.classes || []).find((x) => x.id === def.id);
  const multiclass = !e && (s.classes || []).length > 0;
  const cl = (e?.level || 0) + 1;
  const lvl = clamp((s.classes || []).reduce((t, x) => t + (Number(x.level) || 0), 0) + 1, 1, 20);
  const sub = e?.subclass || (o.subclass && def.subclasses?.[o.subclass] ? o.subclass : '');
  const choices = [];
  if (def.subclassLevel && cl === def.subclassLevel && !e?.subclass) choices.push({ kind: 'subclass', options: Object.entries(def.subclasses || {}).map(([id, x]) => ({ id, en: x.en, fr: x.fr })), free: true, name: def.subclassName });
  if ((def.asi || []).includes(cl)) choices.push({ kind: 'feat', default: 'ability-score-improvement', classic: true, feats: o.allowFeats ? (o.feats || []).map((x) => ({ id: x.id, en: x.en, fr: x.fr, pre: x.pre, ...(x.level ? { level: x.level } : {}) })) : [] });
  const con = abilityMod(Number(s.abilities?.con) || 10);
  const spB = cl > 1 ? tableSpells(def, cl - 1, s.abilities) : 0, spA = tableSpells(def, cl, s.abilities);
  const cB = cl > 1 ? tableCantrips(def, cl - 1) : 0, cA = tableCantrips(def, cl);
  let spells = null;
  if (def.caster) {
    const maxLevel = tableMaxSpellLevel(def, cl);
    spells = { cantrips: cA, prepared: spA, known: !!def.known, maxLevel, newCantrips: Math.max(0, cA - cB), newPrepared: Math.max(0, (spA || 0) - (spB || 0)),
      ...(def.spellbook ? { spellbook: cl === 1 ? def.spellbook.start : def.spellbook.perLevel } : {}), list: def.list, change: def.known ? { when: 'level', count: 'one' } : { when: 'long', count: 'any' } };
    if (cA > cB) choices.push({ kind: 'cantrips', n: cA - cB });
    if (def.known && spA > spB) choices.push({ kind: 'spells', n: spA - spB, maxLevel });
    if (def.spellbook && cl > 1) choices.push({ kind: 'spellbook', n: def.spellbook.perLevel, maxLevel });
  }
  const features = classicFeaturesAt(def, cl, sub);
  return {
    classId: def.id, en: def.en, fr: def.fr, classLevel: cl, level: lvl, multiclass, classic: true, ruleset: def.ruleset,
    ...(multiclass ? { multiclassRefused: true } : {}),
    prereq: { ok: !multiclass, missing: [], groups: [] }, subclass: sub || null,
    hp: { die: def.hd, fixed: Math.max(1, def.fixed + con) + (getSpeciesHp(s) || 0), min: 1 },
    features, manual: features.filter((x) => !HANDLED_FEATURES.test(x.en) && !(def.resources || []).some((r) => norm(r.en) === norm(x.en)) && !(def.subclassName && x.en === def.subclassName.en)), choices, spells, speciesSpells: [],
    cols: tableCols(def, cl).map((c) => ({ ...c, before: cl > 1 ? (step((def.cols.find((x) => x.n === c.n) || {}).v || {}, cl - 1) || '—') : '—' })),
    pb: profBonus(lvl),
  };
}
/** Aptitudes que la fiche applique d'elle-même (le reste est listé « à appliquer à la main »). */
export const HANDLED_FEATURES = /^(ability score improvement|improvement|spellcasting|pact magic|extra attack|multiattack|unarmored defense|hit points|proficiencies|equipment|starting equipment|core [\w ]+ traits)$/i;
/**
 * Ce que derive() montre d'une fiche classique : { ruleset, classes: [{ classId, cols, features }], manual, species } ;
 * features : aptitudes acquises jusqu'au niveau de classe ([{ level, en, fr, sub?, auto }]), auto = appliquée par la fiche.
 */
export function classicSheetInfo(s) {
  if (!s?.rules || !isClassicRuleset(s.ruleset)) return null;
  const classes = [];
  const manual = [];
  for (const e of s.classes || []) {
    const def = getClass(e.id);
    if (!def?.classic) continue;
    const features = [];
    for (let l = 1; l <= e.level; l++) {
      for (const f of classicFeaturesAt(def, l, e.subclass)) {
        const auto = HANDLED_FEATURES.test(f.en) || !!(def.resources || []).some((r) => norm(r.en) === norm(f.en)) || (def.subclassName && f.en === def.subclassName.en);
        if (/^(hit points|proficiencies|equipment|starting equipment|core [\w ]+ traits)$/i.test(f.en)) continue; // création : déjà recopiés
        features.push({ level: l, en: f.en, fr: f.fr, ...(f.sub ? { sub: f.sub } : {}), auto });
        if (!auto) manual.push({ level: l, en: f.en, fr: f.fr, source: def.id });
      }
    }
    classes.push({ classId: def.id, cols: tableCols(def, e.level), features, ...(def.subclassLevel ? { subclassLevel: def.subclassLevel } : {}), ...(def.list ? {} : def.caster ? { noList: true } : {}) });
  }
  const sp = s.rules.species;
  for (const [en, fr] of sp?.manual || []) manual.push({ level: 1, en, fr, source: sp.id });
  for (const [en, fr] of s.build?.classicManual || []) manual.push({ level: 1, en, fr, source: 'background' });
  return { ruleset: s.ruleset, classes, manual };
}
// PV supplémentaires d'espèce (Dwarven Toughness) : lus dans l'instantané de la fiche
const getSpeciesHp = (s) => Number(s?.rules?.species?.hpPerLevel) || 0;

/** Message d'erreur du multiclassage classique (FR, EN). */
export const MULTICLASS_REFUSED = Object.freeze({
  fr: 'Multiclassage pas encore pris en charge par la fiche dans cette version de règles : vois avec le MJ (la fiche peut se tenir à la main).',
  en: "Multiclassing isn't supported by the sheet in this rules version yet: check with the GM (the sheet can be kept by hand).",
});

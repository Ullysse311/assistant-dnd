/* Coller un bloc de texte (contenu maison) : logique pure, sans DOM, testée par test/web/coller.test.js.
   Le MJ colle un bloc de stats de monstre ou un sort (copié d'un PDF, d'une page web ou tapé), en anglais ou en
   français, au format 2024 (« AC 15 Initiative +2 (12) », « CR 1/4 (XP 50; PB +2) ») ou 2014 (« Armor Class 15 »,
   « Challenge 1/4 (50 XP) ») ; parseBlock en tire une fiche au format des données SRD (celui de _maison-logic.js),
   avec la liste de ce qui a été reconnu et de ce qui manque. Rien n'est enregistré ici : le formulaire est rempli
   et le MJ vérifie.
   - Nettoyage des copies de PDF : ligatures, espaces insécables, traits d'union conditionnels, césures en fin de
     ligne, signes moins typographiques, marques Markdown (#, **, _).
   - Les champs structurés suivent la convention des données (anglais, pieds) : en français, tailles, types,
     alignements, compétences, dégâts, états, sens et distances sont convertis (9 m → 30 ft.). Les textes (traits,
     actions, description) restent dans la langue du bloc collé. */
import { SKILLS, CONDITIONS, EXHAUSTION, DAMAGE_TYPES, LANGUAGES } from '../../../shared/i18n-terms.js';
import { SCHOOLS, SIZES, CRS } from './_maison-logic.js';

export const MAX_PASTE = 60000;
const ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const ABBR = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA', for: 'STR', sag: 'WIS' };
/** Champs importants : signalés « à vérifier » s'ils n'ont pas été reconnus. */
export const IMPORTANT = { monstre: ['n', 'sz', 'ty', 'ac', 'hp', 'spd', 'ab', 'cr', 'ac_'], sort: ['n', 'lvl', 'sch', 'ct', 'rng', 'cmp', 'dur', 'd'] };

const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’`]/g, '\'').replace(/\s+/g, ' ').trim();
const MINUS = /[−–—‒]/g;
const int = (s) => { const n = Number.parseInt(String(s ?? '').replace(MINUS, '-').replace(/\s+/g, ''), 10); return Number.isFinite(n) ? n : null; };
const SMALL_TITLE = new Set(['of', 'the', 'and', 'a', 'an', 'in', 'on', 'to', 'or', 'de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'au', 'aux']);
/** Nom tout en capitales (titre d'un PDF de 2014) → « Swarm of Bats ». */
const titleCase = (s) => s.toLowerCase().split(' ').map((w, i) => (i > 0 && SMALL_TITLE.has(w) ? w : w.replace(/(^|[/-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()))).join(' ');
const cap = (s) => String(s || '').replace(/^\p{L}/u, (m) => m.toUpperCase());
const metersToFeet = (m) => { const n = Number(String(m).replace(',', '.')); return Number.isFinite(n) ? Math.max(5, Math.round(n / 0.3 / 5) * 5) : null; };
const kmToMiles = (k) => { const n = Number(String(k).replace(',', '.')); return Number.isFinite(n) ? Math.max(1, Math.round(n / 1.5)) : null; };

// ------------------------------------------------------------ nettoyage
/** Texte collé → lignes nettoyées (les lignes vides restent : elles séparent des paragraphes). */
export function cleanLines(raw) {
  const s = String(raw ?? '').slice(0, MAX_PASTE)
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\u202f\u2007\u2009\u200a\u3000]/g, ' ')
    .replace(/\u00ad|\u200b|\u200c|\u200d|\u2060|\ufeff/g, '')
    .replace(/\ufb01/g, 'fi').replace(/\ufb02/g, 'fl').replace(/\ufb00/g, 'ff').replace(/\ufb03/g, 'ffi').replace(/\ufb04/g, 'ffl').replace(/[\ufb05\ufb06]/g, 'st')
    .replace(/[\u2010\u2011]/g, '-')
    .replace(/\t/g, ' ');
  const lines = s.split('\n').map((l) => l
    .replace(/^\s*#{1,6}\s+/, '')
    .replace(/^\s*>\s?/, '')
    .replace(/^\s*[-•▪◦]\s+(?=\S)/, '')
    .replace(/\*{1,3}|_{2,3}/g, '')
    .replace(/^\|+|\|+$/g, '').replace(/\s*\|\s*/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim());
  // césures : « attaque de dra-\ngon » → « dragon » (minuscule de part et d'autre seulement)
  const out = [];
  for (const l of lines) {
    const prev = out.length ? out[out.length - 1] : null;
    if (prev && /\p{Ll}-$/u.test(prev) && /^\p{Ll}/u.test(l)) out[out.length - 1] = prev.slice(0, -1) + l;
    else out.push(l);
  }
  return out;
}

// ------------------------------------------------------------ langue et genre
/** 'fr' ou 'en' selon les intitulés présents. */
export function detectLang(text) {
  const t = String(text || '');
  const fr = (t.match(/\b(Classe d['’]armure|Points de vie|Vitesse|Compétences|Jets de sauvegarde|Langues|Sens|Puissance|Facteur de puissance|Actions bonus|Réactions|Actions légendaires|Temps d['’]incantation|Portée|Composantes|Durée|niveau|de taille|Instantanée|mètres|FOR|SAG|PV|CA|FP|jusqu['’]à|une|des|les|vous|est)\b/g) || []).length;
  const en = (t.match(/\b(Armor Class|Hit Points|Speed|Skills|Saving Throws|Languages|Senses|Challenge|Bonus Actions|Reactions|Legendary Actions|Casting Time|Range|Components|Duration|level|Instantaneous|feet|ft|STR|WIS|HP|AC|CR|up to|the|of|and|you|its)\b/g) || []).length;
  return fr > en ? 'fr' : 'en';
}

/** 'monstre', 'sort' ou null selon les intitulés présents. */
export function detectKind(text) {
  const t = String(text || '');
  let m = 0, s = 0;
  if (/^\s*(?:AC|CA|Armou?r Class|Classe d['’]armure)\s*:?\s*\d/im.test(t)) m += 2;
  if (/^\s*(?:HP|PV|Hit Points|Points de vie)\s*:?\s*\d/im.test(t)) m += 2;
  if (/^\s*(?:Challenge|CR|FP|Facteur de puissance|Puissance|Dangerosité)\s*:?\s*\d/im.test(t)) m += 2;
  if (/^\s*(?:Speed|Vitesse)\s*:?\s*\d/im.test(t)) m += 1;
  if (/\b(?:STR|FOR)\b[\s\S]{0,60}\bDEX\b[\s\S]{0,60}\bCON\b/i.test(t)) m += 2;
  if (/^\s*(?:Casting Time|Temps d['’]incantation|Durée d['’]incantation)\b/im.test(t)) s += 3;
  if (/^\s*(?:Components|Composantes)\s*:?\s*[VSM]\b/im.test(t)) s += 2;
  if (/^\s*(?:Range|Portée)\s*:/im.test(t)) s += 1;
  if (/^\s*(?:Duration|Durée)\s*:/im.test(t)) s += 1;
  if (/\b(?:cantrip|sort mineur|tour de magie)\b|\blevel \d\b|\b\d(?:st|nd|rd|th)[- ]level\b|\bniveau \d\b/i.test(t)) s += 1;
  if (m >= 3 && m > s) return 'monstre';
  if (s >= 3 && s > m) return 'sort';
  return null;
}

// ------------------------------------------------------------ dictionnaires FR → données (anglais)
const SIZE_FR = { tp: 'Tiny', 'tres petite': 'Tiny', p: 'Small', petite: 'Small', m: 'Medium', moyenne: 'Medium', g: 'Large', grande: 'Large', tg: 'Huge', 'tres grande': 'Huge', gig: 'Gargantuan', gigantesque: 'Gargantuan', gi: 'Gargantuan' };
const TYPE_FR = { aberration: 'aberration', bete: 'beast', celeste: 'celestial', 'creature artificielle': 'construct', artificiel: 'construct', artificielle: 'construct', construct: 'construct', dragon: 'dragon', elementaire: 'elemental', fee: 'fey', fielon: 'fiend', geant: 'giant', humanoide: 'humanoid', monstruosite: 'monstrosity', vase: 'ooze', plante: 'plant', 'mort-vivant': 'undead', 'mort vivant': 'undead' };
const TYPE_PLURAL_FR = { betes: 'beasts', 'morts-vivants': 'undead', 'morts vivants': 'undead', fees: 'fey', fielons: 'fiends', aberrations: 'aberrations', elementaires: 'elementals' };
const ALIGN_FR = { loyal: 'lawful', loyale: 'lawful', chaotique: 'chaotic', neutre: 'neutral', bon: 'good', bonne: 'good', mauvais: 'evil', mauvaise: 'evil' };
const MOVE_FR = { escalade: 'Climb', nage: 'Swim', natation: 'Swim', vol: 'Fly', creusement: 'Burrow', fouissement: 'Burrow', fouille: 'Burrow' };
const SENSE_FR = [[/vision dans le noir|vision nocturne/i, 'Darkvision'], [/vision aveugle/i, 'Blindsight'], [/perception des vibrations|sens des vibrations/i, 'Tremorsense'], [/vision (?:parfaite|veritable|véritable|lucide)/i, 'Truesight'], [/perception passive/i, 'Passive Perception']];
const CLASS_FR = { barbare: 'Barbarian', barde: 'Bard', clerc: 'Cleric', druide: 'Druid', ensorceleur: 'Sorcerer', guerrier: 'Fighter', magicien: 'Wizard', moine: 'Monk', occultiste: 'Warlock', sorcier: 'Warlock', paladin: 'Paladin', rodeur: 'Ranger', roublard: 'Rogue', artificier: 'Artificer' };
const CLASS_EN = ['Artificer', 'Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard'];

const findIn = (list, q) => { const f = fold(q).replace(/-/g, ' '); return list.find((e) => [fold(e.en), fold(e.fr), e.id.replace(/-/g, ' '), ...(e.alias || []).map(fold)].includes(f)) || null; };
const condOf = (q) => {
  const f = fold(q).replace(/-/g, ' ');
  if (f.length < 3) return null;
  if ([fold(EXHAUSTION.en), fold(EXHAUSTION.fr), 'epuise'].includes(f)) return EXHAUSTION;
  return findIn(CONDITIONS, f) || CONDITIONS.find((c) => f.length >= 5 && [fold(c.fr), fold(c.en)].some((x) => x.startsWith(f.slice(0, -1)) || f.startsWith(x))) || null;
};
const damageOf = (q) => findIn(DAMAGE_TYPES, q);

const SKILL_ALIAS = { perspicacite: 'Insight', 'connaissance des betes': 'Animal Handling', 'dressage des animaux': 'Animal Handling', 'art de la scene': 'Performance' };
/** « Discrétion +6, Perception +4 » → « Stealth +6, Perception +4 » (noms inconnus gardés). */
function skillsText(v) {
  return String(v || '').split(/\s*[,;]\s*/).map((part) => {
    const m = /^(.+?)\s*([+\-−–]\s*\d+)$/.exec(part.trim());
    if (!m) return part.trim();
    const sk = findIn(SKILLS, m[1])?.en || SKILL_ALIAS[fold(m[1])];
    return `${sk || m[1].trim()} ${m[2].replace(MINUS, '-').replace(/\s+/g, '').replace(/^-/, '−')}`;
  }).filter(Boolean).join(', ');
}
/** « Dex +5, Sag +3 » → « DEX +5, WIS +3 ». */
function savesText(v) {
  return String(v || '').split(/\s*[,;]\s*/).map((part) => {
    const m = /^([A-Za-zÀ-ÿ]+)\.?\s*([+\-−–]\s*\d+)$/.exec(part.trim());
    if (!m) return part.trim();
    const k = fold(m[1]).slice(0, 3);
    const ab = ABBR[k] || ({ fo: 'STR' })[k.slice(0, 2)] || m[1].toUpperCase();
    return `${ab} ${m[2].replace(MINUS, '-').replace(/\s+/g, '').replace(/^-/, '−')}`;
  }).filter(Boolean).join(', ');
}
/** Liste de dégâts (résistances…) : types connus en anglais minuscule, le reste tel quel. */
function damageText(v, lang) {
  let s = String(v || '').trim();
  if (lang === 'fr') {
    s = s.replace(/\b(contondants?|perforants?|tranchants?)\b/gi, (w) => damageOf(w.replace(/s$/i, ''))?.en.toLowerCase() || w)
      .replace(/\bdes attaques non magiques\b/gi, 'nonmagical attacks').replace(/\bnon magiques?\b/gi, 'nonmagical');
  }
  return s.split(/\s*,\s*/).map((w) => { const d = damageOf(w.replace(/^(?:et|and)\s+/i, '')); return d ? d.en.toLowerCase() : w; }).join(', ');
}
/** Liste d'états : noms anglais (Poisoned…). */
function conditionsText(v) {
  return String(v || '').split(/\s*[,;]\s*/).map((w) => { const c = condOf(w.replace(/^(?:et|and)\s+/i, '')); return c ? c.en : w.trim(); }).filter(Boolean).join(', ');
}
/** « Immunities Poison; Poisoned » (2024) : dégâts d'un côté, états de l'autre. */
function splitImmunities(v, lang) {
  const dmg = [], cond = [];
  for (const raw of String(v || '').split(/\s*[;,]\s*/)) {
    const w = raw.replace(/^(?:et|and)\s+/i, '').trim();
    if (!w) continue;
    const c = condOf(w);
    if (c && !damageOf(w)) cond.push(c.en);
    else dmg.push(damageText(w, lang));
  }
  return { imm: dmg.join(', '), ci: cond.join(', ') };
}
/** Distances d'un texte : « 9 m » → « 30 ft. », « 1,5 km » → « 1 mile ». */
const feetIn = (s) => String(s || '')
  .replace(/(\d+(?:[.,]\d+)?)\s*(?:kilomètres?|km)(?![\p{L}])/giu, (m0, n) => { const mi = kmToMiles(n); return `${mi} mile${mi > 1 ? 's' : ''}`; })
  .replace(/(\d+(?:[.,]\d+)?)\s*(?:mètres?|metres?|m)(?![\p{L}])\.?/giu, (m0, n) => `${metersToFeet(n)} ft.`);
/** Vitesse : « 9 m, escalade 9 m, vol 18 m (vol stationnaire) » → « 30 ft., Climb 30 ft., Fly 60 ft. (hover) ». */
function speedText(v, lang) {
  let s = String(v || '').trim();
  if (lang === 'fr' || /\d\s*m\b/.test(s)) {
    s = s.replace(/\(?\s*vol stationnaire\s*\)?/gi, '(hover)');
    s = s.replace(/\b(escalade|nage|natation|vol|creusement|fouissement)\b/gi, (w) => MOVE_FR[fold(w)] || w);
    s = feetIn(s);
  }
  s = s.replace(/\b(climb|swim|fly|burrow)\b/gi, (w) => cap(w.toLowerCase())).replace(/\bft\b(?!\.)/g, 'ft.').replace(/\s*\(\s*hover\s*\)/i, ' (hover)');
  return s.replace(/\s{2,}/g, ' ').trim();
}
/** Sens : « vision dans le noir 18 m, Perception passive 9 » → « Darkvision 60 ft.; Passive Perception 9 ». */
function sensesText(v, lang) {
  let s = String(v || '').trim();
  if (lang === 'fr' || /\d\s*m\b/.test(s)) {
    for (const [re, en] of SENSE_FR) s = s.replace(new RegExp(re.source, 'gi'), en);
    s = s.replace(/\(aveugle au-delà de (?:ce rayon|cette distance)\)/gi, '(blind beyond this radius)');
    s = feetIn(s);
  }
  s = s.replace(/\b(darkvision|blindsight|tremorsense|truesight)\b/gi, (w) => cap(w.toLowerCase())).replace(/\bpassive perception\b/gi, 'Passive Perception').replace(/\bft\b(?!\.)/g, 'ft.');
  const parts = s.split(/\s*[;,]\s*(?![^()]*\))/).map((x) => x.trim()).filter(Boolean);
  const passive = parts.filter((x) => /^Passive Perception/i.test(x));
  const rest = parts.filter((x) => !/^Passive Perception/i.test(x));
  return [rest.join(', '), ...passive].filter(Boolean).join('; ');
}
function languagesText(v, lang) {
  const s = String(v || '').trim();
  if (lang !== 'fr') return s;
  if (/^(?:aucune?|—|-)$/i.test(s)) return 'None';
  return s.split(/\s*,\s*/).map((w) => { const l = findIn(LANGUAGES, w); return l ? l.en : w; }).join(', ');
}
function alignmentText(v, lang) {
  const s = String(v || '').trim().replace(/\.$/, '');
  const f = fold(s);
  if (!f) return '';
  if (/^(?:sans alignement|non aligne(?:e)?|unaligned)$/.test(f)) return 'unaligned';
  if (/^(?:tout alignement|n'importe quel alignement|any alignment)$/.test(f)) return 'any alignment';
  if (lang !== 'fr') return s.toLowerCase();
  const words = f.split(/\s+/);
  if (words.every((w) => ALIGN_FR[w])) {
    const en = words.map((w) => ALIGN_FR[w]);
    return (en.length === 2 && en[0] === 'neutral' && en[1] === 'neutral') ? 'neutral' : en.join(' ');
  }
  return s;
}

// ------------------------------------------------------------ lignes « Nom. Texte »
const EN_SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'or', 'the', 'to', 'with', 'vs', 'per']);
const FR_START = new Set(['le', 'la', 'les', 'l', 'un', 'une', 'il', 'elle', 'ils', 'elles', 'si', 'quand', 'lorsque', 'lorsqu', 'chaque', 'cette', 'ce', 'cet', 'ces', 'sa', 'son', 'ses', 'leur', 'leurs', 'en', 'au', 'aux', 'pour', 'de', 'du', 'des', 'd', 'dans', 'sur', 'avec', 'par', 'toute', 'tout', 'tous', 'toutes', 'on', 'pendant', 'apres', 'avant', 'jusqu', 'celui', 'celle', 'cela', 'qui', 'que', 'mais', 'puis', 'sinon', 'touche', 'echec', 'reussite']);
const EN_START = new Set(['the', 'a', 'an', 'it', 'its', 'if', 'when', 'each', 'this', 'that', 'these', 'those', 'on', 'in', 'as', 'while', 'until', 'any', 'hit', 'failure', 'success', 'trigger', 'response']);
/** « Nom. Texte » au début d'une ligne → { n, d } si le nom ressemble à un nom d'aptitude, sinon null. */
export function entryHead(line, lang = 'en') {
  const l = String(line || '');
  if (!/^\p{Lu}/u.test(l)) return null;
  let depth = 0, cut = -1;
  for (let i = 0; i < Math.min(l.length, 110); i++) {
    const c = l[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === '.' && depth === 0 && (i === l.length - 1 || l[i + 1] === ' ')) { cut = i; break; }
    else if (/[!?;]/.test(c) && depth === 0) return null;
  }
  if (cut < 1) return null;
  const n = l.slice(0, cut).trim();
  const d = l.slice(cut + 1).trim();
  const bare = n.replace(/\([^)]*\)/g, ' ').trim();
  if (!bare || /\d{3,}/.test(bare) || /:/.test(n)) return null;
  const words = bare.split(/\s+/);
  if (words.length > 8 || n.length > 90) return null;
  const first = fold(words[0]).replace(/['’].*$/, '');
  const titleCase = words.every((w, i) => /^[\p{Lu}\d]/u.test(w) || (i > 0 && EN_SMALL.has(w.toLowerCase())) || /^[/\-–&+]/.test(w));
  if (titleCase && !EN_START.has(first)) return { n, d };
  if (lang === 'fr' && words.length <= 6 && !FR_START.has(first) && !/[,]/.test(bare)) return { n, d };
  return null;
}
const TERMINAL = /[.!?:)»”"]$/;
const LA_USES = /^(Legendary Action Uses|Utilisations? d['’]actions? légendaires?)\s*:\s*(.*)$/i;
const LISTY = /^(?:At Will|At will|\d+\/[Dd]ay|Cantrips|\d+(?:st|nd|rd|th)[ -]level|À volonté|\d+\/jour|Sorts mineurs|Tours de magie|Niveau \d)\b/;
/**
 * Lignes d'une section → [{ n, d }] (lignes repliées recollées ; texte d'avant le premier nom → intro).
 * Un nom n'est cherché qu'en début de paragraphe : ligne précédente finie par un point, nettement plus courte
 * que les autres (fin de paragraphe d'un PDF) ou ligne de liste de sorts (« At will: … »).
 */
function entries(lines, lang) {
  const out = [];
  let intro = '';
  let prev = '';
  const max = Math.max(0, ...lines.map((l) => String(l || '').trim().length));
  for (const raw of lines) {
    const l = raw.trim();
    if (!l) { prev = ''; continue; }
    const cur = out[out.length - 1];
    const lastSeg = cur ? cur.d.split('\n').pop() : '';
    const boundary = !out.length || !prev || TERMINAL.test(prev) || (max > 50 && prev.length < max * 0.7) || LISTY.test(lastSeg);
    const uses = LA_USES.exec(l);
    const variant = /^(Variant|Variante)\s*:\s*([^.]{1,80})\.\s+(.*)$/.exec(l);
    const head = uses ? { n: uses[1], d: uses[2] } : variant && boundary ? { n: `${variant[1]}: ${variant[2]}`, d: variant[3] } : boundary ? entryHead(l, lang) : null;
    if (head) out.push({ n: head.n, d: head.d });
    else if (cur) {
      const listy = /:$/.test(prev) || LISTY.test(l);
      cur.d = cur.d ? `${cur.d}${listy ? '\n' : ' '}${l}` : l;
    } else intro = intro ? `${intro} ${l}` : l;
    prev = l;
  }
  return { list: out.map((e) => ({ n: e.n, d: e.d.trim() })), intro: intro.trim() };
}

// ------------------------------------------------------------ monstre
const SIZE_WORD = '(Tiny|Small|Medium|Large|Huge|Gargantuan)';
const LABELS_M = [
  ['ac', /^(?:AC|CA|Armou?r Class|Classe d['’]armure)\b\s*:?\s*(?=\d)/i],
  ['hp', /^(?:HP|PV|Hit Points|Points de vie)\b\s*:?\s*(?=\d)/i],
  ['spd', /^(?:Speed|Vitesse)\b\s*:?\s*/i],
  ['sv', /^(?:Saving Throws|Saves|Jets de sauvegarde)\b\s*:?\s*/i],
  ['sk', /^(?:Skills|Compétences)\s*:?\s*/i],
  ['vul', /^(?:Damage Vulnerabilities|Vulnerabilities|Vulnérabilités(?: aux dégâts)?)\s*:?\s*/i],
  ['res', /^(?:Damage Resistances|Resistances|Résistances(?: aux dégâts)?)\s*:?\s*/i],
  ['imm', /^(?:Damage Immunities|Immunités (?:contre|aux) (?:les )?dégâts)\s*:?\s*/i],
  ['ci', /^(?:Condition Immunities|Immunités (?:contre|aux) (?:les )?(?:états|conditions))\s*:?\s*/i],
  ['immAll', /^(?:Immunities|Immunités)\s*:?\s*/i],
  ['gear', /^(?:Gear|Équipement|Equipement)\s*:?\s*/i],
  ['sen', /^(?:Senses|Sens)\b\s*:?\s*(?=.*(?:\d|passive|passif|vision|perception))/i],
  ['lng', /^(?:Languages|Langues)\s*:?\s*/i],
  ['cr', /^(?:Challenge|CR|FP|Facteur de puissance|Puissance|Dangerosité|Indice de dangerosité)\b\s*:?\s*(?=\d)/i],
  ['pb', /^(?:Proficiency Bonus|Bonus de maîtrise)\b/i],
  ['init', /^(?:Initiative)\b/i],
];
const SECTIONS = [
  ['tr', /^(?:Traits|Special Traits|Traits spéciaux|Capacités|Aptitudes)\s*:?$/i],
  ['ac_', /^Actions\s*:?$/i],
  ['ba', /^(?:Bonus Actions|Actions bonus|Actions bonus)\s*:?$/i],
  ['re', /^(?:Reactions|Réactions)\s*:?$/i],
  ['la', /^(?:Legendary Actions|Actions légendaires)\s*:?$/i],
  ['lair', /^(?:Lair Actions|Actions de repaire|Actions d['’]antre|Regional Effects|Effets régionaux|Mythic Actions|Actions mythiques)\s*:?$/i],
];
const sectionOf = (l) => (SECTIONS.find(([, re]) => re.test(l)) || [null])[0];
const isAbilityLine = (l) => /^(?:STR|DEX|CON|INT|WIS|CHA|FOR|SAG|MOD|SAVE|JS|Mod|Save)\b/i.test(l) || /^[\d\s()+\-−–]+$/.test(l);

/** Ligne de type : { sz, ty, al } ou null. */
export function typeLine(line, lang = 'en') {
  const l = String(line || '').trim();
  if (!l || l.length > 140) return null;
  const en = new RegExp(`^${SIZE_WORD}(?:\\s+or\\s+${SIZE_WORD})?\\s+(.+?)(?:,\\s*([^,]+))?$`, 'i').exec(l);
  if (en) {
    const sz = SIZES.find((x) => x.toLowerCase() === en[1].toLowerCase());
    let ty = en[3].replace(/\([^)]*\)/g, '').replace(/\s{2,}/g, ' ').trim().toLowerCase();
    if (/^swarm of /i.test(ty)) ty = ty.replace(/\s+/g, ' ');
    return { sz, ty, al: en[4] ? alignmentText(en[4], 'en') : '' };
  }
  const fr = /^(.+?)\s+de taille\s+(TP|P|M|G|TG|Gig|Gi|très petite|petite|moyenne|grande|très grande|gigantesque)\b(.*?)(?:,\s*([^,]+))?$/i.exec(l);
  if (fr) {
    const sz = SIZE_FR[fold(fr[2])];
    const head = fold(fr[1].replace(/\([^)]*\)/g, ' '));
    let ty = TYPE_FR[head] || TYPE_FR[head.replace(/s$/, '')] || '';
    if (/^nuee/.test(head)) {
      const sub = /de\s+(\S+(?:[- ]vivants)?)\s+de taille\s+(TP|P|M)/i.exec(fr[3] || '');
      const what = sub ? (TYPE_PLURAL_FR[fold(sub[1])] || fold(sub[1])) : 'beasts';
      const s2 = sub ? SIZE_FR[fold(sub[2])] : 'Tiny';
      ty = `swarm of ${String(s2 || 'Tiny').toLowerCase()} ${what}`;
    }
    if (!ty) ty = fr[1].replace(/\([^)]*\)/g, '').trim().toLowerCase();
    return { sz, ty, al: fr[4] ? alignmentText(fr[4], 'fr') : '' };
  }
  if (lang === 'fr') {
    const fr2 = /^(très petite|petite|moyenne|grande|très grande|gigantesque)\s+(.+?)(?:,\s*([^,]+))?$/i.exec(l);
    if (fr2 && TYPE_FR[fold(fr2[2].replace(/\([^)]*\)/g, ' '))]) return { sz: SIZE_FR[fold(fr2[1])], ty: TYPE_FR[fold(fr2[2].replace(/\([^)]*\)/g, ' '))], al: fr2[3] ? alignmentText(fr2[3], 'fr') : '' };
  }
  return null;
}

/** Caractéristiques depuis le texte des statistiques : { ab: [6], saves: { str: n } } ou null. */
export function abilities(text) {
  const t = String(text || '').replace(MINUS, '-');
  const ab = {}, save = {}, mod = {};
  const key = (s) => { const k = fold(s); return k === 'for' ? 'str' : k === 'sag' ? 'wis' : k; };
  // 2024 : « Str 10 +0 +0 » (valeur, modificateur, sauvegarde)
  for (const m of t.matchAll(/\b(STR|DEX|CON|INT|WIS|CHA|FOR|SAG)\b\s*:?\s*(\d{1,2})\s+([+-]\s?\d{1,2})\s+([+-]\s?\d{1,2})/gi)) {
    const k = key(m[1]);
    if (ab[k] == null) { ab[k] = int(m[2]); mod[k] = int(m[3]); save[k] = int(m[4]); }
  }
  // en-tête « STR DEX CON INT WIS CHA » puis six valeurs « 8 (−1) 14 (+2) … »
  if (Object.keys(ab).length < 6) {
    const h = /\b(?:STR|FOR)\b\s+DEX\s+CON\s+INT\s+(?:WIS|SAG)\s+CHA\b([\s\S]*)/i.exec(t);
    if (h) {
      const vals = [...h[1].matchAll(/(\d{1,2})\s*\(\s*[+-]?\s?\d{1,2}\s*\)/g)].slice(0, 6).map((m) => int(m[1]));
      if (vals.length === 6) ABIL.forEach((k, i) => { if (ab[k] == null) ab[k] = vals[i]; });
    }
  }
  // 2014 : « STR 8 (−1) » ou « FOR\n8 (-1) »
  if (Object.keys(ab).length < 6) {
    for (const m of t.matchAll(/\b(STR|DEX|CON|INT|WIS|CHA|FOR|SAG)\b\s*:?\s*(\d{1,2})\s*\(\s*[+-]?\s?\d{1,2}\s*\)/gi)) {
      const k = key(m[1]);
      if (ab[k] == null) ab[k] = int(m[2]);
    }
  }
  if (!ABIL.every((k) => Number.isInteger(ab[k]) && ab[k] >= 1 && ab[k] <= 30)) return null;
  const saves = {};
  for (const k of ABIL) if (save[k] != null && mod[k] != null && save[k] !== mod[k]) saves[k] = save[k];
  return { ab: ABIL.map((k) => ab[k]), saves };
}

/** Bloc de monstre (lignes nettoyées) → { data, found, unknown }. */
export function parseMonster(lines, lang = 'en') {
  const L = lines.slice();
  const data = {};
  const found = new Set();
  const unknown = [];
  const set = (k, v) => { if (v === undefined || v === null || v === '') return; data[k] = v; found.add(k); };
  const nonEmpty = (i) => L[i] && L[i].trim();
  // ligne de type (taille, type, alignement) et nom juste au-dessus ; ce qui précède = présentation
  let ti = -1;
  for (let i = 0; i < Math.min(L.length, 40); i++) { if (nonEmpty(i) && !LABELS_M.some(([, re]) => re.test(L[i])) && typeLine(L[i], lang)) { ti = i; break; } }
  let ni = -1;
  if (ti > 0) { for (let i = ti - 1; i >= 0; i--) if (nonEmpty(i)) { ni = i; break; } }
  if (ni < 0) { for (let i = 0; i < L.length; i++) if (nonEmpty(i)) { if (!LABELS_M.some(([, re]) => re.test(L[i])) && !sectionOf(L[i])) ni = i; break; } }
  const lore = ni > 0 ? L.slice(0, ni).filter((x) => x.trim()).join(' ') : '';
  if (ni >= 0) {
    let n = L[ni].replace(/[.:]$/, '').trim();
    if (n === n.toUpperCase() && /\p{L}/u.test(n)) n = titleCase(n);
    set('n', n.slice(0, 120));
    if (lang === 'fr') set('fr', n.slice(0, 120));
  }
  if (ti >= 0) { const t = typeLine(L[ti], lang); set('sz', t.sz); set('ty', t.ty); set('al', t.al); }
  // zone des statistiques : jusqu'à la première section ou, après le FP, jusqu'au premier « Nom. Texte »
  const start = Math.max(ni, ti) + 1;
  const stats = [];
  let i = start;
  let seenCr = false;
  for (; i < L.length; i++) {
    const l = L[i];
    if (!l) continue;
    if (sectionOf(l)) break;
    const label = LABELS_M.find(([, re]) => re.test(l));
    if (label) { seenCr = seenCr || label[0] === 'cr'; stats.push(l); continue; }
    if (seenCr && !isAbilityLine(l) && !/^\(/.test(l)) break;
    if (!seenCr && entryHead(l, lang) && !isAbilityLine(l) && stats.length && TERMINAL.test(stats[stats.length - 1]) && /[.!?)]$/.test(l)) break;
    stats.push(l);
  }
  // lignes collées par le PDF : « AC 17 Initiative +2 (12) HP 21 (6d6) Speed 30 ft. »
  const split = stats.flatMap((l) => l.replace(/\s(?=(?:HP|PV|Hit Points|Points de vie|Speed|Vitesse|Initiative)\s+[+\-−\d])/g, '\n').split('\n'));
  const vals = {};
  let lastKey = null;
  for (const l of split) {
    const label = LABELS_M.find(([, re]) => re.test(l));
    if (label) { lastKey = vals[label[0]] === undefined ? label[0] : null; if (lastKey) vals[lastKey] = l.replace(label[1], '').trim(); continue; }
    if (isAbilityLine(l) || /\b(?:STR|DEX|CON|INT|WIS|CHA|FOR|SAG)\b\s*:?\s*\d/i.test(l)) { lastKey = null; continue; }
    if (lastKey && !['ac', 'hp', 'cr', 'pb', 'init'].includes(lastKey)) vals[lastKey] = `${vals[lastKey]} ${l}`.trim();
    else unknown.push(l);
  }
  const statsText = split.join('\n');
  if (vals.ac != null) { const m = /^(\d{1,2})/.exec(vals.ac); if (m) set('ac', int(m[1])); }
  if (vals.hp != null) {
    const m = /^(\d{1,5})\s*(?:\(\s*([^)]*?)\s*\))?/.exec(vals.hp);
    if (m) { set('hp', int(m[1])); if (m[2] && /\d+\s*[dD]\s*\d+/.test(m[2])) set('hd', m[2].replace(MINUS, '-').replace(/\s*([+-])\s*/g, ' $1 ').replace(/\s*[dD]\s*/g, 'd').replace(/\s{2,}/g, ' ').trim()); }
  }
  if (vals.spd) set('spd', speedText(vals.spd, lang));
  const abil = abilities(statsText);
  if (abil) set('ab', abil.ab);
  const sv = vals.sv ? savesText(vals.sv) : abil && Object.keys(abil.saves).length ? ABIL.filter((k) => abil.saves[k] != null).map((k) => `${ABBR[k]} ${abil.saves[k] >= 0 ? '+' : '−'}${Math.abs(abil.saves[k])}`).join(', ') : '';
  set('sv', sv);
  if (vals.sk) set('sk', skillsText(vals.sk));
  if (vals.vul) set('vul', damageText(vals.vul, lang));
  if (vals.res) set('res', damageText(vals.res, lang));
  if (vals.imm) set('imm', damageText(vals.imm, lang));
  if (vals.ci) set('ci', conditionsText(vals.ci));
  if (vals.immAll) { const x = splitImmunities(vals.immAll, lang); set('imm', x.imm); set('ci', x.ci); }
  if (vals.sen) set('sen', sensesText(vals.sen, lang));
  if (vals.lng) set('lng', languagesText(vals.lng, lang));
  if (vals.cr != null) {
    const m = /^(\d{1,2}\s*\/\s*\d{1,2}|\d{1,2})/.exec(vals.cr);
    const cr = m ? m[1].replace(/\s+/g, '') : '';
    if (CRS.includes(cr)) set('cr', cr);
  }
  // sections (en 2014, les traits suivent le FP sans titre)
  const sec = { tr: [], ac_: [], ba: [], re: [], la: [], lair: [] };
  let cur = 'tr';
  for (; i < L.length; i++) {
    const s = sectionOf(L[i]);
    if (s) { cur = s; continue; }
    sec[cur].push(L[i]);
  }
  const orphans = [];
  for (const k of ['tr', 'ac_', 'ba', 're', 'la']) {
    const e = entries(sec[k], lang);
    const list = e.list.map((x) => ({ n: x.n.slice(0, 160), d: x.d }));
    // texte sans nom en tête de section : intro des actions légendaires (2014), sinon gardé dans la description
    if (e.intro && k === 'la') list.unshift({ n: lang === 'fr' ? 'Utilisations d’actions légendaires' : 'Legendary Action Uses', d: e.intro });
    else if (e.intro) orphans.push(e.intro);
    if (list.length) set(k, list);
  }
  const desc = [];
  if (lore) desc.push(lore);
  desc.push(...orphans);
  if (vals.gear) desc.push(`${lang === 'fr' ? 'Équipement :' : 'Gear:'} ${vals.gear}`);
  const lair = sec.lair.filter((x) => x.trim()).join(' ');
  if (lair) desc.push(lair);
  if (desc.length) set('d', desc.join('\n\n'));
  return { data, found: [...found], unknown: unknown.filter(Boolean) };
}

// ------------------------------------------------------------ sort
const LABELS_S = [
  ['ct', /^(?:Casting Time|Temps d['’]incantation|Durée d['’]incantation|Incantation)\s*:?\s*/i],
  ['rng', /^(?:Range|Portée)\s*:?\s*/i],
  ['cmp', /^(?:Components|Composantes)\s*:?\s*/i],
  ['dur', /^(?:Duration|Durée)\s*:?\s*/i],
  ['cls', /^(?:Classes?|Listes? de sorts?)\s*:\s*/i],
];
const LEVEL_RE = /\b(?:cantrip|sort mineur|tour de magie)\b|\blevel\s*\d\b|\b\d(?:st|nd|rd|th)[- ]level\b|\bniveau\s*\d\b/i;
const HL_RE = /(?:^|(?<=[.!?:])\s+)(Using a Higher-Level Spell Slot|At Higher Levels|Aux niveaux supérieurs|À des niveaux supérieurs|Emplacement de niveau supérieur|Utilisation d['’]un emplacement de niveau supérieur|Avec un emplacement de niveau supérieur)\s*[.:]\s*/i;
const BREAK_RE = /^(?:Cantrip Upgrade|Amélioration de sort mineur|Amélioration du sort mineur)\b/i;

const schoolIn = (s) => {
  const f = fold(s);
  return SCHOOLS.find(([en, fr]) => new RegExp(`\\b${fold(en)}\\b`).test(f) || new RegExp(`\\b${fold(fr)}\\b`).test(f)) || null;
};
/** Ligne de niveau : { lvl, sch, cls, rit } (champs absents si non lus). */
export function levelLine(line) {
  const l = String(line || '');
  const out = {};
  if (/\b(?:cantrip|sort mineur|tour de magie)\b/i.test(l)) out.lvl = 0;
  else {
    const m = /\blevel\s*(\d)\b/i.exec(l) || /\b(\d)(?:st|nd|rd|th)[- ]level\b/i.exec(l) || /\bniveau\s*(\d)\b/i.exec(l);
    if (m) out.lvl = Number(m[1]);
  }
  // « Invocation » (français) = Conjuration ; « Evocation » se lit avant « Invocation » en anglais
  const sc = schoolIn(l.replace(/\([^)]*\)/g, ' '));
  if (sc) out.sch = sc[0];
  const par = /\(([^)]*)\)/.exec(l);
  if (par) {
    const items = par[1].split(/\s*,\s*/).map((x) => x.trim()).filter(Boolean);
    if (items.some((x) => /^(?:ritual|rituel)$/i.test(x))) out.rit = true;
    const cls = items.map((x) => CLASS_FR[fold(x)] || CLASS_EN.find((c) => c.toLowerCase() === x.toLowerCase()) || null).filter(Boolean);
    if (cls.length) out.cls = cls;
  }
  if (/\b(?:ritual|rituel)\b/i.test(l)) out.rit = true;
  return out;
}
function castTimeText(v) {
  let s = String(v || '').trim().replace(/\.$/, '');
  let rit = false;
  const r = /\s*(?:,|ou|or)\s*(?:ritual|rituel)\s*$/i;
  if (r.test(s)) { rit = true; s = s.replace(r, '').trim(); }
  const head = /^(?:1\s+|une?\s+)?(bonus action|action bonus|action|réaction|reaction)\b\s*(.*)$/i.exec(s);
  if (head) {
    const k = fold(head[1]);
    const base = k === 'bonus action' || k === 'action bonus' ? 'Bonus Action' : k.startsWith('r') ? 'Reaction' : 'Action';
    const rest = head[2].replace(/^,\s*/, '').trim();
    return { ct: rest ? `${base}${rest.startsWith('(') ? ' ' : ', '}${rest}` : base, rit };
  }
  s = s.replace(/\b(\d+)\s*heures?\b/gi, (m, n) => `${n} hour${n === '1' ? '' : 's'}`).replace(/\b(\d+)\s*minutes?\b/gi, (m, n) => `${n} minute${n === '1' ? '' : 's'}`);
  return { ct: s, rit };
}
function rangeText(v, lang) {
  const s = String(v || '').trim().replace(/\.$/, '');
  const f = fold(s);
  const heads = [[/^(?:personnelle?|soi(?:-meme)?|vous-meme|self)\b/, 'Self'], [/^(?:contact|toucher|touch)\b/, 'Touch'], [/^(?:vue|a vue|sight)\b/, 'Sight'], [/^(?:illimitee?|unlimited)\b/, 'Unlimited'], [/^(?:speciale?|special)\b/, 'Special']];
  for (const [re, en] of heads) {
    if (re.test(f)) {
      const par = /\(([^)]*)\)/.exec(s);
      let p = par ? par[1] : '';
      if (p && (lang === 'fr' || /\d\s*m\b/.test(p))) {
        p = p.replace(/(cône|cone|cube|sphère|sphere|ligne|line|cylindre|cylinder|émanation|emanation|rayon|radius)\s+de\s+(\d+(?:[.,]\d+)?)\s*(?:mètres?|metres?|m)(?![\p{L}])/giu, (m0, shape, n) => {
          const sh = { cone: 'Cone', cube: 'Cube', sphere: 'Sphere', ligne: 'Line', line: 'Line', cylindre: 'Cylinder', cylinder: 'Cylinder', emanation: 'Emanation', rayon: 'radius', radius: 'radius' }[fold(shape)] || shape;
          return `${metersToFeet(n)}-foot ${sh}`;
        });
        p = feetIn(p);
      }
      return p ? `${en} (${p})` : en;
    }
  }
  if (lang === 'fr' || /\d\s*(?:m|mètres?|km)\b/.test(s)) {
    const km = /^(\d+(?:[.,]\d+)?)\s*(?:km|kilomètres?)$/i.exec(s);
    if (km) { const mi = kmToMiles(km[1]); return `${mi} mile${mi > 1 ? 's' : ''}`; }
    const m = /^(\d+(?:[.,]\d+)?)\s*(?:m|mètres?|metres?)$/i.exec(s);
    if (m) return `${metersToFeet(m[1])} feet`;
  }
  const ft = /^(\d+)\s*(?:ft\.?|feet|foot)$/i.exec(s);
  if (ft) return `${ft[1]} feet`;
  return s;
}
function componentsText(v) {
  const s = String(v || '').trim();
  const par = s.indexOf('(');
  const head = (par >= 0 ? s.slice(0, par) : s).toUpperCase();
  const cmp = ['V', 'S', 'M'].filter((c) => new RegExp(`\\b${c}\\b`).test(head)).join(' ');
  let mat = '';
  if (par >= 0) { const end = s.lastIndexOf(')'); mat = s.slice(par + 1, end > par ? end : undefined).trim(); }
  return { cmp, mat };
}
function durationText(v, lang) {
  let s = String(v || '').trim().replace(/\.$/, '');
  let conc = false;
  const c = /^concentration\s*,?\s*/i;
  if (c.test(s)) { conc = true; s = s.replace(c, ''); }
  if (lang === 'fr' || /jusqu|heure|jour|instantan/i.test(s)) {
    const f = fold(s);
    if (/^instantane/.test(f)) s = 'Instantaneous';
    else if (/^jusqu'?a (?:ce qu'il soit )?dissip(?:ation|e)(?: ou declench)/.test(f)) s = 'Until dispelled or triggered';
    else if (/^jusqu'?a (?:ce qu'il soit )?dissip/.test(f)) s = 'Until dispelled';
    else if (/^speciale?$/.test(f)) s = 'Special';
    else {
      s = s.replace(/^jusqu['’]à\s+/i, 'up to ')
        .replace(/\b(\d+)\s*heures?\b/gi, (m, n) => `${n} hour${n === '1' ? '' : 's'}`)
        .replace(/\b(\d+)\s*jours?\b/gi, (m, n) => `${n} day${n === '1' ? '' : 's'}`)
        .replace(/\b(\d+)\s*(?:rounds?|tours?)\b/gi, (m, n) => `${n} round${n === '1' ? '' : 's'}`)
        .replace(/\b(\d+)\s*minutes?\b/gi, (m, n) => `${n} minute${n === '1' ? '' : 's'}`);
    }
  }
  if (conc && /^\d/.test(s)) s = `up to ${s}`;
  if (conc) s = s.replace(/^Up to/, 'up to');
  return { dur: s, conc };
}
/** Lignes de description → paragraphes (lignes repliées recollées). */
function paragraphs(lines) {
  const ls = lines.map((l) => l.trim());
  const max = Math.max(0, ...ls.map((l) => l.length));
  const full = ls.filter(Boolean);
  // copie d'une page web ou texte tapé : une ligne par paragraphe (presque toutes finissent par un point)
  const wrapped = full.length > 1 && full.filter((l) => !/[.!?:)»”"]$/.test(l)).length / full.length >= 0.25;
  if (!wrapped) return full;
  const out = [];
  let cur = '';
  let prev = '';
  for (const l of ls) {
    if (!l) { if (cur) out.push(cur); cur = ''; prev = ''; continue; }
    const newPara = cur && (BREAK_RE.test(l) || HL_RE.test(l) && HL_RE.exec(l).index === 0 || /^[•\-–]\s/.test(l) || (/[.!?:]$/.test(prev) && /^[\p{Lu}\d«"]/u.test(l) && max > 50 && prev.length < max * 0.72));
    if (newPara) { out.push(cur); cur = l; } else cur = cur ? `${cur} ${l}` : l;
    prev = l;
  }
  if (cur) out.push(cur);
  return out;
}

/** Sort (lignes nettoyées) → { data, found, unknown }. */
export function parseSpell(lines, lang = 'en') {
  const L = lines.slice();
  const data = {};
  const found = new Set();
  const set = (k, v) => { if (v === undefined || v === null || v === '') return; data[k] = v; found.add(k); };
  const nonEmpty = (i) => L[i] && L[i].trim();
  const isLabel = (l) => LABELS_S.some(([, re]) => re.test(l));
  let li = -1;
  for (let i = 0; i < Math.min(L.length, 30); i++) { if (nonEmpty(i) && !isLabel(L[i]) && L[i].length < 120 && (LEVEL_RE.test(L[i]) || (schoolIn(L[i]) && i > 0 && L[i].split(/\s+/).length <= 8))) { li = i; break; } }
  let ni = -1;
  if (li > 0) { for (let i = li - 1; i >= 0; i--) if (nonEmpty(i)) { ni = i; break; } }
  if (ni < 0) { for (let i = 0; i < L.length; i++) if (nonEmpty(i)) { if (i !== li && !isLabel(L[i])) ni = i; break; } }
  if (ni >= 0) {
    let n = L[ni].replace(/[.:]$/, '').trim();
    if (n === n.toUpperCase() && /\p{L}/u.test(n)) n = titleCase(n);
    set('n', n.slice(0, 120));
    if (lang === 'fr') set('fr', n.slice(0, 120));
  }
  if (li >= 0) { const x = levelLine(L[li]); set('lvl', x.lvl); set('sch', x.sch); set('cls', x.cls); if (x.rit) set('rit', true); }
  // intitulés (un intitulé peut se poursuivre sur la ligne suivante : matériaux entre parenthèses)
  const vals = {};
  let i = Math.max(ni, li) + 1;
  let lastKey = null;
  let lastLabel = i - 1;
  for (; i < L.length; i++) {
    const l = L[i];
    if (!l) continue;
    const label = LABELS_S.find(([, re]) => re.test(l));
    if (label) { lastKey = label[0]; vals[lastKey] = l.replace(label[1], '').trim(); lastLabel = i; continue; }
    const open = lastKey && vals[lastKey].split('(').length > vals[lastKey].split(')').length;
    // matériaux entre parenthèses sur plusieurs lignes, ou intitulé replié (la suite commence par une minuscule)
    if (open || (lastKey && lastKey !== 'dur' && i - lastLabel === 1 && /^\p{Ll}/u.test(l))) { vals[lastKey] = `${vals[lastKey]} ${l}`; lastLabel = i; continue; }
    break;
  }
  if (vals.ct) { const x = castTimeText(vals.ct); set('ct', x.ct); if (x.rit) set('rit', true); }
  if (vals.rng) set('rng', rangeText(vals.rng, lang));
  if (vals.cmp) { const x = componentsText(vals.cmp); set('cmp', x.cmp); set('mat', x.mat); }
  if (vals.dur) { const x = durationText(vals.dur, lang); set('dur', x.dur); if (x.conc) set('conc', true); }
  if (data.conc === undefined && vals.dur) data.conc = false;
  // description et emplacement de niveau supérieur (une ligne « Classes : … » peut suivre la description)
  const rest = [];
  for (const l of L.slice(i)) {
    const m = LABELS_S[4][1].exec(l);
    if (m && !vals.cls) vals.cls = l.replace(m[0], '').trim();
    else rest.push(l);
  }
  const paras = paragraphs(rest);
  let text = paras.join('\n');
  const hm = HL_RE.exec(text);
  if (hm) {
    const hl = text.slice(hm.index + hm[0].length).replace(/\n+/g, ' ').trim();
    text = text.slice(0, hm.index).trim();
    set('hl', hl);
  }
  set('d', text.trim());
  if (vals.cls && !data.cls) set('cls', vals.cls.split(/\s*,\s*/).map((x) => CLASS_FR[fold(x)] || CLASS_EN.find((c) => c.toLowerCase() === x.toLowerCase().trim()) || x.trim()).filter(Boolean));
  return { data, found: [...found], unknown: [] };
}

// ------------------------------------------------------------ entrée
/**
 * Bloc collé → { kind, lang, data, found, missing, unknown } ; { kind: null, error: 'empty'|'unknown' } sinon.
 * o.kind : 'auto' (par défaut), 'monstre' ou 'sort' (genre imposé).
 */
export function parseBlock(raw, { kind = 'auto' } = {}) {
  const lines = cleanLines(raw);
  const text = lines.join('\n');
  if (!text.trim()) return { kind: null, error: 'empty' };
  const k = kind === 'monstre' || kind === 'sort' ? kind : detectKind(text);
  if (!k) return { kind: null, error: 'unknown', lang: detectLang(text) };
  const lang = detectLang(text);
  const r = k === 'monstre' ? parseMonster(lines, lang) : parseSpell(lines, lang);
  const missing = IMPORTANT[k].filter((f) => !r.found.includes(f));
  return { kind: k, lang, data: r.data, found: r.found, missing, unknown: r.unknown };
}

/** Champs du formulaire (ids de _maison.js) correspondant à des clés de données reconnues. */
export function formKeys(kind, keys) {
  const out = [];
  for (const k of keys || []) {
    if (kind === 'monstre' && k === 'ab') out.push(...ABIL);
    else out.push(k);
  }
  return out;
}

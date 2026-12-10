/* 4.0 (chantier atelier-import) : atelier d'import du MJ, logique pure (sans DOM), testée par test/web/import.test.js.
   Le MJ colle le texte d'UNE OU PLUSIEURS fiches de ses propres livres (copié d'un PDF ou d'une page web achetée, en
   français ou en anglais) ; l'atelier les découpe, les lit et rend des fiches au format du contenu maison
   (services/homebrew.js), avec ce qui a été reconnu, ce qui manque et les erreurs, pour un aperçu modifiable avant
   l'enregistrement par lot (POST …/homebrew/import). Rien n'est enregistré ici, et rien n'est envoyé ailleurs : le contenu
   reste privé à la campagne.
   - sous-classe : nom, classe (« Druid Subclass », « Sous-classe de druide »…), résumé, description, aptitudes par niveau
     (« Level 3: Nom », « Niveau 3 : Nom », « Nom (niveau 6) », ou un intitulé suivi de « at 6th level » / « au niveau 6 »),
     ressources quand le texte les décrit (« a number of times equal to your Wisdom modifier », « une fois […] repos long »,
     « Proficiency Bonus », « bonus de maîtrise »…), table de sorts toujours préparés (« 3 Sort, Sort ») ;
   - sort et monstre : les lecteurs du collage existant (_coller-logic.js) ;
   - don, historique (format 2024), espèce, objet magique : nom, champs reconnus et texte.
   Les champs structurés suivent la convention des données (classe en anglais) ; les textes restent dans la langue collée. */
import { cleanLines, detectLang, detectKind, parseBlock, levelLine, MAX_PASTE } from './_coller-logic.js';

export const ATELIER_KINDS = ['sousclasse', 'sort', 'monstre', 'don', 'historique', 'espece', 'objet'];
export const MAX_SHEETS = 60;
const fold = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’`]/g, '\'').replace(/\s+/g, ' ').trim();
const CLASS_FR = { barbare: 'Barbarian', barde: 'Bard', clerc: 'Cleric', druide: 'Druid', ensorceleur: 'Sorcerer', guerrier: 'Fighter', magicien: 'Wizard', moine: 'Monk', occultiste: 'Warlock', sorcier: 'Warlock', paladin: 'Paladin', rodeur: 'Ranger', roublard: 'Rogue' };
const CLASS_EN = ['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard'];
const CLASS_WORD = `(${[...CLASS_EN, ...Object.keys(CLASS_FR)].join('|')}|rôdeur)`;
/** Nom de classe (FR ou EN, sans accents) → nom anglais des données, ou ''. */
export function classOf(s) {
  const f = fold(s).replace(/[^a-z]/g, '');
  return CLASS_FR[f] || CLASS_EN.find((c) => c.toLowerCase() === f) || '';
}
const SUB_MARK_EN = new RegExp(`^(?:an?\\s+)?${CLASS_WORD}\\s+subclass\\b`, 'i');
const SUB_MARK_FR = new RegExp(`^sous-classe\\s+(?:de\\s+|d['’]\\s*|du\\s+)?${CLASS_WORD}\\b`, 'i');
/** Ligne « Druid Subclass » / « Sous-classe de druide » → nom anglais de la classe, ou ''. */
export function subclassMark(line) {
  const l = String(line || '').trim();
  const m = SUB_MARK_EN.exec(l) || SUB_MARK_FR.exec(l);
  return m ? classOf(m[1]) : '';
}
const SEP = /^(?:-{3,}|\*{3,}|={3,}|_{3,}|~{3,})$/;
const isName = (l) => !!l && l.length <= 80 && !/[.!?:;]$/.test(l) && /^\p{Lu}/u.test(l) && l.split(/\s+/).length <= 10;

// ------------------------------------------------------------ découpage
/**
 * Texte collé → blocs [{ lines, kind }] (une fiche par bloc). Séparateurs explicites (« --- », « *** », « === ») ; sinon une
 * nouvelle sous-classe commence à la ligne de nom qui précède « X Subclass » / « Sous-classe de X », un nouveau sort au nom
 * qui précède sa ligne de niveau et d'école. o.kind : genre imposé ('auto' : détecté bloc par bloc).
 */
export function splitSheets(raw, { kind = 'auto' } = {}) {
  const lines = cleanLines(raw);
  const groups = [[]];
  for (const l of lines) { if (SEP.test(l)) groups.push([]); else groups[groups.length - 1].push(l); }
  const out = [];
  for (const g of groups) {
    if (!g.some((l) => l.trim())) continue;
    const k = kind !== 'auto' ? kind : guessKind(g.join('\n'));
    const starts = [];
    const prevName = (i) => { for (let j = i - 1; j >= 0; j--) if (g[j].trim()) return isName(g[j]) ? j : -1; return -1; };
    for (let i = 0; i < g.length; i++) {
      if (k === 'sousclasse' && subclassMark(g[i])) { const j = prevName(i); if (j >= 0) starts.push(j); }
      if (k === 'sort') { const x = levelLine(g[i]); if (x.lvl !== undefined && x.sch && g[i].length < 90) { const j = prevName(i); if (j >= 0) starts.push(j); } }
    }
    const cuts = [...new Set(starts)].sort((a, b) => a - b).filter((x) => x > 0 && g.slice(0, x).some((l) => l.trim()));
    let from = 0;
    for (const c of [...cuts, g.length]) { const part = g.slice(from, c); if (part.some((l) => l.trim())) out.push({ lines: part, kind: k }); from = c; }
  }
  return out.slice(0, MAX_SHEETS);
}
/** Genre d'un bloc : sous-classe, sort ou monstre (lecteurs du collage), don, historique, espèce, objet magique ; null sinon. */
export function guessKind(text) {
  const t = String(text || '');
  const lines = t.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 12);
  if (lines.some(subclassMark)) return 'sousclasse';
  const k = detectKind(t);
  if (k) return k;
  if (/^(?:Ability Scores|Caractéristiques)\s*:/im.test(t) && /^(?:Feat|Don)\s*:/im.test(t)) return 'historique';
  if (lines.some((l) => /^(?:Origin|General|Fighting Style|Epic Boon) Feat\b|^Don (?:d['’]origine|général|de style de combat|de faveur épique)\b/i.test(l))) return 'don';
  if (/^(?:Creature Type|Type de créature)\s*:/im.test(t) && /^(?:Size|Taille)\s*:/im.test(t)) return 'espece';
  if (lines.some((l) => /^(?:Wondrous Item|Weapon|Armor|Ring|Rod|Staff|Wand|Potion|Scroll|Objet merveilleux|Arme|Armure|Anneau|Sceptre|Bâton|Baguette|Parchemin)\b.*\b(?:common|uncommon|rare|very rare|legendary|artifact|commun|peu commun|rare|très rare|légendaire|artefact)\b/i.test(l))) return 'objet';
  return null;
}

// ------------------------------------------------------------ sous-classe
const FEAT_HEAD = [
  /^(?:Level|Niveau|Niv\.)\s*(\d{1,2})\s*[:.–—-]\s*(.{2,80})$/i,
  /^(\d{1,2})(?:st|nd|rd|th|e|er)?[- ](?:level|niveau)\s*[:.–—-]?\s*(.{2,80})$/i,
];
const FEAT_HEAD_END = /^(.{2,80}?)\s*\((?:level|niveau|niv\.)\s*(\d{1,2})\)$/i;
const LEVEL_IN_TEXT = /\b(?:at|starting at|beginning at|when you reach)\s+(\d{1,2})(?:st|nd|rd|th)\s+level\b|\b(?:au|dès le|à partir du|a partir du|quand vous atteignez le)\s+niveau\s+(\d{1,2})\b|\b(\d{1,2})e niveau\b/i;
/** Intitulé d'aptitude : { lv, n } ou null. */
export function featureHead(line) {
  const l = String(line || '').trim().replace(/\.$/, '');
  for (const re of FEAT_HEAD) { const m = re.exec(l); if (m) return { lv: Number(m[1]), n: m[2].trim() }; }
  const e = FEAT_HEAD_END.exec(l);
  return e ? { lv: Number(e[2]), n: e[1].trim() } : null;
}
const WORD_N = { once: 1, twice: 2, 'one time': 1, 'two times': 2, 'three times': 3, 'four times': 4, 'une fois': 1, 'deux fois': 2, 'trois fois': 3, 'quatre fois': 4 };
const ABILITY_WORD = { strength: 'str', dexterity: 'dex', constitution: 'con', intelligence: 'int', wisdom: 'wis', charisma: 'cha', force: 'str', dexterite: 'dex', sagesse: 'wis', charisme: 'cha' };
/**
 * Ressource décrite par le texte d'une aptitude, ou null : { max: 'wis' | 'pb' | 'level' | nombre, rec: 'long'|'short' }.
 * Seulement des tournures sans ambiguïté ; sinon rien (le MJ l'ajoute à la main dans l'aperçu).
 */
export function resourceIn(text) {
  const t = fold(text);
  const long = /\blong rest\b|\brepos long\b/.test(t), short = /\bshort (?:or long )?rest\b|\brepos court\b/.test(t);
  if (!long && !short) return null;
  const rec = short ? 'short' : 'long';
  let m = /number of times equal to your (\w+) modifier|nombre de fois (?:egal|egale) a (?:votre|ton|son) modificateur de (\w+)/.exec(t);
  if (m) { const ab = ABILITY_WORD[m[1] || m[2]]; if (ab) return { max: ab, rec }; }
  if (/number of times equal to your proficiency bonus|nombre de fois (?:egal|egale) a (?:votre|ton|son) bonus de maitrise/.test(t)) return { max: 'pb', rec };
  if (/number of times equal to your \w+ level|nombre de fois (?:egal|egale) a (?:votre|ton|son) niveau de/.test(t)) return { max: 'level', rec };
  m = /\b(once|twice|one time|two times|three times|four times|une fois|deux fois|trois fois|quatre fois)\b[^.]{0,80}\b(?:long rest|short rest|short or long rest|repos long|repos court)\b/.exec(t)
    || /\b(?:once you use|une fois que vous (?:avez )?utilise|apres avoir utilise|after you use)\b/.exec(t);
  if (m) return { max: WORD_N[m[1]] || 1, rec };
  m = /\b(\d)\s+(?:times|fois)\b[^.]{0,60}\b(?:long rest|short rest|repos long|repos court)\b/.exec(t);
  if (m) return { max: Number(m[1]), rec };
  return null;
}
const SPELL_ROW = /^(\d{1,2})(?:st|nd|rd|th|e|er)?\s*[:.|)-]?\s+(\p{L}[^\d]{1,400})$/u;
const SPELL_TABLE_HEAD = /^(?:\p{L}+\s+)?(?:level|niveau)(?:\s+(?:de|d['’])\s*\p{L}+)?\s+(?:spells?|sorts?)$|^(?:spells?|sorts?)$/iu;

/**
 * Sous-classe (lignes nettoyées) → { data, found, warnings }. data : { n, fr?, cls, sum, d, f: [{ n, fr, lv, d }], res, sp }.
 * @param {string[]} lines
 * @param {'fr'|'en'} lang
 */
export function parseSubclass(lines, lang = 'en') {
  const L = lines.map((l) => l.trim());
  const found = new Set();
  const warnings = [];
  const data = { n: '', cls: '', sum: '', d: '', f: [], res: [], sp: [] };
  let i = 0;
  while (i < L.length && !L[i]) i++;
  if (i < L.length && !subclassMark(L[i])) { data.n = L[i].replace(/[.:]$/, '').slice(0, 120); i++; }
  while (i < L.length && !L[i]) i++;
  if (i < L.length && subclassMark(L[i])) { data.cls = subclassMark(L[i]); i++; }
  if (data.n) { found.add('n'); if (lang === 'fr') data.fr = data.n; }
  // en-tête : résumé (ligne courte sans point) puis description, jusqu'à la première aptitude
  const head = [];
  let cur = null;
  const feats = [];
  const pushPara = (arr, l) => { if (!l) { if (arr.length && arr[arr.length - 1] !== '') arr.push(''); return; } arr.push(l); };
  for (; i < L.length; i++) {
    const l = L[i];
    const fh = featureHead(l);
    if (fh) { cur = { n: fh.n, lv: Math.min(20, Math.max(1, fh.lv)), body: [] }; feats.push(cur); continue; }
    // intitulé sans niveau (2014) : ligne courte suivie d'un paragraphe qui dit « at 6th level » / « au niveau 6 »
    if (isName(l) && !SPELL_TABLE_HEAD.test(l) && !SPELL_ROW.test(l) && (L[i - 1] === '' || cur) && L[i + 1]) {
      const m = LEVEL_IN_TEXT.exec(L.slice(i + 1, i + 3).join(' '));
      if (m) { cur = { n: l.replace(/\.$/, ''), lv: Number(m[1] || m[2] || m[3]), body: [] }; feats.push(cur); continue; }
    }
    pushPara(cur ? cur.body : head, l);
  }
  const text = (arr) => arr.join('\n').replace(/\n{2,}/g, '\n\n').replace(/([^\n])\n(?=[^\n])/g, '$1 ').trim();
  const hd = head.filter((x, k) => x || k > 0);
  if (hd.length && isName(hd[0]) && hd[0].length <= 60) { data.sum = hd.shift().slice(0, 200); found.add('sum'); }
  data.d = text(hd);
  if (data.d) found.add('d');
  // aptitudes : texte, table de sorts, ressources
  for (const f of feats) {
    const body = [];
    let table = false;
    for (const l of f.body) {
      if (SPELL_TABLE_HEAD.test(l)) { table = true; continue; }
      const m = SPELL_ROW.exec(l);
      if (m && (table || /,/.test(m[2]))) {
        const names = m[2].split(/\s*[,;]\s*|\s+(?:and|et)\s+/).map((x) => x.replace(/[.*]+$/, '').trim()).filter(Boolean);
        if (names.length) { data.sp.push({ lv: Math.min(20, Math.max(1, Number(m[1]))), l: names.slice(0, 12) }); continue; }
      }
      if (table && l === '') { table = false; }
      body.push(l);
    }
    const d = text(body);
    data.f.push({ n: f.n.slice(0, 160), ...(lang === 'fr' ? { fr: f.n.slice(0, 160) } : {}), lv: f.lv, d });
    const r = resourceIn(d);
    if (r && data.res.length < 12) data.res.push({ n: f.n.slice(0, 160), ...(lang === 'fr' ? { fr: f.n.slice(0, 160) } : {}), max: r.max, rec: r.rec, lv: f.lv });
  }
  if (!data.cls) {
    // classe citée ailleurs : « Druid Level Spells », « niveau de druide », « Druid level »
    const m = new RegExp(`\\b${CLASS_WORD}\\s+level\\b|\\bniveau\\s+(?:de\\s+|d['’])?${CLASS_WORD}\\b`, 'i').exec(L.join(' '));
    if (m) data.cls = classOf(m[1] || m[2]);
  }
  if (data.cls) found.add('cls'); else warnings.push('no-class');
  if (data.f.length) found.add('f'); else warnings.push('no-features');
  if (data.res.length) found.add('res');
  if (data.sp.length) found.add('sp');
  return { data, found: [...found], warnings };
}

// ------------------------------------------------------------ don, historique, espèce, objet magique
const after = (L, re) => { for (const l of L) { const m = re.exec(l); if (m) return l.slice(m[0].length).trim(); } return ''; };
const bodyAfter = (L, start, labels) => L.slice(start).filter((l) => !labels.some((re) => re.test(l))).join('\n').replace(/\n{2,}/g, '\n\n').replace(/([^\n])\n(?=[^\n])/g, '$1 ').trim();
/** Don : { n, ty, pre, d }. */
function parseFeat(L, lang) {
  const n = L.find(Boolean) || '';
  const i = L.indexOf(n);
  const tyLine = L.slice(i + 1, i + 3).find((l) => /\bfeat\b|^don\b/i.test(l)) || '';
  const ty = /origin|origine/i.test(tyLine) ? 'origin' : /fighting style|style de combat/i.test(tyLine) ? 'fighting-style' : /epic|épique/i.test(tyLine) ? 'epic-boon' : tyLine ? 'general' : '';
  const pre = (/\((?:Prerequisite|Prérequis|Condition)\s*:?\s*([^)]+)\)/i.exec(tyLine) || [])[1] || after(L, /^(?:Prerequisite|Prérequis)\s*:\s*/i);
  const start = L.indexOf(tyLine) >= 0 && tyLine ? L.indexOf(tyLine) + 1 : i + 1;
  const d = bodyAfter(L, start, [/^(?:Prerequisite|Prérequis)\s*:/i]);
  const data = { n, ...(lang === 'fr' ? { fr: n } : {}), ty, pre: pre.trim(), d };
  return { data, found: ['n', ...(ty ? ['ty'] : []), ...(pre ? ['pre'] : []), ...(d ? ['d'] : [])], warnings: ty ? [] : ['no-type'] };
}
const LABELED = /^([A-ZÀ-Ý][\p{L}' ’-]{2,40})\s*:\s*(.+)$/u;
/** Historique (2024) : caractéristiques, don, compétences, outil, équipement → traits { n, d } ; texte. */
function parseBackground(L, lang) {
  const n = L.find(Boolean) || '';
  const tr = [];
  const rest = [];
  for (const l of L.slice(L.indexOf(n) + 1)) {
    const m = LABELED.exec(l);
    if (m && /ability scores|caractéristiques|feat|don|skill proficiencies|maîtrise des compétences|compétences|tool proficiency|maîtrise d['’]outils?|outils?|equipment|équipement/i.test(m[1])) tr.push({ n: m[1].trim(), d: m[2].trim() });
    else if (tr.length && l && !LABELED.test(l) && rest.length === 0 && /^[a-z(]/.test(l)) tr[tr.length - 1].d += ` ${l}`;
    else rest.push(l);
  }
  const d = rest.join('\n').replace(/\n{2,}/g, '\n\n').replace(/([^\n])\n(?=[^\n])/g, '$1 ').trim();
  return { data: { n, ...(lang === 'fr' ? { fr: n } : {}), tr, d }, found: ['n', ...(tr.length ? ['tr'] : []), ...(d ? ['d'] : [])], warnings: tr.length >= 4 ? [] : ['partial'] };
}
const SIZE_OF = (s) => { const f = fold(s); return /tiny|tres petite/.test(f) ? 'Tiny' : /small|petite/.test(f) ? 'Small' : /large|grande/.test(f) ? 'Large' : 'Medium'; };
/** Espèce : taille, vitesse, traits « Nom. Texte ». */
function parseSpecies(L, lang) {
  const n = L.find(Boolean) || '';
  const size = after(L, /^(?:Size|Taille)\s*:\s*/i);
  const speed = after(L, /^(?:Speed|Vitesse)\s*:\s*/i);
  const ft = /(\d+)\s*(?:feet|ft)/i.exec(speed), m = /(\d+(?:[.,]\d+)?)\s*m\b/i.exec(speed);
  const spd = ft ? Number(ft[1]) : m ? Math.round(Number(m[1].replace(',', '.')) / 0.3 / 5) * 5 : undefined;
  const tr = [];
  let intro = [];
  for (const l of L.slice(L.indexOf(n) + 1)) {
    if (/^(?:Creature Type|Type de créature|Size|Taille|Speed|Vitesse)\s*:/i.test(l)) continue;
    const t = /^([A-ZÀ-Ý][^.:]{1,60})\.\s+(.+)$/u.exec(l);
    if (t) tr.push({ n: t[1].trim(), d: t[2].trim() });
    else if (tr.length && l) tr[tr.length - 1].d += ` ${l}`;
    else intro.push(l);
  }
  intro = intro.join('\n').replace(/\n{2,}/g, '\n\n').replace(/([^\n])\n(?=[^\n])/g, '$1 ').trim();
  return { data: { n, ...(lang === 'fr' ? { fr: n } : {}), sz: size ? SIZE_OF(size) : 'Medium', ...(spd ? { spd } : {}), tr, d: intro }, found: ['n', ...(size ? ['sz'] : []), ...(spd ? ['spd'] : []), ...(tr.length ? ['tr'] : [])], warnings: tr.length ? [] : ['partial'] };
}
const RARITY = [['very rare', 'Very Rare'], ['tres rare', 'Very Rare'], ['uncommon', 'Uncommon'], ['peu commun', 'Uncommon'], ['common', 'Common'], ['commun', 'Common'], ['legendary', 'Legendary'], ['legendaire', 'Legendary'], ['artifact', 'Artifact'], ['artefact', 'Artifact'], ['rare', 'Rare']];
const RAR_FR = { Common: 'Commun', Uncommon: 'Peu commun', Rare: 'Rare', 'Very Rare': 'Très rare', Legendary: 'Légendaire', Artifact: 'Artefact' };
const CAT = [[/wondrous|merveilleux/i, 'Wondrous Items'], [/weapon|arme\b/i, 'Weapons'], [/armor|armure/i, 'Armor'], [/potion/i, 'Potions'], [/ring|anneau/i, 'Rings'], [/rod|sceptre/i, 'Rods'], [/scroll|parchemin/i, 'Scrolls'], [/staff|bâton|baton/i, 'Staffs'], [/wand|baguette/i, 'Wands']];
/** Objet magique : catégorie, rareté, harmonisation, texte. */
function parseMagicItem(L, lang) {
  const n = L.find(Boolean) || '';
  const i = L.indexOf(n);
  const line = L[i + 1] || '';
  const f = fold(line);
  const rar = (RARITY.find(([k]) => new RegExp(`\\b${k}\\b`).test(f)) || [])[1] || '';
  const cat = (CAT.find(([re]) => re.test(line)) || [])[1] || '';
  const att = /attunement|harmonisation/i.test(line);
  const d = bodyAfter(L, i + 2, []);
  return { data: { n, ...(lang === 'fr' ? { fr: n } : {}), cat: cat || 'Wondrous Items', rar: rar || 'Uncommon', rarfr: RAR_FR[rar || 'Uncommon'], att, d }, found: ['n', ...(cat ? ['cat'] : []), ...(rar ? ['rar'] : []), ...(d ? ['d'] : [])], warnings: rar ? [] : ['partial'] };
}

// ------------------------------------------------------------ entrée
/**
 * Texte collé (une ou plusieurs fiches) → [{ kind, lang, data, found, warnings, error? }] (une entrée par fiche ; un bloc
 * illisible garde son texte dans `raw` et porte error 'unknown'). o.kind : genre imposé ou 'auto'.
 * @param {string} raw
 * @param {{ kind?: string }} [o]
 */
export function readSheets(raw, { kind = 'auto' } = {}) {
  if (!String(raw || '').trim()) return [];
  return splitSheets(String(raw).slice(0, MAX_PASTE), { kind }).map(({ lines, kind: k }) => {
    const text = lines.join('\n');
    const lang = detectLang(text);
    if (!k) return { kind: null, lang, error: 'unknown', raw: text.slice(0, 2000), found: [], warnings: [] };
    if (k === 'sort' || k === 'monstre') {
      const r = parseBlock(text, { kind: k });
      if (!r.kind) return { kind: null, lang, error: r.error || 'unknown', raw: text.slice(0, 2000), found: [], warnings: [] };
      return { kind: k, lang: r.lang, data: r.data, found: r.found, warnings: r.missing.map((m) => `missing:${m}`) };
    }
    const L = lines.map((l) => l.trim());
    const r = k === 'sousclasse' ? parseSubclass(L, lang) : k === 'don' ? parseFeat(L, lang) : k === 'historique' ? parseBackground(L, lang) : k === 'espece' ? parseSpecies(L, lang) : parseMagicItem(L, lang);
    return { kind: k, lang, ...r, ...(r.data.n ? {} : { error: 'no-name' }) };
  });
}

/**
 * Sorts cités par les sous-classes lues qui n'existent ni dans la version de règles ni dans le contenu maison (à créer) :
 * [{ name, lv (niveau de classe), sheet (index de la fiche) }]. known(nom) → vrai si le sort est connu.
 * @param {any[]} sheets
 * @param {(name: string) => boolean} known
 */
export function unknownSpells(sheets, known) {
  const out = [];
  const seen = new Set();
  (sheets || []).forEach((s, i) => {
    if (s?.kind !== 'sousclasse') return;
    for (const row of s.data?.sp || []) for (const name of row.l || []) {
      const k = fold(name);
      if (!known(name) && !seen.has(k)) { seen.add(k); out.push({ name, lv: row.lv, sheet: i }); }
    }
  });
  // un sort lu dans le même collage n'est pas inconnu
  const pasted = new Set((sheets || []).filter((s) => s?.kind === 'sort').flatMap((s) => [s.data?.n, s.data?.fr]).filter(Boolean).map(fold));
  return out.filter((x) => !pasted.has(fold(x.name)));
}
/** Fiches prêtes pour POST …/homebrew/import (fiches gardées, sans erreur). */
export const importItems = (sheets, published = true) => (sheets || []).filter((s) => s && s.kind && !s.error && s.keep !== false).map((s) => ({ kind: s.kind, data: s.data, published }));

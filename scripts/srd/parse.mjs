/* Lecture des tables et des blocs du SRD 5.2.1 (texte de srd-text.mjs) : armes, armures, équipement d'aventurier,
   outils, munitions, focaliseurs, tables de classe, sorts, créatures, objets magiques.
   Chaque parseur renvoie des objets simples (noms anglais du SRD) ; fix-data.mjs les recopie dans web/data,
   test/shared/srd-pdf.test.js les compare aux données. */
import { loadSrd, joinLines, keyOf } from './srd-text.mjs';

// ------------------------------------------------------------ prix et poids
/** « 1,500 GP » → { q: 1500, u: 'gp' } ; « Varies » → null. */
export function parseCost(s) {
  const m = /^([\d,]+(?:\.\d+)?) (CP|SP|EP|GP|PP)$/i.exec(String(s).trim());
  return m ? { q: Number(m[1].replace(/,/g, '')), u: m[2].toLowerCase() } : null;
}
/** « 2 lb. », « 1/4 lb. », « 1½ lb. », « 58½ lb. », « — » (0), « 5 lb. (full) ». */
export function parseWeight(s) {
  const t = String(s).trim();
  if (t === '—' || t === '-') return 0;
  const m = /^(\d+)?(½|\/2|1\/2|1\/4)?\s*(?:(\d+)\/(\d+))? ?lb\./.exec(t.replace(/^(\d+)\/(\d+) lb\./, 'F$1/$2 lb.'));
  const f = /^F(\d+)\/(\d+) lb\./.exec(t.replace(/^(\d+)\/(\d+) lb\./, 'F$1/$2 lb.'));
  if (f) return Number(f[1]) / Number(f[2]);
  if (!m) return null;
  return (Number(m[1]) || 0) + (m[2] ? 0.5 : 0);
}

// ------------------------------------------------------------ armes (table Weapons, p. 91)
const W_CATS = { 'Simple Melee Weapons': ['Simple', 'Melee'], 'Simple Ranged Weapons': ['Simple', 'Ranged'], 'Martial Melee Weapons': ['Martial', 'Melee'], 'Martial Ranged Weapons': ['Martial', 'Ranged'] };
const MASTERIES = ['Cleave', 'Graze', 'Nick', 'Push', 'Sap', 'Slow', 'Topple', 'Vex'];
/** Armes : [{ name, cat: 'Simple'|'Martial', kind: 'Melee'|'Ranged', dmg, props: [..], mastery, w, cost }]. */
export function parseWeapons(L = loadSrd().lines) {
  const start = L.findIndex((l, i) => l.t === 'Name Damage Properties Mastery Weight Cost' && L[i - 1]?.t === 'Weapons');
  const out = [];
  let cat = null, buf = [];
  const flush = () => {
    if (!buf.length) return;
    const t = buf.join(' ').replace(/,\s+/g, ', ');
    buf = [];
    const m = new RegExp(`^(.+?) (\\d+(?:d\\d+)?) (Bludgeoning|Piercing|Slashing) (.+?) (${MASTERIES.join('|')}) (—|[\\d/½]+ lb\\.) (.+)$`).exec(t);
    if (!m) throw new Error(`arme illisible : ${t}`);
    const props = m[4] === '—' ? [] : m[4].split(/, (?![^(]*\))/).map((x) => x.trim());
    out.push({ name: m[1], cat: cat[0], kind: cat[1], dmg: `${m[2]} ${m[3]}`, props, mastery: m[5], w: parseWeight(m[6]), cost: parseCost(m[7]) });
  };
  for (let i = start + 1; i < L.length; i++) {
    const t = L[i].t;
    if (W_CATS[t]) { flush(); cat = W_CATS[t]; continue; }
    if (t === 'Armor') { flush(); break; }
    // une ligne qui finit par un prix clôt la ligne de table ; sinon elle continue sur la suivante
    buf.push(t);
    if (/ (\d[\d,]*) (CP|SP|GP)$/.test(t)) flush();
  }
  return out;
}
/** Portée d'une arme d'après ses propriétés (« Thrown (Range 20/60) », « Ammunition (Range 80/320; Arrow) »), ou '5'. */
export const weaponRange = (props) => { for (const p of props) { const m = /Range (\d+\/\d+)/.exec(p); if (m) return m[1]; } return '5'; };

// ------------------------------------------------------------ armures (table Armor, p. 92)
/** Armures : [{ name, type: 'Light'|'Medium'|'Heavy'|'Shield', ac, str, stealth, w, cost }]. */
export function parseArmor(L = loadSrd().lines) {
  const start = L.findIndex((l) => l.t === 'Armor Armor Class (AC) Strength Stealth Weight Cost');
  const out = [];
  let type = null;
  for (let i = start + 1; i < L.length; i++) {
    const t = L[i].t;
    const h = /^(Light|Medium|Heavy) Armor \(|^Shield \(Utilize/.exec(t);
    if (h) { type = h[1] || 'Shield'; continue; }
    if (t === 'Tools') break;
    const m = /^(.+?) ((?:\+?\d+)(?: \+ Dex modifier(?: \(max 2\))?)?) (—|Str \d+) (—|Disadvantage) ([\d½]+ lb\.) (.+)$/.exec(t);
    if (!m) continue;
    out.push({ name: m[1], type, ac: m[2], str: m[3] === '—' ? null : Number(m[3].slice(4)), stealth: m[4] === 'Disadvantage', w: parseWeight(m[5]), cost: parseCost(m[6]) });
  }
  return out;
}

// ------------------------------------------------------------ équipement d'aventurier (table Adventuring Gear et descriptions)
/** Table Adventuring Gear : [{ name, w, cost, raw }] (« Varies » : w et cost null). */
export function parseGearTable(L = loadSrd().lines) {
  const out = [];
  let on = false;
  for (let i = 0; i < L.length; i++) {
    const t = L[i].t;
    if (t === 'Item Weight Cost' && (L[i - 1]?.t === 'Adventuring Gear' || on)) { on = true; continue; }
    if (!on) continue;
    if (t === 'Ammunition' || t.startsWith('Type Amount Storage')) break;
    const m = /^(.+?) (—|Varies|[\d/½]+ lb\.(?: \(full\))?) (Varies|[\d,]+ (?:CP|SP|GP))$/.exec(t);
    if (m) out.push({ name: m[1], w: m[2] === 'Varies' ? null : parseWeight(m[2]), cost: m[3] === 'Varies' ? null : parseCost(m[3]) });
  }
  return out;
}
/** Table Ammunition : [{ name, amount, storage, w, cost }]. */
export function parseAmmo(L = loadSrd().lines) {
  const i0 = L.findIndex((l) => l.t === 'Type Amount Storage Weight Cost');
  const out = [];
  for (let i = i0 + 1; i < i0 + 8; i++) {
    const m = /^(.+?) (\d+) (\w+) ([\d½]+ lb\.) (.+)$/.exec(L[i].t);
    if (m) out.push({ name: m[1], amount: Number(m[2]), storage: m[3], w: parseWeight(m[4]), cost: parseCost(m[5]) });
  }
  return out;
}
/**
 * Descriptions de la section Adventuring Gear (« Name (Cost) » puis paragraphes) et des outils (« Name (Cost) »,
 * « Ability: … Weight: … », « Utilize: … », « Craft: … », « Variants: … ») : Map nom → { cost, text, lines, ability, weight }.
 */
export function parseGearEntries(L = loadSrd().lines) {
  const a = L.findIndex((l, i) => l.t === 'Adventuring Gear' && L[i + 1]?.t.startsWith('The Adventuring Gear table'));
  const t0 = L.findIndex((l, i) => l.t === 'Tools' && L[i + 1]?.t.startsWith('A tool helps you'));
  const end = L.findIndex((l, i) => i > a && /^Mounts and Vehicles$/.test(l.t));
  const out = new Map();
  const head = /^([A-Z][A-Za-z’', ()-]+?) \(((?:[\d,]+ (?:CP|SP|GP))|Varies)\)$/;
  const SKIP = /^(Item Weight Cost|Type Amount Storage Weight Cost|Focus Weight Cost|Symbol Weight Cost|Holy Symbols|Arcane Focuses|Druidic Focuses|Adventuring Gear|Ammunition)$/;
  const ranges = [[t0, a], [a, end > 0 ? end : L.length]];
  for (const [from, to] of ranges) {
    let cur = null;
    for (let i = from; i < to; i++) {
      const t = L[i].t;
      const m = head.exec(t);
      if (m) { cur = { name: m[1], cost: m[2] === 'Varies' ? null : parseCost(m[2]), lines: [] }; out.set(keyOf(m[1]), cur); continue; }
      if (!cur || SKIP.test(t)) continue;
      // lignes de table (Item Weight Cost…) : on s'arrête aux tables
      if (/ (\d[\d,]*) (CP|SP|GP)$/.test(t) && / lb\.| — /.test(t) && !/[.]$/.test(t)) continue;
      cur.lines.push(t);
    }
  }
  for (const e of out.values()) {
    const ab = e.lines.find((l) => l.startsWith('Ability:'));
    if (ab) {
      const m = /^Ability: (\w+) Weight: (.+)$/.exec(ab);
      if (m) { e.ability = m[1]; e.weight = m[2] === 'Varies' ? null : parseWeight(m[2]); }
    }
    e.text = paragraphs(e.lines);
  }
  return out;
}
/** Paragraphes d'une suite de lignes : une ligne qui commence par « Mot: » ou « Mot. » (tableau d'aide) ouvre un paragraphe. */
export function paragraphs(lines, isStart = (l, prev) => /^(Ability|Utilize|Craft|Variants|Weight):/.test(l) || (/[.:]$/.test(prev) && /^[A-Z]/.test(l) && /^[A-Z][\w’' -]+\. /.test(l))) {
  const out = [];
  let cur = [];
  lines.forEach((l, i) => {
    if (cur.length && isStart(l, lines[i - 1] || '')) { out.push(joinLines(cur)); cur = []; }
    cur.push(l);
  });
  if (cur.length) out.push(joinLines(cur));
  return out.join('\n');
}

// ------------------------------------------------------------ tables de classe (« X Features »)
/**
 * Lignes des tables de classe : { classId: [{ level, pb, features: 'texte', cols: [valeurs restantes] }] } (20 lignes).
 * Les colonnes sont celles du PDF dans l'ordre (Rages, Rage Damage, Weapon Mastery… ; Cantrips, Prepared Spells, emplacements).
 */
export function parseClassTables(L = loadSrd().lines) {
  const ids = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'rogue', 'sorcerer', 'warlock', 'wizard'];
  const out = {};
  for (const id of ids) {
    const name = id[0].toUpperCase() + id.slice(1);
    const i0 = L.findIndex((l, i) => l.t === `${name} Features` && /^(Level|Proficiency)$/.test(L[i + 1]?.t));
    const rows = [];
    let buf = '';
    for (let i = i0 + 1; i < L.length && rows.length < 20; i++) {
      const t = L[i].t;
      const lv = rows.length + 1;
      if (!buf && !new RegExp(`^${lv} \\+\\d `).test(t)) continue;
      buf = buf ? `${buf} ${t}` : t;
      // la ligne est complète quand elle se termine par une valeur de colonne (nombre, tiret, dé, +x ft.)
      const nextIsRow = new RegExp(`^${lv + 1} \\+\\d `).test(L[i + 1]?.t || '') || lv === 20;
      if (!nextIsRow && !/(—|\d|D\d+|d\d+|ft\.)$/.test(t)) continue;
      if (!nextIsRow && L[i + 1] && !/^System/.test(L[i + 1].t) && !/^\d+ \+\d /.test(L[i + 1].t) && /^[A-Z][a-z]/.test(L[i + 1].t) && !/ft\.$|—$|\d$/.test(t)) continue;
      const m = /^(\d+) \+(\d) (.*)$/.exec(buf);
      const rest = m[3];
      // valeurs de colonnes en fin de ligne
      const cols = [];
      let txt = rest;
      for (;;) {
        const c = /^(.*?)\s*(—|\+\d+ ft\.|\+\d+|\d+d\d+|D\d+|\d+)$/.exec(txt);
        if (!c || !c[1] || /(level|\() ?$/.test(c[1]) || /\((one|two|three) use/.test(c[2])) break;
        if (/Mystic Arcanum \(level \d$/.test(c[1])) break;
        cols.unshift(c[2]);
        txt = c[1];
      }
      rows.push({ level: Number(m[1]), pb: Number(m[2]), features: txt.trim(), cols });
      buf = '';
    }
    out[id] = rows;
  }
  return out;
}

// ------------------------------------------------------------ sorts (« Spell Descriptions »)
const SCHOOLS = 'Abjuration|Conjuration|Divination|Enchantment|Evocation|Illusion|Necromancy|Transmutation';
/**
 * Sorts : Map clé du nom → { name, lvl, sch, cls: [..], ct, rit, rng, cmp, mat, dur, conc, body: [lignes], page }.
 * ct sans « or Ritual » (rit à part) ; dur sans « Concentration, » (conc à part) ; cmp « V S M » ; mat : texte entre parenthèses.
 */
export function parseSpells(L = loadSrd().lines) {
  const out = new Map();
  const startHdr = new RegExp(`^(?:Level (\\d) (${SCHOOLS})|(${SCHOOLS}) Cantrip) \\((.*)$`);
  const idx = [];
  for (let i = 1; i < L.length; i++) if (startHdr.test(L[i].t) && /^Casting Time:/.test(L[i + 1]?.t || L[i + 2]?.t || '') || (startHdr.test(L[i].t) && /^Casting Time:/.test(L[i + 2]?.t || ''))) idx.push(i);
  idx.forEach((i, k) => {
    const name = L[i - 1].t;
    let hdr = L[i].t, j = i + 1;
    while (!/\)$/.test(hdr)) hdr += ' ' + L[j++].t;
    const m = startHdr.exec(hdr);
    const lvl = m[1] ? Number(m[1]) : 0, sch = m[2] || m[3];
    const cls = m[4].replace(/\)$/, '').split(/,\s*/).map((x) => x.trim());
    const fields = {}, flines = {};
    let cur = null;
    const end = k + 1 < idx.length ? idx[k + 1] - 1 : Math.min(L.length, i + 120);
    const body = [];
    for (; j < end; j++) {
      const t = L[j].t;
      const f = /^(Casting Time|Range|Components?|Duration): ?(.*)$/.exec(t);
      if (f && !flines.Duration) { cur = f[1].replace(/^Component$/, 'Components'); flines[cur] = [f[2]]; continue; }
      if (cur && cur !== 'Duration' && !flines.Duration) { flines[cur].push(t); continue; }
      body.push(t);
    }
    for (const [kk, v] of Object.entries(flines)) fields[kk] = joinLines(v);
    const ct0 = fields['Casting Time'] || '';
    const dur0 = (fields.Duration || '').trim();
    const cm = /^([VSM, ]+?)(?: \((.*)\))?$/.exec((fields.Components || '').trim());
    out.set(keyOf(name), {
      name, lvl, sch, cls, ct: ct0.replace(/ or Ritual$/, '').trim(), rit: / or Ritual$/.test(ct0) || ct0 === 'Ritual', rng: (fields.Range || '').trim(),
      cmp: cm ? cm[1].split(/[ ,]+/).filter(Boolean).join(' ') : '', mat: cm && cm[2] ? cm[2].replace(/(\d)\+ GP/g, '$1+ GP') : '',
      dur: dur0.replace(/^Concentration,? /, ''), conc: /^Concentration/.test(dur0), body, page: L[i].p,
    });
  });
  return out;
}

// ------------------------------------------------------------ créatures (« Monsters A–Z », « Animals »)
const SIZE = /^(Tiny|Small|Medium|Large|Huge|Gargantuan)\b/;
const SECTIONS = { Traits: 'tr', Actions: 'ac_', 'Bonus Actions': 'ba', Reactions: 're', 'Legendary Actions': 'la' };
const STAT = /^(Skills|Vulnerabilities|Resistances|Immunities|Gear|Senses|Languages|CR) /;
const SMALL = new Set(['of', 'the', 'and', 'or', 'a', 'an', 'in', 'to', 'with', 'from', 'on', 'at', 'by', 'for', 'into', 'its']);
/** « Name (Recharge 5–6). Texte » → { name, rest } si la ligne commence une capacité, sinon null. */
export function entryHead(t) {
  const m = /^([A-Z][^.:()]*?)( \([^)]*\))?\. (.*)$/.exec(t) || /^([A-Z][^.:()]*?)( \([^)]*\))?\.$/.exec(t);
  if (!m) return null;
  const words = m[1].split(' ');
  if (words.length > 6) return null;
  if (!words.every((w, i) => (i === 0 || !SMALL.has(w) ? /^[A-Z0-9][\w’'-]*$/.test(w) : true))) return null;
  if (/^(Hit|Failure|Success|Trigger|Response|Each|At|While|The|If|On|When|You|This|Melee|Ranged|DC)$/.test(words[0]) && words.length <= 2) return null;
  // « Constrict. » seul sur sa ligne : fin d'une phrase de Multiattack, pas une nouvelle capacité
  if (!m[3] && !m[2]) return null;
  return { name: m[1] + (m[2] || ''), rest: m[3] || '' };
}
const SPELL_LIST = /^(At Will|\d+\/Day(?: Each)?|Constant|Cantrips?(?: \(at will\))?|\d+(?:st|nd|rd|th) level \(\d+ slots?\)):/;
/** Paragraphe d'une capacité : lignes recollées, listes de sorts (« At Will: … », « 2/Day Each: … ») sur leur propre ligne. */
function entryText(lines) {
  const parts = [];
  let cur = [];
  for (const l of lines) {
    if (SPELL_LIST.test(l)) { if (cur.length) parts.push(joinLines(cur)); cur = [l]; continue; }
    cur.push(l);
  }
  if (cur.length) parts.push(joinLines(cur));
  return parts.join('\n');
}

/**
 * Blocs de créature : [{ name, header, size, type, align, ac, acNote, init, initScore, hp, hd, speed, ab: [6], saves: {}, skills,
 *   vul, res, imm, gear, senses, languages, cr, xp, xpLair, pb, lu: { n, lair } | null, sections: { tr, ac_, ba, re, la: [[nom, texte]] }, page }].
 * opts.known : Map clé du nom → Set des noms de capacités connus (aide à reconnaître un début de capacité).
 */
export function parseMonsters(L = loadSrd().lines, opts = {}) {
  const T = L.map((l) => l.t);
  // « AC 17 » / « Initiative +7 (17) » sur deux lignes : on les réunit
  const acIdx = [];
  for (let i = 0; i < T.length; i++) {
    if (/^AC \d+/.test(T[i]) && /Initiative [+−-]\d+ \(\d+\)$/.test(T[i])) acIdx.push([i, i]);
    else if (/^AC \d+.*$/.test(T[i]) && /^Initiative [+−-]\d+ \(\d+\)$/.test(T[i + 1] || '')) acIdx.push([i, i + 1]);
  }
  const blocks = acIdx.map(([i, i2]) => {
    let j = i - 1;
    while (j > i - 4 && !SIZE.test(T[j])) j--;
    return { start: j - 1, hdr: j, ac: i, ac2: i2 };
  });
  const out = [];
  blocks.forEach((b, k) => {
    let end = k + 1 < blocks.length ? blocks[k + 1].start : T.length;
    // titre de groupe (« White Dragons ») juste avant le bloc suivant
    while (end - 1 > b.ac2 && /^[A-Z][A-Za-z’' -]+$/.test(T[end - 1]) && T[end - 1].split(' ').length <= 4 && /[.)]$/.test(T[end - 2] || '.') && !/[.:]$/.test(T[end - 1])) end--;
    const name = T[b.start];
    const header = T.slice(b.hdr, b.ac).join(' ');
    const hm = /^((?:Tiny|Small|Medium|Large|Huge|Gargantuan)(?: or (?:Tiny|Small|Medium|Large|Huge|Gargantuan))?) (.+?), (.+)$/.exec(header);
    const acLine = T.slice(b.ac, b.ac2 + 1).join(' ');
    const am = /^AC (\d+)(.*?)\s*Initiative ([+−-]\d+) \((\d+)\)$/.exec(acLine);
    const x = { name, header, size: hm?.[1], type: hm?.[2], align: hm?.[3], ac: Number(am[1]), acNote: am[2].trim(), init: Number(am[3].replace('−', '-')), initScore: Number(am[4]), page: L[b.ac].p };
    let i = b.ac2 + 1;
    const hp = /^HP (\d+)(?: \((.*)\))?$/.exec(T[i]); x.hp = hp ? Number(hp[1]) : null; x.hd = hp?.[2] || ''; i++;
    let sp = T[i].replace(/^Speed /, ''); i++;
    while (i < end && !/^MOD SAVE/.test(T[i]) && !/^(Str|STR) \d/.test(T[i])) sp += ' ' + T[i++];
    x.speed = sp;
    const abil = [];
    while (i < end && !STAT.test(T[i])) {
      for (const m of T[i].matchAll(/\b(Str|Dex|Con|Int|Wis|Cha) ?(\d+) ([+−-]\d+) ([+−-]?\d+)/g)) abil.push([m[1], Number(m[2]), Number(m[3].replace('−', '-')), Number(m[4].replace('−', '-'))]);
      i++;
    }
    x.ab = abil.map((a) => a[1]);
    x.saves = Object.fromEntries(abil.filter((a) => a[3] !== a[2]).map((a) => [a[0], a[3]]));
    // lignes de statistiques
    let key = null;
    const stats = {};
    while (i < end && !SECTIONS[T[i]]) {
      const m = STAT.exec(T[i]);
      if (m) { key = m[1]; stats[key] = [T[i].slice(m[0].length)]; } else if (key && !(key === 'CR' && /\)$/.test(stats.CR.at(-1)))) stats[key].push(T[i]);
      i++;
    }
    for (const [k2, v] of Object.entries(stats)) stats[k2] = joinLines(v);
    Object.assign(x, { skills: stats.Skills || '', vul: stats.Vulnerabilities || '', res: stats.Resistances || '', imm: stats.Immunities || '', gear: stats.Gear || '', senses: stats.Senses || '', languages: stats.Languages || '' });
    const cr = /^(\S+) \((?:XP ([\d,]+)(?:, or ([\d,]+) in lair)?|([\d,]+) XP)(?:; |, )PB \+(\d+)\)$/.exec(stats.CR || '');
    x.cr = cr?.[1] || stats.CR; x.xp = cr ? Number((cr[2] || cr[4]).replace(/,/g, '')) : null; x.xpLair = cr?.[3] ? Number(cr[3].replace(/,/g, '')) : null; x.pb = cr ? Number(cr[5]) : null;
    // capacités
    const known = opts.known?.get(keyOf(name)) || new Set();
    x.sections = {}; x.lu = null;
    let sec = null, cur = null;
    const close = () => { if (cur) { x.sections[sec].push([cur.name, entryText(cur.lines)]); cur = null; } };
    for (; i < end; i++) {
      const t = T[i];
      if (SECTIONS[t]) { close(); sec = SECTIONS[t]; x.sections[sec] = []; continue; }
      if (!sec) continue;
      // parenthèse ouverte coupée en fin de ligne : on regarde la ligne suivante pour reconnaître le nom
      let joined = null;
      if (/^[A-Z][^.:]* \([^)]*$/.test(t) && /^[^(]*\)\./.test(T[i + 1] || '')) joined = `${t} ${T[i + 1]}`;
      const lu = /^Legendary Action Uses: (\d+)(?: \((\d+) in Lair\))?\. (.*)$/.exec(t);
      if (lu && sec === 'la') { close(); x.lu = { n: Number(lu[1]), lair: lu[2] ? Number(lu[2]) : null }; cur = { name: 'Legendary Action Uses', lines: [`${lu[1]}${lu[2] ? ` (${lu[2]} in Lair)` : ''}. ${lu[3]}`] }; continue; }
      const h = entryHead(joined || t);
      const prev = T[i - 1] || '';
      const base = h ? keyOf(h.name.replace(/ \(.*\)$/, '')) : '';
      const ok = h && (!cur || known.has(base) || /[.:)]$/.test(prev) || SPELL_LIST.test(prev) || (cur && SPELL_LIST.test(cur.lines[0] || '')));
      if (ok) {
        close();
        cur = { name: h.name, lines: h.rest ? [h.rest] : [] };
        if (joined) i++;
        continue;
      }
      if (cur) cur.lines.push(t);
    }
    close();
    // sous-effets d'une capacité qui finit par « : » (« Roar (3/Day) » puis « First Roar. », « Second Roar. »…) : un seul paragraphe
    for (const k2 of Object.keys(x.sections)) {
      const list = x.sections[k2], merged = [];
      for (const e of list) {
        const prev = merged.at(-1);
        const head = prev ? prev[1].split('\n')[0].trim() : '';
        if (prev && /:$/.test(head) && (/^(First|Second|Third|Fourth|Fifth) /.test(e[0]) || /these weaknesses:$/.test(head))) { prev[1] += `\n**${e[0]}.** ${e[1]}`; continue; }
        merged.push(e);
      }
      x.sections[k2] = merged;
    }
    out.push(x);
  });
  return out;
}

// ------------------------------------------------------------ objets magiques (« Magic Items A–Z », p. 209-253)
const ITEM_CAT = /^(Armor|Weapon|Wondrous Item|Potion|Ring|Rod|Scroll|Staff|Wand)( \(|,)/;
const RARITY = /(Common|Uncommon|Rare|Very Rare|Legendary|Artifact|Rarity Varies)/;
const ROW = /^(\d{1,3}(?:[–-]\d{1,3})?|00|\d+d\d+|d\d+) /;
/**
 * Objets magiques : [{ name, catLine, cat, rar, att, attBy, text }] (text : description en Markdown simple : paragraphes
 * séparés par des sauts de ligne, lignes de tableau en liste « - … »). Nécessite loadLayout(pdf, 209, 253) (retraits).
 */
export function parseMagicItems(L = loadSrd().lines, lineKind) {
  const i0 = L.findIndex((l) => l.t === 'Adamantine Armor' && l.p >= 209);
  const iEnd = L.findIndex((l, i) => i > i0 && l.p >= 254);
  const heads = [];
  for (let i = i0; i < iEnd; i++) {
    if (!ITEM_CAT.test(L[i + 1]?.t || '')) continue;
    // la ligne de catégorie se termine par la rareté (éventuellement sur la ligne suivante)
    let cat = L[i + 1].t, j = i + 2;
    while (!RARITY.test(cat) && j < i + 4) cat += ' ' + L[j++].t;
    const open = (x) => (x.match(/\(/g) || []).length > (x.match(/\)/g) || []).length;
    while (j < i + 6 && (open(cat) || /(,|\bor|\bVery|\bRequires)$/.test(cat) || (/(Common|Uncommon|Rare|Legendary)$/.test(cat) && /^\(/.test(L[j]?.t || '')))) cat += ' ' + L[j++].t;
    if (!RARITY.test(cat)) continue;
    if (/[.,;:]$/.test(L[i].t)) continue;
    // nom sur deux lignes (« Amulet of Proof against Detection » / « and Location »)
    if (/^[a-z]/.test(L[i].t)) { if (!/^[A-Z]/.test(L[i - 1]?.t || '') || /[.,;:]$/.test(L[i - 1].t)) continue; heads.push({ i: i - 1, j, cat, two: true }); continue; }
    heads.push({ i, j, cat });
  }
  return heads.map((h, k) => {
    const end = k + 1 < heads.length ? heads[k + 1].i : iEnd;
    const name = h.two ? `${L[h.i].t} ${L[h.i + 1].t}` : L[h.i].t;
    const cm = /^(.*?), ((?:Common|Uncommon|Rare|Very Rare|Legendary|Artifact|Rarity Varies)[^]*?)(?: \((Requires Attunement)(?: by ([^)]+))?\))?$/.exec(h.cat);
    const parts = [];
    let para = [], table = null, roll = false;
    const flushPara = () => { if (para.length) parts.push(joinLines(para)); para = []; };
    const flushTable = () => { if (table) { for (const r of table) parts.push(`- ${joinLines(r)}`); } table = null; };
    for (let i = h.j; i < end; i++) {
      const { t, p } = L[i];
      const kind = lineKind(p, t);
      // suite d'un mot ou d'une phrase coupée (« por- » / « tion thereof ») : même paragraphe ou même ligne de tableau
      const lastRow = table && table.length ? table[table.length - 1] : null;
      const last = lastRow ? lastRow.at(-1) : para.at(-1);
      if (last && /^[a-z]/.test(t) && /(-|[a-z,])$/.test(last)) { (lastRow || para).push(t); continue; }
      if (kind === 'cell') {
        flushPara();
        if (!table) { table = []; roll = /^(\d*d\d+)\b/.test(t); }
        const header = /^(\d*d\d+)\b/.test(t) && table.length && roll;
        if (header) continue; // titre répété en haut d'une nouvelle colonne
        let newRow = !table.length || (roll ? ROW.test(t) : !/^[a-z(]/.test(t) && !/[,-]$/.test(table[table.length - 1].at(-1)));
        // en-tête sur plusieurs lignes (« Spell » / « Charge » / « Cost ») : une seule ligne
        if (!roll && newRow && table.length && table.every((r) => !/\d/.test(r.join(' '))) && !/\d/.test(t) && t.split(' ').length <= 3) newRow = false;
        // ligne de valeurs sous une première cellule sur deux lignes (« Potion of Healing (greater) » / « 4d4 + 4 Uncommon »)
        if (!roll && newRow && table.length > 1 && /^\d/.test(t) && !/\d/.test(table[table.length - 1].join(' '))) newRow = false;
        // table de dés : une ligne ne commence que par l'étiquette qui suit la précédente (« 21–30 » puis « 31–40 », pas « 24 hours. »)
        if (roll && newRow && table.length > 1) {
          const prev = /^(\d+)(?:[–-](\d+))?/.exec(table[table.length - 1][0]), cur = /^(\d+)/.exec(t);
          if (prev && cur) { const pe = Number(prev[2] ?? prev[1]) % 100, cs = Number(cur[1]) % 100; newRow = cs === (pe + 1) % 100 || (cs > pe && cs <= pe + 1); }
        }
        if (newRow) table.push([t]); else table[table.length - 1].push(t);
        continue;
      }
      if (table && kind === 'text' && roll && !/^[A-Z]/.test(t)) { table[table.length - 1].push(t); continue; }
      flushTable();
      if (kind === 'indent') flushPara();
      para.push(t);
    }
    flushPara(); flushTable();
    return { name, catLine: cm ? cm[1] : h.cat, rar: cm ? cm[2].trim() : '', att: !!cm?.[3], attBy: cm?.[4] || '', text: parts.join('\n') };
  });
}

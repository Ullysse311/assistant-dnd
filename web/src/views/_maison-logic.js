/* Contenu maison (version de règles personnalisée) : logique pure, sans DOM, testée par test/web/maison.test.js.
   Passage d'une fiche au format des données SRD (ce que le serveur garde, services/homebrew.js) aux valeurs d'un
   formulaire simple (texte, nombres, listes séparées par des virgules, blocs « Nom. Texte » séparés par une ligne
   vide) et retour. */

export const HB_KINDS = ['sort', 'monstre', 'objet', 'equipement', 'classe', 'sousclasse', 'don', 'espece', 'historique', 'regle'];
export const SCHOOLS = [['Abjuration', 'Abjuration'], ['Conjuration', 'Invocation'], ['Divination', 'Divination'], ['Enchantment', 'Enchantement'], ['Evocation', 'Évocation'], ['Illusion', 'Illusion'], ['Necromancy', 'Nécromancie'], ['Transmutation', 'Transmutation']];
export const RARITIES = [['Common', 'Commun'], ['Uncommon', 'Peu commun'], ['Rare', 'Rare'], ['Very Rare', 'Très rare'], ['Legendary', 'Légendaire'], ['Artifact', 'Artefact']];
export const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];
export const CRS = ['0', '1/8', '1/4', '1/2', ...Array.from({ length: 30 }, (_, i) => String(i + 1))];
export const ITEM_CATS = ['Wondrous Items', 'Weapons', 'Armor', 'Potions', 'Rings', 'Rods', 'Scrolls', 'Staffs', 'Wands'];
const ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/** Blocs « Nom. Texte » (un paragraphe par bloc, séparés par une ligne vide) → [{ n, d }]. « **Nom.** » accepté. */
export function parseBlocks(text) {
  return String(text || '').replace(/\r\n/g, '\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => {
    const m = /^\*{0,2}([^\n.]{1,160}?)\.\*{0,2}\s+([\s\S]*)$/.exec(p);
    return m ? { n: m[1].trim(), d: m[2].trim() } : { n: p.split('\n')[0].replace(/\*+/g, '').slice(0, 160), d: p.split('\n').slice(1).join('\n').trim() };
  });
}
/** [{ n, d }] ou [[n, d]] → texte de blocs. */
export function formatBlocks(list) {
  return (Array.isArray(list) ? list : []).map((x) => (Array.isArray(x) ? { n: x[0], d: x[1] } : x || {})).filter((x) => x.n || x.d).map((x) => `${x.n}. ${x.d || ''}`.trim()).join('\n\n');
}
/** Aptitudes de classe : un bloc par aptitude, « 3 Nom. Texte » (niveau en tête). */
export function parseFeatures(text) {
  return parseBlocks(text).map((b, i) => {
    const m = /^(\d{1,2})\s+(.+)$/.exec(b.n);
    return { id: `f${i + 1}`, n: (m ? m[2] : b.n).trim(), fr: '', lv: Math.min(20, Math.max(1, m ? Number(m[1]) : 1)), sub: '', d: b.d };
  });
}
export const formatFeatures = (list) => (Array.isArray(list) ? list : []).map((f) => `${f.lv || 1} ${f.n}. ${f.d || ''}`.trim()).join('\n\n');
const list = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

// 4.0 (atelier-import) : ressources et sorts toujours préparés d'une sous-classe maison, une ligne chacun
const RECS = { long: 'long', short: 'short', short1: 'short1', none: 'none', court: 'short', 'repos long': 'long', 'repos court': 'short', 'long rest': 'long', 'short rest': 'short' };
/** « Nom / Nom français | maximum | long|short|short1|none | niveau » par ligne → [{ n, fr, max, rec, lv }]. */
export function parseResources(text) {
  return String(text || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [name, max = '1', rec = 'long', lv = '1'] = l.split('|').map((x) => x.trim());
    const [n, fr = ''] = name.split(' / ').map((x) => x.trim());
    return { n, fr, max: /^\d+$/.test(max) ? Number(max) : max, rec: RECS[rec.toLowerCase()] || rec, lv: Math.min(20, Math.max(1, Number.parseInt(lv, 10) || 1)) };
  }).filter((r) => r.n);
}
export const formatResources = (list) => (Array.isArray(list) ? list : []).map((r) => `${r.n}${r.fr && r.fr !== r.n ? ` / ${r.fr}` : ''} | ${r.max} | ${r.rec || 'long'} | ${r.lv || 1}`).join('\n');
/** « 3: Sort, Sort » par ligne (niveau de classe : sorts toujours préparés) → [{ lv, l }]. */
export function parseSpellRows(text) {
  return String(text || '').split('\n').map((l) => /^\s*(\d{1,2})\s*[:.)-]?\s+(.+)$/.exec(l)).filter(Boolean)
    .map((m) => ({ lv: Math.min(20, Math.max(1, Number(m[1]))), l: m[2].split(/\s*[,;]\s*/).map((x) => x.trim()).filter(Boolean) })).filter((r) => r.l.length);
}
export const formatSpellRows = (rows) => (Array.isArray(rows) ? rows : []).map((r) => `${r.lv}: ${(r.l || []).join(', ')}`).join('\n');
const num = (s) => (String(s ?? '').trim() === '' ? undefined : Number(String(s).replace(',', '.')));

/** Fiche (format SRD) → valeurs du formulaire du genre. */
export function toForm(kind, d = {}) {
  const v = { n: d.n || '', fr: d.fr || '', d: d.d || '' };
  switch (kind) {
    case 'sort': Object.assign(v, { lvl: String(d.lvl ?? 1), sch: d.sch || 'Evocation', ct: d.ct || 'Action', rng: d.rng || '', cmp: d.cmp || 'V S', mat: d.mat || '', dur: d.dur || 'Instantaneous', conc: !!d.conc, rit: !!d.rit, cls: (d.cls || []).join(', '), hl: d.hl || '' }); break;
    case 'monstre':
      Object.assign(v, { sz: d.sz || 'Medium', ty: d.ty || '', al: d.al || '', ac: String(d.ac ?? 12), hp: String(d.hp ?? 10), hd: d.hd || '', spd: d.spd || '30 ft.', cr: d.cr === 0.125 ? '1/8' : d.cr === 0.25 ? '1/4' : d.cr === 0.5 ? '1/2' : String(d.cr ?? 1),
        sv: d.sv || '', sk: d.sk || '', sen: d.sen || '', lng: d.lng || '', vul: d.vul || '', res: d.res || '', imm: d.imm || '', ci: d.ci || '',
        tr: formatBlocks(d.tr), ac_: formatBlocks(d.ac_), ba: formatBlocks(d.ba), re: formatBlocks(d.re), la: formatBlocks(d.la) });
      ABIL.forEach((a, i) => { v[a] = String(d.ab?.[i] ?? 10); });
      break;
    case 'objet': Object.assign(v, { cat: d.cat || 'Wondrous Items', rar: d.rar || 'Uncommon', att: !!d.att }); break;
    case 'equipement': Object.assign(v, { cat: (d.cat || []).join(', '), q: d.q ?? '', u: d.u || 'gp', w: d.w ?? '', dmg: d.dmg || '', pr: (d.pr || []).join(', '), rg: d.rg || '', ca: d.ca || '' }); break;
    case 'classe': Object.assign(v, { hd: String(d.hd || 8), f: formatFeatures((d.f || []).filter((f) => !f.sub)) }); break;
    case 'sousclasse': Object.assign(v, { cls: d.cls || '', sum: d.sum || '', f: formatFeatures(d.f), res: formatResources(d.res), sp: formatSpellRows(d.sp), cast: d.cast || '', ab: d.ab || '' }); break;
    case 'don': Object.assign(v, { ty: d.ty || 'general', pre: d.pre || '' }); break;
    case 'espece': Object.assign(v, { sz: d.sz || 'Medium', spd: String(d.spd ?? 30), tr: formatBlocks(d.tr) }); break;
    case 'historique': Object.assign(v, { tr: formatBlocks(d.tr) }); break;
    case 'regle': Object.assign(v, { tag: d.tag || '' }); break;
    default: break;
  }
  return v;
}

/** Valeurs du formulaire → fiche (format SRD) ; le serveur valide et borne. */
export function fromForm(kind, v = {}) {
  const d = { n: String(v.n || '').trim(), fr: String(v.fr || '').trim(), d: String(v.d || '') };
  const school = SCHOOLS.find(([en]) => en === v.sch);
  const rar = RARITIES.find(([en]) => en === v.rar);
  switch (kind) {
    case 'sort': Object.assign(d, { lvl: Number(v.lvl) || 0, sch: v.sch, schfr: school ? school[1] : v.sch, ct: v.ct, rng: v.rng, cmp: v.cmp, mat: v.mat, dur: v.dur, conc: !!v.conc, rit: !!v.rit, cls: list(v.cls), hl: v.hl }); break;
    case 'monstre':
      Object.assign(d, { sz: v.sz, ty: v.ty, al: v.al, ac: Number(v.ac) || 0, hp: Number(v.hp) || 1, hd: v.hd, spd: v.spd, cr: v.cr, ab: ABIL.map((a) => Number(v[a]) || 10),
        sv: v.sv, sk: v.sk, sen: v.sen, lng: v.lng, vul: v.vul, res: v.res, imm: v.imm, ci: v.ci,
        tr: parseBlocks(v.tr), ac_: parseBlocks(v.ac_), ba: parseBlocks(v.ba), re: parseBlocks(v.re), la: parseBlocks(v.la) });
      break;
    case 'objet': Object.assign(d, { cat: v.cat, rar: v.rar, rarfr: rar ? rar[1] : v.rar, att: !!v.att }); break;
    case 'equipement': Object.assign(d, { cat: list(v.cat), q: num(v.q), u: v.u || 'gp', w: num(v.w), dmg: v.dmg, pr: list(v.pr), rg: v.rg, ca: v.ca }); break;
    case 'classe': Object.assign(d, { hd: Number(v.hd) || 8, f: parseFeatures(v.f) }); break;
    case 'sousclasse': Object.assign(d, { cls: v.cls, sum: v.sum, f: parseFeatures(v.f), res: parseResources(v.res), sp: parseSpellRows(v.sp), ...(v.cast ? { cast: v.cast } : {}), ...(v.ab ? { ab: v.ab } : {}) }); break;
    case 'don': Object.assign(d, { ty: v.ty, pre: v.pre }); break;
    case 'espece': Object.assign(d, { sz: v.sz, spd: num(v.spd), tr: parseBlocks(v.tr) }); break;
    case 'historique': Object.assign(d, { tr: parseBlocks(v.tr) }); break;
    case 'regle': Object.assign(d, { tag: v.tag }); break;
    default: break;
  }
  return d;
}

// ------------------------------------------------------------ 4.2 (contenu-bilingue) : traduction de la fiche
/** Listes traduisibles d'un genre dans le formulaire (aptitudes, traits) ; les sections d'un monstre se traduisent par
 *  l'import (format grimoire-homebrew) et sont gardées telles quelles par le formulaire. */
export const TRAD_FORM_LIST = { classe: 'f', sousclasse: 'f', espece: 'tr', historique: 'tr' };
/** Éléments traduits « Nom\nTexte » séparés par une ligne « --- » ; un élément vide n'a pas de traduction. */
export const formatTradList = (list) => (Array.isArray(list) ? list : []).map((x) => (x ? [x.n || '', x.d || ''].filter(Boolean).join('\n') : '')).join('\n---\n');
export function parseTradList(text) {
  const parts = [[]];
  for (const l of String(text || '').replace(/\r\n/g, '\n').split('\n')) { if (/^\s*-{3,}\s*$/.test(l)) parts.push([]); else parts[parts.length - 1].push(l); }
  const out = parts.map((ls) => ls.join('\n')).map((p) => {
    const lines = p.trim().split('\n');
    const n = (lines[0] || '').replace(/\*+/g, '').replace(/\.$/, '').trim().slice(0, 160);
    const d = lines.slice(1).join('\n').trim();
    return n || d ? { n, d } : null;
  });
  while (out.length && !out[out.length - 1]) out.pop();
  return out;
}
/** Traduction d'une fiche → valeurs du formulaire : tl ('' | 'fr' | 'en'), tn, td, thl (sort), tl2 (aptitudes ou traits). */
export function tradToForm(kind, d = {}) {
  const key = d.vf ? 'vf' : d.ven ? 'ven' : '';
  const tr = key ? d[key] : {};
  const list = TRAD_FORM_LIST[kind];
  return { tl: key === 'vf' ? 'fr' : key === 'ven' ? 'en' : '', tn: tr.n || '', td: tr.d || '', ...(kind === 'sort' ? { thl: tr.hl || '' } : {}), ...(list ? { tl2: formatTradList(tr[list]) } : {}) };
}
/**
 * Valeurs du formulaire → { key: 'vf' | 'ven', value } ou null (pas de traduction). before : la fiche d'avant, dont la
 * traduction garde ce que le formulaire ne montre pas (sections d'un monstre).
 */
export function tradFromForm(kind, v = {}, before = {}) {
  if (v.tl !== 'fr' && v.tl !== 'en') return null;
  const key = v.tl === 'fr' ? 'vf' : 'ven';
  const prev = (before?.vf || before?.ven) && typeof (before.vf || before.ven) === 'object' ? { ...(before.vf || before.ven) } : {};
  const t = { ...prev, n: String(v.tn || '').trim(), d: String(v.td || '') };
  if (kind === 'sort') t.hl = String(v.thl || '');
  const list = TRAD_FORM_LIST[kind];
  if (list) t[list] = parseTradList(v.tl2);
  for (const k of Object.keys(t)) if (t[k] === '' || (Array.isArray(t[k]) && !t[k].some(Boolean))) delete t[k];
  return Object.keys(t).length ? { key, value: t } : null;
}

/** Lecture d'un fichier d'import : objet { items } ou liste ; renvoie la liste ou lève une erreur lisible (code). */
export function readImport(text) {
  let j;
  try { j = JSON.parse(String(text || '')); } catch (e) { const err = new Error('json'); err.code = 'json'; throw err; }
  const items = Array.isArray(j) ? j : Array.isArray(j?.items) ? j.items : null;
  if (!items) { const err = new Error('format'); err.code = 'format'; throw err; }
  return items;
}

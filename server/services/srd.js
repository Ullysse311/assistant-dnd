// Référence de règles : index de recherche et fiches détaillées, chargés à la demande depuis web/data.
// Un jeu de données par jeu de règles (shared/rulesets.js) : SRD 5.2.1 à la racine de web/data, les autres dans
// web/data/rulesets/<id>/ (mêmes fichiers, mêmes champs). Chaque fonction prend le jeu de règles en option
// (`ruleset`, celui de la campagne : rulesetFor) ; sans lui, SRD 5.2.1.
import fs from 'node:fs';
import path from 'node:path';
import { RULESETS, rulesetId, dataDir } from '../../shared/rulesets.js';
import { SRD52_ATTRIBUTION_FR, FR_FILES, FR_FILE_OF, FR_SECTION_OF, hasFr, texte, vfClasses } from '../../shared/srd-fr.js';

/** Attribution du SRD 5.2.1 (jeu par défaut) ; celle d'un autre jeu : attributionOf(ruleset). */
export const ATTRIBUTION = RULESETS.srd52.attribution;
/** Attribution d'une version de règles ; en français pour le SRD 5.2.1 lu en français (mention officielle du PDF français). */
export const attributionOf = (ruleset, lang) => (lang === 'fr' && hasFr(rulesetId(ruleset)) ? SRD52_ATTRIBUTION_FR : RULESETS[rulesetId(ruleset)].attribution);
export const KINDS = ['sort', 'monstre', 'objet', 'equipement', 'glossaire', 'action', 'etat', 'regle', 'outil', 'aptitude', 'sousclasse', 'don', 'espece', 'historique', 'maitrise', 'propriete', 'poison', 'classe'];

/** Jeu de règles d'une campagne (réglage settings.ruleset), SRD 5.2.1 par défaut ou si la campagne est inconnue. */
export function rulesetFor(ctx, campaignId) {
  if (!campaignId) return rulesetId(null);
  try {
    const row = ctx.db.prepare('SELECT settings FROM campaigns WHERE id = ?').get(campaignId);
    return rulesetId(row ? JSON.parse(row.settings || '{}').ruleset : null);
  } catch { return rulesetId(null); }
}

const caches = new Map();
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const dirOf = (ctx, ruleset) => (dataDir(ruleset) ? path.join(ctx.config.srdDir, dataDir(ruleset)) : ctx.config.srdDir);
function load(dir) {
  const cache = caches.get(dir);
  if (cache) return cache;
  const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { return null; } };
  const byKind = new Map();
  const put = (kind, arr) => { const m = byKind.get(kind) || new Map(); for (const x of arr || []) m.set(x.id, x); byKind.set(kind, m); };
  put('sort', read('srd-sorts.json'));
  put('monstre', read('srd-monstres.json'));
  put('objet', read('srd-objets.json'));
  put('equipement', read('srd-equipement.json'));
  for (const r of read('srd-regles.json') || []) put(r.k || 'regle', [r]);
  const c = read('srd-classes.json') || {};
  put('classe', c.classes); put('sousclasse', c.subclasses); put('don', c.feats); put('espece', c.species);
  put('maitrise', c.masteries); put('propriete', c.wprops); put('poison', c.poisons); put('historique', c.backgrounds);
  for (const cl of c.classes || []) put('aptitude', (cl.f || []).map((f) => ({ ...f, cls: cl.n })));
  const index = (read('srd-index.json') || []).map(([kind, id, en, fr, sub, alias]) => ({ kind, id, en, fr, sub, ...(alias ? { alias } : {}), key: norm(`${en} ${fr}`) }));
  for (const cl of c.classes || []) index.push({ kind: 'classe', id: cl.id, en: cl.n, fr: cl.fr || '', sub: `Classe · d${cl.hd}`, key: norm(`${cl.n} ${cl.fr}`) });
  // 4.0 : textes français officiels (web/data/fr, SRD 5.2.1 seulement), lus une fois, joints à la demande (vf)
  const fr = new Map();
  for (const f of FR_FILES) { const x = read(path.join('fr', f)); if (x && typeof x === 'object') fr.set(f, x); }
  for (const r of index) { if (r.alias) r.key = norm(`${r.en} ${r.fr} ${r.alias}`); }
  const out = { dir, byKind, index, fr, ok: index.length > 0 };
  caches.set(dir, out);
  return out;
}
/**
 * Anciens noms français (avant les noms officiels du SRD français) : Map « genre:id » → alias (6e colonne de l'index).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {{ ruleset?: string }} [options]
 */
export function aliases(ctx, { ruleset } = {}) {
  return new Map(load(dirOf(ctx, ruleset)).index.filter((r) => r.alias).map((r) => [`${r.kind}:${r.id}`, r.alias]));
}
/**
 * Textes français officiels d'une fiche (web/data/fr), ou null : autre version de règles, fiche sans pendant.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} kind
 * @param {string} id
 * @param {{ ruleset?: string }} [options]
 */
export function vfOf(ctx, kind, id, { ruleset } = {}) {
  if (!hasFr(rulesetId(ruleset))) return null;
  const file = FR_FILE_OF[kind];
  if (!file) return null;
  const f = load(dirOf(ctx, ruleset)).fr.get(file);
  const m = FR_SECTION_OF[kind] ? f?.[FR_SECTION_OF[kind]] : f;
  return m && Object.prototype.hasOwnProperty.call(m, id) ? m[id] : null;
}
/**
 * Fiche avec ses textes français (copie { ...fiche, vf }) pour un lecteur français ; telle quelle sinon.
 * @param {any} ctx @param {string} kind @param {any} rec @param {{ ruleset?: string, lang?: string }} [o]
 */
export function withVf(ctx, kind, rec, { ruleset, lang } = {}) {
  if (!rec || lang !== 'fr') return rec;
  let vf = vfOf(ctx, kind, rec.id, { ruleset });
  // classe : aptitudes rangées comme les anglaises (section « aptitudes » du fichier français)
  if (vf && kind === 'classe') vf = vfClasses([rec], load(dirOf(ctx, ruleset)).fr.get('srd-classes.json'))[rec.id] || vf;
  return vf ? { ...rec, vf } : rec;
}

/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {{ ruleset?: string }} [options]
 */
export function available(ctx, { ruleset } = {}) { return load(dirOf(ctx, ruleset)).ok; }

/**
 * Recherche : correspondance sur les noms anglais et français, les débuts de mot d'abord.
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {string} q
 * @param {{ kind?: string, limit?: number|string, ruleset?: string }} [options]
 */
export function search(ctx, q, { kind, limit = 20, ruleset } = {}) {
  const { index } = load(dirOf(ctx, ruleset));
  const n = norm(q).trim();
  if (!n) return [];
  const words = n.split(/\s+/);
  const scored = [];
  for (const r of index) {
    if (kind && r.kind !== kind) continue;
    if (!words.every((w) => r.key.includes(w))) continue;
    let s = 0;
    if (norm(r.en) === n || norm(r.fr) === n) s += 100;
    else if (r.alias && norm(r.alias) === n) s += 90; // ancien nom français (avant les noms officiels du SRD français)
    if (norm(r.en).startsWith(n) || norm(r.fr).startsWith(n)) s += 50;
    if (words.every((w) => r.key.split(/[^a-z0-9]+/).some((t) => t.startsWith(w)))) s += 20;
    s -= r.key.length / 100;
    scored.push([s, r]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, Math.min(100, Math.max(1, Number.parseInt(String(limit), 10) || 20))).map(([, r]) => ({ kind: r.kind, id: r.id, en: r.en, fr: r.fr, sub: r.sub, ...(r.alias ? { alias: r.alias } : {}) }));
}
/**
 * Toutes les fiches d'un type (listes de sorts d'une classe pour le connecteur Claude, 2.0).
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} kind
 * @param {{ ruleset?: string }} [options]
 */
export function all(ctx, kind, { ruleset } = {}) {
  const m = load(dirOf(ctx, ruleset)).byKind.get(kind);
  return m ? [...m.values()] : [];
}
/**
 * @param {import('../lib/types.js').Ctx} ctx
 * @param {any} kind
 * @param {string} id
 * @param {{ ruleset?: string, lang?: string }} [options] lang 'fr' : textes français officiels joints (vf)
 */
export function get(ctx, kind, id, { ruleset, lang } = {}) {
  const m = load(dirOf(ctx, ruleset)).byKind.get(kind);
  const rec = m?.get(id) || null;
  return lang === 'fr' ? withVf(ctx, kind, rec, { ruleset, lang }) : rec;
}
/**
 * Texte lisible d'une fiche SRD (pour le connecteur Claude et l'IA), en français (en : version anglaise).
 * @param {any} kind
 * @param {any} rec
 * @param {string} [lang]
 * @param {{ ruleset?: string }} [options]
 */
export function toText(kind, rec, lang = 'fr', { ruleset } = {}) {
  if (!rec) return '';
  const en = lang === 'en';
  const L = (fr, e) => (en ? e : fr);
  // 4.0 : en français, textes officiels du SRD français quand la fiche les porte (vf, joints par get(…, { lang: 'fr' }))
  const vf = !en && rec.vf ? rec.vf : null;
  const T = (k) => texte(en ? 'en' : 'fr', rec, k);
  const lines = [`# ${rec.n}${!en && (vf?.n || rec.fr) ? ` (${vf?.n || rec.fr})` : ''}`];
  const pairs = (list) => (Array.isArray(list) ? list : []).map((x) => (Array.isArray(x) ? { n: x[0], d: x[1] } : x)).filter((x) => x && (x.n || x.d));
  const section = (title, list) => { const it = pairs(list); if (it.length) { lines.push('', `## ${title}`); for (const t of it) lines.push(`**${t.n}.** ${t.d ?? ''}`); } };
  const kv = (label, v) => { if (v !== undefined && v !== null && String(v).trim() !== '') lines.push(`${label} : ${v}`.replace(' : ', en ? ': ' : ' : ')); };
  if (kind === 'sort') {
    lines.push(`${rec.lvl ? L(`Niveau ${rec.lvl}`, `Level ${rec.lvl}`) : L('Sort mineur', 'Cantrip')} · ${en ? rec.sch : rec.schfr || rec.sch} · ${T('ct')} · ${L('portée', 'range')} ${T('rng')} · ${vf?.cmp || `${rec.cmp}${rec.mat ? ` (${rec.mat})` : ''}`} · ${L('durée', 'duration')} ${T('dur')}${rec.conc && !vf ? ' · concentration' : ''}${rec.rit ? L(' · rituel', ' · ritual') : ''}`, `Classes${en ? ':' : ' :'} ${(rec.cls || []).join(', ')}`);
  }
  if (kind === 'monstre') {
    lines.push(`${vf?.ty || `${rec.sz} ${rec.ty}, ${rec.al}`} · ${L('CA', 'AC')} ${rec.ac} · ${L('PV', 'HP')} ${rec.hp} (${rec.hd}) · ${L('vitesse', 'speed')} ${T('spd')} · ${L('FP', 'CR')} ${rec.cr} (${rec.xp} XP)`,
      en ? `STR ${rec.ab?.[0]} DEX ${rec.ab?.[1]} CON ${rec.ab?.[2]} INT ${rec.ab?.[3]} WIS ${rec.ab?.[4]} CHA ${rec.ab?.[5]}` : `FOR ${rec.ab?.[0]} DEX ${rec.ab?.[1]} CON ${rec.ab?.[2]} INT ${rec.ab?.[3]} SAG ${rec.ab?.[4]} CHA ${rec.ab?.[5]}`);
    kv(L('Sauvegardes', 'Saving Throws'), rec.sv); kv(L('Compétences', 'Skills'), T('sk')); kv(L('Vulnérabilités', 'Vulnerabilities'), T('vul'));
    kv(L('Résistances', 'Resistances'), T('res')); kv(L('Immunités', 'Immunities'), vf?.imm || [rec.imm, rec.ci].filter(Boolean).join(' ; '));
    kv(L('Sens', 'Senses'), T('sen')); kv(L('Langues', 'Languages'), T('lng')); if (vf?.gear) kv('Équipement', vf.gear);
  }
  if (kind === 'objet') lines.push(vf?.ty || `${rec.cat} · ${en ? rec.rar : rec.rarfr || rec.rar}${rec.att ? L(' · harmonisation', ' · requires attunement') : ''}`);
  if (kind === 'equipement') {
    lines.push(`${(rec.cat || []).join(', ')} · ${rec.q ?? '?'} ${rec.u || ''} · ${rec.w ?? '?'} lb`);
    kv(L('Dégâts', 'Damage'), rec.dmg); kv(L('Propriétés', 'Properties'), (rec.pr || []).join(', ')); kv(L('Botte', 'Mastery'), rec.ma);
    kv(L('Portée', 'Range'), rec.rg && rec.rg !== '5' ? rec.rg : ''); kv(L('CA', 'AC'), rec.ca);
  }
  if (kind === 'classe') {
    kv(L('Dé de vie', 'Hit Point Die'), rec.hd ? `d${rec.hd}` : '');
    const byLv = new Map();
    for (const f of (rec.f || []).filter((x) => !x.sub)) { if (!byLv.has(f.lv)) byLv.set(f.lv, []); byLv.get(f.lv).push(!en && f.fr ? `${f.n} (${f.fr})` : f.n); }
    if (byLv.size) { lines.push('', `## ${L('Aptitudes par niveau', 'Features by level')}`); for (const [lv, names] of [...byLv].sort((a, b) => a[0] - b[0])) lines.push(`- ${L('Niveau', 'Level')} ${lv} : ${names.join(', ')}`.replace(' : ', en ? ': ' : ' : ')); }
    const subs = [...new Set((rec.f || []).map((x) => x.sub).filter(Boolean))];
    if (subs.length) kv(L('Sous-classe du SRD', 'SRD subclass'), subs.join(', '));
  }
  if (kind === 'don' && rec.pre) kv(L('Prérequis', 'Prerequisite'), rec.pre);
  // 4.0 : catégorie et prérequis d'un don, type d'un poison, tels que le SRD français les écrit
  if ((kind === 'don' || kind === 'poison') && vf?.ty) lines.push(vf.ty);
  if (T('d')) lines.push('', T('d'));
  section(L('Traits', 'Traits'), T('tr'));
  section(L('Traits', 'Traits'), rec.tr2);
  section('Actions', T('ac_') || rec.act);
  section(L('Actions bonus', 'Bonus Actions'), T('ba'));
  section(L('Réactions', 'Reactions'), T('re') || rec.rea);
  section(L('Actions légendaires', 'Legendary Actions'), T('la') || rec.leg);
  if (T('hl')) lines.push('', `${L('Emplacement de niveau supérieur', 'Using a Higher-Level Spell Slot')}${en ? ':' : ' :'} ${T('hl')}`);
  lines.push('', `_${RULESETS[rulesetId(ruleset)].short}, ${RULESETS[rulesetId(ruleset)].license}_`);
  return lines.join('\n');
}

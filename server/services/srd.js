// Référence SRD 5.2.1 (CC-BY-4.0) : index de recherche et fiches détaillées, chargés à la demande depuis web/data
import fs from 'node:fs';
import path from 'node:path';

export const ATTRIBUTION = 'This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.';
export const KINDS = ['sort', 'monstre', 'objet', 'equipement', 'glossaire', 'action', 'etat', 'regle', 'outil', 'aptitude', 'sousclasse', 'don', 'espece', 'maitrise', 'propriete', 'poison', 'classe'];

let cache = null;
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function load(dir) {
  if (cache && cache.dir === dir) return cache;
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
  put('maitrise', c.masteries); put('propriete', c.wprops); put('poison', c.poisons);
  for (const cl of c.classes || []) put('aptitude', (cl.f || []).map((f) => ({ ...f, cls: cl.n })));
  const index = (read('srd-index.json') || []).map(([kind, id, en, fr, sub]) => ({ kind, id, en, fr, sub, key: norm(`${en} ${fr}`) }));
  for (const cl of c.classes || []) index.push({ kind: 'classe', id: cl.id, en: cl.n, fr: cl.fr || '', sub: `Classe · d${cl.hd}`, key: norm(`${cl.n} ${cl.fr}`) });
  cache = { dir, byKind, index, ok: index.length > 0 };
  return cache;
}

export function available(ctx) { return load(ctx.config.srdDir).ok; }

/** Recherche : correspondance sur les noms anglais et français, les débuts de mot d'abord. */
export function search(ctx, q, { kind, limit = 20 } = {}) {
  const { index } = load(ctx.config.srdDir);
  const n = norm(q).trim();
  if (!n) return [];
  const words = n.split(/\s+/);
  const scored = [];
  for (const r of index) {
    if (kind && r.kind !== kind) continue;
    if (!words.every((w) => r.key.includes(w))) continue;
    let s = 0;
    if (norm(r.en) === n || norm(r.fr) === n) s += 100;
    if (norm(r.en).startsWith(n) || norm(r.fr).startsWith(n)) s += 50;
    if (words.every((w) => r.key.split(/[^a-z0-9]+/).some((t) => t.startsWith(w)))) s += 20;
    s -= r.key.length / 100;
    scored.push([s, r]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, Math.min(100, Math.max(1, Number.parseInt(limit, 10) || 20))).map(([, r]) => ({ kind: r.kind, id: r.id, en: r.en, fr: r.fr, sub: r.sub }));
}
export function get(ctx, kind, id) {
  const m = load(ctx.config.srdDir).byKind.get(kind);
  return m?.get(id) || null;
}
/** Texte lisible d'une fiche SRD (pour le connecteur Claude et l'IA). */
export function toText(kind, rec) {
  if (!rec) return '';
  const lines = [`# ${rec.n}${rec.fr ? ` (${rec.fr})` : ''}`];
  if (kind === 'sort') lines.push(`Niveau ${rec.lvl} · ${rec.sch} · ${rec.ct} · portée ${rec.rng} · ${rec.cmp}${rec.mat ? ` (${rec.mat})` : ''} · durée ${rec.dur}${rec.conc ? ' · concentration' : ''}${rec.rit ? ' · rituel' : ''}`, `Classes : ${(rec.cls || []).join(', ')}`);
  if (kind === 'monstre') lines.push(`${rec.sz} ${rec.ty}, ${rec.al} · CA ${rec.ac} · PV ${rec.hp} (${rec.hd}) · vitesse ${rec.spd} · FP ${rec.cr} (${rec.xp} XP)`, `FOR ${rec.ab?.[0]} DEX ${rec.ab?.[1]} CON ${rec.ab?.[2]} INT ${rec.ab?.[3]} SAG ${rec.ab?.[4]} CHA ${rec.ab?.[5]}`);
  if (kind === 'objet') lines.push(`${rec.cat} · ${rec.rar}${rec.att ? ' · harmonisation' : ''}`);
  if (kind === 'equipement') lines.push(`${(rec.cat || []).join(', ')} · ${rec.q ?? '?'} ${rec.u || ''} · ${rec.w ?? '?'} lb`);
  if (rec.d) lines.push('', rec.d);
  if (Array.isArray(rec.tr)) for (const t of rec.tr) lines.push(`**${t.n}.** ${t.d}`);
  for (const key of ['tr2', 'act', 'ba', 'rea', 'leg']) if (Array.isArray(rec[key])) for (const t of rec[key]) lines.push(`**${t.n}.** ${t.d}`);
  if (rec.hl) lines.push('', `Aux niveaux supérieurs : ${rec.hl}`);
  lines.push('', '_SRD 5.2.1, CC-BY-4.0_');
  return lines.join('\n');
}

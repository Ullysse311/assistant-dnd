/* Classes, espèces, dons, poisons (web/data/srd-classes.json), règles (srd-regles.json) et index (srd-index.json).
   - noms FR des aptitudes de classe et de sous-classe (VF 2024, progression.js), des espèces, sous-classes, poisons ;
   - colonnes Cantrips / Prepared Spells / emplacements dans les tables `lv` (cantrips, prepared, slots, pact) ;
   - tables de sorts toujours préparés réécrites en liste (« Shielf of Faith », lignes fusionnées) ;
   - Drakéide : Draconic Ancestry, Breath Weapon, Damage Resistance (SRD p. 84) ; tailles « Medium or Small » ;
   - dons : textes du SRD (p. 87-89), prérequis (prereq, prereqFr), « Two-Weapon Fighting » ;
   - règles : identifiant en double ; « Sort mineur » ; coquille « shinand » ;
   - index : noms FR, sous-titres recalculés, doublons retirés, créatures découpées (legacy) retirées, objets et créatures ajoutés.
   Audit : D16-D20, E1, E2, E3 ; QA : B-03. */
import { FEATURE_FR, featureFr } from '../../shared/rules/progression.js';
import { CLASSES, SPECIES, FULL_CASTER_SLOTS, PACT_SLOTS } from '../../shared/rules/classes.js';
import { SPELLCASTING, ALWAYS_PREPARED, cantripsMax, preparedMax } from '../../shared/rules/spells.js';
import { entryHead } from './parse.mjs';
import { joinLines } from './srd-text.mjs';

/** Poisons du SRD : noms FR (VF, AideDD). */
export const POISON_FR = {
  'assassins-blood': 'Sang d’assassin', 'burnt-othur-fumes': 'Fumée d’othur brûlé', 'crawler-mucus': 'Mucus de charognard', 'essence-of-ether': 'Essence d’éther',
  malice: 'Malice', 'midnight-tears': 'Larmes de minuit', 'oil-of-taggit': 'Huile de taggit', 'pale-tincture': 'Teinture pâle', 'purple-worm-poison': 'Poison de ver pourpre',
  'serpent-venom': 'Venin de serpent', 'spiders-sting': 'Piqûre d’araignée', torpor: 'Torpeur', 'truth-serum': 'Sérum de vérité', 'drow-poison': 'Poison drow', 'wyvern-poison': 'Poison de vouivre',
};
const PREREQ_FR = { 'Level 4+': 'niveau 4 ou plus', 'Level 4+, Strength or Dexterity 13+': 'niveau 4 ou plus, Force ou Dextérité 13 ou plus', 'Fighting Style Feature': 'aptitude Style de combat',
  'Level 19+': 'niveau 19 ou plus', 'Level 19+, Spellcasting Feature': 'niveau 19 ou plus, aptitude Sorts' };
const LAND_EN = { arid: 'Arid Land', polar: 'Polar Land', temperate: 'Temperate Land', tropical: 'Tropical Land' };
const SPELL_TABLE_FEATURES = { 'Life Domain Spells': 'cleric:life-domain', 'Oath of Devotion Spells': 'paladin:oath-of-devotion', 'Draconic Spells': 'sorcerer:draconic-sorcery', 'Fiend Spells': 'warlock:fiend-patron' };

/** Paragraphes d'une suite de lignes avec intertitres « Nom. » en gras. */
function benefitText(lines) {
  const out = [];
  let cur = null;
  for (const l of lines) {
    const h = entryHead(l);
    if (h && (!cur || /[.:)]$/.test(cur.lines.at(-1)))) { if (cur) out.push(cur); cur = { name: h.name, lines: [h.rest] }; continue; }
    if (!cur) { cur = { name: null, lines: [] }; }
    if (cur.name === null && cur.lines.length && /[.:]$/.test(cur.lines.at(-1)) && /^[A-Z]/.test(l)) { out.push(cur); cur = { name: null, lines: [] }; }
    cur.lines.push(l);
  }
  if (cur) out.push(cur);
  return out.map((p) => (p.name ? `**${p.name}.** ${joinLines(p.lines)}` : joinLines(p.lines))).join('\n');
}

/** Dons du SRD (p. 87-89) : Map nom → { cat, prereq, text }. */
function parseFeats(L) {
  const i0 = L.findIndex((l) => l.t === 'Origin Feats' && L[L.indexOf(l) + 1]?.t === 'Alert');
  const iEnd = L.findIndex((l, i) => i > i0 && l.t === 'Selling Equipment');
  const out = new Map();
  for (let i = i0; i < iEnd; i++) {
    const c = /^(Origin|General|Fighting Style|Epic Boon) Feat(?: \((.*))?$/.exec(L[i + 1]?.t || '');
    if (!c || /Feats$/.test(L[i].t)) continue;
    let cat = L[i + 1].t, j = i + 2;
    while ((cat.match(/\(/g) || []).length > (cat.match(/\)/g) || []).length) cat += ' ' + L[j++].t;
    const pm = /\(Prerequisite: (.*)\)$/.exec(cat);
    let k = j;
    while (k < iEnd && !(/^(Origin|General|Fighting Style|Epic Boon) Feat/.test(L[k + 1]?.t || '') && !/Feats$/.test(L[k].t)) && !/^(General|Fighting Style|Epic Boon) Feats$/.test(L[k].t)) k++;
    out.set(L[i].t, { cat: c[1], prereq: pm ? pm[1] : '', text: benefitText(L.slice(j, k).map((l) => l.t)) });
  }
  return out;
}

/** Traits du Drakéide (p. 84) : [{ n, fr, d }] dans l'ordre du SRD. */
function dragonbornTraits(L) {
  const i0 = L.findIndex((l) => l.t === 'As a Dragonborn, you have these special traits.');
  const iEnd = L.findIndex((l, i) => i > i0 && l.t === 'Dwarf');
  const traits = [];
  let cur = null, table = null;
  for (let i = i0 + 1; i < iEnd; i++) {
    const t = L[i].t;
    if (t === 'Draconic Ancestors') { table = []; continue; }
    if (table) {
      if (t.startsWith('Dragon Damage Type')) continue;
      const m = /^(\w+) (\w+) (\w+) (\w+)$/.exec(t);
      if (m) { table.push(`${m[1]}: ${m[2]}`, `${m[3]}: ${m[4]}`); continue; }
      cur.lines.push('§TABLE§' + table.join('|'));
      table = null;
    }
    const h = entryHead(t);
    if (h && (!cur || /[.:)]$/.test(L[i - 1].t) || /^§TABLE/.test(cur.lines.at(-1)))) { cur = { n: h.name, lines: [h.rest] }; traits.push(cur); continue; }
    cur?.lines.push(t);
  }
  return traits.map((x) => {
    const parts = [];
    let buf = [];
    for (const l of x.lines) {
      if (l.startsWith('§TABLE§')) { parts.push(joinLines(buf)); buf = []; parts.push(...l.slice(7).split('|').sort().map((r) => `- ${r}`)); continue; }
      buf.push(l);
    }
    if (buf.length) parts.push(joinLines(buf));
    return { n: x.n, d: parts.filter(Boolean).join('\n') };
  });
}

/** Texte d'une aptitude « sorts toujours préparés » : phrase d'introduction + liste par niveau. */
function spellTable(intro, key, spellName, classLabel) {
  const rows = (ALWAYS_PREPARED[key] || []).map(([lv, ids]) => `- ${classLabel} ${lv}: ${ids.map(spellName).join(', ')}`);
  return [intro, ...rows].join('\n');
}

export function fixClasses(c, ctx) {
  const { srd, log } = ctx;
  const L = srd.lines;
  const sorts = ctx.files?.sorts || [];
  const spellName = (id) => sorts.find((s) => s.id === id)?.n || id.replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()).replace(/ Of /g, ' of ').replace(/ And /g, ' and ').replace(/ The /g, ' the ').replace(/s S/, "'s S");
  // 1. aptitudes : noms FR, texte des tables de sorts, nom corrompu du Cercle de la Terre
  const fixFeature = (f, classId) => {
    const m = /^(Circle of the Land Spells) (.+)$/s.exec(f.n);
    if (m) { f.n = m[1]; if (!f.d.startsWith(m[2].slice(0, 30))) f.d = `${m[2]}\n${f.d}`.trim(); }
    if (!f.fr) f.fr = featureFr(f.n) || '';
    const cl = CLASSES[classId];
    if (SPELL_TABLE_FEATURES[f.n]) {
      const intro = f.d.split('\n')[0].replace('Shielf', 'Shield');
      f.d = spellTable(intro, SPELL_TABLE_FEATURES[f.n], spellName, `${cl.en} level`);
    }
    if (f.n === 'Circle of the Land Spells') {
      const intro = 'Whenever you finish a Long Rest, choose one type of land: arid, polar, temperate, or tropical. Consult the table below that corresponds to the chosen type; you have the spells listed for your Druid level and lower prepared.';
      f.d = [intro, ...Object.entries(LAND_EN).flatMap(([k, en]) => [`**${en}.**`, ...(ALWAYS_PREPARED[`druid:circle-of-the-land:${k}`] || []).map(([lv, ids]) => `- Druid level ${lv}: ${ids.map(spellName).join(', ')}`)])].join('\n');
    }
    f.d = f.d.replace(/Shielf of Faith/g, 'Shield of Faith');
  };
  for (const cl of c.classes) {
    for (const f of cl.f) fixFeature(f, cl.id);
    // 2. tables par niveau : sorts mineurs, sorts préparés, emplacements (SRD, tables « … Features »)
    const sc = SPELLCASTING[cl.id];
    const k = CLASSES[cl.id];
    for (let lv = 1; lv <= 20; lv++) {
      const row = cl.lv[String(lv)];
      if (!row || !sc) continue;
      if (sc.cantrips) row.cantrips = cantripsMax(cl.id, lv);
      row.prepared = preparedMax(cl.id, lv);
      if (k.caster === 'pact') { const [count, level] = PACT_SLOTS[lv]; row.pact = { count, level }; } else row.slots = [...FULL_CASTER_SLOTS[k.caster === 'full' ? lv : Math.ceil(lv / 2)]];
    }
  }
  for (const s of c.subclasses) {
    const cl = Object.values(CLASSES).find((x) => x.en === s.cls);
    for (const f of s.f) fixFeature(f, cl.id);
    const sub = cl?.subclasses[s.id];
    if (sub && !s.fr) s.fr = sub.fr;
  }
  // 3. espèces : noms FR, tailles, traits du Drakéide
  for (const sp of c.species) {
    if (SPECIES[sp.id] && !sp.fr) sp.fr = SPECIES[sp.id].fr;
    if (sp.id === 'human' || sp.id === 'tiefling') sp.sz = 'Medium or Small';
    if (sp.id === 'dragonborn') {
      const fr = { 'Draconic Ancestry': 'Ascendance draconique', 'Breath Weapon': 'Souffle', 'Damage Resistance': 'Résistance aux dégâts', Darkvision: 'Vision dans le noir', 'Draconic Flight': 'Vol draconique' };
      const pdf = dragonbornTraits(L);
      if (pdf.length >= 5) {
        sp.tr = pdf.map((t) => {
          const old = sp.tr.find((x) => x.n.replace(/ \(.*\)$/, '') === t.n);
          return { n: old?.n || t.n, fr: old?.fr || fr[t.n] || '', d: t.d };
        });
      } else log(`Drakéide : traits du PDF illisibles (${pdf.length})`);
    }
  }
  // 4. dons : texte, catégorie, prérequis
  const feats = parseFeats(L);
  for (const f of c.feats) {
    if (f.n === 'Two Weapon Fighting') f.n = 'Two-Weapon Fighting';
    const p = feats.get(f.n);
    if (!p) { log(`don absent du PDF : ${f.n}`); continue; }
    f.d = p.text;
    if (p.prereq) { f.prereq = p.prereq; f.prereqFr = PREREQ_FR[p.prereq] || ''; } else { delete f.prereq; delete f.prereqFr; }
  }
  for (const p of c.poisons) if (POISON_FR[p.id] && !p.fr) p.fr = POISON_FR[p.id];
  void FEATURE_FR;
  return c;
}

export function fixRules(r, ctx) {
  const dup = r.filter((x) => x.id === 'r-ability-checks-ility-checks');
  if (dup.length > 1) for (const x of dup.slice(1)) { x.id = `r-${String(x.src || x.tag).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-ability-checks`; ctx.log(`règle renommée : ${x.id}`); }
  for (const x of r) {
    if (x.id === 'g-cantrip') x.fr = 'Sort mineur';
    x.d = x.d.replace('between shinand waist-deep', 'between shin- and waist-deep');
  }
  return r;
}

const TYPE_FR = { aberration: 'aberration', beast: 'bête', celestial: 'céleste', construct: 'créature artificielle', dragon: 'dragon', elemental: 'élémentaire', fey: 'fée',
  fiend: 'fiélon', giant: 'géant', humanoid: 'humanoïde', monstrosity: 'créature monstrueuse', ooze: 'vase', plant: 'plante', undead: 'mort-vivant' };
const crStr = (cr) => (cr === 0.125 ? '1/8' : cr === 0.25 ? '1/4' : cr === 0.5 ? '1/2' : String(cr));

export function fixIndex(idx, files) {
  const out = [];
  const seen = new Set();
  const push = (row) => { const k = `${row[0]}|${row[1]}`; if (seen.has(k)) return; seen.add(k); out.push(row); };
  const old = new Map(idx.map((r) => [`${r[0]}|${r[1]}`, r]));
  const typeFr = new Map();
  for (const r of idx) if (r[0] === 'monstre') { const m = / · (.+)$/.exec(r[4]); const x = files.monstres.find((y) => y.id === r[1]); if (m && x) typeFr.set(x.ty, m[1]); }
  for (const s of files.sorts) push(['sort', s.id, s.n, s.fr, s.lvl ? `Niveau ${s.lvl} · ${s.schfr || s.sch}` : `Sort mineur · ${s.schfr || s.sch}`]);
  for (const m of files.monstres) if (!m.legacy) push(['monstre', m.id, m.n, m.fr, `FP ${crStr(m.cr)} · ${typeFr.get(m.ty) || TYPE_FR[m.ty] || m.ty}`]);
  for (const o of files.objets) push(['objet', o.id, o.n, o.fr, o.rarfr || o.rar]);
  for (const e of files.equipement) push(['equipement', e.id, e.n, e.fr, e.q !== null && e.q !== undefined ? `${e.q} ${e.u}` : '—']);
  const cls = files.classes;
  const apt = new Map();
  for (const c of cls.classes) for (const f of c.f) apt.set(f.id, f);
  for (const r of idx) {
    if (['sort', 'monstre', 'objet', 'equipement'].includes(r[0])) continue;
    const row = [...r];
    // aptitudes de sous-classe indexées une seconde fois sous un identifiant qui n'existe pas (audit D20) : retirées
    if (row[0] === 'aptitude' && !apt.has(row[1])) continue;
    if (row[0] === 'aptitude' && !row[3]) row[3] = apt.get(row[1])?.fr || featureFr(row[2]) || '';
    if (row[0] === 'sousclasse' && !row[3]) row[3] = cls.subclasses.find((s) => s.id === row[1])?.fr || '';
    if (row[0] === 'espece' && !row[3]) row[3] = cls.species.find((s) => s.id === row[1])?.fr || '';
    if (row[0] === 'don') { const f = cls.feats.find((x) => x.id === row[1]); if (f) { row[2] = f.n; row[3] = row[3] || f.fr; } }
    if (row[0] === 'poison' && !row[3]) row[3] = POISON_FR[row[1]] || '';
    if (row[1] === 'g-cantrip') row[3] = 'Sort mineur';
    if (row[0] === 'regle' && row[1] === 'r-ability-checks-ility-checks' && seen.has('regle|r-ability-checks-ility-checks')) {
      const x = files.regles.find((y) => y.id !== row[1] && /-ability-checks$/.test(y.id) && y.n === row[2]);
      if (x) row[1] = x.id;
    }
    push(row);
  }
  void old;
  return out;
}

#!/usr/bin/env node
// Banc du moteur de règles (2.13, BK10) : temps de calcul d'une fiche (derive), complet, repris et après un geste, sur une
// fiche de niveau 20 multiclassée ; objectif : calcul complet sous 5 ms (95e centile). Avec --reference=<étiquette git>
// (par exemple v2.12.0), compare aussi les résultats à ceux du moteur de cette version, fiche par fiche (classes 1 à 20,
// multiclassage, versions de règles de 2014, fiches de démo, suite de gestes) : ils doivent être identiques.
//   npm run banc:fiche                         mesures et objectif (code 1 si l'objectif n'est pas tenu)
//   npm run banc:fiche -- --reference=v2.12.0  + équivalence avec le moteur de la 2.12.0 (code 1 à la moindre différence)
//   options : --json (résultat lisible par la Forge), --tours=<n> (mesures par série, 2000 par défaut)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OBJECTIF_MS = 5;
const arg = (nom) => process.argv.find((a) => a.startsWith(`--${nom}=`))?.split('=').slice(1).join('=') ?? null;

/** Fiche de mesure : magicien 10 / guerrier 6 / clerc 4 (niveau 20), sac garni. @param {any} R */
export function ficheNiveau20(R) {
  const s = R.newSheet({ name: 'Banc', species: 'human', classes: [{ id: 'wizard', level: 10, subclass: 'evoker' }, { id: 'fighter', level: 6, subclass: 'champion' }, { id: 'cleric', level: 4, subclass: 'life-domain' }],
    abilities: { str: 14, dex: 14, con: 14, int: 18, wis: 14, cha: 10 }, skills: { arcana: 2, perception: 1, athletics: 1 } });
  for (let i = 0; i < 30; i++) s.inventory.push({ id: `objet-${i}`, name: `Objet ${i}`, qty: 1 + (i % 3), weight: 1 });
  return s;
}

/** Centiles (ms) d'une série de durées. @param {number[]} t */
const centiles = (t) => { const s = [...t].sort((a, b) => a - b); const c = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return { median: c(0.5), p95: c(0.95), max: s[s.length - 1] }; };
const arrondi = (/** @type {Record<string, number>} */ o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v * 1000) / 1000]));

/** Mesures (ms) du moteur `R` (shared/rules/index.js) ; `tours` mesures par série. @param {any} R @param {number} tours */
export function mesurer(R, tours = 2000) {
  const s = ficheNiveau20(R);
  const t0 = performance.now();
  R.derive(s);
  const premier = performance.now() - t0; // premier appel du processus (compilation à la volée comprise)
  const serie = (/** @type {(i: number) => unknown} */ f) => { for (let i = 0; i < Math.min(300, tours); i++) f(i); const t = []; for (let i = 0; i < tours; i++) { const a = performance.now(); f(i); t.push(performance.now() - a); } return centiles(t); };
  const complet = serie(() => R.deriveDirect(s));
  const repris = serie(() => R.derive(s));
  // geste : une fiche nouvelle à chaque appel (PV, puis argent, puis état), comme pendant une soirée
  const gestes = Array.from({ length: tours + 300 }, (_, i) => {
    const t = structuredClone(s);
    t.hp.current = 1 + (i % t.hp.max); t.money.gp = i; if (i % 7 === 0) t.conditions = [{ id: 'poisoned', name: 'Poisoned' }];
    return t;
  });
  const apresGeste = serie((i) => R.derive(gestes[i]));
  return { premier, complet: arrondi(complet), repris: arrondi(repris), apresGeste: arrondi(apresGeste), niveau: R.deriveDirect(s).level, classes: s.classes.length };
}

/** Fiches de l'équivalence : classes 1 à 20 (avec et sans sous-classe), multiclassage, versions de 2014, démo. @param {any} R */
export function corpus(R) {
  const read = (/** @type {string} */ r, /** @type {string} */ f) => JSON.parse(fs.readFileSync(path.join(RACINE, 'web', 'data', 'rulesets', r, f), 'utf8'));
  /** @type {[string, any][]} */
  const out = [];
  const ids = Object.keys(R.CLASSES);
  for (const id of ids) for (let l = 1; l <= 20; l++) for (const sub of l >= 3 ? ['', ...Object.keys(R.CLASSES[id].subclasses || {})] : ['']) {
    out.push([`${id} ${l} ${sub}`, R.newSheet({ name: 'Essai', species: 'dwarf', classes: [{ id, level: l, subclass: sub }], abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 } })]);
  }
  for (const a of ids) for (const b of ids) if (a !== b) for (const [la, lb] of [[10, 10], [17, 3]]) out.push([`${a} ${la} / ${b} ${lb}`, R.newSheet({ name: 'Multi', species: 'human', classes: [{ id: a, level: la }, { id: b, level: lb }], abilities: { str: 13, dex: 13, con: 14, int: 13, wis: 13, cha: 13 } })]);
  for (const r of ['srd51', 'a5e', 'bfrd']) {
    if (!fs.existsSync(path.join(RACINE, 'web', 'data', 'rulesets', r))) continue;
    const cat = R.classicCatalog(read(r, 'srd-classes.json'), { ruleset: r, spells: read(r, 'srd-sorts.json') });
    for (const c of cat.classes) for (const l of [1, 5, 11, 20]) out.push([`${r} ${c.id} ${l}`, R.newSheet({ name: 'Classique', ruleset: r, rules: R.rulesSnapshot(r, [c], cat.species[0]), species: cat.species[0].id, classes: [{ id: c.id, level: l }] })]);
  }
  out.push(['niveau 20 multiclassé', ficheNiveau20(R)]);
  out.push(['Mass Baf’ (démo)', R.newSheet({ name: 'Mass Baf’', class: 'monk', subclass: 'warrior-of-the-open-hand', species: 'orc', level: 4, hp: 31 })]);
  out.push(['Saz (démo)', R.newSheet({ name: 'Saz', class: 'druid', subclass: 'circle-of-the-shepherd', species: 'dwarf', level: 4, hp: 33 })]);
  return out;
}
const GESTES = [['damage', { amount: 7 }], ['condition', { id: 'poisoned' }], ['useSlot', { level: 1 }], ['money', { amount: 25, unit: 'gp' }], ['shortRest', { count: 1, rolls: [4] }], ['longRest', {}]];

/**
 * Équivalence des résultats de derive entre ce moteur et celui d'une étiquette git (même corpus, même suite de gestes,
 * les gestes appliqués par le moteur actuel). @param {any} R @param {string} etiquette
 */
export async function comparer(R, etiquette) {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'banc-fiche-'));
  try {
    const a = spawnSync('git', ['-C', RACINE, 'archive', etiquette, 'shared'], { maxBuffer: 1 << 30 });
    if (a.status !== 0) throw new Error(`git archive ${etiquette} impossible : ${String(a.stderr).trim()}`);
    const x = spawnSync('tar', ['-x', '-C', dossier], { input: a.stdout });
    if (x.status !== 0) throw new Error(`extraction impossible : ${String(x.stderr).trim()}`);
    const REF = await import(pathToFileURL(path.join(dossier, 'shared', 'rules', 'index.js')).href);
    let fiches = 0;
    /** @type {string[]} */
    const differences = [];
    for (const [quoi, depart] of corpus(R)) {
      let s = depart;
      for (const [action, args] of [[null, null], ...GESTES]) {
        if (action) { try { s = R.apply(s, action, args, { now: '2026-12-07T20:00:00.000Z' }).sheet; } catch { continue; } }
        fiches++;
        const ici = R.derive(s), la = REF.derive(s);
        if (!isDeepStrictEqual(ici, la) || JSON.stringify(ici) !== JSON.stringify(la)) differences.push(`${quoi}${action ? ` après ${action}` : ''}`);
      }
    }
    return { etiquette, fiches, differences };
  } finally { fs.rmSync(dossier, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const R = await import(pathToFileURL(path.join(RACINE, 'shared', 'rules', 'index.js')).href);
  const tours = Number(arg('tours')) || 2000;
  const m = mesurer(R, tours);
  const reference = arg('reference');
  const eq = reference ? await comparer(R, reference) : null;
  const ok = m.complet.p95 < OBJECTIF_MS && (!eq || eq.differences.length === 0);
  if (process.argv.includes('--json')) console.log(JSON.stringify({ ok, objectifMs: OBJECTIF_MS, tours, ...m, equivalence: eq }));
  else {
    const f = (/** @type {Record<string, number>} */ c) => `médiane ${c.median.toFixed(3)} ms, 95e centile ${c.p95.toFixed(3)} ms, max ${c.max.toFixed(3)} ms`;
    console.log(`Banc du moteur de règles — fiche de niveau ${m.niveau} multiclassée (${m.classes} classes), ${tours} mesures par série`);
    console.log(`  premier appel du processus : ${m.premier.toFixed(3)} ms`);
    console.log(`  calcul complet (sans mémoire) : ${f(m.complet)}  — objectif < ${OBJECTIF_MS} ms : ${m.complet.p95 < OBJECTIF_MS ? 'tenu' : 'NON TENU'}`);
    console.log(`  fiche déjà calculée (reprise) : ${f(m.repris)}`);
    console.log(`  après un geste (incrémental)  : ${f(m.apresGeste)}`);
    if (eq) console.log(`  équivalence avec ${eq.etiquette} : ${eq.fiches} fiches, ${eq.differences.length ? `${eq.differences.length} DIFFÉRENCE(S) : ${eq.differences.slice(0, 10).join(' ; ')}` : 'résultats identiques'}`);
  }
  process.exit(ok ? 0 : 1);
}

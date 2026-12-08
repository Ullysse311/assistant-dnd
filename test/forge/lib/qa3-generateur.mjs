// Forge, QA3 : générateur maison (sans dépendance) de fiches valides au hasard, rejouable par sa graine.
// - Règles 2024 (SRD 5.2.1) : création guidée (buildCharacter, choix valides tirés dans creationOptions : espèce et ses
//   choix, historique et ses augmentations, compétences, tableau standard, équipement, sorts de la liste de la classe),
//   puis montées de niveau (action advance : sous-classe, amélioration de caractéristique, sorts), parfois une seconde
//   classe (multiclassage quand les prérequis sont remplis).
// - Versions de 2014 (SRD 5.1, A5E, BFRD) : création guidée classique (buildClassicCharacter, besoins de classicNeeds)
//   puis montées de niveau classiques (advance avec la référence de la version).
// Niveaux 1 à 20, toutes les classes, sous-classes, espèces et historiques des données. Une graine donne toujours la
// même recette (les identifiants internes des objets, tirés par le moteur, peuvent changer).
import fs from 'node:fs';
import path from 'node:path';
import * as R from '../../../shared/rules/index.js';
import { RULESET_IDS, isClassic } from '../../../shared/rulesets.js';

/** Hasard reproductible (mulberry32) : r() dans [0, 1). */
export function hasard(graine) {
  let a = (Number(graine) >>> 0) || 1;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const un = (r, l) => l[Math.floor(r() * l.length)];
export const entre = (r, a, b) => a + Math.floor(r() * (b - a + 1));
export function melange(r, l) { const a = [...l]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export const prendre = (r, l, n) => melange(r, l).slice(0, Math.max(0, n));
const idDe = (x) => (typeof x === 'string' ? x : x?.id);
const sousClasse = (s) => (s.classes || []).map((c) => c.subclass).filter(Boolean).join('+') || undefined;
/** Niveau total d'une fiche (somme des classes). */
export const niveauDe = (s) => (s.classes?.length ? s.classes.reduce((t, e) => t + (Number(e.level) || 0), 0) : Number(s.level) || 1);
export const AT = '2026-12-08T20:00:00.000Z';

/** Données des versions de règles (sorts, catalogues classiques), lues une fois depuis web/data. */
export function donnees(racine) {
  const lire = (...p) => JSON.parse(fs.readFileSync(path.join(racine, 'web', 'data', ...p), 'utf8'));
  const out = { srd52: { spells: lire('srd-sorts.json') } };
  for (const r of RULESET_IDS.filter((x) => isClassic(x))) {
    const spells = lire('rulesets', r, 'srd-sorts.json');
    out[r] = { spells, cat: R.classicCatalog(lire('rulesets', r, 'srd-classes.json'), { ruleset: r, spells }) };
  }
  return out;
}

const ABS = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
/** Sorts d'une liste de classe (nom anglais de la classe), d'un niveau donné. */
const sortsDe = (spells, liste, lvl) => spells.filter((s) => s.lvl === lvl && (liste === '*' || (s.cls || []).includes(liste)));
const argsSort = (s, classId, extra = {}) => ({ id: s.id, name: s.n, nameFr: s.fr, level: s.lvl, classId, ...extra });

// ------------------------------------------------------------ règles 2024
function choixCreation2024(r, spells) {
  const classId = un(r, Object.keys(R.CLASSES));
  const species = un(r, Object.keys(R.SPECIES));
  const background = un(r, Object.keys(R.BACKGROUNDS));
  const o = R.creationOptions(classId, background, species);
  const c = o.class, bg = o.background, sp = o.species;
  const origin = {};
  for (const [k, list] of Object.entries(sp?.choices || {})) {
    if (Array.isArray(list)) origin[k] = idDe(un(r, list));
    else if (list === 'skill') origin[k] = un(r, R.SKILLS.map((x) => x.id));
    else if (list === 'origin-feat') origin[k] = 'skilled';
  }
  if (sp?.sizes?.length > 1) origin.size = un(r, sp.sizes);
  const [a1, a2] = prendre(r, bg.abilities, 2);
  const backgroundBonus = r() < 0.5 ? { [a1]: 2, [a2]: 1 } : Object.fromEntries(bg.abilities.map((x) => [x, 1]));
  const tableau = c.standardArray && r() < 0.7 ? c.standardArray : null;
  const base = tableau ? Object.fromEntries(ABS.map((ab) => [ab, tableau[ab]])) : Object.fromEntries(ABS.map((ab, i) => [ab, melange(r, R.STANDARD_ARRAY)[i]]));
  // un tableau standard mélangé doit rester une permutation : on le tire une seule fois
  if (!tableau) { const m = melange(r, R.STANDARD_ARRAY); ABS.forEach((ab, i) => { base[ab] = m[i]; }); }
  for (const [ab, n] of Object.entries(backgroundBonus)) if (base[ab] + n > 20) base[ab] = 20 - n;
  const deja = new Set([...(bg.skills || []), origin.keenSenses, origin.skillful].filter(Boolean));
  const skills = prendre(r, c.skills.from.filter((x) => !deja.has(x)), c.skills.n);
  const ch = {
    name: `Fiche ${entre(r, 1, 99999)}`, classId, species, origin, background, backgroundBonus, skills,
    abilities: { method: 'standard', base }, equipment: { class: un(r, c.equipment), background: 'A' },
    languages: prendre(r, o.languages.from, o.languages.choose),
  };
  if (bg.toolChoices) ch.backgroundTool = un(r, bg.toolChoices);
  if (c.tools?.choose) ch.tools = prendre(r, c.tools.from, c.tools.choose);
  if (c.expertise) ch.expertise = prendre(r, [...skills, ...(bg.skills || [])], c.expertise.n);
  if (c.classLanguages) ch.classLanguages = prendre(r, o.languages.from.filter((x) => !ch.languages.includes(x)), c.classLanguages);
  if (c.weaponMastery) ch.masteries = prendre(r, c.weaponMastery.options.map((x) => x.id), c.weaponMastery.n);
  if (c.options?.includes('divine-order')) ch.options = { 'divine-order': un(r, ['protector', 'thaumaturge']) };
  if (c.options?.includes('primal-order')) ch.options = { 'primal-order': un(r, ['magician', 'warden']) };
  if (classId === 'fighter') ch.fightingStyle = c.recommendedFightingStyle || 'defense';
  const liste = R.CLASSES[classId].en;
  if (c.cantrips) ch.cantrips = prendre(r, sortsDe(spells, liste, 0).map((s) => s.id), c.cantrips);
  if (c.spellbook) { ch.spellbook = prendre(r, sortsDe(spells, liste, 1).map((s) => s.id), c.spellbook); ch.spells = ch.spellbook.slice(0, c.prepared || 0); }
  else if (c.prepared) ch.spells = prendre(r, sortsDe(spells, liste, 1).map((s) => s.id), c.prepared);
  return ch;
}

/** Arguments d'une montée de niveau 2024 tirés parmi les choix de levelUpOptions. */
function argsMontee2024(r, s, classId, spells) {
  const o = R.levelUpOptions(s, classId);
  if (!o || !o.prereq?.ok) return null;
  const a = { classId, hp: 'fixed' };
  const liste = R.CLASSES[classId].en;
  const add = [];
  for (const ch of o.choices) {
    if (ch.kind === 'subclass') a.subclass = un(r, ch.options).id;
    else if (ch.kind === 'feat') {
      const ab = melange(r, ABS).filter((x) => (Number(s.abilities?.[x]) || 10) <= 18);
      if (ab.length >= 2) { a.feat = 'ability-score-improvement'; a.asi = r() < 0.5 ? { [ab[0]]: 2 } : { [ab[0]]: 1, [ab[1]]: 1 }; }
    } else if (ch.kind === 'cantrips') add.push(...prendre(r, sortsDe(spells, liste, 0).filter((x) => !(s.spells || []).some((y) => y.id === x.id)), ch.n).map((x) => argsSort(x, classId)));
    else if (ch.kind === 'spells' || ch.kind === 'spellbook') {
      const max = Math.max(1, ch.maxLevel || 1);
      const pool = spells.filter((x) => x.lvl >= 1 && x.lvl <= max && (x.cls || []).includes(liste) && !(s.spells || []).some((y) => y.id === x.id) && !add.some((y) => y.id === x.id));
      add.push(...prendre(r, pool, ch.n).map((x) => argsSort(x, classId, ch.kind === 'spells' ? { prepared: true } : { book: true })));
    }
  }
  if (add.length) a.spells = { add };
  return a;
}

/**
 * Fiche 2024 au hasard, au niveau total `niveau` (1 à 20). Rend { sheet, recette: { ruleset, choix, montees } }.
 * @param {() => number} r @param {{ spells: any[] }} d @param {number} niveau
 */
export function fiche2024(r, d, niveau) {
  const choix = choixCreation2024(r, d.spells);
  const b = R.buildCharacter(choix, { spells: d.spells, now: AT, force: true });
  let s = b.sheet || b;
  const montees = [];
  const principale = choix.classId;
  let seconde = null;
  while (niveauDe(s) < niveau) {
    // un multiclassage de temps en temps (après le niveau 3), si les prérequis sont remplis
    if (!seconde && niveauDe(s) >= 3 && r() < 0.12) {
      const autre = un(r, Object.keys(R.CLASSES).filter((x) => x !== principale));
      if (R.levelUpOptions(s, autre)?.prereq?.ok) seconde = autre;
    }
    const classe = seconde && r() < 0.4 ? seconde : principale;
    const a = argsMontee2024(r, s, classe, d.spells) || argsMontee2024(r, s, principale, d.spells);
    if (!a) break;
    s = R.apply(s, 'advance', a, { lang: 'fr', now: AT }).sheet;
    montees.push({ classId: a.classId, ...(a.subclass ? { subclass: a.subclass } : {}) });
  }
  return { sheet: s, recette: { ruleset: 'srd52', classe: principale, ...(seconde ? { seconde } : {}), espece: choix.species, historique: choix.background, niveau: niveauDe(s), montees: montees.length, ...(sousClasse(s) ? { sousClasse: sousClasse(s) } : {}) } };
}

// ------------------------------------------------------------ versions de 2014
function choixClassiques(r, d) {
  const cat = d.cat;
  const c = un(r, cat.classes), sp = un(r, cat.species), bg = un(r, cat.backgrounds);
  const ch = { name: `Fiche ${entre(r, 1, 99999)}`, classId: c.id, species: sp.id, background: bg.id };
  const n = R.classicNeeds(cat, ch);
  const m = melange(r, R.STANDARD_ARRAY);
  ch.abilities = { method: 'standard', base: Object.fromEntries(ABS.map((ab, i) => [ab, m[i]])) };
  const asi = {};
  if (n.asi.species?.guided) { const [x, y] = prendre(r, ABS, 2); asi.species = { [x]: 2, [y]: 1 }; }
  else if (n.asi.species?.choose) { const ch2 = n.asi.species.choose; const from = ch2.from?.length ? ch2.from : ABS; asi.species = Object.fromEntries(prendre(r, from, ch2.n || 1).map((x) => [x, ch2.amount || 1])); }
  if (n.asi.background?.choose) { const b2 = n.asi.background.choose; const from = b2.from?.length ? b2.from : ABS; asi.background = Object.fromEntries(prendre(r, from, b2.n || 1).map((x) => [x, b2.amount || 1])); }
  ch.increases = asi;
  const fixes = new Set([...(n.skills.background?.fixed || []), ...(n.skills.species?.fixed || [])]);
  const cls = prendre(r, (n.skills.class?.from || []).filter((x) => !fixes.has(x)), n.skills.class?.n || 0);
  const pris = new Set([...fixes, ...cls]);
  const bgs = prendre(r, (n.skills.background?.from || []).filter((x) => !pris.has(x)), n.skills.background?.n || 0);
  bgs.forEach((x) => pris.add(x));
  ch.skills = { class: cls, background: bgs, species: prendre(r, (n.skills.species?.from || []).filter((x) => !pris.has(x)), n.skills.species?.n || 0) };
  ch.tools = { class: prendre(r, n.tools.class?.from || [], n.tools.class?.n || 0), background: prendre(r, n.tools.background?.from || [], n.tools.background?.n || 0) };
  ch.languages = prendre(r, R.CLASSIC_LANGUAGES.filter((x) => !(n.languages.fixed || []).includes(x)), n.languages.n || 0);
  ch.equipment = { lines: (n.equipment?.lines || []).map((l) => entre(r, 0, Math.max(0, (l.options?.length || l.length || 1) - 1))) };
  if (n.subclass) ch.subclass = un(r, n.subclass).id;
  if (n.spells) {
    const liste = n.spells.list;
    ch.cantrips = prendre(r, sortsDe(d.spells, liste, 0).map((s) => s.id), n.spells.cantrips || 0);
    if (n.spells.spellbook) { ch.spellbook = prendre(r, sortsDe(d.spells, liste, 1).map((s) => s.id), n.spells.spellbook); ch.spells = ch.spellbook.slice(0, 4); }
    else if (n.spells.spells) ch.spells = prendre(r, sortsDe(d.spells, liste, 1).map((s) => s.id), n.spells.spells);
  }
  return ch;
}

/**
 * Fiche d'une version de 2014 au hasard (création guidée, montées de niveau classiques).
 * @param {() => number} r @param {{ cat: any, spells: any[] }} d @param {string} ruleset @param {number} niveau
 */
export function ficheClassique(r, d, ruleset, niveau) {
  const ch = choixClassiques(r, d);
  const b = R.buildClassicCharacter(d.cat, ch, { spells: d.spells, now: AT, force: true });
  let s = b.sheet || b;
  const ref = { spells: d.spells, feats: d.cat.feats, allowFeats: r() < 0.5 };
  let montees = 0, secours = 0;
  while (niveauDe(s) < niveau) {
    const o = R.levelUpOptions(s, ch.classId, { ref });
    if (!o) break;
    const a = { classId: ch.classId, hp: 'fixed' };
    for (const c of o.choices || []) {
      if (c.kind === 'subclass' && c.options?.length) a.subclass = un(r, c.options).id;
      if (c.kind === 'feat') { const ab = melange(r, ABS).filter((x) => (Number(s.abilities?.[x]) || 10) <= 18); if (ab.length) { a.feat = 'ability-score-improvement'; a.asi = { [ab[0]]: 2 }; } }
    }
    let res;
    try { res = R.apply(s, 'advance', a, { lang: 'fr', now: AT, ref }); } catch (e) {
      if (e?.name !== 'RuleError') throw e;
      secours++;
      // un choix que le générateur ne sait pas faire (talent, manœuvre…) : montée simple
      res = R.apply(s, 'levelUp', { classId: ch.classId, hp: 'fixed', ...(a.subclass ? { subclass: a.subclass } : {}) }, { lang: 'fr', now: AT, ref });
    }
    s = res.sheet; montees++;
  }
  return { sheet: s, recette: { ruleset, classe: ch.classId, espece: ch.species, historique: ch.background, niveau: niveauDe(s), montees, ...(secours ? { secours } : {}), ...(sousClasse(s) ? { sousClasse: sousClasse(s) } : {}) } };
}

/**
 * Une fiche au hasard pour la graine donnée : version de règles, niveau 1 à 20 (les bas niveaux un peu plus souvent).
 * @param {number} graine @param {ReturnType<typeof donnees>} d @param {{ rulesets?: string[] }} [o]
 */
export function ficheAuHasard(graine, d, { rulesets = RULESET_IDS } = {}) {
  const r = hasard(graine);
  const ruleset = r() < 0.6 ? 'srd52' : un(r, rulesets);
  const niveau = r() < 0.4 ? entre(r, 1, 5) : entre(r, 1, 20);
  const f = ruleset === 'srd52' || !d[ruleset] ? fiche2024(r, d.srd52, niveau) : ficheClassique(r, d[ruleset], ruleset, niveau);
  return { ...f, graine, r, ref: d[f.recette.ruleset]?.cat ? { spells: d[f.recette.ruleset].spells, feats: d[f.recette.ruleset].cat.feats } : null };
}

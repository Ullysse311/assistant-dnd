/* Aides de test : fiche de Tobin (Tobin HQ, roublard halfelin niveau 4), données SRD extraites, dés imposés. */
import { readFileSync } from 'node:fs';
import { migrateTobin, apply, setRng } from '../../../shared/rules/index.js';

const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
/** Documents tobin/etat, tobin/fiche, tobin/inventaire de Tobin HQ (build/seed.json). */
export const SEED = read('./tobin-seed.json');
/** Tables par niveau des 12 classes du SRD 5.2.1 (extrait de tobinhq/data/srd-classes.json). */
export const SRD = read('./srd-classes-levels.json');

/** Inventaire des tests d'origine de Tobin HQ (format Tobin). */
export const CORE_ITEMS = [
  { id: 'a', nom: 'Flèches', en: 'Arrows', qte: 20, cat: 'munition', note: '', suivi: true },
  { id: 'b', nom: 'Trousse de soins', en: "Healer's Kit", qte: 10, cat: 'consommable', note: '', suivi: true },
  { id: 'c', nom: 'Dague', en: 'Dagger', qte: 2, cat: 'arme', note: '' },
  { id: 'd', nom: 'Rations (jours)', en: 'Rations', qte: 5, cat: 'consommable', note: '', suivi: true },
  { id: 'e', nom: 'Corde', en: 'Rope', qte: 1, cat: 'equipement', note: '' },
  { id: 'f', nom: 'Armure de cuir (rechange)', en: 'Leather Armor', qte: 1, cat: 'tresor', note: '' },
  { id: 'g', nom: 'Armure de cuir clouté', en: 'Studded Leather Armor', qte: 1, cat: 'armure', note: '' },
];

/** Fiche de Tobin niveau 4 (35 PV, 18 po). `etat` surcharge l'état Tobin avant conversion. */
export function tobin({ items = CORE_ITEMS, etat = {} } = {}) {
  return migrateTobin({ ...structuredClone(SEED.etat), ...etat }, SEED.fiche, { items });
}

/** Partie : enchaîne des actions en gardant la dernière fiche (g.s) et le dernier résultat (g.r). */
export function game(sheet) {
  const g = {
    s: sheet, r: null,
    do(action, args = {}, opts) { g.r = apply(g.s, action, args, opts); g.s = g.r.sheet; return g.r; },
  };
  return g;
}

/** Impose une suite de résultats de dés le temps d'un appel. */
export function withRolls(seq, fn) {
  let i = 0;
  const prev = setRng((n) => { if (i >= seq.length) throw new Error(`plus de dés imposés (d${n})`); return seq[i++]; });
  try { return fn(); } finally { setRng(prev); }
}

/** Gèle récursivement un objet (pour vérifier qu'aucune action ne modifie son entrée). */
export function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}

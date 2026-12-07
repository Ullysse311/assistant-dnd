/* Moteur de règles incrémental (2.13, BK10) : derive() ne recalcule que ce qui dépend du changement, avec exactement les
   mêmes résultats que le calcul complet (test d'équivalence : test/shared/moteur-incremental.test.js ; banc :
   npm run banc:fiche).

   Deux niveaux, tous deux « exacts par construction » :
   1. Fiche entière : une fiche déjà calculée (même contenu, à l'octet près) rend une COPIE du résultat gardé. La clé est le
      texte JSON de la fiche, seulement quand ce texte la décrit exactement (cleExacte : ni undefined, ni NaN, ni −0, ni
      objet autre que simple, ni référence partagée ou cycle) ; sinon, calcul complet sans mémoire, comme avant.
   2. Étapes : le calcul est découpé en étapes (sauvegardes et compétences, vitesse, sorts, attaques, défense…). Pendant
      qu'une étape tourne, un mandataire (Proxy) note les champs de la fiche complétée qu'elle lit ; elle est reprise telle
      quelle à l'appel suivant si chacun de ces champs a la même valeur (une fonction pure qui lit les mêmes valeurs suit le
      même chemin et rend le même résultat). Une étape qui écrit dans la fiche, ou qui tire un identifiant ou un nombre au
      hasard (util.js impuretes()), n'est jamais gardée.
   Le résultat rendu est toujours une copie : l'appelant peut le modifier sans toucher à la mémoire.
   Module pur (navigateur et Node), sans dépendance. */
import { impuretes } from './util.js';

const MAX_FICHES = 256; // résultats complets gardés (moins récemment servis oubliés d'abord)
const MAX_PAR_ETAPE = 4; // calculs gardés par étape (les gestes successifs d'une même fiche)

/** Compteurs (banc et tests) : appels, résultats repris, calculs, étapes reprises ou recalculées, calculs sans mémoire. */
export const statsMoteur = { appels: 0, reprises: 0, calculs: 0, etapesReprises: 0, etapesCalculees: 0, sansMemoire: 0 };
let actif = true;

// ------------------------------------------------------------ données JSON exactes
/** Vrai si JSON.stringify décrit exactement `v` (ce que structuredClone en copierait). */
function fidele(v, vus) {
  switch (typeof v) {
    case 'string': case 'boolean': return true;
    case 'number': return Number.isFinite(v) && !Object.is(v, -0);
    case 'object': {
      if (v === null) return true;
      if (vus.has(v)) return false; // référence partagée ou cycle : la copie JSON ne la garderait pas
      vus.add(v);
      if (Array.isArray(v)) {
        if (Object.getPrototypeOf(v) !== Array.prototype) return false;
        let n = 0;
        for (const k in v) { if (!Object.hasOwn(v, k)) return false; n++; }
        if (n !== v.length) return false; // trous ou propriétés en plus
        for (let i = 0; i < v.length; i++) if (!fidele(v[i], vus)) return false;
        return true;
      }
      const p = Object.getPrototypeOf(v);
      if (p !== Object.prototype && p !== null) return false;
      for (const k in v) { if (!Object.hasOwn(v, k) || !fidele(v[k], vus)) return false; }
      return true;
    }
    default: return false; // undefined, fonction, symbole, grand entier
  }
}
/** Texte JSON de `v` s'il le décrit exactement, sinon null (pas de mémoire pour cette donnée). */
export function cleExacte(v) {
  try { return fidele(v, new Set()) ? JSON.stringify(v) : null; } catch { return null; }
}

/** Objets atteints deux fois ou plus dans `v` (références partagées d'un résultat, à garder partagées dans la copie). */
export function partages(v, vus = new Set(), deux = new Set()) {
  if (typeof v !== 'object' || v === null) return deux;
  if (vus.has(v)) { deux.add(v); return deux; }
  vus.add(v);
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) partages(v[i], vus, deux); } else for (const k in v) partages(v[k], vus, deux);
  return deux;
}
/**
 * Copie profonde d'un résultat (objets simples, tableaux, valeurs) ; `communs` = partages(v) : ces objets restent partagés
 * dans la copie comme dans l'original. Un objet qui n'est ni simple ni un tableau est gardé tel quel (aucun dans derive).
 * @param {any} v
 * @param {Map<any, any>|Set<any>} [communs]
 */
export function copieExacte(v, communs = partages(v)) {
  const m = communs instanceof Map ? communs : new Map([...communs].map((x) => [x, null]));
  return copier(v, m);
}
function copier(v, m) {
  if (typeof v !== 'object' || v === null) return v;
  const commun = m.size ? m.get(v) : undefined;
  if (commun) return commun;
  let r;
  if (Array.isArray(v)) {
    const n = v.length;
    r = new Array(n);
    if (commun === null) m.set(v, r);
    for (let i = 0; i < n; i++) r[i] = copier(v[i], m);
    return r;
  }
  const p = Object.getPrototypeOf(v);
  if (p !== Object.prototype && p !== null) return v;
  r = {};
  if (commun === null) m.set(v, r);
  for (const k in v) r[k] = copier(v[k], m);
  return r;
}

// ------------------------------------------------------------ suivi des champs lus
/** Égalité exacte de deux données (valeurs, tableaux, objets simples clé par clé dans le même ordre ; −0 ≠ 0, NaN = NaN ;
 *  un objet qui n'est pas simple n'est égal qu'à lui-même). */
export function egal(a, b) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const pa = Object.getPrototypeOf(a);
  if (pa !== Object.getPrototypeOf(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if ((i in a) !== (i in b) || !egal(a[i], b[i])) return false;
    return true;
  }
  if (pa !== Object.prototype && pa !== null) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i] || !egal(a[ka[i]], b[kb[i]])) return false;
  return true;
}

/** Taille approximative d'une donnée (nombre de valeurs, plafonné) : ordre des comparaisons. */
function poids(v, n = 0) {
  if (typeof v !== 'object' || v === null || n > 500) return n + 1;
  for (const k in v) n = poids(v[k], n + 1);
  return n;
}

function mandataire(s) {
  const lus = new Set();
  const etat = { tout: false, ecrit: false };
  const p = new Proxy(s, {
    get(t, k, r) { if (typeof k === 'string') lus.add(k); return Reflect.get(t, k, r); },
    has(t, k) { if (typeof k === 'string') lus.add(k); return Reflect.has(t, k); },
    getOwnPropertyDescriptor(t, k) { if (typeof k === 'string') lus.add(k); return Reflect.getOwnPropertyDescriptor(t, k); },
    ownKeys(t) { etat.tout = true; return Reflect.ownKeys(t); },
    set(t, k, v, r) { etat.ecrit = true; return Reflect.set(t, k, v, r); },
    defineProperty(t, k, d) { etat.ecrit = true; return Reflect.defineProperty(t, k, d); },
    deleteProperty(t, k) { etat.ecrit = true; return Reflect.deleteProperty(t, k); },
    setPrototypeOf() { etat.ecrit = true; return false; },
  });
  return { p, lus, etat };
}

function gelerTout(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) gelerTout(v); }
  return o;
}

/** Garde au plus `max` entrées : la plus anciennement servie part d'abord. */
function garder(map, cle, valeur, max) {
  map.delete(cle);
  map.set(cle, valeur);
  if (map.size > max) map.delete(map.keys().next().value);
}

/**
 * Calcul incrémental : `preparer(entree, copie)` complète l'entrée (sur `copie` si elle est donnée, sinon sur sa propre
 * copie), `etapes` = [{ nom, f(s) }] (chacune ne lit que la fiche complétée, sans la modifier), `assembler(s, r)` rend le
 * résultat final à partir de la fiche complétée et des résultats des étapes (par nom).
 * `apresReprise(gardee)` rejoue l'effet de bord de la préparation quand le résultat complet est repris (inscription des
 * règles d'une fiche classique) ; `souvenir(s)` dit ce qu'il faut en garder.
 * @param {{ preparer: (e: any, copie: any) => any, etapes: { nom: string, f: (s: any) => any }[],
 *   assembler: (s: any, r: Record<string, any>) => any, souvenir?: (s: any) => any, apresReprise?: (souvenir: any) => void }} def
 */
export function moteurIncremental(def) {
  /** @type {Map<string, { resultat: any, communs: Set<any>, souvenir: any }>} */
  const fiches = new Map();
  /** @type {Map<string, { src: any, champs: string[]|null, valeur: any }[]>} étape → calculs gardés (récents d'abord) */
  const memoire = new Map(def.etapes.map((e) => [e.nom, []]));

  /** Calcul complet, sans mémoire (référence de l'équivalence, et repli). `geler` (tests) : la fiche complétée est gelée
   *  avant les étapes, pour prouver qu'aucune ne la modifie (une écriture lève une erreur). */
  function direct(entree, { geler = false } = {}) {
    const s = def.preparer(entree, null);
    if (geler) gelerTout(s);
    const r = {};
    for (const e of def.etapes) r[e.nom] = e.f(s);
    return def.assembler(s, r);
  }

  function calculer(entree) {
    statsMoteur.appels++;
    if (!actif) { statsMoteur.sansMemoire++; return direct(entree); }
    const cle = cleExacte(entree);
    if (cle === null) { statsMoteur.sansMemoire++; return direct(entree); }
    const gardee = fiches.get(cle);
    if (gardee) {
      garder(fiches, cle, gardee, MAX_FICHES);
      statsMoteur.reprises++;
      def.apresReprise?.(gardee.souvenir);
      return copieExacte(gardee.resultat, gardee.communs);
    }
    statsMoteur.calculs++;
    const imp0 = impuretes();
    // la clé est le texte exact de l'entrée : la relire en donne une copie identique (plus rapide que structuredClone)
    const s = def.preparer(entree, JSON.parse(cle));
    // un champ lu par une étape gardée se compare à sa valeur dans la fiche complétée d'alors (une fois par appel)
    const comparaisons = new Map();
    const memeChamp = (src, k) => {
      let m = comparaisons.get(src);
      if (!m) { m = new Map(); comparaisons.set(src, m); }
      let v = m.get(k);
      if (v === undefined) { v = (k in s) === (k in src) && egal(s[k], src[k]); m.set(k, v); }
      return v;
    };
    const r = {};
    for (const e of def.etapes) {
      const gardes = memoire.get(e.nom);
      let trouve = -1;
      for (let i = 0; i < gardes.length && trouve < 0; i++) {
        const g = gardes[i];
        if (g.champs ? g.champs.every((k) => memeChamp(g.src, k)) : egal(s, g.src)) trouve = i;
      }
      if (trouve >= 0) {
        const g = gardes[trouve];
        if (trouve > 0) { gardes.splice(trouve, 1); gardes.unshift(g); }
        // les champs lus sont égaux dans la fiche d'aujourd'hui : elle devient la référence, et toutes les étapes reprises
        // se comparent à la même fiche au prochain appel (une seule comparaison par champ)
        g.src = s;
        r[e.nom] = g.valeur;
        statsMoteur.etapesReprises++;
        continue;
      }
      statsMoteur.etapesCalculees++;
      const { p, lus, etat } = mandataire(s);
      const imp = impuretes();
      const valeur = e.f(p);
      r[e.nom] = valeur;
      if (etat.ecrit || impuretes() !== imp) continue; // jamais gardée
      // champs rangés du plus léger au plus lourd : un champ qui change souvent (PV, argent, états) est petit, et la
      // comparaison s'arrête à la première différence
      const champs = etat.tout ? null : [...lus].map((k) => [k, poids(s[k])]).sort((a, b) => a[1] - b[1]).map(([k]) => k);
      gardes.unshift({ src: s, champs, valeur });
      if (gardes.length > MAX_PAR_ETAPE) gardes.pop();
    }
    const resultat = def.assembler(s, r);
    // un tirage pendant le calcul (objet sans identifiant complété par uid()…) : le résultat changerait d'un appel à l'autre
    // (copie quand même : le résultat peut contenir des valeurs d'étapes gardées ou des morceaux de la fiche complétée)
    if (impuretes() !== imp0) return copieExacte(resultat);
    const communs = partages(resultat);
    garder(fiches, cle, { resultat, communs, souvenir: def.souvenir ? def.souvenir(s) : null }, MAX_FICHES);
    return copieExacte(resultat, communs);
  }
  function vider() { fiches.clear(); for (const m of memoire.values()) m.length = 0; }
  return { calculer, direct, vider };
}

/** Coupe ou rallume la mémoire de tous les moteurs incrémentaux (tests et banc) ; rend l'état d'avant. */
export function memoireMoteur(oui) {
  const avant = actif;
  if (typeof oui === 'boolean') actif = oui;
  return avant;
}

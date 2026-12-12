/* 4.0 (chantier lieux-batiments) : GÉNÉRATEUR DE BÂTIMENTS — tavernes et auberges, boutiques (six métiers), maisons
   (modeste, aisée), temples et sanctuaires. Logique pure, partagée par le client (écran Carte : « Générer un lieu »,
   aperçu, nouvelle génération) et les tests ; reproductible par graine (mêmes paramètres → mêmes cartes, sur tout moteur).

   Interface (pour les chantiers suivants : château, village, ville) :
     genererBatiment({ type, variante, taille, graine, options, b, lang }) → {
       type, variante, taille, graine, options, b, cols, rows,
       niveaux: [{ n, nom, model }]   un niveau par carte, du plus bas au plus haut ; model : modèle de travail de carte
                                      (mêmes champs que generate() de shared/mapgen.js, plan compris : shared/plan.js)
       entree: { c, r }              case de la rue devant l'entrée (rez-de-chaussée) : les jetons du groupe s'y posent
       pieces: [{ n, id, role, nom, x, y, w, h }]   pièces de chaque niveau (contenu du lieu, numéros de la fiche)
     }
     genererEtage(gen) → model       le modèle d'un seul niveau (gen.n) : c'est ce qu'appelle generate({ type:
                                      'building', … }) de shared/mapgen.js (nouvelle génération qui garde les retouches)
     relierEtages(niveaux, ids)      pose `to` (carte de l'étage relié) sur les escaliers, échelles et trappes : ids =
                                      { [niveau]: identifiant de la carte } ; un passage se nomme `vers<niveau>` (vers-1…),
                                      suivi d'une lettre quand plusieurs mènent au même niveau (château : vers1a, vers1b…)
   Paramètres : type ∈ TYPES_BATIMENT ; variante ∈ VARIANTES[type] ; taille ∈ 's' | 'm' | 'l' ; options : { cave (sous-sol ;
   crypte pour un temple), etage (étage : chambres d'une auberge, logement d'une boutique, chambres d'une maison), cour
   (cour, écurie ou jardin) } ; b : identifiant du bâtiment (commun à ses étages, plan.etage.b) ; lang : langue des noms
   des pièces ('fr' | 'en').

   Ce que produit chaque niveau : cases carrées de 5 pieds ; murs extérieurs et intérieurs sur les arêtes (plan.eh, ev),
   une entrée sur la rue, une porte de service, parfois une porte verrouillée ou secrète, des fenêtres sur les façades,
   un sol par pièce (dehors : pavés de la rue, herbe, terre battue), du mobilier posé contre les murs sans jamais
   couvrir une porte, un escalier ni un passage (toute case libre reste atteignable depuis l'entrée), des lumières
   (cheminée, chandeliers, lanternes), les pièces nommées (salles `rooms` du MJ et étiquettes `k: 'p'` posées dans la
   place libre de la pièce). Le rez-de-chaussée a la rue et la cour en cases praticables ; un étage et un sous-sol ont de
   la roche (« # ») autour des murs. Seules opérations utilisées pour décider : + − × ÷, plancher (comme mapgen.js). */
import { rng, hashSeed, GEN_ALGO } from './mapgen-base.js';
import { MAP_V, gridExtent, gridInfo } from './mapdata.js';
import { MOBILIER, PLAN_LIMITS, edgeBlocksMove } from './plan.js';
import { planChateau, cadreChateau, optionsChateau, VARIANTES_CHATEAU } from './lieux-chateau.js';

export const TYPES_BATIMENT = Object.freeze(['taverne', 'boutique', 'maison', 'temple', 'chateau']);
export const VARIANTES = Object.freeze({
  taverne: Object.freeze(['taverne', 'auberge']),
  boutique: Object.freeze(['general', 'forge', 'apothicaire', 'curiosites', 'armurier', 'libraire']),
  maison: Object.freeze(['modeste', 'aisee']),
  temple: Object.freeze(['sanctuaire', 'temple']),
  // 4.0 (chantier lieux-chateau) : manoir fortifié, château, fort ou citadelle (shared/lieux-chateau.js)
  chateau: VARIANTES_CHATEAU,
});
export const TAILLES = Object.freeze(['s', 'm', 'l']);
/** Options proposées par type (et leur valeur par défaut selon la variante et la taille). */
export const OPTIONS_TYPE = Object.freeze({ taverne: ['cave', 'etage', 'cour'], boutique: ['etage', 'cave', 'cour'], maison: ['etage', 'cave', 'cour'], temple: ['cave', 'cour'], chateau: ['cave', 'etage', 'cour'] });
/** Château : cave = souterrains, etage = étages (chemin de ronde, sommet du donjon), cour = douves et pont-levis. */
export function optionsParDefaut(type, variante, taille) {
  if (type === 'chateau') return optionsChateau(variante, taille);
  if (type === 'taverne') return { cave: true, etage: variante === 'auberge', cour: variante === 'auberge' || taille === 'l' };
  if (type === 'boutique') return { etage: taille !== 's', cave: false, cour: variante === 'forge' };
  if (type === 'maison') return { etage: variante === 'aisee', cave: variante === 'aisee', cour: taille !== 's' };
  return { cave: variante === 'temple', cour: taille !== 's' };
}
/** Durée maximale visée d'une génération complète (tous les niveaux), en millisecondes (testée). */
export const DUREE_MAX_MS = 50;
/** Château (plans plus grands, quatre niveaux) : durée maximale visée du plus grand (testée). */
export const DUREE_MAX_CHATEAU_MS = 200;
export const CELL_BATIMENT = 32;

// ------------------------------------------------------------ textes des pièces (langue du MJ à la génération)
const NOMS = {
  fr: {
    salle: 'Salle commune', cuisine: 'Cuisine', reserve: 'Réserve', bureau: 'Bureau', salon: 'Arrière-salle', escalier: 'Escalier',
    couloir: 'Couloir', palier: 'Palier', chambre: 'Chambre', suite: 'Grande chambre', dortoir: 'Dortoir', tenancier: 'Chambre du patron',
    cave: 'Cave', caveVin: 'Cave à vin', cache: 'Cache', ecurie: 'Écurie', boutique: 'Boutique', arriere: 'Arrière-boutique',
    forge: 'Forge', labo: 'Laboratoire', cabinet: 'Cabinet', atelier: 'Atelier', scriptorium: 'Scriptorium', coffre: 'Chambre forte',
    commune: 'Pièce commune', cellier: 'Cellier', vestibule: 'Vestibule', salonM: 'Salon', manger: 'Salle à manger', toilette: 'Cabinet de toilette',
    vivre: 'Pièce à vivre', nef: 'Nef', choeur: 'Chœur', sacristie: 'Sacristie', chapelle: 'Chapelle', crypte: 'Crypte', ossuaire: 'Ossuaire',
    grenier: 'Grenier', estrade: 'Estrade', caveN: 'Cave', crypteN: 'Crypte', etage: 'Étage', chambresN: 'Chambres', logementN: 'Logement',
  },
  en: {
    salle: 'Common room', cuisine: 'Kitchen', reserve: 'Storeroom', bureau: 'Office', salon: 'Back room', escalier: 'Stairwell',
    couloir: 'Hallway', palier: 'Landing', chambre: 'Bedroom', suite: 'Large room', dortoir: 'Dormitory', tenancier: 'Owner’s room',
    cave: 'Cellar', caveVin: 'Wine cellar', cache: 'Hidden cache', ecurie: 'Stable', boutique: 'Shop floor', arriere: 'Back room',
    forge: 'Forge', labo: 'Laboratory', cabinet: 'Cabinet', atelier: 'Workshop', scriptorium: 'Scriptorium', coffre: 'Strongroom',
    commune: 'Main room', cellier: 'Pantry', vestibule: 'Entrance hall', salonM: 'Parlour', manger: 'Dining room', toilette: 'Washroom',
    vivre: 'Living room', nef: 'Nave', choeur: 'Chancel', sacristie: 'Vestry', chapelle: 'Chapel', crypte: 'Crypt', ossuaire: 'Ossuary',
    grenier: 'Attic', estrade: 'Stage', caveN: 'Cellar', crypteN: 'Crypt', etage: 'Upper floor', chambresN: 'Guest rooms', logementN: 'Living quarters',
  },
};
const langDe = (l) => (l === 'en' ? 'en' : 'fr');

// ------------------------------------------------------------ tailles
/** Emprise du bâtiment (cases de 5 pieds) par type, variante et taille : [largeur, profondeur]. */
const EMPRISE = {
  taverne: { s: [11, 9], m: [14, 11], l: [18, 13] },
  boutique: { s: [8, 7], m: [10, 9], l: [12, 10] },
  'maison-modeste': { s: [6, 5], m: [8, 6], l: [10, 7] },
  'maison-aisee': { s: [10, 8], m: [12, 9], l: [15, 10] },
  temple: { s: [8, 11], m: [10, 15], l: [12, 19] },
};
const emprise = (type, variante, taille) => (EMPRISE[type === 'maison' ? `maison-${variante}` : type] || EMPRISE.taverne)[taille] || EMPRISE.taverne.m;

// ------------------------------------------------------------ niveau en construction
const SOL = { parquet: 'p', pierre: 'k', paves: 'v', terre: 't', tapis: 'a', eau: 'e', herbe: 'h', sable: 's', marbre: 'm', carrelage: 'c', paille: 'y' };
const COTES = { n: 0, e: 90, s: 180, w: 270 };

/**
 * Un niveau en construction : arêtes, sols, cases, pièces, mobilier. Toutes les coordonnées en cases (c, r).
 * pieceDe[i] : indice de la pièce de la case (−1 dehors). occ[i] : 1 meuble qui gêne le passage ; plat[i] : objet à plat ;
 * garde[i] : case à laisser libre (devant une porte, pied d'un escalier).
 */
function niveau(cols, rows, n, dehors) {
  const N = cols * rows;
  return {
    cols, rows, n, N,
    eh: new Array((rows + 1) * cols).fill('_'), ev: new Array(rows * (cols + 1)).fill('_'),
    sol: new Array(N).fill('_'), cells: new Array(N).fill(dehors), pieceDe: new Int16Array(N).fill(-1),
    occ: new Uint8Array(N), plat: new Uint8Array(N), garde: new Uint8Array(N),
    pieces: [], items: [], lights: [], labels: [], ouverts: new Set(), uid: 0, depart: -1,
  };
}
const idx = (L, c, r) => r * L.cols + c;
const dedans = (L, c, r) => c >= 0 && r >= 0 && c < L.cols && r < L.rows;
const hK = (L, c, r) => r * L.cols + c; // arête du haut de (c, r)
const vK = (L, c, r) => r * (L.cols + 1) + c; // arête de gauche de (c, r)
/**
 * Arête entre deux cases voisines : ['h'|'v', indice] (b au sud ou à l'est de a, ou l'inverse).
 * @returns {[string, number]}
 */
function arete(L, c1, r1, c2, r2) {
  if (r1 === r2) return ['v', vK(L, Math.max(c1, c2), r1)];
  return ['h', hK(L, c1, Math.max(r1, r2))];
}
const lireArete = (L, [o, k]) => (o === 'h' ? L.eh[k] : L.ev[k]);
const ecrireArete = (L, [o, k], ch) => { if (o === 'h') L.eh[k] = ch; else L.ev[k] = ch; };

/** Ajoute une pièce rectangulaire (cases qui appartiennent encore à une autre pièce : reprises). */
function piece(L, role, x, y, w, h, sol, o = {}) {
  const p = { k: L.pieces.length, role, x, y, w, h, sol, nom: o.nom || role, gm: !!o.gm, portes: [] };
  L.pieces.push(p);
  for (let r = y; r < y + h; r++) for (let c = x; c < x + w; c++) {
    if (!dedans(L, c, r)) continue;
    const i = idx(L, c, r);
    L.pieceDe[i] = p.k; L.sol[i] = sol; L.cells[i] = '.';
  }
  return p;
}
/** Cases d'une pièce (celles qui lui appartiennent encore). */
function casesDe(L, p) {
  const out = [];
  for (let r = p.y; r < p.y + p.h; r++) for (let c = p.x; c < p.x + p.w; c++) if (dedans(L, c, r) && L.pieceDe[idx(L, c, r)] === p.k) out.push([c, r]);
  return out;
}
/** Deux pièces ouvertes l'une sur l'autre (pas de mur entre elles : chœur et nef). */
const ouvrir = (L, a, b) => { L.ouverts.add(`${Math.min(a.k, b.k)}|${Math.max(a.k, b.k)}`); };
const sontOuvertes = (L, a, b) => L.ouverts.has(`${Math.min(a, b)}|${Math.max(a, b)}`);

/** Murs : entre deux pièces différentes, et entre une pièce et le dehors (façades). */
function murer(L) {
  for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) {
    const a = L.pieceDe[idx(L, c, r)];
    for (const [dc, dr] of [[1, 0], [0, 1]]) {
      const c2 = c + dc, r2 = r + dr;
      if (!dedans(L, c2, r2)) { if (a >= 0) ecrireArete(L, dc ? ['v', vK(L, c2, r)] : ['h', hK(L, c, r2)], 'w'); continue; }
      const b = L.pieceDe[idx(L, c2, r2)];
      if (a === b || (a < 0 && b < 0) || (a >= 0 && b >= 0 && sontOuvertes(L, a, b))) continue;
      ecrireArete(L, arete(L, c, r, c2, r2), 'w');
    }
    // bords haut et gauche de la grille
    if (a >= 0 && r === 0) L.eh[hK(L, c, 0)] = 'w';
    if (a >= 0 && c === 0) L.ev[vK(L, 0, r)] = 'w';
  }
}
/** Arêtes du mur commun de deux pièces (a d'un côté, b de l'autre) : [{ c, r, c2, r2, e }], dans l'ordre. */
function murCommun(L, a, b) {
  const out = [];
  for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) {
    if (L.pieceDe[idx(L, c, r)] !== a.k) continue;
    for (const [dc, dr] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
      const c2 = c + dc, r2 = r + dr;
      const pb = dedans(L, c2, r2) ? L.pieceDe[idx(L, c2, r2)] : -2;
      if (b === null ? pb === -1 : pb === b.k) out.push({ c, r, c2, r2, e: arete(L, c, r, c2, r2) });
    }
  }
  return out;
}
/** Une case libre devant une porte (des deux côtés) : gardée. */
function garderAutour(L, c, r, c2, r2) {
  for (const [x, y] of [[c, r], [c2, r2]]) if (dedans(L, x, y)) L.garde[idx(L, x, y)] = 1;
}
/**
 * Pose une porte sur le mur commun de a et b (b null : façade vers le dehors). pref : 'milieu' | 'debut' | 'fin' ou
 * fonction de score (le plus petit gagne). Évite les angles, les arêtes déjà ouvertes et leurs voisines, les cases
 * occupées. Renvoie la porte { c, r, c2, r2, e } ou null.
 * @param {any} L @param {any} R @param {any} a @param {any} b @param {string} [code]
 * @param {string | ((x: any) => number)} [pref] @param {any} [o]
 */
function porte(L, R, a, b, code = 'd', pref = 'milieu', o = {}) {
  const mur = murCommun(L, a, b).filter((x) => lireArete(L, x.e) === 'w');
  if (!mur.length) return null;
  const libre = (x) => !L.occ[idx(L, x.c, x.r)] && (!dedans(L, x.c2, x.r2) || !L.occ[idx(L, x.c2, x.r2)]) && !L.plat[idx(L, x.c, x.r)] && (!dedans(L, x.c2, x.r2) || !L.plat[idx(L, x.c2, x.r2)]);
  // pas sur une arête voisine d'une autre ouverture (porte ou fenêtre) le long du même mur
  const voisineOuverte = (x) => {
    const [o2] = x.e;
    const pas = o2 === 'h' ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]];
    return pas.some(([dc, dr]) => { const y = { c: x.c + dc, r: x.r + dr, c2: x.c2 + dc, r2: x.r2 + dr }; if (!dedans(L, y.c, y.r) || !dedans(L, y.c2, y.r2)) return false; const ch = lireArete(L, arete(L, y.c, y.r, y.c2, y.r2)); return ch !== 'w' && ch !== '_'; });
  };
  // un angle : la case voisine le long du mur n'est plus dans la même pièce (ou le mur tourne)
  const angle = (x) => {
    const [o2] = x.e;
    const pas = o2 === 'h' ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]];
    return pas.some(([dc, dr]) => { const cc = x.c + dc, rr = x.r + dr; return !dedans(L, cc, rr) || L.pieceDe[idx(L, cc, rr)] !== a.k || (dedans(L, x.c2 + dc, x.r2 + dr) ? L.pieceDe[idx(L, x.c2 + dc, x.r2 + dr)] : -2) !== (b ? b.k : -1); });
  };
  let cand = mur.filter((x) => libre(x) && !voisineOuverte(x) && !(o.horsAngle !== false && angle(x)));
  if (!cand.length) cand = mur.filter((x) => libre(x) && !voisineOuverte(x));
  if (!cand.length) cand = mur.filter(libre);
  if (!cand.length) return null;
  let choix;
  if (typeof pref === 'function') choix = cand.slice().sort((x, y) => pref(x) - pref(y) || (x.e[1] - y.e[1]))[0];
  else if (pref === 'debut') choix = cand[0];
  else if (pref === 'fin') choix = cand[cand.length - 1];
  else if (pref === 'hasard') choix = cand[Math.floor(R() * cand.length)];
  else {
    // milieu, avec un léger décalage tiré au sort
    const m = (cand.length - 1) / 2 + (cand.length > 4 ? Math.floor(R() * 3) - 1 : 0);
    choix = cand[Math.max(0, Math.min(cand.length - 1, Math.round(m)))];
  }
  ecrireArete(L, choix.e, code);
  garderAutour(L, choix.c, choix.r, choix.c2, choix.r2);
  const d = { ...choix, code, a: a.k, b: b ? b.k : -1 };
  a.portes.push(d);
  if (b) b.portes.push(d);
  return d;
}
/** Fenêtres sur les façades d'une pièce : une arête sur `tous` le long de chaque façade, loin des angles et des portes. */
function fenetres(L, p, tous = 3, cotes = 'nesw') {
  const mur = murCommun(L, p, null).filter((x) => lireArete(L, x.e) === 'w');
  // regroupe par façade (côté)
  const cote = (x) => (x.r2 < x.r ? 'n' : x.r2 > x.r ? 's' : x.c2 > x.c ? 'e' : 'w');
  for (const s of 'nesw') {
    if (!cotes.includes(s)) continue;
    const list = mur.filter((x) => cote(x) === s).sort((a, b) => a.c - b.c || a.r - b.r);
    if (list.length < 3) continue;
    const debut = Math.floor((list.length - 1) % tous / 2) + 1;
    for (let k = debut; k < list.length - 1; k += tous) {
      const x = list[k];
      const voisins = [list[k - 1], list[k + 1]].filter(Boolean);
      if (voisins.some((y) => lireArete(L, y.e) !== 'w')) continue;
      if (L.occ[idx(L, x.c, x.r)] && MOBILIER_BLOQUE_FENETRE(L, x.c, x.r)) continue;
      ecrireArete(L, x.e, 'n');
    }
  }
}
// une fenêtre n'est pas posée derrière une étagère ou une cheminée (le meuble est contre le mur)
const MOBILIER_BLOQUE_FENETRE = (L, c, r) => L.items.some((it) => { const b = boite(it); return c >= b.c && c < b.c + b.w && r >= b.r && r < b.r + b.h && MOBILIER[it.t]?.bloque; });

// ------------------------------------------------------------ mobilier
/** Boîte d'un objet (rotation comprise). */
function boite(it) {
  const d = MOBILIER[it.t];
  const w = it.w || d.w, h = it.h || d.h;
  const tourne = it.rot === 90 || it.rot === 270;
  return { c: it.c, r: it.r, w: tourne ? h : w, h: tourne ? w : h };
}
/** Toutes les cases libres de l'étage restent-elles atteignables depuis le départ (passage par les portes) ? */
function toutAtteignable(L, depart) {
  if (depart < 0) return true;
  const vu = new Uint8Array(L.N);
  const passe = (i) => L.cells[i] !== '#' && !L.occ[i];
  if (!passe(depart)) return false;
  vu[depart] = 1;
  const q = [depart];
  for (let k = 0; k < q.length; k++) {
    const i = q[k], c = i % L.cols, r = (i - c) / L.cols;
    for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const c2 = c + dc, r2 = r + dr;
      if (!dedans(L, c2, r2)) continue;
      const j = idx(L, c2, r2);
      if (vu[j] || !passe(j)) continue;
      const ch = lireArete(L, arete(L, c, r, c2, r2));
      if (edgeBlocksMove(ch) && !'dlso'.includes(ch)) continue; // mur ou fenêtre ; une porte se franchit
      vu[j] = 1; q.push(j);
    }
  }
  for (let i = 0; i < L.N; i++) if (passe(i) && !vu[i]) return false;
  return true;
}
/**
 * Filet de sécurité : toute pièce que les portes posées ne relient pas au départ reçoit une porte vers une pièce
 * voisine déjà reliée (au milieu du mur commun ; aucun tirage, la reproductibilité ne dépend pas de ce cas).
 */
function assurerAcces(L) {
  if (L.depart < 0) return;
  const fixe = () => 0.5;
  for (let tour = 0; tour < 12; tour++) {
    const vu = new Uint8Array(L.N);
    vu[L.depart] = 1;
    const q = [L.depart];
    for (let k = 0; k < q.length; k++) {
      const i = q[k], c = i % L.cols, r = (i - c) / L.cols;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c2 = c + dc, r2 = r + dr;
        if (!dedans(L, c2, r2)) continue;
        const j = idx(L, c2, r2);
        if (vu[j] || L.cells[j] === '#') continue;
        const ch = lireArete(L, arete(L, c, r, c2, r2));
        if (edgeBlocksMove(ch) && !'dlso'.includes(ch)) continue;
        vu[j] = 1; q.push(j);
      }
    }
    const atteinte = (p) => { for (let i = 0; i < L.N; i++) if (L.pieceDe[i] === p.k && vu[i]) return true; return false; };
    const seules = L.pieces.filter((p) => !atteinte(p));
    if (!seules.length) return;
    let fait = false;
    for (const p of seules) {
      const voisins = L.pieces.filter((x) => x !== p && atteinte(x));
      for (const v of voisins) if (porte(L, fixe, p, v, 'd', 'milieu')) { fait = true; break; }
      if (fait) break;
    }
    if (!fait) return;
  }
}
/**
 * Pose un objet (case du coin haut-gauche de sa boîte tournée) dans une pièce (p ; null : dehors). Refuse s'il sort de
 * la pièce, couvre une case gardée, un autre objet, ou s'il coupe un passage. o : { w, h, nom, gm, id, off, libre }.
 */
function poser(L, p, t, c, r, rot = 0, o = {}) {
  const d = MOBILIER[t];
  if (!d) return null;
  /** @type {Record<string, any>} */
  const it = { id: o.id || `o${(L.uid++).toString(36)}`, t, c, r, ...(o.w ? { w: o.w } : {}), ...(o.h ? { h: o.h } : {}), ...(rot ? { rot } : {}) };
  const b = boite(it);
  const plat = d.forme === 'flat';
  const cases = [];
  for (let y = b.r; y < b.r + b.h; y++) for (let x = b.c; x < b.c + b.w; x++) {
    if (!dedans(L, x, y)) return null;
    const i = idx(L, x, y);
    if (L.cells[i] === '#') return null;
    if (p ? L.pieceDe[i] !== p.k : L.pieceDe[i] !== -1) return null;
    if (L.occ[i] || (plat && L.plat[i]) || (!plat && L.plat[i] === 2) || (L.garde[i] && !(plat && o.surGarde))) return null;
    cases.push(i);
  }
  // les murs intérieurs à la boîte interdisent l'objet (un meuble ne traverse pas un mur)
  for (let y = b.r; y < b.r + b.h; y++) for (let x = b.c; x < b.c + b.w; x++) {
    if (x + 1 < b.c + b.w && lireArete(L, arete(L, x, y, x + 1, y)) !== '_') return null;
    if (y + 1 < b.r + b.h && lireArete(L, arete(L, x, y, x, y + 1)) !== '_') return null;
  }
  if (!L.acces) { L.acces = true; assurerAcces(L); }
  if (!plat) {
    for (const i of cases) L.occ[i] = 1;
    if (!o.libre && !toutAtteignable(L, L.depart)) { for (const i of cases) L.occ[i] = 0; return null; }
  } else for (const i of cases) L.plat[i] = o.passage ? 2 : 1;
  if (o.nom) it.nom = o.nom;
  if (o.gm) it.gm = true;
  if (o.off) it.off = true;
  L.items.push(it);
  return it;
}
/**
 * Pose un objet dos à un mur de la pièce (côté n, e, s, w), à `at` cases du début du mur (ordre de lecture). L'objet
 * est tourné pour que son dos touche le mur.
 */
function contreMur(L, p, t, cote, at, o = {}) {
  const d = MOBILIER[t];
  const w0 = o.w || d.w, h0 = o.h || d.h;
  const rot = o.rot ?? COTES[cote];
  const tourne = rot === 90 || rot === 270;
  const bw = tourne ? h0 : w0, bh = tourne ? w0 : h0;
  const ins = o.retrait || 0;
  let c, r;
  if (cote === 'n') { r = p.y + ins; c = p.x + at; } else if (cote === 's') { r = p.y + p.h - bh - ins; c = p.x + at; } else if (cote === 'w') { c = p.x + ins; r = p.y + at; } else { c = p.x + p.w - bw - ins; r = p.y + at; }
  return poser(L, p, t, c, r, rot, o);
}
/** Essaie un objet le long d'un mur, aux positions données dans l'ordre (la première qui va). */
function leLong(L, p, t, cote, positions, o = {}) {
  for (const at of positions) { const it = contreMur(L, p, t, cote, at, o); if (it) return it; }
  return null;
}
/** Positions le long d'un mur, d'un bord vers l'autre. */
const ordreBord = (n, len = 1, inverse = false) => { const out = []; for (let s = 0; s + len <= n; s++) out.push(s); return inverse ? out.reverse() : out; };
/** Longueur d'un mur de la pièce. */
const longueur = (p, cote) => (cote === 'n' || cote === 's' ? p.w : p.h);

/** Une table et ses sièges (bloc posé tout entier ou pas du tout). Renvoie vrai si posé. */
/** Emprise d'une tablée (table et sièges) selon son genre : [largeur, hauteur]. */
const EMPRISE_TABLEE = { ronde: [4, 4], chaises: [2, 3], bancs: [2, 3], longue: [3, 3], vchaises: [3, 2], vbancs: [3, 2] };
/** Une table et ses sièges (bloc posé tout entier ou pas du tout), coin haut-gauche (c, r). Renvoie vrai si posé. */
function tablee(L, p, c, r, genre, R) {
  const avant = L.items.length;
  const annule = () => { while (L.items.length > avant) { const it = L.items.pop(); const b = boite(it); for (let y = b.r; y < b.r + b.h; y++) for (let x = b.c; x < b.c + b.w; x++) { const i = idx(L, x, y); if (MOBILIER[it.t].forme === 'flat') L.plat[i] = 0; else L.occ[i] = 0; } } return false; };
  const ok = (it) => !!it;
  const lib = { libre: true };
  if (genre === 'ronde') {
    // table ronde 2 × 2, trois ou quatre tabourets
    if (!ok(poser(L, p, 'table-ronde', c + 1, r + 1, 0, lib))) return annule();
    for (const [x, y] of [[c + 1, r], [c + 3, r + 2], [c + 2, r + 3], [c, r + 1]]) if (R() < 0.85) poser(L, p, 'tabouret', x, y, 0, lib);
  } else if (genre === 'bancs' || genre === 'longue') {
    // longue table, un banc de chaque côté
    const w = genre === 'longue' ? 3 : 2;
    if (!ok(poser(L, p, 'table', c, r + 1, 0, { ...lib, w }))) return annule();
    poser(L, p, 'banc', c, r, 0, { ...lib, w });
    poser(L, p, 'banc', c, r + 2, 180, { ...lib, w });
  } else if (genre === 'vbancs') {
    if (!ok(poser(L, p, 'table', c + 1, r, 90, lib))) return annule();
    poser(L, p, 'banc', c, r, 270, lib);
    poser(L, p, 'banc', c + 2, r, 90, lib);
  } else if (genre === 'vchaises') {
    if (!ok(poser(L, p, 'table', c + 1, r, 90, lib))) return annule();
    for (const [x, y, rot] of [[c, r, 270], [c, r + 1, 270], [c + 2, r, 90], [c + 2, r + 1, 90]]) if (R() < 0.8) poser(L, p, 'chaise', x, y, rot, lib);
  } else {
    // table 2 × 1 et des chaises tournées vers elle
    if (!ok(poser(L, p, 'table', c, r + 1, 0, lib))) return annule();
    for (const [x, y, rot] of [[c, r, 0], [c + 1, r, 0], [c, r + 2, 180], [c + 1, r + 2, 180]]) if (R() < 0.85) poser(L, p, 'chaise', x, y, rot, lib);
  }
  if (!toutAtteignable(L, L.depart)) return annule();
  return true;
}
/**
 * Tablées dans une zone de la pièce : positions tirées au sort, un passage d'une case entre deux tablées, au plus
 * `max` tablées. Une lampe suspendue (lumière du plan) éclaire une tablée sur deux si `ctx` est donné.
 */
function tablees(L, R, p, zx, zy, zw, zh, genres, max = 99, ctx = null) {
  // plusieurs essais (rangées depuis un coin ou positions au hasard) ; le plus garni l'emporte
  const essai = (mode) => {
    const prises = [];
    const cands = [];
    for (let r = zy; r < zy + zh; r++) for (let c = zx; c < zx + zw; c++) cands.push([c, r, mode === 0 ? r * 1000 + c : mode === 1 ? r * 1000 - c : mode === 2 ? (zy + zh - r) * 1000 + c : R()]);
    cands.sort((a, b) => a[2] - b[2]);
    let pose = 0;
    for (const [c, r] of cands) {
      if (pose >= max) break;
      const ordre = genres.map((g) => [g, R()]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
      for (const g of ordre) {
        const [w, h] = EMPRISE_TABLEE[g] || EMPRISE_TABLEE.chaises;
        if (c + w > zx + zw || r + h > zy + zh) continue;
        if (prises.some((q) => c < q[0] + q[2] + 1 && c + w + 1 > q[0] && r < q[1] + q[3] + 1 && r + h + 1 > q[1])) continue;
        if (!tablee(L, p, c, r, g, R)) continue;
        prises.push([c, r, w, h]);
        if (ctx && pose % 2 === 0) lanterne(L, ctx, c + (w - 1) / 2, r + (h - 1) / 2, 10, 10);
        pose++;
        break;
      }
    }
    return pose;
  };
  const etat = () => ({ items: L.items.slice(), occ: L.occ.slice(), plat: L.plat.slice(), lights: L.lights.slice(), uid: L.uid });
  const remet = (e) => { L.items = e.items.slice(); L.occ = e.occ.slice(); L.plat = e.plat.slice(); L.lights = e.lights.slice(); L.uid = e.uid; };
  const avant = etat();
  let mieux = null, n = -1;
  for (const mode of [0, 1, 2, 3, 3]) {
    remet(avant);
    const k = essai(mode);
    if (k > n) { n = k; mieux = etat(); }
  }
  remet(mieux || avant);
  return Math.max(0, n);
}

/**
 * Présentoirs au milieu d'une pièce (tables, tonneaux, mannequins, vitrines, rayonnages) : posés un à un aux places
 * tirées au sort, une case libre autour de chacun (allées). 'vitrine' : une table nommée.
 */
function presentoirs(L, R, p, zx, zy, zw, zh, types, lang) {
  if (zw < 1 || zh < 1) return 0;
  const prises = [];
  const cands = [];
  for (let r = zy; r < zy + zh; r++) for (let c = zx; c < zx + zw; c++) cands.push([c, r, R()]);
  cands.sort((a, b) => a[2] - b[2]);
  let k = 0, pose = 0;
  for (const [c, r] of cands) {
    if (k >= types.length * 2) break;
    const t0 = types[k % types.length];
    const t = t0 === 'vitrine' ? 'table' : t0;
    const d = MOBILIER[t];
    const w = d.w, h = d.h;
    if (c + w > zx + zw || r + h > zy + zh) continue;
    if (prises.some((q) => c < q[0] + q[2] + 1 && c + w + 1 > q[0] && r < q[1] + q[3] + 1 && r + h + 1 > q[1])) continue;
    const it = poser(L, p, t, c, r, 0, t0 === 'vitrine' ? { nom: lang === 'en' ? 'Display case' : 'Vitrine' } : {});
    if (!it) continue;
    prises.push([c, r, w, h]);
    k++; pose++;
  }
  return pose;
}

// ------------------------------------------------------------ passages entre niveaux
/** Escalier (2 × 1, horizontal) ou trappe et échelle posés à la même case sur deux niveaux. */
function passage(L, p, t, c, r, rot, vers, nom) {
  const it = poser(L, p, t, c, r, rot, { id: `vers${vers}`, nom, libre: true, passage: true });
  if (it) { const b = boite(it); for (let y = b.r; y < b.r + b.h; y++) for (let x = b.c; x < b.c + b.w; x++) L.garde[idx(L, x, y)] = 1; }
  return it;
}
/** Garde libre la case au pied d'un passage (côté dc, dr). */
function garderPied(L, c, r) { if (dedans(L, c, r)) L.garde[idx(L, c, r)] = 1; }

// ------------------------------------------------------------ étiquettes des pièces
/**
 * Étiquette du nom d'une pièce dans sa plus grande place libre (rectangle sans meuble, de préférence loin des murs,
 * jamais devant une porte où le battant ouvert passerait sur le texte, sauf s'il n'y a pas d'autre place), taille selon
 * la largeur de la pièce. Unités de carte (cell).
 */
function etiqueter(L, p, cell, txt) {
  const cs = casesDe(L, p);
  if (!cs.length) return;
  const libreCase = (c, r, strict) => dedans(L, c, r) && L.pieceDe[idx(L, c, r)] === p.k && !L.occ[idx(L, c, r)] && L.plat[idx(L, c, r)] !== 2 && !(strict && L.garde[idx(L, c, r)]);
  // plus grand rectangle libre (hauteur 1 ou 2), le plus large d'abord, puis le plus central
  let best = null;
  const cx0 = p.x + p.w / 2, cy0 = p.y + p.h / 2;
  for (const strict of [true, false]) {
    for (const hh of [1, 2]) for (let r = p.y; r + hh <= p.y + p.h; r++) for (let c = p.x; c < p.x + p.w; c++) {
      let w = 0;
      while (c + w < p.x + p.w) { let ok = true; for (let y = r; y < r + hh; y++) if (!libreCase(c + w, y, strict)) ok = false; if (!ok) break; w++; }
      if (!w) continue;
      const mx = c + w / 2, my = r + hh / 2;
      const score = w * 10 + hh * 3 - Math.abs(mx - cx0) * 0.8 - Math.abs(my - cy0) * 0.6;
      if (!best || score > best.score) best = { c, r, w, hh, score };
    }
    if (best && best.w >= Math.min(4, p.w)) break; // place assez large sans porte : on la garde
    if (strict) best = null;
  }
  if (!best) return;
  const lettres = txt.length;
  // taille 1 (petite) dans une place de moins de 5 cases, 2 au-delà ; le texte tient dans la largeur (≈ 0,5 case par lettre en taille 1)
  const size = best.w >= 6 && lettres * 0.48 * 0.85 <= best.w ? 2 : 1;
  L.labels.push({ id: `np${p.k}`, x: Math.round((best.c + best.w / 2) * cell * 10) / 10, y: Math.round((best.r + best.hh / 2) * cell * 10) / 10, text: txt.slice(0, 120), size, k: 'p', lw: best.w, lh: best.hh, ...(p.gm ? { gm: true } : {}) });
}

// ------------------------------------------------------------ dehors (rez-de-chaussée)
/**
 * Rue devant (lignes du bas : pavés), cour ou jardin autour (herbe), chemin de terre battue de la porte de service à la
 * rue ; quelques objets (tonneaux, arbres, puits, foin) le long des bords, jamais sur la rue ni devant une porte.
 */
function dehors(L, R, F, o) {
  const { rue, cour } = o;
  for (let r = 0; r < L.rows; r++) for (let c = 0; c < L.cols; c++) {
    const i = idx(L, c, r);
    if (L.pieceDe[i] >= 0) continue;
    L.cells[i] = '.';
    L.sol[i] = r >= L.rows - rue ? SOL.paves : cour === 'terre' ? SOL.terre : SOL.herbe;
  }
}
/** Chemin de terre battue entre deux cases du dehors (en L, sur l'herbe seulement). */
function chemin(L, c0, r0, c1, r1, large = 1) {
  const pose = (c, r) => { for (let k = 0; k < large; k++) { const cc = c + k; if (dedans(L, cc, r) && L.pieceDe[idx(L, cc, r)] === -1 && L.sol[idx(L, cc, r)] === SOL.herbe) L.sol[idx(L, cc, r)] = SOL.terre; } };
  const dr = Math.sign(r1 - r0) || 1, dc = Math.sign(c1 - c0) || 1;
  for (let r = r0; r !== r1 + dr; r += dr) pose(c0, r);
  for (let c = c0; c !== c1 + dc; c += dc) pose(c, r1);
}

// ------------------------------------------------------------ construction d'un bâtiment
/**
 * Pièces d'un rectangle découpé en bandes : tailles (en cases) d'après des parts, la dernière prend le reste.
 * Renvoie les positions [début, longueur].
 */
function decouper(total, parts, min = 2) {
  const somme = parts.reduce((a, b) => a + b, 0);
  const out = [];
  let at = 0;
  parts.forEach((p, k) => {
    const reste = total - at;
    const n = k === parts.length - 1 ? reste : Math.max(min, Math.min(reste - min * (parts.length - k - 1), Math.round((total * p) / somme)));
    out.push([at, n]); at += n;
  });
  return out;
}
/** Miroir gauche-droite d'une bande de pièces (positions relatives à x). */
const miroirX = (F, x, w, m) => (m ? F.x + F.w - (x - F.x) - w : x);

function cadre(type, variante, taille, opt) {
  if (type === 'chateau') return cadreChateau(variante, taille, opt);
  const [w, h] = emprise(type, variante, taille);
  const ml = taille === 's' ? 2 : 3;
  const mr = ml + (opt.cour && type === 'taverne' ? 5 : opt.cour && type === 'boutique' && variante === 'forge' ? 3 : 0);
  const mt = opt.cour ? (type === 'taverne' ? 4 : 3) : 2;
  const mb = 4;
  return { cols: w + ml + mr, rows: h + mt + mb, F: { x: ml, y: mt, w, h }, rue: 3 };
}

/** Graine du tirage (tous les paramètres qui changent le plan). */
const graineDe = (p) => `batiment|${p.type}|${p.variante}|${p.taille}|${p.options.cave ? 1 : 0}${p.options.etage ? 1 : 0}${p.options.cour ? 1 : 0}|${p.graine}`;
function normaliser(o = {}) {
  const type = TYPES_BATIMENT.includes(o.type) ? o.type : 'taverne';
  const variante = VARIANTES[type].includes(o.variante) ? o.variante : VARIANTES[type][0];
  const taille = TAILLES.includes(o.taille) ? o.taille : 'm';
  const def = optionsParDefaut(type, variante, taille);
  const src = o.options && typeof o.options === 'object' ? o.options : {};
  const options = {};
  for (const k of ['cave', 'etage', 'cour']) options[k] = OPTIONS_TYPE[type].includes(k) ? (typeof src[k] === 'boolean' ? src[k] : !!def[k]) : false;
  const graine = String(o.graine ?? o.seed ?? '').slice(0, 64) || 'grimoire';
  const b = /^[A-Za-z0-9_-]{1,24}$/.test(String(o.b || '')) ? String(o.b) : `b${hashSeed(graine).toString(36)}`.slice(0, 24);
  return { type, variante, taille, options, graine, b, lang: langDe(o.lang) };
}

/**
 * Génère un bâtiment complet (tous ses niveaux). Voir l'en-tête du module.
 */
export function genererBatiment(o = {}) {
  const P = normaliser(o);
  const R = rng(graineDe(P));
  const T = NOMS[P.lang];
  const K = cadre(P.type, P.variante, P.taille, P.options);
  const ctx = { P, R, T, K, F: K.F, cell: CELL_BATIMENT, niveaux: {}, miroir: R() < 0.5 };
  const plan = PLANS[P.type];
  plan(ctx);
  const ns = Object.keys(ctx.niveaux).map(Number).sort((a, b) => a - b);
  const niveaux = ns.map((n) => {
    const L = ctx.niveaux[n];
    return { n, nom: L.nomNiveau || '', depart: { c: L.depart % L.cols, r: Math.floor(L.depart / L.cols) }, model: versModele(ctx, L) };
  });
  const pieces = ns.flatMap((n) => ctx.niveaux[n].pieces.filter((p) => !p.cache).map((p) => ({ n, id: `r${p.k}`, role: p.role, nom: p.nom, x: p.x, y: p.y, w: p.w, h: p.h, gm: p.gm })));
  return { type: P.type, variante: P.variante, taille: P.taille, graine: P.graine, options: P.options, b: P.b, lang: P.lang, cols: K.cols, rows: K.rows, niveaux, entree: ctx.entree, pieces };
}
/** Le modèle d'un seul niveau (gen : paramètres enregistrés dans la carte, `n` : le niveau ; défaut : le rez-de-chaussée). */
export function genererEtage(gen = {}) {
  const res = genererBatiment({ type: gen.bt, variante: gen.va, taille: gen.sz, graine: gen.seed, options: gen.opt, b: gen.b, lang: gen.lang });
  const n = Number.isInteger(gen.n) ? gen.n : 0;
  return (res.niveaux.find((x) => x.n === n) || res.niveaux.find((x) => x.n === 0) || res.niveaux[0]).model;
}
/** Paramètres de génération d'un niveau (map.data.gen). */
export function genDe(res, n) {
  return { type: 'building', seed: res.graine, density: 0.5, cols: res.cols, rows: res.rows, orient: 'flat', v: MAP_V, algo: GEN_ALGO, bt: res.type, va: res.variante, sz: res.taille, opt: { ...res.options }, n, b: res.b, lang: res.lang };
}
/**
 * Relie les passages entre niveaux : un objet `vers<n>` (escalier, échelle, trappe) reçoit `to` = la carte du niveau n.
 * niveaux : [{ n, model }] (modifiés en place) ; ids : { [n]: identifiant de carte }.
 */
export function relierEtages(niveaux, ids) {
  for (const nv of niveaux || []) {
    for (const it of nv.model?.plan?.items || []) {
      const m = /^vers(-?\d+)[a-z]?$/.exec(String(it.id || ''));
      if (m && ids && ids[m[1]]) it.to = ids[m[1]];
    }
  }
  return niveaux;
}

/** Niveau terminé → modèle de travail de carte (comme generate() de mapgen.js). */
function versModele(ctx, L) {
  const { P, cell } = ctx;
  const g = gridInfo({ kind: 'square', cols: L.cols, rows: L.rows, cell });
  const ext = gridExtent(g);
  const rooms = L.pieces.filter((p) => !p.cache).map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h, id: `r${p.k}`, name: p.nom.slice(0, 80) }));
  const res = { cols: L.cols, rows: L.rows, graine: P.graine, type: P.type, variante: P.variante, taille: P.taille, options: P.options, b: P.b, lang: P.lang };
  return {
    ...g, pal: null,
    cells: L.cells.join(''), feat: '', rev: 'h'.repeat(g.n), fogOn: true,
    labels: L.labels.map((l) => ({ ...l, id: `${l.id}n${L.n < 0 ? 'm' + -L.n : L.n}` })), symbols: [], rooms, notes: {},
    width: Math.round(ext.w), height: Math.round(ext.h),
    gen: genDe(res, L.n),
    plan: { eh: L.eh.join(''), ev: L.ev.join(''), sol: L.sol.join(''), items: L.items, lights: L.lights, etage: { b: P.b, n: L.n, ...(L.nomNiveau ? { nom: L.nomNiveau } : {}), bat: P.type, ...(L.enc ? { enc: L.enc } : {}) } },
  };
}

// ------------------------------------------------------------ outils communs aux plans
/** Lanterne murale (lumière du plan) au centre d'une case, un peu vers un côté. */
function lanterne(L, ctx, c, r, vive = 15, faible = 15) {
  const s = ctx.cell;
  L.lights.push({ id: `l${L.lights.length}`, x: Math.round((c + 0.5) * s * 10) / 10, y: Math.round((r + 0.5) * s * 10) / 10, bright: vive, dim: faible });
}
/** Départ du parcours des passages d'un niveau (case de la rue, palier ou pied de l'échelle). */
function depart(L, c, r) { L.depart = idx(L, c, r); }
/** Objets semés le long des murs d'une pièce (dans l'ordre de la liste ; un objet qui ne trouve pas de place est oublié). */
function garnir(L, R, p, liste, cotes = 'nesw') {
  for (const t of liste) {
    const d = MOBILIER[t];
    const ordre = cotes.split('').sort(() => R() - 0.5);
    for (const s of ordre) {
      const len = longueur(p, s);
      const pl = s === 'n' || s === 's' ? d.w : d.w; // le dos du meuble au mur : sa largeur court le long du mur
      const pos = ordreBord(len, pl, R() < 0.5);
      // un peu de hasard dans l'ordre (pas toujours le coin)
      if (pos.length > 2) { const k = Math.floor(R() * pos.length); pos.unshift(...pos.splice(k, 1)); }
      if (leLong(L, p, t, s, pos)) break;
    }
  }
}
// ------------------------------------------------------------ TAVERNE ET AUBERGE
function planTaverne(ctx) {
  const { P, R, T, K, F } = ctx;
  const L0 = niveau(K.cols, K.rows, 0, '.');
  ctx.niveaux[0] = L0;
  const m = ctx.miroir;
  const d = P.taille === 's' ? 3 : 4;
  // fond : cuisine, réserve (+ bureau en grand)
  const fond = P.taille === 'l' ? [['cuisine', 0.42], ['reserve', 0.28], ['bureau', 0.3]] : [['cuisine', 0.56], ['reserve', 0.44]];
  const bandes = decouper(F.w, fond.map((x) => x[1]), 3);
  const P0 = {};
  fond.forEach(([role], k) => {
    const [at, len] = bandes[k];
    const x = miroirX(F, F.x + at, len, m);
    P0[role] = piece(L0, role, x, F.y, len, d, role === 'cuisine' ? (R() < 0.5 ? SOL.carrelage : SOL.pierre) : role === 'reserve' ? SOL.pierre : SOL.parquet, { nom: T[role] });
  });
  // salle commune (et arrière-salle de jeu en grand, côté de la réserve)
  const salonW = P.taille === 'l' ? 5 : 0;
  const salle = piece(L0, 'salle', F.x, F.y + d, F.w, F.h - d, R() < 0.7 ? SOL.parquet : SOL.pierre, { nom: T.salle });
  let salon = null;
  if (salonW) salon = piece(L0, 'salon', m ? F.x : F.x + F.w - salonW, F.y + d, salonW, F.h - d - 3, SOL.parquet, { nom: T.salon });
  // cour et écurie (à droite du bâtiment)
  let ecurie = null;
  if (P.options.cour) {
    const ew = 4, eh = Math.min(6, F.h - 2);
    ecurie = piece(L0, 'ecurie', F.x + F.w + 1, F.y - 3, ew, eh, SOL.paille, { nom: T.ecurie });
  }
  murer(L0);
  dehors(L0, R, F, { rue: K.rue, cour: P.options.cour ? 'terre' : 'herbe' });
  // entrée sur la rue (façade sud de la salle), départ des passages devant elle
  const porteE = porte(L0, R, salle, null, 'd', (x) => (x.r2 > x.r ? 0 : 100) + Math.abs(x.c - (F.x + F.w / 2 + (m ? 1 : -1))) * 1.1);
  ctx.entree = { c: porteE.c2, r: porteE.r2 + 1 };
  depart(L0, porteE.c2, porteE.r2);
  // cuisine ↔ salle, réserve ↔ cuisine, bureau ↔ salle (verrouillé), arrière-salle ↔ salle
  const cuisineSalle = porte(L0, R, P0.cuisine, salle, 'd', (x) => Math.abs(x.c - (P0.cuisine.x + (m ? 0 : P0.cuisine.w - 1))) * 1);
  porte(L0, R, P0.reserve, P0.cuisine, 'd', 'milieu') || porte(L0, R, P0.reserve, salle, 'd');
  if (P0.bureau) { const cb = R() < 0.6 ? 'l' : 'd'; porte(L0, R, P0.bureau, salle, cb, 'milieu') || (salon && porte(L0, R, P0.bureau, salon, cb, 'milieu')) || porte(L0, R, P0.bureau, P0.reserve, cb, 'milieu'); }
  if (salon) porte(L0, R, salon, salle, 'd', 'milieu');
  // porte de service : cuisine → cour (façade nord)
  const service = porte(L0, R, P0.cuisine, null, 'd', (x) => (x.r2 < x.r ? 0 : 50) + Math.abs(x.c - (P0.cuisine.x + P0.cuisine.w / 2)));
  if (ecurie) {
    // écurie : grande porte double ouverte sur la cour
    const a = porte(L0, R, ecurie, null, 'o', (x) => (x.c2 < x.c ? 0 : 60) + Math.abs(x.r - (ecurie.y + ecurie.h / 2)));
    if (a) { const b = murCommun(L0, ecurie, null).find((x) => x.c2 === a.c2 && x.r2 === a.r2 + 1 && lireArete(L0, x.e) === 'w'); if (b) { ecrireArete(L0, b.e, 'o'); garderAutour(L0, b.c, b.r, b.c2, b.r2); } }
  }
  // chemins : de la porte de service à la rue, de l'écurie à la cour
  if (service) chemin(L0, service.c2, service.r2, m ? F.x - 2 : F.x + F.w + (P.options.cour ? 0 : 1), K.rows - K.rue, 1);
  if (service) chemin(L0, m ? F.x - 2 : F.x + F.w + (P.options.cour ? 0 : 1), service.r2, m ? F.x - 2 : F.x + F.w + (P.options.cour ? 0 : 1), K.rows - K.rue - 1, 1);
  // escalier vers l'étage (auberge) : rangée du haut de la salle, au bout opposé à la cuisine
  const S = { haut: null, bas: null };
  if (P.options.etage) {
    const cs = m ? salle.x + 1 : salle.x + salle.w - 3 - (salon && !m ? salonW : 0);
    S.haut = passage(L0, salle, 'escalier', cs, salle.y, 90, 1, T.etage);
    if (S.haut) garderPied(L0, m ? cs + 2 : cs - 1, salle.y);
  }
  // comptoir : parallèle au mur du fond, une rangée derrière lui pour le tavernier, devant la porte de la cuisine
  const lc = Math.max(3, Math.min(5, Math.round(salle.w * 0.3)));
  let cc = cuisineSalle ? cuisineSalle.c2 + (m ? 1 : -lc) : salle.x + 2;
  cc = Math.max(salle.x + 1, Math.min(salle.x + salle.w - lc - 1, cc));
  const comptoir = poser(L0, salle, 'comptoir', cc, salle.y + 1, 180, { w: lc, nom: T.salle === 'Salle commune' ? 'Comptoir' : 'Bar' }) || poser(L0, salle, 'comptoir', cc + (m ? 1 : -1), salle.y + 1, 180, { w: lc });
  // derrière le comptoir : tonneaux contre le mur
  if (comptoir) for (let k = 0; k < lc; k++) { const x = comptoir.c + k; if (!L0.garde[idx(L0, x, salle.y)] && R() < 0.55) poser(L0, salle, 'tonneau', x, salle.y, 0); }
  // cheminée au milieu du mur latéral opposé au comptoir, fauteuils et tapis devant
  const coteFeu = m ? 'e' : 'w';
  const pf = salle.y + Math.floor((salle.h - 2) / 2) + (salle.h > 6 ? 1 : 0);
  const salleFeu = salon && ((coteFeu === 'e' && !m) || (coteFeu === 'w' && m)) ? null : salle;
  const feu = salleFeu && (contreMur(L0, salle, 'cheminee', coteFeu, pf - salle.y) || contreMur(L0, salle, 'cheminee', coteFeu, pf - salle.y - 1));
  if (feu) {
    const fx = coteFeu === 'w' ? feu.c + 1 : feu.c - 2;
    poser(L0, salle, 'tapis', fx, feu.r - (salle.h > 6 ? 1 : 0), 0, { w: 2, h: salle.h > 6 ? 4 : 2, surGarde: true });
    poser(L0, salle, 'fauteuil', coteFeu === 'w' ? feu.c + 2 : feu.c - 3, feu.r, coteFeu === 'w' ? 90 : 270);
    poser(L0, salle, 'fauteuil', coteFeu === 'w' ? feu.c + 2 : feu.c - 3, feu.r + 1, coteFeu === 'w' ? 90 : 270);
  }
  // estrade (une fois sur deux, en moyenne et grande) dans un coin du fond, côté rue
  if (P.taille !== 's' && R() < 0.55) {
    const ex = m ? salle.x + salle.w - 4 : salle.x + 1;
    const est = poser(L0, salle, 'tapis', ex, salle.y + salle.h - 3, 0, { w: 3, h: 2, nom: T.estrade });
    if (est) poser(L0, salle, R() < 0.5 ? 'tabouret' : 'chaise', ex + 1, salle.y + salle.h - 3, 180);
  }
  // tabourets devant le comptoir (une case sur deux)
  if (comptoir) for (let k = 0; k < lc; k += 2) poser(L0, salle, 'tabouret', comptoir.c + k + (lc % 2 ? 0 : 0.5 > R() ? 1 : 0), comptoir.r + 1, 0);
  // tablées dans le reste de la salle, lampes suspendues au-dessus d'une sur deux
  const zx = salle.x + (coteFeu === 'w' && feu ? 4 : 0), zw = salle.w - (feu ? 4 : 0);
  tablees(L0, R, salle, zx, salle.y + 3, zw, salle.h - 3, ['ronde', 'chaises', 'bancs', 'longue', 'vbancs', 'vchaises'], 8, ctx);
  // chandeliers sur pied dans deux coins libres
  for (const [x, y] of [[salle.x, salle.y + salle.h - 1], [salle.x + salle.w - 1, salle.y + salle.h - 1]]) poser(L0, salle, 'chandelier', x, y);
  // cuisine : four, chaudron, table de travail, tonneau, étagère
  const cu = P0.cuisine;
  garnir(L0, R, cu, ['four', 'four', 'etagere', 'tonneau', 'caisse'], 'nwe');
  poser(L0, cu, 'table', cu.x + Math.floor((cu.w - 2) / 2), cu.y + Math.floor(cu.h / 2), 0, { nom: R() < 0.5 ? undefined : undefined });
  garnir(L0, R, cu, ['chaudron'], 'nesw');
  // réserve : tonneaux, caisses, sacs, étagères ; trappe de la cave
  const re = P0.reserve;
  if (P.options.cave) {
    const tc = m ? re.x + re.w - 1 : re.x;
    ctx.trappe = passage(L0, re, 'trappe', tc, re.y + re.h - 1, 0, -1, T.caveN) || passage(L0, re, 'trappe', tc, re.y, 0, -1, T.caveN);
  }
  garnir(L0, R, re, ['etagere', 'tonneau', 'tonneau', 'caisse', 'caisse', 'sac', 'sac', 'tonneau'], 'nesw');
  if (P0.bureau) { const bu = P0.bureau; garnir(L0, R, bu, ['bureau', 'coffre', 'etagere', 'chandelier', 'fauteuil'], 'nesw'); }
  if (salon) { tablee(L0, salon, salon.x + Math.max(0, Math.floor((salon.w - 4) / 2)), salon.y + Math.max(0, Math.floor((salon.h - 4) / 2)), 'ronde', R); garnir(L0, R, salon, ['chandelier', 'etagere', 'coffre'], 'nesw'); }
  if (ecurie) {
    garnir(L0, R, ecurie, ['botte-de-foin', 'botte-de-foin', 'tonneau', 'botte-de-foin', 'sac'], 'nesw');
    lanterne(L0, ctx, ecurie.x + 1, ecurie.y + 1, 10, 10);
  }
  // dehors : enseigne et lanternes de la porte, tonneaux le long du mur, arbres, puits dans la cour
  poser(L0, null, 'banniere', porteE.c2 + (m ? -2 : 2), porteE.r2, 0, { nom: T.salle === 'Salle commune' ? 'Enseigne' : 'Sign' });
  lanterne(L0, ctx, porteE.c2 + (m ? 1 : -1), porteE.r2, 15, 15);
  poser(L0, null, 'tonneau', m ? F.x + F.w : F.x - 1, F.y + F.h - 1);
  if (P.options.cour) poser(L0, null, 'puits', F.x + F.w + 1 + Math.floor(R() * 3), F.y + 4 + Math.floor(R() * 2));
  arbres(L0, R, 3 + Math.floor(R() * 3));
  // fenêtres sur les façades (la salle et l'arrière-salle d'abord)
  fenetres(L0, salle, 3, 'sew');
  if (salon) fenetres(L0, salon, 3, 'sew');
  fenetres(L0, P0.cuisine, 3, 'nwe');
  if (P0.bureau) fenetres(L0, P0.bureau, 3, 'n');
  if (ecurie) fenetres(L0, ecurie, 3, 'ne');
  for (const p of L0.pieces) etiqueter(L0, p, ctx.cell, p.nom);
  // étage (auberge) et cave
  if (P.options.etage) etageAuberge(ctx, salle, S.haut);
  if (P.options.cave) caveTaverne(ctx, ctx.trappe);
}
/** Arbres et buissons dans l'herbe, loin de la rue et des portes. */
function arbres(L, R, n) {
  let pose = 0;
  for (let k = 0; k < 60 && pose < n; k++) {
    const c = Math.floor(R() * L.cols), r = Math.floor(R() * (L.rows - 4));
    const i = idx(L, c, r);
    if (L.pieceDe[i] !== -1 || (L.sol[i] !== SOL.herbe && !(L.sol[i] === SOL.terre && R() < 0.5))) continue;
    // pas contre un mur (une case d'herbe libre tout autour)
    let ok = true;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) { const cc = c + dc, rr = r + dr; if (dedans(L, cc, rr) && (L.pieceDe[idx(L, cc, rr)] !== -1 || L.garde[idx(L, cc, rr)] || L.occ[idx(L, cc, rr)])) ok = false; }
    if (!ok) continue;
    if (poser(L, null, R() < 0.75 ? 'arbre' : 'plante', c, r)) pose++;
  }
}

/** Étage d'une auberge : couloir de deux cases au niveau de l'escalier, chambres de part et d'autre. */
function etageAuberge(ctx, salle, esc) {
  const { P, R, T, K, F } = ctx;
  const L = niveau(K.cols, K.rows, 1, '#');
  L.nomNiveau = T.chambresN;
  ctx.niveaux[1] = L;
  const rs = salle.y; // rangée de l'escalier
  const couloir = piece(L, 'couloir', F.x, rs, F.w, 2, SOL.parquet, { nom: T.couloir });
  const nord = { y: F.y, h: rs - F.y }, sud = { y: rs + 2, h: F.y + F.h - rs - 2 };
  const chambres = [];
  for (const z of [nord, sud]) {
    if (z.h < 2) continue;
    const n = Math.max(2, Math.round(F.w / (z.h >= 4 ? 4 : 3.4)));
    const parts = Array.from({ length: n }, () => 0.8 + R() * 0.4);
    decouper(F.w, parts, 3).forEach(([at, len]) => chambres.push(piece(L, 'chambre', F.x + at, z.y, len, z.h, SOL.parquet, { nom: T.chambre })));
  }
  murer(L);
  const cs = esc ? esc.c : F.x + 1;
  if (esc) { passage(L, couloir, 'escalier', esc.c, esc.r, esc.rot || 0, 0, T.salle); depart(L, esc.c + (esc.c > F.x + F.w / 2 ? -1 : 2), rs + 1); } else depart(L, F.x + 1, rs + 1);
  // numéros des chambres, une suite (la plus grande) et la chambre du patron (verrouillée), un dortoir en grande taille
  const tri = chambres.slice().sort((a, b) => b.w * b.h - a.w * a.h);
  const suite = tri[0], patron = tri[tri.length - 1] !== suite ? tri.find((x) => x !== suite && Math.abs(x.x - cs) > 3) || tri[1] : null;
  const dortoir = P.taille === 'l' ? tri.find((x) => x !== suite && x !== patron && x.w >= 4) : null;
  let num = 1;
  for (const ch of chambres) {
    if (ch === suite) ch.nom = T.suite; else if (ch === patron) ch.nom = T.tenancier; else if (ch === dortoir) ch.nom = T.dortoir; else ch.nom = `${T.chambre} ${num++}`;
    porte(L, R, ch, couloir, ch === patron ? 'l' : 'd', (x) => Math.abs(x.c - (ch.x + (ch.y < rs ? ch.w - 1 : 0))) + (Math.abs(x.c - cs) < 2 ? 20 : 0));
  }
  for (const ch of chambres) {
    const cote = ch.y < rs ? 'n' : 's';
    if (ch === dortoir) { garnir(L, R, ch, ['lits-superposes', 'lits-superposes', 'lits-superposes', 'coffre', 'coffre'], cote + 'ew'); continue; }
    const lit = leLong(L, ch, 'lit', cote, ordreBord(ch.w, 1, R() < 0.5)) || leLong(L, ch, 'lit', cote === 'n' ? 'e' : 'w', ordreBord(ch.h, 1));
    if (lit && ch.h >= 3) { const pied = cote === 'n' ? lit.r + 2 : lit.r - 1; poser(L, ch, 'coffre', lit.c, pied, cote === 'n' ? 180 : 0); }
    if (ch === suite) garnir(L, R, ch, ['lit', 'armoire', 'fauteuil', 'tapis', 'chandelier'], 'nesw');
    garnir(L, R, ch, ch === patron ? ['bureau', 'coffre', 'armoire', 'chandelier'] : ['chaise', 'table', 'chandelier'], 'nesw');
  }
  for (const ch of chambres) fenetres(L, ch, 3, ch.y < rs ? 'new' : 'sew');
  fenetres(L, couloir, 99, 'ew');
  lanterne(L, ctx, F.x + Math.floor(F.w / 3), rs, 10, 10);
  lanterne(L, ctx, F.x + Math.floor((2 * F.w) / 3), rs + 1, 10, 10);
  for (const p of L.pieces) etiqueter(L, p, ctx.cell, p.nom);
}

/** Cave d'une taverne : grande cave aux tonneaux, cave à vin, parfois une cache derrière une porte secrète. */
function caveTaverne(ctx, trappe) {
  const { P, R, T, K, F } = ctx;
  const L = niveau(K.cols, K.rows, -1, '#');
  L.nomNiveau = T.caveN;
  ctx.niveaux[-1] = L;
  const ca = trappe ? trappe.c : F.x + 1;
  const droite = ca < F.x + F.w / 2; // les petites pièces du côté opposé à l'échelle
  const wv = Math.max(3, Math.round(F.w * 0.28));
  const xv = droite ? F.x + F.w - wv : F.x;
  const grande = piece(L, 'cave', droite ? F.x : F.x + wv, F.y, F.w - wv, F.h, R() < 0.5 ? SOL.pierre : SOL.terre, { nom: T.cave });
  const hv = Math.max(3, Math.round(F.h * (P.taille === 's' ? 1 : 0.55)));
  const vin = piece(L, 'caveVin', xv, F.y, wv, hv, SOL.pierre, { nom: T.caveVin });
  const cache = F.h - hv >= 3 ? piece(L, 'cache', xv, F.y + hv, wv, F.h - hv, SOL.terre, { nom: T.cache, gm: true }) : null;
  murer(L);
  const ech = trappe ? passage(L, grande, 'echelle', trappe.c, trappe.r, 0, 0, T.reserve) : null;
  depart(L, ech ? ech.c + (droite ? 1 : -1) : grande.x + 1, ech ? ech.r : grande.y + 1);
  if (ech) garderPied(L, ech.c + (droite ? 1 : -1), ech.r);
  porte(L, R, vin, grande, R() < 0.4 ? 'l' : 'd', 'milieu');
  if (cache) porte(L, R, cache, grande, 's', 'milieu') || porte(L, R, cache, vin, 's', 'milieu');
  // tonneaux en rangées contre les murs, puis une rangée au milieu (allées gardées)
  garnir(L, R, grande, ['tonneau', 'tonneau', 'tonneau', 'tonneau', 'caisse', 'tonneau', 'caisse', 'sac', 'tonneau', 'tonneau', 'etagere'], 'nesw');
  // rangées de tonneaux couchés au milieu (casiers), une allée entre deux rangées
  for (let r = grande.y + 2; r < grande.y + grande.h - 2; r += 3) {
    const lg = Math.max(2, Math.min(5, grande.w - 5));
    const c0 = grande.x + 2 + Math.floor(R() * Math.max(1, grande.w - 4 - lg));
    for (let c = c0; c < c0 + lg; c++) if (R() < 0.85) poser(L, grande, R() < 0.8 ? 'tonneau' : 'caisse', c, r);
  }
  garnir(L, R, vin, ['etagere', 'etagere', 'etagere', 'tonneau', 'etagere'], 'nesw');
  if (cache) garnir(L, R, cache, ['coffre', 'caisse', 'caisse', 'sac'], 'nesw');
  poser(L, grande, 'chandelier', grande.x + Math.floor(grande.w / 2), grande.y + 1, 0, { off: true });
  for (const p of L.pieces) etiqueter(L, p, ctx.cell, p.nom);
}

// ------------------------------------------------------------ BOUTIQUE
const ATELIER = {
  general: { milieu: ['tonneau', 'caisse', 'sac', 'table', 'tonneau'], nom: 'arriere', sol: SOL.pierre, objets: ['caisse', 'caisse', 'tonneau', 'sac', 'sac', 'etagere', 'caisse', 'tonneau', 'coffre'], boutique: ['etagere', 'tonneau', 'caisse', 'sac', 'tonneau'] },
  forge: { milieu: ['mannequin', 'table', 'mannequin'], nom: 'forge', sol: SOL.terre, objets: ['forge', 'enclume', 'tonneau', 'etagere', 'table', 'caisse', 'chaudron'], boutique: ['etagere', 'mannequin', 'caisse'] },
  apothicaire: { milieu: ['table', 'plante', 'table', 'plante'], nom: 'labo', sol: SOL.carrelage, objets: ['chaudron', 'etagere', 'table', 'four', 'etagere', 'bureau', 'plante'], boutique: ['etagere', 'etagere', 'plante', 'tonneau'] },
  curiosites: { milieu: ['vitrine', 'statue', 'vitrine', 'cage'], nom: 'cabinet', sol: SOL.parquet, objets: ['bibliotheque', 'bureau', 'coffre', 'statue', 'chandelier', 'miroir'], boutique: ['etagere', 'statue', 'cage', 'miroir', 'coffre'] },
  armurier: { milieu: ['mannequin', 'mannequin', 'table', 'mannequin'], nom: 'atelier', sol: SOL.pierre, objets: ['enclume', 'table', 'etagere', 'mannequin', 'tonneau', 'caisse'], boutique: ['mannequin', 'mannequin', 'etagere', 'banniere', 'mannequin'] },
  libraire: { milieu: ['bibliotheque', 'bibliotheque', 'pupitre'], nom: 'scriptorium', sol: SOL.parquet, objets: ['bureau', 'bibliotheque', 'pupitre', 'chandelier', 'coffre', 'bureau'], boutique: ['bibliotheque', 'bibliotheque', 'pupitre', 'etagere'] },
};
function planBoutique(ctx) {
  const { P, R, T, K, F } = ctx;
  const L0 = niveau(K.cols, K.rows, 0, '.');
  ctx.niveaux[0] = L0;
  const m = ctx.miroir;
  const A = ATELIER[P.variante] || ATELIER.general;
  const forge = P.variante === 'forge';
  const d = forge ? Math.max(3, Math.floor(F.h / 2)) : Math.max(2, Math.min(3, F.h - 4));
  const wr = P.taille === 's' ? 0 : 3;
  const at = piece(L0, 'atelier', miroirX(F, F.x, F.w - wr, m), F.y, F.w - wr, d, A.sol, { nom: T[A.nom] });
  const re = wr ? piece(L0, 'reserve', miroirX(F, F.x + F.w - wr, wr, m), F.y, wr, d, SOL.pierre, { nom: T.reserve }) : null;
  const bo = piece(L0, 'boutique', F.x, F.y + d, F.w, F.h - d, P.variante === 'forge' ? SOL.pierre : SOL.parquet, { nom: T.boutique });
  murer(L0);
  dehors(L0, R, F, { rue: K.rue, cour: P.options.cour ? 'terre' : 'herbe' });
  const porteE = porte(L0, R, bo, null, 'd', (x) => (x.r2 > x.r ? 0 : 100) + Math.abs(x.c - (F.x + (F.w - 1) / 2)));
  ctx.entree = { c: porteE.c2, r: porteE.r2 + 1 };
  depart(L0, porteE.c2, porteE.r2);
  // porte de l'arrière-boutique : au bout du comptoir (côté du passage)
  const finC = m ? bo.x + 1 : bo.x + bo.w - 2;
  porte(L0, R, at, bo, 'd', (x) => Math.abs(x.c - finC));
  if (re) porte(L0, R, re, at, P.variante === 'curiosites' || P.variante === 'armurier' ? 'l' : 'd', 'milieu');
  const service = porte(L0, R, at, null, 'd', (x) => (x.r2 < x.r ? 0 : 50) + Math.abs(x.c - (at.x + at.w / 2)));
  if (forge && service) { const b2 = murCommun(L0, at, null).find((x) => x.r2 === service.r2 && Math.abs(x.c - service.c) === 1 && lireArete(L0, x.e) === 'w'); if (b2) { ecrireArete(L0, service.e, 'o'); ecrireArete(L0, b2.e, 'o'); garderAutour(L0, b2.c, b2.r, b2.c2, b2.r2); } }
  if (service) chemin(L0, service.c2, service.r2, m ? F.x + F.w + 1 : F.x - 2, K.rows - K.rue, 1);
  if (service) chemin(L0, m ? F.x + F.w + 1 : F.x - 2, service.r2, m ? F.x + F.w + 1 : F.x - 2, K.rows - K.rue - 1, 1);
  // escalier du logement : dans la réserve (ou l'arrière-boutique)
  let esc = null;
  const lieuEsc = re || at;
  if (P.options.etage) {
    for (const [c, r, rot] of [[lieuEsc.x, lieuEsc.y, 0], [lieuEsc.x + lieuEsc.w - 1, lieuEsc.y, 0], [lieuEsc.x, lieuEsc.y, 90]]) { esc = passage(L0, lieuEsc, 'escalier', c, r, rot, 1, T.logementN); if (esc) break; }
    if (esc) { const b = boite(esc); garderPied(L0, b.c, b.r + b.h); }
  }
  let trappe = null;
  if (P.options.cave) for (const p of [at, re].filter(Boolean)) { trappe = passage(L0, p, 'trappe', m ? p.x : p.x + p.w - 1, p.y + p.h - 1, 0, -1, T.caveN) || passage(L0, p, 'trappe', p.x + 1, p.y + p.h - 1, 0, -1, T.caveN); if (trappe) break; }
  // comptoir : une rangée devant le mur du fond (place du marchand), ouvert au bout de la porte de l'arrière-boutique
  const lc = Math.max(2, bo.w - 3);
  const cx = m ? bo.x + 2 : bo.x + 1;
  poser(L0, bo, 'comptoir', cx, bo.y + 1, 180, { w: lc }) || poser(L0, bo, 'comptoir', cx, bo.y + 1, 180, { w: lc - 1 });
  // derrière le comptoir : étagères contre le mur du fond
  for (let c = bo.x; c < bo.x + bo.w - 1; c += 2) poser(L0, bo, A.boutique.includes('bibliotheque') ? 'bibliotheque' : 'etagere', c, bo.y, 0);
  garnir(L0, R, bo, A.boutique, 'ew');
  // présentoirs au milieu de la boutique (allées d'une case), selon le commerce
  presentoirs(L0, R, bo, bo.x + 1, bo.y + 3, bo.w - 2, bo.h - 4, A.milieu || ['table'], P.lang);
  garnir(L0, R, at, A.objets, 'nesw');
  if (re) garnir(L0, R, re, ['caisse', 'tonneau', 'sac', 'etagere', 'caisse'], 'nesw');
  if (P.variante === 'curiosites' && at.w >= 5 && at.h >= 3) poser(L0, at, 'cercle-rituel', at.x + Math.floor((at.w - 3) / 2), at.y + Math.max(0, at.h - 3), 0, { surGarde: false });
  poser(L0, bo, 'chandelier', m ? bo.x + bo.w - 1 : bo.x, bo.y + bo.h - 1);
  // dehors : étal devant la boutique (marchand général, apothicaire), enseigne, lanterne, arbres
  if (P.variante === 'general' || P.variante === 'apothicaire') poser(L0, null, 'etal', porteE.c2 + (m ? -3 : 2), porteE.r2 + 1, 0);
  poser(L0, null, 'banniere', porteE.c2 + (m ? 1 : -1), porteE.r2, 0, { nom: P.lang === 'en' ? 'Sign' : 'Enseigne' });
  lanterne(L0, ctx, porteE.c2 + (m ? -1 : 1), porteE.r2, 15, 15);
  if (forge) { poser(L0, null, 'tonneau', service ? service.c2 + 2 : F.x - 1, F.y - 1); poser(L0, null, 'caisse', service ? service.c2 - 2 : F.x - 1, F.y - 1); }
  arbres(L0, R, 2 + Math.floor(R() * 2));
  fenetres(L0, bo, 2, 'sew');
  fenetres(L0, at, 3, 'new');
  for (const p of L0.pieces) etiqueter(L0, p, ctx.cell, p.nom);
  if (P.options.etage) logement(ctx, esc, T.logementN);
  if (P.options.cave) caveSimple(ctx, trappe, T.caveN);
}

/** Logement à l'étage (boutique, maison modeste) : pièce à vivre où arrive l'escalier, une ou deux chambres. */
function logement(ctx, esc, nomNiveau) {
  const { R, T, K, F } = ctx;
  const L = niveau(K.cols, K.rows, 1, '#');
  L.nomNiveau = nomNiveau;
  ctx.niveaux[1] = L;
  const ec = esc ? esc.c : F.x;
  const gauche = ec < F.x + F.w / 2;
  const wv = Math.max(4, Math.round(F.w * 0.55));
  const vivre = piece(L, 'vivre', gauche ? F.x : F.x + F.w - wv, F.y, wv, F.h, SOL.parquet, { nom: T.vivre });
  const xr = gauche ? F.x + wv : F.x;
  const wr = F.w - wv;
  const chambres = [];
  if (F.h >= 7 && wr >= 3) { const h1 = Math.floor(F.h / 2); chambres.push(piece(L, 'chambre', xr, F.y, wr, h1, SOL.parquet, { nom: `${T.chambre} 1` }), piece(L, 'chambre', xr, F.y + h1, wr, F.h - h1, SOL.parquet, { nom: `${T.chambre} 2` })); } else if (wr >= 3) chambres.push(piece(L, 'chambre', xr, F.y, wr, F.h, SOL.parquet, { nom: T.chambre }));
  murer(L);
  if (esc) { const b = boite(esc); passage(L, vivre, 'escalier', esc.c, esc.r, esc.rot || 0, 0, T.boutique); depart(L, b.c, b.r + b.h); garderPied(L, b.c, b.r + b.h); } else depart(L, vivre.x + 1, vivre.y + 1);
  for (const ch of chambres) porte(L, R, ch, vivre, 'd', 'milieu');
  contreMur(L, vivre, 'cheminee', gauche ? 'w' : 'e', Math.max(0, Math.floor(vivre.h / 2) - 1)) || garnir(L, R, vivre, ['cheminee'], 'nsew');
  poser(L, vivre, 'table', vivre.x + Math.floor((vivre.w - 2) / 2), vivre.y + Math.floor(vivre.h / 2), 0) && (poser(L, vivre, 'chaise', vivre.x + Math.floor((vivre.w - 2) / 2), vivre.y + Math.floor(vivre.h / 2) - 1, 0), poser(L, vivre, 'chaise', vivre.x + Math.floor((vivre.w - 2) / 2) + 1, vivre.y + Math.floor(vivre.h / 2) + 1, 180));
  garnir(L, R, vivre, ['etagere', 'tonneau', 'coffre', 'chandelier'], 'nesw');
  for (const ch of chambres) garnir(L, R, ch, ['lit', 'coffre', 'armoire', 'chandelier'], 'nesw');
  fenetres(L, vivre, 3, 'nsew');
  for (const ch of chambres) fenetres(L, ch, 3, 'nsew');
  for (const p of L.pieces) etiqueter(L, p, ctx.cell, p.nom);
}
/** Cave simple (boutique, maison) : une cave et un cellier, sous l'emprise. */
function caveSimple(ctx, trappe, nomNiveau, o = {}) {
  const { R, T, K, F } = ctx;
  const L = niveau(K.cols, K.rows, -1, '#');
  L.nomNiveau = nomNiveau;
  ctx.niveaux[-1] = L;
  const w = Math.max(4, Math.min(F.w, Math.round(F.w * 0.8)));
  const tc = trappe ? trappe.c : F.x;
  const x = Math.max(F.x, Math.min(F.x + F.w - w, tc - Math.floor(w / 2)));
  const h = Math.max(3, Math.min(F.h, Math.round(F.h * 0.75)));
  const y = Math.max(F.y, Math.min(F.y + F.h - h, (trappe ? trappe.r : F.y) - Math.floor(h / 2)));
  const cave = piece(L, 'cave', x, y, w, h, SOL.terre, { nom: T.cave });
  murer(L);
  const ech = trappe ? passage(L, cave, 'echelle', trappe.c, trappe.r, 0, 0, o.retour || T.reserve) : null;
  depart(L, ech ? (ech.c > cave.x ? ech.c - 1 : ech.c + 1) : cave.x + 1, ech ? ech.r : cave.y + 1);
  if (ech) garderPied(L, ech.c > cave.x ? ech.c - 1 : ech.c + 1, ech.r);
  garnir(L, R, cave, ['tonneau', 'caisse', 'etagere', 'sac', 'tonneau', 'caisse', 'coffre'], 'nesw');
  for (const p of L.pieces) etiqueter(L, p, ctx.cell, p.nom);
}

// ------------------------------------------------------------ MAISON
function planMaison(ctx) {
  const { P, R, T, K, F } = ctx;
  const L0 = niveau(K.cols, K.rows, 0, '.');
  ctx.niveaux[0] = L0;
  const m = ctx.miroir;
  const aisee = P.variante === 'aisee';
  let entreeP, cuisine = null, esc = null, trappe = null;
  const pieces = {};
  if (!aisee) {
    const wc = Math.max(3, Math.round(F.w * 0.6));
    pieces.commune = piece(L0, 'commune', miroirX(F, F.x, wc, m), F.y, wc, F.h, R() < 0.5 ? SOL.parquet : SOL.pierre, { nom: T.commune });
    const wr = F.w - wc;
    if (F.h >= 6 && wr >= 3 && P.taille !== 's') {
      const hc = F.h - 2;
      pieces.chambre = piece(L0, 'chambre', miroirX(F, F.x + wc, wr, m), F.y, wr, hc, SOL.parquet, { nom: T.chambre });
      pieces.cellier = piece(L0, 'cellier', miroirX(F, F.x + wc, wr, m), F.y + hc, wr, 2, SOL.pierre, { nom: T.cellier });
    } else pieces.chambre = piece(L0, 'chambre', miroirX(F, F.x + wc, wr, m), F.y, wr, F.h, SOL.parquet, { nom: T.chambre });
    entreeP = pieces.commune;
    cuisine = pieces.commune;
  } else {
    // vestibule au centre de la façade (escalier), salon et salle à manger devant, cuisine et bureau au fond
    const dv = Math.max(3, Math.floor(F.h * 0.45));
    const wv = 3;
    const xv = F.x + Math.floor((F.w - wv) / 2);
    pieces.vestibule = piece(L0, 'vestibule', xv, F.y + F.h - dv - 1, wv, dv + 1, SOL.marbre, { nom: T.vestibule });
    pieces.salon = piece(L0, 'salonM', m ? xv + wv : F.x, F.y + F.h - dv - 1, m ? F.x + F.w - xv - wv : xv - F.x, dv + 1, SOL.parquet, { nom: T.salonM });
    pieces.manger = piece(L0, 'manger', m ? F.x : xv + wv, F.y + F.h - dv - 1, m ? xv - F.x : F.x + F.w - xv - wv, dv + 1, SOL.parquet, { nom: T.manger });
    const hf = F.h - dv - 1;
    const wcu = Math.round(F.w * 0.45);
    pieces.cuisine = piece(L0, 'cuisine', miroirX(F, F.x + F.w - wcu, wcu, m), F.y, wcu, hf, SOL.carrelage, { nom: T.cuisine });
    pieces.bureau = piece(L0, 'bureau', miroirX(F, F.x, F.w - wcu, m), F.y, F.w - wcu, hf, SOL.parquet, { nom: T.bureau });
    entreeP = pieces.vestibule;
    cuisine = pieces.cuisine;
  }
  murer(L0);
  dehors(L0, R, F, { rue: K.rue, cour: 'herbe' });
  const porteE = porte(L0, R, entreeP, null, 'd', (x) => (x.r2 > x.r ? 0 : 100) + Math.abs(x.c - (entreeP.x + (entreeP.w - 1) / 2)));
  ctx.entree = { c: porteE.c2, r: porteE.r2 + 1 };
  depart(L0, porteE.c2, porteE.r2);
  if (!aisee) {
    porte(L0, R, pieces.chambre, pieces.commune, 'd', 'milieu');
    if (pieces.cellier) porte(L0, R, pieces.cellier, pieces.commune, 'd', 'milieu') || porte(L0, R, pieces.cellier, pieces.chambre, 'd', 'milieu');
  } else {
    porte(L0, R, pieces.salon, pieces.vestibule, 'd', 'milieu');
    porte(L0, R, pieces.manger, pieces.vestibule, 'd', 'milieu');
    porte(L0, R, pieces.cuisine, pieces.manger, 'd', 'milieu') || porte(L0, R, pieces.cuisine, pieces.vestibule, 'd', 'milieu');
    porte(L0, R, pieces.bureau, pieces.vestibule, R() < 0.5 ? 'l' : 'd', 'milieu') || porte(L0, R, pieces.bureau, pieces.salon, 'l', 'milieu');
    porte(L0, R, pieces.cuisine, pieces.vestibule, 'd', 'milieu');
  }
  const service = porte(L0, R, cuisine, null, 'd', (x) => (x.r2 < x.r ? 0 : x.r2 === x.r ? 30 : 80) + Math.abs(x.c - (cuisine.x + cuisine.w / 2)) * 0.5);
  if (service) chemin(L0, service.c2, service.r2, m ? F.x + F.w + 1 : F.x - 2, K.rows - K.rue - 1, 1);
  if (P.options.etage) {
    const lieu = aisee ? pieces.vestibule : pieces.commune;
    for (const [c, r, rot] of aisee ? [[lieu.x, lieu.y, 0], [lieu.x + lieu.w - 1, lieu.y, 0]] : [[m ? lieu.x + lieu.w - 1 : lieu.x, lieu.y, 0], [m ? lieu.x : lieu.x + lieu.w - 1, lieu.y, 0]]) { esc = passage(L0, lieu, 'escalier', c, r, rot, 1, T.etage); if (esc) break; }
    if (esc) { const b = boite(esc); garderPied(L0, b.c, b.r + b.h); }
  }
  if (P.options.cave) { const lieu = pieces.cellier || cuisine; trappe = passage(L0, lieu, 'trappe', m ? lieu.x : lieu.x + lieu.w - 1, lieu.y + lieu.h - 1, 0, -1, T.caveN) || passage(L0, lieu, 'trappe', lieu.x + 1, lieu.y + 1, 0, -1, T.caveN); }
  if (!aisee) {
    const co = pieces.commune;
    contreMur(L0, co, 'cheminee', m ? 'e' : 'w', Math.max(0, Math.floor(co.h / 2) - 1)) || garnir(L0, R, co, ['cheminee'], 'nsew');
    tablee(L0, co, co.x + Math.max(1, Math.floor((co.w - 2) / 2)), co.y + Math.max(0, Math.floor((co.h - 3) / 2)), 'chaises', R) || poser(L0, co, 'table', co.x + 1, co.y + 1, 0);
    garnir(L0, R, co, ['etagere', 'tonneau', 'coffre', 'chaudron', 'chandelier'], 'nesw');
    garnir(L0, R, pieces.chambre, ['lit', 'lit', 'coffre', 'armoire'], 'nesw');
    if (pieces.cellier) garnir(L0, R, pieces.cellier, ['tonneau', 'sac', 'caisse'], 'nesw');
  } else {
    const sa = pieces.salon;
    contreMur(L0, sa, 'cheminee', m ? 'e' : 'w', Math.max(0, Math.floor(sa.h / 2) - 1)) || garnir(L0, R, sa, ['cheminee'], 'nsew');
    poser(L0, sa, 'tapis', sa.x + Math.floor((sa.w - 2) / 2), sa.y + Math.floor((sa.h - 3) / 2), 0, { surGarde: true });
    garnir(L0, R, sa, ['fauteuil', 'fauteuil', 'bibliotheque', 'piano', 'chandelier', 'plante'], 'nesw');
    const ma = pieces.manger;
    poser(L0, ma, 'table', ma.x + Math.floor((ma.w - 3) / 2), ma.y + Math.floor((ma.h - 1) / 2), 0, { w: 3 }) && [0, 1, 2].forEach((k) => { poser(L0, ma, 'chaise', ma.x + Math.floor((ma.w - 3) / 2) + k, ma.y + Math.floor((ma.h - 1) / 2) - 1, 0); poser(L0, ma, 'chaise', ma.x + Math.floor((ma.w - 3) / 2) + k, ma.y + Math.floor((ma.h - 1) / 2) + 1, 180); });
    garnir(L0, R, ma, ['armoire', 'chandelier', 'chandelier'], 'nesw');
    garnir(L0, R, pieces.cuisine, ['four', 'chaudron', 'table', 'etagere', 'tonneau', 'caisse'], 'nesw');
    garnir(L0, R, pieces.bureau, ['bureau', 'bibliotheque', 'coffre', 'fauteuil', 'chandelier'], 'nesw');
    garnir(L0, R, pieces.vestibule, ['plante', 'statue'], 'ew');
  }
  lanterne(L0, ctx, porteE.c2 + (m ? -1 : 1), porteE.r2, 15, 15);
  if (P.options.cour) { poser(L0, null, 'puits', m ? F.x - 2 : F.x + F.w + 1, F.y + 1); }
  arbres(L0, R, 3 + Math.floor(R() * 3));
  for (const p of L0.pieces) fenetres(L0, p, 3, p.role === 'cellier' ? '' : 'nsew');
  for (const p of L0.pieces) etiqueter(L0, p, ctx.cell, p.nom);
  if (P.options.etage) {
    if (aisee) etageMaison(ctx, pieces.vestibule, esc); else logement(ctx, esc, T.etage);
  }
  if (P.options.cave) caveSimple(ctx, trappe, T.caveN, { retour: aisee ? T.cuisine : T.cellier });
}
/** Étage d'une maison aisée : palier au-dessus du vestibule, chambres et cabinet de toilette de part et d'autre. */
function etageMaison(ctx, vest, esc) {
  const { R, T, K, F } = ctx;
  const L = niveau(K.cols, K.rows, 1, '#');
  L.nomNiveau = T.etage;
  ctx.niveaux[1] = L;
  const palier = piece(L, 'palier', vest.x, F.y, vest.w, F.h, SOL.parquet, { nom: T.palier });
  const cotes = [[F.x, vest.x - F.x], [vest.x + vest.w, F.x + F.w - vest.x - vest.w]];
  const chambres = [];
  let num = 1;
  for (const [x, w] of cotes) {
    if (w < 3) continue;
    const h1 = Math.floor(F.h / 2);
    chambres.push(piece(L, 'chambre', x, F.y, w, h1, SOL.parquet, { nom: `${T.chambre} ${num++}` }));
    chambres.push(piece(L, chambres.length === 3 ? 'toilette' : 'chambre', x, F.y + h1, w, F.h - h1, chambres.length === 3 ? SOL.carrelage : SOL.parquet, { nom: chambres.length === 3 ? T.toilette : `${T.chambre} ${num++}` }));
  }
  murer(L);
  if (esc) { const b = boite(esc); passage(L, palier, 'escalier', esc.c, esc.r, esc.rot || 0, 0, T.vestibule); depart(L, b.c, b.r + b.h); garderPied(L, b.c, b.r + b.h); } else depart(L, palier.x + 1, palier.y + 1);
  for (const ch of chambres) porte(L, R, ch, palier, 'd', 'milieu');
  for (const ch of chambres) {
    if (ch.role === 'toilette') { garnir(L, R, ch, ['baignoire', 'miroir', 'tonneau', 'armoire'], 'nesw'); continue; }
    garnir(L, R, ch, ['lit', 'coffre', 'armoire', 'tapis', 'chandelier', 'fauteuil'], 'nesw');
  }
  garnir(L, R, palier, ['plante', 'chandelier'], 'ew');
  for (const p of L.pieces) fenetres(L, p, 3, 'nsew');
  for (const p of L.pieces) etiqueter(L, p, ctx.cell, p.nom);
}

// ------------------------------------------------------------ TEMPLE ET SANCTUAIRE
function planTemple(ctx) {
  const { P, R, T, K, F } = ctx;
  const L0 = niveau(K.cols, K.rows, 0, '.');
  ctx.niveaux[0] = L0;
  const m = ctx.miroir;
  const dc = P.taille === 's' ? 3 : 4;
  const ws = P.taille === 's' ? 0 : 3; // sacristie et chapelle de part et d'autre du chœur
  const choeur = piece(L0, 'choeur', F.x + ws, F.y, F.w - 2 * ws, dc, SOL.marbre, { nom: T.choeur });
  const sacristie = ws ? piece(L0, 'sacristie', m ? F.x + F.w - ws : F.x, F.y, ws, dc, SOL.parquet, { nom: T.sacristie }) : null;
  const chapelle = ws ? piece(L0, 'chapelle', m ? F.x : F.x + F.w - ws, F.y, ws, dc, SOL.marbre, { nom: T.chapelle }) : null;
  const nef = piece(L0, 'nef', F.x, F.y + dc, F.w, F.h - dc, P.taille === 'l' ? SOL.marbre : SOL.pierre, { nom: T.nef });
  ouvrir(L0, choeur, nef);
  murer(L0);
  dehors(L0, R, F, { rue: K.rue, cour: 'herbe' });
  const mid = F.x + F.w / 2;
  const double = P.taille !== 's';
  const porteE = porte(L0, R, nef, null, 'd', (x) => (x.r2 > x.r ? 0 : 100) + Math.abs(x.c + 0.5 - mid + (double ? 0.5 : 0)));
  if (double) { const b2 = murCommun(L0, nef, null).find((x) => x.r2 === porteE.r2 && x.c === porteE.c + 1 && lireArete(L0, x.e) === 'w'); if (b2) { ecrireArete(L0, b2.e, 'd'); garderAutour(L0, b2.c, b2.r, b2.c2, b2.r2); } }
  ctx.entree = { c: porteE.c2, r: porteE.r2 + 1 };
  depart(L0, porteE.c2, porteE.r2);
  if (sacristie) { porte(L0, R, sacristie, choeur, 'l', 'milieu') || porte(L0, R, sacristie, nef, 'l', 'milieu'); porte(L0, R, sacristie, null, 'd', (x) => (x.r2 < x.r ? 0 : 20)); }
  if (chapelle) porte(L0, R, chapelle, nef, 'd', 'milieu') || porte(L0, R, chapelle, choeur, 'd', 'milieu');
  if (!sacristie) porte(L0, R, choeur, null, 'd', (x) => (x.r2 < x.r ? 0 : x.c2 !== x.c ? 10 : 50));
  // autel au fond du chœur (une rangée derrière lui : statue), chandeliers de part et d'autre, pupitre
  const ax = F.x + Math.floor((F.w - 2) / 2);
  const autel = poser(L0, choeur, 'autel', ax, F.y + 1, 0);
  if (autel) { poser(L0, choeur, 'statue', ax + (R() < 0.5 ? 0 : 1), F.y, 0); poser(L0, choeur, 'chandelier', ax - 1, F.y + 1); poser(L0, choeur, 'chandelier', ax + 2, F.y + 1); }
  if (dc >= 4) poser(L0, choeur, 'pupitre', ax - 1, F.y + 3, 180);
  if (P.taille === 'l') garnir(L0, R, choeur, ['orgue'], 'n');
  // colonnes le long de la nef (moyenne et grande) : bas-côtés
  const colX = P.taille === 's' ? [] : [F.x + 1, F.x + F.w - 2];
  for (const cx of colX) for (let r = nef.y + 1; r < nef.y + nef.h - 2; r += 3) poser(L0, nef, 'colonne', cx, r);
  // bancs : deux blocs de part et d'autre de l'allée centrale, face au chœur
  const allee = P.taille === 's' ? 1 : 2;
  const gx0 = F.x + (colX.length ? 2 : 1), gx1 = Math.floor(mid - allee / 2), dx0 = Math.ceil(mid + allee / 2), dx1 = F.x + F.w - (colX.length ? 2 : 1);
  for (let r = nef.y + (dc >= 4 ? 1 : 2); r < nef.y + nef.h - 2; r += 2) {
    const wg = gx1 - gx0, wd = dx1 - dx0;
    if (wg >= 2) poser(L0, nef, 'banc', gx0, r, 0, { w: Math.min(4, wg) });
    if (wd >= 2) poser(L0, nef, 'banc', dx1 - Math.min(4, wd), r, 0, { w: Math.min(4, wd) });
  }
  // tapis de l'allée centrale
  poser(L0, nef, 'tapis', Math.floor(mid - allee / 2), nef.y, 0, { w: allee, h: Math.min(12, nef.h - 1), surGarde: true });
  if (sacristie) garnir(L0, R, sacristie, ['armoire', 'coffre', 'bureau', 'chandelier'], 'nesw');
  if (chapelle) { garnir(L0, R, chapelle, ['statue', 'chandelier', 'chandelier', 'banc'], 'nesw'); }
  // bénitier (fontaine) près de l'entrée en grande taille
  if (P.taille === 'l') poser(L0, nef, 'fontaine', porteE.c - 3, nef.y + nef.h - 2) || poser(L0, nef, 'brasero', porteE.c - 2, nef.y + nef.h - 1);
  else poser(L0, nef, 'brasero', porteE.c - 2, nef.y + nef.h - 1);
  // crypte : trappe de la sacristie (ou escalier du chœur)
  let trappe = null;
  if (P.options.cave) { const lieu = sacristie || choeur; trappe = passage(L0, lieu, 'trappe', m ? lieu.x + lieu.w - 1 : lieu.x, lieu.y + lieu.h - 1, 0, -1, T.crypteN) || passage(L0, lieu, 'trappe', lieu.x + 1, lieu.y, 0, -1, T.crypteN); }
  lanterne(L0, ctx, porteE.c2 - 1, porteE.r2, 15, 15);
  if (P.options.cour) { for (let k = 0; k < 4; k++) poser(L0, null, 'pierre-tombale', F.x - 2 + (k % 2) * (F.w + 3), F.y + 1 + Math.floor(k / 2) * 2); }
  arbres(L0, R, 4 + Math.floor(R() * 3));
  fenetres(L0, nef, 3, 'ew');
  fenetres(L0, choeur, 2, 'n');
  for (const p of L0.pieces) etiqueter(L0, p, ctx.cell, p.nom);
  if (P.options.cave) crypte(ctx, trappe);
}
/** Crypte : salle à piliers et sarcophages, ossuaire derrière une porte secrète. */
function crypte(ctx, trappe) {
  const { P, R, T, K, F } = ctx;
  const L = niveau(K.cols, K.rows, -1, '#');
  L.nomNiveau = T.crypteN;
  ctx.niveaux[-1] = L;
  const h = Math.max(5, Math.round(F.h * 0.65));
  const cr = piece(L, 'crypte', F.x, F.y, F.w, h, SOL.pierre, { nom: T.crypte });
  const os = P.taille !== 's' ? piece(L, 'ossuaire', F.x + 2, F.y + h, F.w - 4, Math.min(4, F.h - h), SOL.terre, { nom: T.ossuaire, gm: true }) : null;
  murer(L);
  const ech = trappe ? passage(L, cr, 'echelle', trappe.c, trappe.r, 0, 0, T.sacristie) : null;
  depart(L, ech ? ech.c + (ech.c < F.x + F.w / 2 ? 1 : -1) : cr.x + 1, ech ? ech.r : cr.y + 1);
  if (ech) garderPied(L, ech.c + (ech.c < F.x + F.w / 2 ? 1 : -1), ech.r);
  if (os) porte(L, R, os, cr, 's', 'milieu');
  for (let r = cr.y + 2; r < cr.y + cr.h - 2; r += 3) for (const c of [cr.x + 2, cr.x + cr.w - 3]) poser(L, cr, 'colonne', c, r);
  for (let r = cr.y + 1; r + 2 <= cr.y + cr.h - 1; r += 3) for (let c = cr.x + 4; c + 1 <= cr.x + cr.w - 4; c += 3) poser(L, cr, 'sarcophage', c, r, 0);
  if (os) garnir(L, R, os, ['cercueil', 'pierre-tombale', 'cercueil', 'coffre', 'pierre-tombale'], 'nesw');
  poser(L, cr, 'brasero', cr.x + Math.floor(cr.w / 2), cr.y + cr.h - 1, 0, { off: true });
  for (const p of L.pieces) etiqueter(L, p, ctx.cell, p.nom);
}

/**
 * Outils de construction d'un niveau, prêtés au générateur de château (shared/lieux-chateau.js) : mêmes pièces, murs,
 * portes, fenêtres, mobilier, passages et étiquettes que les autres bâtiments.
 */
const OUTILS = Object.freeze({ niveau, idx, dedans, hK, vK, arete, lireArete, ecrireArete, piece, casesDe, ouvrir, murer, murCommun, garderAutour, porte, fenetres, boite, toutAtteignable, assurerAcces, poser, contreMur, leLong, ordreBord, longueur, tablee, tablees, passage, garderPied, etiqueter, chemin, decouper, lanterne, depart, garnir, SOL });
const PLANS = { taverne: planTaverne, boutique: planBoutique, maison: planMaison, temple: planTemple, chateau: (ctx) => planChateau(ctx, OUTILS) };

// ------------------------------------------------------------ vérifications (tests et aperçu)
/**
 * Contrôles d'un niveau : chaque case praticable atteignable depuis le départ (portes franchies), aucun meuble sur une
 * porte ni devant elle, portes sur des murs (deux cases de part et d'autre, une dans le bâtiment). Renvoie la liste des
 * problèmes (vide : tout va bien).
 */
export function verifierNiveau(model, depart) {
  const out = [];
  const g = model, pl = model.plan;
  const N = g.cols * g.rows;
  const occ = new Uint8Array(N);
  for (const it of pl.items) {
    const d = MOBILIER[it.t];
    if (!d || d.forme === 'flat') continue;
    const b = boite(it);
    for (let r = b.r; r < b.r + b.h; r++) for (let c = b.c; c < b.c + b.w; c++) occ[r * g.cols + c] = 1;
  }
  const L = { cols: g.cols, rows: g.rows, N, cells: g.cells.split(''), occ, eh: pl.eh.split(''), ev: pl.ev.split('') };
  const d0 = typeof depart === 'number' ? depart : depart && Number.isInteger(depart.c) ? depart.r * g.cols + depart.c : -1;
  if (d0 < 0) out.push('pas de départ');
  else if (!toutAtteignable(L, d0)) out.push('case libre inatteignable');
  for (const [o, s] of [['h', pl.eh], ['v', pl.ev]]) for (let k = 0; k < s.length; k++) {
    if (!'dlso'.includes(s[k]) || s[k] === '_') continue;
    let a, b;
    if (o === 'h') { const c = k % g.cols, r = (k - c) / g.cols; a = r > 0 ? (r - 1) * g.cols + c : -1; b = r < g.rows ? r * g.cols + c : -1; } else { const W = g.cols + 1, c = k % W, r = (k - c) / W; a = c > 0 ? r * g.cols + c - 1 : -1; b = c < g.cols ? r * g.cols + c : -1; }
    if (a < 0 || b < 0) out.push(`porte au bord ${o}${k}`);
    else if (occ[a] || occ[b]) out.push(`meuble devant la porte ${o}${k}`);
    else if (g.cells[a] === '#' || g.cells[b] === '#') out.push(`porte dans la roche ${o}${k}`);
  }
  return out;
}

/**
 * Cases où poser les jetons du groupe devant l'entrée : parcours en largeur depuis `entree` ({ c, r } ou indice) qui
 * ne franchit ni mur, ni fenêtre, ni porte (les jetons restent dans la rue, du bon côté de la porte d'entrée) et évite
 * la roche et le mobilier. Les jetons se rangent d'abord sur la ligne de l'entrée, une case sur deux (leurs noms ne se
 * chevauchent pas), en alternant gauche et droite ; puis les autres cases, les plus proches d'abord. Renvoie au plus
 * n indices de cases.
 */
export function casesEntree(model, entree, n) {
  const g = model, pl = model.plan || {};
  const N = g.cols * g.rows;
  const d0 = typeof entree === 'number' ? entree : entree && Number.isInteger(entree.c) ? entree.r * g.cols + entree.c : -1;
  if (!(d0 >= 0 && d0 < N) || !(n > 0)) return [];
  const occ = new Uint8Array(N);
  for (const it of pl.items || []) {
    const d = MOBILIER[it.t];
    if (!d || d.forme === 'flat') continue;
    const b = boite(it);
    for (let r = b.r; r < b.r + b.h; r++) for (let c = b.c; c < b.c + b.w; c++) if (c >= 0 && r >= 0 && c < g.cols && r < g.rows) occ[r * g.cols + c] = 1;
  }
  const L = { cols: g.cols, rows: g.rows, eh: String(pl.eh || ''), ev: String(pl.ev || '') };
  const libre = (i) => g.cells[i] !== '#' && !occ[i];
  const out = [];
  const vu = new Uint8Array(N);
  vu[d0] = 1;
  const q = [d0];
  for (let k = 0; k < q.length && out.length < n + 40; k++) {
    const i = q[k], c = i % g.cols, r = (i - c) / g.cols;
    if (libre(i)) out.push(i);
    for (const [dc, dr] of [[0, 1], [-1, 0], [1, 0], [0, -1]]) {
      const c2 = c + dc, r2 = r + dr;
      if (!dedans(L, c2, r2)) continue;
      const j = idx(L, c2, r2);
      if (vu[j] || !libre(j)) continue;
      const ch = lireArete(L, arete(L, c, r, c2, r2)) || '_';
      if (ch !== '_') continue; // mur, fenêtre ou porte : on reste du côté de la rue
      vu[j] = 1; q.push(j);
    }
  }
  const c0 = d0 % g.cols, r0 = (d0 - c0) / g.cols;
  const rang = (i, k) => {
    const c = i % g.cols, dc = Math.abs(c - c0);
    return (i - c) / g.cols === r0 && dc % 2 === 0 ? dc : 1000 + k;
  };
  return out.map((i, k) => [i, rang(i, k)]).sort((a, b) => a[1] - b[1]).slice(0, n).map((x) => x[0]);
}

/**
 * Case du repère du lieu (caché aux joueurs, il mène à la fiche) : dans la pièce d'entrée du rez-de-chaussée, la case
 * libre la plus proche de son centre, hors de la place du nom de la pièce (le repère ne le cache pas), du mobilier et
 * de la case derrière la porte d'entrée. Renvoie un indice de case, ou -1 (pas de pièce d'entrée).
 */
export function caseRepere(model, entree) {
  const g = model, S = g.cell || CELL_BATIMENT, ox = g.ox || 0, oy = g.oy || 0;
  const ci = entree?.c;
  let ri = entree?.r - 2;
  const dans = (x, r) => ci >= x.x && ci < x.x + x.w && r >= x.y && r < x.y + x.h;
  let salle = (g.rooms || []).find((x) => dans(x, ri));
  // château : la porte est plus loin (pont, lice) : première pièce en remontant la colonne de l'entrée
  for (let r = ri - 1; !salle && r >= 0; r--) { salle = (g.rooms || []).find((x) => dans(x, r)); if (salle) ri = r; }
  if (!salle) return -1;
  const pris = new Set();
  for (const it of g.plan?.items || []) {
    const d = MOBILIER[it.t];
    if (!d || d.forme === 'flat') continue;
    const b = boite(it);
    for (let r = b.r; r < b.r + b.h; r++) for (let c = b.c; c < b.c + b.w; c++) pris.add(r * g.cols + c);
  }
  const noms = (g.labels || []).filter((l) => l.k === 'p').map((l) => {
    const x = (l.x - ox) / S, y = (l.y - oy) / S, w = (Number(l.lw) || 1) / 2, h = (Number(l.lh) || 1) / 2;
    return [Math.floor(x - w + 0.01), Math.ceil(x + w - 0.01) - 1, Math.floor(y - h + 0.01), Math.ceil(y + h - 0.01) - 1];
  });
  const cx = salle.x + salle.w / 2 - 0.5, cy = salle.y + salle.h / 2 - 0.5;
  let best = -1, bd = Infinity;
  for (let r = salle.y; r < salle.y + salle.h; r++) for (let c = salle.x; c < salle.x + salle.w; c++) {
    const i = r * g.cols + c;
    if (g.cells[i] === '#' || pris.has(i) || (c === ci && r === ri)) continue;
    if (noms.some(([c0, c1, r0, r1]) => c >= c0 && c <= c1 && r >= r0 && r <= r1)) continue;
    const d = (c - cx) ** 2 + (r - cy) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/**
 * Plan d'une nouvelle génération qui garde les retouches du MJ (appelé par regenMerge de mapgen.js).
 * cur : plan actuel ; prev : plan de la génération d'origine recalculée (null : inconnue) ; next : nouveau plan.
 * o.cells : reporter aussi les murs, portes, fenêtres et sols retouchés (grille identique) ; o.seulementLiens : ne garder
 * que les liens des passages vers les autres niveaux. Les objets ajoutés à la main restent (les objets générés qui les
 * chevauchent laissent la place), comme les lumières ajoutées. Renvoie { plan, items, edges } (nombres reportés).
 */
export function fusionnerPlan(cur, prev, next, o = {}) {
  const out = { ...next, items: (next.items || []).map((it) => ({ ...it })), lights: (next.lights || []).slice() };
  const liens = new Map((cur?.items || []).filter((it) => it.to && /^vers-?\d+[a-z]?$/.test(String(it.id))).map((it) => [it.id, it.to]));
  for (const it of out.items) if (liens.has(it.id)) it.to = liens.get(it.id);
  if (cur?.etage && next.etage) out.etage = { ...next.etage, b: cur.etage.b || next.etage.b, ...(cur.etage.nom ? { nom: cur.etage.nom } : {}) };
  if (o.seulementLiens || !cur) return { plan: out, items: 0, edges: 0 };
  const sig = (it) => JSON.stringify([it.t, it.c, it.r, it.w || 0, it.h || 0, it.rot || 0, it.nom || '', !!it.gm, !!it.off]);
  const generes = new Set((prev?.items || []).map(sig));
  const cols = o.cols ?? Infinity, rows = o.rows ?? Infinity;
  const ajoutes = (cur.items || []).filter((it) => !generes.has(sig(it)) && !/^vers-?\d+[a-z]?$/.test(String(it.id)) && it.c < cols && it.r < rows);
  if (ajoutes.length) {
    const prises = new Set();
    for (const it of ajoutes) { if (MOBILIER[it.t]?.forme === 'flat') continue; const b = boite(it); for (let y = b.r; y < b.r + b.h; y++) for (let x = b.c; x < b.c + b.w; x++) prises.add(`${x},${y}`); }
    const chevauche = (it) => { if (MOBILIER[it.t]?.forme === 'flat' || /^vers/.test(String(it.id))) return false; const b = boite(it); for (let y = b.r; y < b.r + b.h; y++) for (let x = b.c; x < b.c + b.w; x++) if (prises.has(`${x},${y}`)) return true; return false; };
    out.items = out.items.filter((it) => !chevauche(it));
    const ids = new Set(out.items.map((it) => it.id));
    for (const it of ajoutes) {
      let id = it.id, k = 0;
      while (ids.has(id)) id = `${String(it.id).slice(0, 20)}m${++k}`;
      ids.add(id);
      out.items.push({ ...it, id });
    }
    out.items = out.items.slice(0, PLAN_LIMITS.items);
  }
  const lsig = (l) => `${l.x},${l.y},${l.bright},${l.dim}`;
  const lgen = new Set((prev?.lights || []).map(lsig));
  const lajout = (cur.lights || []).filter((l) => !lgen.has(lsig(l)));
  if (lajout.length) {
    const ids = new Set(out.lights.map((l) => l.id));
    for (const l of lajout) { let id = l.id, k = 0; while (ids.has(id)) id = `${String(l.id).slice(0, 20)}m${++k}`; ids.add(id); out.lights.push({ ...l, id }); }
    out.lights = out.lights.slice(0, PLAN_LIMITS.lights);
  }
  let edges = 0;
  if (o.cells && prev) {
    for (const key of ['eh', 'ev', 'sol']) {
      const a = String(cur[key] || ''), b = String(prev[key] || ''), n = String(out[key] || '');
      if (a.length !== n.length || b.length !== n.length) continue;
      const arr = n.split('');
      for (let k = 0; k < arr.length; k++) if (a[k] !== b[k] && arr[k] !== a[k]) { arr[k] = a[k]; edges++; }
      out[key] = arr.join('');
    }
  }
  return { plan: out, items: ajoutes.length + lajout.length, edges };
}

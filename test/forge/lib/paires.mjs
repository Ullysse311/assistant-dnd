// La Forge (QA1) : générateur « par paires » (all-pairs) maison et déterministe, pour les couches qui tirent des
// combinaisons dans la matrice (test/forge/catalogue/dimensions.mjs).
// Chaque paire de valeurs de deux dimensions apparaît dans au moins une ligne ; les dimensions « complètes » (les droits :
// acteur × état de la campagne, qui coûtent peu au niveau de l'API) sont croisées en entier. Même entrée et même graine
// → mêmes lignes, dans le même ordre (aucun hasard du système). Algorithme glouton : chaque ligne part de la première paire
// non couverte, puis chaque dimension prend la valeur qui couvre le plus de paires encore libres.

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
export function hasard(graine = 1) {
  let a = (Number(graine) >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COMPOSEE = '\u0000complete';
const cleV = (v) => (typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v));

/**
 * @param {Record<string, any[]>} dimensions  { nom: [valeurs] } (l'ordre des noms compte)
 * @param {{ graine?: number, completes?: string[], admis?: (ligne: Record<string, any>) => boolean }} [options]
 *   completes : dimensions croisées en entier ; admis : contrainte sur une ligne partielle (faux = combinaison impossible).
 * @returns {Record<string, any>[]}
 */
export function paires(dimensions, { graine = 1, completes = [], admis = () => true } = {}) {
  const noms = Object.keys(dimensions);
  for (const n of noms) if (!Array.isArray(dimensions[n]) || !dimensions[n].length) throw new Error(`paires : dimension « ${n} » vide`);
  for (const c of completes) if (!noms.includes(c)) throw new Error(`paires : dimension complète inconnue « ${c} »`);
  // dimensions complètes : réunies en une seule dimension composée (produit cartésien admis)
  let dims = noms.filter((n) => !completes.includes(n)).map((n) => ({ nom: n, valeurs: dimensions[n] }));
  if (completes.length) {
    let prod = [{}];
    for (const c of completes) prod = prod.flatMap((p) => dimensions[c].map((v) => ({ ...p, [c]: v })));
    prod = prod.filter((p) => admis(p));
    dims = [{ nom: COMPOSEE, valeurs: prod }, ...dims];
  }
  const aplatir = (l) => { const o = {}; for (const [k, v] of Object.entries(l)) { if (k === COMPOSEE) Object.assign(o, v); else o[k] = v; } return o; };
  const ok = (l) => admis(aplatir(l));
  if (dims.length === 1) return dims[0].valeurs.map((v) => aplatir({ [dims[0].nom]: v })).filter((l) => admis(l));
  const tirer = hasard(graine);
  // paires à couvrir : « i:a|j:b » (indices des dimensions et des valeurs)
  const libres = new Set();
  const cle = (i, a, j, b) => (i < j ? `${i}:${a}|${j}:${b}` : `${j}:${b}|${i}:${a}`);
  for (let i = 0; i < dims.length; i++) for (let j = i + 1; j < dims.length; j++) {
    for (let a = 0; a < dims[i].valeurs.length; a++) for (let b = 0; b < dims[j].valeurs.length; b++) {
      const l = { [dims[i].nom]: dims[i].valeurs[a], [dims[j].nom]: dims[j].valeurs[b] };
      if (ok(l)) libres.add(cle(i, a, j, b));
    }
  }
  const lignes = [];
  let garde = 0;
  while (libres.size && garde++ < 100000) {
    const [p0] = libres;
    const [[i0, a0], [j0, b0]] = p0.split('|').map((x) => x.split(':').map(Number));
    const choix = new Array(dims.length).fill(-1);
    choix[i0] = a0; choix[j0] = b0;
    const partielle = () => Object.fromEntries(choix.map((v, k) => [k, v]).filter(([, v]) => v >= 0).map(([k, v]) => [dims[k].nom, dims[k].valeurs[v]]));
    for (let k = 0; k < dims.length; k++) {
      if (choix[k] >= 0) continue;
      let meilleur = -1, score = -1, ex = 0;
      for (let v = 0; v < dims[k].valeurs.length; v++) {
        choix[k] = v;
        if (!ok(partielle())) { choix[k] = -1; continue; }
        let s = 0;
        for (let m = 0; m < dims.length; m++) if (m !== k && choix[m] >= 0 && libres.has(cle(k, v, m, choix[m]))) s++;
        // égalité : départage déterministe par la graine
        if (s > score) { score = s; meilleur = v; ex = 1; } else if (s === score) { ex++; if (tirer() < 1 / ex) meilleur = v; }
        choix[k] = -1;
      }
      if (meilleur < 0) break; // aucune valeur admise : la ligne reste incomplète, abandonnée
      choix[k] = meilleur;
    }
    if (choix.some((v) => v < 0)) { libres.delete(p0); continue; } // paire impossible à compléter : écartée
    const l = Object.fromEntries(choix.map((v, k) => [dims[k].nom, dims[k].valeurs[v]]));
    for (let i = 0; i < dims.length; i++) for (let j = i + 1; j < dims.length; j++) libres.delete(cle(i, choix[i], j, choix[j]));
    lignes.push(aplatir(l));
  }
  return lignes;
}

/** Paires (de valeurs de deux dimensions) qu'aucune ligne ne couvre : [] quand la génération est complète. */
export function pairesManquantes(lignes, dimensions, { admis = () => true } = {}) {
  const noms = Object.keys(dimensions);
  const vues = new Set();
  for (const l of lignes) for (let i = 0; i < noms.length; i++) for (let j = i + 1; j < noms.length; j++) vues.add(`${noms[i]}=${cleV(l[noms[i]])}|${noms[j]}=${cleV(l[noms[j]])}`);
  const manque = [];
  for (let i = 0; i < noms.length; i++) for (let j = i + 1; j < noms.length; j++) {
    for (const a of dimensions[noms[i]]) for (const b of dimensions[noms[j]]) {
      if (!admis({ [noms[i]]: a, [noms[j]]: b })) continue;
      const k = `${noms[i]}=${cleV(a)}|${noms[j]}=${cleV(b)}`;
      if (!vues.has(k)) manque.push(k);
    }
  }
  return manque;
}

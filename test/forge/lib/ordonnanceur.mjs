// La Forge express (4.3) : couches et étapes lancées en même temps, sans effet de bord (scripts/forge.mjs les exécute).
// Une tâche = une couche, une étape (UNIT, LINT, BUILD, E2E) ou le second passage d'une couche (ses parties « calmes »).
// Chaque tâche a un poids (cœurs qu'elle occupe en moyenne, mesuré : un scénario de navigateur attend plus qu'il ne
// calcule), une durée estimée (passage précédent du même niveau, sinon DUREES) et ce qu'elle attend :
//   - les scénarios (E2E) et la partie navigateur de QA9 attendent l'assemblage du client (BUILD), qu'ils réutilisent ;
//   - le catalogue (QA1, ordre 90 et plus) attend tout le reste (il compte ce que les autres couches ont couvert) ;
//   - une tâche « calme » (temps de réponse de QA10, images par seconde de QA9) ne tourne que seule, une fois tout le
//     travail lourd fini : ses mesures ne doivent rien à la charge des autres.
// Les tâches prêtes partent les plus longues d'abord (en comptant ce qui les attend), tant que la somme des poids tient
// dans le budget de cœurs, place gardée pour les tâches plus prioritaires qui n'attendent plus qu'une tâche en cours
// (scénarios et captures pendant l'assemblage) ; une tâche plus lourde que le budget part seule. Avec un seul cœur,
// tout passe l'un après l'autre dans l'ordre des couches, comme avant la 4.3.
import os from 'node:os';

/**
 * Cœurs occupés en moyenne par chaque tâche (temps processeur / temps écoulé). Mesurés sur le conteneur à 4 cœurs le
 * 15 décembre 2026 (docs/FORGE.md, « Forge express ») : un navigateur de scénarios 0,49 cœur, un ouvrier de captures
 * 0,3 à 0,37 (QA9 entière : 0,93 cœur avec 2 ouvriers, 1,5 avec 4) ; les couches de Node (tests, propriétés, contrat
 * d'API…) un cœur, `npm test` 1,1. E2E et QA9 : selon leur nombre de
 * navigateurs (E2E_NAVIGATEUR par navigateur) et d'ouvriers (QA9 + QA9_OUVRIER par ouvrier).
 */
export const POIDS = {
  QA1: 1, QA2: 1.5, QA3: 1, QA4: 1, QA5: 1, QA6: 1, QA7: 0.5, QA8: 1.5, QA9: 0.2, QA10: 1,
  UNIT: 1, LINT: 1, BUILD: 2,
  /** par navigateur des scénarios (--jobs) */
  E2E_NAVIGATEUR: 0.5,
  /** par ouvrier des captures de QA9 */
  QA9_OUVRIER: 0.35,
};

/** Durées de repli (secondes, porte de la 4.2.1, une couche après l'autre, scénarios sur 3 navigateurs et captures sur
 * un seul) quand aucun passage précédent du même niveau ne les donne ; dureeEstimee les ramène au parallélisme choisi. */
export const DUREES = { QA1: 3, QA2: 31, QA3: 477, QA4: 173, QA5: 58, QA6: 86, QA7: 9, QA8: 73, QA9: 3000, QA10: 318, UNIT: 576, LINT: 20, BUILD: 34, E2E: 3157 };

/** Part des captures dans la durée de QA9 (le reste : arbres, impression, hors ligne, images par seconde). */
const PART_CAPTURES_QA9 = 0.9;
/** Plus long fichier de scénarios (secondes, test_visite) : les scénarios ne finissent jamais avant lui. */
const PLUS_LONG_E2E = 603;

/**
 * Durée de repli d'une tâche selon le parallélisme : les scénarios se partagent entre les navigateurs (3 dans DUREES),
 * les captures entre les ouvriers (1 dans DUREES).
 * @param {string} code @param {{ navigateurs: number, ouvriers: number }} parallele
 */
export function dureeEstimee(code, parallele) {
  const d = DUREES[code] ?? 60;
  if (code === 'E2E') return Math.round(Math.max(PLUS_LONG_E2E, d * 3 / Math.max(1, parallele.navigateurs)));
  if (code === 'QA9') return Math.round(d * (1 - PART_CAPTURES_QA9) + d * PART_CAPTURES_QA9 / Math.max(1, parallele.ouvriers));
  return d;
}

/**
 * Navigateurs des scénarios et ouvriers des captures selon le budget de cœurs : un cœur, comme avant (3 navigateurs,
 * 1 ouvrier) ; sinon un navigateur par cœur (la moitié d'un cœur chacun) et un ouvrier de captures pour deux cœurs :
 * ensemble, à peu près trois cœurs sur quatre, le dernier pour les couches de Node qui tournent en même temps.
 * FORGE_E2E_NAVIGATEURS et QA9_OUVRIERS l'emportent.
 * @param {number} coeurs @param {Record<string, string|undefined>} [env]
 */
export function parallelisme(coeurs, env = process.env) {
  const entier = (v) => (Number.isInteger(Number(v)) && Number(v) >= 1 ? Number(v) : null);
  const seul = coeurs <= 1;
  return {
    navigateurs: entier(env.FORGE_E2E_NAVIGATEURS) ?? (seul ? 3 : Math.max(2, Math.min(8, coeurs))),
    ouvriers: entier(env.QA9_OUVRIERS) ?? (seul ? 1 : Math.max(1, Math.min(4, Math.floor(coeurs / 2)))),
  };
}

/** Cœurs de la machine (au moins 1). */
export const coeursMachine = () => Math.max(1, os.cpus()?.length || 1);

/**
 * Tâches du plan (choisir() de lanceur.mjs) : [{ id, code, passe, poids, calme, apres, duree, item }].
 * `couches` : celles découvertes (pour `calme` et `parties`) ; `precedent` : rapport précédent (durées du même niveau).
 * Une couche dont `couche.calme` est une liste de parties tourne en deux passages quand plusieurs tâches peuvent tourner
 * en même temps : ses autres parties avec le reste, puis celles-là seules (`suite`) ; `calme: true` : toute la couche seule.
 * @param {any[]} plan
 * @param {{ coeurs: number, niveau?: string, precedent?: any, parallele?: { navigateurs: number, ouvriers: number } }} o
 */
export function construireTaches(plan, { coeurs, niveau = null, precedent = null, parallele = parallelisme(coeurs) }) {
  const avant = new Map((precedent?.niveau === niveau ? precedent?.etapes || [] : []).map((e) => [e.code, e.duree]));
  const duree = (code) => (typeof avant.get(code) === 'number' ? avant.get(code) : dureeEstimee(code, parallele));
  const seul = coeurs <= 1;
  const codes = new Set(plan.map((p) => p.code));
  const out = [];
  for (const item of plan) {
    const base = { code: item.code, item, apres: [], duree: duree(item.code), passe: 'principale', calme: false };
    let poids = POIDS[item.code] ?? 1;
    if (item.code === 'E2E') poids = Math.max(1, parallele.navigateurs * POIDS.E2E_NAVIGATEUR);
    if (item.code === 'QA9') poids = POIDS.QA9 + parallele.ouvriers * POIDS.QA9_OUVRIER;
    // la nuit, la mutation de QA3 tourne sur deux copies (qa3-proprietes.mjs, travailleurs)
    if (item.code === 'QA3' && niveau === 'nuit') poids = 2;
    if ((item.code === 'E2E' || item.code === 'QA9') && codes.has('BUILD')) base.apres.push('BUILD');
    const calme = item.type === 'couche' ? item.calme : null;
    if (!seul && calme === true) out.push({ ...base, id: item.code, poids, calme: true });
    else if (!seul && Array.isArray(calme) && calme.length && Array.isArray(item.parties)) {
      const autres = item.parties.filter((x) => !calme.includes(x));
      out.push({ ...base, id: item.code, poids, parties: autres });
      out.push({ ...base, id: `${item.code}:calme`, passe: 'calme', poids: 1, calme: true, parties: calme, suite: true, apres: [item.code], duree: Math.min(base.duree, 120) });
    } else out.push({ ...base, id: item.code, poids });
  }
  // le catalogue (ordre 90 et plus) attend tout ce qui le précède
  for (const t of out) if ((t.item.ordre ?? 50) >= 90) t.apres = out.filter((x) => (x.item.ordre ?? 50) < 90).map((x) => x.id);
  // priorité : la durée de la tâche et de la plus longue chaîne de celles qui l'attendent (l'assemblage du client, court,
  // passe avant tout le reste : les scénarios et les captures l'attendent)
  const memo = new Map();
  const priorite = (t, pile = new Set()) => {
    if (memo.has(t.id)) return memo.get(t.id);
    if (pile.has(t.id)) return t.duree;
    pile.add(t.id);
    const suite = out.filter((u) => u.apres.includes(t.id)).map((u) => priorite(u, pile));
    const v = t.duree + Math.max(0, ...suite);
    memo.set(t.id, v);
    return v;
  };
  for (const t of out) t.priorite = priorite(t);
  return out;
}

/**
 * Tâches à lancer maintenant : { taches, finies: Set<id>, enCours: Set<id>, coeurs } → [tâches].
 * Un seul cœur : la première tâche restante (ordre du plan), seule.
 */
export function prochaines({ taches, finies, enCours, coeurs }) {
  const restantes = taches.filter((t) => !finies.has(t.id) && !enCours.has(t.id));
  if (!restantes.length) return [];
  const prete = (t) => t.apres.every((a) => finies.has(a) || !taches.some((x) => x.id === a));
  if (coeurs <= 1) return enCours.size ? [] : restantes.filter(prete).slice(0, 1);
  const courantes = taches.filter((t) => enCours.has(t.id));
  if (courantes.some((t) => t.calme)) return [];
  const pretes = restantes.filter(prete);
  const prio = (t) => t.priorite ?? t.duree;
  const ordre = (a, b) => prio(b) - prio(a) || a.id.localeCompare(b.id);
  const lourdes = pretes.filter((t) => !t.calme).sort(ordre);
  // tâches qui n'attendent plus qu'une tâche en cours (les scénarios et les captures pendant l'assemblage) : leur place est
  // gardée, une tâche moins prioritaire ne la prend pas
  const out = [];
  const lancee = (id) => enCours.has(id) || out.some((x) => x.id === id);
  const gardee = (t) => restantes.filter((x) => !x.calme && !prete(x) && !out.includes(x) && prio(x) > prio(t) && x.apres.every((a) => finies.has(a) || lancee(a)))
    .reduce((s, x) => s + x.poids, 0);
  let charge = courantes.reduce((s, t) => s + t.poids, 0);
  for (const t of lourdes) {
    if (charge + gardee(t) + t.poids <= coeurs + 1e-9 || (charge === 0 && !out.length)) { out.push(t); charge += t.poids; }
  }
  if (out.length || courantes.length) return out;
  // plus rien de lourd ne peut partir et rien ne tourne : une tâche calme, seule
  const calme = pretes.filter((t) => t.calme);
  return calme.length ? [calme[0]] : [];
}

/**
 * Simulation d'un passage (durées estimées) : { duree, chronologie: [{ id, debut, fin, poids }] } ; sert aux tests et à
 * l'estimation de docs/FORGE.md.
 * @param {any[]} taches @param {number} coeurs
 */
export function simuler(taches, coeurs) {
  const finies = new Set(), enCours = new Map(), chronologie = [];
  let t = 0;
  for (let garde = 0; garde < 10_000 && finies.size < taches.length; garde++) {
    for (const x of prochaines({ taches, finies, enCours: new Set(enCours.keys()), coeurs })) {
      enCours.set(x.id, t + x.duree);
      chronologie.push({ id: x.id, debut: t, fin: t + x.duree, poids: x.poids });
    }
    if (!enCours.size) break;
    const fin = Math.min(...enCours.values());
    t = fin;
    for (const [id, f] of [...enCours]) if (f <= fin) { enCours.delete(id); finies.add(id); }
  }
  return { duree: t, chronologie, bloquees: taches.filter((x) => !finies.has(x.id)).map((x) => x.id) };
}

/**
 * Exécute les tâches : `lancer(tache)` rend une promesse (le résultat) ; `surFin(tache, resultat)` à chaque fin.
 * Rend la chronologie réelle [{ id, debut, fin, poids }] (secondes depuis le départ).
 * @param {any[]} taches @param {{ coeurs: number, lancer: (t: any) => Promise<any>, surFin?: (t: any, r: any) => void }} o
 */
export async function executer(taches, { coeurs, lancer, surFin = () => {} }) {
  const t0 = Date.now();
  const finies = new Set(), enCours = new Map(), chronologie = [];
  while (finies.size < taches.length) {
    for (const t of prochaines({ taches, finies, enCours: new Set(enCours.keys()), coeurs })) {
      const c = { id: t.id, debut: (Date.now() - t0) / 1000, fin: null, poids: t.poids };
      chronologie.push(c);
      enCours.set(t.id, Promise.resolve().then(() => lancer(t)).catch((e) => ({ etat: 'echec', chiffres: {}, problemes: [{ message: `erreur du lanceur : ${e?.stack || e}`, ou: t.code }] }))
        .then((r) => { c.fin = (Date.now() - t0) / 1000; enCours.delete(t.id); finies.add(t.id); surFin(t, r); }));
    }
    if (!enCours.size) break; // rien ne peut plus partir (dépendance introuvable) : on s'arrête
    await Promise.race(enCours.values());
  }
  return chronologie;
}

/** Deux passages d'une même couche (principal, puis calme) réunis en une étape du rapport. */
export function reunirPassages(a, b) {
  if (!a) return b;
  if (!b) return a;
  const rang = { echec: 3, delai: 3, ok: 1, ignoree: 0 };
  const etat = (rang[b.etat] ?? 0) > (rang[a.etat] ?? 0) ? b.etat : a.etat;
  // chiffres : ceux du second passage s'ajoutent ; un compte de problèmes s'additionne
  const chiffres = { ...(a.chiffres || {}), ...(b.chiffres || {}) };
  if (typeof a.chiffres?.problemes === 'number' && typeof b.chiffres?.problemes === 'number') chiffres.problemes = a.chiffres.problemes + b.chiffres.problemes;
  // détails : listes mises bout à bout, objets réunis (captures changées de QA9, durées des parties de QA10)
  const details = a.details || b.details ? { ...(b.details || {}), ...(a.details || {}) } : null;
  for (const k of Object.keys(details || {})) {
    const x = a.details?.[k], y = b.details?.[k];
    if (Array.isArray(x) && Array.isArray(y)) details[k] = [...x, ...y];
    else if (x && y && typeof x === 'object' && typeof y === 'object') details[k] = { ...y, ...x };
  }
  return {
    ...a, etat, chiffres,
    problemes: [...(a.problemes || []), ...(b.problemes || [])], avertissements: [...(a.avertissements || []), ...(b.avertissements || [])],
    couvre: [...new Set([...(a.couvre || []), ...(b.couvre || [])])], details,
  };
}

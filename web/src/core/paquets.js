/* Paquets du client (3.0, chantier qa9-vitesse : UX13 « client trois fois plus léger », VP11 « vitesse perçue »).
   scripts/build.mjs glisse dans dist/index.html un manifeste (<script type="application/json" id="gdg-paquets">, lu
   sans requête de plus) : pour le noyau de campagne et chaque vue à la demande, ses morceaux JavaScript et sa feuille de
   style ; pour chaque thème, sa feuille ; pour chaque langue, les textes de chaque zone (socle, noyau, vue). Tous sont
   à empreinte (dist/chunks : même nom = même contenu, gardés un an, servis hors ligne par le service worker).
   Ici : lire le manifeste, précharger les morceaux d'une zone d'un coup (sans cascade d'imports), poser ses feuilles de
   style à leur rang d'origine (l'ordre de la cascade ne change pas) et attendre qu'elles soient là avant d'afficher
   l'écran (jamais d'écran sans son style). Sans manifeste (client assemblé autrement, tests sous Node) : tout se passe
   comme avant (une seule feuille app.css, un seul dictionnaire). */

let manif;
/** Manifeste des paquets, ou null (client sans découpage). */
export function manifeste() {
  if (manif !== undefined) return manif;
  manif = null;
  try {
    const el = typeof document !== 'undefined' ? document.getElementById('gdg-paquets') : null;
    const m = el ? JSON.parse(el.textContent || 'null') : null;
    if (m && m.v === 1) manif = m;
  } catch (e) { manif = null; }
  return manif;
}
/** Tests : remplace le manifeste (null : sans découpage). */
export function setManifeste(m) { manif = m; }

const BASE = 'dist/';
const sur = (f) => typeof f === 'string' && /^chunks\/[\w.-]+\.(js|css|json)$/.test(f);

/* ------------------------------------------------------------------ JavaScript : préchargement des morceaux */
const prelus = new Set();
/** Précharge des morceaux JavaScript (link rel=modulepreload) : le navigateur les demande tous en même temps. */
export function precharger(files = []) {
  if (typeof document === 'undefined') return;
  for (const f of files) {
    if (!sur(f) || prelus.has(f)) continue;
    prelus.add(f);
    const l = document.createElement('link');
    l.rel = 'modulepreload';
    l.href = BASE + f;
    document.head.appendChild(l);
  }
}

/* ------------------------------------------------------------------ feuilles de style à leur rang */
const feuilles = new Map(); // fichier → Promise
/** Rang d'origine d'une feuille (ordre de la cascade d'avant le découpage). */
const rangDe = (f) => Number(manifeste()?.rangs?.[f]) || 0;

/** Pose une feuille (une seule fois) à sa place parmi celles déjà posées ; rend une promesse tenue quand elle est appliquée.
 *  Échec (hors ligne sans copie) : rejetée, la vue montre alors son message « pas encore disponible hors ligne ». */
export function feuille(f) {
  if (!sur(f) || typeof document === 'undefined') return Promise.resolve();
  if (feuilles.has(f)) return feuilles.get(f);
  // 3.0 (VP11) : feuille déjà demandée par l'amorce (thème de l'appareil, scripts/decoupage.mjs) : reprise telle quelle
  const deja = document.querySelector(`link[data-paquet="${f}"]`);
  if (deja) {
    const p0 = new Promise((ok, ko) => {
      if (deja.sheet) { ok(); return; }
      deja.addEventListener('load', () => ok(), { once: true });
      deja.addEventListener('error', () => { feuilles.delete(f); deja.remove(); ko(new Error(`css ${f}`)); }, { once: true });
    });
    feuilles.set(f, p0);
    return p0;
  }
  const p = new Promise((ok, ko) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = BASE + f;
    l.dataset.paquet = f;
    const r = rangDe(f);
    l.dataset.rang = String(r);
    l.onload = () => ok();
    l.onerror = () => { feuilles.delete(f); l.remove(); ko(new Error(`css ${f}`)); };
    // après app.css et avant la première feuille de rang supérieur (thèmes en dernier, comme avant) ; 4.0 (poids) : la fin
    // d'app.css (composants, correspondance : rang 0.5, posée par index.html) passe après les feuilles tôt (rang < 0.5)
    const posees = Array.from(document.querySelectorAll('link[data-paquet]'));
    const apres = posees.find((x) => Number(x.dataset.rang) > r);
    if (apres) apres.before(l);
    else {
      const ancre = posees[posees.length - 1] || document.querySelector('link[href$="app.css"]');
      if (ancre) ancre.after(l); else document.head.appendChild(l);
    }
  });
  feuilles.set(f, p);
  return p;
}
/** Plusieurs feuilles ; rend une promesse tenue quand toutes sont appliquées. */
export const feuillesDe = (files = []) => Promise.all(files.map(feuille));

/* ------------------------------------------------------------------ zones (noyau, vues à la demande) */
/** Description d'une zone : { js, css } (noyau : 'noyau', vue : son identifiant), ou null. */
export function zone(id) {
  const m = manifeste();
  if (!m) return null;
  return id === 'noyau' ? m.noyau || null : m.vues?.[id] || null;
}
/** Prépare une zone : morceaux préchargés, feuille posée. Rend la promesse de la feuille. */
export function preparerZone(id) {
  const z = zone(id);
  if (!z) return Promise.resolve();
  precharger(z.js);
  return feuillesDe(z.css);
}

/* ------------------------------------------------------------------ thèmes */
/** Feuilles d'un thème (vide : le thème est dans app.css, ou client sans découpage). */
export const feuillesTheme = (id) => manifeste()?.themes?.[id] || [];
/** Le thème est-il prêt (ses feuilles appliquées) ? */
export const themePret = (id) => feuillesTheme(id).every((f) => feuilles.has(f) && feuillesAppliquees.has(f));
const feuillesAppliquees = new Set();
/** Charge les feuilles d'un thème ; tenue quand elles sont appliquées (jamais rejetée : un thème absent garde le précédent). */
export function chargerTheme(id) {
  const fs = feuillesTheme(id);
  return Promise.all(fs.map((f) => feuille(f).then(() => { feuillesAppliquees.add(f); }, () => {}))).then(() => themePret(id));
}
/** Tous les thèmes (aperçus de la grille des thèmes) : en arrière-plan. */
export function chargerTousLesThemes() {
  const m = manifeste();
  if (!m?.themes) return Promise.resolve();
  return Promise.all(Object.keys(m.themes).map(chargerTheme));
}

/* ------------------------------------------------------------------ apparences (4.0) */
/** Feuilles d'une apparence (jetons d'une apparence autre que celle par défaut, feuille de personnalité). */
export const feuillesApparence = (id) => manifeste()?.apparences?.[id] || [];
/** Charge les feuilles d'une apparence ; tenue quand elles sont appliquées (jamais rejetée). */
export function chargerApparence(id) {
  return Promise.all(feuillesApparence(id).map((f) => feuille(f).then(() => { feuillesAppliquees.add(f); }, () => {}))).then(() => true);
}
export const apparencePrete = (id) => feuillesApparence(id).every((f) => feuillesAppliquees.has(f));

/* ------------------------------------------------------------------ textes */
/** Adresse des textes d'une langue et d'une zone (null : pas de découpage, ou zone sans texte propre). */
export function texteDe(lang, z) {
  const f = manifeste()?.textes?.[lang]?.[z];
  return sur(f) ? BASE + f : null;
}
/** Zones de textes connues pour une langue. */
export const zonesDeTextes = (lang) => Object.keys(manifeste()?.textes?.[lang] || {});

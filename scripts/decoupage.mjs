// Découpage des textes et des feuilles de style par écran (3.0, chantier qa9-vitesse, UX13 « client trois fois plus
// léger ») : outils de scripts/build.mjs, sans dépendance, testés par test/web/decoupage.test.js.
//
// Le JavaScript est déjà découpé par esbuild (scripts/paquets.mjs) : le socle (coquille et écrans publics), le noyau de
// campagne (écrans ordinaires, chargé après la connexion) et un morceau par vue à la demande. Ici, on range dans les
// mêmes « zones » ce qui suivait jusque-là en un seul bloc :
// - les textes d'interface : chaque clé va dans la zone des fichiers qui la lisent (en toutes lettres, par un préfixe
//   `wiki.type.${t}` / 'pr.opt.' + n, ou par une base complétée par une aide, comme le test des clés orphelines) ; une
//   clé lue par le socle, ou que l'on ne retrouve nulle part, reste dans le socle (prudence : jamais de clé brute) ; une
//   clé lue par plusieurs vues à la demande va au noyau ;
// - les feuilles de style de src/styles : une feuille ne quitte la feuille commune (app.css) que si CHACUNE de ses
//   règles vise une classe qui lui est propre (absente de base.css et des autres feuilles restées communes) et que ces
//   classes ne sont écrites que par du code du noyau (→ feuille du noyau) ou d'une seule vue à la demande (→ feuille de
//   la vue). Le reste (règles globales, variables, classes du socle, classes introuvables) reste dans app.css. Ainsi une
//   feuille ajoutée par un autre chantier est rangée sans qu'on la connaisse, et au pire reste commune ;
// - les thèmes : un fichier par thème (ou par famille de thèmes : chaque fichier de src/themes déclare ses classes
//   .theme-<id>), chargé selon le thème actif ; le thème de web/index.html (le premier affiché) reste dans app.css.
import path from 'node:path';
import { ANCIENS_THEMES } from '../shared/apparences.js';

/** Zone d'un fichier source : 'socle', 'noyau' ou l'identifiant d'une vue à la demande. */
export const SOCLE = 'socle';
export const NOYAU = 'noyau';
/** 4.3 (cure du socle) : zone des textes que seules lisent les vues MCP Apps (jamais demandée par un écran du client). */
export const HORS_CLIENT = 'mcp-apps';

/**
 * Zones des fichiers sources d'après la carte d'esbuild et l'analyse des paquets (analyser() de paquets.mjs).
 * Rend Map(fichier source relatif à root, séparateur « / ») → Set de zones. Un morceau chargé par import() depuis le
 * code (montée de niveau, création guidée…) compte pour le noyau : c'est le noyau qui le demande ; 4.0 (poids-2) : s'il
 * n'est chargé que par des vues à la demande, il compte pour elles.
 */
export function zonesDesFichiers(metafile, { dist, root = process.cwd(), pk, gestes = null }) {
  const rel = (k) => path.relative(dist, path.resolve(root, k)).split(path.sep).join('/');
  const src = (k) => path.relative(root, path.resolve(root, k)).split(path.sep).join('/');
  const socle = new Set([pk.entry, ...pk.preload]);
  const noyau = new Set(pk.noyau?.files || []);
  const parVue = new Map(); // morceau → vues
  for (const l of pk.lazy || []) for (const f of [l.file, ...(l.files || [])]) {
    if (!parVue.has(f)) parVue.set(f, new Set());
    parVue.get(f).add(l.id);
  }
  // 4.0 (finitions-b) : un morceau chargé par import() (création guidée, montée de niveau ouvertes depuis la fiche) compte
  // aussi pour le noyau, même quand une vue l'importe directement (Mes sorts) ; ses imports directs aussi. Sinon ses textes
  // n'arrivaient qu'avec cette vue, et la feuille ouverte avant gardait une clé brute (titre « g2.cr.title » sur téléphone).
  // 4.0 (poids-2) : un morceau que seules des vues à la demande chargent par import() (éditeur de la carte, ouvert au
  // geste) compte pour ces vues, pas pour le noyau : ses textes et ses feuilles arrivent avec la vue (avant son premier
  // affichage, donc avant le geste), et le noyau ne les porte plus. Chargé (aussi) depuis le socle, le noyau ou un morceau
  // du noyau : il compte pour le noyau, comme avant.
  const vues = new Set((pk.lazy || []).map((l) => l.file));
  const parRel = new Map(Object.entries(metafile.outputs).map(([k, v]) => [rel(k), v]));
  const aretes = []; // [morceau qui importe, morceau chargé par import()]
  for (const [k, v] of Object.entries(metafile.outputs)) {
    for (const im of v.imports || []) if (im.kind === 'dynamic-import' && !im.external && !vues.has(rel(im.path))) aretes.push([rel(k), rel(im.path)]);
  }
  const dyn = new Map(); // morceau chargé par import() (et ses imports directs) → zones de ceux qui le chargent
  const proprietaires = (r) => (socle.has(r) || noyau.has(r) ? [NOYAU] : parVue.has(r) ? [...parVue.get(r), ...(dyn.get(r) || [])] : [...(dyn.get(r) || [])]);
  // 4.0 (poids-3) : un morceau « au geste » (gestes : Set des sources, relatifs à root, chargés par chargerAuGeste) chargé
  // depuis le socle ou le noyau a sa propre zone de textes (zoneAuGeste) au lieu du noyau : ses textes arrivent avec lui
  const auGeste = (de, vers) => {
    if (!gestes || !(socle.has(de) || noyau.has(de))) return null;
    const e = parRel.get(vers)?.entryPoint;
    const s = e ? src(e) : null;
    return s && gestes.has(s) ? [zoneAuGeste(s)] : null;
  };
  for (let change = true; change;) {
    change = false;
    for (const [de, vers] of aretes) {
      const z = auGeste(de, vers) || proprietaires(de);
      const pile = [vers];
      const vus = new Set();
      while (pile.length) {
        const r = pile.pop();
        if (vus.has(r) || socle.has(r) || noyau.has(r) || (r !== vers && vues.has(r))) continue;
        vus.add(r);
        if (!dyn.has(r)) dyn.set(r, new Set());
        for (const x of z) if (!dyn.get(r).has(x)) { dyn.get(r).add(x); change = true; }
        for (const im of parRel.get(r)?.imports || []) if (im.kind === 'import-statement' && !im.external) pile.push(rel(im.path));
      }
    }
  }
  const zones = new Map();
  const add = (f, z) => { if (!zones.has(f)) zones.set(f, new Set()); zones.get(f).add(z); };
  for (const [k, v] of Object.entries(metafile.outputs)) {
    if (k.endsWith('.map')) continue;
    const r = rel(k);
    const d = dyn.get(r)?.size ? [...dyn.get(r)] : null;
    const z = socle.has(r) ? [SOCLE] : noyau.has(r) ? [NOYAU] : parVue.has(r) ? [...parVue.get(r), ...(d || [])] : d || [NOYAU];
    for (const input of Object.keys(v.inputs || {})) for (const x of z) add(src(input), x);
  }
  return zones;
}

/**
 * 4.0 (poids-3) : zone de textes d'un morceau chargé au geste depuis le socle ou le noyau (module de tableau de bord,
 * parcours de la fiche…) : « geste:<source relatif à la racine> » ; core/i18n.js chargerAuGeste la demande avec lui.
 */
export const zoneAuGeste = (source) => `geste:${String(source).replace(/^web\/src\//, '')}`;
/** Nom de fichier sûr pour une zone (dist/chunks/i18n-<langue>-<zone>-<empreinte>.json). */
export const nomDeZone = (zone) => String(zone).replace(/^geste:/, 'geste-').replace(/\.m?js$/, '').replace(/[^\w-]+/g, '-').replace(/-+/g, '-');

/**
 * 4.0 (poids-3) : morceaux chargés au geste avec leurs textes, déclarés dans le code par
 * « chargerAuGeste('<chemin sous web/src>', () => import('<module>')) » (core/i18n.js, sur une ligne). sources :
 * Map(fichier relatif à la racine → texte). Rend Map(module relatif à la racine → fichiers qui le chargent ainsi). Lève
 * une erreur lisible si le chemin ne désigne pas le module importé, ou si un autre import() du même module ne passe pas
 * par chargerAuGeste (ses textes n'arriveraient pas avec lui : clé brute à l'écran).
 */
export function morceauxAuGeste(sources, { src = 'web/src' } = {}) {
  const DECL = /chargerAuGeste\(\s*'([^']+)'\s*,\s*\(\)\s*=>\s*import\(\s*'([^']+)'\s*\)\s*\)/g;
  const declares = new Map();
  const cible = (f, spec) => path.posix.normalize(path.posix.join(path.posix.dirname(f), spec));
  // lignes de code seulement (un exemple dans un commentaire ne déclare rien)
  const code = (txt) => txt.split('\n').filter((l) => !/^\s*(\/\/|\/?\*)/.test(l));
  for (const [f, txt] of sources) {
    for (const m of code(txt).join('\n').matchAll(DECL)) {
      const mod = cible(f, m[2]);
      if (mod !== `${src}/${m[1]}`) throw new Error(`${f} : chargerAuGeste('${m[1]}', () => import('${m[2]}')) : le chemin doit être celui du module chargé (${mod.replace(`${src}/`, '')}).`);
      if (!declares.has(mod)) declares.set(mod, []);
      declares.get(mod).push(f);
    }
  }
  for (const [f, txt] of sources) {
    for (const ligne of code(txt)) {
      for (const m of ligne.matchAll(/\bimport\(\s*'([^']+)'\s*\)/g)) {
        if (declares.has(cible(f, m[1])) && !/chargerAuGeste\(/.test(ligne)) {
          throw new Error(`${f} : import('${m[1]}') d'un morceau chargé au geste : passer par chargerAuGeste (core/i18n.js), sinon ses textes n'arrivent pas avec lui.`);
        }
      }
    }
  }
  return declares;
}

/** Zone retenue pour un ensemble de zones d'usage : le socle l'emporte, puis le noyau, puis une seule vue. */
export function zoneRetenue(usages) {
  if (!usages || !usages.size) return SOCLE;
  if (usages.has(SOCLE)) return SOCLE;
  if (usages.has(NOYAU) || usages.size > 1) return NOYAU;
  return [...usages][0];
}

/** Lectures de clés dans un source : clés en toutes lettres, préfixes de clés construites, comme test/web/revue-interface. */
export function lecturesDeCles(source) {
  const literal = new Set([...source.matchAll(/['"`]([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_-]+)+)['"`]/g)].map((m) => m[1]));
  const prefixes = [
    ...[...source.matchAll(/['"`]([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_-]*)+)['"`]\s*\+/g)].map((m) => m[1]),
    ...[...source.matchAll(/`([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_-]+)*[._-]?)\$\{/g)].map((m) => m[1]),
  ].filter((p) => p.includes('.'));
  return { literal, prefixes };
}

/** La clé est-elle lue par ces lectures ? (en toutes lettres, base complétée par une aide, préfixe ; variante « .touch ») */
export function lit(lectures, cle) {
  const k = cle.endsWith('.touch') ? cle.slice(0, -'.touch'.length) : cle;
  if (lectures.literal.has(k)) return true;
  const i = k.lastIndexOf('.');
  if (i > 0 && lectures.literal.has(k.slice(0, i))) return true;
  return lectures.prefixes.some((p) => k.startsWith(p));
}

/**
 * Range les clés d'un dictionnaire par zone. sources : Map(fichier → texte) ; zones : Map(fichier → Set). Rend
 * { zoneDe: Map(clé → zone), parZone: Map(zone → [clés]) }.
 * 4.0 (poids) : partage = N (> 1) : une clé lue seulement par 2 à N vues à la demande (ni le socle ni le noyau) va dans
 * chacune de ces vues au lieu du noyau (zoneDe : la liste des vues) ; chaque écran n'apporte que ses textes.
 */
export function rangerTextes(cles, sources, zones, { partage = 0 } = {}) {
  // index global : clé écrite en toutes lettres → zones ; préfixe → zones (9 000 clés × 500 fichiers : on n'itère
  // qu'une fois sur les fichiers)
  const litterales = new Map();
  const prefixes = new Map();
  const ajouter = (m, k, z) => { if (!m.has(k)) m.set(k, new Set()); for (const x of z) m.get(k).add(x); };
  for (const [f, txt] of sources) {
    const z = zones.get(f) || new Set([SOCLE]);
    const l = lecturesDeCles(txt);
    for (const k of l.literal) ajouter(litterales, k, z);
    for (const p of l.prefixes) ajouter(prefixes, p, z);
  }
  const listePrefixes = [...prefixes];
  const zoneDe = new Map();
  const parZone = new Map();
  for (const cle of cles) {
    const k = cle.endsWith('.touch') ? cle.slice(0, -'.touch'.length) : cle;
    const usages = new Set();
    const i = k.lastIndexOf('.');
    for (const x of litterales.get(k) || []) usages.add(x);
    if (i > 0) for (const x of litterales.get(k.slice(0, i)) || []) usages.add(x);
    for (const [p, z] of listePrefixes) if (k.startsWith(p)) for (const x of z) usages.add(x);
    const vues = usages.has(SOCLE) || usages.has(NOYAU) ? [] : [...usages].sort();
    const liste = vues.length > 1 && vues.length <= partage ? vues : [zoneRetenue(usages)];
    zoneDe.set(cle, liste.length > 1 ? liste : liste[0]);
    for (const zone of liste) {
      if (!parZone.has(zone)) parZone.set(zone, []);
      parZone.get(zone).push(cle);
    }
  }
  return { zoneDe, parZone };
}

/**
 * 4.3 (cure du socle) : clés que seules lisent des sources hors du client, parmi `cles` (les vues MCP Apps du connecteur,
 * web/src/mcp-apps : assemblées à part, leurs textes en ligne). Introuvables dans le client, elles restaient au socle par
 * prudence alors qu'aucun écran ne les demande. sourcesClient, sourcesHors : Map(fichier → texte). Rend un Set.
 */
export function clesHorsClient(cles, sourcesClient, sourcesHors) {
  const hors = [...sourcesHors.values()].map(lecturesDeCles);
  const candidates = cles.filter((k) => hors.some((l) => lit(l, k)));
  if (!candidates.length) return new Set();
  const client = [...sourcesClient.values()].map(lecturesDeCles);
  return new Set(candidates.filter((k) => !client.some((l) => lit(l, k))));
}

// ---------------------------------------------------------------------------------------------------- feuilles de style

/** Retire les commentaires d'une feuille. */
const sansCommentaires = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Classes citées par une feuille (sélecteurs et contenu). */
export function classesDe(css) {
  return new Set([...sansCommentaires(css).replace(/url\([^)]*\)/g, '').matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]));
}

/**
 * Sélecteurs des règles de style d'une feuille (les blocs @media/@supports/@container sont parcourus ; @keyframes,
 * @font-face, @property, @page ne portent pas de sélecteur de page). Rend [{ selecteur }] ; un bloc @ inconnu rend
 * { global: true } (on ne sait pas ce qu'il touche : la feuille reste commune).
 */
export function reglesDe(css) {
  const s = sansCommentaires(css);
  const out = [];
  let i = 0;
  const lireBloc = (debut) => { // rend l'indice après l'accolade fermante correspondante
    let n = 0;
    for (let j = debut; j < s.length; j++) {
      if (s[j] === '{') n++;
      else if (s[j] === '}') { n--; if (n === 0) return j + 1; }
    }
    return s.length;
  };
  const parcourir = (fin) => {
    while (i < fin) {
      const o = s.indexOf('{', i);
      const c = s.indexOf('}', i);
      if (o < 0 || o >= fin || (c >= 0 && c < o)) { i = c >= 0 && c < fin ? c + 1 : fin; continue; }
      const tete = s.slice(i, o).trim();
      if (tete.startsWith('@')) {
        const nom = /^@([\w-]+)/.exec(tete)?.[1] || '';
        if (['media', 'supports', 'container', 'layer', 'scope'].includes(nom)) {
          const finBloc = lireBloc(o);
          i = o + 1;
          parcourir(finBloc - 1);
          i = finBloc;
          continue;
        }
        if (!['keyframes', 'font-face', 'property', 'page', 'counter-style'].includes(nom)) out.push({ global: true, selecteur: tete });
        i = lireBloc(o);
        continue;
      }
      // @import ou @charset sur une ligne (sans bloc) : rien à ranger
      out.push({ selecteur: tete.replace(/^@[\w-]+[^;]*;\s*/g, '') });
      i = lireBloc(o);
    }
  };
  parcourir(s.length);
  return out;
}

/** Découpe une liste de sélecteurs à la virgule (hors parenthèses : :is(a, b)). */
export function partiesDuSelecteur(sel) {
  const out = [];
  let n = 0, cur = '';
  for (const ch of sel) {
    if (ch === '(') n++;
    if (ch === ')') n--;
    if (ch === ',' && n === 0) { out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/**
 * Range les feuilles de src/styles par zone. feuilles : [{ nom, css }] ; base : texte de base.css ; sources :
 * Map(fichier → texte) ; zones : Map(fichier → Set). Rend Map(nom → zone) (socle = reste dans app.css).
 */
export function rangerStyles(feuilles, base, sources, zones, vues = new Map()) {
  const zoneDe = classeur(base, sources, zones, vues);
  const res = new Map();
  for (const { nom, css } of feuilles) {
    const regles = reglesDe(css);
    let zone = null;
    if (!regles.length || regles.some((r) => r.global)) { res.set(nom, SOCLE); continue; }
    let commune = false;
    for (const r of regles) {
      const z = zoneDe(r.selecteur);
      if (z === SOCLE) { commune = true; break; }
      zone = zone === null ? z : zone === z ? zone : NOYAU;
    }
    res.set(nom, commune || zone === null ? SOCLE : zone);
  }
  return res;
}

/** Retire de « sel » les pseudo-classes qui n'exigent pas leurs arguments (:not, :is, :where, :has…). */
function exigees(sel) {
  let exige = sel;
  for (let prev = ''; prev !== exige;) { prev = exige; exige = exige.replace(/:(?:not|is|where|has|matches|-webkit-any)\([^()]*\)/g, ''); }
  return exige;
}

/** Classes qu'exigent les sélecteurs d'une feuille (hors :not(), :is(), :where(), :has()). */
export function classesExigees(css) {
  const out = new Set();
  for (const r of reglesDe(css)) if (!r.global) for (const p of partiesDuSelecteur(r.selecteur)) for (const c of classesDe(exigees(p))) out.add(c);
  return out;
}

/**
 * Classeur de sélecteurs (rangerStyles, decouperFeuilles) : rend zoneDe(selecteur) = zone où la règle peut vivre (SOCLE,
 * NOYAU ou une vue). Chaque partie du sélecteur (virgules) doit exiger une classe propre à une zone (absente de
 * base.css, écrite seulement par du code de cette zone ; .view-<id> : la zone de la vue) ; plusieurs zones → noyau ;
 * une partie sans classe propre (balise, attribut, :root, classe de base.css, classe introuvable) → socle.
 * o.baseExigee (4.0, poids) : ne compte comme classes de base.css que celles que ses sélecteurs exigent (une classe
 * seulement citée dans un :where(…) de base.css, comme les « supports » qui remettent les encres, reste propre à sa zone).
 */
export function classeur(base, sources, zones, vues = new Map(), o = {}) {
  const classesBase = o.baseExigee ? classesExigees(base) : classesDe(base);
  const index = [...sources].map(([f, txt]) => ({ z: zones.get(f) || new Set([SOCLE]), txt }));
  const esc = (x) => x.replace(/[-]/g, '\\-');
  const usagesDe = (cls) => {
    const re = new RegExp(`(^|[^\\w-])${esc(cls)}($|[^\\w-])`);
    const u = new Set();
    for (const { z, txt } of index) if (re.test(txt)) for (const x of z) u.add(x);
    if (u.size) return u;
    // classe construite (`dj-st-${statut}`, 'rg-d' + n) : le plus long préfixe écrit avant une substitution ou un « + »
    const morceaux = cls.split('-');
    for (let i = morceaux.length - 1; i >= 1; i--) {
      const pre = morceaux.slice(0, i).join('-');
      for (const p of [`${pre}-`, pre]) {
        const rp = new RegExp(`(^|[^\\w-])${esc(p)}(\\$\\{|['"]\\s*\\+)`);
        for (const { z, txt } of index) if (rp.test(txt)) for (const x of z) u.add(x);
        if (u.size) return u;
      }
    }
    return u;
  };
  const cacheUsages = new Map();
  // .view-<id> : posée par core/app.js autour de chaque écran (« view-${id} ») ; sa zone est celle de la vue
  const usages = (cls) => {
    if (!cacheUsages.has(cls)) {
      const v = /^view-(.+)$/.exec(cls);
      cacheUsages.set(cls, v && vues.has(v[1]) ? new Set([vues.get(v[1])]) : usagesDe(cls));
    }
    return cacheUsages.get(cls);
  };
  return (selecteur) => {
    let zone = null;
    for (const partie of partiesDuSelecteur(selecteur)) {
      // classes exigées : celles du sélecteur hors :not()/:is()/:where()/:has() (qui n'exigent pas leur présence)
      const cls = [...classesDe(exigees(partie))].filter((c) => !classesBase.has(c));
      // une partie sans classe propre (balise, attribut, :root, classe de base.css) peut toucher tout écran
      if (!cls.length) return SOCLE;
      // la partie ne s'applique que si TOUTES ses classes sont là : il suffit qu'une d'elles soit propre à une zone
      const zonesPartie = cls.map((c) => zoneRetenue(usages(c)));
      const meilleure = zonesPartie.find((z) => z !== SOCLE && z !== NOYAU) || zonesPartie.find((z) => z === NOYAU) || SOCLE;
      if (meilleure === SOCLE) return SOCLE;
      zone = zone === null ? meilleure : zone === meilleure ? zone : NOYAU;
    }
    return zone ?? SOCLE;
  };
}

// ------------------------------------------------------------------ 4.0 (poids) : feuilles communes découpées règle par règle
// Une feuille commune (rangerStyles la garde entière dans app.css dès qu'une seule de ses règles est globale) peut porter
// des centaines de règles propres au noyau ou à une vue. decouperFeuilles() en sort celles qui rapportent vers une
// feuille « tôt » de leur zone. Ordre d'arrivée : app.css, feuille tôt du noyau, feuille tôt de la vue, puis la fin
// d'app.css (composants, écrans, traitements, correspondance : un second fichier du socle, posé par index.html), puis
// les autres feuilles de zone. Seul changement d'ordre : une règle sortie passe après les règles restées dans app.css
// qui la suivaient. Chacune de ces règles qui POURRAIT lui disputer une propriété (même spécificité, même propriété ou
// une de sa famille, même importance, sujets compatibles, classes qui peuvent aller ensemble) est recopiée après elle
// dans la feuille tôt ; si les copies coûtent plus que la sortie ne rapporte, la règle reste dans app.css. Une
// vérification refait chaque comparaison dans l'ordre d'arrivée et arrête l'assemblage au moindre écart : rien de ce qui
// s'affiche ne change d'ordre de priorité ; seul le moment du téléchargement change.

/** Avance après une chaîne commencée en s[i] (guillemet) ; rend l'indice qui suit la chaîne. */
function apresChaine(s, i) {
  const q = s[i];
  for (let j = i + 1; j < s.length; j++) {
    if (s[j] === '\\') { j++; continue; }
    if (s[j] === q) return j + 1;
  }
  return s.length;
}

/** Indice de l'accolade qui ferme celle ouverte en s[o] (chaînes sautées) ; s.length si elle manque. */
function finDeBloc(s, o) {
  let n = 0;
  for (let j = o; j < s.length; j++) {
    const c = s[j];
    if (c === '"' || c === "'") { j = apresChaine(s, j) - 1; continue; }
    if (c === '{') n++;
    else if (c === '}') { n--; if (n === 0) return j; }
  }
  return s.length;
}

/** Prochaine accolade ouvrante ou fermante, ou point-virgule de premier niveau, à partir de i (chaînes sautées). */
function prochain(s, i, fin) {
  let par = 0;
  for (let j = i; j < fin; j++) {
    const c = s[j];
    if (c === '"' || c === "'") { j = apresChaine(s, j) - 1; continue; }
    if (c === '(') par++;
    else if (c === ')') par = Math.max(0, par - 1);
    else if (par === 0 && (c === '{' || c === '}' || c === ';')) return j;
  }
  return -1;
}

const TRANSPARENTS = ['media', 'supports', 'container'];

/**
 * Blocs d'une feuille, dans l'ordre : [{ wrap: ['@media …', …], tete, corps, global }] (commentaires retirés). Les blocs
 * « @media », « @supports » et « @container » sont traversés (wrap garde leur en-tête) ; tout autre bloc « @ » (keyframes,
 * font-face, page, layer…) et toute instruction (« import …; ») sont « global » : ils restent dans app.css.
 */
export function blocsDe(css) {
  const s = sansCommentaires(css);
  const out = [];
  const parcourir = (debut, fin, wrap) => {
    let i = debut;
    while (i < fin) {
      const j = prochain(s, i, fin);
      if (j < 0) break;
      const tete = s.slice(i, j).trim();
      if (s[j] === ';' || s[j] === '}') { if (tete.startsWith('@')) out.push({ wrap, tete: `${tete};`, corps: null, global: true }); i = j + 1; continue; }
      const f = finDeBloc(s, j);
      const nom = /^@([\w-]+)/.exec(tete)?.[1];
      if (nom && TRANSPARENTS.includes(nom.toLowerCase())) parcourir(j + 1, f, [...wrap, tete]);
      else if (tete) out.push({ wrap, tete, corps: s.slice(j + 1, f), global: !!nom });
      i = f + 1;
    }
  };
  parcourir(0, s.length, []);
  return out;
}

/** Texte CSS de blocs (wrap ouverts et refermés au plus juste, dans l'ordre). */
export function texteDeBlocs(blocs) {
  let out = '';
  let pile = [];
  for (const b of blocs) {
    let k = 0;
    while (k < pile.length && k < b.wrap.length && pile[k] === b.wrap[k]) k++;
    out += '}'.repeat(pile.length - k);
    for (const w of b.wrap.slice(k)) out += `${w}{`;
    pile = b.wrap;
    out += b.corps === null ? b.tete : `${b.tete}{${b.corps}}`;
  }
  return out + '}'.repeat(pile.length);
}

/** Déclarations de premier niveau d'un corps de règle : [{ prop, imp }] ; null si le corps contient une règle imbriquée. */
export function declarationsDe(corps) {
  if (/[{}]/.test(corps.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, ''))) return null;
  const out = [];
  let i = 0;
  while (i < corps.length) {
    let j = prochain(corps, i, corps.length);
    if (j < 0) j = corps.length;
    const d = corps.slice(i, j);
    const c = d.indexOf(':');
    if (c > 0) out.push({ prop: d.slice(0, c).trim().toLowerCase(), imp: /!\s*important\s*$/i.test(d) });
    i = j + 1;
  }
  return out;
}

const FAMILLES = {
  top: 'inset', right: 'inset', bottom: 'inset', left: 'inset', width: 'taille', height: 'taille', 'line-height': 'font',
  'row-gap': 'gap', 'column-gap': 'gap', 'grid-gap': 'gap', 'grid-row-gap': 'gap', 'grid-column-gap': 'gap', 'word-wrap': 'overflow',
  'text-wrap': 'white', 'vertical-align': 'align', 'float': 'float', 'clear': 'float',
};
/**
 * Famille d'une propriété : deux propriétés de la même famille peuvent régler la même chose (raccourci et détail :
 * background / background-color, margin / margin-inline-start, inset / top, font / line-height, gap / column-gap…).
 * Prudent : préfixe propriétaire retiré, puis premier mot (text-align et text-decoration sont de la même famille). Une
 * variable (--x) est sa propre famille ; « all » touche tout.
 */
export function famille(prop) {
  if (prop.startsWith('--')) return prop;
  const p = prop.replace(/^-(webkit|moz|ms|o)-/, '');
  if (FAMILLES[p]) return FAMILLES[p];
  if (/^(min|max)-/.test(p)) return 'taille';
  if (/^(inline|block)-size$/.test(p)) return 'taille';
  if (/^inset/.test(p)) return 'inset';
  if (/^(align|justify|place)-/.test(p)) return 'align';
  return p.split('-')[0];
}

/** Spécificité d'un sélecteur simple (sans virgule de premier niveau) : [ids, classes, balises]. */
export function specificite(sel) {
  const r = [0, 0, 0];
  const plus = (x) => { r[0] += x[0]; r[1] += x[1]; r[2] += x[2]; };
  const max = (liste) => liste.map(specificite).reduce((a, b) => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) >= 0 ? a : b, [0, 0, 0]);
  let i = 0;
  const lireNom = () => { const m = /^-?[_a-zA-Z\u00a0-\uffff\\][\w\u00a0-\uffff\\-]*/.exec(sel.slice(i)); i += m ? m[0].length : 1; return m ? m[0] : ''; };
  const lireParen = () => { // sel[i] === '(' : rend le contenu, i après ')'
    let n = 0; const d = i;
    for (; i < sel.length; i++) {
      const c = sel[i];
      if (c === '"' || c === "'") { i = apresChaine(sel, i) - 1; continue; }
      if (c === '(') n++;
      else if (c === ')') { n--; if (n === 0) { i++; return sel.slice(d + 1, i - 1); } }
    }
    return sel.slice(d + 1);
  };
  while (i < sel.length) {
    const c = sel[i];
    if (c === '#') { i++; lireNom(); r[0]++; continue; }
    if (c === '.') { i++; lireNom(); r[1]++; continue; }
    if (c === '[') { let n = 0; for (; i < sel.length; i++) { if (sel[i] === '"' || sel[i] === "'") { i = apresChaine(sel, i) - 1; continue; } if (sel[i] === '[') n++; else if (sel[i] === ']') { n--; if (!n) { i++; break; } } } r[1]++; continue; }
    if (c === ':') {
      const double = sel[i + 1] === ':';
      i += double ? 2 : 1;
      const nom = lireNom().toLowerCase();
      const arg = sel[i] === '(' ? lireParen() : null;
      if (double || ['before', 'after', 'first-line', 'first-letter'].includes(nom)) { r[2]++; continue; }
      if (nom === 'where') continue;
      if (['is', 'not', 'has', 'matches', '-webkit-any', '-moz-any'].includes(nom)) { plus(max(partiesDuSelecteur(arg || ''))); continue; }
      r[1]++;
      if (arg && /^(nth-child|nth-last-child)$/.test(nom)) { const m = /\bof\b([\s\S]*)$/.exec(arg); if (m) plus(max(partiesDuSelecteur(m[1]))); }
      continue;
    }
    if (c === '*' || c === ' ' || c === '>' || c === '+' || c === '~' || c === '\n' || c === '\t' || c === '|') { i++; continue; }
    if (/[_a-zA-Z\u00a0-\uffff\\-]/.test(c)) { lireNom(); r[2]++; continue; }
    i++;
  }
  return r;
}

/** Sujet d'un sélecteur simple : balise et pseudo-élément de son dernier composé ({ balise: 'a' | null, pseudo: '::before' | null }). */
export function sujetDe(sel) {
  // dernier composé : après le dernier combinateur de premier niveau (hors parenthèses, crochets, chaînes)
  let n = 0, debut = 0;
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (c === '"' || c === "'") { i = apresChaine(sel, i) - 1; continue; }
    if (c === '(' || c === '[') n++;
    else if (c === ')' || c === ']') n--;
    else if (n === 0 && /[\s>+~]/.test(c)) debut = i + 1;
  }
  const comp = sel.slice(debut).trim();
  const balise = /^([a-zA-Z][\w-]*)/.exec(comp)?.[1]?.toLowerCase() || null;
  const sansParen = comp.replace(/\([^()]*\)/g, '');
  const pe = /::?(before|after|first-line|first-letter|marker|placeholder|selection|backdrop|file-selector-button|-webkit-[\w-]+|-moz-[\w-]+)\b/i.exec(sansParen)?.[1]?.toLowerCase() || null;
  return { balise, pseudo: pe ? `::${pe}` : null };
}

/** Dernier composé d'un sélecteur simple (après le dernier combinateur de premier niveau). */
function dernierCompose(sel) {
  let n = 0, debut = 0;
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i];
    if (c === '"' || c === "'") { i = apresChaine(sel, i) - 1; continue; }
    if (c === '(' || c === '[') n++;
    else if (c === ')' || c === ']') n--;
    else if (n === 0 && /[\s>+~]/.test(c)) debut = i + 1;
  }
  return sel.slice(debut).trim();
}

/**
 * Classes qui peuvent se trouver ensemble sur un même élément (4.0, poids) : rend ensemble(x, y). Prudent : une classe
 * « générique » (stylée par base.css ou les feuilles communes des composants, écrite par plus de `seuil` fichiers, ou
 * introuvable en toutes lettres : construite, venue du serveur) va avec toutes ; deux classes particulières vont
 * ensemble si un même fichier source écrit les deux (un élément porte ses classes dans un même gabarit).
 */
export function cooccurrence(sources, generiques = new Set(), seuil = 12) {
  const fichiersDe = new Map();
  for (const [f, txt] of sources) for (const tok of new Set(txt.split(/[^\w-]+/))) {
    if (!tok || tok.length < 2) continue;
    if (!fichiersDe.has(tok)) fichiersDe.set(tok, []);
    fichiersDe.get(tok).push(f);
  }
  // classe construite (« dz-b-${k} », 'dz-b-' + k) : les fichiers qui écrivent un de ses préfixes de construction
  const prefixes = new Map();
  for (const [f, txt] of sources) for (const m of txt.matchAll(/([\w-]+-)(?:\$\{|['"`]\s*\+)/g)) {
    if (!prefixes.has(m[1])) prefixes.set(m[1], new Set());
    prefixes.get(m[1]).add(f);
  }
  const construite = new Map();
  const fichiers = (x) => {
    if (fichiersDe.has(x)) return fichiersDe.get(x);
    if (!construite.has(x)) {
      const l = new Set();
      for (const [p, fs] of prefixes) if (x.startsWith(p) && x.length > p.length) for (const f of fs) l.add(f);
      construite.set(x, l.size ? [...l] : null);
    }
    return construite.get(x);
  };
  const generique = (x) => generiques.has(x) || !fichiers(x) || fichiers(x).length > seuil;
  return (x, y) => {
    if (x === y || generique(x) || generique(y)) return true;
    const fy = new Set(fichiers(y));
    return fichiers(x).some((f) => fy.has(f));
  };
}

/** Signature d'une règle pour la comparaison : parties (spécificité, sujet) et familles (importance). null : à garder. */
export function signature(bloc) {
  const decl = declarationsDe(bloc.corps);
  if (!decl) return null;
  const familles = new Map();
  for (const d of decl) {
    const f = d.prop === 'all' ? '*' : famille(d.prop);
    if (!familles.has(f)) familles.set(f, new Set());
    familles.get(f).add(d.imp);
  }
  const parties = partiesDuSelecteur(bloc.tete).map((p) => ({ spec: specificite(p).join(','), ...sujetDe(p), classes: [...classesDe(exigees(dernierCompose(p)))] }));
  return { familles, parties };
}

/**
 * Deux règles pourraient-elles se disputer une même propriété d'un même élément à égalité ? (prudent)
 * @param {{ familles: Map<string, Set<boolean>>, parties: { spec: string, balise: string | null, pseudo: string | null, classes: string[] }[] }} a signature()
 * @param {{ familles: Map<string, Set<boolean>>, parties: { spec: string, balise: string | null, pseudo: string | null, classes: string[] }[] }} b signature()
 * @param {(x: string, y: string) => boolean} [ensemble] cooccurrence() : deux classes peuvent-elles aller sur un même élément ?
 */
export function enConflit(a, b, ensemble = () => true) {
  let commun = false;
  for (const [f, imps] of a.familles) {
    const autre = f === '*' ? [...b.familles.values()].reduce((s, x) => new Set([...s, ...x]), new Set()) : b.familles.get(f);
    const tous = b.familles.get('*');
    for (const imp of imps) if (autre?.has(imp) || tous?.has(imp)) { commun = true; break; }
    if (commun) break;
  }
  if (!commun) return false;
  for (const pa of a.parties) for (const pb of b.parties) {
    if (pa.spec !== pb.spec) continue;
    if (pa.pseudo !== pb.pseudo) continue;
    if (pa.balise && pb.balise && pa.balise !== pb.balise) continue;
    // un même élément devrait porter les classes exigées des deux sujets
    if (!pa.classes.every((x) => pb.classes.every((y) => ensemble(x, y)))) continue;
    return true;
  }
  return false;
}

/**
 * Découpe règle par règle les feuilles communes (4.0, poids). feuilles : [{ nom, css, decoupable, fin }] dans l'ordre
 * d'origine (base.css, jetons, feuilles communes, thèmes communs, puis les feuilles « fin » : composants, écrans,
 * traitements, correspondance) ; seules les feuilles « decoupable » perdent des règles : celles que zoneDe (classeur())
 * range au noyau ou dans une vue. Les feuilles « fin » forment un fichier à part, posé après les feuilles tôt.
 * Ordre d'arrivée : app.css (le reste des feuilles d'avant), feuille tôt du noyau, feuille tôt de la vue, feuille de fin,
 * puis les feuilles de zone. Une règle sortie ne passe donc devant que les règles restées dans app.css qui la suivaient
 * (et, pour une vue, les règles du noyau sorties plus loin). Pour que la cascade reste exactement celle d'avant, une
 * telle règle qui pourrait lui disputer une propriété (enConflit) est recopiée dans la feuille tôt, après elle, dans
 * l'ordre d'origine, et ainsi de suite pour les copies (fermeture). Une règle copiée garde aussi sa place : elle vaut
 * partout comme avant, et là où elle rencontre une règle sortie, elle passe toujours après elle, comme avant.
 * Une règle ne sort que si elle rapporte : par zone, les règles sont prises de la moins chère en copies à la plus chère,
 * tant que les octets sortis dépassent `prix` fois les octets recopiés (le noyau compte double : chaque écran le charge).
 * Une vérification finale (ordreVerifie) refait la comparaison de chaque paire en conflit dans l'ordre d'arrivée et
 * lève une erreur au moindre écart.
 * Rend { reste: Map(nom → css restant, pour les feuilles qui changent), tot: Map(zone → css), sorties, copiees,
 * octets: { sortis, copies } }.
 */
export function decouperFeuilles(feuilles, zoneDe, ensemble = () => true, { prix = 1, min = 1024 } = {}) {
  const tous = [];
  for (const f of feuilles) for (const b of blocsDe(f.css)) tous.push({ ...b, feuille: f.nom, fin: !!f.fin, decoupable: !!f.decoupable && !f.fin, pos: tous.length });
  const cand = [];
  for (const b of tous) {
    b.zone = SOCLE;
    if (b.global || b.corps === null) continue;
    b.sig = signature(b);
    if (!b.decoupable || !b.sig) continue;
    const z = zoneDe(b.tete);
    if (z !== SOCLE) { b.voulue = z; cand.push(b); }
  }
  const taille = (b) => b.tete.length + b.corps.length + 2;
  const somme = (l) => { let n = 0; for (const b of l) n += taille(b); return n; };
  // index des règles par famille ; une règle illisible (corps imbriqué) est en conflit avec tout
  const illisibles = tous.filter((b) => !b.global && b.corps !== null && !b.sig);
  const parFamille = new Map();
  for (const b of tous) if (b.sig) for (const f of b.sig.familles.keys()) { if (!parFamille.has(f)) parFamille.set(f, []); parFamille.get(f).push(b); }
  const avecSig = tous.filter((b) => b.sig);
  const memoVoisins = new Map();
  const voisins = (x) => {
    if (memoVoisins.has(x)) return memoVoisins.get(x);
    let l;
    if (!x.sig) l = tous.filter((t) => !t.global && t.corps !== null);
    else {
      const s = new Set(illisibles);
      for (const f of x.sig.familles.keys()) for (const t of (f === '*' ? avecSig : [...(parFamille.get(f) || []), ...(parFamille.get('*') || [])])) s.add(t);
      l = [...s];
    }
    memoVoisins.set(x, l);
    return l;
  };
  const conflit = (x, t) => !x.sig || !t.sig || enConflit(x.sig, t.sig, ensemble);
  // 1. estimation : pour chaque règle, sa fermeture vers l'avant (les règles d'app.css qui la suivent et pourraient lui
  // disputer une propriété, de proche en proche), parmi celles qu'on suppose rester avant sa feuille tôt (avant(u))
  for (const b of cand) b.zone = b.voulue;
  const zonesVoulues = [...new Set(cand.map((b) => b.voulue))].sort((a, b) => (a === NOYAU ? -1 : b === NOYAU ? 1 : a < b ? -1 : 1));
  const direct = new Map();
  const suivantes = (x) => {
    if (!direct.has(x)) direct.set(x, voisins(x).filter((t) => t.pos > x.pos && !t.fin && !t.global && t.corps !== null && conflit(x, t)));
    return direct.get(x);
  };
  const fermetures = (avant) => {
    const f = new Map();
    for (let i = tous.length - 1; i >= 0; i--) {
      const t = tous[i];
      if (t.fin || t.global || t.corps === null) continue;
      const s = new Set();
      for (const u of suivantes(t)) if (avant(u)) { s.add(u); for (const v of f.get(u) || []) s.add(v); }
      f.set(t, s);
    }
    return f;
  };
  // 2. choix par zone : meilleur préfixe (règles triées par coût de copie croissant). Estimation prudente : pour le
  // noyau, toutes les autres règles sont supposées rester dans app.css ; pour une vue, le choix du noyau arrêté, les
  // règles des autres vues aussi. Une règle qui sort ensuite ne fait que retirer des copies. Les copies exactes sont
  // recalculées en (3) : l'estimation ne sert qu'à choisir.
  const sortiesDe = (l) => { let n = 0; for (const x of l) n += taille(x.b); return n; };
  const choisir = (z, f) => {
    const l = cand.filter((b) => b.voulue === z).map((b) => ({ b, cout: f.get(b) })).sort((a, b) => somme(a.cout) - somme(b.cout) || a.b.pos - b.b.pos);
    const union = new Set();
    const pris = new Set();
    let sortis = 0, copie = 0, meilleur = { gain: 0, n: 0 };
    const poids = z === NOYAU ? 2 * prix : prix;
    l.forEach((x, i) => {
      pris.add(x.b);
      if (union.has(x.b)) copie -= taille(x.b);
      for (const t of x.cout) if (!union.has(t)) { union.add(t); if (!pris.has(t)) copie += taille(t); }
      sortis += taille(x.b);
      const gain = sortis - poids * copie;
      if (gain > meilleur.gain) meilleur = { gain, n: i + 1 };
    });
    // une feuille tôt de quelques octets coûterait une requête de plus à l'écran pour rien : ses règles restent
    const n = sortiesDe(l.slice(0, meilleur.n)) < min ? 0 : meilleur.n;
    l.forEach((x, i) => { x.b.zone = i < n ? z : SOCLE; });
  };
  const vueVoulue = (t) => t.voulue && t.voulue !== NOYAU;
  if (zonesVoulues.includes(NOYAU)) choisir(NOYAU, fermetures(() => true));
  const fV = fermetures((t) => t.zone === SOCLE || t.zone === NOYAU || vueVoulue(t));
  for (const z of zonesVoulues) if (z !== NOYAU) choisir(z, fV);
  // 3. copies exactes, zone par zone (noyau d'abord : sa feuille tôt arrive avant celles des vues)
  const zonesSorties = zonesVoulues.filter((z) => tous.some((b) => b.zone === z));
  const tot = new Map();
  const contenus = new Map();
  let copiees = 0, octetsCopies = 0;
  for (const z of zonesSorties) {
    const avant = (t) => !t.fin && !t.global && t.corps !== null && (t.zone === SOCLE || (z !== NOYAU && t.zone === NOYAU));
    const dans = new Set(tous.filter((b) => b.zone === z));
    const pile = [...dans];
    while (pile.length) {
      const x = pile.pop();
      for (const t of voisins(x)) {
        if (dans.has(t) || t.pos <= x.pos || !avant(t) || !conflit(x, t)) continue;
        dans.add(t); pile.push(t);
        copiees++; octetsCopies += taille(t);
      }
    }
    const l = [...dans].sort((a, b) => a.pos - b.pos);
    contenus.set(z, l);
    tot.set(z, texteDeBlocs(l));
  }
  ordreVerifie(tous, contenus, conflit, voisins);
  const reste = new Map();
  for (const f of feuilles) {
    const blocs = tous.filter((b) => b.feuille === f.nom);
    if (!blocs.some((b) => b.zone !== SOCLE)) continue;
    reste.set(f.nom, texteDeBlocs(blocs.filter((b) => b.zone === SOCLE)));
  }
  const sorties = tous.filter((b) => b.zone !== SOCLE);
  return { reste, tot, sorties: sorties.length, copiees, octets: { sortis: somme(sorties), copies: octetsCopies } };
}

/**
 * Vérification de decouperFeuilles : pour le noyau seul, puis le noyau et chaque vue, rejoue l'ordre d'arrivée (app.css,
 * feuille tôt du noyau, feuille tôt de la vue, feuille de fin) ; une règle vaut à sa dernière apparition. Toute paire de
 * règles en conflit doit garder l'ordre d'origine ; sinon, erreur (l'assemblage s'arrête).
 */
function ordreVerifie(tous, contenus, conflit, voisins) {
  const scenarios = [[NOYAU]];
  for (const z of contenus.keys()) if (z !== NOYAU) scenarios.push([NOYAU, z]);
  for (const sc of scenarios) {
    const rang = new Map();
    let n = 0;
    for (const b of tous) if (!b.fin && b.zone === SOCLE && !b.global && b.corps !== null) rang.set(b, n++);
    for (const z of sc) for (const b of contenus.get(z) || []) rang.set(b, n++);
    for (const b of tous) if (b.fin && !b.global && b.corps !== null) rang.set(b, n++);
    // seules les paires où l'une des deux règles est dans une feuille tôt peuvent avoir changé d'ordre
    for (const z of sc) for (const x of contenus.get(z) || []) for (const y of voisins(x)) {
      if (y === x || !rang.has(y)) continue;
      const [a, b] = x.pos < y.pos ? [x, y] : [y, x];
      if (rang.get(b) < rang.get(a) && conflit(a, b)) throw new Error(`decouperFeuilles : ordre de la cascade changé (${sc.join(' + ')}) entre « ${a.tete.slice(0, 60)} » (${a.feuille}) et « ${b.tete.slice(0, 60)} » (${b.feuille})`);
    }
  }
}

/**
 * Thèmes déclarés par un fichier de src/themes : identifiants des classes .theme-<id> qu'il définit (un fichier par
 * thème, ou par famille). Les classes d'un autre thème seulement citées (« :not(.theme-x) ») comptent aussi : le
 * fichier sera chargé pour chacun d'eux, ce qui ne coûte que quelques kilo-octets.
 */
export function themesDe(css) {
  return [...new Set([...sansCommentaires(css).matchAll(/\.theme-([a-z0-9][\w-]*)/g)].map((m) => m[1]))].sort();
}

/**
 * Vrai si un fichier de src/themes porte des règles qui valent sans classe de thème : un sélecteur sans « .theme- »
 * (« :where(:root), .theme-clair { … } » de clair.css donne les valeurs par défaut de tous les thèmes). Un tel fichier
 * reste dans app.css, à sa place après base.css, quel que soit le thème choisi : chargé avec son seul thème, les autres
 * perdraient ces valeurs (bande sous l'en-tête de 1 px devenue 6 px dans Atlas, vu aux captures avant/après).
 * Les blocs @media / @supports / @layer sont parcourus ; @font-face, @keyframes et @property ne comptent pas.
 */
export function aDesReglesCommunes(css) {
  const s = sansCommentaires(css);
  let i = 0;
  const bloc = () => { // parcourt des règles jusqu'à « } » (ou la fin) ; vrai dès qu'un sélecteur se passe de thème
    while (i < s.length) {
      const o = s.indexOf('{', i), f = s.indexOf('}', i);
      if (f !== -1 && (o === -1 || f < o)) { i = f + 1; return false; }
      if (o === -1) return false;
      const tete = s.slice(i, o).split(';').pop().trim(); // « @import …; » avant la règle ne compte pas
      i = o + 1;
      if (/^@(media|supports|layer|container|document)\b/i.test(tete)) { if (bloc()) return true; continue; }
      if (tete.startsWith('@')) { sauter(); continue; }
      if (tete && tete.split(',').some((sel) => !/\.theme-[a-z0-9]/.test(sel))) return true;
      sauter();
    }
    return false;
  };
  const sauter = () => { let n = 1; while (i < s.length && n) { const c = s[i++]; if (c === '{') n++; else if (c === '}') n--; } };
  return bloc();
}

/** Thème affiché avant tout réglage : la classe theme-<id> de <html> dans web/index.html. */
export function themeParDefaut(html) {
  return /<html[^>]*class="[^"]*\btheme-([\w-]+)/.exec(html)?.[1] || null;
}

/** Manifeste des paquets glissé dans dist/index.html (lu par web/src/core/paquets.js, sans requête de plus). */
export function manifesteHtml(html, manifeste) {
  const json = JSON.stringify(manifeste).replace(/</g, '\\u003c');
  const tag = '<script type="application/json" id="gdg-paquets">';
  const sans = html.replace(/\n?<script type="application\/json" id="gdg-paquets">[\s\S]*?<\/script>/, '');
  return sans.replace('</head>', `${tag}${json}</script>\n</head>`);
}

/**
 * Amorce (3.0, UX13) : petit script classique (async) placé en tête de index.html. Il arrive bien avant le socle et lance
 * tout de suite GET /api/me et les textes du socle dans la langue de l'appareil (même règle que core/app.js : gdg.lang,
 * sinon la langue du navigateur) ; quand une session est probable (même règle que core/app.js : dernière visite
 * connectée, ou adresse d'un écran non public), il précharge aussi le noyau de campagne (modules, feuille, textes).
 * L'appli reprend ces réponses au démarrage (window.__gdgAmorce, lu par core/api.js et core/i18n.js) : un aller-retour
 * de moins avant l'écran de connexion, et le noyau qui arrive avec le socle au lieu de l'attendre.
 * Rien n'est lancé dans la démo (?mock : faux serveur) ni si l'appli a déjà démarré (module venu du cache avant lui).
 * VP11 (« plus aucun écran blanc ») : elle pose aussi le thème que l'appli va prendre (celui de l'appareil, gdg.device,
 * quand une session est probable ; sinon, comme pour « Automatique », celui du mode clair/sombre du système : même règle
 * que core/theme.js et core/prefs.js) avant le premier affichage de l'appli : sa feuille est
 * demandée tout de suite et la classe theme-<id> posée dès qu'elle est appliquée (jamais de page aux couleurs d'aucun
 * thème) ; un appareil en thème sombre ne voit plus le Registre clair en attendant l'appli. Ceci, même en démo.
 * @param {Record<string, string>} textesSocle { langue: fichier des textes du socle sous dist/ }
 * @param {{ js?: string[], css?: string[], textes?: Record<string, string>, publics?: string[] }} [noyau]
 * @param {{ fichiers?: Record<string, string[]>, rangs?: Record<string, number>, auto?: { light: string, dark: string } | null }} [themes]
 *   fichiers : thème → ses feuilles (vide : dans app.css) ; rangs : rang de chaque feuille (core/paquets.js) ; auto : thèmes
 *   du mode « Automatique »
 */
/* 3.2 (lot 9, VP44) : runes du chargement lent, dessinées dans le dépôt (traits de l'alphabet runique ancien, domaine
   public) ; tracées trois fois (moins de 5 s) puis fixes ; fixes d'emblée avec les animations réduites ou coupées. */
const RUNES = ['M12 2v28M12 9l8-6M12 16l8-6', 'M6 2v28M18 2v28M6 9l12 9', 'M12 2v28M4 9l8 8 8-8', 'M4 3l16 26M20 3L4 29', 'M12 2v28M12 9l7 6-7 6'];
const RUNES_CSS = '.booting[data-runes] .skel{display:none}'
  + '.gdg-runes{display:flex;justify-content:center;gap:14px;margin:28vh auto 14px;color:var(--brand,#2f4a6d)}'
  + '.gdg-runes svg{width:24px;height:32px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}'
  + '[data-runes=anime] .gdg-runes path{stroke-dasharray:64;stroke-dashoffset:64;animation:gdg-rune 1.2s ease-in-out 3 alternate forwards}'
  + '[data-runes=anime] .gdg-runes svg:nth-child(2) path{animation-delay:.15s}[data-runes=anime] .gdg-runes svg:nth-child(3) path{animation-delay:.3s}'
  + '[data-runes=anime] .gdg-runes svg:nth-child(4) path{animation-delay:.45s}[data-runes=anime] .gdg-runes svg:nth-child(5) path{animation-delay:.6s}'
  + '@keyframes gdg-rune{to{stroke-dashoffset:0}}'
  + '.gdg-cit{max-width:30rem;margin:0 auto;padding:0 16px;text-align:center;font-style:italic;line-height:1.4;color:var(--ink,#222)}'
  + '.gdg-cit small{display:block;font-style:normal;margin-top:4px}'
  + '@media (prefers-reduced-motion:reduce){.gdg-runes path{animation:none!important;stroke-dashoffset:0!important}}';

/** Anciens thèmes sombres (3.x) : l'amorce les pose en mode nuit avant que l'appli ne traduise le thème. */
const SOMBRES = Object.entries(ANCIENS_THEMES).filter(([, t]) => t.sombre).map(([id]) => id);
export function amorceCode(textesSocle, noyau = {}, themes = {}) {
  const N = { js: noyau.js || [], css: noyau.css || [], textes: noyau.textes || {} };
  const publics = (noyau.publics || []).map((id) => id.replace(/[^\w-]/g, '')).filter(Boolean);
  const fichiers = themes.fichiers || {};
  const TH = {
    m: fichiers,
    r: Object.fromEntries(Object.entries(themes.rangs || {}).filter(([f]) => Object.values(fichiers).some((l) => l.includes(f)))),
    a: themes.auto && fichiers[themes.auto.light] && fichiers[themes.auto.dark] ? themes.auto : null,
  };
  return `/* Grimoire de la Guilde : amorce (scripts/decoupage.mjs) */
(function () {
  var RUNES = ${JSON.stringify(RUNES)};
  var w = window, d = document, T = ${JSON.stringify(textesSocle)}, N = ${JSON.stringify(N)}, TH = ${JSON.stringify(TH)}, l = null, i, s, ls, h, sess = false;
  if (w.__gdgBoot || w.__gdgAmorce) return;
  try { theme(); } catch (e) { /* l'appli posera le thème */ }
  try { apparence(); } catch (e) { /* l'appli posera l'apparence */ }
  // 4.0 (socle-v4) : mode jour ou nuit, accent, densité et contraste de l'appareil posés avant le premier affichage (la
  // matière n'est plus proposée : data-matiere reste à 0, 4.0 premium)
  // (core/theme.js les reprend ensuite d'après les préférences du compte) ; anciens thèmes sombres : nuit
  function apparence() {
    var dv = null, lk, root = d.documentElement, m, sombre = !!(w.matchMedia && w.matchMedia('(prefers-color-scheme: dark)').matches), h = new Date().getHours();
    try { dv = JSON.parse(localStorage.getItem('gdg.device')); } catch (x) { /* stockage indisponible */ }
    if (w.__gdgTheme) return;
    lk = dv && dv.look && typeof dv.look === 'object' ? dv.look : null;
    m = lk ? lk.mode : (dv && dv.theme && dv.theme !== 'auto' ? (${JSON.stringify(SOMBRES)}.indexOf(dv.theme) >= 0 ? 'nuit' : 'jour') : 'systeme');
    if (m === 'horaire') m = lk && lk.heures && (lk.heures[0] > lk.heures[1] ? (h >= lk.heures[0] || h < lk.heures[1]) : (h >= lk.heures[0] && h < lk.heures[1])) ? 'nuit' : 'jour';
    if (m !== 'jour' && m !== 'nuit') m = sombre ? 'nuit' : 'jour';
    try { if (localStorage.getItem('gdg.ambient') === 'night') m = 'nuit'; } catch (x) { /* ambiance de nuit : le mode nuit */ }
    root.setAttribute('data-mode', m);
    if (lk && /^[a-z-]+$/.test(lk.accent || '')) root.setAttribute('data-accent', lk.accent);
    if (lk && /^(compacte|normale|aeree)$/.test(lk.densite || '')) root.setAttribute('data-densite', lk.densite);
    if (lk && lk.contraste === 'fort') root.setAttribute('data-contraste', 'fort');
  }
  function theme() {
    var dv = null, id, fs, reste, root = d.documentElement, ancre, k, e, connu = false;
    try { dv = JSON.parse(localStorage.getItem('gdg.device')); connu = !!JSON.parse(localStorage.getItem('gdg.session')); } catch (x) { /* stockage indisponible */ }
    // sans session probable, l'écran de connexion suit le mode « Automatique » (préférences par défaut de core/prefs.js)
    id = connu && dv && dv.theme;
    if ((!id || id === 'auto' || !TH.m[id]) && TH.a) id = w.matchMedia && w.matchMedia('(prefers-color-scheme: dark)').matches ? TH.a.dark : TH.a.light;
    if (!id || !TH.m[id] || root.classList.contains('theme-' + id)) return;
    fs = TH.m[id]; reste = fs.length;
    function poser() {
      if (w.__gdgTheme) return; // l'appli a déjà choisi
      for (k = root.classList.length - 1; k >= 0; k--) if (/^theme-/.test(root.classList[k])) root.classList.remove(root.classList[k]);
      root.classList.add('theme-' + id);
    }
    if (!reste) { poser(); return; }
    for (i = 0; i < fs.length; i++) {
      if (d.querySelector('link[data-paquet="' + fs[i] + '"]')) { reste--; continue; }
      e = d.createElement('link'); e.rel = 'stylesheet'; e.href = 'dist/' + fs[i];
      e.setAttribute('data-paquet', fs[i]); e.setAttribute('data-rang', String(TH.r[fs[i]] || 0));
      e.onload = function () { if (--reste === 0) poser(); };
      e.onerror = function () { if (this.parentNode) this.parentNode.removeChild(this); }; // l'appli réessaiera
      // après app.css (thèmes en dernier, comme core/paquets.js) ; app.css pas encore lue : en fin de tête
      ancre = d.querySelectorAll('link[data-paquet]'); ancre = ancre.length ? ancre[ancre.length - 1] : d.querySelector('link[rel="stylesheet"][href$="app.css"]');
      if (ancre && ancre.parentNode) ancre.parentNode.insertBefore(e, ancre.nextSibling); else d.head.appendChild(e);
    }
    if (!reste) poser();
  }
  // 3.2 (lot 9, VP44) : chargement qui traîne (plus de 0,4 s) : runes qui se tracent et citation de la campagne (gardée
  // par la couverture, seulement si une session est probable) ; rien si l'appli a déjà dessiné son premier écran
  if (w.setTimeout) w.setTimeout(runes, 400);
  function runes() {
    try {
      var b = d.querySelector('#amorce') || d.querySelector('#view > .booting'), c = null, dv = null, fixe, st, p, q, sm, k, svg = '';
      if (!b || b.getAttribute('data-runes')) return;
      try { if (JSON.parse(localStorage.getItem('gdg.session'))) c = JSON.parse(localStorage.getItem('gdg.citation')); dv = JSON.parse(localStorage.getItem('gdg.device')); } catch (x) { /* stockage indisponible */ }
      fixe = !!(dv && (dv.motion === 'none' || dv.motion === 'reduced')) || !!(w.matchMedia && w.matchMedia('(prefers-reduced-motion: reduce)').matches);
      b.setAttribute('data-runes', fixe ? 'fixe' : 'anime');
      st = d.createElement('style');
      st.textContent = ${JSON.stringify(RUNES_CSS)};
      b.appendChild(st);
      for (k = 0; k < RUNES.length; k++) svg += '<svg viewBox="0 0 24 32"><path d="' + RUNES[k] + '"/></svg>';
      p = d.createElement('div'); p.className = 'gdg-runes'; p.setAttribute('aria-hidden', 'true'); p.innerHTML = svg;
      b.appendChild(p);
      if (c && c.q) {
        q = d.createElement('p'); q.className = 'gdg-cit'; q.textContent = String(c.q).slice(0, 240);
        if (c.author) { sm = d.createElement('small'); sm.textContent = String(c.author).slice(0, 80); q.appendChild(sm); }
        b.appendChild(q);
      }
      w.__gdgRunes = { at: Date.now(), fixe: fixe, citation: !!(c && c.q) };
    } catch (e) { /* l'appli arrive de toute façon */ }
  }
  if (/[?&]mock(=|&|$)/.test(location.search) || typeof fetch !== 'function') return;
  try { l = JSON.parse(localStorage.getItem('gdg.lang')); sess = !!JSON.parse(localStorage.getItem('gdg.session')); } catch (e) { /* stockage indisponible */ }
  if (!T[l]) {
    l = 'fr'; ls = navigator.languages || [navigator.language || 'fr'];
    for (i = 0; i < ls.length; i++) { s = String(ls[i]).slice(0, 2).toLowerCase(); if (T[s]) { l = s; break; } }
  }
  var a = { lang: l, pret: {}, me: fetch('/api/me', { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }) };
  a.me.catch(function () {});
  function texte(f) { if (f) { a.pret['dist/' + f] = fetch('dist/' + f); a.pret['dist/' + f].catch(function () {}); } }
  function lien(rel, f, as) { var e = d.createElement('link'); e.rel = rel; e.href = 'dist/' + f; if (as) e.as = as; d.head.appendChild(e); }
  texte(T[l]);
  h = String(location.hash || '').replace(/^#\\/?/, '').split(/[/?]/)[0];
  if (sess || (h && !/^(${publics.join('|') || '-'})$/.test(h))) {
    for (i = 0; i < N.js.length; i++) lien('modulepreload', N.js[i]);
    for (i = 0; i < N.css.length; i++) lien('preload', N.css[i], 'style');
    texte(N.textes[l]);
  }
  w.__gdgAmorce = a;
})();
`;
}

/**
 * Place la balise de l'amorce en tête de page, juste après le titre : demandée avant les polices et les feuilles (en
 * HTTP/1.1, six connexions par serveur : elle ne doit pas attendre derrière elles) ; async, elle ne bloque rien.
 * Remplace celle d'un assemblage précédent.
 */
export function amorceHtml(html, fichier, prefix = 'dist/') {
  const sans = html.replace(/<script src="[^"]*amorce-[^"]*" async><\/script>\n?/, '');
  const ancre = sans.match(/<\/title>\n?/);
  if (!ancre) throw new Error('index.html : balise <title> introuvable.');
  const at = ancre.index + ancre[0].length;
  return `${sans.slice(0, at)}<script src="${prefix}${fichier}" async></script>\n${sans.slice(at)}`;
}

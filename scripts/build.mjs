#!/usr/bin/env node
// Assemble le client web :
//   - génère web/src/views/index.js et web/src/widgets/index.js (auto-enregistrement : chaque fichier *.js
//     ou dossier contenant index.js ; les noms commençant par « _ » sont ignorés) ; une vue qui déclare
//     « export const lazy = { … } » est chargée à la demande (2.7 : voir scripts/paquets.mjs) ;
//   - web/src/main.js → web/dist/app.js + web/dist/chunks/*.js (esbuild : ESM découpé, minifié, cartes des sources) :
//     le socle (tout ce que main.js importe) et un morceau par vue chargée à la demande, noms à empreinte ;
//   - web/src/themes/base.css + thèmes → web/dist/app.css (concaténés puis minifiés) ;
//   - web/dist/index.html (web/index.html + préchargement des morceaux du socle), web/dist/build.json (version,
//     fichiers à mettre en cache hors ligne) et les versions précompressées .br / .gz (sauf --dev et --watch) ;
//   - copie les données SRD (dossier SRD_SRC, facultatif) vers web/data/ si elles ont changé ;
//   - 3.1 : vues MCP Apps du connecteur Claude → web/dist/mcp-apps/<vue>.html (scripts/mcp-apps.mjs).
// Usage : node scripts/build.mjs [--watch] [--dev (sans minification ni précompression)]
//   GDG_META=<fichier> : écrit la carte d'esbuild (metafile), pour voir ce que contient chaque morceau
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import { lazyMeta, isPublicView, registryCode, noyauCode, socleImport, optionnels, dynamicTargets, analyser, indexHtml, precompress, dropCompressed, staleChunks } from './paquets.mjs';
import { ecrire as ecrireVuesMcp } from './mcp-apps.mjs';
import { APPARENCE_DEFAUT } from '../shared/apparences.js';
import { SOCLE, NOYAU as Z_NOYAU, zonesDesFichiers, morceauxAuGeste, nomDeZone, rangerTextes, clesHorsClient, HORS_CLIENT, rangerStyles, classeur, decouperFeuilles, cooccurrence, classesExigees, themesDe, aDesReglesCommunes, themeParDefaut, manifesteHtml, amorceCode, amorceHtml } from './decoupage.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'web');
const SRC = path.join(WEB, 'src');
// GDG_DIST : dossier de sortie (par défaut web/dist) — permet à plusieurs développeurs d'assembler en parallèle
const DIST = process.env.GDG_DIST ? path.resolve(process.env.GDG_DIST) : path.join(WEB, 'dist');
const DATA = path.join(WEB, 'data');
// SRD_SRC : dossier source facultatif des données SRD à recopier dans web/data (versionnées dans le dépôt)
const SRD_SRC = process.env.SRD_SRC || '';
const WATCH = process.argv.includes('--watch');
const DEV = process.argv.includes('--dev');
const log = (...a) => console.log(`[build ${new Date().toLocaleTimeString('fr-FR')}]`, ...a);

const writeIfChanged = (file, content) => {
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === content) return false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return true;
};

/** Vues chargées à la demande (fichiers), relevées par genRegistry('views') ; lues par l'assemblage JS. */
let LAZY_FILES = [];
/** 3.0 (UX13) : vues publiques chargées à la demande (écran de table) : elles n'importent pas le noyau de campagne. */
let PUBLIC_LAZY = [];
/** 3.0 (UX13) : identifiant de chaque vue → zone (socle, noyau, ou elle-même si chargée à la demande) : classes view-<id>. */
let VIEW_ZONES = [];
/** 3.0 (UX13) : identifiants des écrans publics (« auth: false ») : l'amorce ne précharge pas le noyau pour eux. */
let PUBLIC_IDS = [];
/** 4.0 (poids-3) : modules du tableau de bord à la demande (sources relatifs à la racine) : leurs textes arrivent avec eux. */
let WIDGETS_LAZY = [];
/** Identifiant d'une vue d'après son source (« id: '…' » au premier niveau), ou le nom du fichier. */
function viewIdOf(it) {
  if (it.lazy) return /\bid:\s*'([^']+)'/.exec(it.lazy)?.[1] || null;
  const src = fs.readFileSync(it.file, 'utf8');
  return /^export default \{[^\n]*?\bid:\s*'([^']+)'/m.exec(src)?.[1] || /^\s{2}id:\s*'([^']+)'/m.exec(src)?.[1] || path.basename(it.file, '.js');
}
/** Noyau de campagne (3.0, UX13) : chargé après la connexion ; il importe src/views/_noyau.js (généré) et les modules. */
const NOYAU = path.join(SRC, 'noyau.js');

/** Registre auto-généré d'un dossier (views ou widgets). Les vues qui déclarent « export const lazy » sont chargées à la demande. */
function genRegistry(dir) {
  const abs = path.join(SRC, dir);
  fs.mkdirSync(abs, { recursive: true });
  const paths = fs.readdirSync(abs, { withFileTypes: true })
    .filter((d) => !d.name.startsWith('_') && !d.name.startsWith('.'))
    .map((d) => (d.isDirectory() ? (fs.existsSync(path.join(abs, d.name, 'index.js')) ? `./${d.name}/index.js` : null) : d.name.endsWith('.js') && d.name !== 'index.js' ? `./${d.name}` : null))
    .filter(Boolean).sort();
  const items = paths.map((p) => {
    const file = path.join(abs, p);
    // 4.0 (poids-2) : un module du tableau de bord qui déclare « export const lazy » (catalogue, cadre) est chargé à la
    // demande, comme une vue (core/app.js loadWidget)
    if (dir !== 'views') return { path: p, file, lazy: lazyMeta(fs.readFileSync(file, 'utf8'), `src/${dir}/${p.slice(2)}`)?.text || null };
    const source = fs.readFileSync(file, 'utf8');
    const found = lazyMeta(source, `src/${dir}/${p.slice(2)}`);
    // 3.0 (UX13) : écran public (« auth: false ») → socle ; autre écran ordinaire → noyau de campagne
    const pub = found ? found.meta.auth === false : isPublicView(source);
    return { path: p, lazy: found ? found.text : null, file, public: pub, noyau: !found && !pub };
  });
  if (dir === 'views') {
    VIEW_ZONES = items.map((it) => [viewIdOf(it), it.lazy ? lazyMeta(fs.readFileSync(it.file, 'utf8')).meta.id : it.public ? SOCLE : Z_NOYAU]).filter(([id]) => id);
    LAZY_FILES = items.filter((it) => it.lazy).map((it) => it.file);
    PUBLIC_LAZY = items.filter((it) => it.lazy && it.public).map((it) => it.file);
    PUBLIC_IDS = items.filter((it) => it.public).map(viewIdOf).filter(Boolean).sort();
    const n = items.filter((it) => it.noyau).length;
    if (writeIfChanged(path.join(abs, '_noyau.js'), noyauCode(items))) log(`src/views/_noyau.js : ${n} écran(s) du noyau de campagne`);
  }
  if (dir === 'widgets') WIDGETS_LAZY = items.filter((it) => it.lazy).map((it) => path.relative(ROOT, it.file).split(path.sep).join('/'));
  if (writeIfChanged(path.join(abs, 'index.js'), registryCode(dir, items))) log(`src/${dir}/index.js : ${items.length} entrée(s), dont ${items.filter((it) => it.lazy).length} à la demande`);
  return items.length;
}

/** Traductions par module : src/i18n/parts/*.js exportent { fr: {...}, en: {...} } ; fusionnées par core/i18n.js. */
function genI18nParts() {
  const dir = path.join(SRC, 'i18n', 'parts');
  fs.mkdirSync(dir, { recursive: true });
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('_') && f !== 'index.js').sort();
  const out = `// Généré par scripts/build.mjs : ne pas modifier à la main.\n// Chaque fichier de src/i18n/parts/ exporte par défaut { fr: {...}, en: {...} } (mêmes clés).\n`
    + files.map((f, i) => `import p${i} from './${f}';`).join('\n') + (files.length ? '\n' : '')
    + `\nexport default [${files.map((_, i) => `p${i}`).join(', ')}];\n`;
  if (writeIfChanged(path.join(dir, 'index.js'), out)) log(`src/i18n/parts/index.js : ${files.length} fichier(s)`);
  return files.length;
}

/** Dictionnaires par langue : dist/i18n-fr.json et dist/i18n-en.json (le client ne télécharge que le sien, par /lang/<langue>.json).
 *  La clé __build porte la version de l'appli qui les a produits : le client repère ainsi un dictionnaire d'une autre version. */
async function buildI18n(version) {
  const stamp = `?t=${Date.now()}`;
  const load = async (rel) => (await import(pathToFileURL(path.join(SRC, rel)).href + stamp)).default;
  const out = { fr: { ...(await load('i18n/fr.js')) }, en: { ...(await load('i18n/en.js')) } };
  const dir = path.join(SRC, 'i18n', 'parts');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js') && !x.startsWith('_') && x !== 'index.js').sort()) {
    const p = await load(`i18n/parts/${f}`);
    Object.assign(out.fr, p.fr || {}); Object.assign(out.en, p.en || {});
  }
  fs.mkdirSync(DIST, { recursive: true });
  // dictionnaires complets : /lang/<langue>.json (clients d'une version précédente pendant une mise à jour, repli d'une
  // clé introuvable) ; 3.0 (UX13) : l'appli lit d'abord les textes de chaque zone (decouperTextes)
  for (const l of ['fr', 'en']) writeIfChanged(path.join(DIST, `i18n-${l}.json`), JSON.stringify({ __build: version, ...out[l] }));
  return { fr: Object.keys(out.fr).length, en: Object.keys(out.en).length, dicts: out };
}

/** Empreinte courte d'un contenu (noms des fichiers à empreinte de dist/chunks). */
const empreinte = (txt) => crypto.createHash('sha256').update(txt).digest('base64url').replace(/[-_]/g, '').slice(0, 8).toUpperCase();
/** Écrit dist/chunks/<nom>-<empreinte>.<ext> ; rend le chemin relatif à dist. */
function ecrireMorceau(nom, ext, contenu) {
  const rel = `chunks/${nom}-${empreinte(contenu)}.${ext}`;
  writeIfChanged(path.join(DIST, rel), contenu);
  return rel;
}

/** Sources du client lues par esbuild (pour ranger textes et styles). */
function sourcesDe(metafile) {
  const out = new Map();
  for (const f of Object.keys(metafile.inputs)) {
    if (!/\.m?js$/.test(f)) continue;
    const abs = path.resolve(process.cwd(), f);
    if (fs.existsSync(abs)) out.set(path.relative(process.cwd(), abs).split(path.sep).join('/'), fs.readFileSync(abs, 'utf8'));
  }
  return out;
}

/** 4.3 (cure du socle) : sources des vues MCP Apps (web/src/mcp-apps, assemblées à part : scripts/mcp-apps.mjs). */
function sourcesMcpApps() {
  const dir = path.join(SRC, 'mcp-apps');
  const out = new Map();
  if (!fs.existsSync(dir)) return out;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js')).sort()) out.set(`web/src/mcp-apps/${f}`, fs.readFileSync(path.join(dir, f), 'utf8'));
  return out;
}

/** 3.0 (UX13) : textes d'interface par zone (socle, noyau, vue à la demande), un fichier à empreinte par langue et zone. */
const TEXTES_PARTAGES = 4;
/** 4.0 (poids-3) : une zone de textes au geste plus petite (textes français) reste dans le noyau : pas de requête pour si peu. */
const TEXTES_GESTE_MIN = 1024;
function decouperTextes(dicts, sources, zones) {
  // 4.0 (poids) : une clé lue par quelques vues seulement (au plus TEXTES_PARTAGES) part avec chacune d'elles
  const { parZone } = rangerTextes(Object.keys(dicts.fr), sources, zones, { partage: TEXTES_PARTAGES });
  // 4.3 (cure du socle) : les clés que seules les vues MCP Apps lisent (textes en ligne dans leurs pages) quittent le
  // socle pour une zone à part, qu'aucun écran ne demande (le dictionnaire complet les garde)
  const hors = clesHorsClient(parZone.get(SOCLE) || [], sources, sourcesMcpApps());
  if (hors.size) {
    parZone.set(SOCLE, parZone.get(SOCLE).filter((k) => !hors.has(k)));
    parZone.set(HORS_CLIENT, [...hors]);
  }
  // 4.0 (poids-3) : zones des morceaux chargés au geste (« geste:<chemin> ») ; les plus petites rejoignent le noyau
  const octets = (cles) => Buffer.byteLength(JSON.stringify(Object.fromEntries(cles.filter((k) => k in dicts.fr).map((k) => [k, dicts.fr[k]]))));
  for (const [zone, cles] of [...parZone]) {
    if (!zone.startsWith('geste:') || octets(cles) >= TEXTES_GESTE_MIN) continue;
    parZone.delete(zone);
    if (!parZone.has(Z_NOYAU)) parZone.set(Z_NOYAU, []);
    const noyau = parZone.get(Z_NOYAU);
    const deja = new Set(noyau);
    for (const k of cles) if (!deja.has(k)) noyau.push(k);
  }
  const textes = { fr: {}, en: {} };
  const compte = {};
  for (const [zone, cles] of parZone) {
    compte[zone] = cles.length;
    for (const l of ['fr', 'en']) {
      const part = {};
      for (const k of cles) if (k in dicts[l]) part[k] = dicts[l][k];
      textes[l][zone] = ecrireMorceau(`i18n-${l}-${nomDeZone(zone)}`, 'json', JSON.stringify(part));
    }
  }
  return { textes, compte };
}

/**
 * CSS : base.css d'abord, puis les styles des écrans (src/styles/*.css), puis chaque thème (ordre alphabétique).
 * 3.0 (UX13) : app.css ne garde que base.css, les feuilles communes (rangerStyles : règles globales, classes du socle ou
 * introuvables) et le thème de web/index.html ; les feuilles propres au noyau de campagne ou à une vue à la demande, et
 * chaque autre thème, vont dans dist/chunks (à empreinte), chargés avec leur zone (web/src/core/paquets.js). L'ordre
 * d'origine est gardé (rang de chaque fichier dans le manifeste) : une feuille chargée plus tard s'insère à sa place.
 */
async function buildCss({ sources, zones, vues }) {
  const dir = path.join(SRC, 'themes');
  const sdir = path.join(SRC, 'styles');
  fs.mkdirSync(sdir, { recursive: true });
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.css') && f !== 'base.css').sort();
  const styles = fs.readdirSync(sdir).filter((f) => f.endsWith('.css') && !f.startsWith('_')).sort();
  const base = fs.readFileSync(path.join(dir, 'base.css'), 'utf8');
  const lire = (d, f) => fs.readFileSync(path.join(d, f), 'utf8');
  const rang = new Map(); // fichier source → rang d'origine
  let n = 1;
  for (const f of styles) rang.set(`styles/${f}`, n++);
  for (const f of files) rang.set(f, n++);
  const zoneStyle = rangerStyles(styles.map((f) => ({ nom: f, css: lire(sdir, f) })), base, sources, zones, vues);
  const parDefaut = themeParDefaut(fs.readFileSync(path.join(WEB, 'index.html'), 'utf8'));
  const themesFichier = new Map(files.map((f) => [f, themesDe(lire(dir, f))]));
  // dans app.css : le thème du premier affichage, et tout fichier dont une règle vaut sans classe de thème (valeurs
  // par défaut de clair.css), pour garder la cascade d'avant le découpage
  const communes = new Set(files.filter((f) => aDesReglesCommunes(lire(dir, f))));
  const commun = (f) => !parDefaut || communes.has(f) || themesFichier.get(f).includes(parDefaut);
  const mini = async (css) => (DEV ? css : (await esbuild.transform(css, { loader: 'css', minify: true, target: ['chrome100', 'safari15.4', 'firefox110'] })).code);
  // 4.0 (socle-v4) : apparences (styles/apparences) : les jetons communs (socle.css) et ceux de l'apparence par défaut vont
  // dans app.css juste après base.css ; chaque autre fichier (jetons d'une autre apparence, feuilles de personnalité
  // <id>-perso.css) est un morceau à empreinte, posé par core/theme.js avec son apparence (manifeste « apparences »)
  const adir = path.join(sdir, 'apparences');
  const afichiers = fs.existsSync(adir) ? fs.readdirSync(adir).filter((f) => f.endsWith('.css') && !f.startsWith('_')).sort() : [];
  const dansApp = ['socle.css', `${APPARENCE_DEFAUT}.css`].filter((f) => afichiers.includes(f));
  // composants communs (composants.css) : à la fin d'app.css, après les feuilles communes des écrans
  // 4.0 (apparences-a) : mécanismes communs des apparences (traitements de bloc, héros, portrait généré, gestes) après eux ;
  // 4.0 premium (premium-socle) : la couche de correspondance (anciens noms → rôles du contrat) tout à la fin
  const finApp = ['composants.css', 'ecrans.css', 'traitements.css', 'correspondance.css'].filter((f) => afichiers.includes(f));
  // 4.0 (poids) : les feuilles communes perdent leurs règles propres au noyau ou à une vue (decouperFeuilles : feuille
  // « tôt » de la zone, posée juste après app.css, avec des copies des règles qui pourraient lui disputer une propriété ;
  // une règle dont les copies coûteraient plus qu'elle ne pèse reste dans app.css)
  const ordre = [
    { nom: 'base.css', css: base },
    ...dansApp.map((f) => ({ nom: `styles/apparences/${f}`, css: lire(adir, f) })),
    ...styles.filter((f) => zoneStyle.get(f) === SOCLE).map((f) => ({ nom: `styles/${f}`, css: lire(sdir, f), decoupable: true })),
    ...files.filter(commun).map((f) => ({ nom: f, css: lire(dir, f) })),
    ...finApp.map((f) => ({ nom: `styles/apparences/${f}`, css: lire(adir, f), fin: true })),
  ];
  // web/index.html compte comme du code du socle (squelette de la coquille, affiché avant tout module)
  const sourcesSocle = new Map([...sources, ['web/index.html', fs.readFileSync(path.join(WEB, 'index.html'), 'utf8')]]);
  // composants : classes stylées par base.css et les feuilles communes des apparences (toujours supposées présentes ensemble)
  const generiques = new Set([base, ...[...dansApp, ...finApp].map((f) => lire(adir, f))].flatMap((css) => [...classesExigees(css)]));
  const dec = decouperFeuilles(ordre, classeur(base, sourcesSocle, zones, vues, { baseExigee: true }), cooccurrence(sourcesSocle, generiques));
  const parts = (fin) => ordre.filter((x) => !!x.fin === fin).map((x) => `/* ${x.nom} */\n${dec.reste.get(x.nom) ?? x.css}`).join('\n');
  const out = await mini(parts(false));
  fs.mkdirSync(DIST, { recursive: true });
  writeIfChanged(path.join(DIST, 'app.css'), out);
  // 4.0 (poids) : feuilles de fin (composants, écrans, traitements, correspondance) : un second fichier du socle, posé
  // par index.html juste après app.css (rang 0.5) ; les feuilles tôt des zones se glissent entre les deux
  const fin = ecrireMorceau('app-fin', 'css', await mini(parts(true)));
  // feuilles par zone (noyau, vue) : réunies dans l'ordre d'origine ; rang = celui de leur première feuille
  const zonesCss = {};
  const rangs = { [fin]: 0.5 };
  const parZone = new Map();
  for (const f of styles) { const z = zoneStyle.get(f); if (z !== SOCLE) { if (!parZone.has(z)) parZone.set(z, []); parZone.get(z).push(f); } }
  // 4.0 (poids) : feuille « tôt » d'une zone (règles sorties des feuilles communes) : rang < 1, juste après app.css et
  // avant toute autre feuille de zone (noyau d'abord, puis la vue : l'ordre que decouperFeuilles a vérifié)
  for (const [z, css] of dec.tot) {
    const rel = ecrireMorceau(z === Z_NOYAU ? 'noyau-tot' : `vue-${z}-tot`, 'css', await mini(css));
    (zonesCss[z] ??= []).push(rel);
    rangs[rel] = z === Z_NOYAU ? 0.1 : 0.2;
  }
  for (const [z, liste] of parZone) {
    const rel = ecrireMorceau(z === Z_NOYAU ? 'noyau' : `vue-${z}`, 'css', await mini(liste.map((f) => `/* styles/${f} */\n` + lire(sdir, f)).join('\n')));
    (zonesCss[z] ??= []).push(rel);
    rangs[rel] = rang.get(`styles/${liste[0]}`);
  }
  // thèmes : un fichier par fichier de src/themes (thème ou famille), sauf celui du premier affichage (dans app.css)
  const themes = {};
  for (const f of files) {
    const ids = themesFichier.get(f);
    if (commun(f)) { for (const id of ids) themes[id] ??= []; continue; }
    const rel = ecrireMorceau(`theme-${f.replace(/\.css$/, '')}`, 'css', await mini(`/* ${f} */\n` + lire(dir, f)));
    rangs[rel] = rang.get(f);
    for (const id of ids) (themes[id] ??= []).push(rel);
  }
  const apparences = {};
  let ra = 100000;
  for (const f of afichiers.filter((x) => !dansApp.includes(x) && !finApp.includes(x))) {
    const id = f.replace(/-perso\.css$|\.css$/, '');
    const rel = ecrireMorceau(`apparence-${f.replace(/\.css$/, '')}`, 'css', await mini(`/* styles/apparences/${f} */\n` + lire(adir, f)));
    rangs[rel] = f.endsWith('-perso.css') ? ra + 1000 : ra; ra++;
    (apparences[id] ??= []).push(rel);
  }
  const autres = [fin, ...Object.values(zonesCss).flat(), ...new Set(Object.values(themes).flat()), ...Object.values(apparences).flat()];
  let octetsAutres = 0;
  for (const f of autres) if (f !== fin) octetsAutres += fs.statSync(path.join(DIST, f)).size;
  return {
    themes: files.filter((f) => !commun(f)).length, bytes: out.length + fs.statSync(path.join(DIST, fin)).size, fin, zones: zonesCss, rangs, themesCss: themes, apparences, fichiers: autres,
    regles: { sorties: dec.sorties, copiees: dec.copiees, sortis: dec.octets.sortis, copies: dec.octets.copies },
    feuilles: { socle: styles.filter((f) => zoneStyle.get(f) === SOCLE).length, ailleurs: styles.length - styles.filter((f) => zoneStyle.get(f) === SOCLE).length },
    octetsAutres,
  };
}

/** 3.0 (VP11) : thèmes du mode « Automatique » (AUTO de core/theme.js), pour l'amorce ; null s'ils sont introuvables. */
function autoThemes() {
  const m = /export const AUTO = \{\s*light:\s*'([\w-]+)',\s*dark:\s*'([\w-]+)'\s*\}/.exec(fs.readFileSync(path.join(SRC, 'core', 'theme.js'), 'utf8'));
  return m ? { light: m[1], dark: m[2] } : null;
}

/** Données SRD : copie des JSON de Tobin HQ (seulement s'ils ont changé). */
function copyData() {
  if (!SRD_SRC || !fs.existsSync(SRD_SRC)) { if (!fs.existsSync(DATA)) log(`attention : pas de données SRD (${SRD_SRC} introuvable)`); return 0; }
  fs.mkdirSync(DATA, { recursive: true });
  let n = 0;
  for (const f of fs.readdirSync(SRD_SRC).filter((x) => x.endsWith('.json'))) {
    const a = path.join(SRD_SRC, f), b = path.join(DATA, f);
    const sa = fs.statSync(a);
    if (fs.existsSync(b)) { const sb = fs.statSync(b); if (sb.size === sa.size && sb.mtimeMs >= sa.mtimeMs) continue; }
    fs.copyFileSync(a, b); n++;
  }
  if (n) log(`données SRD : ${n} fichier(s) copié(s) vers web/data/`);
  return n;
}

/** Empreinte des sources (sert de version au service worker). */
function sourceHash() {
  const h = crypto.createHash('sha256');
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else h.update(e.name).update(fs.readFileSync(p)); } };
  walk(SRC);
  for (const f of ['index.html', 'sw.js', 'manifest.webmanifest']) if (fs.existsSync(path.join(WEB, f))) h.update(fs.readFileSync(path.join(WEB, f)));
  const shared = path.join(ROOT, 'shared');
  if (fs.existsSync(shared)) walk(shared);
  return h.digest('hex').slice(0, 12);
}

/**
 * @param {string} version
 * @returns {import('esbuild').BuildOptions}
 */
function jsOptions(version) {
  return {
    entryPoints: [path.join(SRC, 'main.js')],
    outdir: DIST, entryNames: 'app', chunkNames: 'chunks/[name]-[hash]',
    bundle: true, splitting: true, format: 'esm', platform: 'browser', target: ['es2022', 'safari15.4'],
    minify: !DEV, sourcemap: true, legalComments: 'none', charset: 'utf8', logLevel: 'warning', metafile: true,
    define: { __BUILD__: JSON.stringify(version) },
    plugins: [optionnels(), socleImport(path.join(SRC, 'main.js'), [...LAZY_FILES, ...dynamicTargets(SRC)], {
      noyau: NOYAU,
      // l'écran de table (public) et le faux serveur de la démo (core/mock.js) n'ont pas besoin du noyau de campagne
      sansNoyau: [...PUBLIC_LAZY, ...dynamicTargets(SRC).filter((f) => path.relative(SRC, f).startsWith(`core${path.sep}`))],
    })],
  };
}

async function buildAll() {
  const t0 = Date.now();
  const nv = genRegistry('views');
  const nw = genRegistry('widgets');
  genI18nParts();
  copyData();
  const version = sourceHash();
  const [res, dicts] = await Promise.all([esbuild.build(jsOptions(version)), buildI18n(version)]);
  const pk = analyser(res.metafile, { dist: DIST, root: process.cwd(), lazyFiles: LAZY_FILES, noyauFile: NOYAU });
  // GDG_META=<fichier> : carte d'esbuild (contenu de chaque morceau), pour étudier ce qui pèse dans le socle
  if (process.env.GDG_META) fs.writeFileSync(process.env.GDG_META, JSON.stringify(res.metafile));
  for (const x of pk.lazyInSocle) log(`attention : la vue ${x.file} est déclarée à la demande mais reste dans le socle (importée par ${x.by.join(', ') || '?'})`);
  // 3.0 (UX13) : textes et feuilles de style rangés dans les zones du JavaScript (socle, noyau, vues à la demande)
  const zones = zonesDesFichiers(res.metafile, { dist: DIST, root: process.cwd(), pk });
  const sources = sourcesDe(res.metafile);
  const vues = new Map(VIEW_ZONES);
  const css = await buildCss({ sources, zones, vues });
  // 4.0 (poids-3) : les textes d'un morceau chargé au geste depuis le socle ou le noyau (modules du tableau de bord,
  // parcours de la fiche… : chargerAuGeste de core/i18n.js) arrivent avec lui ; ses feuilles restent celles du noyau
  const gestes = new Set([...WIDGETS_LAZY, ...morceauxAuGeste(sources).keys()]);
  const tx = decouperTextes(dicts.dicts, sources, zonesDesFichiers(res.metafile, { dist: DIST, root: process.cwd(), pk, gestes }));
  const nGestes = Object.keys(tx.textes.fr).filter((z) => z.startsWith('geste:')).length;
  const textFiles = [...Object.values(tx.textes.fr), ...Object.values(tx.textes.en)];
  // amorce : GET /api/me et les textes du socle lancés avant que le socle n'arrive (decoupage.mjs, amorceCode)
  const amorce = ecrireMorceau('amorce', 'js', amorceCode({ fr: tx.textes.fr[SOCLE], en: tx.textes.en[SOCLE] }, {
    js: pk.noyau?.files || [], css: css.zones[Z_NOYAU] || [],
    textes: { fr: tx.textes.fr[Z_NOYAU], en: tx.textes.en[Z_NOYAU] }, publics: PUBLIC_IDS,
  }, { fichiers: css.themesCss, rangs: css.rangs, auto: autoThemes() }));
  const gone = staleChunks(path.join(DIST, 'chunks'), [amorce, ...pk.files, ...css.fichiers, ...textFiles].filter((f) => f.startsWith('chunks/')).map((f) => f.slice('chunks/'.length)));
  if (gone.length) log(`dist/chunks : ${gone.length} fichier(s) d'un assemblage précédent retiré(s)`);
  // manifeste des paquets (dans index.html : aucune requête de plus) : ce que chaque zone demande, à précharger d'un coup
  const lazyCss = (id) => css.zones[id] || [];
  const manifeste = {
    v: 1,
    noyau: pk.noyau ? { js: pk.noyau.files, css: css.zones[Z_NOYAU] || [] } : null,
    vues: Object.fromEntries(pk.lazy.map((l) => [l.id, { js: [l.file, ...l.files.filter((f) => f !== l.file)], css: lazyCss(l.id) }])),
    themes: css.themesCss,
    apparences: css.apparences,
    rangs: css.rangs,
    textes: tx.textes,
  };
  writeIfChanged(path.join(DIST, 'index.html'), manifesteHtml(amorceHtml(indexHtml(fs.readFileSync(path.join(WEB, 'index.html'), 'utf8'), pk.preload, 'dist/', [{ f: css.fin, rang: css.rangs[css.fin] }]), amorce), manifeste));
  // fichiers mis en cache hors ligne par le service worker à son installation : le code, les feuilles et les thèmes ; les
  // textes de la langue utilisée sont préchargés par la page au calme (web/src/core/paquets.js), pas ceux de l'autre
  const files = [...new Set(['app.css', amorce, ...pk.files, ...css.fichiers])].sort();
  writeIfChanged(path.join(DIST, 'build.json'), JSON.stringify({
    version, builtAt: new Date().toISOString(), views: nv, widgets: nw,
    // 2.7 : fichiers du client (mis en cache hors ligne par le service worker à son installation), morceaux du socle
    // préchargés, vues à la demande ; 3.0 : noyau de campagne, textes par langue
    entry: pk.entry, files, preload: pk.preload, lazy: pk.lazy.map((l) => l.id), noyau: pk.noyau?.files || [],
    textes: { fr: Object.values(tx.textes.fr).sort(), en: Object.values(tx.textes.en).sort() },
  }, null, 2) + '\n');
  // 3.1 (lot 7, IA1) : vues MCP Apps du connecteur Claude (pages autonomes, dist/mcp-apps/<vue>.html, hors du cache hors ligne)
  const vuesMcp = await ecrireVuesMcp(DIST, { minify: !DEV, version });
  const compressible = [...files, ...textFiles, 'index.html', 'i18n-fr.json', 'i18n-en.json'].map((f) => path.join(DIST, f));
  let z = null;
  if (DEV || WATCH) dropCompressed(compressible);
  else z = await precompress(compressible);
  const lazyKo = pk.lazy.reduce((s, l) => s + l.octets, 0);
  const texteSocle = fs.statSync(path.join(DIST, tx.textes.fr.socle || tx.textes.fr[SOCLE] || 'i18n-fr.json')).size;
  log(`ok en ${Date.now() - t0} ms : socle ${(pk.socle.octets / 1024).toFixed(0)} Ko (${pk.socle.fichiers} fichier(s)), noyau ${((pk.noyau?.octets || 0) / 1024).toFixed(0)} Ko, ${pk.lazy.length} vue(s) à la demande ${(lazyKo / 1024).toFixed(0)} Ko, app.css et sa fin ${(css.bytes / 1024).toFixed(0)} Ko (${css.feuilles.socle} feuilles communes dont ${css.regles.sorties} règles sorties vers leur zone, ${(css.regles.sortis / 1024).toFixed(0)} Ko, ${css.regles.copiees} recopiées pour la cascade, ${(css.regles.copies / 1024).toFixed(0)} Ko ; ${css.feuilles.ailleurs} par écran, ${css.themes} thèmes à part : ${(css.octetsAutres / 1024).toFixed(0)} Ko), textes du socle ${(texteSocle / 1024).toFixed(0)} Ko (${tx.compte[SOCLE] || 0} / ${dicts.fr} clés, ${nGestes} zone(s) au geste), ${nv} vue(s), ${nw} module(s), ${vuesMcp.vues} vue(s) MCP Apps (${(vuesMcp.octets / 1024).toFixed(0)} Ko)${z ? `, précompressé ${(z.octets / 1024).toFixed(0)} → ${(z.br / 1024).toFixed(0)} Ko (Brotli)` : ''}, version ${version}`);
}

try {
  await buildAll();
} catch (e) {
  console.error(e.message || e);
  if (!WATCH) process.exit(1);
}

if (WATCH) {
  let timer = null, running = false, again = false;
  const rebuild = () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (running) { again = true; return; }
      running = true;
      try { await buildAll(); } catch (e) { console.error(e.message || e); }
      running = false;
      if (again) { again = false; rebuild(); }
    }, 80);
  };
  const ignore = (f) => !f || /(^|[\\/])index\.js$/.test(f) && /(views|widgets)/.test(f);
  fs.watch(SRC, { recursive: true }, (ev, f) => { if (!ignore(f)) rebuild(); });
  for (const extra of [path.join(ROOT, 'shared'), WEB]) {
    if (fs.existsSync(extra)) fs.watch(extra, { recursive: extra !== WEB }, (ev, f) => { if (f && !String(f).startsWith('dist') && !String(f).startsWith('src')) rebuild(); });
  }
  log('surveillance de web/src, web/*.html|sw.js et shared/ (Ctrl+C pour arrêter)');
}

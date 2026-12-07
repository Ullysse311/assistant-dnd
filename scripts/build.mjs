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
//   - copie les données SRD (dossier SRD_SRC, facultatif) vers web/data/ si elles ont changé.
// Usage : node scripts/build.mjs [--watch] [--dev (sans minification ni précompression)]
//   GDG_META=<fichier> : écrit la carte d'esbuild (metafile), pour voir ce que contient chaque morceau
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';
import { lazyMeta, registryCode, socleImport, dynamicTargets, analyser, indexHtml, precompress, dropCompressed, staleChunks } from './paquets.mjs';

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

/** Registre auto-généré d'un dossier (views ou widgets). Les vues qui déclarent « export const lazy » sont chargées à la demande. */
function genRegistry(dir) {
  const abs = path.join(SRC, dir);
  fs.mkdirSync(abs, { recursive: true });
  const paths = fs.readdirSync(abs, { withFileTypes: true })
    .filter((d) => !d.name.startsWith('_') && !d.name.startsWith('.'))
    .map((d) => (d.isDirectory() ? (fs.existsSync(path.join(abs, d.name, 'index.js')) ? `./${d.name}/index.js` : null) : d.name.endsWith('.js') && d.name !== 'index.js' ? `./${d.name}` : null))
    .filter(Boolean).sort();
  const items = paths.map((p) => {
    if (dir !== 'views') return { path: p, lazy: null };
    const file = path.join(abs, p);
    const found = lazyMeta(fs.readFileSync(file, 'utf8'), `src/${dir}/${p.slice(2)}`);
    return { path: p, lazy: found ? found.text : null, file };
  });
  if (dir === 'views') LAZY_FILES = items.filter((it) => it.lazy).map((it) => it.file);
  if (writeIfChanged(path.join(abs, 'index.js'), registryCode(dir, items))) log(`src/${dir}/index.js : ${items.length} entrée(s)${dir === 'views' ? `, dont ${LAZY_FILES.length} à la demande` : ''}`);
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
  for (const l of ['fr', 'en']) writeIfChanged(path.join(DIST, `i18n-${l}.json`), JSON.stringify({ __build: version, ...out[l] }));
  return { fr: Object.keys(out.fr).length, en: Object.keys(out.en).length };
}

/** CSS : base.css d'abord, puis les styles des écrans (src/styles/*.css), puis chaque thème (ordre alphabétique). */
async function buildCss() {
  const dir = path.join(SRC, 'themes');
  const sdir = path.join(SRC, 'styles');
  fs.mkdirSync(sdir, { recursive: true });
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.css') && f !== 'base.css').sort();
  const styles = fs.readdirSync(sdir).filter((f) => f.endsWith('.css') && !f.startsWith('_')).sort();
  const parts = [
    `/* base.css */\n${fs.readFileSync(path.join(dir, 'base.css'), 'utf8')}`,
    ...styles.map((f) => `/* styles/${f} */\n` + fs.readFileSync(path.join(sdir, f), 'utf8')),
    ...files.map((f) => `/* ${f} */\n` + fs.readFileSync(path.join(dir, f), 'utf8')),
  ];
  const css = parts.join('\n');
  const out = DEV ? css : (await esbuild.transform(css, { loader: 'css', minify: true, target: ['chrome100', 'safari15.4', 'firefox110'] })).code;
  fs.mkdirSync(DIST, { recursive: true });
  writeIfChanged(path.join(DIST, 'app.css'), out);
  return { themes: files.length, bytes: out.length };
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
    plugins: [socleImport(path.join(SRC, 'main.js'), [...LAZY_FILES, ...dynamicTargets(SRC)])],
  };
}

async function buildAll() {
  const t0 = Date.now();
  const nv = genRegistry('views');
  const nw = genRegistry('widgets');
  genI18nParts();
  copyData();
  const version = sourceHash();
  const [css, res, dicts] = await Promise.all([buildCss(), esbuild.build(jsOptions(version)), buildI18n(version)]);
  const pk = analyser(res.metafile, { dist: DIST, root: process.cwd(), lazyFiles: LAZY_FILES });
  // GDG_META=<fichier> : carte d'esbuild (contenu de chaque morceau), pour étudier ce qui pèse dans le socle
  if (process.env.GDG_META) fs.writeFileSync(process.env.GDG_META, JSON.stringify(res.metafile));
  for (const x of pk.lazyInSocle) log(`attention : la vue ${x.file} est déclarée à la demande mais reste dans le socle (importée par ${x.by.join(', ') || '?'})`);
  const gone = staleChunks(path.join(DIST, 'chunks'), pk.files.filter((f) => f.startsWith('chunks/')).map((f) => f.slice('chunks/'.length)));
  if (gone.length) log(`dist/chunks : ${gone.length} fichier(s) d'un assemblage précédent retiré(s)`);
  writeIfChanged(path.join(DIST, 'index.html'), indexHtml(fs.readFileSync(path.join(WEB, 'index.html'), 'utf8'), pk.preload));
  const files = [...new Set(['app.css', ...pk.files])].sort();
  writeIfChanged(path.join(DIST, 'build.json'), JSON.stringify({
    version, builtAt: new Date().toISOString(), views: nv, widgets: nw,
    // 2.7 : fichiers du client (mis en cache hors ligne par le service worker à son installation), morceaux du socle
    // préchargés, vues à la demande
    entry: pk.entry, files, preload: pk.preload, lazy: pk.lazy.map((l) => l.id),
  }, null, 2) + '\n');
  const compressible = [...files, 'index.html', 'i18n-fr.json', 'i18n-en.json'].map((f) => path.join(DIST, f));
  let z = null;
  if (DEV || WATCH) dropCompressed(compressible);
  else z = await precompress(compressible);
  const lazyKo = pk.lazy.reduce((s, l) => s + l.octets, 0);
  log(`ok en ${Date.now() - t0} ms : socle ${(pk.socle.octets / 1024).toFixed(0)} Ko (${pk.socle.fichiers} fichier(s)), ${pk.lazy.length} vue(s) à la demande ${(lazyKo / 1024).toFixed(0)} Ko, app.css ${(css.bytes / 1024).toFixed(0)} Ko (${css.themes} thèmes), ${nv} vue(s), ${nw} module(s), ${dicts.fr} textes FR / ${dicts.en} EN${z ? `, précompressé ${(z.octets / 1024).toFixed(0)} → ${(z.br / 1024).toFixed(0)} Ko (Brotli)` : ''}, version ${version}`);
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

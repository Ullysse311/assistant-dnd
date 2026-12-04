#!/usr/bin/env node
// Assemble le client web :
//   - génère web/src/views/index.js et web/src/widgets/index.js (auto-enregistrement : chaque fichier *.js
//     ou dossier contenant index.js ; les noms commençant par « _ » sont ignorés) ;
//   - web/src/main.js → web/dist/app.js (esbuild : bundle ESM minifié + carte des sources) ;
//   - web/src/themes/base.css + thèmes → web/dist/app.css (concaténés puis minifiés) ;
//   - copie les données SRD (SRD_SRC, par défaut /home/claude/tobinhq/data) vers web/data/ si elles ont changé.
// Usage : node scripts/build.mjs [--watch] [--dev (sans minification)]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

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

/** Registre auto-généré d'un dossier (views ou widgets). */
function genRegistry(dir) {
  const abs = path.join(SRC, dir);
  fs.mkdirSync(abs, { recursive: true });
  const items = fs.readdirSync(abs, { withFileTypes: true })
    .filter((d) => !d.name.startsWith('_') && !d.name.startsWith('.'))
    .map((d) => (d.isDirectory() ? (fs.existsSync(path.join(abs, d.name, 'index.js')) ? `./${d.name}/index.js` : null) : d.name.endsWith('.js') && d.name !== 'index.js' ? `./${d.name}` : null))
    .filter(Boolean).sort();
  const name = (p, i) => `m${i}`;
  const out = `// Généré par scripts/build.mjs : ne pas modifier à la main.\n// Chaque fichier de src/${dir}/ (ou dossier avec index.js) exporte par défaut sa définition.\n`
    + items.map((p, i) => `import ${name(p, i)} from '${p}';`).join('\n') + (items.length ? '\n' : '')
    + `\nexport default [${items.map(name).join(', ')}];\n`;
  if (writeIfChanged(path.join(abs, 'index.js'), out)) log(`src/${dir}/index.js : ${items.length} entrée(s)`);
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

function jsOptions(version) {
  return {
    entryPoints: [path.join(SRC, 'main.js')],
    outfile: path.join(DIST, 'app.js'),
    bundle: true, format: 'esm', platform: 'browser', target: ['es2022', 'safari15.4'],
    minify: !DEV, sourcemap: true, legalComments: 'none', charset: 'utf8', logLevel: 'warning',
    define: { __BUILD__: JSON.stringify(version) },
  };
}

async function buildAll() {
  const t0 = Date.now();
  const nv = genRegistry('views');
  const nw = genRegistry('widgets');
  genI18nParts();
  copyData();
  const version = sourceHash();
  const [css, , dicts] = await Promise.all([buildCss(), esbuild.build(jsOptions(version)), buildI18n(version)]);
  const js = fs.statSync(path.join(DIST, 'app.js')).size;
  writeIfChanged(path.join(DIST, 'build.json'), JSON.stringify({ version, builtAt: new Date().toISOString(), views: nv, widgets: nw }, null, 2) + '\n');
  log(`ok en ${Date.now() - t0} ms : app.js ${(js / 1024).toFixed(0)} Ko, app.css ${(css.bytes / 1024).toFixed(0)} Ko (${css.themes} thèmes), ${nv} vue(s), ${nw} module(s), ${dicts.fr} textes FR / ${dicts.en} EN, version ${version}`);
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

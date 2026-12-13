// Découpage du client en paquets (2.7, chantier T2) : outils de scripts/build.mjs, sans dépendance, testés par
// test/web/paquets.test.js.
//
// - Une vue chargée à la demande déclare, sur une ligne, ce que la coquille doit savoir avant de la charger :
//     export const lazy = { id: 'carte', title: 'nav.carte', icon: 'map', nav: true, order: 34 };
//     export default { ...lazy, render, actions, … };
//   L'index généré (src/views/index.js) recopie cet objet et y ajoute load: () => import('./carte.js') ; une vue sans
//   « lazy » reste dans le premier paquet (rien à faire pour une vue nouvelle).
// - Le premier paquet (« socle ») réunit tout ce que main.js importe ; chaque vue à la demande importe main.js
//   (greffon esbuild) : le code commun reste ainsi dans UN morceau, que les vues à la demande réutilisent, au lieu d'être
//   éparpillé en dizaines de petits morceaux que la page devrait demander l'un après l'autre.
// - analyser() lit la carte d'esbuild (metafile) : fichiers à mettre en cache hors ligne, morceaux à précharger,
//   et vues à la demande qui finissent malgré tout dans le socle (importées par un écran ou un module du socle).
// - 3.0 (UX13, client trois fois plus léger) : le socle ne garde que la coquille et les écrans publics (connexion,
//   invitation, liens des courriels : « auth: false ») ; les autres écrans ordinaires forment le « noyau de campagne »
//   (src/views/_noyau.js, généré ; chargé par src/noyau.js après la connexion, ou tout de suite quand une session est
//   probable), et chaque vue à la demande importe aussi le noyau (greffon) pour que le code commun y reste en un morceau.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';

const LAZY_RE = /^export const lazy = (\{.*\});[ \t]*(?:\/\/.*)?$/m;

/**
 * Lit la déclaration « export const lazy = {…}; » d'une vue. Rend { text, meta } (texte littéral recopié dans l'index,
 * objet évalué sans aucun accès extérieur), null si la vue n'en a pas ; lève une erreur lisible si elle est invalide.
 */
// Chaînes, nombres finis, booléens, null, listes et objets de ces valeurs.
function simple(v) {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(simple);
  if (typeof v === 'object') return Object.values(v).every(simple);
  return false;
}

export function lazyMeta(source, file = 'vue') {
  const m = LAZY_RE.exec(source);
  if (!m) {
    if (/^export const lazy\b/m.test(source)) throw new Error(`${file} : « export const lazy = { … }; » doit tenir sur une seule ligne.`);
    return null;
  }
  let meta;
  try {
    // délai large : sur une machine chargée (construction de l'image pendant une mise à jour sur un petit serveur), créer
    // le premier contexte vm peut dépasser 50 ms et faisait échouer la construction (3.2, vu en répétition sous Docker)
    meta = vm.runInNewContext(`(${m[1]})`, Object.create(null), { timeout: 2000 });
  } catch (e) {
    throw new Error(`${file} : « export const lazy » doit être un objet littéral (chaînes, nombres, booléens, listes) : ${e.message}`);
  }
  if (!meta || typeof meta !== 'object' || Array.isArray(meta) || typeof meta.id !== 'string' || !meta.id) {
    throw new Error(`${file} : « export const lazy » doit être un objet avec un identifiant (id).`);
  }
  if (!simple(meta)) throw new Error(`${file} : « export const lazy » ne doit contenir que des valeurs simples.`);
  if ('load' in meta || 'render' in meta) throw new Error(`${file} : « export const lazy » ne porte ni load ni render.`);
  const left = navKeysOutside(source);
  if (left.length) throw new Error(`${file} : ${left.map((k) => `« ${k} »`).join(', ')} doi${left.length > 1 ? 'vent' : 't'} aller dans « export const lazy » (la navigation le lit avant le chargement de l’écran).`);
  // Copie ordinaire : l'objet évalué vient d'un autre « royaume » (vm).
  return { text: m[1], meta: JSON.parse(JSON.stringify(meta)) };
}

/** Champs d'une vue que la coquille lit avant de la charger (navigation, espaces, droits, mise en page). */
export const NAV_KEYS = ['id', 'scope', 'auth', 'layout', 'title', 'navTitle', 'icon', 'nav', 'order', 'roles', 'pinned', 'space', 'spaceAfter'];

/** Ligne sans ses groupes imbriqués ((…), […], {…}) ni ses chaînes : ne reste que le premier niveau. */
function topLevel(line) {
  let s = line.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`/g, "''");
  for (let prev = ''; prev !== s;) { prev = s; s = s.replace(/\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}/g, ''); }
  return s;
}

/**
 * Champs de navigation écrits directement dans « export default { … } » d'une vue à la demande (au premier niveau :
 * sur la ligne de « export default { » ou à deux espaces d'indentation) au lieu de « export const lazy » : avant le
 * chargement, la coquille ne les verrait pas (un onglet absent de son espace, par exemple).
 */
export function navKeysOutside(source) {
  const m = /^export default \{(.*)$/m.exec(source);
  if (!m) return [];
  const lines = [m[1], ...source.slice(m.index + m[0].length + 1).split('\n')];
  const found = [];
  for (const [i, line] of lines.entries()) {
    if (i > 0 && /^\}/.test(line)) break; // fin de l'objet
    if (i > 0 && !/^ {2}[A-Za-z_$.]/.test(line)) continue;
    const flat = topLevel(line);
    for (const k of NAV_KEYS) if (new RegExp(`(^\\s*|[{,]\\s*)${k}\\s*:`).test(flat) && !found.includes(k)) found.push(k);
    if (i === 0 && /\}\s*;?\s*$/.test(flat)) break; // objet sur une ligne
  }
  return found;
}

/**
 * Texte de l'index généré d'un dossier (views ou widgets). items : [{ path: './carte.js', lazy: texte littéral | null }].
 * Une entrée à la demande devient { ...meta, load: () => import('./carte.js') } : esbuild en fait un morceau à part.
 */
export function registryCode(dir, items) {
  const name = (i) => `m${i}`;
  items = items.filter((it) => !it.noyau);
  // 4.0 (poids-3) : un module du tableau de bord à la demande porte aussi son chemin (src) : ses textes ont leur zone
  // (zoneAuGeste de scripts/decoupage.mjs), demandée avec lui par core/app.js loadWidget
  const src = (it) => (dir === 'views' ? '' : ` src: '${dir}/${it.path.replace(/^\.\//, '')}',`);
  const lines = items.map((it, i) => (it.lazy
    ? `const ${name(i)} = { ...${it.lazy},${src(it)} load: () => import('${it.path}') };`
    : `import ${name(i)} from '${it.path}';`));
  const n = items.filter((it) => it.lazy).length;
  return `// Généré par scripts/build.mjs : ne pas modifier à la main.\n// Chaque fichier de src/${dir}/ (ou dossier avec index.js) exporte par défaut sa définition.\n`
    + (n ? `// ${n} ${dir === 'views' ? 'vue(s) chargée(s)' : 'module(s) chargé(s)'} à la demande (export const lazy = { … } : voir scripts/paquets.mjs).\n` : '')
    + lines.join('\n') + (items.length ? '\n' : '')
    + `\nexport default [${items.map((_, i) => name(i)).join(', ')}];\n`;
}

/**
 * Vue publique (3.0, UX13) : écran ouvert sans session (« auth: false » au premier niveau de « export default { … } » :
 * connexion, invitation, mot de passe oublié, liens des courriels). Elle reste dans le socle ; les autres vues
 * ordinaires vont au noyau de campagne.
 */
export function isPublicView(source) {
  const m = /^export default \{(.*)$/m.exec(source);
  if (!m) return false;
  const lines = [m[1], ...source.slice(m.index + m[0].length + 1).split('\n')];
  for (const [i, line] of lines.entries()) {
    if (i > 0 && /^\}/.test(line)) break;
    if (i > 0 && !/^ {2}[A-Za-z_$.]/.test(line)) continue;
    if (/(^\s*|[{,]\s*)auth\s*:\s*false\b/.test(topLevel(line))) return true;
    if (i === 0 && /\}\s*;?\s*$/.test(topLevel(line))) break;
  }
  return false;
}

/**
 * Texte du noyau de campagne généré (src/views/_noyau.js) : les vues ordinaires qui ne sont pas publiques, importées
 * statiquement (un seul morceau, chargé après la connexion par src/noyau.js).
 */
export function noyauCode(items) {
  const list = items.filter((it) => it.noyau);
  return `// Généré par scripts/build.mjs : ne pas modifier à la main.\n// Noyau de campagne (3.0, UX13) : les écrans ordinaires qui demandent une session, chargés ensemble après la connexion\n// (src/noyau.js). Les écrans publics (« auth: false ») restent dans le socle, les vues « export const lazy » à part.\n`
    + list.map((it, i) => `import m${i} from '${it.path}';`).join('\n') + (list.length ? '\n' : '')
    + `\nexport default [${list.map((_, i) => `m${i}`).join(', ')}];\n`;
}

/**
 * Modules chargés par un import('./…') écrit dans les sources (hors index généré des vues) : parcours lourds ouverts
 * depuis un écran du socle (montée de niveau, création guidée…). Relevés d'avance, pour un découpage stable.
 */
export function dynamicTargets(srcDir) {
  const out = new Set();
  const walk = (dir) => {
    for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, d.name);
      if (d.isDirectory()) { if (!d.name.startsWith('.')) walk(p); continue; }
      if (!d.name.endsWith('.js') || (d.name === 'index.js' && path.basename(dir) === 'views')) continue;
      for (const m of fs.readFileSync(p, 'utf8').matchAll(/\bimport\(\s*(['"])(\.{1,2}\/[^'"?]+)(\?optionnel)?\1\s*\)/g)) {
        const f = path.resolve(dir, m[2]);
        // module facultatif (« ?optionnel », greffon optionnels) : seulement s'il existe
        if (!m[3] || fs.existsSync(f)) out.add(f);
      }
    }
  };
  walk(srcDir);
  return [...out].sort();
}

/**
 * Greffon esbuild (3.0, lot 4) : `import('./module.js?optionnel')` charge le module s'il existe, sinon un module vide
 * (`export {}`). Sert aux appels d'un chantier vers le code d'un autre chantier pas encore intégré (test d'existence de
 * l'export à l'exécution : `typeof m.f === 'function'`), sans casser l'assemblage.
 */
export function optionnels() {
  return {
    name: 'gdg-optionnels',
    setup(build) {
      build.onResolve({ filter: /\?optionnel$/ }, (args) => {
        const f = path.resolve(args.resolveDir, args.path.replace(/\?optionnel$/, ''));
        return fs.existsSync(f) ? { path: f } : { path: args.path, namespace: 'gdg-optionnel' };
      });
      build.onLoad({ filter: /.*/, namespace: 'gdg-optionnel' }, () => ({ contents: 'export {};\n', loader: 'js' }));
    },
  };
}

/**
 * Greffon esbuild : chaque vue à la demande (et chaque module chargé par import()) importe main.js, pour que tout le
 * code commun reste dans le socle.
 */
export function socleImport(mainFile, lazyFiles, { noyau = null, sansNoyau = [] } = {}) {
  const set = new Set([...lazyFiles].map((f) => path.resolve(f)));
  const sans = new Set([...sansNoyau, ...(noyau ? [noyau] : [])].map((f) => path.resolve(f)));
  const spec = (from, to) => { const rel = path.relative(path.dirname(from), to).split(path.sep).join('/'); return JSON.stringify(rel.startsWith('.') ? rel : `./${rel}`); };
  return {
    name: 'gdg-socle',
    setup(build) {
      build.onLoad({ filter: /\.js$/ }, (args) => {
        const file = path.resolve(args.path);
        if (!set.has(file)) return null;
        const src = fs.readFileSync(args.path, 'utf8');
        // 3.0 (UX13) : une vue à la demande (non publique) importe aussi le noyau de campagne : le code qu'elle partage
        // avec les écrans ordinaires reste dans le morceau du noyau au lieu d'être éparpillé
        const head = `import ${spec(args.path, mainFile)};\n` + (noyau && !sans.has(file) ? `import ${spec(args.path, noyau)};\n` : '');
        return { contents: head + src, loader: 'js', resolveDir: path.dirname(args.path) };
      });
    },
  };
}

/**
 * Lecture de la carte d'esbuild. dist : dossier de sortie ; root : dossier depuis lequel esbuild a été lancé ;
 * lazyFiles : chemins des vues à la demande. Rend { entry, files, preload, socle: {octets, fichiers},
 * lazy: [{ id, file, octets }], lazyInSocle: [{ file, by }] } (chemins relatifs à dist, séparateur « / »).
 */
export function analyser(metafile, { dist, root = process.cwd(), lazyFiles = [], noyauFile = null }) {
  const rel = (k) => path.relative(dist, path.resolve(root, k)).split(path.sep).join('/');
  const outs = Object.entries(metafile.outputs).filter(([k]) => !k.endsWith('.map'));
  const byRel = new Map(outs.map(([k, v]) => [rel(k), v]));
  const entry = outs.find(([, v]) => v.entryPoint && /(^|[\\/])main\.js$/.test(v.entryPoint));
  if (!entry) throw new Error('Paquet d’entrée introuvable dans la carte d’esbuild.');
  const entryRel = rel(entry[0]);
  // socle : l'entrée et tout ce qu'elle importe statiquement (chargé avant le premier affichage)
  const socle = new Set();
  const walk = (r) => {
    if (socle.has(r)) return;
    socle.add(r);
    for (const i of byRel.get(r)?.imports || []) if (i.kind === 'import-statement') walk(rel(i.path));
  };
  walk(entryRel);
  const inSocle = new Map(); // fichier source → morceau du socle qui le contient
  for (const r of socle) for (const input of Object.keys(byRel.get(r)?.inputs || {})) inSocle.set(path.resolve(root, input), r);
  const lazyAbs = lazyFiles.map((f) => path.resolve(f));
  const lazyInSocle = [];
  const lazy = [];
  for (const f of lazyAbs) {
    if (inSocle.has(f)) {
      const by = Object.entries(metafile.inputs).filter(([, v]) => v.imports.some((i) => i.kind === 'import-statement' && path.resolve(root, i.path) === f))
        .map(([k]) => path.relative(root, path.resolve(root, k)).split(path.sep).join('/'));
      lazyInSocle.push({ file: path.basename(f), by });
      continue;
    }
    const out = outs.find(([, v]) => v.entryPoint && path.resolve(root, v.entryPoint) === f);
    if (out) lazy.push({ id: path.basename(f, '.js'), file: rel(out[0]), octets: out[1].bytes });
  }
  const files = outs.map(([k]) => rel(k)).filter((r) => /\.(js|css)$/.test(r)).sort();
  let octets = 0;
  for (const r of socle) octets += byRel.get(r)?.bytes || 0;
  // 3.0 (UX13) : noyau de campagne (son entrée et ses imports statiques, hors socle) et, pour chaque vue à la demande, les
  // morceaux à demander en même temps qu'elle (hors socle et noyau) : la page les précharge d'un coup, sans cascade
  const closure = (r, acc = new Set()) => {
    if (acc.has(r)) return acc;
    acc.add(r);
    for (const i of byRel.get(r)?.imports || []) if (i.kind === 'import-statement') closure(rel(i.path), acc);
    return acc;
  };
  let noyau = null;
  const noyauOut = noyauFile && outs.find(([, v]) => v.entryPoint && path.resolve(root, v.entryPoint) === path.resolve(noyauFile));
  if (noyauOut) {
    const fichiers = [...closure(rel(noyauOut[0]))].filter((r) => !socle.has(r));
    noyau = { entry: rel(noyauOut[0]), files: fichiers.sort(), octets: fichiers.reduce((n, r) => n + (byRel.get(r)?.bytes || 0), 0) };
  }
  const dejaLa = new Set([...socle, ...(noyau?.files || [])]);
  for (const l of lazy) l.files = [...closure(l.file)].filter((r) => !dejaLa.has(r)).sort();
  return {
    entry: entryRel,
    files,
    preload: [...socle].filter((r) => r !== entryRel).sort(),
    socle: { octets, fichiers: socle.size },
    noyau,
    lazy,
    lazyInSocle,
  };
}

/**
 * index.html assemblé : préchargement des morceaux du socle (la page les demande en même temps que app.js) ; 4.0 (poids) :
 * feuilles du socle posées juste après app.css (feuilles : [{ f, rang }], la fin d'app.css : composants, correspondance),
 * marquées data-paquet et data-rang comme celles que core/paquets.js pose, pour que les feuilles tôt des zones se
 * glissent avant elles.
 */
export function indexHtml(html, preload = [], prefix = 'dist/', feuilles = []) {
  const tag = /<script type="module" src="dist\/app\.js"><\/script>/;
  if (!tag.test(html)) throw new Error('web/index.html : balise <script type="module" src="dist/app.js"> introuvable.');
  const links = preload.map((f) => `<link rel="modulepreload" href="${prefix}${f}">`).join('\n');
  let out = html.replace(tag, (m) => (links ? `${m}\n${links}` : m));
  const css = feuilles.filter((x) => x?.f);
  if (css.length) {
    const app = /<link rel="stylesheet" href="dist\/app\.css">/;
    if (!app.test(out)) throw new Error('web/index.html : balise <link rel="stylesheet" href="dist/app.css"> introuvable.');
    out = out.replace(app, (m) => [m, ...css.map((x) => `<link rel="stylesheet" href="${prefix}${x.f}" data-paquet="${x.f}" data-rang="${x.rang}">`)].join('\n'));
  }
  return out;
}

/** Précompression Brotli (qualité 11) et gzip (9) des fichiers donnés, en parallèle : f.br et f.gz à côté de f. */
export async function precompress(files) {
  const { constants: C } = zlib;
  const run = (fn, buf, opts) => new Promise((ok, ko) => fn(buf, opts, (e, out) => (e ? ko(e) : ok(out))));
  let avant = 0, br = 0, gz = 0;
  await Promise.all(files.map(async (f) => {
    const buf = await fs.promises.readFile(f);
    const [b, g] = await Promise.all([
      run(zlib.brotliCompress, buf, { params: { [C.BROTLI_PARAM_QUALITY]: 11, [C.BROTLI_PARAM_MODE]: C.BROTLI_MODE_TEXT, [C.BROTLI_PARAM_SIZE_HINT]: buf.length } }),
      run(zlib.gzip, buf, { level: 9 }),
    ]);
    await Promise.all([fs.promises.writeFile(`${f}.br`, b), fs.promises.writeFile(`${f}.gz`, g)]);
    avant += buf.length; br += b.length; gz += g.length;
  }));
  return { fichiers: files.length, octets: avant, br, gz };
}

/** Retire les versions précompressées (assemblage rapide --dev ou --watch : elles ne correspondraient plus). */
export function dropCompressed(files) {
  for (const f of files) for (const x of ['.br', '.gz']) fs.rmSync(`${f}${x}`, { force: true });
}

/** Morceaux d'un assemblage précédent qui ne servent plus (dist/chunks) : effacés, avec leurs variantes. */
export function staleChunks(dir, keep) {
  if (!fs.existsSync(dir)) return [];
  const keepSet = new Set(keep);
  const gone = [];
  for (const f of fs.readdirSync(dir)) {
    const base = f.replace(/\.(br|gz|map)$/, '');
    if (keepSet.has(base)) continue;
    fs.rmSync(path.join(dir, f), { force: true });
    gone.push(f);
  }
  return gone;
}

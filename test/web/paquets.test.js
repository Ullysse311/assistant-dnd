// Découpage du client (2.7, chantier T2) : outils de scripts/paquets.mjs, et assemblage réel dans un dossier temporaire
// (chaque vue à la demande a son morceau, aucune ne retombe dans le socle, fichiers listés pour le hors-ligne).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lazyMeta, navKeysOutside, dynamicTargets, registryCode, indexHtml, analyser, precompress, dropCompressed, staleChunks } from '../../scripts/paquets.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('lazyMeta : objet littéral sur une ligne, recopié tel quel ; rien si la vue ne le déclare pas', () => {
  const src = "import x from './y.js';\nexport const lazy = { id: 'carte', title: 'nav.carte', icon: 'map', nav: true, order: 34, roles: ['gm'] };\nexport default { ...lazy, render };\n";
  const r = lazyMeta(src, 'carte.js');
  assert.equal(r.text, "{ id: 'carte', title: 'nav.carte', icon: 'map', nav: true, order: 34, roles: ['gm'] }");
  assert.deepEqual(r.meta, { id: 'carte', title: 'nav.carte', icon: 'map', nav: true, order: 34, roles: ['gm'] });
  assert.equal(lazyMeta('export default { id: "x", render() {} };'), null, 'vue ordinaire : premier paquet');
});

test('lazyMeta : refus lisibles (plusieurs lignes, identifiant, fonction, sans id, load/render)', () => {
  assert.throws(() => lazyMeta("export const lazy = {\n  id: 'x' };"), /une seule ligne/);
  assert.throws(() => lazyMeta("export const lazy = { id: 'x', title: TITRE };"), /objet littéral/);
  assert.throws(() => lazyMeta("export const lazy = { id: 'x', f: () => 1 };"), /valeurs simples|objet littéral/);
  assert.throws(() => lazyMeta("export const lazy = { title: 'nav.x' };"), /identifiant/);
  assert.throws(() => lazyMeta("export const lazy = { id: 'x', render: 1 };"), /ni load ni render/);
  // aucune évaluation qui sorte de l'objet : pas d'accès à process, require, globalThis utile
  assert.throws(() => lazyMeta("export const lazy = { id: process.env.HOME };"), /objet littéral/);
});

test('lazyMeta : un champ de navigation resté dans « export default » est refusé (espace d’un onglet, rôles…)', () => {
  const head = "export const lazy = { id: 'sorts', title: 'g2.nav.sorts' };\n";
  // régression : Sorts, Intermèdes et Bilan absents de leur espace tant que l'écran n'était pas chargé
  assert.throws(() => lazyMeta(`${head}export default {\n  ...lazy,\n  space: 'perso', spaceAfter: 'fiche',\n  render,\n};\n`), /« space », « spaceAfter » doivent aller dans « export const lazy »/);
  assert.throws(() => lazyMeta(`${head}export default {\n  ...lazy,\n  roles: ['gm'],\n  render() {},\n};\n`), /« roles » doit aller/);
  assert.throws(() => lazyMeta(`${head}export default { ...lazy, nav: true, render };\n`), /« nav » doit aller/);
  // les champs des objets imbriqués (actions, formulaires), le code des fonctions et la suite du fichier ne comptent pas
  const ok = `${head}export default {\n  ...lazy,\n  render(ctx) {\n    const x = { title: 1, space: 2 };\n    return x;\n  },\n  actions: { 'a': () => ({ order: 1 }) },\n  forms: {\n    'f': () => ({ roles: [] }),\n  },\n};\nconst after = {\n  roles: [],\n};\n`;
  assert.equal(lazyMeta(ok).meta.id, 'sorts');
  assert.deepEqual(navKeysOutside(`${head}export default { ...lazy, render: () => ({ order: 1 }) };\n`), []);
  assert.deepEqual(navKeysOutside('const x = 1;'), []);
  // les vues du dépôt déclarées à la demande passent le contrôle
  const dir = path.join(ROOT, 'web/src/views');
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.js') && !n.startsWith('_') && n !== 'index.js')) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8');
    if (/^export const lazy\b/m.test(src)) assert.doesNotThrow(() => lazyMeta(src, f), f);
  }
});

test('registryCode : import statique pour une vue ordinaire, import() pour une vue à la demande', () => {
  const code = registryCode('views', [{ path: './a.js', lazy: null }, { path: './carte.js', lazy: "{ id: 'carte', nav: true }" }]);
  assert.match(code, /import m0 from '\.\/a\.js';/);
  assert.match(code, /const m1 = \{ \.\.\.\{ id: 'carte', nav: true \}, load: \(\) => import\('\.\/carte\.js'\) \};/);
  assert.match(code, /export default \[m0, m1\];/);
  assert.match(code, /1 vue\(s\) chargée\(s\) à la demande/);
  assert.doesNotMatch(registryCode('widgets', [{ path: './w.js', lazy: null }]), /à la demande/);
});

test('indexHtml : préchargement des morceaux du socle juste après app.js ; balise absente → erreur', () => {
  const html = '<head>\n<script type="module" src="dist/app.js"></script>\n</head>';
  const out = indexHtml(html, ['chunks/chunk-ABC.js']);
  assert.match(out, /<script type="module" src="dist\/app\.js"><\/script>\n<link rel="modulepreload" href="dist\/chunks\/chunk-ABC\.js">/);
  assert.equal(indexHtml(html, []), html);
  assert.throws(() => indexHtml('<head></head>', ['x']), /introuvable/);
});

test('analyser : socle (entrée + imports statiques), vues à la demande, vue retombée dans le socle', () => {
  const dist = path.join(ROOT, 'web', 'dist');
  const meta = {
    inputs: {
      'web/src/main.js': { imports: [{ path: 'web/src/views/index.js', kind: 'import-statement' }] },
      'web/src/views/index.js': { imports: [{ path: 'web/src/views/carte.js', kind: 'dynamic-import' }, { path: 'web/src/views/regles.js', kind: 'dynamic-import' }] },
      'web/src/widgets/regles.js': { imports: [{ path: 'web/src/views/regles.js', kind: 'import-statement' }] },
      'web/src/views/carte.js': { imports: [] },
      'web/src/views/regles.js': { imports: [] },
    },
    outputs: {
      'web/dist/app.js': { entryPoint: 'web/src/main.js', bytes: 60, imports: [{ path: 'web/dist/chunks/chunk-S.js', kind: 'import-statement' }], inputs: {} },
      'web/dist/app.js.map': { bytes: 10, imports: [], inputs: {} },
      'web/dist/chunks/chunk-S.js': { bytes: 1000, imports: [], inputs: { 'web/src/main.js': {}, 'web/src/views/index.js': {}, 'web/src/views/regles.js': {}, 'web/src/widgets/regles.js': {} } },
      'web/dist/chunks/carte-X.js': { entryPoint: 'web/src/views/carte.js', bytes: 300, imports: [{ path: 'web/dist/chunks/chunk-S.js', kind: 'import-statement' }], inputs: { 'web/src/views/carte.js': {} } },
      'web/dist/chunks/regles-Y.js': { entryPoint: 'web/src/views/regles.js', bytes: 20, imports: [{ path: 'web/dist/chunks/chunk-S.js', kind: 'import-statement' }], inputs: {} },
    },
  };
  const r = analyser(meta, { dist, root: ROOT, lazyFiles: [path.join(ROOT, 'web/src/views/carte.js'), path.join(ROOT, 'web/src/views/regles.js')] });
  assert.equal(r.entry, 'app.js');
  assert.deepEqual(r.preload, ['chunks/chunk-S.js']);
  assert.deepEqual(r.socle, { octets: 1060, fichiers: 2 });
  assert.deepEqual(r.lazy, [{ id: 'carte', file: 'chunks/carte-X.js', octets: 300 }]);
  assert.deepEqual(r.lazyInSocle, [{ file: 'regles.js', by: ['web/src/widgets/regles.js'] }]);
  assert.ok(!r.files.some((f) => f.endsWith('.map')), 'cartes des sources hors de la liste hors ligne');
  assert.ok(r.files.includes('chunks/carte-X.js') && r.files.includes('app.js'));
});

test('dynamicTargets : modules chargés par import(\'./…\') dans les sources, hors index généré des vues', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gdg-dyn-'));
  try {
    fs.mkdirSync(path.join(dir, 'views'));
    fs.writeFileSync(path.join(dir, 'views', '_acces.js'), "const a = () => import('./_lourd.js');\nconst b = () => import(\"../core/x.js\");\nconst c = (n) => import(n);\n");
    fs.writeFileSync(path.join(dir, 'views', 'index.js'), "const m1 = { load: () => import('./carte.js') };\n");
    assert.deepEqual(dynamicTargets(dir), [path.join(dir, 'core', 'x.js'), path.join(dir, 'views', '_lourd.js')]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  // dans le dépôt : la montée de niveau et la création guidée (ouvertes depuis la fiche)
  const real = dynamicTargets(path.join(ROOT, 'web/src')).map((f) => path.basename(f));
  assert.ok(real.includes('_perso-niveau.js') && real.includes('_perso-creation.js'), real.join(', '));
});

test('precompress, dropCompressed, staleChunks : variantes .br/.gz fidèles, retirées, anciens morceaux effacés', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gdg-paquets-'));
  try {
    const f = path.join(dir, 'a.js');
    const body = 'const x = 1;\n'.repeat(500);
    fs.writeFileSync(f, body);
    const z = await precompress([f]);
    assert.equal(z.fichiers, 1);
    assert.ok(z.br < z.octets && z.gz < z.octets);
    assert.equal(zlib.brotliDecompressSync(fs.readFileSync(`${f}.br`)).toString(), body);
    assert.equal(zlib.gunzipSync(fs.readFileSync(`${f}.gz`)).toString(), body);
    dropCompressed([f]);
    assert.ok(!fs.existsSync(`${f}.br`) && !fs.existsSync(`${f}.gz`) && fs.existsSync(f));
    const chunks = path.join(dir, 'chunks');
    fs.mkdirSync(chunks);
    for (const n of ['carte-A.js', 'carte-A.js.br', 'carte-A.js.map', 'carte-OLD.js', 'carte-OLD.js.gz']) fs.writeFileSync(path.join(chunks, n), 'x');
    const gone = staleChunks(chunks, ['carte-A.js']);
    assert.deepEqual(gone.sort(), ['carte-OLD.js', 'carte-OLD.js.gz']);
    assert.deepEqual(fs.readdirSync(chunks).sort(), ['carte-A.js', 'carte-A.js.br', 'carte-A.js.map']);
    assert.deepEqual(staleChunks(path.join(dir, 'absent'), []), []);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('assemblage réel : socle + un morceau par vue à la demande, rien ne retombe dans le socle, index.html préchargé', () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'gdg-dist-paquets-'));
  try {
    const metaFile = path.join(dist, 'meta.json');
    const r = spawnSync(process.execPath, ['scripts/build.mjs', '--dev'], { cwd: ROOT, env: { ...process.env, GDG_DIST: dist, GDG_META: metaFile }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.doesNotMatch(r.stdout, /reste dans le socle/, 'une vue à la demande importée par un écran ou un module du socle');
    const b = JSON.parse(fs.readFileSync(path.join(dist, 'build.json'), 'utf8'));
    // contenu du socle (app.js + morceaux préchargés) : Ce soir et la fiche, pas les parcours lourds chargés par import()
    const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
    const socle = new Set();
    for (const [k, v] of Object.entries(meta.outputs)) {
      const rel = path.relative(dist, path.resolve(ROOT, k)).split(path.sep).join('/');
      if (rel === b.entry || b.preload.includes(rel)) for (const input of Object.keys(v.inputs)) socle.add(input.replace(/^.*web\/src\//, ''));
    }
    for (const f of ['views/dashboard.js', 'views/fiche.js', 'views/_perso-acces.js', 'core/shell.js']) assert.ok(socle.has(f), `dans le socle : ${f}`);
    for (const f of ['views/_perso-niveau.js', 'views/_perso-creation.js', 'views/carte.js', 'views/settings.js']) assert.ok(!socle.has(f), `hors du socle : ${f}`);
    for (const f of b.files) assert.ok(fs.existsSync(path.join(dist, f)), `fichier listé absent : ${f}`);
    assert.ok(b.files.includes('app.js') && b.files.includes('app.css'));
    // les écrans lourds et rarement ouverts sont à la demande ; Ce soir et la fiche restent dans le socle
    for (const id of ['carte', 'combat', 'ecran-mj', 'rencontres', 'generateurs', 'preparation', 'settings', 'tv', 'imprimer']) assert.ok(b.lazy.includes(id), `à la demande : ${id}`);
    for (const id of ['dashboard', 'fiche', 'login', 'campaigns']) assert.ok(!b.lazy.includes(id), `dans le socle : ${id}`);
    assert.ok(b.preload.length >= 1);
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    for (const p of b.preload) assert.ok(html.includes(`<link rel="modulepreload" href="dist/${p}">`), p);
    // assemblage rapide : pas de variante précompressée (elle ne correspondrait plus au fichier)
    assert.ok(!fs.existsSync(path.join(dist, 'app.js.br')));
    // l'index généré décrit chaque vue à la demande sans l'importer
    const idx = fs.readFileSync(path.join(ROOT, 'web/src/views/index.js'), 'utf8');
    assert.match(idx, /load: \(\) => import\('\.\/carte\.js'\)/);
    assert.doesNotMatch(idx, /import m\d+ from '\.\/carte\.js'/);
  } finally { fs.rmSync(dist, { recursive: true, force: true }); }
});

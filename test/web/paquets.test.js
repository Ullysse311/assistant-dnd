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
import { lazyMeta, navKeysOutside, dynamicTargets, registryCode, noyauCode, isPublicView, socleImport, indexHtml, analyser, precompress, dropCompressed, staleChunks } from '../../scripts/paquets.mjs';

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

test('3.0 (UX13) : vue publique (« auth: false » au premier niveau) au socle, autre vue ordinaire au noyau de campagne', () => {
  assert.equal(isPublicView("export default {\n  id: 'login',\n  scope: 'global',\n  auth: false,\n  render() {},\n};\n"), true);
  assert.equal(isPublicView("export default { id: 'reset', auth: false, render };\n"), true);
  assert.equal(isPublicView("export default {\n  id: 'fiche',\n  render(ctx) { return x({ auth: false }); },\n};\n"), false, 'objet imbriqué : ne compte pas');
  assert.equal(isPublicView("export default {\n  id: 'fiche',\n  render,\n};\nconst o = {\n  auth: false,\n};\n"), false, 'après la fin de l’objet');
  assert.equal(isPublicView('const x = 1;'), false);
  const items = [{ path: './login.js', lazy: null, noyau: false }, { path: './fiche.js', lazy: null, noyau: true }, { path: './carte.js', lazy: "{ id: 'carte' }", noyau: false }];
  const idx = registryCode('views', items);
  assert.match(idx, /import m0 from '\.\/login\.js';/);
  assert.doesNotMatch(idx, /fiche\.js/, 'un écran du noyau n’est pas dans l’index du socle');
  assert.match(idx, /import\('\.\/carte\.js'\)/);
  const noy = noyauCode(items);
  assert.match(noy, /import m0 from '\.\/fiche\.js';/);
  assert.match(noy, /export default \[m0\];/);
  assert.doesNotMatch(noy, /login|carte/);
  // les vues du dépôt : connexion, invitation et liens des courriels sont publiques ; fiche et tableau de bord non.
  // 4.0 (poids-3) : la connexion reste au socle ; les écrans publics secondaires sont à la demande (« auth: false » dans
  // « export const lazy », comme l'écran de table)
  const dir = path.join(ROOT, 'web/src/views');
  assert.ok(isPublicView(fs.readFileSync(path.join(dir, 'login.js'), 'utf8')), 'login.js');
  for (const f of ['invite.js', 'oubli.js', 'reset.js', 'courriel.js', 'desinscription.js', 'tv.js']) assert.equal(lazyMeta(fs.readFileSync(path.join(dir, f), 'utf8'), f)?.meta.auth, false, f);
  for (const f of ['fiche.js', 'dashboard.js', 'campaigns.js', 'double-auth.js']) assert.ok(!isPublicView(fs.readFileSync(path.join(dir, f), 'utf8')), f);
});

test('socleImport : une vue à la demande importe main.js et le noyau, sauf l’écran public et le faux serveur', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gdg-socle-'));
  try {
    const f = (n, c = 'export default 1;\n') => { const p = path.join(dir, n); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c); return p; };
    const main = f('main.js'), noyau = f('noyau.js'), carte = f('views/carte.js'), tv = f('views/tv.js'), mock = f('core/mock.js');
    const plug = socleImport(main, [carte, tv, mock, noyau], { noyau, sansNoyau: [tv, mock] });
    const loads = [];
    plug.setup({ onLoad: (o, fn) => loads.push(fn) });
    const head = (p) => loads[0]({ path: p }).contents.split('\n').filter((l) => l.startsWith('import')).join('|');
    assert.equal(head(carte), 'import "../main.js";|import "../noyau.js";');
    assert.equal(head(tv), 'import "../main.js";');
    assert.equal(head(mock), 'import "../main.js";');
    assert.equal(head(noyau), 'import "./main.js";', 'le noyau ne s’importe pas lui-même');
    assert.equal(loads[0]({ path: path.join(dir, 'autre.js') }), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('indexHtml : préchargement des morceaux du socle juste après app.js ; balise absente → erreur', () => {
  const html = '<head>\n<script type="module" src="dist/app.js"></script>\n</head>';
  const out = indexHtml(html, ['chunks/chunk-ABC.js']);
  assert.match(out, /<script type="module" src="dist\/app\.js"><\/script>\n<link rel="modulepreload" href="dist\/chunks\/chunk-ABC\.js">/);
  assert.equal(indexHtml(html, []), html);
  assert.throws(() => indexHtml('<head></head>', ['x']), /introuvable/);
  // 4.0 (poids) : la fin d'app.css posée juste après elle, marquée comme les feuilles que core/paquets.js pose
  const avecCss = '<head>\n<link rel="stylesheet" href="dist/app.css">\n<script type="module" src="dist/app.js"></script>\n</head>';
  const fin = indexHtml(avecCss, [], 'dist/', [{ f: 'chunks/app-fin-AB.css', rang: 0.5 }]);
  assert.match(fin, /<link rel="stylesheet" href="dist\/app\.css">\n<link rel="stylesheet" href="dist\/chunks\/app-fin-AB\.css" data-paquet="chunks\/app-fin-AB\.css" data-rang="0\.5">/);
  assert.throws(() => indexHtml(html, [], 'dist/', [{ f: 'chunks/app-fin-AB.css', rang: 0.5 }]), /app\.css/);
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
  // 3.0 : files = morceaux à demander avec la vue (hors socle et noyau), pour les précharger d'un coup
  assert.deepEqual(r.lazy, [{ id: 'carte', file: 'chunks/carte-X.js', octets: 300, files: ['chunks/carte-X.js'] }]);
  assert.equal(r.noyau, null, 'sans noyau de campagne déclaré');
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
    // 3.0 (UX13) : le socle = la coquille et les écrans publics ; Ce soir, la fiche et le moteur de règles sont au noyau
    for (const f of ['core/shell.js', 'core/app.js', 'views/login.js', 'views/_double-auth-connexion.js']) assert.ok(socle.has(f), `dans le socle : ${f}`);
    for (const f of ['views/dashboard.js', 'views/fiche.js', 'views/_perso-acces.js', 'core/mock.js', 'views/_perso-niveau.js', 'views/_perso-creation.js', 'views/carte.js', 'views/settings.js']) assert.ok(!socle.has(f), `hors du socle : ${f}`);
    // 4.0 (poids-3) : ni les écrans publics secondaires (à la demande), ni la double authentification hors du 2e temps de la
    // connexion, ni les courriels, ni la page « module désactivé », ni la visite des nouveautés, ni le pavé des PV
    for (const f of ['views/invite.js', 'views/oubli.js', 'views/reset.js', 'views/courriel.js', 'views/desinscription.js', 'views/_double-auth.js', 'views/_courriels.js', 'views/_outils.js', 'views/_modules.js', 'core/tour.js', 'core/hppad.js']) assert.ok(!socle.has(f), `hors du socle : ${f}`);
    assert.ok(![...socle].some((f) => f.includes('shared/rules/')), 'le moteur de règles n’est pas dans le socle');
    // 4.3 (cure du socle) : bandeau du personnage, présence, effets de campagne (lumière, encre, tableaux d'en-tête,
    // retours des gestes) et version de règles de la campagne arrivent avec le noyau ; l'écran de connexion n'a plus
    // views/_shared.js (ses en-têtes publics sont dans views/_entree.js)
    const auNoyau = ['core/hud.js', 'views/_presence.js', 'core/motion-lumiere.js', 'core/motion-encre.js', 'core/motion-tableau.js', 'core/motion-retours.js', 'core/ruleset.js'];
    for (const f of [...auNoyau, 'views/_shared.js']) assert.ok(!socle.has(f), `hors du socle : ${f}`);
    assert.ok(![...socle].some((f) => f.endsWith('shared/rulesets.js')), 'la table des versions de règles n’est pas dans le socle');
    for (const f of ['views/_entree.js', 'core/motion.js']) assert.ok(socle.has(f), `dans le socle : ${f}`);
    const noyau = new Set();
    for (const [k, v] of Object.entries(meta.outputs)) {
      const rel = path.relative(dist, path.resolve(ROOT, k)).split(path.sep).join('/');
      if (b.noyau.includes(rel)) for (const input of Object.keys(v.inputs)) noyau.add(input.replace(/^.*web\/src\//, ''));
    }
    for (const f of ['views/dashboard.js', 'views/fiche.js', 'views/_perso-acces.js', 'views/campaigns.js', 'widgets/index.js', 'views/_fiche-parcours.js', 'views/_carte-moteur-pont.js']) assert.ok(noyau.has(f), `dans le noyau : ${f}`);
    for (const f of auNoyau) assert.ok(noyau.has(f), `dans le noyau : ${f}`);
    // 4.0 (poids-2) : modules du tableau de bord, parcours de la fiche, moteur et éditeur des cartes : à la demande
    for (const f of ['widgets/des.js', 'widgets/carte.js', 'views/_g1-flows.js', 'views/_espace-flows.js', 'views/_carte-render.js', 'views/_carte-edit.js']) assert.ok(!noyau.has(f) && !socle.has(f), `à la demande : ${f}`);
    for (const f of b.files) assert.ok(fs.existsSync(path.join(dist, f)), `fichier listé absent : ${f}`);
    for (const f of [...b.textes.fr, ...b.textes.en]) assert.ok(fs.existsSync(path.join(dist, f)), `textes absents : ${f}`);
    assert.ok(b.files.includes('app.js') && b.files.includes('app.css'));
    // les écrans lourds et rarement ouverts sont à la demande ; Ce soir et la fiche sont au noyau
    for (const id of ['carte', 'combat', 'ecran-mj', 'rencontres', 'generateurs', 'preparation', 'settings', 'tv', 'imprimer']) assert.ok(b.lazy.includes(id), `à la demande : ${id}`);
    for (const id of ['dashboard', 'fiche', 'login', 'campaigns']) assert.ok(!b.lazy.includes(id), `pas à la demande : ${id}`);
    // le socle tient sous 600 Ko (UX13 : 1,7 Mo en 2.13)
    const octets = [b.entry, ...b.preload].reduce((n, f) => n + fs.statSync(path.join(dist, f)).size, 0);
    assert.ok(octets < 2 * 600 * 1024, `socle (non minifié : environ deux fois la taille livrée) : ${octets} octets`);
    assert.ok(b.preload.length >= 1);
    const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
    for (const p of b.preload) assert.ok(html.includes(`<link rel="modulepreload" href="dist/${p}">`), p);
    // manifeste des paquets dans la page : noyau, vues, thèmes, textes par langue
    const m = JSON.parse(/<script type="application\/json" id="gdg-paquets">([\s\S]*?)<\/script>/.exec(html)[1]);
    assert.equal(m.v, 1);
    assert.deepEqual(m.noyau.js, b.noyau);
    assert.ok(m.vues.carte.js[0].startsWith('chunks/carte-'));
    assert.ok(m.textes.fr.socle && m.textes.en.socle && m.textes.fr.noyau);
    // 4.0 (socle-v4) : plus de feuilles de thèmes ; l'apparence par défaut a ses jetons dans app.css et sa feuille de
    // personnalité (matière, gestes) en un morceau chargé à la demande
    assert.equal(m.apparences.topo.length, 1);
    assert.ok(m.apparences.topo[0].startsWith('chunks/apparence-topo-perso-'), m.apparences.topo[0]);
    // 4.0 (poids) : la fin d'app.css (composants, correspondance) suit app.css dans la page, mise en cache hors ligne ;
    // les feuilles tôt des zones (règles sorties des feuilles communes) ont un rang plus petit : elles se glissent avant
    const fin = /<link rel="stylesheet" href="dist\/app\.css">\n<link rel="stylesheet" href="dist\/(chunks\/app-fin-[A-Z0-9]{8}\.css)" data-paquet="\1" data-rang="0\.5">/.exec(html);
    assert.ok(fin, 'fin d’app.css juste après elle');
    assert.ok(b.files.includes(fin[1]));
    assert.equal(m.rangs[fin[1]], 0.5);
    for (const f of [...m.noyau.css, ...Object.values(m.vues).flatMap((v) => v.css)]) assert.ok(/-tot-/.test(f) ? m.rangs[f] < 0.5 : m.rangs[f] >= 1, `rang de ${f}`);
    // amorce : en tête de page, mise en cache hors ligne, elle connaît les textes du socle et le noyau
    const am = /<script src="dist\/(chunks\/amorce-[A-Z0-9]{8}\.js)" async><\/script>/.exec(html);
    assert.ok(am && html.indexOf(am[0]) < html.indexOf('rel="stylesheet"'), 'amorce avant les feuilles');
    assert.ok(b.files.includes(am[1]));
    const code = fs.readFileSync(path.join(dist, am[1]), 'utf8');
    assert.ok(code.includes(m.textes.fr.socle) && code.includes(m.textes.en.noyau) && b.noyau.every((f) => code.includes(f)));
    // l'écran de table (public) ne tire pas le noyau de campagne
    const tv = fs.readFileSync(path.join(dist, m.vues.tv.js[0]), 'utf8');
    const entree = b.noyau.find((f) => /^chunks\/noyau-/.test(f));
    assert.ok(entree && !tv.includes(path.basename(entree)), 'tv sans le noyau');
    // assemblage rapide : pas de variante précompressée (elle ne correspondrait plus au fichier)
    assert.ok(!fs.existsSync(path.join(dist, 'app.js.br')));
    // l'index généré décrit chaque vue à la demande sans l'importer
    const idx = fs.readFileSync(path.join(ROOT, 'web/src/views/index.js'), 'utf8');
    assert.match(idx, /load: \(\) => import\('\.\/carte\.js'\)/);
    assert.doesNotMatch(idx, /import m\d+ from '\.\/carte\.js'/);
  } finally { fs.rmSync(dist, { recursive: true, force: true }); }
});

// 4.0 (poids-3) : écrans ordinaires du tableau de bord hors du noyau (à la demande), et textes des morceaux chargés au
// geste qui arrivent avec eux (chargerAuGeste, zones « geste:<chemin> »).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOYAU, zoneRetenue, zonesDesFichiers, zoneAuGeste, nomDeZone, morceauxAuGeste } from '../../scripts/decoupage.mjs';
import { lazyMeta, registryCode } from '../../scripts/paquets.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const lire = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

const A_LA_DEMANDE = ['activite', 'chronologie', 'citations', 'claude', 'des', 'dispos', 'expeditions', 'objectifs', 'recherche',
  'regles', 'rumeurs', 'session', 'succes', 'voyage'];

test('écrans ordinaires : chacun déclare « export const lazy » (titre et entrée de menu dedans), le noyau ne les porte plus', () => {
  for (const id of A_LA_DEMANDE) {
    const s = lire(`web/src/views/${id}.js`);
    const m = lazyMeta(s, `${id}.js`);
    assert.ok(m, id);
    assert.equal(m.meta.id, id);
    assert.match(String(m.meta.title), /^(?:espace\.)?nav\./, `${id} : le titre (clé du menu) est dans lazy`);
    assert.ok(m.meta.icon, id);
  }
  const noyau = lire('web/src/views/_noyau.js');
  for (const id of A_LA_DEMANDE) assert.doesNotMatch(noyau, new RegExp(`'\\./${id}\\.js'`), `${id} hors du noyau`);
  const index = lire('web/src/views/index.js');
  for (const id of A_LA_DEMANDE) assert.match(index, new RegExp(`load: \\(\\) => import\\('\\./${id}\\.js'\\)`), id);
});

test('écrans à la demande : leurs effets de bord globaux sont posés par le noyau, pas par l’écran', () => {
  const noyau = lire('web/src/noyau.js');
  assert.match(noyau, /^import '\.\/views\/_commande-ia\.js';/m, 'commande /ia du fil (écran Claude)');
  assert.match(noyau, /^import '\.\/views\/_recherche-raccourci\.js';/m, 'raccourci « / » (écran Recherche)');
  assert.match(noyau, /installPeek\(\{ body: async/, 'aperçu des règles : le corps vient de l’écran Règles à la demande');
  assert.doesNotMatch(lire('web/src/views/regles.js'), /installPeek\(/);
  assert.doesNotMatch(lire('web/src/views/recherche.js'), /addEventListener\('keydown'/);
  assert.doesNotMatch(lire('web/src/views/claude.js'), /_commande-ia\.js/);
  // actions globales que le noyau doit connaître avant l'écran (boutons du fil, des dés)
  assert.match(lire('web/src/views/_session-fil.js'), /registerGlobalActions\(\{\s*\n?\s*'tb-loot'/);
  assert.match(lire('web/src/views/_des-ralenti.js'), /'d3-ralenti'/);
  for (const f of ['session.js', 'des.js']) assert.doesNotMatch(lire(`web/src/views/${f}`), /registerGlobalActions\(/, f);
  // le noyau n'importe aucun écran à la demande en direct (il passerait dans le noyau)
  for (const f of ['web/src/noyau.js', ...fs.readdirSync(path.join(ROOT, 'web/src/views')).filter((x) => x.startsWith('_') && x.endsWith('.js')).map((x) => `web/src/views/${x}`)]) {
    for (const id of A_LA_DEMANDE) assert.doesNotMatch(lire(f), new RegExp(`^import [^;]*from '\\./(?:views/)?${id}\\.js'`, 'm'), `${f} importe ${id}.js`);
  }
  // le mode une main ne charge plus _soiree.js par import() (cycle d'évaluation avec le noyau)
  assert.doesNotMatch(lire('web/src/core/pouce.js'), /import\('\.\.\/views\/_soiree\.js'\)/);
});

test('zoneAuGeste, nomDeZone', () => {
  assert.equal(zoneAuGeste('web/src/views/_g1-flows.js'), 'geste:views/_g1-flows.js');
  assert.equal(zoneAuGeste('widgets/des.js'), 'geste:widgets/des.js');
  assert.equal(nomDeZone('geste:views/_g1-flows.js'), 'geste-views-_g1-flows');
  assert.equal(nomDeZone('socle'), 'socle');
  assert.equal(nomDeZone('carte'), 'carte');
  assert.match(nomDeZone('geste:a b/c.mjs'), /^[\w-]+$/);
});

test('morceauxAuGeste : déclarations relevées, chemin vérifié, tout autre import() du morceau refusé', () => {
  const ok = new Map([
    ['web/src/views/_pont.js', "const a = () => chargerAuGeste('views/_m.js', () => import('./_m.js'));\n// chargerAuGeste('views/_x.js', () => import('./_y.js'))\n"],
    ['web/src/core/app.js', "const b = () => chargerAuGeste('views/_m.js', () => import('../views/_m.js'));\nimport('../views/_libre.js');\n"],
  ]);
  const d = morceauxAuGeste(ok);
  assert.deepEqual([...d.keys()], ['web/src/views/_m.js'], 'un exemple en commentaire ne déclare rien');
  assert.deepEqual(d.get('web/src/views/_m.js'), ['web/src/views/_pont.js', 'web/src/core/app.js']);
  assert.throws(() => morceauxAuGeste(new Map([['web/src/views/_p.js', "chargerAuGeste('views/_autre.js', () => import('./_m.js'));"]])), /le chemin doit être celui du module chargé \(views\/_m\.js\)/);
  assert.throws(() => morceauxAuGeste(new Map([...ok, ['web/src/views/_q.js', "const c = import('./_m.js');"]])), /_q\.js : import\('\.\/_m\.js'\) d'un morceau chargé au geste/);
});

test('morceauxAuGeste (client réel) : parcours de la fiche, montée de niveau, création guidée, fiches de 2014', () => {
  const sources = new Map();
  for (const d of ['web/src/core', 'web/src/views', 'web/src/widgets']) {
    for (const f of fs.readdirSync(path.join(ROOT, d)).filter((x) => x.endsWith('.js'))) sources.set(`${d}/${f}`, lire(`${d}/${f}`));
  }
  const d = morceauxAuGeste(sources);
  for (const m of ['_g1-flows', '_espace-flows', '_fiche-frise', '_objets-inconnus', '_perso-niveau', '_perso-creation', '_perso-classique']) {
    assert.ok(d.has(`web/src/views/${m}.js`), m);
  }
});

test('zonesDesFichiers (poids-3) : un morceau au geste chargé depuis le noyau a sa zone de textes ; depuis une vue, rien ne change', () => {
  const dist = path.join(ROOT, 'web', 'dist');
  const meta = { outputs: {
    'web/dist/app.js': { inputs: { 'web/src/main.js': {} }, imports: [{ path: 'web/dist/chunks/w-W.js', kind: 'dynamic-import' }] },
    'web/dist/chunks/noyau-N.js': { inputs: { 'web/src/views/_fiche-parcours.js': {} }, imports: [{ path: 'web/dist/chunks/_g1-flows-G.js', kind: 'dynamic-import' }, { path: 'web/dist/chunks/_ordinaire-O.js', kind: 'dynamic-import' }] },
    'web/dist/chunks/_g1-flows-G.js': { entryPoint: 'web/src/views/_g1-flows.js', inputs: { 'web/src/views/_g1-flows.js': {} }, imports: [{ path: 'web/dist/chunks/chunk-L.js', kind: 'import-statement' }] },
    'web/dist/chunks/chunk-L.js': { inputs: { 'web/src/views/_lib.js': {} }, imports: [] },
    'web/dist/chunks/w-W.js': { entryPoint: 'web/src/widgets/w.js', inputs: { 'web/src/widgets/w.js': {} }, imports: [] },
    'web/dist/chunks/_ordinaire-O.js': { entryPoint: 'web/src/views/_ordinaire.js', inputs: { 'web/src/views/_ordinaire.js': {} }, imports: [] },
    'web/dist/chunks/sorts-S.js': { inputs: { 'web/src/views/sorts.js': {} }, imports: [{ path: 'web/dist/chunks/_g1-flows-G.js', kind: 'dynamic-import' }] },
  } };
  const pk = { entry: 'app.js', preload: [], noyau: { files: ['chunks/noyau-N.js'] },
    lazy: [{ id: 'sorts', file: 'chunks/sorts-S.js', files: ['chunks/sorts-S.js'] }] };
  const gestes = new Set(['web/src/views/_g1-flows.js', 'web/src/widgets/w.js']);
  const z = zonesDesFichiers(meta, { dist, root: ROOT, pk, gestes });
  assert.deepEqual([...z.get('web/src/views/_g1-flows.js')].sort(), ['geste:views/_g1-flows.js', 'sorts']);
  assert.deepEqual([...z.get('web/src/views/_lib.js')].sort(), ['geste:views/_g1-flows.js', 'sorts'], 'ses imports directs aussi');
  assert.deepEqual([...z.get('web/src/widgets/w.js')], ['geste:widgets/w.js'], 'module du tableau de bord chargé par le socle');
  assert.deepEqual([...z.get('web/src/views/_ordinaire.js')], [NOYAU], 'import() non déclaré : au noyau, comme avant');
  assert.equal(zoneRetenue(z.get('web/src/views/_g1-flows.js')), NOYAU, 'lu aussi par une vue : un seul exemplaire, au noyau');
  // sans gestes : comportement d'avant
  const avant = zonesDesFichiers(meta, { dist, root: ROOT, pk });
  assert.deepEqual([...avant.get('web/src/widgets/w.js')], [NOYAU]);
});

test('registre des modules : chacun porte son chemin (src) pour ses textes ; les vues non', () => {
  const w = registryCode('widgets', [{ path: './des.js', lazy: "{ id: 'des', title: 't', sizes: ['s'], size: 's' }" }]);
  assert.match(w, /src: 'widgets\/des\.js', load: \(\) => import\('\.\/des\.js'\)/);
  const v = registryCode('views', [{ path: './x.js', lazy: "{ id: 'x' }" }]);
  assert.doesNotMatch(v, /src:/);
  assert.match(lire('web/src/core/app.js'), /w\.src \? chargerAuGeste\(w\.src, w\.load\) : w\.load\(\)/);
});

test('chargerAuGeste : attend le morceau et le dictionnaire de sa zone', () => {
  const s = lire('web/src/core/i18n.js');
  assert.match(s, /export function chargerAuGeste\(chemin, charger\) \{\n\s*return Promise\.all\(\[charger\(\), wantTexts\(zoneAuGeste\(chemin\)\)\]\)/);
});

test('client réel : chaque zone au geste a ses textes en français et en anglais, déclarée au manifeste', () => {
  const dist = process.env.GDG_DIST ? path.resolve(process.env.GDG_DIST) : path.join(ROOT, 'web', 'dist');
  const htmlFile = path.join(dist, 'index.html');
  if (!fs.existsSync(htmlFile) || !fs.readFileSync(htmlFile, 'utf8').includes('gdg-paquets')) return;
  const m = JSON.parse(/<script type="application\/json" id="gdg-paquets">([\s\S]*?)<\/script>/.exec(fs.readFileSync(htmlFile, 'utf8'))[1]);
  const gestes = Object.keys(m.textes.fr).filter((z) => z.startsWith('geste:'));
  if (!gestes.length) return; // client assemblé avant poids-3
  assert.deepEqual(Object.keys(m.textes.en).filter((z) => z.startsWith('geste:')).sort(), gestes.sort());
  for (const z of gestes) {
    const fr = Object.keys(JSON.parse(fs.readFileSync(path.join(dist, m.textes.fr[z]), 'utf8'))).sort();
    const en = Object.keys(JSON.parse(fs.readFileSync(path.join(dist, m.textes.en[z]), 'utf8'))).sort();
    assert.deepEqual(en, fr, `${z} : mêmes clés FR/EN`);
    assert.ok(fr.length > 0, z);
  }
});

// La Forge (docs/FORGE.md), couche QA9 « Affichage » : budget de poids par écran sur un faux client assemblé,
// liste des thèmes, plan des captures (couverture par paires au niveau chantier, tout au niveau version, moteur
// réglable) et auto-vérification du comparateur d'images. La partie navigateur elle-même tourne dans la Forge.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BUDGETS, manifesteDe, poids, horsBudget, tousLesThemes, couche } from '../forge/couches/qa9-affichage.mjs';
import { themesDifficiles } from '../forge/catalogue/dimensions.mjs';
import { ATTENDUES } from '../forge/lib/couches-prevues.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let D;
const ecrire = (f, n) => { fs.mkdirSync(path.dirname(path.join(D, f)), { recursive: true }); fs.writeFileSync(path.join(D, f), 'x'.repeat(n)); };
const python = spawnSync('python3', ['-c', 'import PIL'], { encoding: 'utf8' }).status === 0;

before(() => {
  D = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-qa9-'));
  const manifeste = {
    noyau: { js: ['chunks/noyau-a.js'], css: ['chunks/noyau-a.css'] },
    textes: { fr: { socle: 'chunks/t-socle-fr.json', noyau: 'chunks/t-noyau-fr.json', wiki: 'chunks/t-wiki-fr.json' } },
    vues: { wiki: { js: ['chunks/wiki-a.js'], css: ['chunks/wiki-a.css'] }, connexion: { js: ['chunks/connexion-a.js'], public: true } },
    themes: { clair: ['chunks/theme-clair.css'], nuit: ['chunks/theme-famille.css'], brume: ['chunks/theme-famille.css'] },
  };
  fs.writeFileSync(path.join(D, 'index.html'), `<!DOCTYPE html><title>t</title><script src="dist/chunks/amorce-ab12.js" async></script><link rel="stylesheet" href="/fonts/fonts.css">\n<link rel="stylesheet" href="dist/app.css">\n<link rel="stylesheet" href="dist/chunks/app-fin-a.css" data-paquet="chunks/app-fin-a.css" data-rang="0.5"><script type="application/json" id="gdg-paquets">${JSON.stringify(manifeste)}</script>`);
  fs.writeFileSync(path.join(D, 'build.json'), JSON.stringify({ entry: 'app.js', preload: ['chunks/socle-a.js', 'app.js'] }));
  ecrire('app.js', 1000); ecrire('chunks/socle-a.js', 500); ecrire('app.css', 200); ecrire('chunks/app-fin-a.css', 60); ecrire('chunks/amorce-ab12.js', 30); ecrire('chunks/t-socle-fr.json', 70);
  ecrire('chunks/noyau-a.js', 4000); ecrire('chunks/noyau-a.css', 100); ecrire('chunks/t-noyau-fr.json', 900);
  ecrire('chunks/wiki-a.js', 300); ecrire('chunks/wiki-a.css', 20); ecrire('chunks/t-wiki-fr.json', 5);
  ecrire('chunks/connexion-a.js', 40); ecrire('chunks/theme-clair.css', 8); ecrire('chunks/theme-famille.css', 12);
});
after(() => fs.rmSync(D, { recursive: true, force: true }));

test('QA9 est attendue aux niveaux chantier et version, et la couche y tourne', () => {
  for (const n of ['chantier', 'version']) {
    assert.ok(ATTENDUES[n].includes('QA9'), n);
    assert.ok(couche.niveaux.includes(n), n);
  }
  assert.ok(!couche.niveaux.includes('eclair'), 'trop lente pour le niveau éclair');
});

test('poids par étage : socle (code, feuilles de la page, amorce, textes du socle, thème le plus lourd), noyau, écran à la demande ; un écran public ne compte pas le noyau', () => {
  const p = poids(D, 'fr');
  assert.equal(p.avecManifeste, true);
  assert.deepEqual(p.manquants, []);
  assert.equal(p.theme, 12, 'feuille de famille partagée par deux thèmes');
  // 4.0 (poids) : la fin d'app.css (second fichier posé par la page) compte au socle ; les polices (hors dist) non
  assert.equal(p.socle, 1000 + 500 + 200 + 60 + 30 + 70 + 12, 'app.js et app.css comptés une seule fois');
  assert.equal(p.noyau, 4000 + 100 + 900);
  assert.deepEqual(p.vues, { wiki: 325, connexion: 40 });
  assert.equal(p.ecrans.wiki, p.socle + p.noyau + 325);
  assert.equal(p.ecrans.connexion, p.socle + 40);
  assert.deepEqual(horsBudget(p), []);
});

test('hors budget : chaque plafond dépassé, fichier absent et client non découpé sont signalés', () => {
  const p = poids(D, 'fr');
  const petits = { socle: 1000, noyau: 1000, vue: 100, ecran: 6000 };
  const m = horsBudget(p, petits).map((x) => x.message);
  assert.ok(m.some((x) => /^socle de/.test(x)), m.join('\n'));
  assert.ok(m.some((x) => /^noyau de campagne/.test(x)));
  assert.ok(m.some((x) => /écran « wiki » : 0 Ko à lui seul/.test(x)));
  assert.ok(m.some((x) => /écran « wiki » : \d+ Ko avec le socle et le noyau/.test(x)));
  assert.ok(!m.some((x) => /connexion/.test(x)), 'connexion reste sous les plafonds');
  fs.renameSync(path.join(D, 'chunks/wiki-a.css'), path.join(D, 'chunks/wiki-b.css'));
  try {
    assert.ok(horsBudget(poids(D, 'fr')).some((x) => x.message === 'fichier du manifeste absent : chunks/wiki-a.css'));
  } finally { fs.renameSync(path.join(D, 'chunks/wiki-b.css'), path.join(D, 'chunks/wiki-a.css')); }
  assert.equal(manifesteDe('<html></html>'), null);
  assert.equal(manifesteDe('<script type="application/json" id="gdg-paquets">{pas du json</script>'), null);
  assert.match(horsBudget({ socle: 0, noyau: 0, vues: {}, ecrans: {}, manquants: [], avecManifeste: false })[0].message, /non découpé/);
  assert.ok(BUDGETS.socle <= 600 * 1024, 'objectif UX13 : socle sous 600 Ko');
});

test('thèmes : tous ceux de core/theme.js au niveau version, les deux plus difficiles en font partie', () => {
  const tous = tousLesThemes(ROOT);
  assert.ok(tous.length >= 2, tous.join(','));
  assert.equal(new Set(tous).size, tous.length);
  for (const t of themesDifficiles(2, ROOT)) assert.ok(tous.includes(t), t);
});

test('plan des captures : paires langue × largeur × thème au niveau chantier, chaque thème au niveau version, moteur réglable', { skip: !python && 'python3 ou Pillow absent' }, () => {
  const plan = (...a) => {
    const r = spawnSync('python3', ['test/forge/lib/affichage.py', '--plan', ...a], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, QA9_THEMES: 'clair,sombre,brume', QA9_DIFFICILES: 'clair,sombre', GRIMOIRE_CAPTURES: path.join(D, 'refs') } });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout.trim().split('\n').pop());
  };
  const ch = plan('--niveau=chantier');
  assert.ok(ch.combos.every((c) => c[3] === null && ['clair', 'sombre'].includes(c[2])), 'chantier : les deux thèmes difficiles, tous les écrans');
  const paires = (i, j) => new Set(ch.combos.map((c) => `${c[i]}|${c[j]}`));
  assert.equal(paires(0, 1).size, 2 * 4, 'langue × largeur');
  assert.equal(paires(0, 2).size, 2 * 2, 'langue × thème');
  assert.equal(paires(1, 2).size, 4 * 2, 'largeur × thème');
  assert.deepEqual([...new Set(ch.combos.map((c) => c[1]))].sort((a, b) => a - b), [390, 820, 1366, 1920]);
  assert.deepEqual(ch.roles, ['remy']);
  assert.equal(ch.references, path.join(D, 'refs'));
  const v = plan('--niveau=version');
  assert.equal(v.combos.length, 2 * 4 + 4, 'couverture complète des deux thèmes difficiles, puis chaque autre thème à chaque largeur');
  const autres = v.combos.filter((c) => c[2] === 'brume');
  assert.deepEqual(autres.map((c) => c[1]), [390, 820, 1366, 1920]);
  assert.deepEqual(new Set(autres.map((c) => c[0])), new Set(['fr', 'en']));
  assert.ok(autres.every((c) => c[3] && new RegExp(c[3]).test('fiche') && !new RegExp(c[3]).test('settings-securite')), 'écrans clés seulement');
  assert.deepEqual(v.roles, ['remy', 'noah']);
  for (const n of ['firefox', 'webkit']) assert.equal(plan(`--navigateur=${n}`).navigateur, n);
  assert.notEqual(spawnSync('python3', ['test/forge/lib/affichage.py', '--plan', '--navigateur=lynx'], { cwd: ROOT, encoding: 'utf8' }).status, 0);
});

test('comparateur maison : tolérance, masque des zones vivantes, seuil, taille différente, planche échappée', { skip: !python && 'python3 ou Pillow absent' }, () => {
  const r = spawnSync('python3', ['test/forge/lib/comparer.py', '--test'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /auto-vérification réussie/);
});

test('exceptions d’accessibilité : un constat connu ne vaut avertissement que là où l’exception le couvre (motif et thèmes)', { skip: !python && 'python3 ou Pillow absent' }, () => {
  const code = [
    'import json, affichage as a',
    // exception d'exemple (le fichier du dépôt est vide dès que les défauts connus sont corrigés)
    "e = [{'motif': '^contraste : span\\\\. « (Page commune|Shared page) » 4\\\\.4\\\\d:1 \\\\(dans pill ok\\\\)$', 'themes': ['atlas'], 'raison': 'exemple du test'}]",
    'assert isinstance(a.exceptions_acces(), list)',
    "c = 'contraste : span. « Page commune » 4.43:1 (dans pill ok)'",
    "print(json.dumps([bool(a.excepte(e, c, {'e-quest fr 390 atlas', 'e-rumor en 1366 atlas'})), bool(a.excepte(e, c, {'e-quest fr 390 atlas', 'e-quest fr 390 forge'})), bool(a.excepte(e, 'contraste : span. « Autre » 3.1:1 (dans pill ok)', {'x fr 390 atlas'}))]))",
  ].join('\n');
  const r = spawnSync('python3', ['-c', code], { cwd: path.join(ROOT, 'test/forge/lib'), encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim().split('\n').pop()), [true, false, false]);
  const exc = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/forge/donnees/exceptions-qa9.json'), 'utf8'));
  for (const x of exc.acces) { assert.ok(x.raison && x.raison.length > 20, 'une raison par exception'); assert.doesNotThrow(() => new RegExp(x.motif)); }
});

test('manifeste des références dans le dépôt : lisible, vide tant que les références ne sont pas prises', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/forge/donnees/captures-manifeste.json'), 'utf8'));
  assert.equal(m.v, 1);
  assert.equal(typeof m.captures, 'object');
  for (const [k, h] of Object.entries(m.captures)) assert.match(h, /^[0-9a-f]{64}$/, k);
  const masques = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/forge/donnees/qa9-masques.json'), 'utf8'));
  assert.ok(masques.tolerance > 0 && masques.seuil > 0 && masques.seuil < 0.05);
});

test('heure figée du navigateur : la date seulement, jamais l’horloge factice de Playwright (minuteries et images d’animation restent réelles)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'test/forge/lib/affichage.py'), 'utf8');
  assert.ok(!/\.clock\.(set_fixed_time|install|set_system_time|pause_at)/.test(src.replace(/^\s*#.*$/gm, '')), 'pas de page.clock (elle prend toutes les minuteries de la page)');
  const gabarit = src.match(/DATE_FIGEE = """([\s\S]*?)"""/)[1];
  assert.equal(gabarit.split('%s').length, 2, 'un seul emplacement pour l’heure');
  const ctx = vm.createContext({});
  vm.runInContext(gabarit.replace('%s', JSON.stringify('2026-12-14T11:47:00.000Z')), ctx);
  const r = vm.runInContext(`[Date.now(), new Date().toISOString(), typeof Date(), new Date(2020, 0, 1).getFullYear(), new Date() instanceof Date,
    new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', hour: '2-digit', minute: '2-digit' }).format(),
    new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', hour: '2-digit' }).formatToParts()[0].value,
    new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', year: 'numeric' }).format(new Date(0))]`, ctx);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), [Date.parse('2026-12-14T11:47:00.000Z'), '2026-12-14T11:47:00.000Z', 'string', 2020, true, '11:47', '11', '1970']);
});

test('captures posées : transitions de vue neutralisées et attendues, fenêtre des liens vers une section des réglages attendue', () => {
  const src = fs.readFileSync(path.join(ROOT, 'test/forge/lib/affichage.py'), 'utf8');
  const figer = src.match(/FIGER = """([\s\S]*?)"""/)[1];
  assert.match(figer, /::view-transition-old\(\*\)[^{]*\{ animation: none !important; \}/, 'une transition de vue se termine aussitôt');
  assert.match(src, /ECRAN_POSE = "\(\) => !document\.documentElement\.dataset\.vt && !document\.getElementById\('view'\)\?\.hasAttribute\('aria-busy'\)"/);
  // la fenêtre de la Forge couvre celle de l'appli, et l'appli la mesure à l'horloge monotone (l'heure des captures est figée)
  const reglages = fs.readFileSync(path.join(ROOT, 'web/src/views/settings.js'), 'utf8');
  const fenetre = [...reglages.matchAll(/gotoUntil = (\w+(?:\.\w+)?)\(\) \+ (\d+)/g)];
  assert.equal(fenetre.length, 2, 'deux entrées dans la fenêtre (arrivée, rendu)');
  for (const [, horloge, ms] of fenetre) {
    assert.equal(horloge, 'performance.now');
    assert.ok(Number(src.match(/FENETRE_REGLAGES = ([\d.]+)/)[1]) * 1000 > Number(ms));
  }
  assert.match(reglages, /performance\.now\(\) < \(ctx\.ui\.gotoUntil \|\| 0\)/);
  // 4.3 : la fin de la fenêtre se lit aussi dans l'appli (crochet des tests), sous les mêmes noms
  const appli = src.match(/RESTE_FENETRE_APPLI = \(([\s\S]*?)\)\n/)[1];
  assert.match(appli, /window\.__GDG\?\.app\?\.ctx\?\.\(\)\?\.ui/);
  assert.match(appli, /\(u\.gotoUntil \|\| 0\) \+ 100 - performance\.now\(\)/);
  assert.doesNotMatch(src, /wait_for_function\(RESTE_FENETRE_APPLI/, 'lue à la demande, pas à chaque image (app.ctx() lit les données)');
  assert.match(reglages, /ctx\.ui\.goto = id; ctx\.ui\.gotoUntil = performance\.now\(\)/);
  assert.match(fs.readFileSync(path.join(ROOT, 'web/src/main.js'), 'utf8'), /window\.__GDG = \{ app,/);
  assert.match(fs.readFileSync(path.join(ROOT, 'web/src/core/app.js'), 'utf8'), /ctx: \(\) => makeCtx\(currentRoute\(\)\)/);
});

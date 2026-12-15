// La Forge (docs/FORGE.md) : lanceur scripts/forge.mjs. Couches découvertes sans être connues, couche absente signalée
// sans échouer, code de sortie (1 si une couche échoue, 2 si la commande est mal écrite, 3 avec --exiger-porte),
// choix par niveau, tests des fichiers touchés, lecture des sorties, régressions, porte de version, rapport.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { lireArguments, decouvrirCouches, choisir, testsPourFichiers, lireSortieNodeTest, lireSortieE2e, regressions, porte } from '../forge/lib/lanceur.mjs';
import { ATTENDUES, codeDeFichier } from '../forge/lib/couches-prevues.mjs';
import { rapportMarkdown, rapportHtml } from '../forge/lib/rapport.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FORGE = path.join(ROOT, 'scripts', 'forge.mjs');
let D;
const COUCHE = (code, corps) => `export const couche = { code: '${code}', nom: { fr: 'Essai ${code}' }, niveaux: ['nuit'] };\nexport async function lancer({ journal }) {\n${corps}\n}\n`;

before(() => {
  D = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-lanceur-'));
  fs.mkdirSync(path.join(D, 'couches'));
  // QA3 : verte ou rouge selon FORGE_ESSAI ; QA8 : lève une erreur
  fs.writeFileSync(path.join(D, 'couches', 'qa3-essai.mjs'), COUCHE('QA3', "  journal('bonjour');\n  const rouge = process.env.FORGE_ESSAI === 'rouge';\n  return { ok: !rouge, chiffres: { verifies: 4, echecs: rouge ? 1 : 0 }, problemes: rouge ? [{ message: 'défaut <script>alert(1)</script>', ou: 'x.js:1' }] : [], couvre: ['route:GET /me'] };"));
  fs.writeFileSync(path.join(D, 'couches', 'qa8-boom.mjs'), COUCHE('QA8', "  throw new Error('panne de la couche');"));
});
after(() => fs.rmSync(D, { recursive: true, force: true }));

const forge = (args, env = {}) => {
  const r = spawnSync(process.execPath, [FORGE, `--dossier-couches=${path.join(D, 'couches')}`, `--rapport=${path.join(D, 'rapport')}`, ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env } });
  const f = path.join(D, 'rapport', 'rapport.json');
  return { code: r.status, sortie: r.stdout + r.stderr, rapport: fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null };
};

test('lanceur : une couche verte → code 0 et rapport (json, md, html) ; rouge ensuite → code 1 et régression par rapport au précédent', () => {
  const vert = forge(['--couches=QA3']);
  assert.equal(vert.code, 0, vert.sortie);
  assert.match(vert.sortie, /\[QA3\] bonjour/);
  assert.equal(vert.rapport.etapes[0].etat, 'ok');
  assert.deepEqual(vert.rapport.etapes[0].chiffres, { verifies: 4, echecs: 0 });
  for (const f of ['rapport.md', 'rapport.html', 'couvertures.json']) assert.ok(fs.existsSync(path.join(D, 'rapport', f)), f);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(D, 'rapport', 'couvertures.json'), 'utf8')).couches.QA3.couvre, ['route:GET /me']);

  const rouge = forge(['--couches=QA3'], { FORGE_ESSAI: 'rouge' });
  assert.equal(rouge.code, 1, rouge.sortie);
  assert.equal(rouge.rapport.etapes[0].etat, 'echec');
  assert.ok(fs.existsSync(path.join(D, 'rapport', 'precedent.json')));
  const reg = rouge.rapport.regressions.map((x) => x.message);
  assert.ok(reg.includes('QA3 : verte au rapport précédent, en échec maintenant'), reg.join('\n'));
  assert.ok(reg.includes('QA3 : echecs 0 → 1'), reg.join('\n'));
  const html = fs.readFileSync(path.join(D, 'rapport', 'rapport.html'), 'utf8');
  assert.ok(!html.includes('<script'), 'le rapport HTML échappe les messages et ne porte aucun script');
  assert.ok(html.includes('défaut &lt;script&gt;'));
  assert.match(fs.readFileSync(path.join(D, 'rapport', 'rapport.md'), 'utf8'), /## Régressions\n\n- QA3 : verte au rapport précédent/);
});

test('lanceur : une couche prévue mais absente est signalée sans échouer ; une couche qui lève une erreur échoue', () => {
  const r = forge(['--couches=QA3,QA9']);
  assert.equal(r.code, 0, r.sortie);
  assert.deepEqual(r.rapport.absentes.map((a) => a.code), ['QA9']);
  assert.match(r.sortie, /Couches absentes \(signalées, pas fatales\) : QA9/);
  assert.match(fs.readFileSync(path.join(D, 'rapport', 'rapport.md'), 'utf8'), /\| QA9 \| .+ \| ○ absente \|/);
  const boom = forge(['--couches=QA8']);
  assert.equal(boom.code, 1);
  assert.match(boom.rapport.etapes[0].problemes[0].message, /la couche a levé une erreur : Error: panne de la couche/);
});

test('lanceur : commande mal écrite → code 2 ; --exiger-porte sur un passage partiel → code 3 ; --liste', () => {
  for (const a of [['--couches=QA99'], ['--niveau=tempete'], ['--vite']]) assert.equal(forge(a).code, 2, a.join(' '));
  assert.equal(forge(['--couches=QA3', '--exiger-porte']).code, 3);
  const l = forge(['--liste']);
  assert.equal(l.code, 0);
  assert.match(l.sortie, /QA3 +Essai QA3 — niveaux : nuit/);
  assert.match(l.sortie, /Éclair : UNIT\b/);
});

test('lanceur : une couche illisible fait échouer le passage et figure au rapport', () => {
  fs.writeFileSync(path.join(D, 'couches', 'qa10-illisible.mjs'), "export const couche = { code: 'QA10' };\n");
  try {
    const r = forge(['--couches=QA3']);
    assert.equal(r.code, 1);
    assert.equal(r.rapport.erreursCouches.length, 1);
    assert.match(r.rapport.erreursCouches[0].message, /lancer/);
  } finally { fs.rmSync(path.join(D, 'couches', 'qa10-illisible.mjs')); }
});

test('découverte des couches : code lu dans le module, fichier mal nommé refusé, dossier absent vide', async () => {
  const { couches, erreurs } = await decouvrirCouches(path.join(D, 'couches'));
  assert.deepEqual(couches.map((c) => c.code), ['QA3', 'QA8']);
  assert.equal(erreurs.length, 0);
  fs.writeFileSync(path.join(D, 'couches', 'qa4-mal-nomme.mjs'), COUCHE('QA5', 'return { ok: true };'));
  try {
    const r = await decouvrirCouches(path.join(D, 'couches'));
    assert.match(r.erreurs[0].message, /annonce QA4 mais la couche dit QA5/);
  } finally { fs.rmSync(path.join(D, 'couches', 'qa4-mal-nomme.mjs')); }
  assert.deepEqual(await decouvrirCouches(path.join(D, 'rien')), { couches: [], erreurs: [] });
  assert.equal(codeDeFichier('qa12-rapport.mjs'), 'QA12');
  assert.equal(codeDeFichier('outil.mjs'), null);
  const vraies = await decouvrirCouches(path.join(ROOT, 'test', 'forge', 'couches'));
  assert.deepEqual(vraies.erreurs, []);
  for (const c of ['QA1', 'QA2']) assert.ok(vraies.couches.some((x) => x.code === c), c);
});

test('choix par niveau : éclair, chantier (scénarios seulement avec --e2e), version (lint dans QA2), couches absentes, passage partiel', () => {
  const c = (code, niveaux, ordre = 50) => ({ code, nom: { fr: code }, niveaux, ordre, fichier: `${code}.mjs` });
  const couches = [c('QA1', ['eclair', 'chantier', 'version', 'nuit'], 90), c('QA2', ['eclair', 'chantier', 'version', 'nuit'], 10), c('QA4', ['chantier', 'version', 'nuit'])];
  const codes = (x) => x.plan.map((p) => p.code);
  const e = choisir({ niveau: 'eclair', couches });
  assert.deepEqual(codes(e), ['QA2', 'UNIT', 'QA1']);
  assert.equal(e.plan.find((p) => p.code === 'UNIT').mode, 'touches');
  const ch = choisir({ niveau: 'chantier', couches });
  assert.deepEqual(codes(ch), ['QA2', 'UNIT', 'BUILD', 'QA4', 'E2E', 'QA1']);
  assert.match(ch.plan.find((p) => p.code === 'E2E').saute, /--e2e/);
  assert.deepEqual(ch.absentes, ATTENDUES.chantier.filter((x) => !['QA1', 'QA2', 'QA4'].includes(x)));
  const ch2 = choisir({ niveau: 'chantier', couches, e2e: 'wiki' });
  assert.equal(ch2.plan.find((p) => p.code === 'E2E').filtre, 'wiki');
  assert.equal(ch2.plan.find((p) => p.code === 'E2E').saute, null);
  assert.ok(!codes(choisir({ niveau: 'version', couches })).includes('LINT'), 'le lint passe par QA2');
  assert.ok(codes(choisir({ niveau: 'version', couches: couches.slice(0, 1) })).includes('LINT'), 'sans QA2, le lint tourne seul');
  const p = choisir({ niveau: 'eclair', couches, demandees: ['E2E', 'QA6', 'ZZ'] });
  assert.deepEqual(codes(p), ['BUILD', 'E2E']);
  assert.deepEqual(p.absentes, ['QA6']);
  assert.deepEqual(p.inconnues, ['ZZ']);
  // --couches=…,E2E avec --e2e : le filtre est gardé (avant : toute la suite)
  assert.equal(choisir({ niveau: 'chantier', couches, demandees: ['E2E'], e2e: 'carte vivante' }).plan.find((x) => x.code === 'E2E').filtre, 'carte vivante');
  assert.equal(p.plan.find((x) => x.code === 'E2E').filtre, null);
});

test('arguments de la ligne de commande', () => {
  assert.deepEqual(lireArguments([]), { niveau: 'eclair', couches: null, rapport: null, e2e: null, base: 'main', exigerPorte: false, liste: false, dossierCouches: null, aide: false, coeurs: null });
  const o = lireArguments(['--niveau=chantier', '--couches=qa2, unit', '--e2e=wiki=x', '--exiger-porte']);
  assert.equal(o.niveau, 'chantier');
  assert.deepEqual(o.couches, ['QA2', 'UNIT']);
  assert.equal(o.e2e, 'wiki=x');
  assert.equal(o.exigerPorte, true);
  assert.throws(() => lireArguments(['--niveau=x']), /niveau inconnu/);
  assert.throws(() => lireArguments(['--rapide']), /option inconnue/);
  // 4.3 (Forge express) : budget de cœurs
  assert.equal(lireArguments(['--coeurs=4']).coeurs, 4);
  assert.equal(lireArguments(['--coeurs=1']).coeurs, 1);
  for (const x of ['0', '-2', '1.5', 'beaucoup', '']) assert.throws(() => lireArguments([`--coeurs=${x}`]), /coeurs/, x);
});

test('tests des fichiers touchés : le test lui-même, ceux qui importent le fichier, la doc, la Forge ; repli sur tout', () => {
  const t = (fichiers, o) => testsPourFichiers(ROOT, fichiers, o);
  assert.deepEqual(t(['test/server/mcp.test.js', 'web/src/styles/base.css', 'docs/notes.txt']), { tests: ['test/server/mcp.test.js'], tout: false, raison: null });
  assert.ok(t(['shared/modules.js']).tests.includes('test/shared/modules.test.js'));
  assert.ok(t(['docs/GUIDE_MJ.md']).tests.includes('test/shared/help.test.js'));
  assert.ok(t(['scripts/forge.mjs']).tests.includes('test/server/forge-lanceur.test.js'));
  assert.equal(t(['scripts/release.mjs']).tout, false, 'un script sans test ne force pas tout');
  assert.equal(t(['test/server/helpers.js']).tout, true);
  assert.equal(t(['server/lib/nexiste-pas-encore.js']).tout, true);
  const routes = t(['server/routes/polls.js'], { routesParFichier: new Map([['server/routes/polls.js', ['GET /x']]]), tracesRoutes: new Map([['test/server/mcp.test.js', new Set(['GET /x'])]]) });
  assert.ok(routes.tests.includes('test/server/mcp.test.js'), 'un test qui appelle une route du fichier est lancé');
});

test('lecture des sorties de node --test et des scénarios', () => {
  const s = lireSortieNodeTest('# tests 10\n# pass 8\n# fail 1\n# skipped 1\nnot ok 3 - un test\n# tests 5\n# pass 5\n# fail 0\n# skipped 0\n');
  assert.deepEqual(s, { tests: 15, pass: 13, fail: 1, skipped: 1, echecs: ['un test'] });
  const e = lireSortieE2e('[1] 3 réussi(s), 0 échec(s), 0 ignoré(s) en 4 s\n--- ÉCHEC : test_wiki.py::test_creer\n10 réussi(s), 1 échec(s), 2 ignoré(s) en 9 s (3 navigateurs)\n');
  assert.deepEqual(e, { reussis: 10, echecs: 1, ignores: 2, noms: ['test_wiki.py::test_creer'], resume: true });
});

test('régressions et porte de version', () => {
  const avant = { etapes: [{ code: 'QA1', etat: 'ok', chiffres: { couverts: 10, non_couverts: 2, duree: 3 }, problemes: [] }, { code: 'QA2', etat: 'echec', chiffres: {}, problemes: [{ message: 'vieux', ou: 'a' }] }] };
  const apres = { etapes: [{ code: 'QA1', etat: 'echec', chiffres: { couverts: 9, non_couverts: 3, duree: 1 }, problemes: [{ message: 'nouveau', ou: 'b' }] }, { code: 'QA2', etat: 'echec', chiffres: {}, problemes: [{ message: 'vieux', ou: 'a' }] }] };
  assert.deepEqual(regressions(apres, avant).map((x) => x.message), ['QA1 : verte au rapport précédent, en échec maintenant', 'QA1 : nouveau problème : nouveau (b)', 'QA1 : couverts 10 → 9', 'QA1 : non_couverts 2 → 3']);
  assert.deepEqual(regressions(apres, null), []);
  // chiffres comparés seulement entre passages du même niveau et de même portée (fichiers touchés, filtre des scénarios)
  const unit = (portee, tests, niveau = 'eclair') => ({ niveau, etapes: [{ code: 'UNIT', etat: 'ok', portee, chiffres: { tests }, problemes: [] }] });
  assert.deepEqual(regressions(unit('fichiers touchés ab12', 166), unit('complet', 1544)), []);
  assert.deepEqual(regressions(unit('complet', 1500, 'chantier'), unit('complet', 1544)), []);
  assert.deepEqual(regressions(unit('complet', 1500), unit('complet', 1544)).map((x) => x.message), ['UNIT : tests 1544 → 1500']);
  const vert = [{ code: 'QA1', etat: 'ok' }, { code: 'E2E', etat: 'ok' }];
  assert.deepEqual(porte({ niveau: 'version', partiel: false, etapes: vert, absentes: [] }), { evaluee: true, verte: true, raisons: [] });
  assert.deepEqual(porte({ niveau: 'version', partiel: false, etapes: [{ code: 'E2E', etat: 'ignoree' }], absentes: ['QA5'] }).raisons, ['scénarios de navigateur non lancés', 'QA5 absente']);
  assert.equal(porte({ niveau: 'chantier', partiel: false, etapes: vert, absentes: [] }).evaluee, false);
  assert.equal(porte({ niveau: 'nuit', partiel: true, etapes: vert, absentes: [] }).evaluee, false);
});

test('rapport : catalogue, cas en attente, place des captures QA9, page autonome', () => {
  const r = {
    format: 1, date: '2026-12-07T10:00:00.000Z', duree: 75, niveau: 'version', demandees: null, branche: 'b', commit: 'abc1234', base: 'main', absentes: [], erreursCouches: [], regressions: [], evolutions: [], precedent: null,
    porte: { evaluee: true, verte: true, raisons: [] },
    etapes: [{ code: 'QA1', type: 'couche', nom: { fr: 'Catalogue' }, etat: 'ok', duree: 1, chiffres: { elements: 2, cas: 1, couverts: 1, non_couverts: 1, en_attente: 1 }, problemes: [], avertissements: [],
      details: { catalogue: { parGenre: { route: { elements: 2, cas: 1, couverts: 1, nonCouverts: 1 } }, nonCouverts: [{ cle: 'route:GET /b', cas: ['x.y'] }], enAttente: [{ id: 'questions.q', titre: 'Question', question: 'Faut-il ?' }], domaines: [], traces: null } } }],
  };
  const md = rapportMarkdown(r);
  for (const x of ['Porte de version : VERTE', '### Cas en attente (1)', 'Faut-il ?', '`route:GET /b`', '## Captures changées (QA9)']) assert.ok(md.includes(x), x);
  const html = rapportHtml(r);
  assert.match(html, /^<!DOCTYPE html>/);
  assert.ok(!/<script|<link|src="http/.test(html), 'aucune ressource extérieure, aucun script');
  assert.ok(html.includes('Captures changées (QA9)'));
});

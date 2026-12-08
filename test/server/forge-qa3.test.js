// Forge, couche QA3 (3.1, lot 5) : générateur de fiches, propriétés, outil de mutation (sur un petit dépôt factice).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { donnees, ficheAuHasard, niveauDe } from '../forge/lib/qa3-generateur.mjs';
import { proprietes, invariantsEtat, nombres, sauverRelire } from '../forge/lib/qa3-proprietes.mjs';
import { jetons, mutantsDe, muter, execute, passageMutation } from '../forge/lib/qa3-mutation.mjs';
import { couche, REGLAGES, graineDepart, rapportMutation } from '../forge/couches/qa3-proprietes.mjs';
import { ATTENDUES, codeDeFichier } from '../forge/lib/couches-prevues.mjs';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const D = donnees(RACINE);

test('QA3 : couche déclarée et attendue à chaque niveau, graine affichée', () => {
  assert.equal(couche.code, 'QA3');
  assert.equal(codeDeFichier('qa3-proprietes.mjs'), 'QA3');
  for (const n of ['chantier', 'version', 'nuit']) { assert.ok(couche.niveaux.includes(n)); assert.ok(ATTENDUES[n].includes('QA3'), n); }
  assert.ok(REGLAGES.chantier.fiches >= 200, 'quelques centaines de fiches au niveau chantier');
  assert.equal(REGLAGES.nuit.mutants, 0, 'la nuit : tous les mutants');
  assert.equal(graineDepart('chantier'), 1);
  assert.equal(graineDepart('nuit', new Date('2026-12-08T03:00:00Z')), 20261208000);
});

test('QA3 : générateur reproductible, toutes les versions de règles, niveaux 1 à 20', () => {
  const a = ficheAuHasard(42, D), b = ficheAuHasard(42, D);
  assert.deepEqual(a.recette, b.recette, 'même graine, même recette');
  const versions = new Set(), classes = new Set();
  let haut = 0;
  for (let g = 1; g <= 60; g++) {
    const f = ficheAuHasard(g, D);
    versions.add(f.recette.ruleset); classes.add(f.recette.classe);
    const n = niveauDe(f.sheet);
    assert.ok(n >= 1 && n <= 20, `niveau ${n} (graine ${g})`);
    haut = Math.max(haut, n);
  }
  assert.deepEqual([...versions].sort(), ['a5e', 'bfrd', 'srd51', 'srd52']);
  assert.ok(classes.size >= 15, `${classes.size} classes tirées`);
  assert.ok(haut >= 15, 'des hauts niveaux aussi');
});

test('QA3 : propriétés vertes sur quelques fiches ; un invariant cassé est vu', () => {
  for (let g = 1; g <= 6; g++) {
    const r = proprietes(g, D, { gestes: 15 });
    assert.deepEqual(r.problemes, [], `graine ${g}`);
    assert.ok(r.gestes + r.refus > 0);
  }
  const s = sauverRelire(ficheAuHasard(3, D).sheet);
  assert.deepEqual(invariantsEtat(s).e, []);
  const trop = structuredClone(s); trop.hp.current = 9999;
  assert.match(invariantsEtat(trop).e.join(' | '), /PV enregistrés hors bornes/);
  const neg = structuredClone(s); neg.slots = { 1: { max: 2, used: -1 } };
  assert.match(invariantsEtat(neg).e.join(' | '), /négatifs/);
  // nombres à plat : les textes ne comptent pas (ils changent avec la langue), les booléens si
  assert.deepEqual(nombres({ a: 1, b: 'x', c: [true, { d: 2 }] }), { a: 1, 'c[0]': 1, 'c[1].d': 2 });
});

test('QA3 : découpage du code (chaînes, gabarits, commentaires, expressions régulières sautés)', () => {
  const src = "const a = b < 3 && 'x < y'; // c > d\nconst r = /a+b/g.test(`t ${x > 1} u`); /* 1 + 2 */ const q = n / 2 - m;";
  const v = jetons(src).map((t) => t.v);
  assert.ok(v.includes('<') && v.includes('&&') && v.includes('3'));
  assert.ok(!v.includes('y') && !v.includes('d') && !v.includes('u'), 'ni chaîne, ni commentaire, ni gabarit');
  assert.ok(!v.includes('a+b') && !v.includes('1'), 'ni expression régulière, ni code dans un gabarit');
  assert.deepEqual(v.slice(-9), ['const', 'q', '=', 'n', '/', '2', '-', 'm', ';']);
});

test('QA3 : mutants (opérateurs, conditions, constantes) ; données et ?? enchaînés laissés', () => {
  const src = "export function f(n, o) { if (n <= 0 && !o.x) return Math.max(1, n * 2 - 1); return o.a ?? o.b ?? true; }\nconst T = [['javelin', 6], [3, 13]];\nconst F = { page: 50, n: x[2] };";
  const m = mutantsDe(src, 'f.js');
  const desc = m.map((x) => `${x.avant}→${x.apres}`);
  for (const attendu of ['<=→<', '<=→>', '&&→||', '!→', 'max→min', '*→/', '-→+', '0→1', '2→3', 'true→false']) assert.ok(desc.includes(attendu), attendu);
  assert.ok(!desc.some((x) => x.startsWith('??')), 'a ?? b ?? c : pas de mutant invalide');
  assert.ok(!desc.includes('6→7') && !desc.includes('13→14'), 'lignes de données laissées');
  assert.ok(!desc.includes('50→51'), 'numéro de page laissé');
  assert.ok(desc.includes('2→3') && m.some((x) => x.ligne === 3 && x.avant === '2'), 'un indice x[2] reste mutable');
  const un = m.find((x) => x.avant === '<=' && x.apres === '<');
  assert.match(muter(src, un), /if \(n < 0 &&/);
  // couverture : le bloc le plus intérieur décide
  assert.equal(execute([[0, 100, 1], [10, 20, 0]], 15), false);
  assert.equal(execute([[0, 100, 1], [10, 20, 0]], 25), true);
  assert.equal(execute([], 5), false);
});

test('QA3 : passage de mutation sur un petit dépôt factice (tués, survivant, non couvert, rapport)', async () => {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-qa3-faux-'));
  try {
    fs.writeFileSync(path.join(racine, 'package.json'), JSON.stringify({ type: 'module' }));
    fs.mkdirSync(path.join(racine, 'shared', 'rules'), { recursive: true });
    fs.mkdirSync(path.join(racine, 'test', 'shared'), { recursive: true });
    fs.writeFileSync(path.join(racine, 'shared', 'rules', 'calc.js'), 'export function prix(n, remise) { if (n <= 0) return 0; return n * 10 - remise; }\nexport const jamais = () => true;\n');
    fs.writeFileSync(path.join(racine, 'test', 'shared', 'calc.test.js'), "import test from 'node:test';\nimport assert from 'node:assert/strict';\nimport { prix } from '../../shared/rules/calc.js';\ntest('prix', () => { assert.equal(prix(2, 1), 19); assert.equal(prix(0, 5), 0); assert.equal(prix(1, 0), 10); });\n");
    const r = await passageMutation({ racine, fichiers: ['shared/rules/calc.js'], avecControle: false, budgetMs: 120000 });
    assert.equal(r.testsRouges.length, 0);
    assert.equal(r.total, r.lances + r.invalides);
    assert.ok(r.tues >= 5, `${r.tues} tués`);
    assert.equal(r.nonCouverts, 1, 'jamais() n’est appelée par aucun test');
    assert.ok(r.rescapes.some((x) => x.avant === 'true' && x.etat === 'non-couvert'));
    assert.ok(r.score > 50 && r.score < 100);
    const md = rapportMutation(r, { niveau: 'chantier', graine: 1 });
    assert.match(md, /Score : [\d.]+ %/);
    assert.match(md, /calc\.js:2 .*aucun test n’y passe/);
    // le dépôt lui-même n'a pas été touché
    assert.match(fs.readFileSync(path.join(racine, 'shared', 'rules', 'calc.js'), 'utf8'), /n <= 0/);
  } finally { fs.rmSync(racine, { recursive: true, force: true }); }
});

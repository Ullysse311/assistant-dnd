// Forge, couche QA10 (données et exploitation) : ses outils, sans lancer la couche (longue) elle-même.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { couche, reglages, PARTIES } from '../forge/couches/qa10-exploitation.mjs';
import { empreinteBase, differences, quantile } from '../forge/lib/exploitation-outils.mjs';
import { etiquettes } from '../forge/lib/exploitation-montees.mjs';
import { ATTENDUES, codeDeFichier } from '../forge/lib/couches-prevues.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('QA10 : couche déclarée et attendue aux niveaux chantier, version et nuit', () => {
  assert.equal(couche.code, 'QA10');
  assert.equal(codeDeFichier('qa10-exploitation.mjs'), 'QA10');
  for (const n of ['chantier', 'version', 'nuit']) { assert.ok(couche.niveaux.includes(n)); assert.ok(ATTENDUES[n].includes('QA10'), n); }
  assert.deepEqual(PARTIES, ['montees', 'sauvegarde', 'deploiement', 'charge', 'endurance', 'pannes', 'banc']);
});

test('QA10 : réglages par niveau (la nuit joue long ; GRIMOIRE_ENDURANCE_MIN, GRIMOIRE_REPETITION_DOCKER)', () => {
  const c = reglages('chantier', {}), n = reglages('nuit', {});
  assert.equal(c.endurance.duree, 90);
  assert.equal(n.endurance.duree, 7200, 'deux heures la nuit');
  assert.ok(n.charge.duree > c.charge.duree && n.arrets > c.arrets);
  assert.equal(c.docker, false);
  assert.equal(n.docker, true);
  assert.equal(reglages('nuit', { GRIMOIRE_REPETITION_DOCKER: '0' }).docker, false);
  assert.equal(reglages('chantier', { GRIMOIRE_REPETITION_DOCKER: '1' }).docker, true);
  assert.equal(reglages('chantier', { GRIMOIRE_ENDURANCE_MIN: '20' }).endurance.duree, 1200);
});

test('QA10 : étiquettes depuis la 2.0 dans l’ordre des versions (2.10 après 2.9, 3.0 après 2.13)', () => {
  const l = etiquettes(ROOT);
  if (!l.length) return; // clone sans étiquettes
  assert.equal(l[0], 'v2.0.0');
  const i9 = l.indexOf('v2.9.0'), i10 = l.indexOf('v2.10.0');
  if (i9 >= 0 && i10 >= 0) assert.ok(i9 < i10);
  // 4.0 : les versions 3.x suivent les 2.x, et la dernière publiée est celle vers laquelle une mise à jour revient
  const i213 = l.indexOf('v2.13.0'), i300 = l.indexOf('v3.0.0');
  if (i213 >= 0 && i300 >= 0) assert.ok(i213 < i300);
  assert.ok(l.every((t) => /^v\d+\.\d+\.\d+$/.test(t) && Number(t.slice(1).split('.')[0]) >= 2), 'seulement des versions publiées depuis la 2.0');
});

test('QA10 : empreinte d’une base table par table (une ligne changée se voit, une copie est identique)', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-qa10-'));
  try {
    const a = path.join(d, 'a.db');
    const db = new Database(a);
    db.exec("CREATE TABLE t (id TEXT PRIMARY KEY, v TEXT, b BLOB); CREATE TABLE u (n INTEGER); INSERT INTO t VALUES ('x', 'un', x'00ff'), ('y', 'deux', NULL); INSERT INTO u VALUES (1), (2);");
    db.close();
    const b = path.join(d, 'b.db');
    fs.copyFileSync(a, b);
    const ea = empreinteBase(ROOT, a);
    assert.equal(ea.integrite, 'ok');
    assert.deepEqual(Object.keys(ea.tables), ['t', 'u']);
    assert.equal(ea.tables.t.lignes, 2);
    assert.deepEqual(differences(ea, empreinteBase(ROOT, b)), []);
    const w = new Database(b); w.prepare("UPDATE t SET v = 'trois' WHERE id = 'y'").run(); w.close();
    assert.deepEqual(differences(ea, empreinteBase(ROOT, b)), ['t (2 → 2 lignes)']);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test('QA10 : quantiles', () => {
  const v = Array.from({ length: 100 }, (_, i) => i + 1);
  assert.equal(quantile(v, 0.95), 95);
  assert.equal(quantile(v, 0.5), 50);
  assert.equal(quantile([], 0.95), 0);
});

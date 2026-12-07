// Revue serveur (2.10) : listes de types tenues à la main dans plusieurs fichiers, alignées sur services/entries.js
// (un type ajouté sans y penser finissait dans « Divers » de l'export Markdown ou sans nom dans le connecteur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TYPES } from '../../server/services/entries.js';
import { FOLDERS_FR, FOLDERS_EN } from '../../server/services/exporter.js';
import { TEXT } from '../../server/mcp/i18n.js';

test('chaque type d’entrée a son dossier dans l’export Markdown (fr, en) et son nom dans le connecteur', () => {
  for (const t of TYPES) {
    assert.ok(FOLDERS_FR[t], `dossier fr manquant : ${t}`);
    assert.ok(FOLDERS_EN[t], `dossier en manquant : ${t}`);
    assert.ok(TEXT.fr.types[t], `nom fr manquant (connecteur) : ${t}`);
    assert.ok(TEXT.en.types[t], `nom en manquant (connecteur) : ${t}`);
  }
  for (const m of [FOLDERS_FR, FOLDERS_EN, TEXT.fr.types, TEXT.en.types]) {
    for (const k of Object.keys(m)) assert.ok(TYPES.includes(k), `type inconnu : ${k}`);
  }
});

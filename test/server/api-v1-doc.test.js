// /api/v1 (3.1, lot 7, BK6) : la partie générée de docs/API.md et les descriptions OpenAPI (docs/openapi-v1.json,
// docs/openapi-v1.en.json) sont à jour avec le registre des routes. En cas d'échec : node scripts/doc-api.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fichiersAttendus } from '../../scripts/doc-api.mjs';
import { docV1, remplacerDoc, forme, MARQUE_DEBUT, MARQUE_FIN } from '../../server/api-v1/doc.js';
import { ROUTES } from '../../server/api-v1/routes.js';
import * as S from '../../server/api-v1/schemas.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('docs/API.md (partie /api/v1), docs/openapi-v1.json et docs/openapi-v1.en.json sont à jour', () => {
  for (const [rel, attendu] of Object.entries(fichiersAttendus(ROOT))) {
    const actuel = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.ok(actuel === attendu, `${rel} n'est pas à jour : lance « node scripts/doc-api.mjs »`);
  }
});

test('partie générée : une ligne par route, entre les deux marqueurs, le reste de API.md intact', () => {
  const g = docV1();
  assert.ok(g.startsWith(MARQUE_DEBUT) && g.endsWith(MARQUE_FIN));
  for (const r of ROUTES) assert.ok(g.includes(`| ${r.methode} | \`/v1${r.chemin}\` |`), `${r.methode} ${r.chemin}`);
  const md = `# Titre\n\navant\n\n${MARQUE_DEBUT}\nvieux\n${MARQUE_FIN}\n\naprès\n`;
  const out = remplacerDoc(md);
  assert.ok(out.startsWith('# Titre\n\navant\n\n') && out.endsWith('\n\naprès\n') && !out.includes('vieux'));
  assert.equal(remplacerDoc('sans marqueurs'), null);
  assert.equal(forme(S.B.commentaire), '{ body }');
  assert.equal(forme(S.PageEntrees), '{ items: […], next }');
});

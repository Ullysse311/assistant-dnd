// Documentation générée de /api/v1 (3.1, lot 7, BK6) : écrit la partie générée de docs/API.md (entre les marqueurs
// api-v1:debut et api-v1:fin) et docs/openapi-v1.json (français) + docs/openapi-v1.en.json (anglais), depuis le registre
// des routes (server/api-v1/routes.js). À relancer après tout changement du contrat ; test/server/api-v1-doc.test.js
// échoue tant que les fichiers ne sont pas à jour.
//   node scripts/doc-api.mjs           écrit les fichiers
//   node scripts/doc-api.mjs --check   vérifie seulement (code de sortie 1 si un fichier est en retard)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openapi } from '../server/api-v1/openapi.js';
import { remplacerDoc } from '../server/api-v1/doc.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Contenu attendu de chaque fichier généré : `{ chemin relatif: contenu }`. */
export function fichiersAttendus(root = ROOT) {
  const md = fs.readFileSync(path.join(root, 'docs', 'API.md'), 'utf8');
  const doc = remplacerDoc(md);
  if (doc == null) throw new Error('docs/API.md : marqueurs api-v1:debut / api-v1:fin introuvables');
  return {
    'docs/API.md': doc,
    'docs/openapi-v1.json': JSON.stringify(openapi({ lang: 'fr' }), null, 2) + '\n',
    'docs/openapi-v1.en.json': JSON.stringify(openapi({ lang: 'en' }), null, 2) + '\n',
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  let retard = 0;
  for (const [rel, contenu] of Object.entries(fichiersAttendus())) {
    const f = path.join(ROOT, rel);
    const avant = fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null;
    if (avant === contenu) continue;
    retard++;
    if (check) console.log(`en retard : ${rel}`);
    else { fs.writeFileSync(f, contenu); console.log(`écrit : ${rel}`); }
  }
  if (check && retard) process.exit(1);
  if (!retard) console.log('documentation de /api/v1 à jour');
}

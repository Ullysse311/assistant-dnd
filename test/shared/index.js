/* Point d'entrée pour `node --test test/shared` : Node 22 ne parcourt pas un répertoire passé en argument,
   il le résout comme un module (→ ce fichier). On charge donc ici tous les fichiers *.test.js du dossier.
   `npm run test:shared` (node --test test/shared/*.test.js) n'utilise pas ce fichier. */
import { readdirSync } from 'node:fs';

const dir = new URL('./', import.meta.url);
for (const f of readdirSync(dir).filter((x) => x.endsWith('.test.js')).sort()) await import(new URL(f, dir).href);

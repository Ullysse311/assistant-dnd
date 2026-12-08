// Forge, QA3 : contrôle rapide des propriétés (graines fixes), lancé comme un test par le passage de mutation
// (lib/qa3-mutation.mjs) : sortie 1 si une propriété tombe. node test/forge/lib/qa3-controle.mjs [--fiches=24] [--gestes=20]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { donnees } from './qa3-generateur.mjs';
import { proprietes } from './qa3-proprietes.mjs';

const arg = (n, d) => Number(process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d);
const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const d = donnees(racine);
let problemes = 0;
for (let g = 1; g <= arg('fiches', 24); g++) {
  const r = proprietes(g, d, { gestes: arg('gestes', 20) });
  for (const p of r.problemes) { if (problemes < 5) console.error(`graine ${p.graine}, geste ${p.etape ?? '-'} (${p.action ?? ''}) : ${p.regle} — ${p.message}`); problemes++; }
}
process.exit(problemes ? 1 : 0);

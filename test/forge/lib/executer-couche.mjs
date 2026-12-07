// La Forge : exécute UNE couche dans son propre processus (lancé par scripts/forge.mjs).
// Usage : node executer-couche.mjs <fichier de la couche> <arguments.json> <résultat.json>
// La couche reçoit { racine, niveau, journal, rapport, couvertures } ; chaque ligne de journal part sur la sortie standard.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const [fichier, argsJson, sortie] = process.argv.slice(2);
const args = JSON.parse(fs.readFileSync(argsJson, 'utf8'));
const ecrire = (r) => fs.writeFileSync(sortie, JSON.stringify(r));
try {
  const m = await import(pathToFileURL(fichier).href);
  if (typeof m.lancer !== 'function') throw new Error('la couche n’exporte pas « lancer »');
  const r = await m.lancer({ ...args, journal: (t) => process.stdout.write(`${String(t)}\n`) });
  if (!r || typeof r.ok !== 'boolean') throw new Error('« lancer » doit rendre { ok, chiffres, problemes, couvre }');
  ecrire({ ok: r.ok, chiffres: r.chiffres || {}, problemes: r.problemes || [], avertissements: r.avertissements || [], couvre: r.couvre || [], details: r.details || null });
  process.exit(0);
} catch (e) {
  ecrire({ ok: false, chiffres: {}, problemes: [{ message: `la couche a levé une erreur : ${e?.stack || e}`, ou: fichier }], couvre: [], erreur: true });
  process.exit(0);
}

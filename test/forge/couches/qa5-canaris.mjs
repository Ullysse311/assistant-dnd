// Forge, couche QA5 « Fuite zéro par canaris » : une chaîne unique semée dans chaque lieu privé (note privée, entrée
// des MJ, plan de séance, ambiance, fiche partagée « nom seul » ou « état », ligne du fil pour les MJ, combattant et
// jeton cachés, demande de jet secrète, jets privés, don pas encore ouvert, fichier privé, contenu maison pas publié,
// bilan de sécurité, clés et adresse de courriel, note d'un ancien membre, autre campagne, ancienne version privée,
// corbeille…), puis moissonnée chez chaque acteur par tous les chemins de lecture (voir lib/api-canaris.mjs). Un canari
// chez le mauvais acteur fait échouer la couche, avec son chemin et son champ.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { demarrerMonde, sortiesTentees } from '../lib/api-monde.mjs';
import { routesDeclarees, lireDeclarations } from '../lib/api-routes.mjs';
import { canaris } from '../lib/api-canaris.mjs';

export const couche = { code: 'QA5', nom: { fr: 'Fuite zéro par canaris', en: 'Zero leak (canaries)' }, niveaux: ['chantier', 'version', 'nuit'] };

/**
 * @param {{ racine: string, niveau: string, journal?: (t: string) => void }} o
 * @returns {Promise<{ ok: boolean, chiffres: Record<string, number>, problemes: { message: string, ou?: string }[], couvre: string[] }>}
 */
export async function lancer({ racine, niveau = 'chantier', journal = () => {} }) {
  const routes = await routesDeclarees(racine);
  const { decl } = await lireDeclarations(racine);
  const m = await demarrerMonde({ racine, journal, etats: ['E1'] });
  let r;
  try { r = await canaris(m, { routes, decl, journal }); } finally { await m.fermer(); }
  const problemes = [...r.problemes];
  if (sortiesTentees.length) problemes.push({ message: `sorties réseau tentées et refusées : ${sortiesTentees.length}`, ou: 'test/forge/lib/api-monde.mjs', bloque: true });
  // couvert : les routes GET lues pour chaque acteur ; les types d'entrée qui portent un canari
  const couvre = new Set(routes.filter((x) => x.methode === 'GET' && decl.has(x.cle) && !decl.get(x.cle).flux).map((x) => `route:${x.cle}`));
  for (const t of ['note', 'npc', 'plan', 'ambiance', 'event', 'clue', 'map', 'expedition']) couvre.add(`type:${t}`);
  return { ok: !problemes.some((p) => p.bloque !== false), chiffres: { ...r.chiffres, problemes: problemes.length, niveau: niveau === 'nuit' ? 2 : 1 }, problemes, couvre: [...couvre].sort() };
}

// ---- lancement seul : node test/forge/couches/qa5-canaris.mjs [--rapport=<dossier>]
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=').slice(1).join('=') ?? d;
  const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const niveau = arg('niveau', 'chantier');
  const res = await lancer({ racine, niveau, journal: (t) => console.log(t) });
  for (const p of res.problemes) console.log(`${p.bloque === false ? '·' : '✗'} ${p.message}${p.ou ? `  (${p.ou})` : ''}`);
  console.log(JSON.stringify(res.chiffres, null, 2));
  const dossier = arg('rapport');
  if (dossier) { fs.mkdirSync(dossier, { recursive: true }); fs.writeFileSync(path.join(dossier, 'QA5.json'), JSON.stringify({ couche, niveau, ...res }, null, 2)); }
  console.log(res.ok ? 'QA5 : vert' : 'QA5 : rouge');
  process.exit(res.ok ? 0 : 1);
}

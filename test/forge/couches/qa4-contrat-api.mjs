// Forge, couche QA4 « Contrat d'API » : chaque route de server/routes a sa déclaration d'accès
// (test/forge/acces/<fichier de route>.mjs) ; une route sans déclaration fait échouer la couche. Puis, sur un vrai
// serveur en mémoire avec de vrais identifiants :
//  1. matrice des droits : chaque route × chaque acteur (11, en entier) × les états de campagne par paires (5) ;
//  2. données hostiles sur chaque route (courtes au niveau chantier, longues la nuit) : jamais de 500 ni de pollution
//     du prototype ;
//  3. écritures rejouées : même Idempotency-Key sans double effet, gestes uniques sans double effet ;
//  4. (3.1, BK6) /api/v1 par jetons d'API : déclarations du registre, droits face à l'appli (jamais plus que le compte),
//     portées, jetons refusés, limite de débit, corps strict (test/forge/lib/api-v1.mjs).
// Rapport : statuts qui ne correspondent pas, routes non déclarées, 500 avec leur requête.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { demarrerMonde, sortiesTentees, ETATS } from '../lib/api-monde.mjs';
import { routesDeclarees, lireDeclarations, confronter } from '../lib/api-routes.mjs';
import { matrice } from '../lib/api-matrice.mjs';
import { hostile } from '../lib/api-hostile.mjs';
import { rejeu } from '../lib/api-rejeu.mjs';
import { contratV1 } from '../lib/api-v1.mjs';

export const couche = { code: 'QA4', nom: { fr: "Contrat d'API", en: 'API contract' }, niveaux: ['chantier', 'version', 'nuit'] };

/**
 * @param {{ racine: string, niveau: string, journal?: (t: string) => void, filtre?: RegExp, etapes?: string[] }} o
 *   `filtre` (routes dont la clé ou le fichier correspond) et `etapes` ('matrice', 'hostile', 'rejeu', 'v1') servent aux essais.
 * @returns {Promise<{ ok: boolean, chiffres: Record<string, number>, problemes: { message: string, ou?: string }[], couvre: string[] }>}
 */
export async function lancer({ racine, niveau = 'chantier', journal = () => {}, filtre, etapes = ['matrice', 'hostile', 'rejeu', 'v1'] }) {
  const t0 = Date.now();
  const problemes = [];
  const couvre = new Set();
  const chiffres = {};

  // ---- déclarations : une par route, aucune en trop, chacune dans le fichier de sa route
  const toutes = await routesDeclarees(racine);
  const { decl, problemes: pDecl } = await lireDeclarations(racine);
  problemes.push(...pDecl, ...confronter(toutes, decl));
  const routes = filtre ? toutes.filter((r) => filtre.test(r.cle) || filtre.test(r.fichier)) : toutes;
  chiffres.routes = toutes.length;
  chiffres.routesDeclarees = toutes.filter((r) => decl.has(r.cle)).length;
  chiffres.routesSansDeclaration = toutes.length - chiffres.routesDeclarees;
  journal(`QA4 : ${toutes.length} routes, ${chiffres.routesDeclarees} déclarées`);

  // ---- 1. matrice des droits (un monde : 5 campagnes, une par état)
  if (etapes.includes('matrice')) {
    const m = await demarrerMonde({ racine, journal });
    try {
      const r = await matrice(m, { routes, decl, journal });
      problemes.push(...r.problemes);
      for (const [k, v] of Object.entries(r.chiffres)) chiffres[`matrice.${k}`] = v;
      for (const c of r.couvre) couvre.add(c);
      // modules éteints vérifiés (état E2) : chaque module déclaré par une route conforme
      for (const route of routes) { const d = decl.get(route.cle); if (d?.module && couvre.has(`route:${route.cle}`)) couvre.add(`module:${d.module}`); }
    } finally { await m.fermer(); }
  }
  // ---- 2. données hostiles (monde à part : les écritures hostiles le changent)
  if (etapes.includes('hostile')) {
    const m = await demarrerMonde({ racine, journal, etats: ['E1'] });
    try {
      const r = await hostile(m, { routes, decl, niveau: niveau === 'nuit' ? 'nuit' : 'chantier', journal, budgetMs: niveau === 'nuit' ? 3 * 3600_000 : 4 * 60_000 });
      problemes.push(...r.problemes);
      for (const [k, v] of Object.entries(r.chiffres)) if (typeof v === 'number') chiffres[`hostile.${k}`] = v;
    } finally { await m.fermer(); }
  }
  // ---- 3. écritures rejouées (monde à part)
  if (etapes.includes('rejeu')) {
    const m = await demarrerMonde({ racine, journal, etats: ['E1'] });
    try {
      const r = await rejeu(m, { routes, decl, journal });
      problemes.push(...r.problemes);
      for (const [k, v] of Object.entries(r.chiffres)) chiffres[`rejeu.${k}`] = v;
    } finally { await m.fermer(); }
  }
  // ---- 4. /api/v1 par jetons d'API (monde à part : états E1 et E3)
  if (etapes.includes('v1')) {
    const m = await demarrerMonde({ racine, journal, etats: ['E1', 'E3'] });
    try {
      const r = await contratV1(m, { journal });
      problemes.push(...r.problemes);
      for (const [k, v] of Object.entries(r.chiffres)) chiffres[`v1.${k}`] = v;
      for (const c of r.couvre) couvre.add(c);
    } finally { await m.fermer(); }
  }
  // aucune sortie réseau pendant la couche (garde de api-monde.mjs)
  if (sortiesTentees.length) problemes.push({ message: `sorties réseau tentées et refusées : ${sortiesTentees.length} (${sortiesTentees.slice(0, 3).map((s) => s.url).join(', ')})`, ou: 'test/forge/lib/api-monde.mjs', bloque: true });
  chiffres.problemes = problemes.length;
  chiffres.etats = Object.keys(ETATS).length;
  chiffres.secondes = Math.round((Date.now() - t0) / 1000);
  journal(`QA4 : ${problemes.length} problème(s) en ${chiffres.secondes} s`);
  return { ok: !problemes.some((p) => p.bloque !== false), chiffres, problemes: problemes.map(({ message, ou, ...reste }) => ({ message, ou, ...reste })), couvre: [...couvre].sort() };
}

// ---- lancement seul : node test/forge/couches/qa4-contrat-api.mjs [--niveau=chantier|version|nuit] [--rapport=<dossier>] [--filtre=<regex>] [--etapes=matrice,hostile,rejeu,v1]
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const arg = (n, d) => process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=').slice(1).join('=') ?? d;
  const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const niveau = arg('niveau', 'chantier');
  const f = arg('filtre');
  const et = arg('etapes');
  const res = await lancer({ racine, niveau, journal: (t) => console.log(t), filtre: f ? new RegExp(f) : undefined, ...(et ? { etapes: et.split(',') } : {}) });
  for (const p of res.problemes) console.log(`✗ ${p.message}${p.ou ? `  (${p.ou})` : ''}`);
  console.log(JSON.stringify(res.chiffres, null, 2));
  const dossier = arg('rapport');
  if (dossier) {
    fs.mkdirSync(dossier, { recursive: true });
    fs.writeFileSync(path.join(dossier, 'QA4.json'), JSON.stringify({ couche, niveau, ...res }, null, 2));
  }
  console.log(res.ok ? 'QA4 : vert' : 'QA4 : rouge');
  process.exit(res.ok ? 0 : 1);
}

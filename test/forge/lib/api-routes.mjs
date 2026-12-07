// Forge (QA4) : routes déclarées par server/routes/*.js (même méthode que test/server/api-doc.test.js declaredRoutes :
// chaque module reçoit un faux routeur qui note méthode, chemin et fichier) et déclarations d'accès du miroir
// test/forge/acces/<fichier-de-route>.mjs (une déclaration par route).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const METHODES = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

/** Clé d'une route, comme dans le catalogue : « GET /campaigns/:cid/entries ». */
export const cleRoute = (r) => `${r.methode} ${r.chemin}`;

/**
 * Routes déclarées : `[{ methode, chemin, fichier, cle }]` (SMTP_URL posé : les routes des courriels ne sont montées
 * qu'avec un serveur de courriel ; rien n'est envoyé ici).
 */
export async function routesDeclarees(racine) {
  const { loadConfig } = await import(pathToFileURL(path.join(racine, 'server', 'config.js')).href);
  const { createContext } = await import(pathToFileURL(path.join(racine, 'server', 'app.js')).href);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-routes-'));
  const ctx = createContext(loadConfig({ DATA_DIR: dir, PORT: '0', LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', SMTP_URL: 'smtp://u:p@127.0.0.1:1', VAPID_AUTO: '0' }));
  const routes = [];
  let fichier = '';
  const rec = (methode) => (p) => { for (const one of [p].flat()) routes.push({ methode, chemin: String(one), fichier }); };
  const router = Object.fromEntries(METHODES.map((m) => [m.toLowerCase(), rec(m)]));
  router.all = rec('ALL');
  router.use = () => {};
  try {
    const dirRoutes = path.join(racine, 'server', 'routes');
    for (const f of fs.readdirSync(dirRoutes).filter((x) => x.endsWith('.js')).sort()) {
      fichier = f;
      (await import(pathToFileURL(path.join(dirRoutes, f)).href)).default(router, ctx);
    }
  } finally { ctx.hub?.closeAll?.(); ctx.db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  return routes.filter((r) => r.methode !== 'ALL').map((r) => ({ ...r, cle: cleRoute(r) }));
}

/**
 * Déclarations d'accès : `Map<clé, { ...déclaration, fichier }>` lues dans `dossier` (test/forge/acces par défaut).
 * Un fichier exporte par défaut `{ 'MÉTHODE /chemin': déclaration }`. Rend aussi les doublons et les fichiers illisibles.
 */
export async function lireDeclarations(racine, dossier = path.join(racine, 'test', 'forge', 'acces')) {
  const decl = new Map();
  const problemes = [];
  if (!fs.existsSync(dossier)) return { decl, problemes };
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.mjs')).sort()) {
    let mod;
    try { mod = (await import(pathToFileURL(path.join(dossier, f)).href)).default; } catch (e) { problemes.push({ message: `déclarations illisibles : ${e.message}`, ou: `test/forge/acces/${f}` }); continue; }
    for (const [cle, d] of Object.entries(mod || {})) {
      if (decl.has(cle)) problemes.push({ message: `déclaration en double : ${cle}`, ou: `test/forge/acces/${f}` });
      decl.set(cle, { ...d, cle, fichierDecl: f });
    }
  }
  return { decl, problemes };
}

/**
 * Confronte routes et déclarations : route sans déclaration (fait échouer la couche), déclaration sans route,
 * déclaration rangée dans un autre fichier que celui de sa route.
 */
export function confronter(routes, decl) {
  const problemes = [];
  const cles = new Set(routes.map((r) => r.cle));
  for (const r of routes) {
    const d = decl.get(r.cle);
    if (!d) { problemes.push({ message: `route sans déclaration d'accès : ${r.cle}`, ou: `server/routes/${r.fichier} → test/forge/acces/${r.fichier.replace(/\.js$/, '.mjs')}`, bloque: true }); continue; }
    if (d.fichierDecl !== r.fichier.replace(/\.js$/, '.mjs')) problemes.push({ message: `déclaration de ${r.cle} rangée dans ${d.fichierDecl} (route dans ${r.fichier})`, ou: `test/forge/acces/${d.fichierDecl}` });
  }
  for (const k of decl.keys()) if (!cles.has(k)) problemes.push({ message: `déclaration d'une route qui n'existe pas : ${k}`, ou: `test/forge/acces/${decl.get(k).fichierDecl}`, bloque: true });
  return problemes;
}

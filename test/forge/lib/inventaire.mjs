// La Forge (QA1) : inventaire des éléments du code, lus dans le code lui-même (jamais recopiés à la main).
// Chaque élément a une clé stable (voir docs/FORGE.md) :
//   route:<MÉTHODE> <chemin relatif à /api>   outil:<nom MCP>   prompt:<nom MCP>   ecran:<identifiant de vue>
//   action:<opération de character_action>     type:<type d'entrée>   module:<id>   aide:<clé d'aide des guides>
// Les routes sont relevées comme dans test/server/api-doc.test.js (chaque module de server/routes reçoit un routeur qui
// note méthode et chemin ; serveur de courriel déclaré pour que ses routes soient montées, rien n'est envoyé) ; outils
// et prompts par le vrai serveur MCP, en mémoire, sans réseau.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const GENRES = ['route', 'outil', 'prompt', 'ecran', 'action', 'type', 'module', 'aide'];
export const NOMS_GENRES = {
  route: { fr: 'Routes', en: 'Routes' }, outil: { fr: 'Outils du connecteur', en: 'Connector tools' },
  prompt: { fr: 'Prompts du connecteur', en: 'Connector prompts' }, ecran: { fr: 'Écrans', en: 'Screens' },
  action: { fr: 'Actions du moteur', en: 'Engine actions' }, type: { fr: "Types d'entrée", en: 'Entry types' },
  module: { fr: 'Modules', en: 'Modules' }, aide: { fr: "Clés d'aide", en: 'Help keys' },
};
const METHODES = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

const charger = (racine, rel) => import(pathToFileURL(path.join(racine, rel)).href);
export const genreDe = (cle) => String(cle).slice(0, String(cle).indexOf(':'));

/** Routes déclarées par server/routes/*.js : [{ methode, chemin, fichier }]. */
export async function routesDeclarees(racine, ctx) {
  const routes = [];
  let fichier = '';
  const note = (methode) => (p) => { for (const un of [p].flat()) routes.push({ methode, chemin: String(un), fichier }); };
  const routeur = Object.fromEntries(METHODES.map((m) => [m.toLowerCase(), note(m)]));
  routeur.all = note('ALL');
  routeur.use = () => {};
  const dossier = path.join(racine, 'server', 'routes');
  for (const f of fs.readdirSync(dossier).filter((x) => x.endsWith('.js')).sort()) {
    fichier = `server/routes/${f}`;
    (await charger(racine, fichier)).default(routeur, ctx);
  }
  return routes;
}

/** Outils et prompts du vrai serveur MCP (compte fictif, transport en mémoire). */
export async function connecteur(racine, ctx) {
  const { buildServer } = await charger(racine, 'server/mcp/tools.js');
  const sdk = path.join(racine, 'node_modules', '@modelcontextprotocol', 'sdk', 'dist', 'esm');
  const { Client } = await import(pathToFileURL(path.join(sdk, 'client', 'index.js')).href);
  const { InMemoryTransport } = await import(pathToFileURL(path.join(sdk, 'inMemory.js')).href);
  const serveur = buildServer(ctx, { id: 'forge0000000', username: 'forge', displayName: 'Forge', lang: 'fr', prefs: {} });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await serveur.connect(a);
  const client = new Client({ name: 'forge-inventaire', version: '1.0.0' });
  await client.connect(b);
  try {
    const { tools } = await client.listTools();
    const { prompts } = await client.listPrompts();
    return { outils: tools.map((t) => ({ nom: t.name, titre: t.title || '', lectureSeule: !!t.annotations?.readOnlyHint })), prompts: prompts.map((p) => ({ nom: p.name, titre: p.title || '' })) };
  } finally { await client.close().catch(() => {}); }
}

/** Écrans : index des vues du client (fichiers de web/src/views, vues à la demande comprises), lu sans l'assembler. */
export async function ecrans(racine) {
  const dossier = path.join(racine, 'web', 'src', 'views');
  const { lazyMeta } = await charger(racine, 'scripts/paquets.mjs');
  const out = [];
  for (const d of fs.readdirSync(dossier, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name))) {
    if (d.name.startsWith('_') || d.name.startsWith('.')) continue;
    const rel = d.isDirectory() ? (fs.existsSync(path.join(dossier, d.name, 'index.js')) ? `${d.name}/index.js` : null) : d.name.endsWith('.js') && d.name !== 'index.js' ? d.name : null;
    if (!rel) continue;
    const src = fs.readFileSync(path.join(dossier, rel), 'utf8');
    const lazy = lazyMeta(src, rel);
    // vue du socle : l'objet exporté par défaut commence par « id: '…' » (deux espaces), comme toutes les vues du dépôt
    const id = lazy ? lazy.meta.id : /^ {2}id:\s*'([^']+)'/m.exec(src)?.[1];
    if (!id) throw new Error(`web/src/views/${rel} : identifiant de vue introuvable`);
    out.push({ id, fichier: `web/src/views/${rel}`, aLaDemande: !!lazy, roles: (lazy?.meta.roles) || null });
  }
  return out;
}

/** Clés d'aide des guides (« <!-- aide: … --> »), lues dans les guides français par shared/help.js. */
export async function clesAide(racine) {
  const { GUIDES, parseGuide } = await charger(racine, 'shared/help.js');
  const cles = new Map();
  for (const g of GUIDES) {
    const md = fs.readFileSync(path.join(racine, 'docs', g.files.fr), 'utf8');
    for (const s of parseGuide(md).sections) for (const k of s.keys) {
      if (!cles.has(k)) cles.set(k, { guides: [], sections: [] });
      const c = cles.get(k);
      if (!c.guides.includes(g.id)) c.guides.push(g.id);
      c.sections.push(`${g.id}/${s.id}`);
    }
  }
  return [...cles].map(([cle, v]) => ({ cle, ...v }));
}

/**
 * Inventaire complet : { elements: [{ cle, genre, id, source, info }], parGenre: { genre: [cles] }, chiffres: { genre: n } }.
 * `racine` : dossier du dépôt (le code y est importé, base temporaire en mémoire).
 */
export async function inventaire(racine) {
  const { loadConfig } = await charger(racine, 'server/config.js');
  const { createContext } = await charger(racine, 'server/app.js');
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-inventaire-'));
  const ctx = createContext(loadConfig({ DATA_DIR: dossier, PORT: '0', LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', SMTP_URL: 'smtp://u:p@127.0.0.1:1', VAPID_AUTO: '0' }));
  const elements = [];
  const ajouter = (genre, id, source, info = {}) => elements.push({ cle: `${genre}:${id}`, genre, id, source, info });
  try {
    for (const r of await routesDeclarees(racine, ctx)) if (r.methode !== 'ALL') ajouter('route', `${r.methode} ${r.chemin}`, r.fichier);
    // 3.1 (lot 7, BK6) : /api/v1 (registre server/api-v1/routes.js), clés relatives à /api comme les autres
    const { ROUTES } = await charger(racine, 'server/api-v1/routes.js');
    ajouter('route', 'GET /v1/openapi.json', 'server/api-v1/index.js');
    for (const r of ROUTES) ajouter('route', `${r.methode} /v1${r.chemin}`, 'server/api-v1/routes.js', { portee: r.portee });
    const { outils, prompts } = await connecteur(racine, ctx);
    for (const o of outils) ajouter('outil', o.nom, 'server/mcp', { titre: o.titre, lectureSeule: o.lectureSeule });
    for (const p of prompts) ajouter('prompt', p.nom, 'server/mcp', { titre: p.titre });
  } finally {
    ctx.hub?.closeAll?.();
    ctx.db.close();
    fs.rmSync(dossier, { recursive: true, force: true });
  }
  for (const v of await ecrans(racine)) ajouter('ecran', v.id, v.fichier, { aLaDemande: v.aLaDemande, roles: v.roles });
  const R = await charger(racine, 'shared/rules/index.js');
  for (const a of R.ACTIONS) ajouter('action', a.name, 'shared/rules', { fr: a.fr, en: a.en });
  const { TYPES } = await charger(racine, 'server/services/entries.js');
  for (const t of TYPES) ajouter('type', t, 'server/services/entries.js');
  const { MODULES } = await charger(racine, 'shared/modules.js');
  for (const m of MODULES) ajouter('module', m.id, 'shared/modules.js', { nom: m.name, parent: m.parent || null, views: m.views || [], types: m.types || [], tools: m.tools || [] });
  for (const k of await clesAide(racine)) ajouter('aide', k.cle, 'docs', { guides: k.guides, sections: k.sections });
  // doublons : une même clé deux fois serait un défaut de l'inventaire (ou du code)
  const vues = new Set();
  for (const e of elements) { if (vues.has(e.cle)) throw new Error(`inventaire : clé en double ${e.cle}`); vues.add(e.cle); }
  const parGenre = Object.fromEntries(GENRES.map((g) => [g, elements.filter((e) => e.genre === g).map((e) => e.cle)]));
  const chiffres = Object.fromEntries(GENRES.map((g) => [g, parGenre[g].length]));
  return { elements, parGenre, chiffres };
}

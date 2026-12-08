// Comptage approché des jetons du catalogue du connecteur Claude (3.1, IA7), sans appel à une API : instructions du
// serveur + définitions des outils (nom, description, schéma d'entrée), en français et en anglais, comme un compte de
// chaque langue les reçoit. Usage : node scripts/mcp-jetons.mjs [--json] [--detail]
// Estimation (server/mcp/jetons.js) : sert à comparer deux catalogues, pas à facturer.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../server/config.js';
import { createContext } from '../server/app.js';
import { buildServer } from '../server/mcp/tools.js';
import { bilanCatalogue } from '../server/mcp/jetons.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

/**
 * Catalogue vu par un compte de la langue donnée (base temporaire, compte sans campagne : tous les outils offerts).
 * @param {any} ctx
 * @param {'fr'|'en'} lang
 */
export async function catalogueVu(ctx, lang) {
  const serveur = buildServer(ctx, { id: `jetons${lang}000000`.slice(0, 12), username: 'jetons', displayName: 'Jetons', lang, prefs: {} });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await serveur.connect(a);
  const client = new Client({ name: 'grimoire-jetons', version: '1.0.0' });
  await client.connect(b);
  try {
    const { tools } = await client.listTools();
    return { instructions: client.getInstructions() || '', tools };
  } finally { await client.close().catch(() => {}); }
}

/** Bilan des deux langues. */
export async function mesurer() {
  const dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-jetons-'));
  const ctx = createContext(loadConfig({ DATA_DIR: dossier, PORT: '0', LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', VAPID_AUTO: '0' }));
  try {
    const out = {};
    for (const lang of /** @type {const} */ (['fr', 'en'])) out[lang] = bilanCatalogue(await catalogueVu(ctx, lang));
    return out;
  } finally { ctx.db.close(); fs.rmSync(dossier, { recursive: true, force: true }); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const r = await mesurer();
  if (process.argv.includes('--json')) console.log(JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, { ...v, parOutil: process.argv.includes('--detail') ? v.parOutil : undefined }])), null, 1));
  else {
    for (const [lang, b] of Object.entries(r)) {
      console.log(`${lang} : ${b.nombre} outils · instructions ${b.instructions} · outils ${b.outils} · total ${b.total} jetons (approchés) · schémas de sortie ${b.sorties}`);
      if (process.argv.includes('--detail')) for (const x of b.parOutil) console.log(`   ${String(x.jetons).padStart(5)}  ${x.nom}${x.sortie ? `  (sortie ${x.sortie})` : ''}`);
    }
  }
  process.exit(0);
}

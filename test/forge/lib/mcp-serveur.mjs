// Forge, couche QA6 (banc du connecteur) : serveur réel en mémoire sur un port libre, clients REST à cookies et clients
// MCP (vrai flux OAuth puis client officiel du SDK). Réutilise les outils des tests du serveur (test/server/helpers.js,
// test/server/mcp-helpers.js) au lieu de les refaire ; seules les limites de débit sont relevées pour le banc.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../../server/config.js';
import { createContext, createApp } from '../../../server/app.js';
import { createUser } from '../../../server/services/users.js';
import { makeClient } from '../../server/helpers.js';
import { connectAs, mcpClient, PASSWORD } from '../../server/mcp-helpers.js';

export { PASSWORD };

/** Démarre le Grimoire sur 127.0.0.1:<port libre>, base neuve dans un dossier temporaire. */
export async function demarrer(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-qa6-'));
  const config = loadConfig({ DATA_DIR: dir, PORT: '0', LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', VAPID_AUTO: '0', ...env });
  // le banc fait des milliers d'appels depuis la même adresse : limites de débit relevées (elles ont leurs propres tests)
  config.loginRateLimit = 100000;
  config.apiRateLimit = 1000000;
  config.limitesCompte = false; // limites par compte (3.2, SV10)
  config.oauthRegisterRateLimit = 100000;
  config.oauthTokenRateLimit = 100000;
  const ctx = createContext(config);
  const app = await createApp(ctx);
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  config.baseUrl = base;
  const mcps = new Set();
  return {
    ctx, base, dir,
    /** Crée un compte (service) et renvoie un client REST connecté par cookie (c.user = l'utilisateur). */
    async compte(username, { lang = 'fr', isAdmin = false, displayName } = {}) {
      const u = createUser(ctx, { username, displayName: displayName || username[0].toUpperCase() + username.slice(1), password: PASSWORD, lang, isAdmin });
      const c = makeClient(base);
      const r = await c.post('/api/auth/login', { username, password: PASSWORD });
      if (r.status !== 200) throw new Error(`connexion de ${username} : ${r.status} ${r.text}`);
      c.user = u;
      return c;
    },
    /** Client MCP du SDK, après le vrai parcours OAuth (enregistrement, /authorize, consentement, /token). */
    async mcp(username) {
      const { tokens, client } = await connectAs({ base, ctx }, username);
      const m = await mcpClient(base, tokens.access_token);
      m.tokens = tokens; m.oauthClient = client;
      mcps.add(m);
      return m;
    },
    async fermer() {
      for (const m of mcps) await m.close().catch(() => {});
      ctx.hub.closeAll();
      await new Promise((r) => server.close(r));
      server.closeAllConnections?.();
      ctx.db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Requête JSON-RPC brute sur /mcp (sans le SDK) : pour vérifier le protocole lui-même. */
export async function rpc(base, token, body, { headers = {}, method = 'POST' } = {}) {
  const h = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...headers };
  if (token) h.authorization = `Bearer ${token}`;
  const res = await fetch(`${base}/mcp`, { method, headers: h, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {
    // réponse en flux SSE : dernier message « data: »
    const m = [...text.matchAll(/^data: (.*)$/gm)].pop();
    if (m) try { json = JSON.parse(m[1]); } catch { /* */ }
  }
  return { status: res.status, headers: res.headers, text, json };
}

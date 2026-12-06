// Connecteur Claude : serveur d'autorisation OAuth 2.1 + serveur MCP distant (Streamable HTTP, sans état).
// Monté par server/app.js AVANT l'API et les fichiers statiques (voir docs/CONNECTEUR_CLAUDE.md).
import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { mountOAuth, bearerAuth, openCors } from './oauth.js';
import { buildServer } from './tools.js';
import { record as recordError } from '../services/errorlog.js';
import { loadRules } from '../services/characters.js';

const rpcError = (res, status, code, message) => res.status(status).json({ jsonrpc: '2.0', error: { code, message }, id: null });

export async function mountMcp(app, ctx) {
  // le moteur de règles est préchargé pour décrire les actions de jeu (facultatif : il peut ne pas encore exister)
  await loadRules().catch(() => null);

  mountOAuth(app, ctx);

  const auth = bearerAuth(ctx);
  const json = express.json({ limit: '1mb' });
  const parse = (req, res, next) => json(req, res, (err) => {
    if (!err) return next();
    if (err.type === 'entity.too.large') return rpcError(res, 413, -32600, 'Request too large');
    return rpcError(res, 400, -32700, 'Parse error');
  });
  const noStore = (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); };

  app.options('/mcp', openCors);
  // Une instance de serveur MCP + transport par requête, liée à l'utilisateur du jeton (aucun état partagé)
  app.post('/mcp', openCors, noStore, auth, parse, async (req, res) => {
    const server = buildServer(ctx, req.mcpUser);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close().catch(() => {}); server.close().catch(() => {}); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      ctx.log.error('MCP', e?.stack || e);
      recordError(ctx, { source: 'server', message: e?.message || String(e), stack: e?.stack, place: 'POST /mcp', userId: req.mcpUser?.id });
      if (!res.headersSent) rpcError(res, 500, -32603, 'Internal server error');
    }
  });
  // Pas de flux SSE côté serveur ni de session : GET et DELETE ne sont pas pris en charge (après authentification)
  const notAllowed = (_req, res) => { res.set('Allow', 'POST'); rpcError(res, 405, -32000, 'Method not allowed: this stateless server only accepts POST.'); };
  app.get('/mcp', openCors, noStore, auth, notAllowed);
  app.delete('/mcp', openCors, noStore, auth, notAllowed);
}

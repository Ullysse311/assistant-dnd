// Connecteur Claude : serveur d'autorisation OAuth 2.1 + serveur MCP distant (Streamable HTTP, sans état).
// Monté par server/app.js AVANT l'API et les fichiers statiques (voir docs/CONNECTEUR_CLAUDE.md).
//
// 3.1 (lot 7, mcp-apps-ressources) : le serveur reste sans état (une instance McpServer par requête POST), avec trois
// ajouts de transport (voir connexions.js) :
// - les capacités annoncées à l'`initialize` sont retenues par connexion OAuth (compte + famille de jetons) ;
// - un `tools/call` d'un client qui sait répondre aux questions (élicitation) répond en flux SSE : la question part sur
//   ce flux, la réponse du client (nouveau POST sans méthode) est remise à l'appel en attente de la même connexion ;
// - GET /mcp (Accept: text/event-stream) ouvre le flux des avis d'abonnement aux ressources (ressources.js).
import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { mountOAuth, bearerAuth, openCors } from './oauth.js';
import { buildServer } from './tools.js';
import { record as recordError } from '../services/errorlog.js';
import { loadRules } from '../services/characters.js';
import { now } from '../lib/ids.js';
import { cleDe, noterInitialize, client, peutDemander, suivreRequetes, queReponses, remettreReponses, ouvrirFlux } from './connexions.js';

const rpcError = (res, status, code, message) => res.status(status).json({ jsonrpc: '2.0', error: { code, message }, id: null });

/** Messages JSON-RPC d'un corps (un message ou un lot). @param {any} body @returns {any[]} */
const messagesDe = (body) => (Array.isArray(body) ? body : body && typeof body === 'object' ? [body] : []);

/**
 * Jeton d'accès toujours valable (flux GET revérifié au ping) : non révoqué, non expiré, compte actif.
 * @param {any} ctx @param {string} tokenHash
 */
function jetonValable(ctx, tokenHash) {
  const row = ctx.db.prepare("SELECT t.revoked_at, t.expires_at, u.disabled, u.deleted_at FROM oauth_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? AND t.kind = 'access'").get(tokenHash);
  return !!row && !row.revoked_at && row.expires_at > now() && !row.disabled && !row.deleted_at;
}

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
    const cle = cleDe(req.mcpUser.id, req.mcpAuth?.family);
    const messages = messagesDe(req.body);
    // le client répond à une question posée pendant un outil : remise à l'appel en attente de la MÊME connexion
    if (messages.length && queReponses(req.body)) {
      remettreReponses(ctx, req.body, cle);
      return res.status(202).end();
    }
    const init = messages.find((m) => m?.method === 'initialize');
    if (init) noterInitialize(ctx, cle, init.params);
    const premiere = messages.find((m) => typeof m?.method === 'string' && m.id !== undefined) || messages[0];
    const conn = client(ctx, cle, premiere, req.get('mcp-protocol-version'));
    // flux SSE seulement pour un appel d'outil seul d'un client qui sait répondre aux questions ; sinon JSON (comme avant)
    const flux = messages.length === 1 && premiere?.method === 'tools/call' && peutDemander(conn.caps);
    const server = buildServer(ctx, req.mcpUser, { cle, caps: conn.caps, version: conn.version, connue: conn.connue, flux });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: !flux });
    const oublier = suivreRequetes(ctx, transport, cle);
    res.on('close', () => { oublier(); transport.close().catch(() => {}); server.close().catch(() => {}); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (e) {
      ctx.log.error('MCP', e?.stack || e);
      recordError(ctx, { source: 'server', message: e?.message || String(e), stack: e?.stack, place: 'POST /mcp', userId: req.mcpUser?.id });
      if (!res.headersSent) rpcError(res, 500, -32603, 'Internal server error');
    }
  });
  // GET : flux des avis (abonnements aux ressources) de la connexion ; le client doit accepter text/event-stream
  app.get('/mcp', openCors, noStore, auth, (req, res) => {
    if (!/\btext\/event-stream\b/i.test(req.get('accept') || '')) {
      return rpcError(res, 406, -32000, 'Not Acceptable: GET /mcp opens a text/event-stream of notifications.');
    }
    const tokenHash = String(req.mcpAuth?.tokenHash || '');
    ouvrirFlux(ctx, req, res, { cle: cleDe(req.mcpUser.id, req.mcpAuth?.family), userId: req.mcpUser.id, tokenHash, verifier: () => jetonValable(ctx, tokenHash) });
  });
  // Pas de session : DELETE n'a rien à fermer (après authentification)
  app.delete('/mcp', openCors, noStore, auth, (_req, res) => { res.set('Allow', 'GET, POST'); rpcError(res, 405, -32000, 'Method not allowed: this stateless server has no session to delete.'); });
}

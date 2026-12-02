// Connecteur Claude côté joueur : adresse MCP, applications autorisées, révocation
import { now } from '../lib/ids.js';
import { notFound } from '../lib/errors.js';
import { str } from '../lib/validate.js';

export default function (router, ctx) {
  const { user } = ctx.mw;
  const mcpUrl = () => `${String(ctx.config.baseUrl).replace(/\/+$/, '')}/mcp`;

  router.get('/me/connector', user, (req, res) => {
    const t = now();
    const clients = ctx.db.prepare(`
      SELECT c.client_id AS clientId, c.name, c.created_at AS createdAt,
             MAX(COALESCE(t.last_used_at, t.created_at)) AS lastUsedAt,
             MAX(CASE WHEN t.revoked_at IS NULL AND t.expires_at > @t THEN 1 ELSE 0 END) AS active
      FROM oauth_tokens t JOIN oauth_clients c ON c.client_id = t.client_id
      WHERE t.user_id = @uid
      GROUP BY c.client_id
      ORDER BY active DESC, lastUsedAt DESC`).all({ uid: req.user.id, t });
    res.json({ mcpUrl: mcpUrl(), clients: clients.map((c) => ({ ...c, active: !!c.active })) });
  });

  /** Révoque tous les jetons (et codes en cours) de l'utilisateur pour cette application. */
  router.delete('/me/connector/:clientId', user, (req, res) => {
    const clientId = str(req.params.clientId, { name: 'client', min: 1, max: 100 });
    const known = ctx.db.prepare('SELECT 1 FROM oauth_tokens WHERE user_id = ? AND client_id = ? LIMIT 1').get(req.user.id, clientId)
      || ctx.db.prepare('SELECT 1 FROM oauth_codes WHERE user_id = ? AND client_id = ? LIMIT 1').get(req.user.id, clientId);
    if (!known) throw notFound('Application inconnue.');
    const t = now();
    const revoked = ctx.db.transaction(() => {
      ctx.db.prepare('UPDATE oauth_codes SET used_at = ? WHERE user_id = ? AND client_id = ? AND used_at IS NULL').run(t, req.user.id, clientId);
      return ctx.db.prepare('UPDATE oauth_tokens SET revoked_at = ? WHERE user_id = ? AND client_id = ? AND revoked_at IS NULL').run(t, req.user.id, clientId).changes;
    })();
    ctx.log.info(`OAuth : ${req.user.username} révoque l’application ${clientId} (${revoked} jeton(s))`);
    res.json({ ok: true, revoked });
  });
}

// Connecteur Claude côté joueur : adresse MCP, applications autorisées, révocation
import { now, addSeconds } from '../lib/ids.js';
import { notFound } from '../lib/errors.js';
import { str } from '../lib/validate.js';
import { parseJson } from '../db/index.js';

const CLAUDE_HOSTS = new Set(['claude.ai', 'claude.com']);
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
/** Une application sans jeton actif depuis plus longtemps que ça passe dans « anciennes connexions ». */
export const STALE_AFTER_S = 86400;

/**
 * D'où vient l'application, d'après ses adresses de retour enregistrées :
 * claude.ai / claude.com → 'claude' (web, Desktop, mobile) ; boucle locale → 'claude-code' ; sinon 'other' (+ hôte).
 */
export function appVia(redirectUris) {
  const hosts = (Array.isArray(redirectUris) ? redirectUris : []).map((u) => { try { return new URL(u); } catch { return null; } }).filter(Boolean);
  const claude = hosts.find((u) => u.protocol === 'https:' && CLAUDE_HOSTS.has(u.hostname));
  if (claude) return { via: 'claude', host: claude.host };
  const local = hosts.find((u) => LOOPBACK_HOSTS.has(u.hostname));
  if (local) return { via: 'claude-code', host: local.hostname };
  return { via: 'other', host: hosts[0]?.host || '' };
}

export default function (router, ctx) {
  const { user } = ctx.mw;
  const mcpUrl = () => `${String(ctx.config.baseUrl).replace(/\/+$/, '')}/mcp`;

  router.get('/me/connector', user, (req, res) => {
    const t = now();
    // endedAt : dernier instant où un jeton de l'application était encore valable (révocation ou expiration)
    const rows = ctx.db.prepare(`
      SELECT c.client_id AS clientId, c.name, c.created_at AS createdAt, c.redirect_uris AS redirectUris,
             MAX(COALESCE(t.last_used_at, t.created_at)) AS lastUsedAt,
             MAX(CASE WHEN t.revoked_at IS NULL AND t.expires_at > @t THEN 1 ELSE 0 END) AS active,
             MAX(MIN(COALESCE(t.revoked_at, t.expires_at), t.expires_at)) AS endedAt
      FROM oauth_tokens t JOIN oauth_clients c ON c.client_id = t.client_id
      WHERE t.user_id = @uid
      GROUP BY c.client_id
      ORDER BY active DESC, lastUsedAt DESC`).all({ uid: req.user.id, t });
    // chaque reconnexion depuis Claude enregistre une nouvelle application (DCR) : celles qui n'ont plus de jeton actif
    // depuis plus de 24 h sont rangées à part (« anciennes connexions ») au lieu d'allonger la liste
    const staleBefore = addSeconds(t, -STALE_AFTER_S);
    const clients = [], older = [];
    for (const r of rows) {
      const { redirectUris, endedAt, ...c } = r;
      const app = { ...c, active: !!c.active, ...appVia(parseJson(redirectUris, [])), endedAt: c.active ? null : endedAt };
      (!app.active && endedAt && endedAt < staleBefore ? older : clients).push(app);
    }
    res.json({ mcpUrl: mcpUrl(), clients, older });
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

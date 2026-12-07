// Accès des routes de server/routes/connector.js (applications reliées au compte par le connecteur Claude)
/** Une application reliée au compte de l'acteur (client OAuth et jeton, posés directement en base). */
const applicationNeuve = async (m, f, a) => {
  const u = m.comptes[a];
  if (!u) return {};
  const { newId, now, addSeconds, sha256, newToken } = await m.imp('server/lib/ids.js');
  const id = `forge-${newId()}`;
  const t = now();
  m.ctx.db.prepare('INSERT INTO oauth_clients (client_id, secret_hash, name, redirect_uris, metadata, created_at) VALUES (?, NULL, ?, ?, ?, ?)').run(id, 'Forge', JSON.stringify(['https://claude.ai/api/mcp/auth_callback']), '{}', t);
  m.ctx.db.prepare('INSERT INTO oauth_tokens (token_hash, kind, client_id, user_id, scope, family, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(sha256(newToken()), 'access', id, u.id, 'grimoire', newId(), addSeconds(t, 3600), t);
  return { params: { clientId: id } };
};

export default {
  'GET /me/connector': { attendu: 'compte' },
  'DELETE /me/connector/:clientId': { attendu: 'compte', params: { clientId: 'forge-application-inconnue' }, avant: applicationNeuve },
};

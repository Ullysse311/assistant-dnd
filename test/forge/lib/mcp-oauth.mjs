// Forge, couche QA6 : le serveur d'autorisation OAuth 2.1 maison, de bout en bout par HTTP réel : métadonnées (serveur
// d'autorisation, ressource protégée), enregistrement dynamique, autorisation avec PKCE S256 (refus sans PKCE, avec
// « plain », avec une adresse de retour non enregistrée), code à usage unique, rotation du refresh (l'ancien refusé),
// révocation, jetons expirés, compte bloqué, portées.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { CLAUDE_CB, pkce, registerClient, authorize, authorizePath, exchange, refreshTokens, postForm, postJson, connectAs } from '../../server/mcp-helpers.js';
import { rpc } from './mcp-serveur.mjs';
import { verifications } from './mcp-protocole.mjs';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export async function verifierOAuth(srv, { admin }) {
  const V = verifications('OAuth 2.1');
  const base = srv.base;
  const srvLike = { base, ctx: srv.ctx };
  /** Le jeton ouvre-t-il le connecteur ? */
  const accepte = async (token) => (await rpc(base, token, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).status === 200;
  const login = `qa6oauth${Date.now().toString(36).slice(-4)}`;
  await srv.compte(login, { lang: 'fr' });

  await V.verif('métadonnées du serveur d’autorisation (RFC 8414) : émetteur, points d’accès, S256 seul, portées ; openid-configuration identique', async () => {
    const r = await (await fetch(`${base}/.well-known/oauth-authorization-server`)).json();
    assert.equal(r.issuer, base);
    for (const [k, p] of [['authorization_endpoint', '/authorize'], ['token_endpoint', '/token'], ['registration_endpoint', '/register'], ['revocation_endpoint', '/revoke']]) assert.equal(r[k], base + p, k);
    assert.deepEqual(r.code_challenge_methods_supported, ['S256']);
    assert.deepEqual(r.response_types_supported, ['code']);
    for (const g of ['authorization_code', 'refresh_token']) assert.ok(r.grant_types_supported.includes(g), g);
    assert.ok(r.token_endpoint_auth_methods_supported.includes('none'));
    assert.deepEqual([...r.scopes_supported].sort(), ['grimoire', 'offline_access']);
    assert.ok(!r.grant_types_supported.includes('implicit') && !r.grant_types_supported.includes('password'));
    const o = await (await fetch(`${base}/.well-known/openid-configuration`)).json();
    assert.deepEqual(o, r);
  });

  await V.verif('métadonnées de la ressource protégée (RFC 9728) : ressource exacte, serveur d’autorisation, jeton en en-tête ; variante /mcp identique ; variante « avec chemin » du serveur → 404 JSON', async () => {
    const r = await (await fetch(`${base}/.well-known/oauth-protected-resource`)).json();
    assert.equal(r.resource, `${base}/mcp`);
    assert.deepEqual(r.authorization_servers, [base]);
    assert.deepEqual(r.bearer_methods_supported, ['header']);
    assert.deepEqual(await (await fetch(`${base}/.well-known/oauth-protected-resource/mcp`)).json(), r);
    const miss = await fetch(`${base}/.well-known/oauth-authorization-server/mcp`);
    assert.equal(miss.status, 404);
    assert.deepEqual(await miss.json(), { error: 'not_found' });
  });

  await V.verif('enregistrement dynamique (RFC 7591) : adresses de Claude et boucle locale acceptées ; autre hôte, schéma javascript:, liste absente refusés', async () => {
    const ok = await postJson(base, '/register', { client_name: 'Claude', redirect_uris: [CLAUDE_CB] });
    assert.equal(ok.status, 201, ok.text);
    assert.ok(ok.body.client_id);
    assert.equal(ok.body.client_secret, undefined, 'client public : pas de secret');
    assert.equal((await postJson(base, '/register', { client_name: 'Code', redirect_uris: ['http://127.0.0.1:5555/callback'] })).status, 201);
    for (const redirect_uris of [['https://evil.example/cb'], ['javascript:alert(1)'], [], undefined]) {
      const r = await postJson(base, '/register', { client_name: 'X', redirect_uris });
      assert.equal(r.status, 400, `${JSON.stringify(redirect_uris)} : ${r.text}`);
      assert.match(r.body?.error || '', /^invalid_(redirect_uri|client_metadata)$/);
    }
  });

  await V.verif('autorisation : PKCE S256 obligatoire (sans défi ou « plain » → erreur renvoyée au client) ; adresse non enregistrée ou client inconnu → page d’erreur, jamais de redirection', async () => {
    const client = await registerClient(base);
    const p = pkce();
    for (const [path, err] of [[authorizePath({ clientId: client.client_id, challenge: null }), 'invalid_request'], [authorizePath({ clientId: client.client_id, challenge: p.challenge, extra: { code_challenge_method: 'plain' } }), 'invalid_request'],
      [authorizePath({ clientId: client.client_id, challenge: p.challenge, extra: { response_type: 'token' } }), 'unsupported_response_type']]) {
      const r = await fetch(base + path, { redirect: 'manual' });
      assert.equal(r.status, 302, path);
      const loc = new URL(r.headers.get('location'));
      assert.equal(`${loc.origin}${loc.pathname}`, CLAUDE_CB);
      assert.equal(loc.searchParams.get('error'), err, path);
      assert.equal(loc.searchParams.get('code'), null);
    }
    for (const path of [authorizePath({ clientId: client.client_id, redirectUri: 'https://evil.example/cb', challenge: p.challenge }), authorizePath({ clientId: 'inconnu', challenge: p.challenge }),
      authorizePath({ clientId: client.client_id, redirectUri: 'https://claude.com/api/mcp/auth_callback', challenge: p.challenge })]) {
      const r = await fetch(base + path, { redirect: 'manual' });
      assert.equal(r.status, 400, path);
      assert.equal(r.headers.get('location'), null, path);
    }
  });

  await V.verif('code : vérificateur PKCE faux refusé ; échangé une seule fois, le second échange révoque les jetons du premier ; redirection avec state et iss', async () => {
    const client = await registerClient(base);
    const a = await authorize(srvLike, { username: login, client });
    assert.equal(a.location.searchParams.get('state'), 'etat-42');
    assert.equal(a.location.searchParams.get('iss'), base);
    const faux = await exchange(srvLike, { client, code: a.code, verifier: pkce().verifier, redirectUri: a.redirectUri });
    assert.equal(faux.body?.error, 'invalid_grant', faux.text);
    const b = await authorize(srvLike, { username: login, client, br: a.browser });
    const t1 = await exchange(srvLike, { client, code: b.code, verifier: b.verifier, redirectUri: b.redirectUri });
    assert.equal(t1.status, 200, t1.text);
    assert.equal(t1.body.token_type, 'Bearer');
    assert.ok(t1.body.expires_in > 0 && t1.body.expires_in <= 3600);
    assert.ok(await accepte(t1.body.access_token));
    const t2 = await exchange(srvLike, { client, code: b.code, verifier: b.verifier, redirectUri: b.redirectUri });
    assert.equal(t2.body?.error, 'invalid_grant');
    assert.equal(await accepte(t1.body.access_token), false, 'jetons du code rejoué révoqués');
  });

  await V.verif('refresh tournant : nouveau refresh à chaque usage ; l’ancien sert une seule fois dans le délai de grâce, puis est refusé et coupe toute la famille', async () => {
    const { client, tokens } = await connectAs(srvLike, login);
    const r1 = await refreshTokens(srvLike, { client, refreshToken: tokens.refresh_token });
    assert.equal(r1.status, 200, r1.text);
    assert.notEqual(r1.body.refresh_token, tokens.refresh_token);
    assert.ok(await accepte(r1.body.access_token));
    const grace = await refreshTokens(srvLike, { client, refreshToken: tokens.refresh_token });
    assert.equal(grace.status, 200, `réémission de grâce : ${grace.text}`);
    const vol = await refreshTokens(srvLike, { client, refreshToken: tokens.refresh_token });
    assert.equal(vol.body?.error, 'invalid_grant', vol.text);
    assert.equal(await accepte(r1.body.access_token), false, 'famille révoquée');
    assert.equal((await refreshTokens(srvLike, { client, refreshToken: r1.body.refresh_token })).body?.error, 'invalid_grant');
    // au-delà du délai de grâce : refusé tout de suite
    const n = await connectAs(srvLike, login, { client });
    const n1 = await refreshTokens(srvLike, { client, refreshToken: n.tokens.refresh_token });
    const past = new Date(Date.now() - 5 * 60_000).toISOString();
    srv.ctx.db.prepare('UPDATE oauth_tokens SET revoked_at = ?, last_used_at = ? WHERE token_hash = ?').run(past, past, sha256(n.tokens.refresh_token));
    assert.equal((await refreshTokens(srvLike, { client, refreshToken: n.tokens.refresh_token })).body?.error, 'invalid_grant');
    assert.equal(await accepte(n1.body.access_token), false);
  });

  await V.verif('révocation (RFC 7009) : jeton d’accès coupé ; refresh avec client_id → famille coupée ; jeton inconnu → 200 ; un autre client ne révoque rien', async () => {
    const { client, tokens } = await connectAs(srvLike, login);
    assert.equal((await postForm(base, '/revoke', { token: tokens.access_token, client_id: client.client_id })).status, 200);
    assert.equal(await accepte(tokens.access_token), false);
    const b = await connectAs(srvLike, login, { client });
    assert.equal((await postForm(base, '/revoke', { token: b.tokens.refresh_token, token_type_hint: 'refresh_token', client_id: client.client_id })).status, 200);
    assert.equal(await accepte(b.tokens.access_token), false);
    assert.equal((await postForm(base, '/revoke', { token: 'inconnu', client_id: client.client_id })).status, 200);
    const c = await connectAs(srvLike, login);
    const autre = await registerClient(base);
    assert.equal((await postForm(base, '/revoke', { token: c.tokens.access_token, client_id: autre.client_id })).status, 200);
    assert.ok(await accepte(c.tokens.access_token));
  });

  await V.verif('expiration : jeton d’accès, refresh et code expirés refusés (invalid_token, invalid_grant)', async () => {
    const past = new Date(Date.now() - 60_000).toISOString();
    const { client, tokens } = await connectAs(srvLike, login);
    srv.ctx.db.prepare('UPDATE oauth_tokens SET expires_at = ? WHERE token_hash = ?').run(past, sha256(tokens.access_token));
    const r = await rpc(base, tokens.access_token, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.equal(r.status, 401);
    assert.match(r.headers.get('www-authenticate') || '', /error="invalid_token"/);
    srv.ctx.db.prepare('UPDATE oauth_tokens SET expires_at = ? WHERE token_hash = ?').run(past, sha256(tokens.refresh_token));
    assert.equal((await refreshTokens(srvLike, { client, refreshToken: tokens.refresh_token })).body?.error, 'invalid_grant');
    const a = await authorize(srvLike, { username: login, client });
    srv.ctx.db.prepare('UPDATE oauth_codes SET expires_at = ? WHERE code_hash = ?').run(past, sha256(a.code));
    assert.equal((await exchange(srvLike, { client, code: a.code, verifier: a.verifier, redirectUri: a.redirectUri })).body?.error, 'invalid_grant');
  });

  await V.verif('compte bloqué par l’administrateur : jeton refusé, refresh refusé ; débloqué : nouvelle connexion possible', async () => {
    const nom = `${login}b`;
    const u = await srv.compte(nom, { lang: 'fr' });
    const { client, tokens } = await connectAs(srvLike, nom);
    assert.ok(await accepte(tokens.access_token));
    const off = await admin.post(`/api/admin/users/${u.user.id}/disable`, { confirm: true });
    assert.equal(off.status, 200, off.text);
    assert.equal(await accepte(tokens.access_token), false);
    assert.equal((await refreshTokens(srvLike, { client, refreshToken: tokens.refresh_token })).body?.error, 'invalid_grant');
    assert.equal((await admin.post(`/api/admin/users/${u.user.id}/enable`, { confirm: true })).status, 200);
    const again = await connectAs(srvLike, nom, { client });
    assert.ok(await accepte(again.tokens.access_token));
  });

  await V.verif('portées : « grimoire » toujours accordée, portée inconnue ignorée ; refresh jamais plus large ; jeton sans « grimoire » refusé par /mcp', async () => {
    const client = await registerClient(base);
    const a = await authorize(srvLike, { username: login, client, scope: 'grimoire offline_access admin:all' });
    const t = await exchange(srvLike, { client, code: a.code, verifier: a.verifier, redirectUri: a.redirectUri });
    assert.equal(t.body.scope, 'grimoire offline_access');
    const narrow = await refreshTokens(srvLike, { client, refreshToken: t.body.refresh_token, extra: { scope: 'grimoire' } });
    assert.equal(narrow.body.scope, 'grimoire');
    const wide = await refreshTokens(srvLike, { client, refreshToken: narrow.body.refresh_token, extra: { scope: 'grimoire offline_access admin:all' } });
    assert.equal(wide.status, 200, wide.text);
    assert.equal(wide.body.scope, 'grimoire', 'jamais plus large que l’accord précédent');
    srv.ctx.db.prepare('UPDATE oauth_tokens SET scope = ? WHERE token_hash = ?').run('offline_access', sha256(wide.body.access_token));
    assert.equal(await accepte(wide.body.access_token), false);
  });

  await V.verif('ressource : /token avec une autre ressource → invalid_target ; jeton présenté sans « Bearer » → 401', async () => {
    const { client, tokens } = await connectAs(srvLike, login);
    const r = await refreshTokens(srvLike, { client, refreshToken: tokens.refresh_token, extra: { resource: 'https://autre.example/mcp' } });
    assert.equal(r.body?.error, 'invalid_target', r.text);
    const raw = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: tokens.access_token }, body: '{}' });
    assert.equal(raw.status, 401);
  });

  return { problemes: V.problemes, chiffres: V.chiffres };
}

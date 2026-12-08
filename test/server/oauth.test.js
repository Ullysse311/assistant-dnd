// Serveur d'autorisation OAuth 2.1 du connecteur Claude : découverte, DCR, autorisation, jetons, révocation
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { startServer, party } from './helpers.js';
import { sha256, addSeconds, now } from '../../server/lib/ids.js';
import { fromAcceptLanguage } from '../../server/mcp/i18n.js';
import {
  CLAUDE_CB, PASSWORD, pkce, browser, hiddenFields, postJson, postForm, registerClient, authorizePath, authorize, exchange, refreshTokens, connectAs,
  pageText, frenchLeaks,
} from './mcp-helpers.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

const mcpGet = (token) => fetch(`${srv.base}/mcp`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
/** Le jeton est-il accepté par /mcp ? (GET authentifié sans demander de flux → 406 depuis la 3.1, 405 avant ; refusé → 401) */
async function accepted(token) {
  const r = await mcpGet(token);
  assert.ok([401, 406].includes(r.status), `statut ${r.status}`);
  return r.status === 406;
}

// ------------------------------------------------------------ découverte

test('métadonnées de la ressource protégée : valeurs exactes, resource sans barre finale', async () => {
  const expected = {
    resource: `${srv.base}/mcp`,
    authorization_servers: [srv.base],
    scopes_supported: ['grimoire', 'offline_access'],
    bearer_methods_supported: ['header'],
    resource_name: 'Grimoire de la Guilde',
  };
  for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
    const r = await fetch(srv.base + path);
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.deepEqual(body, expected);
    assert.ok(!body.resource.endsWith('/'));
  }
});

test('métadonnées du serveur d’autorisation (RFC 8414) et openid-configuration identiques', async () => {
  const b = srv.base;
  const a = await (await fetch(`${b}/.well-known/oauth-authorization-server`)).json();
  assert.equal(a.issuer, b);
  assert.equal(a.authorization_endpoint, `${b}/authorize`);
  assert.equal(a.token_endpoint, `${b}/token`);
  assert.equal(a.registration_endpoint, `${b}/register`);
  assert.equal(a.revocation_endpoint, `${b}/revoke`);
  assert.deepEqual(a.response_types_supported, ['code']);
  assert.deepEqual(a.grant_types_supported, ['authorization_code', 'refresh_token']);
  assert.deepEqual(a.code_challenge_methods_supported, ['S256']);
  assert.deepEqual(a.token_endpoint_auth_methods_supported, ['none', 'client_secret_post', 'client_secret_basic']);
  assert.deepEqual(a.scopes_supported, ['grimoire', 'offline_access']);
  const o = await (await fetch(`${b}/.well-known/openid-configuration`)).json();
  assert.deepEqual(o, a);
});

test('/mcp sans jeton : 401 + WWW-Authenticate avec resource_metadata ; jeton invalide : error="invalid_token"', async () => {
  const meta = `resource_metadata="${srv.base}/.well-known/oauth-protected-resource"`;
  for (const method of ['POST', 'GET', 'DELETE']) {
    const r = await fetch(`${srv.base}/mcp`, { method, headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }, body: method === 'POST' ? '{"jsonrpc":"2.0","id":1,"method":"ping"}' : undefined });
    assert.equal(r.status, 401, method);
    assert.equal(r.headers.get('www-authenticate'), `Bearer ${meta}`);
  }
  const bad = await fetch(`${srv.base}/mcp`, { method: 'POST', headers: { authorization: 'Bearer pas-un-vrai-jeton', 'content-type': 'application/json' }, body: '{}' });
  assert.equal(bad.status, 401);
  const h = bad.headers.get('www-authenticate');
  assert.ok(h.startsWith('Bearer '));
  assert.ok(h.includes('error="invalid_token"'));
  assert.ok(h.includes(meta));
  assert.equal((await bad.json()).error, 'invalid_token');
});

// ------------------------------------------------------------ enregistrement dynamique

test('DCR : adresses Claude et boucles locales (port quelconque) acceptées, le reste refusé', async () => {
  const ok = await postJson(srv.base, '/register', { client_name: 'Claude', redirect_uris: [CLAUDE_CB, 'https://claude.com/api/mcp/auth_callback'] });
  assert.equal(ok.status, 201);
  assert.match(ok.body.client_id, /^gdg_/);
  assert.equal(ok.body.client_secret, undefined, 'client public par défaut');
  assert.equal(ok.body.token_endpoint_auth_method, 'none');
  assert.deepEqual(ok.body.redirect_uris, [CLAUDE_CB, 'https://claude.com/api/mcp/auth_callback']);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  for (const uri of ['http://localhost:3118/callback', 'http://127.0.0.1:61234/callback', 'http://localhost/callback', 'http://127.0.0.1:1/x/y?z=1']) {
    const r = await postJson(srv.base, '/register', { client_name: 'Claude Code', redirect_uris: [uri] });
    assert.equal(r.status, 201, uri);
  }
  const refused = ['https://evil.example/callback', 'http://claude.ai/api/mcp/auth_callback', 'https://claude.ai/api/mcp/auth_callback/x', 'https://localhost:3000/cb',
    'http://localhost.evil.com/cb', 'http://localhost:3000/cb#frag', 'javascript:alert(1)', 'http://user:pw@localhost/cb'];
  for (const uri of refused) {
    const r = await postJson(srv.base, '/register', { redirect_uris: [uri] });
    assert.equal(r.status, 400, uri);
    assert.equal(r.body.error, 'invalid_redirect_uri', uri);
  }
  assert.equal((await postJson(srv.base, '/register', { client_name: 'x' })).body.error, 'invalid_redirect_uri');
  assert.equal((await postJson(srv.base, '/register', { redirect_uris: [CLAUDE_CB], token_endpoint_auth_method: 'private_key_jwt' })).body.error, 'invalid_client_metadata');
  assert.equal((await postJson(srv.base, '/register', { redirect_uris: [CLAUDE_CB], grant_types: ['client_credentials'] })).body.error, 'invalid_client_metadata');
  assert.equal((await postJson(srv.base, '/register', { redirect_uris: [CLAUDE_CB], response_types: ['token'] })).body.error, 'invalid_client_metadata');
  // corps non JSON
  const raw = await fetch(`${srv.base}/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
  assert.equal(raw.status, 400);
  assert.equal((await raw.json()).error, 'invalid_request');
});

test('DCR : liste supplémentaire facultative d’adresses (config.extraRedirectUris / OAUTH_EXTRA_REDIRECT_URIS)', async () => {
  const uri = 'https://inspector.example.org/oauth/callback';
  assert.equal((await postJson(srv.base, '/register', { redirect_uris: [uri] })).status, 400);
  srv.ctx.config.extraRedirectUris = [uri];
  try { assert.equal((await postJson(srv.base, '/register', { redirect_uris: [uri] })).status, 201); } finally { delete srv.ctx.config.extraRedirectUris; }
  process.env.OAUTH_EXTRA_REDIRECT_URIS = ` https://autre.example.net/cb , ${uri}`;
  try { assert.equal((await postJson(srv.base, '/register', { redirect_uris: [uri] })).status, 201); } finally { delete process.env.OAUTH_EXTRA_REDIRECT_URIS; }
});

// ------------------------------------------------------------ autorisation

test('flux complet : connexion par formulaire → consentement → redirection avec code et state → jetons', async () => {
  const client = await registerClient(srv.base, { client_name: 'Claude' });
  const p = pkce();
  const b = browser(srv.base);
  let r = await b.go(authorizePath({ clientId: client.client_id, challenge: p.challenge, state: 'état/42 &x', resource: `${srv.base}/mcp` }));
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /text\/html/);
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.ok(r.text.includes('name="password"'), 'formulaire de connexion');
  assert.ok(!/<script/i.test(r.text), 'aucun script');
  const csp = r.headers.get('content-security-policy');
  assert.ok(csp.includes("frame-ancestors 'none'"));
  assert.ok(!csp.includes('form-action'), 'pas de form-action (Chrome l’appliquerait à la redirection vers claude.ai)');
  // mauvais mot de passe : page de connexion avec erreur, pas de session
  const wrong = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(r.text), action: 'login', username: 'julien', password: 'mauvais-mot-de-passe' } });
  assert.equal(wrong.status, 401);
  assert.ok(wrong.text.includes('incorrect'));
  assert.ok(!b.jar.has('gdg_session'));
  // bon mot de passe : 303 vers GET /authorize, session posée
  r = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(wrong.text), action: 'login', username: 'julien', password: 'motdepasse-solide' } });
  assert.equal(r.status, 303);
  assert.ok(r.location.startsWith('/authorize?'));
  assert.ok(b.jar.has('gdg_session'));
  r = await b.go(r.location);
  assert.equal(r.status, 200);
  // écran de consentement : nom du client, hôte de redirection, droits
  assert.ok(r.text.includes('Claude'));
  assert.ok(r.text.includes('<code>claude.ai</code>'));
  assert.ok(r.text.includes('Lire ce que tu peux lire'));
  assert.ok(r.text.includes('Écrire en ton nom'));
  assert.ok(r.text.includes('Jamais plus que tes droits'));
  assert.ok(r.text.includes('Mages de Toulouse'));
  assert.ok(r.text.includes('value="allow"') && r.text.includes('value="deny"'));
  const consent = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(r.text), action: 'allow' } });
  assert.equal(consent.status, 302);
  assert.ok(!(consent.headers.get('content-security-policy') || '').includes('form-action'));
  const loc = new URL(consent.location);
  assert.equal(`${loc.origin}${loc.pathname}`, CLAUDE_CB);
  assert.equal(loc.searchParams.get('state'), 'état/42 &x');
  const code = loc.searchParams.get('code');
  assert.ok(code && code.length >= 40);
  // seul le hachage du code est stocké
  assert.ok(srv.ctx.db.prepare('SELECT 1 FROM oauth_codes WHERE code_hash = ?').get(sha256(code)));
  // échange en application/x-www-form-urlencoded
  const t = await exchange(srv, { client, code, verifier: p.verifier, redirectUri: CLAUDE_CB });
  assert.equal(t.status, 200, t.text);
  assert.equal(t.headers.get('cache-control'), 'no-store');
  assert.equal(t.body.token_type, 'Bearer');
  assert.equal(t.body.expires_in, 3600);
  assert.equal(t.body.scope, 'grimoire offline_access');
  assert.ok(t.body.access_token && t.body.refresh_token);
  // seuls les sha256 des jetons sont stockés
  const rows = srv.ctx.db.prepare('SELECT token_hash, kind, expires_at, created_at, resource FROM oauth_tokens WHERE client_id = ?').all(client.client_id);
  assert.equal(rows.length, 2);
  assert.ok(rows.some((x) => x.token_hash === sha256(t.body.access_token) && x.kind === 'access'));
  assert.ok(rows.some((x) => x.token_hash === sha256(t.body.refresh_token) && x.kind === 'refresh'));
  assert.ok(!JSON.stringify(rows).includes(t.body.access_token));
  const ref = rows.find((x) => x.kind === 'refresh');
  assert.ok(Math.abs(Date.parse(ref.expires_at) - Date.parse(ref.created_at) - 60 * 86400_000) < 5000, 'refresh 60 jours');
  assert.equal(rows[0].resource, `${srv.base}/mcp`);
  assert.equal(await accepted(t.body.access_token), true);
  // déjà connecté : GET /authorize affiche directement le consentement
  const p2 = pkce();
  const again = await b.go(authorizePath({ clientId: client.client_id, challenge: p2.challenge }));
  assert.ok(again.text.includes('value="allow"') && !again.text.includes('name="password"'));
});

test('CSRF : POST de consentement refusé sans jeton, avec un jeton d’un autre navigateur ou des paramètres modifiés', async () => {
  const client = await registerClient(srv.base);
  const p = pkce();
  const b = browser(srv.base);
  let r = await b.go(authorizePath({ clientId: client.client_id, challenge: p.challenge }));
  r = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(r.text), action: 'login', username: 'remy', password: 'motdepasse-solide' } });
  r = await b.go(r.location);
  const fields = hiddenFields(r.text);
  // sans jeton
  const { csrf: _csrf, ...noCsrf } = fields;
  let x = await b.go('/authorize', { method: 'POST', form: { ...noCsrf, action: 'allow' } });
  assert.equal(x.status, 403);
  assert.equal(x.location, null);
  // jeton falsifié
  x = await b.go('/authorize', { method: 'POST', form: { ...fields, csrf: `${Date.now()}.AAAA`, action: 'allow' } });
  assert.equal(x.status, 403);
  // paramètres modifiés (state, défi PKCE) : le jeton ne correspond plus
  x = await b.go('/authorize', { method: 'POST', form: { ...fields, state: 'autre', action: 'allow' } });
  assert.equal(x.status, 403);
  x = await b.go('/authorize', { method: 'POST', form: { ...fields, code_challenge: pkce().challenge, action: 'allow' } });
  assert.equal(x.status, 403);
  // site tiers : même session (cookie de session seul), mais sans le cookie de navigateur gdg_oauth
  const attacker = await fetch(`${srv.base}/authorize`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: `gdg_session=${b.jar.get('gdg_session')}` }, body: new URLSearchParams({ ...fields, action: 'allow' }).toString() });
  assert.equal(attacker.status, 403);
  // jeton d'un autre navigateur (autre cookie gdg_oauth) rejoué avec la session de Rémy
  const other = browser(srv.base);
  const page = await other.go(authorizePath({ clientId: client.client_id, challenge: p.challenge }));
  const login2 = await other.go('/authorize', { method: 'POST', form: { ...hiddenFields(page.text), action: 'login', username: 'remy', password: 'motdepasse-solide' } });
  const consent2 = await other.go(login2.location);
  x = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(consent2.text), action: 'allow' } });
  assert.equal(x.status, 403);
  // connexion : jeton de l'étape « login » exigé aussi
  const fresh = browser(srv.base);
  const lp = await fresh.go(authorizePath({ clientId: client.client_id, challenge: p.challenge }));
  const { csrf: _c, ...lf } = hiddenFields(lp.text);
  x = await fresh.go('/authorize', { method: 'POST', form: { ...lf, action: 'login', username: 'remy', password: 'motdepasse-solide' } });
  assert.equal(x.status, 403);
  assert.ok(!fresh.jar.has('gdg_session'));
  // le jeton de l'étape « login » ne vaut pas consentement
  x = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(lp.text), action: 'allow' } });
  assert.equal(x.status, 403);
  // et le vrai formulaire fonctionne toujours
  x = await b.go('/authorize', { method: 'POST', form: { ...fields, action: 'allow' } });
  assert.equal(x.status, 302);
});

test('refus → redirection avec error=access_denied et state', async () => {
  const client = await registerClient(srv.base);
  const a = await authorize(srv, { username: 'julien', client, decision: 'deny', state: 'refus-1' });
  assert.equal(a.location.searchParams.get('error'), 'access_denied');
  assert.equal(a.location.searchParams.get('state'), 'refus-1');
  assert.equal(a.location.searchParams.get('code'), null);
});

test('« changer de compte » ferme la session et revient au formulaire de connexion', async () => {
  const client = await registerClient(srv.base);
  const p = pkce();
  const b = browser(srv.base);
  let r = await b.go(authorizePath({ clientId: client.client_id, challenge: p.challenge }));
  r = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(r.text), action: 'login', username: 'julien', password: 'motdepasse-solide' } });
  r = await b.go(r.location);
  r = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(r.text), action: 'switch' } });
  assert.equal(r.status, 303);
  assert.ok(!b.jar.has('gdg_session'));
  r = await b.go(r.location);
  assert.ok(r.text.includes('name="password"'));
});

test('erreurs avant validation de redirect_uri : page d’erreur, jamais de redirection', async () => {
  const client = await registerClient(srv.base);
  const p = pkce();
  const cases = [
    authorizePath({ clientId: 'inconnu', challenge: p.challenge }),
    authorizePath({ clientId: client.client_id, redirectUri: 'https://evil.example/callback', challenge: p.challenge }),
    authorizePath({ clientId: client.client_id, redirectUri: 'https://claude.com/api/mcp/auth_callback', challenge: p.challenge }), // non enregistrée par ce client
    authorizePath({ clientId: client.client_id, redirectUri: null, challenge: p.challenge }),
    `/authorize?response_type=code&redirect_uri=${encodeURIComponent(CLAUDE_CB)}`,
  ];
  for (const path of cases) {
    const r = await fetch(srv.base + path, { redirect: 'manual' });
    assert.equal(r.status, 400, path);
    assert.equal(r.headers.get('location'), null, path);
    assert.match(r.headers.get('content-type'), /text\/html/);
    assert.ok((await r.text()).includes('Demande d’autorisation invalide'));
  }
  // même chose sur le POST (paramètres falsifiés)
  const post = await fetch(`${srv.base}/authorize`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: client.client_id, redirect_uri: 'https://evil.example/cb', action: 'allow' }).toString() });
  assert.equal(post.status, 400);
  assert.equal(post.headers.get('location'), null);
});

test('erreurs après validation de redirect_uri : renvoyées au client (PKCE obligatoire, S256 seul, resource exacte)', async () => {
  const client = await registerClient(srv.base);
  const p = pkce();
  const check = async (path, error) => {
    const r = await fetch(srv.base + path, { redirect: 'manual' });
    assert.equal(r.status, 302, path);
    const loc = new URL(r.headers.get('location'));
    assert.equal(`${loc.origin}${loc.pathname}`, CLAUDE_CB);
    assert.equal(loc.searchParams.get('error'), error, path);
    assert.equal(loc.searchParams.get('state'), 'etat-42');
  };
  await check(authorizePath({ clientId: client.client_id, challenge: null }), 'invalid_request');
  await check(authorizePath({ clientId: client.client_id, challenge: p.challenge, extra: { code_challenge_method: 'plain' } }), 'invalid_request');
  await check(authorizePath({ clientId: client.client_id, challenge: 'court' }), 'invalid_request');
  await check(authorizePath({ clientId: client.client_id, challenge: p.challenge, extra: { response_type: 'token' } }), 'unsupported_response_type');
  await check(authorizePath({ clientId: client.client_id, challenge: p.challenge, resource: 'https://autre.example/mcp' }), 'invalid_target');
  await check(authorizePath({ clientId: client.client_id, challenge: p.challenge, resource: `${srv.base}/autre` }), 'invalid_target');
  // resource facultative, et tolérée avec une barre finale
  for (const resource of [null, `${srv.base}/mcp/`]) {
    const r = await fetch(srv.base + authorizePath({ clientId: client.client_id, challenge: p.challenge, resource }), { redirect: 'manual' });
    assert.equal(r.status, 200);
  }
});

test('boucle locale (Claude Code) : le port est ignoré, l’hôte et le chemin non ; avertissement affiché', async () => {
  const client = await registerClient(srv.base, { client_name: 'Claude Code', redirect_uris: ['http://localhost:3118/callback', 'http://127.0.0.1/callback'] });
  const a = await authorize(srv, { username: 'julien', client, redirectUri: 'http://localhost:54321/callback' });
  assert.equal(a.location.origin, 'http://localhost:54321');
  assert.ok(a.consentHtml.includes('adresse locale'));
  const t = await exchange(srv, { client, code: a.code, verifier: a.verifier, redirectUri: 'http://localhost:54321/callback' });
  assert.equal(t.status, 200, t.text);
  const b = await authorize(srv, { username: 'julien', client, redirectUri: 'http://127.0.0.1:40000/callback' });
  assert.equal(b.location.origin, 'http://127.0.0.1:40000');
  const p = pkce();
  for (const uri of ['http://localhost:54321/autre', 'http://[::1]:3118/callback', 'https://localhost:3118/callback']) {
    const r = await fetch(srv.base + authorizePath({ clientId: client.client_id, redirectUri: uri, challenge: p.challenge }), { redirect: 'manual' });
    assert.equal(r.status, 400, uri);
  }
});

// ------------------------------------------------------------ point /token

test('PKCE faux → invalid_grant ; redirect_uri différente → invalid_grant ; autre client → invalid_grant', async () => {
  const client = await registerClient(srv.base, { redirect_uris: [CLAUDE_CB, 'https://claude.com/api/mcp/auth_callback'] });
  const a = await authorize(srv, { username: 'julien', client });
  let t = await exchange(srv, { client, code: a.code, verifier: pkce().verifier, redirectUri: CLAUDE_CB });
  assert.equal(t.status, 400);
  assert.equal(t.body.error, 'invalid_grant');
  t = await exchange(srv, { client, code: a.code, verifier: 'trop-court', redirectUri: CLAUDE_CB });
  assert.equal(t.body.error, 'invalid_grant');
  t = await exchange(srv, { client, code: a.code, verifier: a.verifier, redirectUri: 'https://claude.com/api/mcp/auth_callback' });
  assert.equal(t.body.error, 'invalid_grant');
  const other = await registerClient(srv.base);
  t = await exchange(srv, { client: other, code: a.code, verifier: a.verifier, redirectUri: CLAUDE_CB });
  assert.equal(t.body.error, 'invalid_grant');
  t = await exchange(srv, { client, code: a.code, verifier: a.verifier, redirectUri: CLAUDE_CB, extra: { resource: 'https://autre.example/mcp' } });
  assert.equal(t.body.error, 'invalid_target');
  // paramètres manquants / inconnus
  assert.equal((await exchange(srv, { client, code: a.code, verifier: a.verifier, redirectUri: '' })).body.error, 'invalid_request');
  assert.equal((await postForm(srv.base, '/token', { grant_type: 'password', client_id: client.client_id })).body.error, 'unsupported_grant_type');
  assert.equal((await postForm(srv.base, '/token', { client_id: client.client_id })).body.error, 'invalid_request');
  const noClient = await postForm(srv.base, '/token', { grant_type: 'authorization_code', code: a.code });
  assert.equal(noClient.status, 401);
  assert.equal(noClient.body.error, 'invalid_client');
  // les échecs n'ont pas consommé le code : le bon échange réussit
  t = await exchange(srv, { client, code: a.code, verifier: a.verifier, redirectUri: CLAUDE_CB });
  assert.equal(t.status, 200, t.text);
});

test('code réutilisé → invalid_grant et révocation des jetons qu’il a produits', async () => {
  const client = await registerClient(srv.base);
  const a = await authorize(srv, { username: 'julien', client });
  const t1 = await exchange(srv, { client, code: a.code, verifier: a.verifier, redirectUri: CLAUDE_CB });
  assert.equal(t1.status, 200);
  assert.equal(await accepted(t1.body.access_token), true);
  const t2 = await exchange(srv, { client, code: a.code, verifier: a.verifier, redirectUri: CLAUDE_CB });
  assert.equal(t2.status, 400);
  assert.equal(t2.body.error, 'invalid_grant');
  assert.equal(await accepted(t1.body.access_token), false);
  assert.equal((await refreshTokens(srv, { client, refreshToken: t1.body.refresh_token })).body.error, 'invalid_grant');
});

test('corps JSON accepté au point /token ; offline_access non demandé → refresh_token quand même', async () => {
  const client = await registerClient(srv.base);
  const a = await authorize(srv, { username: 'remy', client, scope: 'grimoire' });
  const t = await postJson(srv.base, '/token', { grant_type: 'authorization_code', code: a.code, code_verifier: a.verifier, redirect_uri: CLAUDE_CB, client_id: client.client_id });
  assert.equal(t.status, 200, t.text);
  assert.equal(t.body.scope, 'grimoire');
  assert.ok(t.body.refresh_token);
});

test('refresh tournant : nouveau refresh à chaque usage ; réutilisation d’un ancien → invalid_grant + famille révoquée', async () => {
  const { client, tokens } = await connectAs(srv, 'julien');
  const r1 = await refreshTokens(srv, { client, refreshToken: tokens.refresh_token });
  assert.equal(r1.status, 200, r1.text);
  assert.equal(r1.headers.get('cache-control'), 'no-store');
  assert.notEqual(r1.body.refresh_token, tokens.refresh_token);
  assert.notEqual(r1.body.access_token, tokens.access_token);
  assert.equal(r1.body.expires_in, 3600);
  assert.equal(r1.body.scope, 'grimoire offline_access');
  // portée plus large que l'accord : jamais accordée
  const r2 = await refreshTokens(srv, { client, refreshToken: r1.body.refresh_token, extra: { scope: 'grimoire admin' } });
  assert.equal(r2.status, 200);
  assert.equal(r2.body.scope, 'grimoire');
  assert.equal(await accepted(r2.body.access_token), true);
  // un autre client ne peut pas utiliser ce refresh
  const other = await registerClient(srv.base);
  assert.equal((await refreshTokens(srv, { client: other, refreshToken: r2.body.refresh_token })).body.error, 'invalid_grant');
  // rejeu du premier refresh, tourné il y a plus d'une minute : vol présumé → toute la famille tombe
  const old = new Date(Date.now() - 5 * 60_000).toISOString();
  srv.ctx.db.prepare('UPDATE oauth_tokens SET revoked_at = ?, last_used_at = ? WHERE token_hash = ?').run(old, old, createHash('sha256').update(tokens.refresh_token).digest('hex'));
  const replay = await refreshTokens(srv, { client, refreshToken: tokens.refresh_token });
  assert.equal(replay.status, 400);
  assert.equal(replay.body.error, 'invalid_grant');
  assert.equal(await accepted(r2.body.access_token), false);
  assert.equal((await refreshTokens(srv, { client, refreshToken: r2.body.refresh_token })).body.error, 'invalid_grant');
});

test('refresh : deux rafraîchissements simultanés (ou un nouvel essai après une réponse perdue) ne coupent pas la connexion', async () => {
  const { client, tokens } = await connectAs(srv, 'julien');
  const [a, b] = await Promise.all([refreshTokens(srv, { client, refreshToken: tokens.refresh_token }), refreshTokens(srv, { client, refreshToken: tokens.refresh_token })]);
  assert.equal(a.status, 200, a.text);
  assert.equal(b.status, 200, b.text);
  assert.equal(await accepted(a.body.access_token), true);
  assert.equal(await accepted(b.body.access_token), true);
  // un troisième usage du même refresh n'est plus une course : vol probable, toute la connexion tombe
  const third = await refreshTokens(srv, { client, refreshToken: tokens.refresh_token });
  assert.equal(third.body.error, 'invalid_grant');
  assert.equal(await accepted(a.body.access_token), false);
  assert.equal(await accepted(b.body.access_token), false);

  // réponse perdue : le nouvel essai est accepté (une fois) ; la première branche qui sert l'emporte, l'autre tombe
  const { client: c3, tokens: t3 } = await connectAs(srv, 'julien');
  const lost = await refreshTokens(srv, { client: c3, refreshToken: t3.refresh_token });
  assert.equal(lost.status, 200);
  const retry = await refreshTokens(srv, { client: c3, refreshToken: t3.refresh_token });
  assert.equal(retry.status, 200);
  const next = await refreshTokens(srv, { client: c3, refreshToken: retry.body.refresh_token });
  assert.equal(next.status, 200);
  assert.equal(await accepted(next.body.access_token), true);
  assert.equal(await accepted(lost.body.access_token), false, 'branche perdante fermée');
  // représenter la branche perdante (ex. un voleur qui avait rejoué le jeton) : la famille entière est coupée
  assert.equal((await refreshTokens(srv, { client: c3, refreshToken: lost.body.refresh_token })).body.error, 'invalid_grant');
  assert.equal(await accepted(next.body.access_token), false);

  // un refresh RÉVOQUÉ (et non tourné) n'a pas de délai de grâce
  const { client: c2, tokens: t2 } = await connectAs(srv, 'julien');
  srv.ctx.db.prepare('UPDATE oauth_tokens SET revoked_at = ? WHERE token_hash = ?').run(new Date().toISOString(), createHash('sha256').update(t2.refresh_token).digest('hex'));
  assert.equal((await refreshTokens(srv, { client: c2, refreshToken: t2.refresh_token })).body.error, 'invalid_grant');
});

test('client confidentiel : secret exigé (client_secret_post ou client_secret_basic)', async () => {
  const reg = await postJson(srv.base, '/register', { client_name: 'Confidentiel', redirect_uris: [CLAUDE_CB], token_endpoint_auth_method: 'client_secret_post' });
  assert.equal(reg.status, 201);
  const client = reg.body;
  assert.ok(client.client_secret);
  assert.equal(client.client_secret_expires_at, 0);
  const row = srv.ctx.db.prepare('SELECT secret_hash FROM oauth_clients WHERE client_id = ?').get(client.client_id);
  assert.equal(row.secret_hash, sha256(client.client_secret));
  const a = await authorize(srv, { username: 'julien', client });
  let t = await exchange(srv, { client, code: a.code, verifier: a.verifier, redirectUri: CLAUDE_CB });
  assert.equal(t.status, 401);
  assert.equal(t.body.error, 'invalid_client');
  t = await exchange(srv, { client, code: a.code, verifier: a.verifier, redirectUri: CLAUDE_CB, extra: { client_secret: 'faux' } });
  assert.equal(t.status, 401);
  const basicBad = await postForm(srv.base, '/token', { grant_type: 'authorization_code', code: a.code, code_verifier: a.verifier, redirect_uri: CLAUDE_CB },
    { authorization: `Basic ${Buffer.from(`${client.client_id}:faux`).toString('base64')}` });
  assert.equal(basicBad.status, 401);
  assert.match(basicBad.headers.get('www-authenticate'), /^Basic/);
  t = await exchange(srv, { client, code: a.code, verifier: a.verifier, redirectUri: CLAUDE_CB, extra: { client_secret: client.client_secret } });
  assert.equal(t.status, 200, t.text);
  // client_secret_basic sur un nouveau code, puis refresh en basic
  const a2 = await authorize(srv, { username: 'julien', client });
  const basic = { authorization: `Basic ${Buffer.from(`${encodeURIComponent(client.client_id)}:${encodeURIComponent(client.client_secret)}`).toString('base64')}` };
  const t2 = await postForm(srv.base, '/token', { grant_type: 'authorization_code', code: a2.code, code_verifier: a2.verifier, redirect_uri: CLAUDE_CB }, basic);
  assert.equal(t2.status, 200, t2.text);
  const r = await postForm(srv.base, '/token', { grant_type: 'refresh_token', refresh_token: t2.body.refresh_token }, basic);
  assert.equal(r.status, 200, r.text);
  assert.equal((await refreshTokens(srv, { client, refreshToken: r.body.refresh_token })).status, 401, 'refresh sans secret refusé');
});

test('expiration : jeton d’accès, refresh et code expirés refusés', async () => {
  const { client, tokens } = await connectAs(srv, 'remy');
  const past = addSeconds(now(), -10);
  srv.ctx.db.prepare('UPDATE oauth_tokens SET expires_at = ? WHERE token_hash = ?').run(past, sha256(tokens.access_token));
  assert.equal(await accepted(tokens.access_token), false);
  const r = await mcpGet(tokens.access_token);
  assert.ok(r.headers.get('www-authenticate').includes('error="invalid_token"'));
  srv.ctx.db.prepare('UPDATE oauth_tokens SET expires_at = ? WHERE token_hash = ?').run(past, sha256(tokens.refresh_token));
  assert.equal((await refreshTokens(srv, { client, refreshToken: tokens.refresh_token })).body.error, 'invalid_grant');
  const a = await authorize(srv, { username: 'remy', client });
  srv.ctx.db.prepare('UPDATE oauth_codes SET expires_at = ? WHERE code_hash = ?').run(past, sha256(a.code));
  assert.equal((await exchange(srv, { client, code: a.code, verifier: a.verifier, redirectUri: CLAUDE_CB })).body.error, 'invalid_grant');
  // durée de vie du code : 10 minutes
  const a2 = await authorize(srv, { username: 'remy', client });
  const c = srv.ctx.db.prepare('SELECT created_at, expires_at FROM oauth_codes WHERE code_hash = ?').get(sha256(a2.code));
  assert.ok(Math.abs(Date.parse(c.expires_at) - Date.parse(c.created_at) - 600_000) < 2000);
});

test('révocation (RFC 7009) : access, refresh (et sa famille), jeton inconnu → 200', async () => {
  const { client, tokens } = await connectAs(srv, 'julien');
  let r = await postForm(srv.base, '/revoke', { token: tokens.access_token, client_id: client.client_id });
  assert.equal(r.status, 200);
  assert.equal(await accepted(tokens.access_token), false);
  // révoquer le jeton d'accès coupe aussi le refresh de la même connexion (détail : oauth-m5.test.js)
  assert.equal((await refreshTokens(srv, { client, refreshToken: tokens.refresh_token })).body.error, 'invalid_grant');
  const { tokens: t1 } = await connectAs(srv, 'julien', { client });
  const r1 = await refreshTokens(srv, { client, refreshToken: t1.refresh_token });
  assert.equal(r1.status, 200);
  r = await postForm(srv.base, '/revoke', { token: r1.body.refresh_token, token_type_hint: 'refresh_token', client_id: client.client_id });
  assert.equal(r.status, 200);
  assert.equal(await accepted(r1.body.access_token), false, 'famille révoquée');
  assert.equal((await refreshTokens(srv, { client, refreshToken: r1.body.refresh_token })).body.error, 'invalid_grant');
  assert.equal((await postForm(srv.base, '/revoke', { token: 'inconnu', client_id: client.client_id })).status, 200);
  assert.equal((await postJson(srv.base, '/revoke', { token: 'inconnu' })).status, 200);
  assert.equal((await postForm(srv.base, '/revoke', {})).status, 400);
  // un autre client ne révoque pas les jetons d'autrui
  const { tokens: t2 } = await connectAs(srv, 'julien');
  const other = await registerClient(srv.base);
  assert.equal((await postForm(srv.base, '/revoke', { token: t2.access_token, client_id: other.client_id })).status, 200);
  assert.equal(await accepted(t2.access_token), true);
});

test('compte désactivé : jeton refusé, refresh refusé ; last_used_at mis à jour au plus une fois par minute', async () => {
  const outsider = await srv.userClient('desactive');
  const { client, tokens } = await connectAs(srv, 'desactive');
  assert.equal(await accepted(tokens.access_token), true);
  const used1 = srv.ctx.db.prepare('SELECT last_used_at FROM oauth_tokens WHERE token_hash = ?').get(sha256(tokens.access_token)).last_used_at;
  assert.ok(used1);
  await accepted(tokens.access_token);
  const used2 = srv.ctx.db.prepare('SELECT last_used_at FROM oauth_tokens WHERE token_hash = ?').get(sha256(tokens.access_token)).last_used_at;
  assert.equal(used2, used1, 'pas de réécriture dans la minute');
  srv.ctx.db.prepare('UPDATE users SET disabled = 1 WHERE id = ?').run(outsider.user.id);
  assert.equal(await accepted(tokens.access_token), false);
  assert.equal((await refreshTokens(srv, { client, refreshToken: tokens.refresh_token })).body.error, 'invalid_grant');
});

// ------------------------------------------------------------ gestion par le joueur

test('API /api/me/connector : adresse MCP, applications autorisées, révocation', async () => {
  const { julien, remy } = P;
  const { client, tokens } = await connectAs(srv, 'julien');
  const g = await julien.get('/api/me/connector');
  assert.equal(g.status, 200);
  assert.equal(g.body.mcpUrl, `${srv.base}/mcp`);
  const mine = g.body.clients.find((c) => c.clientId === client.client_id);
  assert.ok(mine);
  assert.equal(mine.name, 'Claude');
  assert.equal(mine.active, true);
  assert.ok(mine.createdAt);
  // Rémy ne voit pas les applications de Julien et ne peut pas les révoquer
  assert.ok(!(await remy.get('/api/me/connector')).body.clients.some((c) => c.clientId === client.client_id));
  assert.equal((await remy.del(`/api/me/connector/${client.client_id}`)).status, 404);
  assert.equal(await accepted(tokens.access_token), true);
  // anti-CSRF de l'API
  assert.equal((await julien.del(`/api/me/connector/${client.client_id}`, { 'x-grimoire': null })).status, 403);
  const d = await julien.del(`/api/me/connector/${client.client_id}`);
  assert.equal(d.status, 200);
  assert.ok(d.body.revoked >= 2);
  assert.equal(await accepted(tokens.access_token), false);
  assert.equal((await refreshTokens(srv, { client, refreshToken: tokens.refresh_token })).body.error, 'invalid_grant');
  const after = (await julien.get('/api/me/connector')).body.clients.find((c) => c.clientId === client.client_id);
  assert.equal(after.active, false);
  assert.equal((await srv.client().get('/api/me/connector')).status, 401);
});

test('les points OAuth ne passent pas par le garde CSRF de l’API et répondent vite', async () => {
  const t0 = Date.now();
  const { client } = await connectAs(srv, 'remy');
  assert.ok(client.client_id);
  assert.ok(Date.now() - t0 < 5000);
  const r = await fetch(`${srv.base}/token`, { method: 'OPTIONS' });
  assert.equal(r.status, 204);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
});

// ------------------------------------------------------------ version anglaise des pages

/** Nouveau joueur de la campagne de test, avec la langue de compte voulue. */
async function joinWithLang(name, lang) {
  const inv = (await P.gm.post(`/api/campaigns/${P.cid}/invites`, { role: 'player' })).body;
  const c = srv.client();
  const r = await c.post(`/api/invites/${inv.token}/accept`, { username: name, password: PASSWORD, displayName: name[0].toUpperCase() + name.slice(1), lang });
  assert.equal(r.status, 201, r.text);
  return c;
}
const firstLangLink = (html) => /<nav class="lang"[^>]*><a href="([^"]+)"/.exec(html)?.[1].replace(/&amp;/g, '&');

test('langue des pages : Accept-Language (français s’il est préféré ou absent, anglais sinon)', () => {
  assert.equal(fromAcceptLanguage(undefined), 'fr');
  assert.equal(fromAcceptLanguage(''), 'fr');
  assert.equal(fromAcceptLanguage('*'), 'fr');
  assert.equal(fromAcceptLanguage('fr-FR,fr;q=0.9,en;q=0.8'), 'fr');
  assert.equal(fromAcceptLanguage('fr-CA'), 'fr');
  assert.equal(fromAcceptLanguage('en-GB,en;q=0.9,fr;q=0.8'), 'en');
  assert.equal(fromAcceptLanguage('de-DE,de;q=0.9'), 'en');
  assert.equal(fromAcceptLanguage('en;q=0.5, fr;q=0.9'), 'fr', 'ordre des préférences (q)');
  assert.equal(fromAcceptLanguage('fr;q=0, en'), 'en');
});

test('parcours OAuth complet en anglais (Accept-Language: en-GB) : aucun mot français sur les pages', async () => {
  await joinWithLang('alice', 'en');
  const H = { 'accept-language': 'en-GB,en;q=0.9' };
  const allow = ['Mages de Toulouse', 'Alice', 'alice'];
  const check = (r, what) => {
    assert.match(r.text, /<html lang="en">/, what);
    assert.deepEqual(frenchLeaks(pageText(r.text), allow), [], `texte français : ${what}`);
  };
  const client = await registerClient(srv.base, { client_name: 'Claude' });
  const p = pkce();
  const b = browser(srv.base);
  // erreur avant validation de l'adresse de retour
  const bad = await b.go(authorizePath({ clientId: 'unknown', challenge: p.challenge }), { headers: H });
  assert.equal(bad.status, 400);
  assert.equal(bad.location, null);
  check(bad, 'page d’erreur');
  assert.match(bad.text, /Invalid authorization request/);
  // connexion
  let r = await b.go(authorizePath({ clientId: client.client_id, challenge: p.challenge }), { headers: H });
  check(r, 'connexion');
  assert.match(r.text, /Sign in to authorize Claude/);
  assert.match(r.text, /<label for="username">Username<\/label>/);
  assert.match(r.text, /hreflang="fr">Français<\/a>/, 'lien de bascule vers le français');
  assert.match(r.headers.get('vary'), /Accept-Language/);
  const wrong = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(r.text), action: 'login', username: 'alice', password: 'wrong-password' }, headers: H });
  assert.equal(wrong.status, 401);
  check(wrong, 'mauvais mot de passe');
  assert.match(wrong.text, /Wrong username or password/);
  const { csrf: _c, ...noCsrf } = hiddenFields(wrong.text);
  const forb = await b.go('/authorize', { method: 'POST', form: { ...noCsrf, action: 'login', username: 'alice', password: PASSWORD }, headers: H });
  assert.equal(forb.status, 403);
  check(forb, 'jeton CSRF');
  assert.match(forb.text, /Sign-in session expired/);
  r = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(wrong.text), action: 'login', username: 'alice', password: PASSWORD }, headers: H });
  assert.equal(r.status, 303);
  r = await b.go(r.location, { headers: H });
  // consentement
  check(r, 'consentement');
  assert.match(r.text, /Allow "Claude" to access your Grimoire\?/);
  assert.match(r.text, /Read what you can read/);
  assert.match(r.text, /Write on your behalf/);
  assert.match(r.text, /<code>claude\.ai<\/code>/);
  assert.match(r.text, /\(player\)/);
  const done = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(r.text), action: 'allow' }, headers: H });
  assert.equal(done.status, 302);
  const loc = new URL(done.location);
  assert.equal(`${loc.origin}${loc.pathname}`, CLAUDE_CB);
  const t = await exchange(srv, { client, code: loc.searchParams.get('code'), verifier: p.verifier, redirectUri: CLAUDE_CB });
  assert.equal(t.status, 200, t.text);
  // boucle locale (Claude Code) : avertissement en anglais
  const cc = await registerClient(srv.base, { client_name: 'Claude Code', redirect_uris: ['http://localhost:3118/callback'] });
  const lp = await b.go(authorizePath({ clientId: cc.client_id, redirectUri: 'http://localhost:4000/callback', challenge: p.challenge }), { headers: H });
  check(lp, 'consentement boucle locale');
  assert.match(lp.text, /local address on your computer/);
  // la langue du compte prime : même sans Accept-Language, Alice voit l'anglais une fois connectée
  const noHeader = await b.go(authorizePath({ clientId: client.client_id, challenge: p.challenge }));
  check(noHeader, 'consentement sans en-tête');
  // refus en anglais aussi
  const deny = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(noHeader.text), action: 'deny' } });
  assert.equal(new URL(deny.location).searchParams.get('error'), 'access_denied');
});

test('bascule FR/EN : la langue du compte prime sur le navigateur ; ui_lang conservé et couvert par le jeton CSRF', async () => {
  const client = await registerClient(srv.base);
  const p = pkce();
  const H = { 'accept-language': 'en-US,en;q=0.9' };
  const b = browser(srv.base);
  let r = await b.go(authorizePath({ clientId: client.client_id, challenge: p.challenge }), { headers: H });
  assert.match(r.text, /<html lang="en">/, 'pas de session : langue du navigateur');
  r = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(r.text), action: 'login', username: 'julien', password: PASSWORD }, headers: H });
  r = await b.go(r.location, { headers: H });
  assert.match(r.text, /<html lang="fr">/, 'Julien a choisi le français dans son compte');
  assert.match(r.text, />Autoriser</);
  // lien de bascule vers l'anglais
  const href = firstLangLink(r.text);
  assert.match(href, /ui_lang=en/);
  const en = await b.go(href, { headers: H });
  assert.match(en.text, /<html lang="en">/);
  assert.deepEqual(frenchLeaks(pageText(en.text), ['Mages de Toulouse', 'Julien', 'julien']), []);
  assert.match(en.text, /hreflang="fr">Français/);
  const f = hiddenFields(en.text);
  assert.equal(f.ui_lang, 'en', 'ui_lang conservé dans le formulaire');
  // ui_lang modifié ou retiré : le jeton ne correspond plus
  assert.equal((await b.go('/authorize', { method: 'POST', form: { ...f, ui_lang: 'fr', action: 'allow' }, headers: H })).status, 403);
  const { ui_lang: _u, ...noLang } = f;
  assert.equal((await b.go('/authorize', { method: 'POST', form: { ...noLang, action: 'allow' }, headers: H })).status, 403);
  // valeur inconnue : ignorée
  const odd = await b.go(authorizePath({ clientId: client.client_id, challenge: p.challenge, extra: { ui_lang: 'de' } }), { headers: H });
  assert.match(odd.text, /<html lang="fr">/);
  assert.equal(hiddenFields(odd.text).ui_lang, undefined);
  // le formulaire intact fonctionne ; ui_lang ne part pas vers le client
  const ok = await b.go('/authorize', { method: 'POST', form: { ...f, action: 'allow' }, headers: H });
  assert.equal(ok.status, 302);
  const loc = new URL(ok.location);
  assert.ok(loc.searchParams.get('code'));
  assert.equal(loc.searchParams.get('ui_lang'), null);
  // ui_lang conservé à travers la connexion (303) : page de consentement en anglais pour un compte français
  const b2 = browser(srv.base);
  let x = await b2.go(authorizePath({ clientId: client.client_id, challenge: p.challenge, extra: { ui_lang: 'en' } }));
  assert.match(x.text, /<html lang="en">/);
  x = await b2.go('/authorize', { method: 'POST', form: { ...hiddenFields(x.text), action: 'login', username: 'julien', password: PASSWORD } });
  assert.equal(x.status, 303);
  assert.match(x.location, /ui_lang=en/);
  x = await b2.go(x.location);
  assert.match(x.text, /<html lang="en">/);
  assert.match(x.text, /Allow "Claude" to access your Grimoire\?/);
  // et la bascule inverse depuis une page anglaise
  const back = await b2.go(firstLangLink(x.text));
  assert.match(back.text, /<html lang="fr">/);
  assert.equal(hiddenFields(back.text).ui_lang, 'fr');
});

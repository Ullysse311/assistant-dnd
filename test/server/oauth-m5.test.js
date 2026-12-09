// Mineurs OAuth du rapport QA (M5) et page « Connecteur Claude » (M7) : limite de connexion de /authorize,
// refresh après purge du client, /revoke qui coupe toute la connexion (et journalisé), paramètre iss (RFC 9207),
// 404 JSON des métadonnées, origine des applications et anciennes connexions.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer, party } from './helpers.js';
import { addSeconds, now } from '../../server/lib/ids.js';
import { loadConfig } from '../../server/config.js';
import { purgeOAuth } from '../../server/mcp/oauth.js';
import { appVia } from '../../server/routes/connector.js';
import { CLAUDE_CB, pkce, browser, hiddenFields, postForm, registerClient, authorizePath, authorize, refreshTokens, connectAs } from './mcp-helpers.js';

const EXTRA = 'https://mcp.example.org/oauth/callback';
let srv;
before(async () => { srv = await startServer({ OAUTH_EXTRA_REDIRECT_URIS: EXTRA }); await party(srv); });
after(async () => { await srv.close(); });

/** Le jeton est-il accepté par /mcp ? (GET authentifié sans demander de flux → 406 depuis la 3.1, 405 avant ; refusé → 401) */
async function accepted(token) {
  const r = await fetch(`${srv.base}/mcp`, { headers: { authorization: `Bearer ${token}` } });
  assert.ok([401, 406].includes(r.status), `statut ${r.status}`);
  return r.status === 406;
}
/** Capture les lignes ctx.log.info pendant fn(). */
async function captureLog(fn) {
  const lines = [];
  const orig = srv.ctx.log.info;
  srv.ctx.log.info = (...a) => { lines.push(a.join(' ')); };
  try { await fn(lines); } finally { srv.ctx.log.info = orig; }
  return lines;
}

// ------------------------------------------------------------ M5.1 LOGIN_RATE_LIMIT

test('M5.1 LOGIN_RATE_LIMIT : lu par la configuration (10 par défaut)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-cfg-'));
  try {
    assert.equal(loadConfig({ DATA_DIR: dir }).loginRateLimit, 10);
    assert.equal(loadConfig({ DATA_DIR: dir, LOGIN_RATE_LIMIT: '1000' }).loginRateLimit, 1000);
    for (const bad of ['', '0', '-3', 'beaucoup']) assert.equal(loadConfig({ DATA_DIR: dir, LOGIN_RATE_LIMIT: bad }).loginRateLimit, 10, `« ${bad} »`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('M5.1 LOGIN_RATE_LIMIT : un seul compteur pour la page /authorize du connecteur et la connexion à l’appli', async () => {
  const s2 = await startServer({ LOGIN_RATE_LIMIT: '2' });
  try {
    const client = await registerClient(s2.base);
    const b = browser(s2.base);
    const page = await b.go(authorizePath({ clientId: client.client_id, challenge: pkce().challenge }));
    const fields = hiddenFields(page.text);
    const statuses = [];
    for (let i = 0; i < 3; i++) statuses.push((await b.go('/authorize', { method: 'POST', form: { ...fields, action: 'login', username: 'julien', password: 'pas-le-bon' } })).status);
    assert.deepEqual(statuses, [401, 401, 429]);
    // la page de consentement (sans action=login) n'est pas comptée : le GET répond toujours
    assert.equal((await b.go(authorizePath({ clientId: client.client_id, challenge: pkce().challenge }))).status, 200);
    // connexion à l'appli : MÊME compteur (sinon deux routes doublaient les essais permis) → déjà épuisé
    const app = s2.client();
    const api = (await app.post('/api/auth/login', { username: 'julien', password: 'pas-le-bon' }));
    assert.equal(api.status, 429);
    assert.equal(api.body.error.code, 'rate_limited');
  } finally { await s2.close(); }
});

// ------------------------------------------------------------ M5.2 refresh après purge du client

test('M5.2 refresh d’un client purgé → 400 invalid_grant ; code d’un client inconnu ou client confidentiel → 401 invalid_client', async () => {
  const { client, tokens } = await connectAs(srv, 'julien');
  // plus aucun jeton ni code depuis plus d'un jour → purgeOAuth supprime jetons et client
  const old = addSeconds(now(), -2 * 86400);
  for (const table of ['oauth_tokens', 'oauth_codes']) srv.ctx.db.prepare(`UPDATE ${table} SET expires_at = ? WHERE client_id = ?`).run(old, client.client_id);
  srv.ctx.db.prepare('UPDATE oauth_clients SET created_at = ? WHERE client_id = ?').run(old, client.client_id);
  purgeOAuth(srv.ctx, true);
  assert.equal(srv.ctx.db.prepare('SELECT 1 FROM oauth_clients WHERE client_id = ?').get(client.client_id), undefined, 'client purgé');

  const r = await refreshTokens(srv, { client, refreshToken: tokens.refresh_token });
  assert.equal(r.status, 400, r.text);
  assert.equal(r.body.error, 'invalid_grant');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  // corps JSON : pareil
  const j = await fetch(`${srv.base}/token`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id }) });
  assert.equal(j.status, 400);
  assert.equal((await j.json()).error, 'invalid_grant');

  // échange de code avec un client inconnu : c'est l'enregistrement qui est invalide → invalid_client
  const code = await postForm(srv.base, '/token', { grant_type: 'authorization_code', code: 'inconnu', code_verifier: pkce().verifier, redirect_uri: CLAUDE_CB, client_id: client.client_id });
  assert.equal(code.status, 401);
  assert.equal(code.body.error, 'invalid_client');
  // client confidentiel inconnu (Basic ou secret en POST) : l'authentification du client échoue → invalid_client
  const basic = await postForm(srv.base, '/token', { grant_type: 'refresh_token', refresh_token: tokens.refresh_token },
    { authorization: `Basic ${Buffer.from(`${client.client_id}:secret`).toString('base64')}` });
  assert.equal(basic.status, 401);
  assert.equal(basic.body.error, 'invalid_client');
  assert.match(basic.headers.get('www-authenticate'), /^Basic/);
  const post = await refreshTokens(srv, { client, refreshToken: tokens.refresh_token, extra: { client_secret: 'secret' } });
  assert.equal(post.status, 401);
  assert.equal(post.body.error, 'invalid_client');
  // aucun client_id : toujours invalid_client
  const none = await postForm(srv.base, '/token', { grant_type: 'refresh_token', refresh_token: tokens.refresh_token });
  assert.equal(none.status, 401);
  assert.equal(none.body.error, 'invalid_client');
});

// ------------------------------------------------------------ M5.3 /revoke

test('M5.3 /revoke d’un jeton d’accès coupe toute la connexion (refresh compris), pas les autres ; trace sans jeton', async () => {
  let client, tokens, r1, other;
  const lines = await captureLog(async (log) => {
    ({ client, tokens } = await connectAs(srv, 'remy'));
    // une autre connexion du même joueur avec la même application (autre famille)
    ({ tokens: other } = await connectAs(srv, 'remy', { client }));
    r1 = (await refreshTokens(srv, { client, refreshToken: tokens.refresh_token })).body;
    log.length = 0;
    const r = await postForm(srv.base, '/revoke', { token: r1.access_token, token_type_hint: 'access_token', client_id: client.client_id });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });
  assert.equal(await accepted(r1.access_token), false);
  assert.equal(await accepted(tokens.access_token), false, 'ancien jeton d’accès de la même connexion');
  const rr = await refreshTokens(srv, { client, refreshToken: r1.refresh_token });
  assert.equal(rr.status, 400);
  assert.equal(rr.body.error, 'invalid_grant');
  // le délai de grâce (refresh tourné il y a moins de 60 s) ne ressuscite pas une connexion révoquée
  assert.equal((await refreshTokens(srv, { client, refreshToken: tokens.refresh_token })).body.error, 'invalid_grant');
  assert.equal(await accepted(other.access_token), true, 'autre connexion intacte');

  // journal : même format que la révocation depuis l'appli, jamais de jeton
  assert.deepEqual(lines, [`OAuth : remy révoque l’application ${client.client_id} (3 jeton(s), via /revoke)`]);
  for (const tok of [tokens.access_token, tokens.refresh_token, r1.access_token, r1.refresh_token]) assert.ok(!lines.join('\n').includes(tok));

  // déjà révoqué : 200 et pas de nouvelle ligne ; jeton d'un autre client : rien
  const again = await captureLog(async () => {
    assert.equal((await postForm(srv.base, '/revoke', { token: r1.access_token, client_id: client.client_id })).status, 200);
    const stranger = await registerClient(srv.base);
    assert.equal((await postForm(srv.base, '/revoke', { token: other.access_token, client_id: stranger.client_id })).status, 200);
  });
  assert.deepEqual(again, []);
  assert.equal(await accepted(other.access_token), true);

  // et inversement : révoquer le refresh coupe le jeton d'accès
  const viaRefresh = await captureLog(async () => {
    assert.equal((await postForm(srv.base, '/revoke', { token: other.refresh_token, client_id: client.client_id })).status, 200);
  });
  assert.equal(await accepted(other.access_token), false);
  assert.equal(viaRefresh.length, 1);
  assert.match(viaRefresh[0], /^OAuth : remy révoque l’application \S+ \(2 jeton\(s\), via \/revoke\)$/);
});

test('M5.3 la révocation depuis l’appli garde le même format de journal', async () => {
  const sarah = await srv.userClient('sarah-log');
  const { client } = await connectAs(srv, 'sarah-log');
  const lines = await captureLog(async () => { assert.equal((await sarah.del(`/api/me/connector/${client.client_id}`)).status, 200); });
  assert.deepEqual(lines, [`OAuth : sarah-log révoque l’application ${client.client_id} (2 jeton(s))`]);
});

// ------------------------------------------------------------ M5.4 iss (RFC 9207)

test('M5.4 RFC 9207 : iss dans chaque redirection d’autorisation (code, refus, erreur) et annoncé dans les métadonnées', async () => {
  const meta = await (await fetch(`${srv.base}/.well-known/oauth-authorization-server`)).json();
  assert.equal(meta.authorization_response_iss_parameter_supported, true);
  assert.equal(meta.issuer, srv.base);
  assert.equal((await (await fetch(`${srv.base}/.well-known/openid-configuration`)).json()).authorization_response_iss_parameter_supported, true);
  const client = await registerClient(srv.base);
  const ok = await authorize(srv, { username: 'julien', client, state: 'ok-1' });
  assert.ok(ok.code);
  assert.equal(ok.location.searchParams.get('iss'), meta.issuer);
  assert.equal(ok.location.searchParams.get('state'), 'ok-1');
  const deny = await authorize(srv, { username: 'julien', client, decision: 'deny', state: 'non-1' });
  assert.equal(deny.location.searchParams.get('error'), 'access_denied');
  assert.equal(deny.location.searchParams.get('iss'), meta.issuer);
  // erreur renvoyée au client avant tout consentement (PKCE absent)
  const r = await fetch(srv.base + authorizePath({ clientId: client.client_id, challenge: undefined }), { redirect: 'manual' });
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get('location'));
  assert.equal(loc.searchParams.get('error'), 'invalid_request');
  assert.equal(loc.searchParams.get('iss'), meta.issuer);
});

// ------------------------------------------------------------ métadonnées « avec chemin »

test('/.well-known/… avec un chemin inconnu : 404 en JSON neutre (CORS compris)', async () => {
  for (const p of ['/.well-known/oauth-authorization-server/mcp', '/.well-known/openid-configuration/mcp', '/.well-known/oauth-protected-resource/autre']) {
    const r = await fetch(srv.base + p, { headers: { 'accept-language': 'fr' } });
    assert.equal(r.status, 404, p);
    assert.match(r.headers.get('content-type'), /application\/json/);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await r.json(), { error: 'not_found' });
    assert.equal((await fetch(srv.base + p, { method: 'OPTIONS' })).status, 204);
  }
  // les chemins connus répondent toujours
  assert.equal((await fetch(`${srv.base}/.well-known/oauth-protected-resource/mcp`)).status, 200);
  assert.equal((await fetch(`${srv.base}/.well-known/oauth-authorization-server`)).status, 200);
});

// ------------------------------------------------------------ M7 page « Connecteur Claude »

test('M7 origine d’une application d’après ses adresses de retour', () => {
  assert.deepEqual(appVia([CLAUDE_CB, 'https://claude.com/api/mcp/auth_callback']), { via: 'claude', host: 'claude.ai' });
  assert.deepEqual(appVia(['https://claude.com/api/mcp/auth_callback']), { via: 'claude', host: 'claude.com' });
  for (const u of ['http://localhost:41234/callback', 'http://127.0.0.1:5000/cb', 'http://[::1]:7000/cb']) assert.equal(appVia([u]).via, 'claude-code', u);
  assert.deepEqual(appVia(['http://127.0.0.1:5000/cb']), { via: 'claude-code', host: '127.0.0.1' });
  assert.deepEqual(appVia([EXTRA]), { via: 'other', host: 'mcp.example.org' });
  assert.deepEqual(appVia(['https://claude.ai.example.net/cb']), { via: 'other', host: 'claude.ai.example.net' });
  assert.deepEqual(appVia([]), { via: 'other', host: '' });
  assert.deepEqual(appVia(null), { via: 'other', host: '' });
});

test('M7 /api/me/connector : origine de chaque application ; sans jeton actif depuis plus de 24 h → « older »', async () => {
  const lea = await srv.userClient('lea');
  const reg = (name, uri) => registerClient(srv.base, { client_name: name, redirect_uris: [uri] });
  const web = await connectAs(srv, 'lea');
  const code = await connectAs(srv, 'lea', { client: await reg('Claude Code', 'http://localhost:45123/callback') });
  const other = await connectAs(srv, 'lea', { client: await reg('Autre client', EXTRA) });
  const recent = await connectAs(srv, 'lea', { client: await reg('Claude', 'https://claude.com/api/mcp/auth_callback') });
  const revokedOld = await connectAs(srv, 'lea');
  const expiredOld = await connectAs(srv, 'lea');
  const set = (col, iso, c) => srv.ctx.db.prepare(`UPDATE oauth_tokens SET ${col} = ? WHERE client_id = ?`).run(iso, c.client.client_id);
  // révoquée il y a 23 h : inactive, mais encore dans la liste principale
  assert.equal((await lea.del(`/api/me/connector/${recent.client.client_id}`)).status, 200);
  set('revoked_at', addSeconds(now(), -23 * 3600), recent);
  // révoquée il y a 2 jours ; expirée (sans révocation) il y a 2 jours : anciennes connexions
  assert.equal((await lea.del(`/api/me/connector/${revokedOld.client.client_id}`)).status, 200);
  set('revoked_at', addSeconds(now(), -2 * 86400), revokedOld);
  set('expires_at', addSeconds(now(), -2 * 86400), expiredOld);

  const g = await lea.get('/api/me/connector');
  assert.equal(g.status, 200);
  const { clients, older } = g.body;
  const find = (list, c) => list.find((x) => x.clientId === c.client.client_id);
  const pick = (x) => x && { via: x.via, host: x.host, active: x.active };
  assert.deepEqual(pick(find(clients, web)), { via: 'claude', host: 'claude.ai', active: true });
  assert.deepEqual(pick(find(clients, code)), { via: 'claude-code', host: 'localhost', active: true });
  assert.deepEqual(pick(find(clients, other)), { via: 'other', host: 'mcp.example.org', active: true });
  assert.deepEqual(pick(find(clients, recent)), { via: 'claude', host: 'claude.com', active: false });
  assert.equal(find(clients, web).endedAt, null);
  assert.ok(find(clients, recent).endedAt);
  // anciennes connexions : à part, jamais dans la liste principale
  assert.deepEqual(older.map((x) => x.clientId).sort(), [revokedOld.client.client_id, expiredOld.client.client_id].sort());
  for (const x of older) {
    assert.equal(x.active, false);
    assert.equal(x.via, 'claude');
    assert.ok(x.endedAt < addSeconds(now(), -86400));
    assert.ok(!find(clients, { client: { client_id: x.clientId } }));
  }
  // actives d'abord ; les adresses de retour complètes ne sont pas exposées
  const firstInactive = clients.findIndex((x) => !x.active);
  assert.ok(firstInactive > 0 && clients.slice(firstInactive).every((x) => !x.active));
  for (const x of [...clients, ...older]) assert.ok(!('redirectUris' in x) && !('redirect_uris' in x));
  // une ancienne connexion qui reprend du service (nouveaux jetons) revient dans la liste principale
  await connectAs(srv, 'lea', { client: expiredOld.client });
  const g2 = (await lea.get('/api/me/connector')).body;
  assert.equal(find(g2.clients, expiredOld)?.active, true);
  assert.ok(!find(g2.older, expiredOld));
});

test('/revoke par un client public purgé : 200 (rien à révoquer), un client confidentiel inconnu reste refusé', async () => {
  const r = await postForm(srv.base, '/revoke', { token: 'jeton-perime', client_id: 'client-purge-inexistant' });
  assert.equal(r.status, 200);
  const c = await postForm(srv.base, '/revoke', { token: 'jeton-perime', client_id: 'client-purge-inexistant', client_secret: 'x' });
  assert.equal(c.status, 401);
});

test('/revoke : client_id inconnu → 200 sans rien révoquer ; sans client_id → seulement le jeton présenté', async () => {
  const { client, tokens } = await connectAs(srv, 'remy');
  assert.equal((await postForm(srv.base, '/revoke', { token: tokens.access_token, client_id: 'client-invente' })).status, 200);
  assert.equal((await refreshTokens(srv, { client, refreshToken: tokens.refresh_token })).status, 200, 'rien n’a été révoqué');
  const { client: c2, tokens: t2 } = await connectAs(srv, 'remy');
  assert.equal((await postForm(srv.base, '/revoke', { token: t2.access_token })).status, 200);
  assert.equal((await refreshTokens(srv, { client: c2, refreshToken: t2.refresh_token })).status, 200, 'le refresh reste valable');
});

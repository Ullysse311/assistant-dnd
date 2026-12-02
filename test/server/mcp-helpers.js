// Outils de test du connecteur Claude : PKCE, navigateur à cookies manuel, flux OAuth complet, client MCP du SDK
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

export const CLAUDE_CB = 'https://claude.ai/api/mcp/auth_callback';
export const PASSWORD = 'motdepasse-solide';

export function pkce() {
  const verifier = crypto.randomBytes(32).toString('base64url');
  return { verifier, challenge: crypto.createHash('sha256').update(verifier).digest('base64url') };
}

/** Navigateur minimal : cookies suivis à la main, aucune redirection automatique. */
export function browser(base) {
  const jar = new Map();
  async function go(url, { method = 'GET', form, headers = {} } = {}) {
    const h = { ...headers };
    if (jar.size) h.cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    let body;
    if (form) { body = new URLSearchParams(form).toString(); h['content-type'] = 'application/x-www-form-urlencoded'; }
    const res = await fetch(url.startsWith('http') ? url : base + url, { method, headers: h, body, redirect: 'manual' });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i).trim(), v = pair.slice(i + 1).trim();
      const expired = !v || attrs.some((a) => /max-age=0\b/i.test(a.trim()) || /expires=Thu, 01 Jan 1970/i.test(a.trim()));
      if (expired) jar.delete(k); else jar.set(k, v);
    }
    return { status: res.status, headers: res.headers, text: await res.text(), location: res.headers.get('location') };
  }
  return { go, jar };
}

const unescape = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** Champs cachés d'un formulaire HTML servi par /authorize. */
export function hiddenFields(html) {
  const out = {};
  for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)) out[m[1]] = unescape(m[2]);
  return out;
}

export async function postJson(base, path, body, headers = {}) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, body: json, headers: res.headers, text };
}
export async function postForm(base, path, form, headers = {}) {
  const res = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams(form).toString() });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, body: json, headers: res.headers, text };
}

export async function registerClient(base, extra = {}) {
  const r = await postJson(base, '/register', { client_name: 'Claude', redirect_uris: [CLAUDE_CB], ...extra });
  assert.equal(r.status, 201, r.text);
  return r.body;
}

export function authorizePath({ clientId, redirectUri = CLAUDE_CB, challenge, state = 'etat-42', scope = 'grimoire offline_access', resource, extra = {} }) {
  const q = { response_type: 'code', client_id: clientId, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: 'S256', state, scope, ...(resource ? { resource } : {}), ...extra };
  return `/authorize?${new URLSearchParams(Object.entries(q).filter(([, v]) => v != null)).toString()}`;
}

/**
 * Flux d'autorisation complet tel qu'un navigateur le vit : GET /authorize → formulaire de connexion → 303 →
 * consentement → POST allow|deny → 302 vers redirect_uri.
 */
export async function authorize(srv, { username, password = PASSWORD, client, redirectUri, scope, state = 'etat-42', decision = 'allow', resource, br, headers = {} } = {}) {
  const p = pkce();
  const b = br || browser(srv.base);
  const ru = redirectUri || client.redirect_uris[0];
  let r = await b.go(authorizePath({ clientId: client.client_id, redirectUri: ru, challenge: p.challenge, state, scope, resource: resource === undefined ? `${srv.base}/mcp` : resource }), { headers });
  assert.equal(r.status, 200, r.text);
  if (r.text.includes('name="action" value="login"')) {
    r = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(r.text), action: 'login', username, password }, headers });
    assert.equal(r.status, 303, r.text);
    r = await b.go(r.location, { headers });
    assert.equal(r.status, 200);
  }
  const consentHtml = r.text;
  assert.ok(consentHtml.includes('value="allow"'), 'écran de consentement');
  r = await b.go('/authorize', { method: 'POST', form: { ...hiddenFields(consentHtml), action: decision }, headers });
  assert.equal(r.status, 302, r.text);
  const loc = new URL(r.location);
  return { location: loc, code: loc.searchParams.get('code'), verifier: p.verifier, challenge: p.challenge, redirectUri: ru, browser: b, consentHtml, response: r };
}

export async function exchange(srv, { client, code, verifier, redirectUri, extra = {} }) {
  return postForm(srv.base, '/token', { grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri, client_id: client.client_id, resource: `${srv.base}/mcp`, ...extra });
}
export async function refreshTokens(srv, { client, refreshToken, extra = {} }) {
  return postForm(srv.base, '/token', { grant_type: 'refresh_token', refresh_token: refreshToken, client_id: client.client_id, ...extra });
}

/** Client enregistré + autorisation + jetons pour un utilisateur existant. */
export async function connectAs(srv, username, { client } = {}) {
  const c = client || await registerClient(srv.base);
  const a = await authorize(srv, { username, client: c });
  const t = await exchange(srv, { client: c, code: a.code, verifier: a.verifier, redirectUri: a.redirectUri });
  assert.equal(t.status, 200, t.text);
  return { client: c, tokens: t.body };
}

/** Client MCP officiel du SDK (Streamable HTTP) avec l'en-tête Authorization. */
export async function mcpClient(base, accessToken) {
  const client = new Client({ name: 'grimoire-test', version: '1.0.0' });
  const transport = new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${accessToken}` } } });
  await client.connect(transport);
  return client;
}

/** Texte d'un résultat d'outil. */
export const textOf = (r) => (r.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');

// ---------------------------------------------------------------- détection de texte français (versions anglaises)

const FR_CHARS = /[àâçéèêëîïôûùüÿœæ«»]/i;
const FR_WORDS = /\b(le|la|les|des|du|une|et|ou|pour|avec|dans|sur|ton|ta|tes|ce|cette|qui|que|pas|est|sont|aucune?|entrées?|élément|personnages?|campagnes?|joueur|joueurs|invité|rôle|membres|identifiant|mot de passe|autoriser|refuser|connecte|connecté|retour|vers|introuvable|modifiée?|créée?|séance|tronqué|santé|niveau|corbeille|activité|résumé|recherche|attention|jamais|droits|lire|écrire|ajouté|annulé|rien|trouvé|suite)\b/i;
const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

/** Texte visible d'une page (plus les attributs lus par les lecteurs d'écran), sans styles, icône ni lien de bascule de langue. */
export function pageText(html) {
  const attrs = [...String(html).matchAll(/\s(?:aria-label|title|alt|placeholder)="([^"]*)"/g)].map((m) => m[1]);
  const body = String(html)
    .replace(/<style>[\s\S]*?<\/style>/g, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/g, ' ')
    .replace(/<nav class="lang"[\s\S]*?<\/nav>/g, ' ')
    .replace(/<input type="hidden"[^>]*>/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  return [body, ...attrs].join(' ').replace(/&[a-z#0-9]+;/gi, (e) => ENTITIES[e] ?? ' ');
}
/** Fragments français trouvés dans `text` une fois retirées les données des joueurs (`allow`). Tableau vide = aucun. */
export function frenchLeaks(text, allow = []) {
  let s = String(text);
  for (const a of ['Grimoire de la Guilde', ...allow]) s = s.split(a).join(' ');
  const out = [];
  for (const re of [new RegExp(FR_CHARS.source, 'gi'), new RegExp(FR_WORDS.source, 'gi')]) {
    for (const m of s.matchAll(re)) out.push(s.slice(Math.max(0, m.index - 30), m.index + m[0].length + 30).replace(/\s+/g, ' ').trim());
  }
  return out;
}

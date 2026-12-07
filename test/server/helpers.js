// Outils de test : serveur réel en mémoire (dossier temporaire), client HTTP avec cookies
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../../server/config.js';
import { createContext, createApp, ensureBootstrap } from '../../server/app.js';
import { createUser } from '../../server/services/users.js';
import { arreterTaches } from '../../server/lib/taches.js';

export async function startServer(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-test-'));
  const config = loadConfig({ DATA_DIR: dir, PORT: '0', LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', ...env });
  if (env.LOGIN_RATE_LIMIT == null) config.loginRateLimit = 1000; // sinon : la valeur lue par loadConfig
  const ctx = createContext(config);
  const app = await createApp(ctx);
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  config.baseUrl = base;
  return {
    ctx, base, dir,
    async close() { arreterTaches(ctx); ctx.hub.closeAll(); await new Promise((r) => server.close(r)); server.closeAllConnections?.(); ctx.db.close(); fs.rmSync(dir, { recursive: true, force: true }); },
    client: () => makeClient(base),
    /** Crée un compte directement (sans passer par une invitation) et renvoie un client connecté. */
    async userClient(username, { isAdmin = false, password = 'motdepasse-solide' } = {}) {
      const u = createUser(ctx, { username, displayName: username[0].toUpperCase() + username.slice(1), password, isAdmin });
      const c = makeClient(base);
      const r = await c.post('/api/auth/login', { username, password });
      if (r.status !== 200) throw new Error('login ' + r.status);
      c.user = u;
      return c;
    },
    ensureBootstrap: () => ensureBootstrap(ctx),
  };
}

export function makeClient(base) {
  let cookie = '';
  async function req(method, url, body, headers = {}) {
    const h = { ...headers };
    if (method !== 'GET' && h['x-grimoire'] === undefined) h['x-grimoire'] = '1';
    if (h['x-grimoire'] === null) delete h['x-grimoire'];
    if (body !== undefined) h['content-type'] = 'application/json';
    if (cookie) h.cookie = cookie;
    const res = await fetch(base + url, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const set = res.headers.getSetCookie?.() || [];
    for (const c of set) {
      const [pair] = c.split(';');
      const [name, value] = pair.split('=');
      if (name === 'gdg_session') cookie = value ? `gdg_session=${value}` : '';
    }
    const text = await res.text();
    let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* */ }
    return { status: res.status, body: json, text, headers: res.headers };
  }
  return {
    get: (u, h) => req('GET', u, undefined, h),
    post: (u, b = {}, h) => req('POST', u, b, h),
    patch: (u, b = {}, h) => req('PATCH', u, b, h),
    put: (u, b = {}, h) => req('PUT', u, b, h),
    del: (u, h) => req('DELETE', u, undefined, h),
    get cookie() { return cookie; },
    set cookie(v) { cookie = v; },
  };
}

/** Une campagne type : MJ (admin), deux joueurs, un invité. */
export async function party(srv) {
  const gm = await srv.userClient('noah', { isAdmin: true });
  const camp = (await gm.post('/api/campaigns', { name: 'Mages de Toulouse' })).body;
  const cid = camp.id;
  const join = async (name, role) => {
    const inv = (await gm.post(`/api/campaigns/${cid}/invites`, { role })).body;
    const c = srv.client();
    const r = await c.post(`/api/invites/${inv.token}/accept`, { username: name, password: 'motdepasse-solide', displayName: name });
    if (r.status !== 201) throw new Error(`join ${name} ${r.status} ${r.text}`);
    c.user = r.body.user;
    return c;
  };
  const julien = await join('julien', 'player');
  const remy = await join('remy', 'player');
  const guest = await join('invite', 'guest');
  return { gm, julien, remy, guest, cid };
}

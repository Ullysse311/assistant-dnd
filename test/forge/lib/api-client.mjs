// Forge (QA4, QA5) : client HTTP maison pour l'API du Grimoire. Cookie de session FIXE par acteur (une réponse qui pose
// un cookie ne change pas l'acteur : une connexion essayée par la matrice ne remplace pas sa session), en-tête
// anti-CSRF `X-Grimoire: 1` sur toute écriture (server/lib/auth.js csrfGuard), langue choisie, corps JSON ou brut.

/**
 * @param {string} base  adresse du serveur (http://127.0.0.1:port)
 * @param {{ cookie?: string, lang?: string }} [opts]
 */
export function client(base, { cookie = '', lang = 'fr' } = {}) {
  /**
   * @param {string} method
   * @param {string} url  chemin (avec /api) ou adresse complète
   * @param {{ body?: any, form?: FormData, raw?: string|Buffer, type?: string, headers?: Record<string, string|null>, timeout?: number, flux?: boolean }} [o]
   */
  async function req(method, url, o = {}) {
    const h = { 'accept-language': lang };
    if (method !== 'GET' && method !== 'HEAD') h['x-grimoire'] = '1';
    let body;
    if (o.form !== undefined) body = o.form; // FormData : fetch pose le type multipart et sa frontière
    else if (o.raw !== undefined) { body = o.raw; h['content-type'] = o.type || 'application/octet-stream'; }
    else if (o.body !== undefined) { body = JSON.stringify(o.body); h['content-type'] = 'application/json'; }
    if (cookie) h.cookie = cookie;
    for (const [k, v] of Object.entries(o.headers || {})) { if (v === null) delete h[k]; else h[k] = v; }
    const t0 = performance.now();
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), o.timeout || 30_000);
    try {
      const res = await fetch(url.startsWith('http') ? url : base + url, { method, headers: h, body, redirect: 'manual', signal: ac.signal });
      // flux temps réel (SSE) : le statut et les en-têtes suffisent, le flux est coupé
      if (o.flux && res.status === 200) { ac.abort(); return { status: res.status, body: null, text: '', buf: Buffer.alloc(0), headers: res.headers, ms: performance.now() - t0 }; }
      const buf = Buffer.from(await res.arrayBuffer());
      const text = buf.toString('utf8');
      let json = null;
      if ((res.headers.get('content-type') || '').includes('json')) { try { json = text ? JSON.parse(text) : null; } catch { /* */ } }
      return { status: res.status, body: json, text, buf, headers: res.headers, ms: performance.now() - t0 };
    } catch (e) {
      return { status: 0, body: null, text: String(e?.cause?.message || e?.message || e), buf: Buffer.alloc(0), headers: new Headers(), ms: performance.now() - t0, erreur: e };
    } finally { clearTimeout(timer); }
  }
  return {
    base, lang,
    get cookie() { return cookie; },
    req,
    get: (u, o) => req('GET', u, o),
    post: (u, body = {}, o = {}) => req('POST', u, { ...o, body }),
    patch: (u, body = {}, o = {}) => req('PATCH', u, { ...o, body }),
    put: (u, body = {}, o = {}) => req('PUT', u, { ...o, body }),
    del: (u, o) => req('DELETE', u, o),
    /** Copie du client avec un autre cookie (session jetable). */
    avec: (c) => client(base, { cookie: c, lang }),
  };
}

/** Code d'erreur stable d'une réponse (`{ error: { code } }`), ou ''. */
export const codeOf = (r) => (r?.body && typeof r.body === 'object' && r.body.error && typeof r.body.error.code === 'string' ? r.body.error.code : '');

/**
 * Flux SSE lu en continu : rend `{ events, fermer() }` ; `events` reçoit `{ event, data }` (data analysée en JSON si possible).
 * @param {string} url adresse complète
 * @param {Record<string,string>} headers
 */
export async function ecouterSse(url, headers = {}) {
  const ac = new AbortController();
  const events = [];
  let brut = '';
  const res = await fetch(url, { headers: { accept: 'text/event-stream', ...headers }, signal: ac.signal }).catch((e) => ({ status: 0, erreur: e }));
  if (!res || res.status !== 200 || !res.body) return { status: res?.status || 0, events, brut: () => brut, fermer: () => ac.abort() };
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        const s = dec.decode(value, { stream: true });
        brut += s; buf += s;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const bloc = buf.slice(0, i); buf = buf.slice(i + 2);
          let event = 'message'; const data = [];
          for (const l of bloc.split('\n')) { if (l.startsWith('event:')) event = l.slice(6).trim(); else if (l.startsWith('data:')) data.push(l.slice(5).trimStart()); }
          if (!data.length) continue;
          let d = data.join('\n'); try { d = JSON.parse(d); } catch { /* texte */ }
          events.push({ event, data: d });
        }
      }
    } catch { /* coupé */ }
  })();
  return { status: res.status, events, brut: () => brut, fermer: () => ac.abort() };
}

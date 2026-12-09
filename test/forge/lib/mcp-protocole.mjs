// Forge, couche QA6 : conformité au protocole MCP par HTTP réel (JSON-RPC brut, sans le SDK côté client) :
// initialisation et versions annoncées, listes (outils, modèles) et pagination, appels, erreurs JSON-RPC, en-têtes de
// session et de version, méthodes HTTP, langue des listes. Chaque vérification est indépendante (une erreur n'arrête
// pas les suivantes).
import assert from 'node:assert/strict';
import { SUPPORTED_PROTOCOL_VERSIONS, LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';
import { moduleOfTool } from '../../../shared/modules.js';
import { rpc } from './mcp-serveur.mjs';
import { frenchLeaks } from '../../server/mcp-helpers.js';

/** Petit collecteur de vérifications : nom → succès ou problème. */
export function verifications(prefixe) {
  const problemes = [];
  let n = 0, ok = 0;
  return {
    async verif(nom, fn) {
      n++;
      try { await fn(); ok++; } catch (e) { problemes.push({ message: `${prefixe} — ${nom} : ${String(e?.message || e).split('\n').slice(0, 6).join(' ')}`, ou: prefixe }); }
    },
    get problemes() { return problemes; },
    get chiffres() { return { verifications: n, reussies: ok }; },
  };
}

const INIT = (v = LATEST_PROTOCOL_VERSION) => ({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: v, capabilities: {}, clientInfo: { name: 'forge-qa6', version: '1.0.0' } } });
const req = (method, params, id = 2) => ({ jsonrpc: '2.0', id, method, ...(params ? { params } : {}) });

/**
 * @param {{ base: string, fr: any, en: any, journal?: (t: string) => void }} o fr/en : mondes (mcp-monde.mjs)
 */
export async function verifierProtocole({ base, fr, en }) {
  const V = verifications('protocole MCP');
  const tok = fr.m.mj.tokens.access_token; // MJ français : toutes ses campagnes ont leurs modules allumés sauf « eteinte »
  const tokEn = en.m.mj.tokens.access_token;
  const outils = [];
  const modeles = []; // noms des modèles (prompts) qui ont tous répondu

  await V.verif('initialisation : chaque version prise en charge est renvoyée telle quelle, une version inconnue reçoit la plus récente', async () => {
    for (const v of SUPPORTED_PROTOCOL_VERSIONS) {
      const r = await rpc(base, tok, INIT(v));
      assert.equal(r.status, 200, `${v} : ${r.text}`);
      assert.equal(r.json?.result?.protocolVersion, v, `${v} : ${r.text.slice(0, 200)}`);
    }
    const r = await rpc(base, tok, INIT('1999-01-01'));
    assert.equal(r.status, 200, r.text);
    assert.ok(SUPPORTED_PROTOCOL_VERSIONS.includes(r.json?.result?.protocolVersion), r.text);
  });

  await V.verif('initialisation : identité du serveur, capacités (outils, modèles), consignes, réponse JSON sans session', async () => {
    const r = await rpc(base, tok, INIT());
    const res = r.json?.result;
    assert.equal(res?.serverInfo?.name, 'grimoire-de-la-guilde');
    assert.ok(res.serverInfo.version, 'version du serveur');
    assert.ok(res.capabilities?.tools, 'capacité tools');
    assert.ok(res.capabilities?.prompts, 'capacité prompts');
    assert.match(String(res.instructions || ''), /<member_content>/, 'les consignes disent que le texte des membres est une donnée');
    assert.match(r.headers.get('content-type') || '', /application\/json/);
    assert.equal(r.headers.get('mcp-session-id'), null, 'serveur sans état : pas d’identifiant de session');
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });

  await V.verif('notification (sans id) : 202 sans corps', async () => {
    const r = await rpc(base, tok, { jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(r.status, 202, r.text);
    assert.equal(r.text, '');
  });

  await V.verif('ping', async () => {
    const r = await rpc(base, tok, req('ping'));
    assert.deepEqual(r.json?.result, {}, r.text);
  });

  await V.verif('tools/list : nom, titre, description, schéma objet, annotations booléennes ; pagination suivie jusqu’au bout', async () => {
    let cursor; let pages = 0;
    do {
      const r = await rpc(base, tok, req('tools/list', cursor ? { cursor } : {}));
      assert.equal(r.status, 200, r.text);
      const res = r.json?.result;
      assert.ok(Array.isArray(res?.tools), r.text.slice(0, 200));
      outils.push(...res.tools);
      cursor = res.nextCursor; pages++;
      assert.ok(pages < 20, 'pagination sans fin');
    } while (cursor);
    const noms = outils.map((t) => t.name);
    assert.equal(new Set(noms).size, noms.length, 'noms en double');
    for (const t of outils) {
      assert.match(t.name, /^[a-z][a-z0-9_]{1,63}$/, `nom ${t.name}`);
      assert.ok(t.title && t.annotations?.title === t.title, `${t.name} : titre`);
      assert.ok(typeof t.description === 'string' && t.description.length > 20, `${t.name} : description`);
      assert.equal(t.inputSchema?.type, 'object', `${t.name} : schéma`);
      for (const k of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) assert.equal(typeof t.annotations[k], 'boolean', `${t.name}.${k}`);
      assert.equal(t.annotations.openWorldHint, false, `${t.name} : monde fermé`);
      for (const [p, s] of Object.entries(t.inputSchema.properties || {})) assert.ok(s.type || s.anyOf || s.enum, `${t.name}.${p} : type`);
    }
  });

  await V.verif('prompts/list et prompts/get : chaque modèle répond avec ses arguments ; modèle inconnu → -32602', async () => {
    const r = await rpc(base, tok, req('prompts/list', {}));
    const prompts = r.json?.result?.prompts || [];
    assert.ok(prompts.length >= 5, r.text.slice(0, 200));
    for (const p of prompts) {
      const args = Object.fromEntries((p.arguments || []).filter((a) => a.required).map((a) => [a.name, 'x']));
      const g = await rpc(base, tok, req('prompts/get', { name: p.name, arguments: args }));
      assert.ok(g.json?.result?.messages?.[0]?.content?.text?.length > 20, `${p.name} : ${g.text.slice(0, 200)}`);
    }
    const u = await rpc(base, tok, req('prompts/get', { name: 'inconnu', arguments: {} }));
    assert.equal(u.json?.error?.code, -32602, u.text);
    modeles.push(...prompts.map((p) => p.name));
  });

  await V.verif('erreurs JSON-RPC : méthode inconnue -32601, requête mal formée -32600, JSON illisible -32700 (400)', async () => {
    const m = await rpc(base, tok, req('outils/liste'));
    assert.equal(m.json?.error?.code, -32601, m.text);
    const bad = await rpc(base, tok, { id: 3, method: 'tools/list' });
    assert.ok([-32600, -32700].includes(bad.json?.error?.code) && bad.status >= 400, `${bad.status} ${bad.text}`);
    const p = await rpc(base, tok, '{"jsonrpc": "2.0", "id": 4, "method": ');
    assert.equal(p.status, 400, p.text);
    assert.equal(p.json?.error?.code, -32700, p.text);
  });

  await V.verif('tools/call : outil inconnu et paramètres invalides refusés (-32602 ou résultat en erreur), jamais d’erreur interne', async () => {
    const u = await rpc(base, tok, req('tools/call', { name: 'outil_inconnu', arguments: {} }));
    assert.ok(u.json?.error?.code === -32602 || u.json?.result?.isError === true, u.text);
    const bad = await rpc(base, tok, req('tools/call', { name: 'get_entry', arguments: { id: 42 } }));
    assert.ok(bad.json?.error?.code === -32602 || bad.json?.result?.isError === true, bad.text);
    assert.ok(!/internal/i.test(bad.text), bad.text);
    const miss = await rpc(base, tok, req('tools/call', { name: 'create_entry', arguments: {} }));
    assert.ok(miss.json?.error?.code === -32602 || miss.json?.result?.isError === true, miss.text);
  });

  await V.verif('ressources : resources/list répond si et seulement si la capacité « resources » est annoncée (sinon -32601)', async () => {
    const annonce = !!(await rpc(base, tok, INIT())).json?.result?.capabilities?.resources;
    const r = await rpc(base, tok, req('resources/list', {}));
    if (annonce) assert.ok(Array.isArray(r.json?.result?.resources), r.text.slice(0, 200));
    else assert.equal(r.json?.error?.code, -32601, r.text);
  });

  await V.verif('HTTP : GET /mcp = flux text/event-stream (406 sans cet Accept), DELETE → 405 (Allow: GET, POST) ; sans jeton → 401 + WWW-Authenticate resource_metadata ; corps trop gros → 413', async () => {
    // 3.1 (lot 7, IA3) : GET ouvre le flux des avis d'abonnement aux ressources (lu jusqu'aux en-têtes, puis coupé)
    const fin = new AbortController();
    const g = await fetch(`${base}/mcp`, { headers: { authorization: `Bearer ${tok}`, accept: 'text/event-stream' }, signal: fin.signal });
    assert.equal(g.status, 200);
    assert.match(g.headers.get('content-type') || '', /^text\/event-stream/);
    assert.equal(g.headers.get('mcp-session-id'), null);
    fin.abort();
    const g2 = await rpc(base, tok, null, { method: 'GET', headers: { accept: 'application/json' } });
    assert.equal(g2.status, 406, g2.text);
    const d = await rpc(base, tok, null, { method: 'DELETE' });
    assert.equal(d.status, 405, d.text);
    assert.equal(d.headers.get('allow'), 'GET, POST');
    const g3 = await fetch(`${base}/mcp`, { headers: { accept: 'text/event-stream' } });
    assert.equal(g3.status, 401);
    const a = await rpc(base, null, req('tools/list'));
    assert.equal(a.status, 401);
    assert.match(a.headers.get('www-authenticate') || '', /^Bearer .*resource_metadata="[^"]+\/\.well-known\/oauth-protected-resource"/);
    const big = await rpc(base, tok, JSON.stringify({ ...req('tools/call', { name: 'search', arguments: { q: 'x'.repeat(1_100_000) } }) }));
    assert.equal(big.status, 413, big.text.slice(0, 200));
  });

  await V.verif('en-têtes : Accept sans application/json → 406 ; Content-Type non JSON → 415 ; version de protocole inconnue en en-tête → 400', async () => {
    const acc = await rpc(base, tok, req('tools/list'), { headers: { accept: 'text/html' } });
    assert.equal(acc.status, 406, acc.text);
    const ct = await rpc(base, tok, req('tools/list'), { headers: { 'content-type': 'text/plain' } });
    assert.ok([400, 415].includes(ct.status), `${ct.status} ${ct.text}`);
    const pv = await rpc(base, tok, req('tools/list'), { headers: { 'mcp-protocol-version': '1999-01-01' } });
    assert.equal(pv.status, 400, pv.text);
    const ok = await rpc(base, tok, req('tools/list'), { headers: { 'mcp-protocol-version': LATEST_PROTOCOL_VERSION, 'mcp-session-id': 'quelconque' } });
    assert.equal(ok.status, 200, `serveur sans état : un identifiant de session envoyé est ignoré (${ok.status} ${ok.text.slice(0, 120)})`);
  });

  await V.verif('langue : titres et descriptions des outils et des modèles, consignes, en anglais sans un mot de français ; en français, titres français', async () => {
    const r = await rpc(base, tokEn, req('tools/list', {}));
    const ins = (await rpc(base, tokEn, INIT())).json?.result?.instructions || '';
    const enFuites = [];
    for (const t of r.json.result.tools) {
      const props = Object.values(t.inputSchema.properties || {}).map((p) => p.description || '').join(' ');
      for (const f of frenchLeaks(`${t.title} ${t.description} ${props}`, ['Grimoire de la Guilde', 'entry:<id>'])) enFuites.push(`${t.name} : ${f}`);
    }
    for (const f of frenchLeaks(ins, ['Grimoire de la Guilde'])) enFuites.push(`consignes : ${f}`);
    const pr = (await rpc(base, tokEn, req('prompts/list', {}))).json.result.prompts;
    for (const p of pr) for (const f of frenchLeaks(`${p.title || ''} ${p.description || ''} ${(p.arguments || []).map((a) => a.description || '').join(' ')}`)) enFuites.push(`modèle ${p.name} : ${f}`);
    assert.deepEqual(enFuites, []);
    const frTools = (await rpc(base, tok, req('tools/list', {}))).json.result.tools;
    assert.equal(frTools.find((t) => t.name === 'whoami')?.title, 'Qui suis-je ?');
    const enTitles = new Map(r.json.result.tools.map((t) => [t.name, t.title]));
    const pareils = frTools.filter((t) => enTitles.get(t.name) === t.title).map((t) => t.name);
    assert.ok(pareils.length <= 3, `titres identiques en français et en anglais : ${pareils.join(', ')}`);
  });

  await V.verif('modèles en anglais : texte sans un mot de français', async () => {
    const pr = (await rpc(base, tokEn, req('prompts/list', {}))).json.result.prompts;
    const fuites = [];
    for (const p of pr) {
      const args = Object.fromEntries((p.arguments || []).filter((a) => a.required).map((a) => [a.name, 'x']));
      const g = await rpc(base, tokEn, req('prompts/get', { name: p.name, arguments: args }));
      for (const f of frenchLeaks(g.json?.result?.messages?.map((m) => m.content?.text).join('\n') || '', ['Grimoire de la Guilde'])) fuites.push(`${p.name} : ${f}`);
    }
    assert.deepEqual(fuites, []);
  });

  await V.verif('modules éteints dans toutes les campagnes du compte : leurs outils ne sont pas offerts', async () => {
    const r = await rpc(base, fr.solo.m.tokens.access_token, req('tools/list', {}));
    const noms = new Set(r.json.result.tools.map((t) => t.name));
    const attendus = outils.map((t) => t.name).filter((n) => moduleOfTool(n));
    assert.ok(attendus.length >= 3, 'outils rattachés à un module');
    for (const n of attendus) assert.ok(!noms.has(n), `${n} offert alors que son module est éteint`);
    for (const n of outils.map((t) => t.name).filter((x) => !moduleOfTool(x))) assert.ok(noms.has(n), `${n} manque`);
  });

  // un modèle n'est « couvert » que si la liste, l'appel et la version anglaise sont passés
  const modelesOk = V.problemes.some((p) => /modèles?|prompts/.test(p.message)) ? [] : modeles;
  return { problemes: V.problemes, chiffres: { ...V.chiffres, outils: outils.length, modeles: modeles.length }, outils, couvre: modelesOk.map((n) => `prompt:${n}`) };
}

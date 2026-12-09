// Revue serveur (2.10) : docs/API.md décrit chaque route déclarée par server/routes/*.js (3.1 : et par server/api-v1/routes.js),
// et aucune route qui n'existe plus.
// Généralise les tests de documentation des suivants et du cycle de vie (qui gardent leurs vérifications des guides).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadConfig } from '../../server/config.js';
import { createContext } from '../../server/app.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

/** Routes déclarées : chaque module de server/routes reçoit un routeur qui note (méthode, chemin, fichier). */
async function declaredRoutes() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-apidoc-'));
  // SMTP_URL : les routes des courriels ne sont montées qu'avec un serveur de courriel (rien n'est envoyé ici)
  const ctx = createContext(loadConfig({ DATA_DIR: dir, PORT: '0', LOG_LEVEL: 'silent', BASE_URL: 'http://127.0.0.1:0', SMTP_URL: 'smtp://u:p@127.0.0.1:1' }));
  const routes = [];
  let file = '';
  const rec = (method) => (p) => { for (const one of [p].flat()) routes.push({ method, path: String(one), file }); };
  const router = Object.fromEntries(METHODS.map((m) => [m.toLowerCase(), rec(m)]));
  router.all = rec('ALL');
  router.use = () => {};
  try {
    const routesDir = path.join(ROOT, 'server', 'routes');
    for (const f of fs.readdirSync(routesDir).filter((x) => x.endsWith('.js')).sort()) {
      file = f;
      (await import(pathToFileURL(path.join(routesDir, f)).href)).default(router, ctx);
    }
  } finally { ctx.hub?.closeAll?.(); ctx.db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  // 3.1 (lot 7, BK6) : /api/v1, monté à part (server/api-v1), décrit lui aussi dans API.md (partie générée)
  const { ROUTES } = await import(pathToFileURL(path.join(ROOT, 'server', 'api-v1', 'routes.js')).href);
  routes.push({ method: 'GET', path: '/v1/openapi.json', file: '../api-v1/index.js' });
  for (const r of ROUTES) routes.push({ method: r.methode, path: `/v1${r.chemin}`, file: '../api-v1/routes.js' });
  return routes;
}

/** Cellules d'une ligne de tableau Markdown (un « | » entre accents graves ou échappé « \| » ne coupe pas). */
export function cellsOf(line) {
  if (!line.startsWith('|')) return null;
  const out = []; let cur = ''; let code = false;
  for (let i = 1; i < line.length; i++) {
    const c = line[i];
    if (c === '\\' && line[i + 1] === '|') { cur += '|'; i++; continue; }
    if (c === '`') code = !code;
    if (c === '|' && !code) { out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  return out;
}

/**
 * Chemins d'un morceau de texte, dans l'ordre : `{ path, method? }` (méthode écrite juste avant : « ; DELETE `…/purge` »).
 * Écritures comprises : plusieurs chemins dans une cellule (« `/a`, `/b` », « `/a` · `/b` »), chemin sœur relatif au précédent
 * (« `/admin/users/:uid/disable` · `/enable` », « `…/archive` · `…/unarchive` »), segment facultatif (« `/invites[/:ref]` »),
 * requête (« ?limit= ») et fin de chemin (« `…/entries/:id/board` » : le début est celui des routes voisines).
 */
export function pathsOf(text, roots) {
  const out = [];
  let prev = null;
  const resolve = (p) => {
    p = p.replace(/\[\?[^\]]*\]/g, '').replace(/\?.*$/, '').replace(/[.;,:)]+$/, '');
    if (!p || p === '/' || p === '…/') return null;
    if (p.startsWith('…/') && prev) {
      const s = p.slice(2).split('/');
      const segs = prev.split('/');
      const at = segs.lastIndexOf(s[0]);
      return (at > 0 ? segs.slice(0, at) : segs.slice(0, -s.length)).join('/') + '/' + s.join('/');
    }
    if (p.startsWith('/') && prev && !roots.has(p.split('/')[1])) {
      const s = p.slice(1).split('/');
      const segs = prev.split('/');
      const at = segs.lastIndexOf(s[0]);
      return (at > 0 ? segs.slice(0, at) : segs.slice(0, -1)).join('/') + p;
    }
    return p;
  };
  for (const m of text.matchAll(/(?:\b(GET|POST|PUT|PATCH|DELETE)\s+)?`([^`]+)`/g)) {
    for (const raw of m[2].split(/\s*(?:,|·|\s)\s*/)) {
      if (!raw.startsWith('/') && !raw.startsWith('…/')) continue;
      const opt = /\[(\/[^\]]+)\]/.exec(raw);
      const variants = opt ? [raw.replace(opt[0], ''), raw.replace(opt[0], opt[1])] : [raw];
      let last = null;
      for (const v of variants) {
        const p = resolve(v);
        if (p) { out.push({ path: p, method: m[1] || null }); last = p; }
      }
      if (last) prev = opt ? resolve(variants[0]) : last;
    }
  }
  return out;
}

/** Une route Express correspond-elle à un chemin écrit dans la documentation ? Rend la précision (segments littéraux égaux), -1 sinon. */
export function matchScore(route, doc) {
  const rs = route.split('/');
  let ds = doc.split('/');
  let off = 0;
  // « …/x » : fin du chemin, avec au moins un segment avant
  if (ds[0] === '…') { ds = ds.slice(1); off = rs.length - ds.length; if (off < 2) return -1; } else if (ds.length !== rs.length) return -1;
  let score = 0;
  for (let i = 0; i < ds.length; i++) {
    const r = rs[off + i]; const d = ds[i];
    if (r === d) { score += r.startsWith(':') ? 0 : 2; continue; }
    if (r.startsWith(':')) { score += d.startsWith(':') ? 0 : 1; continue; } // « /me/secrets/anthropic » décrit « /me/secrets/:kind »
    return -1;
  }
  return score;
}

/** Ce que la documentation décrit : `[{ path, methods, line, row }]` (lignes de tableaux « Méthode | Route » et mentions « POST `…` » dans le texte). */
export function documentedPaths(md, roots) {
  const text = md.replace(/^```[\s\S]*?^```/gm, '');
  const split = (t) => t.replace(/`(GET|POST|PUT|PATCH|DELETE) ([/…][^`]+)`/g, '$1 `$2`'); // « `POST …/x` » comme « POST `…/x` »
  const out = [];
  text.split('\n').forEach((line, i) => {
    const cells = cellsOf(line);
    const rowMethods = cells && /^[A-Z]+(?:\s*[/·,]\s*[A-Z]+)*$/.test(cells[0]) ? cells[0].split(/[^A-Z]+/).filter((m) => METHODS.includes(m)) : null;
    if (rowMethods?.length) {
      for (const p of pathsOf(cells[1] || '', roots)) out.push({ path: p.path, methods: p.method ? [p.method] : rowMethods, line: i + 1, row: true });
      // mentions dans la description : « ; DELETE `…/purge` »
      for (const p of pathsOf(split(cells.slice(2).join(' | ')), roots)) if (p.method) out.push({ path: p.path, methods: [p.method], line: i + 1, row: false });
      return;
    }
    for (const p of pathsOf(split(line), roots)) if (p.method) out.push({ path: p.path, methods: [p.method], line: i + 1, row: false });
  });
  return out;
}

let routes, md, roots, docs;
before(async () => {
  routes = await declaredRoutes();
  md = fs.readFileSync(path.join(ROOT, 'docs', 'API.md'), 'utf8');
  roots = new Set(routes.map((r) => r.path.split('/')[1]));
  docs = documentedPaths(md, roots);
});
after(() => {});

test('outils du test : cellules, chemins sœurs, segment facultatif, fin de chemin', () => {
  const r = new Set(['campaigns', 'admin', 'me', 'srd']);
  assert.deepEqual(cellsOf('| GET | `/x?f=json|md` | a \\| b |'), ['GET', '`/x?f=json|md`', 'a | b']);
  assert.deepEqual(pathsOf('`/admin/users/:uid/disable` · `/enable`', r).map((p) => p.path), ['/admin/users/:uid/disable', '/admin/users/:uid/enable']);
  assert.deepEqual(pathsOf('`/campaigns/:cid/lifecycle/archive` · `…/unarchive`', r).map((p) => p.path), ['/campaigns/:cid/lifecycle/archive', '/campaigns/:cid/lifecycle/unarchive']);
  assert.deepEqual(pathsOf('`/campaigns/:cid/import/hq/preview` · `/import/hq` (alias : `/import/old/preview` · `/import/old`)', r).map((p) => p.path),
    ['/campaigns/:cid/import/hq/preview', '/campaigns/:cid/import/hq', '/campaigns/:cid/import/old/preview', '/campaigns/:cid/import/old']);
  assert.deepEqual(pathsOf('`/campaigns/:cid/invites[/:ref]`', r).map((p) => p.path), ['/campaigns/:cid/invites', '/campaigns/:cid/invites/:ref']);
  assert.deepEqual(pathsOf('`…/entries/:id/restore` ; DELETE `…/entries/:id/purge`', r), [{ path: '…/entries/:id/restore', method: null }, { path: '…/entries/:id/purge', method: 'DELETE' }]);
  assert.deepEqual(pathsOf('`/campaigns/:cid/ai[?stream=1]` `/srd/search?q=&kind=` · `/srd/:kind/:id?ruleset=`', r).map((p) => p.path), ['/campaigns/:cid/ai', '/srd/search', '/srd/:kind/:id']);
  assert.equal(matchScore('/me/secrets/:kind', '/me/secrets/anthropic'), 7);
  assert.equal(matchScore('/campaigns/:cid/entries/:id/board', '…/entries/:id/board'), 4);
  assert.equal(matchScore('/campaigns/:cid/entries', '…/entries'), 2);
  assert.equal(matchScore('/entries', '…/entries'), -1);
  assert.ok(matchScore('/campaigns/:cid/scenes/:id', '/campaigns/:cid/scenes/current') < matchScore('/campaigns/:cid/scenes/current', '/campaigns/:cid/scenes/current'));
});

test('API.md décrit chaque route du serveur (méthode et chemin)', () => {
  assert.ok(routes.length >= 300, `${routes.length} routes`);
  const seen = new Set();
  for (const d of docs) {
    // le chemin écrit désigne la route la plus précise (« /scenes/current » n'est pas « /scenes/:id »)
    const cands = routes.map((r) => ({ r, s: matchScore(r.path, d.path) })).filter((x) => x.s >= 0);
    const best = Math.max(...cands.map((x) => x.s));
    for (const { r, s } of cands) if (s === best && d.methods.includes(r.method)) seen.add(`${r.method} ${r.path}`);
  }
  const missing = routes.filter((r) => r.method !== 'ALL' && !seen.has(`${r.method} ${r.path}`)).map((r) => `${r.method} ${r.path} (server/routes/${r.file})`);
  assert.deepEqual(missing, [], `routes absentes de docs/API.md :\n${missing.join('\n')}`);
});

test('API.md ne décrit aucune route qui n’existe plus', () => {
  const stale = docs.filter((d) => d.row && !routes.some((r) => matchScore(r.path, d.path) >= 0 || matchScore(d.path, r.path) >= 0))
    .map((d) => `ligne ${d.line} : ${d.methods.join('/')} ${d.path}`);
  assert.deepEqual(stale, [], `chemins de docs/API.md sans route :\n${stale.join('\n')}`);
  // une ligne de tableau dont aucune méthode n'existe pour ce chemin
  const wrong = [];
  for (const d of docs.filter((x) => x.row)) {
    const ms = new Set(routes.filter((r) => matchScore(r.path, d.path) >= 0).map((r) => r.method));
    if (ms.size && !d.methods.some((m) => ms.has(m))) wrong.push(`ligne ${d.line} : ${d.methods.join('/')} ${d.path} (le serveur : ${[...ms].join('/')})`);
  }
  assert.deepEqual(wrong, [], `méthodes de docs/API.md qui n'existent pas :\n${wrong.join('\n')}`);
});

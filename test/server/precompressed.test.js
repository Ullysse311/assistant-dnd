// Client assemblé servi précompressé (2.7, chantier T2) : variantes Brotli/gzip selon Accept-Encoding, morceaux à empreinte
// gardés un an (immutable), le reste revalidé, variantes jamais servies telles quelles, page d'accueil dist/index.html.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { accepts, pickEncoding, variantOf, IMMUTABLE } from '../../server/lib/precompressed.js';
import { startServer } from './helpers.js';

// fetch() décompresse tout seul : requête brute pour lire l'en-tête et le corps tels qu'envoyés.
function raw(base, p, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(p, base);
    http.get({ host: u.hostname, port: u.port, path: u.pathname + u.search, headers }, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) }));
    }).on('error', reject);
  });
}

const APP = 'console.log("socle");'.repeat(50);
const CHUNK = 'export const carte = 1;'.repeat(50);
let srv, dist;

function write(rel, text, { compress = true, old = false } = {}) {
  const f = path.join(dist, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
  if (compress) {
    fs.writeFileSync(`${f}.br`, zlib.brotliCompressSync(text));
    fs.writeFileSync(`${f}.gz`, zlib.gzipSync(text));
  }
  if (old) {
    // variante plus ancienne que le fichier (assemblage rapide après un assemblage complet) : jamais servie
    const t = new Date(Date.now() - 3600e3);
    for (const ext of ['.br', '.gz']) fs.utimesSync(`${f}${ext}`, t, t);
  }
  return f;
}

before(async () => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-dist-'));
  write('app.js', APP);
  write('app.css', 'body{color:red}'.repeat(30), { compress: false });
  write('chunks/carte-ABCD1234.js', CHUNK);
  write('chunks/vieux-EFGH5678.js', CHUNK, { old: true });
  write('index.html', '<!DOCTYPE html><title>assemblé</title><link rel="modulepreload" href="dist/chunks/socle-X.js">');
  write('i18n-fr.json', JSON.stringify({ 'app.name': 'Grimoire de la Guilde' }));
  write('i18n-en.json', JSON.stringify({ 'app.name': 'Guild Grimoire' }));
  srv = await startServer({ WEB_DIST: dist });
});
after(async () => { await srv.close(); fs.rmSync(dist, { recursive: true, force: true }); });

test('accepts / pickEncoding : Accept-Encoding avec poids, q=0 refuse, « * » pour le reste', () => {
  assert.equal(pickEncoding('gzip, deflate, br, zstd'), 'br');
  assert.equal(pickEncoding('gzip, deflate'), 'gzip');
  assert.equal(pickEncoding('br;q=0, gzip;q=0.5'), 'gzip');
  assert.equal(pickEncoding('identity'), null);
  assert.equal(pickEncoding(''), null);
  assert.equal(pickEncoding(undefined), null);
  assert.equal(pickEncoding('*'), 'br');
  assert.equal(pickEncoding('*;q=0'), null);
  assert.equal(accepts('BR', 'br'), true, 'casse indifférente');
  assert.equal(accepts('gzip;q=0, *', 'gzip'), false, 'refus explicite plus fort que *');
});

test('variantOf : variante au moins aussi récente que le fichier, sinon le fichier lui-même', () => {
  const app = path.join(dist, 'app.js');
  assert.deepEqual(variantOf(app, 'br, gzip'), { file: `${app}.br`, encoding: 'br' });
  assert.deepEqual(variantOf(app, 'gzip'), { file: `${app}.gz`, encoding: 'gzip' });
  assert.deepEqual(variantOf(app, ''), { file: app, encoding: null });
  const css = path.join(dist, 'app.css');
  assert.deepEqual(variantOf(css, 'br, gzip'), { file: css, encoding: null }, 'pas de variante (assemblage --dev)');
  const vieux = path.join(dist, 'chunks/vieux-EFGH5678.js');
  assert.deepEqual(variantOf(vieux, 'br, gzip'), { file: vieux, encoding: null }, 'variante périmée ignorée');
  const absent = path.join(dist, 'absent.js');
  assert.deepEqual(variantOf(absent, 'br'), { file: absent, encoding: null });
});

test('/dist/app.js : Brotli ou gzip selon le navigateur, sinon brut ; toujours revalidé (no-cache, ETag)', async () => {
  const br = await raw(srv.base, '/dist/app.js', { 'accept-encoding': 'gzip, deflate, br' });
  assert.equal(br.status, 200);
  assert.equal(br.headers['content-encoding'], 'br');
  assert.match(br.headers['content-type'], /javascript/);
  assert.equal(br.headers['cache-control'], 'no-cache');
  assert.match(br.headers.vary || '', /Accept-Encoding/i);
  assert.ok(br.headers.etag);
  assert.equal(zlib.brotliDecompressSync(br.body).toString(), APP);

  const gz = await raw(srv.base, '/dist/app.js', { 'accept-encoding': 'gzip' });
  assert.equal(gz.headers['content-encoding'], 'gzip');
  assert.equal(zlib.gunzipSync(gz.body).toString(), APP);

  const plain = await raw(srv.base, '/dist/app.js', {});
  assert.equal(plain.headers['content-encoding'], undefined);
  assert.equal(plain.body.toString(), APP);

  // revalidation : même ETag → 304 sans corps
  const again = await raw(srv.base, '/dist/app.js', { 'accept-encoding': 'br', 'if-none-match': br.headers.etag });
  assert.equal(again.status, 304);
  assert.equal(again.body.length, 0);
});

test('/dist/chunks : gardés un an sans revalidation (immutable) ; variante périmée jamais servie', async () => {
  const r = await raw(srv.base, '/dist/chunks/carte-ABCD1234.js', { 'accept-encoding': 'br' });
  assert.equal(r.status, 200);
  assert.equal(r.headers['cache-control'], IMMUTABLE);
  assert.equal(r.headers['content-encoding'], 'br');
  const vieux = await raw(srv.base, '/dist/chunks/vieux-EFGH5678.js', { 'accept-encoding': 'br, gzip' });
  assert.equal(vieux.status, 200);
  assert.equal(vieux.headers['content-encoding'], undefined);
  assert.equal(vieux.body.toString(), CHUNK);
  const css = await raw(srv.base, '/dist/app.css', { 'accept-encoding': 'br' });
  assert.equal(css.headers['content-encoding'], undefined, 'pas de variante : fichier brut (Caddy compresse)');
  assert.match(css.headers['content-type'], /css/);
});

test('variantes et fichiers cachés jamais servis tels quels ; rien hors du dossier ; seulement GET/HEAD', async () => {
  for (const p of ['/dist/app.js.br', '/dist/app.js.gz', '/dist/chunks/carte-ABCD1234.js.br', '/dist/absent.js',
    '/dist/..%2Fpackage.json', '/dist/%2e%2e/%2e%2e/package.json', '/dist/.cache']) {
    assert.equal((await raw(srv.base, p, { 'accept-encoding': 'br' })).status, 404, p);
  }
  const head = await fetch(`${srv.base}/dist/app.js`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  const post = await fetch(`${srv.base}/dist/app.js`, { method: 'POST' });
  assert.notEqual(post.status, 200);
});

test('page d’accueil : dist/index.html (préchargement) précompressé et revalidé ; repli sur web/index.html', async () => {
  for (const p of ['/', '/index.html']) {
    const r = await raw(srv.base, p, { 'accept-encoding': 'br' });
    assert.equal(r.status, 200, p);
    assert.equal(r.headers['content-encoding'], 'br');
    assert.equal(r.headers['cache-control'], 'no-cache');
    assert.match(r.headers['content-type'], /html/);
    assert.match(zlib.brotliDecompressSync(r.body).toString(), /modulepreload/);
  }
  const lang = await raw(srv.base, '/lang/fr.json', { 'accept-encoding': 'gzip' });
  assert.equal(lang.headers['content-encoding'], 'gzip');
  assert.equal(JSON.parse(zlib.gunzipSync(lang.body))['app.name'], 'Grimoire de la Guilde');

  // client assemblé sans index.html (ancien assemblage) : la page source web/index.html
  for (const ext of ['', '.br', '.gz']) fs.rmSync(path.join(dist, `index.html${ext}`));
  const r = await fetch(`${srv.base}/`);
  assert.equal(r.status, 200);
  assert.match(await r.text(), /dist\/app\.js/);
});

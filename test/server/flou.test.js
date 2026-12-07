// Images floues puis nettes (3.0, VP11) : empreinte reçue à l'envoi, gardée à côté du fichier, image de remplacement
// servie avec les droits du fichier, effacée avec lui
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServer, party } from './helpers.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });
const B = () => `/api/campaigns/${P.cid}`;
async function upload(client, buf, fields = {}, name = 'portrait.png') {
  const fd = new FormData();
  fd.append('file', new Blob([buf]), name);
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  const r = await fetch(`${srv.base}${B()}/assets`, { method: 'POST', body: fd, headers: { cookie: client.cookie, 'x-grimoire': '1' } });
  return { status: r.status, body: await r.json() };
}
const flou = (c, a, h = {}) => fetch(`${srv.base}${a.url}/flou`, { headers: { cookie: c.cookie, ...h } });
const sidecar = (a) => path.join(srv.ctx.config.uploadsDir, `${a.id}.flou`);

test('flou : empreinte gardée à l’envoi, SVG servi aux lecteurs du fichier seulement, cache et ETag', async () => {
  const { julien, remy, gm } = P;
  const priv = (await upload(julien, PNG, { flou: '21ff00000000ff' })).body;
  assert.equal(fs.readFileSync(sidecar(priv), 'utf8'), '21ff00000000ff');
  const r = await flou(julien, priv);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /^image\/svg\+xml/);
  assert.match(r.headers.get('cache-control'), /private/);
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
  const svg = await r.text();
  assert.ok(svg.includes('fill="#800080"') && svg.includes('fill="#ff0000"'), svg);
  const etag = r.headers.get('etag');
  assert.equal((await flou(julien, priv, { 'if-none-match': etag })).status, 304);
  // fichier privé : ni un autre joueur ni le MJ (comme le fichier lui-même)
  assert.equal((await flou(remy, priv)).status, 404);
  assert.equal((await flou(gm, priv)).status, 404);
  // publié au groupe : tout membre
  const pub = (await upload(julien, PNG, { visibility: 'group', flou: '11336699' })).body;
  assert.equal((await flou(remy, pub)).status, 200);
  assert.ok((await (await flou(remy, pub)).text()).includes('#336699'));
});

test('flou : empreinte absente ou mal formée → image sans flou (SVG transparent), jamais d’erreur ; PDF sans empreinte', async () => {
  const { julien } = P;
  for (const champs of [{}, { flou: '<svg onload=alert(1)>' }, { flou: '21ff0000' }, { flou: 'A'.repeat(500) }]) {
    const a = (await upload(julien, PNG, champs));
    assert.equal(a.status, 201, JSON.stringify(champs));
    assert.ok(!fs.existsSync(sidecar(a.body)));
    const r = await flou(julien, a.body);
    assert.equal(r.status, 200);
    const t = await r.text();
    assert.ok(t.startsWith('<svg') && !/fill=|onload|script/.test(t), t);
  }
  const pdf = (await upload(julien, Buffer.from('%PDF-1.4\n%forge\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF'), { flou: '11336699' }, 'doc.pdf')).body;
  assert.equal(pdf.mime, 'application/pdf');
  assert.ok(!fs.existsSync(sidecar(pdf)), 'pas d’empreinte pour un PDF');
});

test('flou : effacée avec le fichier', async () => {
  const { julien } = P;
  const a = (await upload(julien, PNG, { flou: '11aabbcc' })).body;
  assert.ok(fs.existsSync(sidecar(a)));
  assert.equal((await julien.del(`${B()}/assets/${a.id}`)).status, 200);
  assert.ok(!fs.existsSync(sidecar(a)));
  assert.ok(!fs.existsSync(path.join(srv.ctx.config.uploadsDir, a.id)));
});

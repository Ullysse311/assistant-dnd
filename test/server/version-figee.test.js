// 4.3 (chantier forge-express) : captures de la Forge (QA9) stables d'une version à l'autre sans changement d'apparence.
// GRIMOIRE_TEST_VERSION (tests seulement, jamais en production) : la version annoncée par le serveur (aide, nouveautés,
// journal des versions jusqu'à elle) ; la date d'impression du livre de campagne suit l'horloge du serveur (horloge de
// test GRIMOIRE_TEST_HORLOGE pendant les captures), plus l'heure réelle du navigateur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, party } from './helpers.js';
import { loadConfig } from '../../server/config.js';
import { setClockStart } from '../../server/lib/ids.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const plusRecente = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };
let fige, normal, P;
before(async () => {
  fige = await startServer({ GRIMOIRE_TEST_VERSION: '4.2.0' });
  normal = await startServer();
  P = await party(fige);
});
after(async () => { setClockStart(null); await fige.close(); await normal.close(); });

test('GRIMOIRE_TEST_VERSION : lue hors production seulement, et seulement au format X.Y.Z', () => {
  assert.equal(loadConfig({ GRIMOIRE_TEST_VERSION: '4.2.0' }).testVersion, '4.2.0');
  assert.equal(loadConfig({ GRIMOIRE_TEST_VERSION: ' 4.2.0 ' }).testVersion, '4.2.0');
  assert.equal(loadConfig({ GRIMOIRE_TEST_VERSION: '4.2.0', NODE_ENV: 'production' }).testVersion, null, 'jamais en production');
  for (const v of ['', '4.2', 'v4.2.0', '4.2.0-rc1', 'abc']) assert.equal(loadConfig({ GRIMOIRE_TEST_VERSION: v }).testVersion, null, v);
  assert.equal(loadConfig({}).testVersion, null);
  assert.equal(normal.ctx.version, PKG, 'sans elle : la version de package.json');
  assert.equal(fige.ctx.version, '4.2.0');
});

test('version figée : aide, nouveautés et journal des versions s’arrêtent à elle, marquée « en service »', async () => {
  const c = P.remy;
  const h = await c.get('/api/help?lang=fr');
  assert.equal(h.status, 200);
  assert.equal(h.body.version, '4.2.0');
  assert.equal(h.body.news?.version, '4.2.0', 'les nouveautés de la version figée');
  const j = await c.get('/api/help/changelog?lang=fr&limit=3');
  assert.equal(j.status, 200);
  assert.equal(j.body.version, '4.2.0');
  assert.equal(j.body.items[0].version, '4.2.0');
  assert.equal(j.body.items[0].current, true);
  assert.ok(j.body.items.every((x) => !plusRecente(x.version, '4.2.0')), 'aucune version plus récente');
  // le serveur ordinaire : la version du code en tête (si le journal la porte déjà)
  const u = await normal.userClient('lea');
  const k = await u.get('/api/help/changelog?lang=fr&limit=1');
  assert.equal(k.body.version, PKG);
  assert.ok(!plusRecente(k.body.items[0].version, PKG));
});

test('livre de campagne : date d’impression à l’horloge du serveur (horloge de test pendant les captures)', async () => {
  setClockStart('2026-12-14T12:18:00.000Z');
  try {
    const r = await P.gm.get(`/api/campaigns/${P.cid}/book`);
    assert.equal(r.status, 200);
    assert.match(r.body.generatedAt, /^2026-12-14T12:1[89]/);
  } finally { setClockStart(null); }
  const r = await P.gm.get(`/api/campaigns/${P.cid}/book`);
  assert.ok(Math.abs(Date.parse(r.body.generatedAt) - Date.now()) < 60_000, 'heure réelle sans horloge de test');
});

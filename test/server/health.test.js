// Bilan de santé : API d'administration (GET /api/admin/health), réservée aux administrateurs, dans la langue du compte
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

test('bilan de santé : administrateur seulement, points ok/warn/error avec marche à suivre', async () => {
  assert.equal((await P.julien.get('/api/admin/health')).status, 403, 'un joueur ne voit pas le bilan');
  assert.equal((await srv.client().get('/api/admin/health')).status, 401);
  const r = await P.gm.get('/api/admin/health');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('cache-control'), /no-store/);
  const ids = r.body.checks.map((c) => c.id);
  for (const id of ['node', 'process', 'base-url', 'db', 'migrations', 'client', 'srd', 'admin', 'push', 'disk', 'backup']) assert.ok(ids.includes(id), `point ${id}`);
  for (const c of r.body.checks) {
    assert.ok(['ok', 'warn', 'error'].includes(c.level), c.id);
    assert.ok(c.text.length > 3, c.id);
    if (c.level !== 'ok') assert.ok(c.fix, `marche à suivre pour ${c.id}`);
  }
  assert.equal(r.body.checks.find((c) => c.id === 'db').level, 'ok');
  assert.equal(r.body.checks.find((c) => c.id === 'admin').level, 'ok');
  assert.match(r.body.checks.find((c) => c.id === 'process').text, /connexion/);
  assert.equal(r.body.errors, r.body.checks.filter((c) => c.level === 'error').length);
  assert.ok(r.body.summary);
});

test('bilan de santé : version anglaise native pour un compte anglophone', async () => {
  assert.equal((await P.gm.patch('/api/me', { lang: 'en' })).status, 200);
  try {
    const r = await P.gm.get('/api/admin/health');
    assert.equal(r.status, 200);
    const all = r.body.checks.map((c) => `${c.text} ${c.fix || ''}`).join(' ');
    assert.match(all, /Database|Schema up to date|Free space/);
    assert.doesNotMatch(all, /Base de données|Schéma|Place libre|sauvegarde/);
    assert.match(r.body.summary, /All good|Nothing blocking|problem/);
  } finally {
    await P.gm.patch('/api/me', { lang: 'fr' });
  }
});

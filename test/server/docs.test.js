// Guides servis par l'appli (GET /api/docs/:name) : version anglaise native pour chacun, et présents dans l'image Docker
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, party } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

test('chaque guide existe en français et en anglais natif, adresse du serveur substituée', async () => {
  for (const name of ['connecteur', 'joueur', 'deploiement', 'mj']) {
    const fr = await P.gm.get(`/api/docs/${name}?lang=fr`);
    const en = await P.gm.get(`/api/docs/${name}?lang=en`);
    assert.equal(fr.status, 200, name);
    assert.equal(en.status, 200, name);
    assert.equal(fr.body.lang, 'fr');
    assert.equal(en.body.lang, 'en', `${name} : version anglaise servie (pas de repli sur le français)`);
    assert.notEqual(en.body.markdown, fr.body.markdown);
    assert.doesNotMatch(en.body.markdown.slice(0, 600), /\b(Le|La|Les|Ton|Ta|Tes) /, `${name} : début en anglais`);
  }
  const dep = (await P.gm.get('/api/docs/deploiement?lang=en')).body.markdown;
  assert.match(dep, /^# Deployment guide/m);
  assert.doesNotMatch(dep, /Dungeons & Dragons|\bD&D\b/);
});

test('l’image Docker contient les guides et les journaux des versions (sinon /api/docs et l’aide répondraient vide en production)', () => {
  const df = fs.readFileSync(path.join(ROOT, 'deploy', 'Dockerfile'), 'utf8');
  assert.match(df, /COPY --from=build \/app\/docs \.\/docs/);
  const ignore = fs.readFileSync(path.join(ROOT, '.dockerignore'), 'utf8').split('\n').map((l) => l.trim());
  for (const f of ['docs', 'docs/', 'docs/*.md', '*.md', 'docs/CHANGELOG.md', 'docs/CHANGELOG.en.md', 'docs/CHANGELOG*']) assert.ok(!ignore.includes(f), `.dockerignore exclut ${f}`);
});

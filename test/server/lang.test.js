// Dictionnaires d'interface servis par /lang/<langue>.json (2.0.1) : hors de /dist, que les service workers des versions
// précédentes interceptaient (ils servaient l'ancien dictionnaire à la nouvelle appli juste après une mise à jour).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from './helpers.js';

let srv, dist;
before(async () => {
  dist = fs.mkdtempSync(path.join(os.tmpdir(), 'grimoire-dist-'));
  fs.writeFileSync(path.join(dist, 'i18n-fr.json'), JSON.stringify({ __build: 'abc123', 'app.name': 'Grimoire de la Guilde' }));
  fs.writeFileSync(path.join(dist, 'i18n-en.json'), JSON.stringify({ __build: 'abc123', 'app.name': 'Guild Grimoire' }));
  srv = await startServer({ WEB_DIST: dist });
});
after(async () => { await srv.close(); fs.rmSync(dist, { recursive: true, force: true }); });

test('/lang/fr.json et /lang/en.json : le dictionnaire de la version installée, toujours revalidé', async () => {
  for (const [l, name] of [['fr', 'Grimoire de la Guilde'], ['en', 'Guild Grimoire']]) {
    const r = await fetch(`${srv.base}/lang/${l}.json?v=autre-version`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') || '', /json/);
    assert.match(r.headers.get('cache-control') || '', /no-cache/);
    const d = await r.json();
    assert.equal(d['app.name'], name);
    assert.equal(d.__build, 'abc123', 'la version qui a produit le dictionnaire (le client repère un décalage)');
  }
});

test('/lang : seulement fr et en, rien d’autre du dossier', async () => {
  for (const p of ['/lang/de.json', '/lang/build.json', '/lang/i18n-fr.json', '/lang/fr.js', '/lang/..%2Fi18n-fr.json', '/lang/']) {
    assert.equal((await fetch(`${srv.base}${p}`)).status, 404, p);
  }
  // l'ancien chemin reste servi (repli du client, appli encore ouverte pendant la mise à jour)
  assert.equal((await fetch(`${srv.base}/dist/i18n-fr.json`)).status, 200);
});

test('/lang : dictionnaire absent (client non assemblé) → 404, pas d’erreur 500', async () => {
  fs.rmSync(path.join(dist, 'i18n-en.json'));
  assert.equal((await fetch(`${srv.base}/lang/en.json`)).status, 404);
});

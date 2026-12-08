// Dés 3D (3.0, VP4) : la graine des dés 3D est tirée par le serveur (jamais par le client), rangée avec le jet et donnée
// à chacun (lanceur, historique, temps réel, écran de table) : le même dé roule à l'identique partout. Pas de graine pour
// de vrais dés. Sous la graine de test (GRIMOIRE_TEST_GRAINE), les dés ET la graine sont reproductibles.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { installTestHooks } from '../../server/lib/hasard.js';

let srv, P, B, tok;
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tok = (await P.gm.post(`${B}/display-tokens`, { label: 'TV' })).body.token;
});
after(async () => { installTestHooks({}); await srv.close(); });

test('graine tirée par le serveur, la même au lanceur, dans l’historique et sur l’écran de table ; aucune pour de vrais dés', async () => {
  const r = await P.julien.post(`${B}/dice`, { expr: '1d20+3', visibility: 'group', seed: 7 });
  assert.equal(r.status, 201);
  const seed = r.body.result.seed;
  assert.ok(Number.isSafeInteger(seed) && seed > 0, 'graine entière positive');
  const hist = (await P.remy.get(`${B}/dice?limit=5`)).body.items.find((x) => x.id === r.body.id);
  assert.equal(hist.result.seed, seed, 'historique d’un autre joueur');
  const tv = (await srv.client().get(`/api/display/${tok}/dice`)).body.items.find((x) => x.id === r.body.id);
  assert.equal(tv.seed, seed, 'écran de table');
  // la graine envoyée par le client est ignorée (champ inconnu), et deux jets n'ont (presque) jamais la même
  const r2 = await P.julien.post(`${B}/dice`, { expr: '1d20', visibility: 'private' });
  assert.notEqual(r2.body.result.seed, seed);
  const phys = await P.julien.post(`${B}/dice`, { expr: '1d20+1', visibility: 'group', given: [12] });
  assert.equal(phys.body.result.physical, true);
  assert.equal(phys.body.result.seed, undefined, 'vrais dés : rien ne roule en 3D');
  const tvp = (await srv.client().get(`/api/display/${tok}/dice`)).body.items.find((x) => x.id === phys.body.id);
  assert.equal(tvp.seed, null);
});

test('hasard de test : mêmes dés et mêmes graines d’un essai à l’autre ; la graine ne change pas les dés du moteur', async () => {
  const run = async () => {
    installTestHooks({ testSeed: 4242 });
    const a = (await P.julien.post(`${B}/dice`, { expr: '1d20', visibility: 'private' })).body.result;
    const b = (await P.julien.post(`${B}/dice`, { expr: '2d6', visibility: 'private' })).body.result;
    installTestHooks({});
    return [a, b];
  };
  const [a1, b1] = await run();
  const [a2, b2] = await run();
  assert.equal(a1.total, a2.total); assert.equal(a1.seed, a2.seed);
  assert.deepEqual(b1.faces, b2.faces); assert.equal(b1.seed, b2.seed);
  // le premier dé tiré sous la graine 4242 est celui d'avant la 3.0 (la graine des dés 3D est tirée après le jet)
  const { prng } = await import('../../server/lib/hasard.js');
  assert.equal(a1.total, 1 + Math.floor(prng(4242)() * 20));
});

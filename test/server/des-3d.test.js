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

// ------------------------------------------------------------ ralenti du soir (VP36)
test('ralenti du soir : le MJ choisit un jet public (ligne du fil pendant la soirée), le retire ; joueur refusé ; jet privé, au MJ ou de vrais dés refusés', async () => {
  const sess = await P.gm.post(`${B}/sessions`, { title: 'Soirée ralenti' });
  assert.equal(sess.status, 201);
  const pub = (await P.julien.post(`${B}/dice`, { expr: '1d20+4', label: 'Attaque', visibility: 'group', nature: 'attack' })).body;
  const priv = (await P.julien.post(`${B}/dice`, { expr: '1d20', visibility: 'private' })).body;
  const gmOnly = (await P.gm.post(`${B}/dice`, { expr: '1d20', visibility: 'gm' })).body;
  const phys = (await P.julien.post(`${B}/dice`, { expr: '1d20', visibility: 'group', given: [17] })).body;
  // le joueur ne choisit pas
  assert.equal((await P.julien.put(`${B}/dice/${pub.id}/moment`, {})).status, 403);
  // jets non publics : introuvables (rien ne fuit) ; vrais dés : ne se rejouent pas
  assert.equal((await P.gm.put(`${B}/dice/${priv.id}/moment`, {})).status, 404);
  assert.equal((await P.gm.put(`${B}/dice/${gmOnly.id}/moment`, {})).status, 404);
  assert.equal((await P.gm.put(`${B}/dice/${phys.id}/moment`, {})).status, 400);
  const ok = await P.gm.put(`${B}/dice/${pub.id}/moment`, {});
  assert.equal(ok.status, 200);
  assert.equal(ok.body.result.seed, pub.result.seed);
  assert.ok(ok.body.result.moment?.at);
  // chacun voit le jet choisi, avec sa graine
  const m = (await P.remy.get(`${B}/dice/moments`)).body;
  assert.deepEqual(m.chosen.map((x) => x.id), [pub.id]);
  assert.equal(m.chosen[0].result.seed, pub.result.seed);
  assert.equal(m.chosen[0].why, 'chosen');
  // une ligne du fil de la soirée propose le ralenti (une seule, même si le MJ rechoisit)
  await P.gm.put(`${B}/dice/${pub.id}/moment`, {});
  const feed = (await P.remy.get(`${B}/sessions/${sess.body.id}/feed`)).body.items.filter((e) => e.data?.diceMoment === pub.id);
  assert.equal(feed.length, 1);
  assert.match(feed[0].body, /Ralenti du soir/);
  // le MJ retire : plus dans les choisis
  assert.equal((await P.gm.del(`${B}/dice/${pub.id}/moment`)).status, 200);
  assert.deepEqual((await P.remy.get(`${B}/dice/moments`)).body.chosen, []);
  await P.gm.post(`${B}/sessions/${sess.body.id}/end`, {});
});

test('ralenti du soir : propositions — coups critiques publics de la soirée, et les dégâts qui ont abattu le plus gros adversaire', async () => {
  const since = new Date(Date.now() - 1000).toISOString();
  let crit = null;
  for (let i = 0; i < 400 && !crit; i++) {
    const r = (await P.julien.post(`${B}/dice`, { expr: '1d20+2', label: 'Attaque', visibility: 'group', nature: 'attack' })).body;
    if (r.result.crit) crit = r;
  }
  assert.ok(crit, 'un 20 naturel en 400 jets');
  // un critique privé n'est jamais proposé
  const cur = (await P.gm.get(`${B}/combat`)).body.current;
  if (cur) await P.gm.post(`${B}/combats/${cur.id}/ops`, { action: 'end' });
  const c = (await P.gm.post(`${B}/combats`, { name: 'Boss', combatants: [{ name: 'Dragon', kind: 'npc', init: 15, hp: { current: 20, max: 120 } }, { name: 'Rat', kind: 'npc', init: 3, hp: { current: 2, max: 2 } }] })).body;
  const dmg = (await P.remy.post(`${B}/dice`, { expr: '3d8+4', label: 'Dégâts', visibility: 'group', nature: 'damage' })).body;
  const dragon = c.order.find((x) => x.name === 'Dragon');
  const v = (await P.gm.get(`${B}/combat`)).body.current.version;
  const op = await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'update', args: { id: dragon.id, damage: 50, log: true }, ifVersion: v });
  assert.equal(op.status, 200);
  const m = (await P.julien.get(`${B}/dice/moments?since=${encodeURIComponent(since)}`)).body;
  const boss = m.proposed.find((x) => x.why === 'boss');
  assert.equal(boss?.id, dmg.id, 'dégâts qui ont abattu le Dragon');
  assert.equal(boss.foe, 'Dragon');
  assert.equal(m.proposed[0].why, 'boss', 'le coup fatal d’abord');
  assert.ok(m.proposed.some((x) => x.why === 'crit' && x.id === crit.id));
  assert.ok(m.proposed.length <= 6);
  assert.ok(m.proposed.every((x) => x.visibility === 'group' && Number.isSafeInteger(x.result.seed)));
  await P.gm.post(`${B}/combats/${c.id}/ops`, { action: 'end' });
});

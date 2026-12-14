// 4.2 : un sondage se juge ouvert ou fermé à l'horloge du serveur (server/lib/ids.js clock), la même que celle de ses
// horodatages (openedAt, closedAt). En production elle est l'heure réelle ; sous l'horloge de test
// (GRIMOIRE_TEST_HORLOGE, Forge QA9 : données figées rejouées plus tard) l'état du sondage ne dépend plus de l'heure
// réelle du passage : un sondage « fermé à la main » ouvert à l'heure figée reste ouvert, comme lors de la prise des
// références.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { setClockStart } from '../../server/lib/ids.js';

let srv, P, B;
const H = 3600 * 1000;
before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
});
after(async () => { setClockStart(null); await srv.close(); });

test('horloge du serveur trois heures en arrière : le sondage sans durée posé « maintenant » reste ouvert', async () => {
  setClockStart(new Date(Date.now() - 3 * H).toISOString());
  const sid = (await P.gm.post(`${B}/sessions`, { title: 'Soirée figée' })).body.id;
  assert.ok(sid);
  const r = await P.gm.post(`${B}/polls`, { question: 'On rentre à la guilde ?', options: ['Oui', 'Non'], duration: 0 });
  assert.equal(r.status, 201, r.text);
  // ouvert à l'heure du serveur, plus de deux heures avant l'heure réelle (fermeture d'office d'un sondage sans durée)
  assert.ok(Date.now() - Date.parse(r.body.openedAt) > 2 * H);
  const cur = await P.julien.get(`${B}/polls/current`);
  assert.equal(cur.status, 200, cur.text);
  assert.equal(cur.body.poll?.open, true, 'jugé à l’horloge du serveur, pas à l’heure réelle');
  const list = await P.julien.get(`${B}/polls`);
  assert.equal(list.body.items[0].open, true);
  assert.equal(list.body.items[0].closedAt, null);
  assert.equal((await P.remy.post(`${B}/polls/${r.body.id}/vote`, { choice: 1 })).status, 200);

  // horloge remise à l'heure réelle : le même sondage a plus de deux heures, il est fermé d'office
  setClockStart(null);
  const apres = await P.julien.get(`${B}/polls`);
  assert.equal(apres.body.items[0].open, false);
  assert.ok(apres.body.items[0].closedAt);
});

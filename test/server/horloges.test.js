// 2.4 (M7) horloges (entrées « clock ») et événements programmés (rappels datés dans le temps de jeu) : le serveur
// prévient les MJ quand le temps de jeu atteint un événement, et le remet à venir si le temps recule.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { DAY } from '../../shared/gametime.js';

let srv, P, B;
before(async () => { srv = await startServer(); P = await party(srv); B = `/api/campaigns/${P.cid}`; });
after(async () => { await srv.close(); });

const setTime = (day, minute = 480) => P.gm.patch(B, { settings: { clock: { day, minute } } });
const notifs = async (c) => (await c.get('/api/notifications')).body.items.filter((n) => n.kind === 'game_event');

test('horloge privée aux MJ ou montrée à la table', async () => {
  const priv = (await P.gm.post(`${B}/entries`, { type: 'clock', title: 'Les cultistes achèvent le rituel', data: { segments: 6, filled: 2 }, visibility: 'gm' })).body;
  const shown = (await P.gm.post(`${B}/entries`, { type: 'clock', title: 'La tempête approche', data: { segments: 4, filled: 1 }, visibility: 'group' })).body;
  const seen = (await P.julien.get(`${B}/entries?type=clock&full=1`)).body.items.map((e) => e.id);
  assert.ok(seen.includes(shown.id)); assert.ok(!seen.includes(priv.id), 'privée : invisible aux joueurs');
  assert.equal((await P.julien.patch(`${B}/entries/${shown.id}`, { data: { segments: 4, filled: 4 } })).status, 403, 'un joueur n’avance pas l’horloge du MJ');
});

test('événement programmé : atteint quand le MJ fait passer le temps, MJ prévenus, remis à venir si le temps recule', async () => {
  await setTime(40);
  const e = (await P.gm.post(`${B}/entries`, { type: 'reminder', title: 'La caravane arrive', data: { gameAt: 45 * DAY + 600, done: false }, visibility: 'gm' })).body;
  const mine = (await P.julien.post(`${B}/entries`, { type: 'reminder', title: 'Mon rappel de joueur', data: { gameAt: 44 * DAY }, visibility: 'private' })).body;
  await setTime(44, 300);
  assert.equal((await P.gm.get(`${B}/entries/${e.id}`)).body.data.firedAt ?? null, null, 'pas encore');
  assert.ok((await P.julien.get(`${B}/entries/${mine.id}`)).body.data.firedAt, 'le rappel du joueur est atteint');
  assert.equal((await notifs(P.julien)).length, 1); assert.equal((await notifs(P.gm)).length, 0, 'privé : seul son auteur est prévenu');
  await setTime(45, 610);
  const d = (await P.gm.get(`${B}/entries/${e.id}`)).body.data;
  assert.ok(d.firedAt);
  const n = (await notifs(P.gm)).find((x) => x.payload.entryId === e.id);
  assert.ok(n); assert.equal(n.payload.title, 'La caravane arrive');
  assert.equal((await notifs(P.remy)).length, 0, 'les joueurs ne sont pas prévenus d’un événement du MJ');
  // une seconde avancée ne le redéclenche pas
  await setTime(46);
  assert.equal((await notifs(P.gm)).filter((x) => x.payload.entryId === e.id).length, 1);
  // le temps recule avant l'événement : il redevient à venir, et se redéclenchera
  await setTime(44);
  assert.equal((await P.gm.get(`${B}/entries/${e.id}`)).body.data.firedAt, null);
  await setTime(45, 700);
  assert.equal((await notifs(P.gm)).filter((x) => x.payload.entryId === e.id).length, 2);
});

test('avec une date en jeu, les événements suivent le calendrier ; un événement coché ne se déclenche pas', async () => {
  await P.gm.patch(B, { settings: { gameDate: { year: 1492, dayOfYear: 100 }, clock: { day: 0, minute: 480 } } });
  const camp = (await P.gm.get(B)).body;
  const len = camp.settings.calendar ? null : 365; // calendrier par défaut
  assert.ok(len || camp.settings.calendar);
  const { gameNow } = await import('../../shared/gametime.js');
  const now = gameNow(camp.settings);
  const e = (await P.gm.post(`${B}/entries`, { type: 'reminder', title: 'Fête de la moisson', data: { gameAt: now + 2 * DAY }, visibility: 'gm' })).body;
  const done = (await P.gm.post(`${B}/entries`, { type: 'reminder', title: 'Déjà réglé', data: { gameAt: now + DAY, done: true }, visibility: 'gm' })).body;
  await P.gm.patch(B, { settings: { gameDate: { year: 1492, dayOfYear: 103 } } });
  assert.ok((await P.gm.get(`${B}/entries/${e.id}`)).body.data.firedAt);
  assert.ok(!(await P.gm.get(`${B}/entries/${done.id}`)).body.data.firedAt);
  // anglais : notification dans la langue du MJ (rendue par le client et le push)
  const { render } = await import('../../server/services/notifications.js');
  assert.equal(render('game_event', { title: 'Harvest festival' }, 'en').title, 'Event: Harvest festival');
});

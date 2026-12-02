// Rappels d'expédition : fuseau de la campagne, la veille puis 2 h avant, une seule fois, inscrits + organisateur + MJ
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { zonedToUtc, dueReminders, runReminders, localDate } from '../../server/services/reminders.js';

let srv, P;
before(async () => { srv = await startServer(); P = await party(srv); });
after(async () => { await srv.close(); });

test('fuseau : heure locale de la campagne → instant UTC, y compris changements d’heure', () => {
  assert.equal(new Date(zonedToUtc('2026-12-03', '19:00', 'Europe/Paris')).toISOString(), '2026-12-03T18:00:00.000Z');
  assert.equal(new Date(zonedToUtc('2026-07-03', '19:00', 'Europe/Paris')).toISOString(), '2026-07-03T17:00:00.000Z');
  assert.equal(new Date(zonedToUtc('2026-12-03', '19:00', 'America/New_York')).toISOString(), '2026-12-04T00:00:00.000Z');
  assert.equal(new Date(zonedToUtc('2026-10-25', '20:00', 'Europe/Paris')).toISOString(), '2026-10-25T19:00:00.000Z', 'jour du passage à l’heure d’hiver');
  assert.equal(zonedToUtc('2026-13-03', '19:00', 'Europe/Paris'), null);
  assert.equal(zonedToUtc('2026-12-03', '25:00', 'Europe/Paris'), null);
  assert.equal(localDate(Date.parse('2026-12-02T23:30:00Z'), 'Europe/Paris'), '2026-12-03');
});

test('quels rappels et quand : rien avant J-1, la veille, puis « bientôt » (la veille n’est plus envoyée si dépassée)', () => {
  const tz = 'Europe/Paris';
  const start = Date.parse('2026-12-03T18:00:00Z');
  const d = { status: 'scheduled', date: '2026-12-03', time: '19:00' };
  assert.deepEqual(dueReminders(d, tz, start - 30 * 3600e3), []);
  assert.deepEqual(dueReminders(d, tz, start - 20 * 3600e3).map((x) => x.kind), ['day']);
  const soon = dueReminders(d, tz, start - 3600e3);
  assert.deepEqual(soon.map((x) => [x.kind, !!x.silent]), [['soon', false], ['day', true]]);
  assert.deepEqual(dueReminders(d, tz, start + 60e3), [], 'parti');
  assert.deepEqual(dueReminders({ ...d, status: 'proposed' }, tz, start - 3600e3), [], 'pas encore validée par le MJ');
  // sans heure : un rappel la veille à partir de 18 h
  const noTime = { status: 'scheduled', date: '2026-12-03' };
  assert.deepEqual(dueReminders(noTime, tz, Date.parse('2026-12-02T16:00:00Z')), []);
  assert.deepEqual(dueReminders(noTime, tz, Date.parse('2026-12-02T17:30:00Z')).map((x) => x.kind), ['day']);
});

test('passe de rappels : inscrits, organisateur et MJ, une seule fois par horaire, dans leur langue ; déplacée → nouveaux rappels', async () => {
  const { gm, julien, remy, guest, cid } = P;
  const B = `/api/campaigns/${cid}`;
  const ex = (await julien.post(`${B}/entries`, { type: 'expedition', title: 'La mine engloutie', visibility: 'group', collab: true, data: { status: 'proposed', signups: [{ userId: julien.user.id }] } })).body;
  assert.equal((await remy.patch(`${B}/entries/${ex.id}`, { data: { status: 'proposed', signups: [{ userId: julien.user.id }, { userId: remy.user.id }] } })).status, 200);
  assert.equal((await gm.patch(`${B}/entries/${ex.id}`, { data: { status: 'scheduled', gmApproved: true, date: '2026-12-03', time: '19:00', signups: [{ userId: julien.user.id }, { userId: remy.user.id }] } })).status, 200);
  await remy.patch('/api/me', { lang: 'en' });
  const notes = async (c) => ((await c.get('/api/notifications')).body.items || []).filter((n) => n.kind === 'expedition' && n.payload?.reminder);
  const start = Date.parse('2026-12-03T18:00:00Z');

  assert.equal(runReminders(srv.ctx, start - 30 * 3600e3), 0, 'trop tôt');
  const n1 = runReminders(srv.ctx, start - 20 * 3600e3);
  assert.equal(n1, 3, 'julien (organisateur et inscrit), remy, noah (MJ)');
  assert.equal(runReminders(srv.ctx, start - 19 * 3600e3), 0, 'pas deux fois');
  const j = await notes(julien);
  assert.equal(j.length, 1);
  assert.equal(j[0].payload.reminder, 'tomorrow');
  assert.equal(j[0].payload.time, '19:00');
  assert.equal((await notes(guest)).length, 0, 'l’invité non inscrit n’est pas prévenu');
  // 2 h avant : « bientôt »
  assert.equal(runReminders(srv.ctx, start - 90 * 60e3), 3);
  assert.deepEqual((await notes(remy)).map((n) => n.payload.reminder).sort(), ['soon', 'tomorrow']);
  // le MJ déplace l'expédition : les rappels repartent pour le nouvel horaire
  const cur = (await gm.get(`${B}/entries/${ex.id}`)).body;
  assert.equal((await gm.patch(`${B}/entries/${ex.id}`, { data: { ...cur.data, date: '2026-12-05', time: '20:30' } })).status, 200);
  const start2 = Date.parse('2026-12-05T19:30:00Z');
  assert.equal(runReminders(srv.ctx, start2 - 22 * 3600e3), 3);
  await remy.patch('/api/me', { lang: 'fr' });
});

test('textes des rappels : push dans la langue de chacun, interface (cloche) en français et en anglais', async () => {
  const { render } = await import('../../server/services/notifications.js');
  assert.equal(render('expedition', { reminder: 'tomorrow', time: '19:00', title: 'La mine' }, 'fr').title, 'Expédition demain à 19:00');
  assert.equal(render('expedition', { reminder: 'soon', time: '19:00', title: 'La mine' }, 'en').title, 'Setting off at 19:00: coming up soon');
  assert.equal(render('expedition', { reminder: 'today', time: null }, 'en').title, 'Expedition today');
  assert.equal(render('expedition', { title: 'La mine' }, 'fr').title, 'Expédition', 'notification ordinaire inchangée');
  const { notifText } = await import('../../web/src/views/_soiree-logic.js');
  const { default: sante } = await import('../../web/src/i18n/parts/sante.js');
  for (const lang of ['fr', 'en']) {
    const t = (k, v = {}) => String(sante[lang][k] ?? k).replace(/\{(\w+)\}/g, (m, x) => (x in v ? v[x] : m));
    const a = notifText({ kind: 'expedition', payload: { reminder: 'tomorrow', time: '19:00', title: 'La mine' } }, t);
    assert.match(a.title, lang === 'fr' ? /^Expédition demain à 19:00$/ : /^Expedition tomorrow at 19:00$/);
    assert.equal(a.body, 'La mine');
    assert.doesNotMatch(notifText({ kind: 'expedition', payload: { reminder: 'soon', title: 'x' } }, t).title, /\{time\}|sante\./);
  }
});

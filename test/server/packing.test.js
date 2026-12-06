// 2.4 (lot 3, J2) préparer l'expédition : liste commune des inscrits, promesses de son propre personnage, liste réglée
// par l'organisateur ou le MJ, données protégées des écritures ordinaires, manques du groupe, rappel de la veille.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';
import { runReminders } from '../../server/services/reminders.js';
import * as R from '../../shared/rules/index.js';

let srv, P, B, tobin, mass, ex;
const sheetOf = (name, o = {}) => R.newSheet({ name, species: 'human', classes: [{ id: 'fighter', level: 1 }], ...o });
const pk = (c) => c.get(`${B}/expeditions/${ex}/packing`);
const pledge = (c, body) => c.post(`${B}/expeditions/${ex}/packing/pledge`, body);
const setup = (c, body) => c.post(`${B}/expeditions/${ex}/packing/setup`, body);
const row = (v, id) => v.items.find((x) => x.id === id);

before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: sheetOf('Tobin') })).body.id;
  mass = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', sheet: sheetOf('Mass Baf') })).body.id;
  const one = [{ userId: P.julien.user.id, characterId: tobin }];
  const r = await P.julien.post(`${B}/entries`, { type: 'expedition', title: 'La mine engloutie', visibility: 'group', collab: true, data: { status: 'proposed', signups: one, packing: { pledges: { [tobin]: { items: { rations: 99 } } } } } });
  assert.equal(r.status, 201, r.text);
  ex = r.body.id;
  assert.equal(r.body.data.packing, undefined, 'pas de préparatifs à la création');
  const two = await P.remy.patch(`${B}/entries/${ex}`, { data: { ...r.body.data, signups: [...one, { userId: P.remy.user.id, characterId: mass }] } });
  assert.equal(two.status, 200, two.text);
  assert.equal((await P.gm.patch(`${B}/entries/${ex}`, { data: { ...two.body.data, status: 'scheduled', gmApproved: true, date: '2026-12-03', time: '19:00' } })).status, 200);
});
after(async () => { await srv.close(); });

test('la liste par défaut : besoins pour 2 inscrits et 1 jour, manques du groupe tirés des fiches', async () => {
  const r = await pk(P.remy);
  assert.equal(r.status, 200, r.text);
  const v = r.body;
  assert.deepEqual([v.days, v.people, v.status], [1, 2, 'scheduled']);
  assert.deepEqual([row(v, 'rations').need, row(v, 'water').need, row(v, 'light').need, row(v, 'rope').need], [2, 2, 2, 1]);
  assert.ok(v.items.every((x) => x.have === 0));
  assert.deepEqual(v.gaps.map((g) => g.cap), ['healer', 'darkvision', 'scout'], 'deux guerriers humains');
  assert.equal(v.gaps[0].en, 'Heals (spells or Lay on Hands)');
  assert.deepEqual(v.mine, [{ characterId: mass, name: 'Mass Baf', items: {} }]);
  assert.equal(v.canEdit, false, 'remy n’organise pas');
  assert.equal((await pk(P.julien)).body.canEdit, true, 'organisateur');
  assert.equal((await pk(P.gm)).body.canEdit, true, 'MJ');
  assert.equal((await P.gm.get(`${B}/expeditions/nope/packing`)).status, 404);
});

test('« J’apporte » : seulement pour son propre personnage inscrit ; 0 partout retire la promesse', async () => {
  assert.equal((await pledge(P.remy, { characterId: tobin, items: { rope: 1 } })).status, 403, 'pas le personnage d’un autre');
  assert.equal((await pledge(P.gm, { characterId: tobin, items: { rope: 1 } })).status, 403, 'même le MJ');
  assert.equal((await pledge(P.guest, { characterId: mass, items: { rope: 1 } })).status, 403);
  const a = await pledge(P.julien, { characterId: tobin, items: { rations: 2, rope: 1, light: 1, magie: 3 } });
  assert.equal(a.status, 200, a.text);
  assert.deepEqual(a.body.mine[0].items, { rations: 2, rope: 1, light: 1 });
  assert.deepEqual(row(a.body, 'rope').who, [{ characterId: tobin, qty: 1, name: 'Tobin' }]);
  const b = (await pledge(P.remy, { characterId: mass, items: { light: 1, water: 2 } })).body;
  assert.deepEqual([row(b, 'light').have, row(b, 'light').missing, row(b, 'water').missing, row(b, 'healing').missing], [2, 0, 0, 2]);
  const off = (await pledge(P.remy, { characterId: mass, items: { light: 0 } })).body;
  assert.deepEqual(off.mine[0].items, {}, 'promesse retirée');
  assert.equal(row(off, 'light').have, 1);
  await pledge(P.remy, { characterId: mass, items: { light: 1, water: 2 } });
});

test('la liste : durée et besoins par l’organisateur ou le MJ seulement, bornes', async () => {
  assert.equal((await setup(P.remy, { days: 3 })).status, 403);
  for (const body of [{ days: 0 }, { days: 61 }, { days: 'x' }, { off: 'rope' }, { custom: Array.from({ length: 11 }, (_, i) => ({ label: `L${i}` })) }]) {
    assert.equal((await setup(P.julien, body)).status, 400, JSON.stringify(body));
  }
  const a = await setup(P.julien, { days: 3, off: ['rope', 'inconnu'], custom: [{ label: 'Antidote', need: 2 }, { label: 'Antidote' }] });
  assert.equal(a.status, 200, a.text);
  assert.deepEqual([a.body.days, a.body.off], [3, ['rope']]);
  assert.deepEqual(a.body.custom.map((c) => [c.id, c.need]), [['c-antidote', 2], ['c-antidote-2', 1]], 'identifiants uniques');
  assert.equal(row(a.body, 'rations').need, 6);
  assert.equal(row(a.body, 'rope'), undefined);
  assert.deepEqual(a.body.mine[0].items, { rations: 2, rope: 1, light: 1 }, 'les promesses restent');
  const g = await setup(P.gm, { off: [] });
  assert.equal(g.status, 200);
  assert.equal(row(g.body, 'rope').have, 1, 'la corde revient avec sa promesse');
  // anglais pour un compte anglophone
  await P.remy.patch('/api/me', { lang: 'en' });
  assert.match((await setup(P.remy, { days: 2 })).body.error.message, /Only the organiser and the GM/);
  assert.match((await pledge(P.remy, { characterId: tobin, items: {} })).body.error.message, /Sign your character up/);
  await P.remy.patch('/api/me', { lang: 'fr' });
});

test('écritures ordinaires : les préparatifs du serveur restent, même depuis une copie ancienne ; désinscrit → promesse ignorée', async () => {
  const cur = (await P.gm.get(`${B}/entries/${ex}`)).body;
  const r = await P.gm.patch(`${B}/entries/${ex}`, { data: { ...cur.data, packing: { days: 60, pledges: {} }, goal: 'Le filon' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.data.packing.days, 3, 'packing intouché');
  assert.equal(r.body.data.goal, 'Le filon');
  const { packing: _packing, ...rest } = r.body.data;
  const s = await P.remy.patch(`${B}/entries/${ex}`, { data: { ...rest, signups: rest.signups.filter((x) => x.characterId !== mass) } });
  assert.equal(s.status, 200, s.text);
  assert.ok(s.body.data.packing.pledges[mass], 'désinscrit : la donnée reste…');
  const v = (await pk(P.julien)).body;
  assert.equal(v.people, 1);
  assert.equal(row(v, 'water').have, 0, '… mais ne compte plus');
  assert.equal((await pledge(P.remy, { characterId: mass, items: { water: 1 } })).status, 403, 'plus inscrit');
  // l'organisateur réinscrit Mass Baf pour la suite
  await P.remy.patch(`${B}/entries/${ex}`, { data: { ...s.body.data, signups: [...s.body.data.signups, { userId: P.remy.user.id, characterId: mass }] } });
  assert.equal(row((await pk(P.julien)).body, 'water').have, 2, 'réinscrit : sa promesse compte de nouveau');
});

test('rappel de la veille : ce qui reste à apporter, dans la langue de chacun ; rien de plus « bientôt »', async () => {
  await P.remy.patch('/api/me', { lang: 'en' });
  const start = Date.parse('2026-12-03T18:00:00Z');
  assert.ok(runReminders(srv.ctx, start - 20 * 3600e3) >= 3);
  const note = async (c, when) => ((await c.get('/api/notifications')).body.items || []).find((n) => n.kind === 'expedition' && n.payload?.reminder === when);
  const j = await note(P.julien, 'tomorrow');
  assert.ok(j, 'rappel reçu');
  assert.deepEqual(j.payload.missing.map((m) => [m.id, m.n]), [['rations', 4], ['healing', 2], ['healerkit', 1], ['c-antidote', 2], ['c-antidote-2', 1]]);
  const { render } = await import('../../server/services/notifications.js');
  assert.equal(render('expedition', j.payload, 'fr').body, 'La mine engloutie · Il manque encore : Rations ×4, Potions de guérison ×2, Trousse de soins, Antidote ×2, Antidote');
  assert.match(render('expedition', j.payload, 'en').body, /^La mine engloutie · Still missing: Rations ×4, Potions of Healing ×2, Healer’s Kit/);
  runReminders(srv.ctx, start - 90 * 60e3);
  const soon = await note(P.remy, 'soon');
  assert.ok(soon && !soon.payload.missing, '« bientôt » sans liste');
  // côté interface (cloche) : même texte en français et en anglais
  const { notifText } = await import('../../web/src/views/_soiree-logic.js');
  const parts = await Promise.all(['sante', 'preparer', 'intermedes'].map((x) => import(`../../web/src/i18n/parts/${x}.js`)));
  for (const lang of ['fr', 'en']) {
    const dict = Object.assign({}, ...parts.map((p) => p.default[lang]));
    const t = (k, v = {}) => String(dict[k] ?? k).replace(/\{(\w+)\}/g, (m, x) => (x in v ? v[x] : m));
    const b = notifText({ kind: 'expedition', payload: j.payload }, t).body;
    assert.match(b, lang === 'fr' ? /^La mine engloutie · Il manque encore : Rations ×4, Potions de guérison/ : /^La mine engloutie · Still missing: Rations ×4, Potions of Healing/);
  }
  await P.remy.patch('/api/me', { lang: 'fr' });
});

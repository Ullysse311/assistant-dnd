// Chantier Q1 : corrections du test joueur au téléphone (qa2-joueur.md) côté serveur : butin pris (J-36), personnage
// actif signalé au MJ (J-39), soirée « oubliée » (J-39), pain compté une seule fois à l'import (J-11).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, party } from './helpers.js';
import { inPlay } from '../../server/services/notifications.js';

let srv, P, B, tobin, elowen, mass;
before(async () => {
  srv = await startServer(); P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', options: { name: 'Tobin', class: 'rogue', level: 4 } })).body.id;
  elowen = (await P.julien.post(`${B}/characters`, { name: 'Elowen', options: { name: 'Elowen', class: 'cleric', level: 1 } })).body.id;
  mass = (await P.remy.post(`${B}/characters`, { name: 'Mass Baf', options: { name: 'Mass Baf', class: 'monk', level: 5 } })).body.id;
});
after(async () => { await srv.close(); });

test('J-36 : « Prendre » un objet du butin le note sur la ligne ; personne ne reprend ce qui est déjà pris ; « Rendre »', async () => {
  const loot = (await P.gm.post(`${B}/entries`, { type: 'loot', title: 'Corbeau de Vermeillon', visibility: 'group', data: { items: [{ id: 'i1', name: 'Lingot de platine', qty: 4, value: 200, carrier: 'guild' }, { id: 'i2', name: 'Bague', qty: 1, value: 50 }], participants: [] } })).body;
  const url = `${B}/loot/${loot.id}/take`;
  // garde-fous : personnage d'un autre, invité, quantité, ligne inconnue
  assert.equal((await P.julien.post(url, { i: 0, qty: 1, characterId: mass })).status, 400, 'pas le personnage d’un autre');
  assert.equal((await P.guest.post(url, { i: 0, qty: 1, characterId: tobin })).status, 403);
  assert.equal((await P.julien.post(url, { i: 0, qty: 0, characterId: tobin })).status, 400);
  assert.equal((await P.julien.post(url, { i: 9, qty: 1, characterId: tobin })).status, 404);
  // Tobin prend 3 lingots sur 4 : la ligne garde sa quantité et sa valeur (le partage reste juste)
  const r = await P.julien.post(url, { i: 0, qty: 3, characterId: tobin });
  assert.equal(r.status, 200, r.text);
  const row = r.body.loot.data.items[0];
  assert.equal(row.qty, 4); assert.equal(row.value, 200);
  assert.deepEqual(row.taken.map((x) => [x.name, x.qty]), [['Tobin', 3]]);
  assert.equal(row.carrier, 'guild', 'pas tout pris : le porteur ne change pas');
  // Mass Baf ne peut plus en prendre 2 ; il en prend 1
  const no = await P.remy.post(url, { i: 0, qty: 2, characterId: mass });
  assert.equal(no.status, 409); assert.match(no.body.error.message, /Il ne reste que 1/);
  assert.equal((await P.remy.post(url, { i: 0, qty: 1, characterId: mass })).status, 200);
  const gone = await P.julien.post(url, { i: 0, qty: 1, characterId: elowen });
  assert.equal(gone.status, 409); assert.match(gone.body.error.message, /déjà été pris par Tobin, Mass Baf/);
  // une ligne prise en entier par un seul personnage le prend pour porteur ; « Rendre » remet l'ancien porteur
  const ring = (await P.julien.post(url, { i: 1, qty: 1, characterId: tobin })).body;
  const r2 = ring.loot.data.items[1];
  assert.equal(r2.carrier, tobin);
  assert.equal((await P.remy.post(`${B}/loot/${loot.id}/untake`, { i: 1, takeId: ring.take.id })).status, 403, 'seul celui qui a pris (ou le MJ) rend');
  const back = await P.julien.post(`${B}/loot/${loot.id}/untake`, { i: 1, takeId: ring.take.id });
  assert.equal(back.status, 200, back.text);
  assert.equal(back.body.loot.data.items[1].taken, undefined);
  assert.equal(back.body.loot.data.items[1].carrier, undefined);
  // le butin du MJ reste à lui : le joueur n'a pas pu le modifier autrement
  assert.equal((await P.julien.patch(`${B}/entries/${loot.id}`, { data: { items: [] }, ifVersion: back.body.loot.version })).status, 403);
  // en anglais
  await P.remy.patch('/api/me', { lang: 'en' });
  const en = await P.remy.post(url, { i: 0, qty: 1, characterId: mass });
  assert.match(en.body.error.message, /already been taken by Tobin, Mass Baf/);
  await P.remy.patch('/api/me', { lang: 'fr' });
});

test('J-39 : le personnage actif choisi par le joueur est signalé à tous (écran du MJ, groupe du soir)', async () => {
  let list = (await P.gm.get(`${B}/characters`)).body.items;
  assert.ok(!list.some((c) => c.active), 'rien de choisi : aucun drapeau');
  await P.julien.patch(`${B}/prefs`, { activeCharacter: tobin });
  list = (await P.gm.get(`${B}/characters`)).body.items;
  assert.deepEqual(list.filter((c) => c.active).map((c) => c.id), [tobin]);
  assert.ok((await P.remy.get(`${B}/characters`)).body.items.find((c) => c.id === tobin).active, 'visible des autres joueurs aussi');
  // un personnage retiré n'est jamais « actif »
  await P.julien.patch(`${B}/characters/${tobin}`, { status: 'retired' });
  assert.ok(!(await P.gm.get(`${B}/characters`)).body.items.some((c) => c.active));
  await P.julien.patch(`${B}/characters/${tobin}`, { status: 'active' });
});

test('J-39 : une soirée lancée il y a plus de 12 h ne retient plus les notifications', async () => {
  const s = (await P.gm.post(`${B}/sessions`, {})).body;
  const sid = s.id || s.session?.id;
  assert.ok(sid, JSON.stringify(s));
  await P.julien.post(`${B}/sessions/${sid}/join`, {});
  const uid = P.julien.user.id;
  assert.equal(inPlay(srv.ctx, uid, P.cid), true, 'soirée fraîche : retenue');
  const row = srv.ctx.db.prepare('SELECT data FROM entries WHERE id = ?').get(sid);
  const d = JSON.parse(row.data);
  d.startedAt = new Date(Date.now() - 13 * 3600000).toISOString();
  srv.ctx.db.prepare('UPDATE entries SET data = ? WHERE id = ?').run(JSON.stringify(d), sid);
  assert.equal(inPlay(srv.ctx, uid, P.cid), false, 'soirée oubliée : plus rien de retenu');
});

test('J-11 : à l’import, le pain suivi de l’inventaire devient la réserve (pas compté deux fois) et l’aperçu le dit', async () => {
  const b = JSON.parse(fs.readFileSync(new URL('../fixtures/massbafhq-backup.json', import.meta.url)));
  b.docs['massbaf/inventaire'].items.push({ cat: 'consommable', en: 'Warm bread', id: 'omxpain', nom: 'Pain chaud', note: 'réserve max 6 (suivie dans Mass Baf’ HQ)', qte: 5, suivi: true });
  const pv = (await P.remy.post(`${B}/import/hq/preview`, b)).body;
  assert.deepEqual(pv.reserve, { stock: 5, max: 6, merged: ['Pain chaud'] });
  const r = await P.remy.post(`${B}/import/hq`, { backup: b });
  assert.equal(r.status, 200, r.text);
  const ch = (await P.remy.get(`${B}/characters/${r.body.character.id}`)).body;
  assert.equal(ch.sheet.resources.pain.kind, 'stock');
  assert.ok(!ch.sheet.inventory.some((it) => /pain|bread/i.test(`${it.name} ${it.nameEn}`)), 'pas d’objet « Pain chaud » en plus de la réserve');
  assert.ok(ch.sheet.inventory.some((it) => it.nameEn === 'Spear'), 'le reste de l’inventaire est là');
});

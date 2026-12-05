// Marchand : boutique tenue par le MJ (entrée « shop »), achat par un joueur pour son personnage (bourse débitée avec
// rendu de monnaie, objet dans le sac, stock en baisse, prix de la boutique), refus (pas assez d'argent, épuisé, invité,
// personnage d'un autre, boutique d'un joueur), annulation par l'acheteur.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, party } from './helpers.js';

let srv, P, B, shop, tobin, mass;
const rope = { k: 'equipement', id: 'rope', n: 'Rope', fr: 'Corde', cp: 110, qty: 2, args: { name: 'Corde', nameEn: 'Rope', cat: 'gear', weight: 5, value: 1 } };
const potion = { k: 'objet', id: 'potion-of-healing', n: 'Potion of Healing', fr: 'Potion de guérison', cp: 5000, qty: 1, rar: 'common', args: { name: 'Potion de guérison', nameEn: 'Potion of Healing', cat: 'consumable', rarity: 'common' } };
const torch = { k: 'equipement', id: 'torch', n: 'Torch', fr: 'Torche', cp: 1, qty: null, args: { name: 'Torche', nameEn: 'Torch', cat: 'consumable', bonuses: [{ target: 'ac', value: 10 }] } };
before(async () => {
  srv = await startServer();
  P = await party(srv);
  B = `/api/campaigns/${P.cid}`;
  tobin = (await P.julien.post(`${B}/characters`, { name: 'Tobin', sheet: { name: 'Tobin', money: { cp: 0, sp: 5, ep: 0, gp: 60, pp: 0 } } })).body.id;
  mass = (await P.remy.post(`${B}/characters`, { name: 'Mass', sheet: { name: 'Mass', money: { cp: 0, sp: 0, ep: 0, gp: 1, pp: 0 } } })).body.id;
  shop = (await P.gm.post(`${B}/entries`, { type: 'shop', title: 'Bazar de Mirabelle', visibility: 'group', body: '', data: { size: 'village', kind: 'general', lines: [rope, potion, torch] } })).body;
});
after(async () => { await srv.close(); });
const sheetOf = async (c, id) => (await c.get(`${B}/characters/${id}`)).body.sheet;

test('seul le MJ ouvre et modifie une boutique', async () => {
  assert.equal(shop.type, 'shop');
  assert.equal((await P.julien.post(`${B}/entries`, { type: 'shop', title: 'Faux marchand', visibility: 'group', data: { lines: [] } })).status, 403);
  const note = (await P.julien.post(`${B}/entries`, { type: 'note', title: 'x', visibility: 'private' })).body;
  assert.equal((await P.julien.patch(`${B}/entries/${note.id}`, { type: 'shop', ifVersion: note.version })).status, 403, 'pas de note changée en boutique');
  // même ouverte à la table (collab), la boutique ne se modifie que par le MJ
  const open = await P.gm.patch(`${B}/entries/${shop.id}`, { collab: true, ifVersion: shop.version });
  assert.equal(open.status, 200, open.text);
  assert.equal((await P.julien.patch(`${B}/entries/${shop.id}`, { data: { lines: [{ ...potion, cp: 1 }] }, ifVersion: open.body.version })).status, 403);
});

test('achat : prix de la boutique, rendu de monnaie, objet dans le sac, stock en baisse', async () => {
  const r = await P.julien.post(`${B}/shops/${shop.id}/buy`, { i: 0, qty: 2, characterId: tobin, cost: 0 });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.body.sale.cp, 220);
  const line = r.body.shop.data.lines[0];
  assert.equal(line.sold.length, 1);
  assert.equal(line.sold[0].name, 'Tobin');
  const s = await sheetOf(P.julien, tobin);
  const it = s.inventory.find((x) => x.nameEn === 'Rope');
  assert.equal(it.qty, 2);
  assert.equal(s.money.gp * 100 + s.money.sp * 10 + s.money.cp, 6050 - 220, JSON.stringify(s.money));
  // épuisé
  const out = await P.julien.post(`${B}/shops/${shop.id}/buy`, { i: 0, qty: 1, characterId: tobin });
  assert.equal(out.status, 409);
  assert.match(out.body.error.message, /épuisé/);
  // stock illimité ; les bonus éventuels d'une ligne ne passent pas
  const t = await P.julien.post(`${B}/shops/${shop.id}/buy`, { i: 2, qty: 5, characterId: tobin });
  assert.equal(t.status, 200, t.text);
  assert.ok(!(await sheetOf(P.julien, tobin)).bonuses.some((b) => b.target === 'ac'), 'pas de bonus importé par une ligne de boutique');
});

test('refus : pas assez d’argent (rien vendu), personnage d’un autre, invité, quantité', async () => {
  const poor = await P.remy.post(`${B}/shops/${shop.id}/buy`, { i: 1, qty: 1, characterId: mass });
  assert.equal(poor.status, 400);
  assert.match(poor.body.error.message, /Pas assez d’argent/);
  const after1 = (await P.gm.get(`${B}/entries/${shop.id}`)).body.data.lines[1];
  assert.ok(!after1.sold?.length, 'stock rendu après un achat refusé');
  assert.equal((await P.remy.post(`${B}/shops/${shop.id}/buy`, { i: 1, qty: 1, characterId: tobin })).status, 400);
  assert.equal((await P.guest.post(`${B}/shops/${shop.id}/buy`, { i: 2, qty: 1, characterId: tobin })).status, 403);
  assert.equal((await P.julien.post(`${B}/shops/${shop.id}/buy`, { i: 1, qty: 0, characterId: tobin })).status, 400);
  assert.equal((await P.julien.post(`${B}/shops/${shop.id}/buy`, { i: 9, qty: 1, characterId: tobin })).status, 404);
});

test('annulation par l’acheteur : objet rendu, argent remboursé, stock remis', async () => {
  // une potion du même nom, déjà dans le sac (une seule) : l'annulation vise la ligne achetée, pas celle-ci
  const own = await P.julien.post(`${B}/characters/${tobin}/actions`, { action: 'itemAdd', args: { name: 'Potion de guérison', nameEn: 'Potion of Healing', cat: 'gear', qty: 1 } });
  assert.equal(own.status, 200, own.text);
  const r = await P.julien.post(`${B}/shops/${shop.id}/buy`, { i: 1, qty: 1, characterId: tobin });
  assert.equal(r.status, 200, r.text);
  const before1 = await sheetOf(P.julien, tobin);
  const bought = before1.inventory.find((x) => x.id === r.body.shop.data.lines[1].sold[0].itemId);
  assert.ok(bought && bought.nameEn === 'Potion of Healing' && bought.cat === 'consumable', JSON.stringify(before1.inventory));
  assert.equal((await P.remy.post(`${B}/shops/${shop.id}/refund`, { i: 1, saleId: r.body.sale.id })).status, 403);
  const back = await P.julien.post(`${B}/shops/${shop.id}/refund`, { i: 1, saleId: r.body.sale.id });
  assert.equal(back.status, 200, back.text);
  const s = await sheetOf(P.julien, tobin);
  const left = s.inventory.filter((x) => x.nameEn === 'Potion of Healing' && x.qty > 0);
  assert.deepEqual(left.map((x) => [x.cat, x.qty]), [['gear', 1]], JSON.stringify(s.inventory));
  const cp = (m) => m.gp * 100 + m.sp * 10 + m.cp;
  assert.equal(cp(s.money), cp(before1.money) + 5000);
  assert.ok(!back.body.shop.data.lines[1].sold?.length);
  // une boutique dont l'auteur n'est plus MJ ne vend plus
  srv.ctx.db.prepare("UPDATE memberships SET role = 'player' WHERE campaign_id = ? AND role = 'gm'").run(P.cid);
  assert.equal((await P.julien.post(`${B}/shops/${shop.id}/buy`, { i: 2, qty: 1, characterId: tobin })).status, 403);
  srv.ctx.db.prepare("UPDATE memberships SET role = 'gm' WHERE campaign_id = ? AND user_id = (SELECT owner_id FROM entries WHERE id = ?)").run(P.cid, shop.id);
});

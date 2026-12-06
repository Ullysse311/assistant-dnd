// 2.4 (J4) « Donner à… » : actions itemGive / itemReceive du moteur et logique partagée (shared/gifts.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../shared/rules/index.js';
import { moneyCp, cpToMoney, giftWhat, giftItemName, splitGifts, giftTargets } from '../../shared/gifts.js';

const sheet = () => R.newSheet({ name: 'Tobin', species: 'halfling', classes: [{ id: 'rogue', level: 3 }] });
const after = (s, ...steps) => steps.reduce((x, [a, args]) => R.apply(x, a, args).sheet, s);

test('itemGive : l’objet quitte le sac avec ses effets déclarés, sans « équipé » ni harmonisation', () => {
  let s = after(sheet(), ['itemAdd', { id: 'cape', name: 'Cape de protection', nameEn: 'Cloak of Protection', qty: 1, cat: 'magic', rarity: 'uncommon', attunement: true, bonuses: [{ target: 'ac', value: 1 }, { target: 'saves', value: 1 }] }], ['attune', { id: 'cape' }]);
  s = R.apply(s, 'bonus', { op: 'add', target: 'ac', value: 1, source: 'gm', itemId: 'cape', label: 'Bénédiction du MJ' }, { gm: true }).sheet;
  const r = R.apply(s, 'itemGive', { id: 'cape', to: 'Lyra' });
  assert.equal(r.q, 'Donné à Lyra : Cloak of Protection (Cape de protection) ×1');
  assert.deepEqual(r.data.item, { qty: 1, name: 'Cape de protection', nameEn: 'Cloak of Protection', cat: 'magic', rarity: 'uncommon', attunement: true });
  assert.equal(r.data.bonuses.length, 2, 'les bonus de l’objet suivent, pas celui du MJ');
  assert.ok(r.data.bonuses.every((b) => !('itemId' in b) && !('id' in b)));
  assert.ok(!r.sheet.inventory.some((x) => x.id === 'cape'));
  assert.deepEqual(r.sheet.attuned, []);
  assert.ok(!r.sheet.bonuses.some((b) => b.itemId === 'cape' && b.source !== 'gm'));
});

test('itemGive : une partie seulement ; quantité trop grande ou invalide refusée ; un objet suivi reste à 0', () => {
  const s = after(sheet(), ['itemAdd', { id: 'rp', name: 'Corde', nameEn: 'Rope', qty: 3, cat: 'gear' }], ['itemAdd', { id: 'ra', name: 'Rations', nameEn: 'Rations', qty: 2, cat: 'consumable', tracked: true }]);
  const r = R.apply(s, 'itemGive', { id: 'rp', n: 2 });
  assert.equal(r.sheet.inventory.find((x) => x.id === 'rp').qty, 1);
  assert.equal(r.data.item.qty, 2);
  assert.throws(() => R.apply(s, 'itemGive', { id: 'rp', n: 4 }), /Il ne reste que 3/);
  assert.throws(() => R.apply(s, 'itemGive', { id: 'rp', n: 1.5 }), /quantité valide/);
  assert.throws(() => R.apply(s, 'itemGive', { id: 'zz' }), /Objet introuvable/);
  const t = R.apply(s, 'itemGive', { id: 'ra', n: 2 });
  assert.equal(t.sheet.inventory.find((x) => x.id === 'ra').qty, 0, 'suivi : la ligne reste');
});

test('itemReceive : l’objet arrive avec ses effets (liés au nouvel objet) ; libellés FR et EN', () => {
  const g = R.apply(after(sheet(), ['itemAdd', { id: 'cape', name: 'Cape de protection', nameEn: 'Cloak of Protection', qty: 1, cat: 'magic', attunement: true, bonuses: [{ target: 'ac', value: 1 }] }]), 'itemGive', { id: 'cape' }).data;
  const r = R.apply(sheet(), 'itemReceive', { ...g, from: 'Tobin' });
  const it = r.sheet.inventory.find((x) => x.id === r.data.id);
  assert.equal(it.name, 'Cape de protection'); assert.equal(it.attunement, true); assert.ok(!it.equipped);
  assert.equal(r.sheet.bonuses.filter((b) => b.itemId === it.id).length, 1);
  assert.equal(r.q, 'Reçu de Tobin : Cloak of Protection (Cape de protection) ×1');
  assert.equal(R.apply(sheet(), 'itemReceive', { ...g, from: 'Tobin' }, { lang: 'en' }).q, 'Received from Tobin: Cloak of Protection ×1');
  // un objet simple rejoint la ligne du même nom
  const s2 = after(sheet(), ['itemAdd', { name: 'Corde', nameEn: 'Rope', qty: 1, cat: 'gear' }]);
  const r2 = R.apply(s2, 'itemReceive', { item: { name: 'Corde', nameEn: 'Rope', cat: 'gear', qty: 2 } });
  assert.equal(r2.sheet.inventory.filter((x) => x.name === 'Corde').length, 1);
  assert.equal(r2.sheet.inventory.find((x) => x.name === 'Corde').qty, 3);
  assert.throws(() => R.apply(sheet(), 'itemReceive', {}), /Objet manquant/);
});

test('shared/gifts : sommes, libellés, tri des dons et des destinataires', () => {
  assert.equal(moneyCp(15, 'gp'), 1500); assert.equal(moneyCp(3, 'sp'), 30);
  assert.equal(moneyCp(0, 'gp'), null); assert.equal(moneyCp(1.5, 'gp'), null); assert.equal(moneyCp(2, 'xx'), null);
  assert.deepEqual(cpToMoney(1500), { amount: 15, unit: 'gp' }); assert.deepEqual(cpToMoney(30), { amount: 3, unit: 'sp' }); assert.deepEqual(cpToMoney(7), { amount: 7, unit: 'cp' });
  assert.equal(giftItemName({ name: 'Corde', nameEn: 'Rope' }), 'Rope (Corde)'); assert.equal(giftItemName({ name: 'Corde', nameEn: 'Rope' }, 'en'), 'Rope');
  assert.equal(giftWhat({ kind: 'money', amount: 15, unit: 'gp' }), '15 po'); assert.equal(giftWhat({ kind: 'money', amount: 15, unit: 'gp' }, 'en'), '15 gp');
  assert.equal(giftWhat({ kind: 'item', qty: 2, item: { name: 'Corde', nameEn: 'Rope' } }, 'en'), 'Rope ×2');
  const items = [{ id: 1, status: 'pending', to: { userId: 'me' }, from: { userId: 'u2' } }, { id: 2, status: 'pending', to: { userId: 'u2' }, from: { userId: 'me' } }, { id: 3, status: 'accepted', to: { userId: 'me' }, from: { userId: 'u2' } }];
  const sp = splitGifts(items, 'me');
  assert.deepEqual([sp.incoming.map((x) => x.id), sp.outgoing.map((x) => x.id), sp.done.map((x) => x.id)], [[1], [2], [3]]);
  const chars = [{ id: 'a', name: 'Zed', ownerId: 'me', status: 'active' }, { id: 'b', name: 'Lyra', ownerId: 'u2', status: 'active' }, { id: 'c', name: 'Mort', ownerId: 'u2', status: 'dead' }, { id: 'd', name: 'Moi', ownerId: 'me', status: 'active' }, { id: 'g', name: 'PNJ', ownerId: 'gm', status: 'active' }];
  assert.deepEqual(giftTargets(chars, 'd', 'me', new Set(['gm'])).map((c) => c.id), ['b', 'a'], 'les autres joueurs d’abord, puis mes autres personnages');
});

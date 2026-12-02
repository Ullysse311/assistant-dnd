import { test } from 'node:test';
import assert from 'node:assert/strict';
import { totalCp, split, cpToCoins, formatCoins, balances } from '../../shared/loot.js';

test('total en cuivre : pièces et objets', () => {
  assert.equal(totalCp({ coins: { gp: 15, sp: 3, cp: 2, pp: 1, ep: 1 } }), 1500 + 30 + 2 + 1000 + 50);
  assert.equal(totalCp({ items: [{ value: 200, qty: 4 }, { value: 0.5, qty: 2 }, { value: 50, keep: true }] }), 80000 + 100);
});
test('partage HAAG : dîme de 10 %, parts égales, reliquat à la guilde', () => {
  const s = split({ coins: { gp: 15 }, items: [{ value: 200, qty: 4 }] }, ['a', 'b', 'c']);
  assert.equal(s.totalCp, 81500);
  assert.equal(s.shareCp, Math.floor((81500 - 8150) / 3));
  assert.equal(s.shares.length, 3);
  assert.equal(s.titheCp + s.shareCp * 3, s.totalCp, 'rien ne se perd');
  assert.deepEqual(cpToCoins(s.shareCp), { gp: 244, sp: 5, cp: 0 });
  assert.equal(formatCoins(cpToCoins(24450)), '244 po 5 pa');
  assert.equal(formatCoins(cpToCoins(24450), 'en'), '244 gp 5 sp');
  assert.equal(split({ coins: { gp: 10 } }, []).titheCp, 1000, 'sans participants, tout va à la guilde');
  assert.equal(split({ coins: { gp: 10 } }, ['a', 'a']).shares.length, 1, 'doublons ignorés');
  assert.equal(split({ coins: { gp: 10 } }, ['a'], { tithe: 0 }).shareCp, 1000);
});
test('dettes : compensation minimale', () => {
  const b = balances([{ from: 'remy', to: 'julien', cp: 500 }, { from: 'julien', to: 'remy', cp: 200 }, { from: 'sarah', to: 'julien', cp: 100, settled: true }]);
  assert.deepEqual(b, [{ from: 'remy', to: 'julien', cp: 300 }]);
  assert.deepEqual(balances([{ from: 'a', to: 'b', cp: 100 }, { from: 'b', to: 'c', cp: 100 }]), [{ from: 'a', to: 'c', cp: 100 }]);
});

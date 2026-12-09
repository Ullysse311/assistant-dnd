// Trésor selon le FP : tranches, tirages bornés et reproductibles, objets magiques de la version de la campagne
// (raretés selon la tranche, ni artefact ni doublon), regroupement et passage au format « loot ».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BANDS, KINDS, bandOf, roll, poolOf, group, toLoot } from '../../web/src/views/_tresor-logic.js';

/** Générateur pseudo-aléatoire déterministe (mulberry32). */
const seeded = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const items = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-objets.json', import.meta.url), 'utf8'));
const avg = (band, kind, n = 300) => { const rng = seeded(7); let s = 0; for (let i = 0; i < n; i++) s += roll({ band, kind, items }, rng).total; return s / n; };

test('tranche de FP : nombres, fractions et bornes', () => {
  assert.equal(bandOf(0), '0-4'); assert.equal(bandOf('1/4'), '0-4'); assert.equal(bandOf(4), '0-4');
  assert.equal(bandOf(5), '5-10'); assert.equal(bandOf('10'), '5-10'); assert.equal(bandOf(11), '11-16');
  assert.equal(bandOf(16), '11-16'); assert.equal(bandOf(17), '17+'); assert.equal(bandOf(30), '17+'); assert.equal(bandOf('x'), '0-4');
});

test('tirage : même graine, même trésor ; valeurs entières et positives ; valeur moyenne croissante avec le FP', () => {
  assert.deepEqual(roll({ band: '5-10', kind: 'hoard', items }, seeded(42)), roll({ band: '5-10', kind: 'hoard', items }, seeded(42)));
  const rng = seeded(1);
  for (const band of BANDS) {
    for (const kind of KINDS) {
      for (let i = 0; i < 50; i++) {
        const t = roll({ band, kind, items, lang: i % 2 ? 'en' : 'fr' }, rng);
        assert.equal(t.band, band); assert.equal(t.kind, kind);
        for (const v of Object.values(t.coins)) assert.ok(Number.isInteger(v) && v >= 0);
        if (kind === 'individual') {
          assert.ok(Object.values(t.coins).some((v) => v > 0), 'un trésor individuel a toujours des pièces');
          assert.deepEqual([t.gems, t.art, t.magic], [[], [], []]);
        }
        for (const g of [...t.gems, ...t.art]) assert.ok(g.name && g.value > 0);
        assert.ok(t.total >= 0);
      }
    }
  }
  for (const kind of KINDS) {
    const means = BANDS.map((b) => avg(b, kind));
    for (let i = 1; i < means.length; i++) assert.ok(means[i] > means[i - 1] * 2, `${kind} : ${means.join(' < ')}`);
  }
  assert.ok(avg('0-4', 'hoard') > avg('0-4', 'individual') * 10, 'un magot vaut bien plus qu’une bourse');
});

test('objets magiques : raretés de la tranche, sans artefact ni doublon, contenu maison compris, rien sans objets', () => {
  const rng = seeded(3);
  const allowed = { '0-4': ['Common', 'Uncommon', 'Rare'], '5-10': ['Common', 'Uncommon', 'Rare', 'Very Rare'], '11-16': ['Uncommon', 'Rare', 'Very Rare', 'Legendary'], '17+': ['Rare', 'Very Rare', 'Legendary'] };
  let seen = 0;
  for (const band of BANDS) {
    for (let i = 0; i < 80; i++) {
      const t = roll({ band, kind: 'hoard', items }, rng);
      seen += t.magic.length;
      assert.equal(new Set(t.magic.map((x) => x.id)).size, t.magic.length, 'pas de doublon');
      for (const x of t.magic) {
        assert.ok(allowed[band].includes(x.rar), `${band} : ${x.rar}`);
        assert.ok(items.some((it) => it.id === x.id && it.n === x.n));
      }
    }
  }
  assert.ok(seen > 100, 'des objets magiques sortent');
  assert.ok(!Object.keys(poolOf(items)).some((r) => /artifact|varies/i.test(r)));
  // revue 2.10 : « Uncommon (+1) » compte comme Uncommon (Ammunition, +1, +2, +3 tirables) ; les raretés composées
  // restent écartées (chaque variante a sa fiche : Weapon +1, Shield +2…), sans doublon
  const pool = poolOf(items);
  assert.ok(Object.keys(pool).every((r) => ['Common', 'Uncommon', 'Rare', 'Very Rare', 'Legendary'].includes(r)), Object.keys(pool).join(', '));
  assert.deepEqual(['ammunition-1', 'ammunition-2', 'ammunition-3'].map((id) => Object.keys(pool).find((r) => pool[r].some((x) => x.id === id))), ['Uncommon', 'Rare', 'Very Rare']);
  assert.ok(!Object.values(pool).flat().some((x) => ['weapon', 'shield', 'armor', 'ammunition'].includes(x.id)), 'raretés composées écartées');
  assert.ok(pool.Uncommon.some((x) => x.id === 'weapon-1') && pool.Legendary.some((x) => x.id === 'armor-3'));
  // contenu maison seul : seuls ses objets sortent, marqués
  const hb = [{ id: 'hb-lame-de-givre', n: 'Frost Blade', fr: 'Lame de givre', rar: 'Uncommon', hb: true }, { id: 'hb-anneau', n: 'Ring of Echoes', rar: 'Rare', hb: true }];
  const got = new Set();
  for (let i = 0; i < 60; i++) for (const x of roll({ band: '5-10', kind: 'hoard', items: hb }, rng).magic) { got.add(x.id); assert.equal(x.hb, true); }
  assert.deepEqual([...got].sort(), ['hb-anneau', 'hb-lame-de-givre']);
  assert.deepEqual(roll({ band: '17+', kind: 'hoard', items: [] }, rng).magic, []);
});

test('regroupement et format « loot » : pièces non nulles, gemmes regroupées, objets magiques reliés au compendium', () => {
  assert.deepEqual(group([{ name: 'onyx', value: 50 }, { name: 'onyx', value: 50 }, { name: 'jade', value: 100 }]), [{ name: 'onyx', value: 50, qty: 2 }, { name: 'jade', value: 100, qty: 1 }]);
  const t = { band: '5-10', kind: 'hoard', coins: { pp: 0, gp: 120, ep: 0, sp: 30, cp: 0 }, gems: [{ name: 'onyx', value: 50 }, { name: 'onyx', value: 50 }], art: [{ name: 'a mask', value: 250 }], magic: [{ id: 'bag-of-holding', n: 'Bag of Holding', fr: 'Sac sans fond', rar: 'Uncommon' }], total: 573 };
  const loot = toLoot(t, (x) => `${x.fr} (${x.n})`);
  assert.deepEqual(loot.coins, { gp: 120, sp: 30 });
  assert.deepEqual(loot.items[0], { name: 'onyx', value: 50, qty: 2, carrier: 'guild', magic: false });
  assert.equal(loot.items[1].name, 'a mask');
  // 3.2 (VP27) : la rareté suit l'objet magique tiré (lueur du butin qui s'ouvre)
  assert.deepEqual(loot.items[2], { name: 'Sac sans fond (Bag of Holding)', value: 0, qty: 1, carrier: 'guild', magic: true, srd: { kind: 'objet', id: 'bag-of-holding' }, rarity: 'uncommon' });
  assert.equal(loot.settled, false);
});

test('gemmes et objets d’art : tables propres à chaque langue', () => {
  const rng = seeded(9);
  const fr = new Set(); const en = new Set();
  for (let i = 0; i < 200; i++) {
    for (const g of roll({ band: '11-16', kind: 'hoard', items, lang: 'fr' }, rng).art) fr.add(g.name);
    for (const g of roll({ band: '11-16', kind: 'hoard', items, lang: 'en' }, rng).art) en.add(g.name);
  }
  assert.ok(fr.size >= 8 && en.size >= 8);
  for (const n of en) assert.doesNotMatch(n, /[éèàçùœ]|\b(une?|des|de)\b/);
  for (const n of fr) assert.match(n, /^(un|une) /);
});

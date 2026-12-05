// Marchand (views/_marchand-logic.js) : ce que vend chaque boutique, prix (valeurs du SRD 5.2.1 pour la magie, plafond
// selon le lieu), tirage reproductible dans les quatre versions de règles, stock restant ; arguments d'achat (serveur).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SIZES, SHOPS, generateShop, equipShops, magicShops, magicCp, variantsOf, sellable, scrollCp, listCp, roundCp, costOf, remaining, stockValue, isConsumable } from '../../web/src/views/_marchand-logic.js';
import { seeded } from '../../web/src/views/_mj-tables.js';
import { buyArgs, costOf as serverCost } from '../../server/services/shops.js';
import { normalize } from '../../server/services/homebrew.js';

const ROOT = new URL('../../web/data/', import.meta.url);
const load = (rs, f) => JSON.parse(fs.readFileSync(new URL(rs ? `rulesets/${rs}/${f}` : f, ROOT), 'utf8'));
const data = (rs) => ({ equipment: load(rs, 'srd-equipement.json'), items: load(rs, 'srd-objets.json'), spells: load(rs, 'srd-sorts.json') });

test('ce que vend chaque boutique', () => {
  const eq = load(null, 'srd-equipement.json');
  const by = (id) => eq.find((x) => x.id === id);
  assert.deepEqual(equipShops(by('longsword')), ['smith']);
  assert.deepEqual(equipShops(by('arrows')).sort(), ['general', 'smith']);
  assert.ok(equipShops(by('component-pouch')).includes('arcane'));
  assert.ok(equipShops(by('healers-kit')).includes('alchemist'));
  assert.ok(equipShops(by('rope')).includes('general') && !equipShops(by('rope')).includes('smith'));
  assert.deepEqual(equipShops(by('spell-scroll-level-1')), [], 'les parchemins viennent des sorts');
  const srd51 = load('srd51', 'srd-equipement.json');
  assert.deepEqual(equipShops(srd51.find((x) => x.id === 'cow')), [], 'pas de bétail');
  const it = load(null, 'srd-objets.json');
  const mi = (id) => it.find((x) => x.id === id);
  const heal = variantsOf(mi('potions-of-healing'));
  assert.deepEqual(heal.map((v) => [v.id, v.fr, v.rar]), [['potion-of-healing', 'Potion de guérison', 'Common'], ['potion-of-healing-greater', 'Potion de guérison (supérieure)', 'Uncommon'],
    ['potion-of-healing-superior', 'Potion de guérison (excellente)', 'Rare'], ['potion-of-healing-supreme', 'Potion de guérison (suprême)', 'Very Rare']]);
  assert.deepEqual(magicShops(heal[0]), ['alchemist', 'general']);
  const weapon = variantsOf(mi('weapon-1-2-or-3') || it.find((x) => x.n === 'Weapon, +1, +2, or +3'));
  assert.deepEqual(weapon.map((v) => [v.n, v.fr, v.rar]), [['Weapon +1', 'Arme +1', 'Uncommon'], ['Weapon +2', 'Arme +2', 'Rare'], ['Weapon +3', 'Arme +3', 'Very Rare']]);
  assert.deepEqual(magicShops(weapon[0]), ['smith']);
  assert.ok(weapon.every((v) => v.parent));
  assert.ok(sellable(it).length > it.length - 13, 'variantes ajoutées, objets à rareté variable retirés');
  assert.deepEqual(magicShops(mi('bag-of-holding')), ['arcane']);
  assert.deepEqual(magicShops(it.find((x) => /^Rarity Varies/.test(x.rar))), [], 'rareté variable : pas en boutique');
  assert.deepEqual(magicShops(it.find((x) => x.rar === 'Artifact')), []);
});

test('prix : valeurs par rareté du SRD 5.2.1, consommables à moitié, parchemins au double du coût d’écriture', () => {
  const it = load(null, 'srd-objets.json');
  const mi = (id) => it.find((x) => x.id === id);
  const heal = variantsOf(mi('potions-of-healing'));
  assert.deepEqual(heal.map(magicCp), [5000, 20000, 200000, 2000000], 'potion courante : 50 po, comme dans l’équipement');
  assert.equal(load(null, 'srd-equipement.json').find((x) => x.id === 'potion-of-healing').q, 50);
  assert.equal(magicCp(mi('bag-of-holding')), 40000);
  assert.ok(isConsumable(heal[0]) && !isConsumable(mi('bag-of-holding')));
  assert.equal(scrollCp(0), 3000);
  assert.equal(scrollCp(1), 5000, '50 po, comme le parchemin de niveau 1 de l’équipement');
  assert.equal(scrollCp(3), 30000);
  assert.equal(listCp({ q: 5, u: 'sp' }), 50);
  assert.equal(listCp({ q: null }), null);
  assert.deepEqual([roundCp(1234), roundCp(123), roundCp(4.4)], [1200, 120, 4]);
  assert.deepEqual([costOf(1500), costOf(150), costOf(15)], [{ cost: 15, unit: 'gp' }, { cost: 15, unit: 'sp' }, { cost: 15, unit: 'cp' }]);
  assert.deepEqual(serverCost(2200), { cost: 22, unit: 'gp' });
});

test('tirage : reproductible, selon le lieu, dans les quatre versions de règles', () => {
  for (const rs of [null, 'srd51', 'a5e', 'bfrd']) {
    const d = data(rs);
    for (const size of SIZES) {
      for (const kind of SHOPS) {
        const a = generateShop({ ...d, size, kind, rng: seeded(11), lang: 'fr' });
        const b = generateShop({ ...d, size, kind, rng: seeded(11), lang: 'fr' });
        assert.deepEqual(a, b, 'même graine, même boutique');
        assert.ok(a.lines.length >= 3, `${rs} ${size} ${kind} : ${a.lines.length} articles`);
        for (const l of a.lines) {
          assert.ok(l.cp > 0 && l.qty >= 1 && l.args?.name && l.args.qty === undefined, JSON.stringify(l));
          if (l.k === 'equipement' && size === 'hamlet') assert.ok(l.cp <= 1000 * 1.2 + 10, `${l.id} trop cher pour un hameau`);
          if (l.k === 'objet' && size === 'town') assert.ok(['common', 'uncommon'].includes(l.rar), `${l.id} trop rare pour un bourg`);
        }
        assert.equal(new Set(a.lines.map((l) => `${l.k}:${l.id}`)).size, a.lines.length, 'pas de doublon');
      }
    }
  }
  const d = data(null);
  const arcane = generateShop({ ...d, size: 'metropolis', kind: 'arcane', rng: seeded(2), lang: 'en' });
  const scroll = arcane.lines.find((l) => l.k === 'scroll');
  assert.ok(scroll && /^Spell Scroll \(/.test(scroll.n) && /^Parchemin de sort \(/.test(scroll.fr) && scroll.ref.k === 'sort', JSON.stringify(scroll));
  assert.match(scroll.args.desc, /^(Cantrip|Level \d)/);
  const dear = generateShop({ ...d, size: 'city', kind: 'smith', markup: 'dear', rng: seeded(4) });
  const fair = generateShop({ ...d, size: 'city', kind: 'smith', markup: 'fair', rng: seeded(4) });
  assert.ok(stockValue(dear.lines) > stockValue(fair.lines), 'prix chers');
});

test('stock restant et arguments d’achat (serveur)', () => {
  assert.equal(remaining({ qty: 3, sold: [{ qty: 2 }] }), 1);
  assert.equal(remaining({ qty: 1, sold: [{ qty: 3 }] }), 0);
  assert.equal(remaining({ qty: null }), null);
  const line = { n: 'Rope', fr: 'Corde', cp: 110, args: { name: 'Corde', nameEn: 'Rope', cat: 'gear', bonuses: [{ target: 'ac', value: 5 }], entryId: 'x' } };
  assert.deepEqual(buyArgs(line, 3), { name: 'Corde', nameEn: 'Rope', cat: 'gear', qty: 3, cost: 33, unit: 'sp', value: 1.1 });
  // les objets maison au format du contenu maison sont acceptés par le tirage
  const hb = { ...normalize('equipement', { n: 'Mill Bread', fr: 'Pain du moulin', cat: ['Adventuring Gear'], q: 2, u: 'sp' }), id: 'hb-mill-bread' };
  assert.ok(equipShops(hb).includes('general'));
});

// Mise à l'échelle d'un monstre et FP estimé (views/_mj-scale.js) : repères tirés des monstres de chaque version de
// règles, estimation vérifiée sur les monstres eux-mêmes, mise à l'échelle cohérente et acceptée par le contenu maison.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CR_LIST, XP_BY_CR, pbOf, crIndex, crText, statsOf, actionDamage, benchmarks, estimateCr, hitDice, scaleDamage, scaleMonster } from '../../web/src/views/_mj-scale.js';
import { normalize } from '../../server/services/homebrew.js';

const ROOT = new URL('../../web/data/', import.meta.url);
const monsters = (rs) => JSON.parse(fs.readFileSync(new URL(rs ? `rulesets/${rs}/srd-monstres.json` : 'srd-monstres.json', ROOT), 'utf8'));
const RULESETS = [null, 'srd51', 'bfrd'];

test('échelle des FP, XP et bonus de maîtrise', () => {
  assert.equal(CR_LIST.length, 34);
  assert.deepEqual(CR_LIST.slice(0, 5), [0, 0.125, 0.25, 0.5, 1]);
  assert.equal(crIndex('1/4'), 2);
  assert.equal(crIndex(30), 33);
  assert.equal(crIndex(7), 10);
  assert.equal(crText(0.125), '1/8');
  assert.deepEqual([0, 1, 4, 5, 8, 9, 13, 17, 21, 25, 29, 30].map(pbOf), [2, 2, 2, 3, 3, 4, 5, 6, 7, 8, 9, 9]);
  assert.equal(XP_BY_CR[2], 450);
  assert.ok(CR_LIST.every((c) => XP_BY_CR[c] > 0));
});

test('lecture d’un bloc de statistiques (formats 2024 et 2014)', () => {
  const ogre = monsters().find((m) => m.id === 'ogre');
  assert.deepEqual(statsOf(ogre), { cr: 2, ac: 11, hp: 68, atk: 6, dc: null, dpr: 13 });
  const ogre51 = monsters('srd51').find((m) => m.id === 'ogre');
  assert.equal(statsOf(ogre51).atk, 6, 'format « +6 to hit »');
  assert.equal(actionDamage('Hit: 13 (1d10 + 8) Slashing damage plus 5 (2d4) Fire damage.'), 18);
  // Attaque multiple × meilleure attaque ; souffle à recharge pour moitié ; actions légendaires
  const dragon = monsters().find((m) => m.id === 'adult-red-dragon');
  const s = statsOf(dragon);
  assert.equal(s.atk, 14);
  assert.equal(s.dc, 21);
  assert.ok(s.dpr >= 18 * 3, `dégâts par round ${s.dpr}`);
});

test('repères : croissants avec le FP, pour chaque version de règles', () => {
  for (const rs of RULESETS) {
    const b = benchmarks(monsters(rs));
    for (const k of ['ac', 'hp', 'atk', 'dc', 'dpr']) {
      assert.equal(b[k].length, CR_LIST.length, `${rs} ${k}`);
      for (let i = 1; i < b[k].length; i++) assert.ok(b[k][i] >= b[k][i - 1], `${rs || 'srd52'} ${k} croissant au rang ${i}`);
    }
    // ordres de grandeur sains
    assert.ok(b.hp[4] > 15 && b.hp[4] < 45, `${rs} PV au FP 1 : ${b.hp[4]}`);
    assert.ok(b.hp[23] > 250 && b.hp[23] < 600, `${rs} PV au FP 20 : ${b.hp[23]}`);
    assert.ok(b.ac[4] >= 11 && b.ac[4] <= 14 && b.ac[33] >= 22, `${rs} CA`);
    assert.ok(b.dpr[23] > b.dpr[8] * 2, `${rs} dégâts`);
    assert.equal(benchmarks(monsters(rs)) === b, false, 'liste différente, calcul refait');
  }
  const list = monsters();
  assert.equal(benchmarks(list), benchmarks(list), 'mémorisé par liste');
});

test('FP estimé : proche du vrai FP des monstres de la version (à ±2 rangs pour au moins 85 %)', () => {
  for (const rs of RULESETS) {
    const list = monsters(rs);
    const b = benchmarks(list);
    let n = 0, ok2 = 0, ok1 = 0;
    for (const m of list) {
      const e = estimateCr(m, b);
      if (!e) continue;
      n++;
      const d = Math.abs(crIndex(e.cr) - crIndex(m.cr));
      if (d <= 2) ok2++;
      if (d <= 1) ok1++;
    }
    assert.ok(n > 300, `${rs} : ${n} monstres`);
    assert.ok(ok2 / n >= 0.85, `${rs || 'srd52'} : ${(100 * ok2 / n).toFixed(0)} % à ±2`);
    assert.ok(ok1 / n >= 0.65, `${rs || 'srd52'} : ${(100 * ok1 / n).toFixed(0)} % à ±1`);
  }
  // un monstre maison très résistant et faible en attaque : défense haute, attaque basse
  const b = benchmarks(monsters());
  const tank = { cr: 1, ac: 20, hp: 200, ac_: [['Slam', 'Melee Attack Roll: +3, reach 5 ft. Hit: 4 (1d4 + 2) Bludgeoning damage.']] };
  const e = estimateCr(tank, b);
  assert.ok(crIndex(e.def) > crIndex(e.off) + 6, JSON.stringify(e));
  assert.equal(estimateCr({ cr: 1, hp: 30 }, b).off, null, 'sans dégâts lisibles : défense seule');
  assert.equal(estimateCr({ cr: 1 }, b), null);
});

test('dés de vie et dégâts recalculés', () => {
  assert.deepEqual(hitDice(161, '8d10 + 24', 16), { hp: 161, hd: '19d10 + 57' });
  assert.deepEqual(hitDice(10, '2d6', 8), { hp: 10, hd: '4d6 − 4' });
  assert.deepEqual(hitDice(1, '1d4', 1), { hp: 2, hd: '1d4' }, 'Constitution très basse : dés seuls');
  assert.equal(scaleDamage('Hit: 13 (2d8 + 4) Bludgeoning damage.', 2), 'Hit: 26 (5d8 + 4) Bludgeoning damage.');
  assert.equal(scaleDamage('Hit: 13 (2d8 + 4) damage.', 2, 2), 'Hit: 24 (4d8 + 6) damage.', 'modificateur décalé comme l’attaque');
  assert.equal(scaleDamage('Failure: 59 (17d6) Fire damage.', 0.5), 'Failure: 28 (8d6) Fire damage.');
  assert.equal(scaleDamage('Hit: 3 (1d4 + 1) damage.', 0.2), 'Hit: 3 (1d4 + 1) damage.', 'au moins un dé');
});

test('mise à l’échelle : statistiques vers les repères du nouveau FP, fiche acceptée par le contenu maison', () => {
  const list = monsters();
  const b = benchmarks(list);
  const ogre = list.find((m) => m.id === 'ogre');
  const up = scaleMonster(ogre, 5, b, { n: 'Ogre (CR 5)', fr: 'Ogre (FP 5)' });
  assert.equal(up.data.cr, 5);
  assert.equal(up.data.xp, 1800);
  assert.equal(up.after.pb, 3);
  assert.ok(up.after.hp > ogre.hp * 1.8 && up.after.ac >= ogre.ac && up.after.atk > 6 && up.after.dpr > 13, JSON.stringify(up.after));
  assert.match(up.data.ac_[0][1], /^Melee Attack Roll: \+\d+, reach 5 ft\. Hit: \d+ \(\d+d8 \+ \d+\) Bludgeoning damage\.$/);
  assert.equal(up.data.n, 'Ogre (CR 5)');
  // vers le bas : un dragon adulte au FP 10
  const dragon = list.find((m) => m.id === 'adult-red-dragon');
  const down = scaleMonster(dragon, 10, b);
  assert.ok(down.after.hp < dragon.hp && down.after.atk < 14 && down.after.dc < 21 && down.after.dpr < down.before.dpr, JSON.stringify(down.after));
  assert.match(down.data.sk, /Perception \+\d+/);
  assert.notEqual(down.data.sk, dragon.sk, 'compétences suivent le bonus de maîtrise');
  // la fiche passe la validation du serveur, pour chaque monstre et quelques FP visés
  for (const m of list.filter((_, i) => i % 7 === 0)) {
    for (const cr of [0.25, 3, 11, 24]) {
      const r = scaleMonster(m, cr, b, { n: `${m.n} (CR ${crText(cr)})` });
      const v = normalize('monstre', r.data);
      assert.equal(v.cr, cr, m.id);
      assert.equal(v.xp, XP_BY_CR[cr], m.id);
      assert.ok(v.hp >= 1 && v.ac >= 1, m.id);
    }
  }
  // même FP : rien ne bouge (hors arrondis des dés de vie)
  const same = scaleMonster(ogre, 2, b);
  assert.equal(same.data.ac, ogre.ac);
  assert.equal(same.data.ac_[0][1], ogre.ac_[0][1]);
});

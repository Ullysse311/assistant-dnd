// Rencontres aléatoires : milieux déduits (nom, type, déplacements), fenêtres d'XP disjointes par difficulté, tirages
// dans le budget du groupe pour chaque version de règles, formes de rencontre, contenu maison et cas sans solution.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ENVIRONMENTS, DIFFICULTIES, MAX_CREATURES, habitatsOf, poolFor, windowOf, generate } from '../../web/src/views/_mj-random.js';
import { budgetTable, partyBudget, difficulty } from '../../web/src/views/_mj-enc.js';
import { RULESETS, RULESET_IDS } from '../../shared/rulesets.js';

const seeded = (seed) => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const read = (dir, f) => JSON.parse(fs.readFileSync(new URL(`../../web/data/${dir ? `${dir}/` : ''}${f}`, import.meta.url), 'utf8'));
const table = budgetTable(read('', 'srd-regles.json'));
const mons = read('', 'srd-monstres.json');
const byName = (n) => mons.find((m) => m.n === n);

test('milieux : déduits du nom, du type et des déplacements', () => {
  assert.ok(habitatsOf(byName('Adult Red Dragon')).has('mountain'));
  assert.ok(habitatsOf(byName('Adult White Dragon')).has('arctic'));
  assert.ok(habitatsOf(byName('Wolf')).has('forest'));
  assert.ok(habitatsOf(byName('Giant Shark')).has('underwater'));
  assert.ok(habitatsOf(byName('Gelatinous Cube')).has('dungeon'));
  assert.ok(habitatsOf({ n: 'Thing', ty: 'fiend', spd: '30 ft.' }).has('planar'), 'type par défaut');
  assert.ok(habitatsOf({ n: 'Glub', ty: 'beast', spd: '0 ft., Swim 40 ft.' }).has('underwater'), 'nageur sans vitesse au sol');
  assert.ok(habitatsOf({ n: 'Zork', ty: '' }).size >= 1, 'jamais aucun milieu');
  for (const env of ENVIRONMENTS) assert.ok(poolFor(mons, env).length >= 10, `${env} : assez de créatures`);
  assert.equal(poolFor(mons, 'any').length, mons.filter((m) => m.xp > 0).length);
  assert.equal(poolFor([{ id: 'x', n: 'Wolf', xp: 50, statsHidden: true }], 'any').length, 0, 'statistiques masquées : exclues');
});

test('fenêtres d’XP : disjointes, dans l’ordre, la plus haute au budget « High »', () => {
  const b = partyBudget(table, [3, 3, 3, 3]);
  const [l, m, h] = DIFFICULTIES.map((d) => windowOf(b, d));
  assert.ok(l[0] > 0 && l[1] === b.low && m[0] === b.low + 1 && m[1] === b.moderate && h[0] === b.moderate + 1 && h[1] === b.high);
  assert.equal(windowOf(null, 'low'), null);
});

for (const id of RULESET_IDS) {
  test(`tirages ${id} : chaque milieu, niveaux 1 à 20, trois difficultés, dans la fenêtre et au plus ${MAX_CREATURES} créatures`, () => {
    const list = read(RULESETS[id].data, 'srd-monstres.json');
    const byId = new Map(list.map((m) => [m.id, m]));
    const rng = seeded(11);
    let n = 0;
    for (const env of ENVIRONMENTS) {
      for (const lv of [1, 2, 4, 7, 11, 15, 20]) {
        const b = partyBudget(table, [lv, lv, lv, lv]);
        for (const d of DIFFICULTIES) {
          const r = generate({ monsters: list, env, budget: b, level: lv, difficulty: d }, rng);
          assert.ok(r, `${env} niveau ${lv} ${d} : un tirage`);
          const [lo, hi] = windowOf(b, d);
          const xp = r.lines.reduce((a, l) => a + l.count * byId.get(l.srd).xp, 0);
          assert.equal(xp, r.xp);
          assert.ok(xp >= lo && xp <= hi, `${env} ${lv} ${d} : ${xp} hors [${lo}, ${hi}]`);
          assert.equal(difficulty(xp, b), d === 'low' ? 'low' : d);
          assert.ok(r.lines.reduce((a, l) => a + l.count, 0) <= MAX_CREATURES);
          if (r.pattern === 'leader') {
            const [h1, h2] = r.lines.map((l) => habitatsOf(byId.get(l.srd)));
            assert.ok([...h2].some((e) => h1.has(e)), `${env} : la suite vit avec son chef`);
          }
          for (const l of r.lines) {
            const m = byId.get(l.srd);
            assert.ok(env === 'any' || habitatsOf(m).has(env), `${m.n} hors du milieu ${env}`);
            assert.ok(Number(m.cr) <= lv + 3, `${m.n} (FP ${m.cr}) trop fort pour le niveau ${lv}`);
            assert.deepEqual([l.name, l.hp, l.ac], [m.n, m.hp, m.ac]);
          }
          n++;
        }
      }
    }
    assert.equal(n, ENVIRONMENTS.length * 7 * 3);
  });
}

test('formes, reproductibilité, contenu maison, sans solution', () => {
  const b = partyBudget(table, [5, 5, 5, 5]);
  assert.deepEqual(generate({ monsters: mons, env: 'forest', budget: b, level: 5 }, seeded(5)), generate({ monsters: mons, env: 'forest', budget: b, level: 5 }, seeded(5)));
  const rng = seeded(8);
  const seen = new Set();
  for (let i = 0; i < 200; i++) seen.add(generate({ monsters: mons, env: 'any', budget: b, level: 5, difficulty: 'high' }, rng).pattern);
  assert.deepEqual([...seen].sort(), ['leader', 'pack', 'solo']);
  // contenu maison seul (marais) : ses créatures sortent
  const hb = [{ id: 'hb-bog', n: 'Bog Lurker', ty: 'monstrosity', spd: '20 ft., Swim 30 ft.', cr: 2, xp: 450, hp: 30, ac: 13 }, { id: 'hb-imp', n: 'Mire Imp', ty: 'fey', spd: '30 ft.', cr: 0.25, xp: 50, hp: 7, ac: 12 }];
  const r = generate({ monsters: hb, env: 'swamp', budget: partyBudget(table, [2, 2, 2, 2]), level: 2, difficulty: 'moderate' }, seeded(2));
  assert.ok(r && r.lines.every((l) => l.srd.startsWith('hb-')), JSON.stringify(r));
  assert.equal(generate({ monsters: hb, env: 'arctic', budget: b, level: 5 }, rng), null, 'aucune créature du milieu');
  assert.equal(generate({ monsters: mons, env: 'forest', budget: null, level: 5 }, rng), null, 'pas de budget : pas de tirage');
});

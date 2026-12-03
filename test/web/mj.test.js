// Équipe « MJ et organisation » : logique pure (générateurs hors ligne, armoiries, rencontres), sans navigateur
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KINDS, ENTRY_TYPE, generate, generateMany, seeded, TABLE_SIZES } from '../../web/src/views/_mj-tables.js';
import { armsSvg, normalize, tinctureClash, blazon, DEFAULT_ARMS, SHAPE_IDS, DIVISION_IDS, CHARGE_IDS, TINCTURE_IDS } from '../../web/src/views/_mj-arms.js';
import { indexMonsters, totalXp, creatureCount, budgetTable, partyBudget, difficulty, combatants, crLabel } from '../../web/src/views/_mj-enc.js';

const FRENCH = /[éèêàùçôîœ]|\b(le|la|les|des|une|pour|avec|qui|dans|sur)\b/i;

test('générateurs : chaque table produit des résultats complets dans les deux langues', () => {
  for (const kind of KINDS) {
    for (const lang of ['fr', 'en']) {
      const list = generateMany(kind, lang, 5, seeded(7));
      assert.equal(list.length, 5, `${kind}/${lang} : 5 résultats`);
      assert.equal(new Set(list.map((r) => r.title)).size, 5, 'titres distincts');
      for (const r of list) {
        assert.ok(r.title && r.body, `${kind}/${lang} : titre et texte`);
        assert.equal(r.type, ENTRY_TYPE[kind]);
        assert.ok(Array.isArray(r.data?.tags) && r.data.tags.includes('generated'));
      }
    }
  }
});

test('générateurs : l’anglais est natif (aucun français), le français est français', () => {
  const rng = seeded(42);
  for (let i = 0; i < 300; i++) {
    const kind = KINDS[i % KINDS.length];
    const en = generate(kind, 'en', rng);
    assert.ok(!FRENCH.test(`${en.title} ${en.body}`), `français dans l’anglais : ${en.title} — ${en.body}`);
  }
  const fr = generateMany('rumor', 'fr', 5, seeded(3)).map((r) => r.body).join(' ');
  assert.match(fr, /jure que/);
  const tav = generateMany('tavern', 'fr', 20, seeded(5)).map((r) => r.title);
  for (const t of tav) assert.match(t, /^(Au |À la |À l’)/, `enseigne accordée : ${t}`);
  // chaque langue a sa propre matière (pas une traduction mot à mot)
  assert.notDeepEqual(TABLE_SIZES.fr, {});
  assert.ok(TABLE_SIZES.en.surname >= 15 && TABLE_SIZES.fr.surname >= 15);
});

test('générateurs : reproductibles avec la même graine, variés sinon', () => {
  const a = generateMany('npc', 'en', 5, seeded(11)).map((r) => r.title);
  const b = generateMany('npc', 'en', 5, seeded(11)).map((r) => r.title);
  const c = generateMany('npc', 'en', 5, seeded(12)).map((r) => r.title);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  const rum = generate('rumor', 'en', seeded(1));
  assert.ok(['true', 'false', 'half'].includes(rum.data.truth));
  assert.match(rum.body, /GM only/);
});

test('armoiries : description validée (liste blanche), devise échappée', () => {
  const n = normalize({ shape: 'evil<script>', division: 'perPale', t1: 'gules', t2: 'nope', charge: 'key', t3: 'or', motto: '<img src=x onerror=alert(1)>   très   long '.repeat(3) });
  assert.equal(n.shape, DEFAULT_ARMS.shape);
  assert.equal(n.t2, DEFAULT_ARMS.t2);
  assert.ok(n.motto.length <= 40);
  const svg = armsSvg(n, { id: 'a"b', title: 'Tobin <3' });
  assert.ok(svg.startsWith('<svg'));
  assert.ok(!svg.includes('<img'), 'pas de balise injectée');
  assert.ok(svg.includes('&lt;img'), 'devise échappée');
  assert.ok(svg.includes('clip-path="url(#cl-ab)"'), 'identifiant nettoyé');
  assert.ok(svg.includes('Tobin &lt;3'));
  // toutes les combinaisons produisent un SVG
  for (const shape of SHAPE_IDS) for (const division of DIVISION_IDS) for (const charge of CHARGE_IDS) {
    const s = armsSvg({ shape, division, charge, t1: 'azure', t2: 'or', t3: 'argent' }, { id: 'x' });
    assert.ok(s.startsWith('<svg') && s.endsWith('</svg>'));
  }
  assert.equal(TINCTURE_IDS.length, 7);
});

test('armoiries : règle des émaux et blason en mots', () => {
  assert.equal(tinctureClash({ t1: 'azure', charge: 'mullet', t3: 'or' }), false, 'métal sur couleur');
  assert.equal(tinctureClash({ t1: 'azure', charge: 'mullet', t3: 'gules' }), true, 'couleur sur couleur');
  assert.equal(tinctureClash({ t1: 'or', charge: 'mullet', t3: 'argent' }), true, 'métal sur métal');
  assert.equal(tinctureClash({ t1: 'gules', division: 'fess', t2: 'argent', charge: 'mullet', t3: 'or' }), true, 'meuble sur la fasce');
  assert.equal(blazon({ t1: 'azure', division: 'perBend', t2: 'or', charge: 'mullet', t3: 'argent' }, 'en', { perBend: 'per bend', mullet: 'a mullet' }), 'Azure, per bend Or, a mullet Argent');
  assert.equal(blazon({ t1: 'vert', division: 'plain', charge: 'none' }, 'fr'), 'Sinople');
});

const MONS = [
  { id: 'wolf', n: 'Wolf', xp: 50, hp: 11, ac: 12, cr: 0.25, ab: [12, 15, 12, 3, 12, 6] },
  { id: 'giant-crab', n: 'Giant Crab', xp: 25, hp: 13, ac: 15, cr: 0.125, ab: [13, 13, 11, 1, 9, 3] },
];

test('rencontres : XP total, nombre de créatures, combattants numérotés avec initiative', () => {
  const byId = indexMonsters(MONS);
  const lines = [{ srd: 'wolf', name: 'Wolf', count: 3 }, { srd: 'giant-crab', name: 'Giant Crab', count: 2 }, { srd: null, name: 'Bandit chief', count: 1, xp: 450, hp: 30, ac: 14 }];
  assert.equal(totalXp(lines, byId), 3 * 50 + 2 * 25 + 450);
  assert.equal(creatureCount(lines), 6);
  const cs = combatants(lines, byId, () => 10, { hidden: true });
  assert.equal(cs.length, 6);
  assert.deepEqual(cs.slice(0, 3).map((c) => c.name), ['Wolf 1', 'Wolf 2', 'Wolf 3']);
  assert.equal(cs[0].init, 12, 'd20 (10) + DEX +2');
  assert.deepEqual(cs[0].hp, { current: 11, max: 11 });
  assert.equal(cs[0].srd.id, 'wolf');
  assert.ok(cs.every((c) => c.hidden && c.kind === 'npc'));
  assert.equal(cs[5].name, 'Bandit chief');
  assert.equal(crLabel(0.125), '1/8');
  assert.equal(crLabel(0.5), '1/2');
});

test('rencontres : pas de table de budget dans les données SRD locales → aucune difficulté inventée', () => {
  const rules = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-regles.json', import.meta.url)));
  const table = budgetTable(rules);
  if (table === null) {
    assert.equal(partyBudget(table, [4, 4, 4]), null);
    assert.equal(difficulty(500, null), null);
  } else {
    assert.ok(table[1] && table[20], 'table complète si elle est présente');
  }
  // si la table apparaît un jour, elle est lue telle quelle (valeurs fictives pour le test du lecteur)
  const sample = [{ id: 'xp-budget', n: 'XP Budget per Character', d: Array.from({ length: 20 }, (_, i) => `| ${i + 1} | ${(i + 1) * 10} | ${(i + 1) * 20} | ${(i + 1) * 30} |`).join('\n') }];
  const t2 = budgetTable(sample);
  assert.deepEqual(t2[3], { low: 30, moderate: 60, high: 90 });
  const b = partyBudget(t2, [3, 3]);
  assert.deepEqual(b, { low: 60, moderate: 120, high: 180 });
  assert.equal(difficulty(100, b), 'moderate');
  assert.equal(difficulty(200, b), 'beyond');
  // audit B7 : trois difficultés seulement dans le SRD (p. 201) ; une petite rencontre reste « faible »
  assert.equal(difficulty(10, b), 'low');
  assert.equal(difficulty(60, b), 'low');
  assert.equal(difficulty(61, b), 'moderate');
});

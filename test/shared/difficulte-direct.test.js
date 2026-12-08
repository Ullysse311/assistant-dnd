// 3.0 (lot 4, MJ9) : difficulté en direct, calcul pur (shared/difficulte-direct.js). Budget d'XP du SRD 5.2.1 lu dans
// ses données ; XP des monstres pondérée par leurs PV ; budget du groupe pondéré par ses PV et ses ressources ;
// suggestions seulement (rien d'appliqué) ; aucune catégorie inventée pour une version de règles sans table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { budgetTable } from '../../shared/encounters.js';
import { estimerEnDirect, ressourcesRestantes, etatPj } from '../../shared/difficulte-direct.js';
import * as R from '../../shared/rules/index.js';

const TABLE = budgetTable(JSON.parse(fs.readFileSync(new URL('../../web/data/srd-regles.json', import.meta.url), 'utf8')));
const pj = (id, o = {}) => ({ id, name: id, level: 5, hp: { current: 40, max: 40, temp: 0 }, ressources: 1, ...o });
const groupe = (o) => ['a', 'b', 'c', 'd'].map((id) => pj(id, o));
// 2 ogres (450 XP) + 4 gobelins (50 XP) + 1 worg (100 XP) = 1 200 ; + un chef (1 100) = 2 300
const monstres = () => [
  { id: 'o1', name: 'Ogre 1', srd: 'ogre', xp: 450, hp: { current: 68, max: 68 } },
  { id: 'o2', name: 'Ogre 2', srd: 'ogre', xp: 450, hp: { current: 68, max: 68 } },
  ...[1, 2, 3, 4].map((i) => ({ id: `g${i}`, name: `Gobelin ${i}`, srd: 'goblin-warrior', xp: 50, hp: { current: 10, max: 10 } })),
  { id: 'w', name: 'Worg', srd: 'worg', xp: 100, hp: { current: 26, max: 26 } },
  { id: 'chef', name: 'Chef', srd: 'hobgoblin-captain', xp: 1100, hp: { current: 58, max: 58 } },
];

test('la table du SRD 5.2.1 est lue (niveau 5 : 500 / 750 / 1 100 par personnage)', () => {
  assert.ok(TABLE);
  assert.deepEqual(TABLE[5], { low: 500, moderate: 750, high: 1100 });
});

test('au départ : même difficulté que la rencontre préparée, aucune suggestion', () => {
  const e = estimerEnDirect({ monstres: monstres(), pjs: groupe(), table: TABLE, round: 1 });
  assert.equal(e.methode, 'xp-budget');
  assert.deepEqual(e.budget.base, { low: 2000, moderate: 3000, high: 4400 });
  assert.equal(e.xp.depart, 2300);
  assert.equal(e.xp.restant, 2300);
  assert.equal(e.avant, 'moderate');
  assert.equal(e.maintenant, 'moderate');
  assert.equal(e.tendance, 'same');
  assert.deepEqual(e.suggestions, []);
});

test('groupe épuisé, monstres intacts : au-delà, retraite et monstre affaibli suggérés (jamais appliqués)', () => {
  const pjs = groupe({ hp: { current: 10, max: 40, temp: 0 }, ressources: 0.2 });
  pjs[3] = pj('d', { hp: { current: 0, max: 40, temp: 0 } });
  const e = estimerEnDirect({ monstres: monstres(), pjs, table: TABLE, round: 4 });
  assert.equal(e.groupe.aTerre, 1);
  assert.ok(e.groupe.etat < 0.25, String(e.groupe.etat));
  assert.equal(e.maintenant, 'beyond');
  assert.equal(e.tendance, 'harder');
  assert.equal(e.suggestions[0].kind, 'retraite');
  const a = e.suggestions.find((s) => s.kind === 'affaiblir');
  assert.equal(a.id, 'chef', 'le plus fort qui reste');
  assert.ok(a.pv > 0 && a.pv <= 57, 'jamais plus que ses PV moins un');
  // rien n'a changé dans les données reçues
  assert.equal(monstres()[7].hp.current, 58);
});

test('monstres presque vaincus au 3e round, groupe en forme : renfort suggéré avec un modèle déjà présent', () => {
  const m = monstres().map((x) => ({ ...x, hp: { ...x.hp, current: x.id === 'w' ? x.hp.current : 0 } }));
  const e = estimerEnDirect({ monstres: m, pjs: groupe(), table: TABLE, round: 3 });
  assert.equal(e.vaincus, 7);
  assert.equal(e.xp.restant, 100);
  assert.equal(e.maintenant, 'low');
  assert.equal(e.tendance, 'easier');
  const r = e.suggestions.find((s) => s.kind === 'renfort');
  assert.equal(r.xp, 2900, 'de quoi revenir au budget moyen');
  assert.equal(r.srd, 'worg');
  assert.equal(r.n, 29);
  // au 1er round, une rencontre faible (mais pas anodine) n'appelle pas encore de renfort ; anodine (moins de la moitié
  // du budget faible), si
  assert.deepEqual(estimerEnDirect({ monstres: monstres().slice(0, 6), pjs: groupe(), table: TABLE, round: 1 }).suggestions, []);
  assert.equal(estimerEnDirect({ monstres: monstres().slice(2, 6), pjs: groupe(), table: TABLE, round: 1 }).suggestions[0].kind, 'renfort');
});

test('XP pondérée par les PV ; monstre sans XP connue compté à part ; tous vaincus : faible, rien à suggérer', () => {
  const e = estimerEnDirect({ monstres: [{ id: 'o', name: 'Ogre', xp: 450, hp: { current: 34, max: 68 } }, { id: 'x', name: 'Bandit maison', xp: null, hp: { current: 11, max: 11 } }], pjs: groupe(), table: TABLE });
  assert.equal(e.xp.restant, 225);
  assert.equal(e.xp.inconnus, 1);
  const fin = estimerEnDirect({ monstres: [{ id: 'o', name: 'Ogre', xp: 450, hp: { current: 0, max: 68 } }], pjs: groupe(), table: TABLE, round: 5 });
  assert.equal(fin.maintenant, 'low');
  assert.deepEqual(fin.suggestions, []);
});

test('version de règles sans table : aucune catégorie inventée, seulement l’état du groupe', () => {
  const ok = estimerEnDirect({ monstres: monstres(), pjs: groupe(), table: null, round: 2 });
  assert.equal(ok.methode, null);
  assert.equal(ok.avant, null);
  assert.equal(ok.maintenant, null);
  assert.equal(ok.budget.base, null);
  assert.deepEqual(ok.suggestions, []);
  const down = estimerEnDirect({ monstres: monstres(), pjs: [pj('a', { down: true }), pj('b', { down: true }), pj('c')], table: null, round: 2 });
  assert.equal(down.suggestions[0].kind, 'retraite');
});

test('état d’un personnage : PV (temporaires compris) et ressources ; à terre = 0', () => {
  assert.equal(etatPj(pj('a')), 1);
  assert.equal(etatPj(pj('a', { hp: { current: 0, max: 40 } })), 0);
  assert.equal(etatPj(pj('a', { down: true })), 0);
  assert.equal(etatPj(pj('a', { hp: { current: 20, max: 40, temp: 0 }, ressources: null })), 0.5);
  assert.ok(Math.abs(etatPj(pj('a', { hp: { current: 20, max: 40, temp: 10 }, ressources: 0 })) - 0.65 * 0.75) < 1e-9);
});

test('ressources d’une fiche : emplacements pondérés par leur niveau, ressources de classe ; aucune : null', () => {
  const mage = R.newSheet({ name: 'M', species: 'human', classes: [{ id: 'wizard', level: 5 }], abilities: { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10 } });
  const plein = ressourcesRestantes(R.derive(mage));
  assert.ok(plein > 0.99, String(plein));
  mage.slots['3'].used = 2; mage.slots['1'].used = 4;
  const r = ressourcesRestantes(R.derive(mage));
  // emplacements : (0×1 + 3×2 + 0×3) / (4 + 6 + 6) = 0,375 ; ressources de classe pleines
  assert.ok(r < plein && r > 0.3, String(r));
  assert.equal(ressourcesRestantes({ slots: [], resources: [] }), null);
});

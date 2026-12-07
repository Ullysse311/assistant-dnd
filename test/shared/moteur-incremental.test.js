/* Moteur de règles incrémental (2.13, BK10) : derive() reprend une fiche déjà calculée et, après un geste, ne recalcule que
   les étapes qui lisent un champ changé. Équivalence exacte avec le calcul complet (deriveDirect) : fiches de démo, toutes
   les classes et sous-classes du niveau 1 à 20, multiclassage, toutes les versions de règles, fiches anciennes ou
   bizarres, avant et après une suite de gestes ; le résultat rendu est une copie ; aucune étape ne modifie la fiche. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';
import { tobin, SEED } from './fixtures/tobin.js';
import { moteurIncremental, egal } from '../../shared/rules/incremental.js';
import { impuretes, uid } from '../../shared/rules/util.js';

const { derive, deriveDirect, statsMoteur } = R;
const read = (r, f) => JSON.parse(fs.readFileSync(new URL(`../../web/data/rulesets/${r}/${f}`, import.meta.url), 'utf8'));
const AT = '2026-12-07T20:00:00.000Z';

/** derive (mémoire) = deriveDirect (calcul complet), au premier appel, repris, et après qu'un appelant a modifié le résultat. */
function equivalent(sheet, quoi) {
  const ref = deriveDirect(sheet);
  const a = derive(sheet);
  assert.deepStrictEqual(a, ref, quoi);
  assert.equal(JSON.stringify(a), JSON.stringify(ref), `${quoi} (ordre des clés)`);
  // l'appelant peut modifier ce qu'il reçoit : la mémoire n'en garde rien
  a.saves.str.bonus = 999; a.attacks.push({ faux: true }); a.hp.current = -5; delete a.skills;
  const b = derive(sheet);
  assert.deepStrictEqual(b, ref, `${quoi} (repris)`);
  assert.notEqual(b, a);
  return ref;
}

// ------------------------------------------------------------ corpus
const classes2024 = () => {
  const out = [];
  for (const [id, c] of Object.entries(R.CLASSES)) {
    const subs = Object.keys(c.subclasses || {});
    for (let l = 1; l <= 20; l++) {
      for (const sub of l >= 3 ? ['', ...subs] : ['']) { // sans sous-classe choisie, puis chaque sous-classe du SRD
        out.push([`${id} ${l} ${sub}`, R.newSheet({ name: 'Essai', species: ['dwarf', 'elf', 'halfling', 'orc', 'goliath', 'human'][l % 6], classes: [{ id, level: l, subclass: sub }],
          abilities: { str: 15, dex: 14, con: 13, int: 12, wis: 10, cha: 8 }, skills: { perception: 1, stealth: l > 10 ? 2 : 1 } })]);
      }
    }
  }
  return out;
};
const multiclasses = () => {
  const ids = Object.keys(R.CLASSES), out = [];
  for (const a of ids) for (const b of ids) {
    if (a === b) continue;
    for (const [la, lb] of [[1, 1], [10, 10], [17, 3], [3, 17]]) {
      out.push([`${a} ${la} / ${b} ${lb}`, R.newSheet({ name: 'Multi', species: 'human', classes: [{ id: a, level: la, subclass: Object.keys(R.CLASSES[a].subclasses || {})[0] || '' }, { id: b, level: lb }],
        abilities: { str: 13, dex: 13, con: 14, int: 13, wis: 13, cha: 13 } })]);
    }
  }
  return out;
};
const niveau20 = () => {
  const s = R.newSheet({ name: 'Banc', species: 'human', classes: [{ id: 'wizard', level: 10, subclass: 'evoker' }, { id: 'fighter', level: 6, subclass: 'champion' }, { id: 'cleric', level: 4, subclass: 'life-domain' }],
    abilities: { str: 14, dex: 14, con: 14, int: 18, wis: 14, cha: 10 } });
  for (let i = 0; i < 12; i++) s.inventory.push({ id: `objet-${i}`, name: `Objet ${i}`, qty: 1, weight: 1 });
  return s;
};
const classiques = () => {
  const out = [];
  for (const r of ['srd51', 'a5e', 'bfrd']) {
    const cat = R.classicCatalog(read(r, 'srd-classes.json'), { ruleset: r, spells: read(r, 'srd-sorts.json') });
    const sp = cat.species[0];
    for (const c of cat.classes) {
      for (const l of [1, 2, 3, 5, 8, 11, 14, 17, 20]) {
        out.push([`${r} ${c.id} ${l}`, R.newSheet({ name: 'Classique', ruleset: r, rules: R.rulesSnapshot(r, [c], sp), species: sp.id, classes: [{ id: c.id, level: l }],
          abilities: { str: 14, dex: 14, con: 14, int: 14, wis: 14, cha: 14 } })]);
      }
    }
  }
  return out;
};
const demo = () => {
  const hq = JSON.parse(fs.readFileSync(new URL('./fixtures/massbaf-hq.json', import.meta.url), 'utf8'));
  return [
    ['Tobin (démo)', tobin()],
    ['Tobin (graine brute)', R.migrateTobin(structuredClone(SEED.etat), SEED.fiche)],
    ['Mass Baf’ (démo)', R.newSheet({ name: 'Mass Baf’', class: 'monk', subclass: 'warrior-of-the-open-hand', species: 'orc', level: 4, hp: 31 })],
    ['Saz (démo)', R.newSheet({ name: 'Saz', class: 'druid', subclass: 'circle-of-the-shepherd', species: 'dwarf', level: 4, hp: 33 })],
    ['Mass Baf’ HQ', R.migrateTobin(hq.etat || hq, hq.fiche || {}, hq.inventaire || {})],
    ['niveau 20 multiclassé', niveau20()],
  ];
};
const bizarres = () => [
  ['vide', {}],
  ['null', null],
  ['suivi léger', { name: 'Gobelin', hp: 22, ac: 15 }],
  ['ancienne fiche partielle', { name: 'Ancien', classes: [{ id: 'fighter', level: 3 }], hp: { current: 12 } }],
  ['champ undefined (sans mémoire)', { ...niveau20(), notes: undefined }],
  ['NaN (sans mémoire)', { ...niveau20(), xp: NaN }],
  ['référence partagée (sans mémoire)', (() => { const s = niveau20(); s.weapons = s.inventory; return s; })()],
];

test('équivalence : chaque classe et sous-classe du SRD 5.2.1, niveaux 1 à 20', () => {
  const corpus = classes2024();
  assert.ok(corpus.length >= 12 * (2 + 18 * 2), `${corpus.length} fiches`);
  for (const [quoi, s] of corpus) equivalent(s, quoi);
});

test('équivalence : multiclassage (toutes les paires de classes, quatre répartitions)', () => {
  for (const [quoi, s] of multiclasses()) equivalent(s, quoi);
});

test('équivalence : versions de règles de 2014 (SRD 5.1, A5E, BFRD), chaque classe', () => {
  const corpus = classiques();
  assert.ok(corpus.length >= 3 * 9 * 9, `${corpus.length} fiches`);
  for (const [quoi, s] of corpus) equivalent(s, quoi);
});

test('équivalence : fiches de démo, fiches anciennes ou bizarres (repli sans mémoire quand la fiche n’est pas du JSON exact)', () => {
  for (const [quoi, s] of [...demo(), ...bizarres()]) equivalent(s, quoi);
  const avant = statsMoteur.sansMemoire;
  derive({ ...niveau20(), notes: undefined });
  assert.equal(statsMoteur.sansMemoire, avant + 1, 'undefined : calcul complet, comme avant la 2.13');
});

/** Suite de gestes (comme à la table) : après chacun, équivalence ; renvoie les étapes reprises. */
function gestes(depart, suite, quoi) {
  let s = depart;
  const reprises0 = statsMoteur.etapesReprises;
  equivalent(s, `${quoi} : départ`);
  for (const [action, args] of suite) {
    let r;
    try { r = R.apply(s, action, args, { lang: 'fr', now: AT }); } catch (e) { if (e instanceof R.RuleError) continue; throw e; }
    s = r.sheet;
    equivalent(s, `${quoi} : après ${action} ${JSON.stringify(args)}`);
  }
  return statsMoteur.etapesReprises - reprises0;
}
const SUITE = [
  ['damage', { amount: 7 }], ['condition', { id: 'poisoned' }], ['tempHp', { amount: 5 }], ['damage', { amount: 9, type: 'fire' }],
  ['heal', { amount: 4 }], ['exhaustion', { delta: 1 }], ['useSlot', { level: 1 }], ['condition', { id: 'poisoned', on: false }],
  ['money', { amount: 25, unit: 'gp' }], ['itemAdd', { name: 'Corde', nameEn: 'Rope', qty: 1 }], ['inspiration', { on: true }],
  ['combatStart', {}], ['combatRound', {}], ['effectAdd', { name: 'Bénédiction', rounds: 10 }], ['combatEnd', {}],
  ['xp', { amount: 300, reason: 'gobelins' }], ['shortRest', { count: 1, rolls: [4] }], ['longRest', {}], ['exhaustion', { value: 0 }],
  ['bonus', { op: 'add', target: 'ac', value: 1, label: 'Anneau', source: 'item' }], ['setHp', { value: 1 }], ['damage', { amount: 3 }],
  ['deathSave', { result: 'success' }], ['revive', { hp: 1 }],
];

test('équivalence avant et après une suite de gestes (démo, niveau 20 multiclassé, classes, version de 2014)', () => {
  let reprises = 0;
  for (const [quoi, s] of demo()) reprises += gestes(s, SUITE, quoi);
  for (const [quoi, s] of classes2024().filter((_, i) => i % 37 === 0)) reprises += gestes(s, SUITE, quoi);
  for (const [quoi, s] of classiques().filter((_, i) => i % 11 === 0)) reprises += gestes(s, SUITE, quoi);
  assert.ok(reprises > 100, `le calcul reprend des étapes après un geste (${reprises} étapes reprises)`);
});

test('incrémental : après des dégâts, seules les étapes qui lisent les PV sont recalculées', () => {
  const s = niveau20();
  derive(s);
  const c0 = statsMoteur.etapesCalculees, r0 = statsMoteur.etapesReprises;
  const t = R.apply(s, 'damage', { amount: 5 }, { now: AT }).sheet;
  equivalent(t, 'dégâts');
  const calculees = statsMoteur.etapesCalculees - c0, reprises = statsMoteur.etapesReprises - r0;
  assert.ok(calculees >= 1 && calculees <= 2, `${calculees} étape(s) recalculée(s)`);
  assert.ok(reprises >= 8, `${reprises} étapes reprises`);
  // la même fiche, de nouveau : reprise entière, aucune étape
  const p0 = statsMoteur.reprises, c1 = statsMoteur.etapesCalculees;
  derive(t);
  assert.equal(statsMoteur.reprises, p0 + 1);
  assert.equal(statsMoteur.etapesCalculees, c1);
});

test('aucune étape ne modifie la fiche complétée (calcul sur une fiche gelée), pour tout le corpus', () => {
  for (const [quoi, s] of [...demo(), ...classes2024().filter((_, i) => i % 5 === 0), ...multiclasses().filter((_, i) => i % 9 === 0), ...classiques()]) {
    assert.doesNotThrow(() => deriveDirect(s, { geler: true }), quoi);
  }
});

test('règles d’une fiche classique : reprise du résultat = règles inscrites de nouveau (comme le calcul complet)', () => {
  const cat = R.classicCatalog(read('srd51', 'srd-classes.json'), { ruleset: 'srd51', spells: read('srd51', 'srd-sorts.json') });
  const wiz = cat.classes.find((c) => c.base === 'wizard');
  const a = R.newSheet({ name: 'A', ruleset: 'srd51', rules: R.rulesSnapshot('srd51', [wiz]), classes: [{ id: wiz.id, level: 5 }] });
  const autre = structuredClone(a.rules);
  autre.classes[wiz.id].hd = 4; // même identifiant, autre définition (contenu maison d'une autre campagne)
  const b = { ...structuredClone(a), name: 'B', rules: autre };
  derive(a); derive(b);
  assert.equal(R.getClass(wiz.id).hd, 4);
  equivalent(a, 'A repris');
  assert.equal(R.getClass(wiz.id).hd, wiz.hd, 'les règles de A sont de nouveau celles qui comptent');
});

test('un tirage pendant le calcul (objet sans identifiant) : rien n’est gardé, comme avant chaque appel tire de nouveaux identifiants', () => {
  const s = { ...niveau20(), inventory: [{ name: 'Sans identifiant', qty: 1 }] };
  const n0 = statsMoteur.reprises;
  const ids = new Set([derive(s), derive(s), derive(s)].map((d) => JSON.stringify(d)));
  assert.equal(statsMoteur.reprises, n0, 'jamais repris');
  assert.ok(ids.size >= 1);
});

test('API inchangée pour les appelants : derive(fiche) seule, fiche d’entrée intacte, mémoire coupable pour les tests', () => {
  assert.equal(R.derive.length, 1);
  const s = niveau20();
  const avant = JSON.stringify(s);
  derive(s); derive(s);
  assert.equal(JSON.stringify(s), avant);
  const etait = R.memoireMoteur(false);
  const n = statsMoteur.sansMemoire;
  assert.deepStrictEqual(derive(s), deriveDirect(s));
  assert.equal(statsMoteur.sansMemoire, n + 1);
  R.memoireMoteur(etait);
  // les helpers exacts
  assert.equal(R.cleExacte({ a: 1, b: [true, 'x', null] }), '{"a":1,"b":[true,"x",null]}');
  for (const v of [undefined, { a: undefined }, { a: NaN }, { a: -0 }, [1, , 3], new Date(0), { f() {} }]) assert.equal(R.cleExacte(v), null); // eslint-disable-line no-sparse-arrays
  const commun = { x: 1 };
  const c = R.copieExacte({ a: commun, b: commun, u: undefined });
  assert.equal(c.a, c.b, 'référence partagée gardée partagée');
  assert.notEqual(c.a, commun);
  assert.ok(Object.hasOwn(c, 'u'));
});

test('moteur générique : étapes reprises selon les champs lus, résultat d’un calcul impur copié quand même', () => {
  const calculs = { a: 0, b: 0 };
  const m = moteurIncremental({
    preparer: (e, copie) => copie ?? structuredClone(e),
    etapes: [
      { nom: 'a', f: (s) => { calculs.a++; return { somme: s.x + s.y, liste: [s.x] }; } },
      { nom: 'b', f: (s) => { calculs.b++; return s.tag ? uid() : s.z * 2; } },
    ],
    assembler: (s, r) => ({ a: r.a, b: r.b, z: s.z }),
  });
  assert.deepStrictEqual(m.calculer({ x: 1, y: 2, z: 3 }), { a: { somme: 3, liste: [1] }, b: 6, z: 3 });
  assert.deepStrictEqual(m.calculer({ x: 1, y: 2, z: 4 }), { a: { somme: 3, liste: [1] }, b: 8, z: 4 });
  assert.deepStrictEqual(calculs, { a: 1, b: 2 }, 'a ne lit ni z : reprise');
  m.calculer({ x: 1, y: 2, z: 4 });
  assert.deepStrictEqual(calculs, { a: 1, b: 2 }, 'même entrée : résultat entier repris');
  const i0 = impuretes();
  const r1 = m.calculer({ x: 1, y: 2, z: 4, tag: true });
  assert.ok(impuretes() > i0, 'uid() compte un tirage');
  r1.a.liste.push(99); // l'appelant modifie un résultat qui contient une étape gardée
  assert.deepStrictEqual(m.calculer({ x: 1, y: 2, z: 5 }).a, { somme: 3, liste: [1] }, 'la mémoire n’en garde rien');
  assert.deepStrictEqual(m.direct({ x: 2, y: 2, z: 1 }), { a: { somme: 4, liste: [2] }, b: 2, z: 1 });
  m.vider();
  const n = calculs.a;
  m.calculer({ x: 1, y: 2, z: 3 });
  assert.equal(calculs.a, n + 1, 'mémoire vidée');
  // égalité exacte
  assert.equal(egal(0, -0), false);
  assert.equal(egal(NaN, NaN), true);
  assert.equal(egal({ a: 1, b: 2 }, { b: 2, a: 1 }), false, 'ordre des clés');
  assert.equal(egal([1, , 3], [1, undefined, 3]), false); // eslint-disable-line no-sparse-arrays
  assert.equal(egal({ a: [1, { b: 'x' }] }, { a: [1, { b: 'x' }] }), true);
  assert.equal(egal(new Date(0), new Date(0)), false, 'objet qui n’est pas simple : égal à lui seul');
});

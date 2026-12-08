// Journal de la fiche et du combat (3.1, BK4), logique pure de shared/journal.js : différence exacte (rejouer, remonter,
// aller-retour sur des fiches tirées au hasard avec une graine), empreinte, faits d'un geste, jalons, comparaison de
// deux moments, bilan d'un combat (une fois par coup, annulé ignoré, droits du lecteur, pas de « dégât infligé » à
// soi-même), lignes nouvelles du journal borné d'un combat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as J from '../../shared/journal.js';

/** Hasard reproductible (mulberry32). */
function hasard(graine) {
  let a = graine >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Valeur JSON tirée au hasard (profondeur bornée). */
function valeur(r, prof = 0) {
  const x = r();
  if (prof > 3 || x < 0.35) return [null, true, false, 0, 1, -3, 2.5, 'a', 'é', ''][Math.floor(r() * 10)];
  if (x < 0.65) return Array.from({ length: Math.floor(r() * 4) }, () => valeur(r, prof + 1));
  const o = {};
  for (let i = 0; i < Math.floor(r() * 5); i++) o['k' + Math.floor(r() * 6)] = valeur(r, prof + 1);
  return o;
}
/** Variante d'une valeur : quelques changements (ajout, retrait, remplacement, liste rallongée). */
function muter(r, v, prof = 0) {
  if (prof > 3 || r() < 0.2) return valeur(r, prof);
  if (Array.isArray(v)) {
    const out = v.map((x) => (r() < 0.3 ? muter(r, x, prof + 1) : x));
    if (r() < 0.2) out.push(valeur(r, prof + 1));
    if (r() < 0.15 && out.length) out.splice(Math.floor(r() * out.length), 1);
    return out;
  }
  if (v && typeof v === 'object') {
    const out = { ...v };
    for (const k of Object.keys(out)) { if (r() < 0.2) delete out[k]; else if (r() < 0.3) out[k] = muter(r, out[k], prof + 1); }
    if (r() < 0.3) out['n' + Math.floor(r() * 4)] = valeur(r, prof + 1);
    return out;
  }
  return valeur(r, prof);
}

test('différence exacte : rejouer donne l’après, remonter donne l’avant (500 paires tirées, graine affichée)', () => {
  const graine = 20261208;
  const r = hasard(graine);
  for (let i = 0; i < 500; i++) {
    const a = { hp: { current: 10, max: 12 }, inventory: [{ id: 'x', qty: 1 }], extra: valeur(r) };
    const b = muter(r, a);
    const ops = J.diffFiche(a, b);
    assert.ok(J.egal(J.appliquer(a, ops), b), `graine ${graine}, paire ${i} : rejouer`);
    assert.ok(J.egal(J.defaire(b, ops), a), `graine ${graine}, paire ${i} : remonter`);
    assert.ok(J.egal(J.appliquer(J.defaire(b, ops), ops), b), `graine ${graine}, paire ${i} : aller-retour`);
  }
});

test('différence exacte : cas précis (clé ajoutée, retirée, liste de longueur différente, racine remplacée)', () => {
  assert.deepEqual(J.diffFiche({ a: 1 }, { a: 1 }), []);
  assert.deepEqual(J.diffFiche({ a: 1, b: 2 }, { a: 1, c: 3 }), [{ p: ['b'], a: 2 }, { p: ['c'], b: 3 }]);
  assert.deepEqual(J.diffFiche({ l: [1, 2] }, { l: [1, 3] }), [{ p: ['l', 1], a: 2, b: 3 }]);
  assert.deepEqual(J.diffFiche({ l: [1, 2] }, { l: [1] }), [{ p: ['l'], a: [1, 2], b: [1] }], 'longueur différente : liste remplacée');
  assert.deepEqual(J.diffFiche(1, { a: 1 }), [{ p: [], a: 1, b: { a: 1 } }]);
  assert.deepEqual(J.diffFiche({ x: { y: 1 } }, { x: null }), [{ p: ['x'], a: { y: 1 }, b: null }]);
  // l'ordre des clés n'est pas une différence
  assert.deepEqual(J.diffFiche({ a: 1, b: 2 }, { b: 2, a: 1 }), []);
  assert.ok(J.egal({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }));
  assert.ok(!J.egal({ a: 1 }, { a: 1, b: undefined }));
  assert.ok(!J.egal([1], { 0: 1 }));
  // rejouer ne touche pas l'original
  const a = { l: [1] };
  J.appliquer(a, [{ p: ['l', 0], a: 1, b: 2 }]);
  assert.deepEqual(a, { l: [1] });
  // chemin vers un objet absent : créé ; retrait dans une liste
  assert.deepEqual(J.appliquer({}, [{ p: ['x', 'y'], b: 1 }]), { x: { y: 1 } });
  assert.deepEqual(J.appliquer({ l: [1, 2] }, [{ p: ['l', 0], a: 1 }]), { l: [2] });
  assert.equal(J.copie(undefined), undefined);
});

test('empreinte : stable, sensible au moindre caractère, longueur comprise', () => {
  assert.equal(J.empreinte('abc'), J.empreinte('abc'));
  assert.notEqual(J.empreinte('abc'), J.empreinte('abd'));
  assert.notEqual(J.empreinte('ab'), J.empreinte('abc'));
  assert.match(J.empreinte(''), /^0\./);
  assert.equal(J.empreinte(null), J.empreinte(''));
});

test('faits d’un geste et jalons : niveau, PV max (bonus compris), objets, sorts, dons, XP ; les PV seuls ne sont pas un jalon', () => {
  const a = { classes: [{ id: 'fighter', level: 3 }], hp: { current: 20, max: 28, temp: 0 }, inventory: [{ id: 'i1', name: 'Torche' }], spells: [], feats: ['alert'], xp: 900 };
  const b = { classes: [{ id: 'fighter', level: 4 }], hp: { current: 25, max: 34, temp: 5 }, hpMaxBonus: 2, inventory: [{ id: 'i2', name: 'Corde', nameEn: 'Rope' }, { id: 'u', name: 'Objet inconnu', unidentified: true }], spells: [{ id: 'bless', name: 'Bless' }], feats: [{ id: 'tough' }], xp: 2700 };
  const f = J.faitsFiche(a, b);
  assert.deepEqual(f.niv, [3, 4]);
  assert.deepEqual(f.pvMax, [28, 36]);
  assert.deepEqual(f.pv, [20, 25]);
  assert.deepEqual(f.tmp, [0, 5]);
  assert.deepEqual(f.obj, { plus: [{ id: 'i2', n: 'Corde', en: 'Rope' }, { id: 'u', n: 'Objet inconnu', inconnu: true }], moins: [{ id: 'i1', n: 'Torche' }] });
  assert.deepEqual(f.sorts, { plus: [{ id: 'bless', n: 'Bless' }] });
  assert.deepEqual(f.dons, { plus: [{ id: 'tough', n: 'tough' }], moins: [{ id: 'alert', n: 'alert' }] });
  assert.deepEqual(f.xp, [900, 2700]);
  assert.ok(J.estJalon(f));
  assert.deepEqual(J.faitsFiche(a, a), {});
  assert.ok(!J.estJalon({ pv: [20, 10] }), 'un coup reçu n’est pas un jalon');
  assert.ok(!J.estJalon({ xp: [0, 100] }));
  assert.ok(J.estJalon({}, 'identified'));
  assert.ok(J.estJalon({}, 'created'));
  assert.equal(J.niveauDe({ level: 5 }), 5);
  assert.equal(J.niveauDe({ classes: [{ level: 2 }, { level: 3 }] }), 5);
  assert.equal(J.niveauDe(null), 0);
});

test('comparer deux moments : classes, sous-classe, caractéristiques, objets, argent, valeurs calculées si le moteur répond', () => {
  const a = { classes: [{ id: 'fighter', level: 3 }, { id: 'rogue', level: 1 }], hp: { current: 10, max: 28 }, abilities: { str: 14 }, inventory: [{ id: 't', name: 'Torche' }], money: { gp: 1, sp: 5 }, xp: 10 };
  const b = { classes: [{ id: 'fighter', level: 4, subclass: 'champion' }, { id: 'wizard', level: 1 }], hp: { current: 12, max: 36 }, abilities: { str: 16 }, inventory: [{ id: 'c', name: 'Corde' }], money: { gp: 2 }, xp: 10 };
  const c = J.comparerFiches(a, b);
  const k = c.map((x) => x.k);
  assert.deepEqual(k, ['niv', 'classe', 'classe', 'pvMax', 'carac', 'obj+', 'obj-', 'argent', 'pv']);
  assert.deepEqual(c[1], { k: 'classe', id: 'fighter', a: 3, b: 4, sub: 'champion' });
  assert.deepEqual(c[2], { k: 'classe', id: 'wizard', a: 0, b: 1 });
  assert.deepEqual(c.find((x) => x.k === 'argent'), { k: 'argent', a: 150, b: 200 });
  // le moteur (derive) donne PV max et CA calculés ; une erreur du moteur retombe sur les valeurs enregistrées
  const calc = (s) => ({ hp: { max: s.hp.max + 4 }, ac: s.abilities.str > 15 ? 17 : 15 });
  const d = J.comparerFiches(a, b, calc);
  assert.deepEqual(d.find((x) => x.k === 'pvMax'), { k: 'pvMax', a: 32, b: 40 });
  assert.deepEqual(d.find((x) => x.k === 'ca'), { k: 'ca', a: 15, b: 17 });
  const e = J.comparerFiches(a, b, () => { throw new Error('moteur'); });
  assert.ok(!e.some((x) => x.k === 'ca'));
  assert.deepEqual(J.comparerFiches(a, a), []);
});

test('bilan d’un combat : chaque coup une fois, infligé au combattant dont c’était le tour, annulé ignoré, lignes secrètes et fiches cachées selon le lecteur', () => {
  const tourGob = { id: 'g1', name: 'Gobelin' };
  const tourPc = { id: 'p1', name: 'Garance', characterId: 'pc1' };
  const combat = [
    { id: 1, diff: { tour: tourPc, lignes: [{ code: 'hp', p: { name: 'Gobelin', delta: -9 } }] } },
    { id: 2, diff: { tour: tourGob, lignes: [{ code: 'atk', p: { name: 'Loup', target: 'Garance', delta: -4 } }] } },
    { id: 3, diff: { tour: tourGob, lignes: [{ code: 'hp', p: { name: 'Gobelin', delta: -2 }, secret: true }] } },
    { id: 4, diff: { tour: tourGob, lignes: [{ code: 'hp', p: { name: 'Gobelin', delta: -3 } }] } }, // pendant son propre tour
    { id: 5, diff: { tour: tourPc, lignes: [{ code: 'hp', p: { name: 'Gobelin', delta: 5 } }, { code: 'turn', p: { name: 'Gobelin' } }] } },
  ];
  const fiches = [
    { id: 10, characterId: 'pc1', nom: 'Garance', faits: { pv: [30, 23] }, tour: tourGob },
    { id: 11, characterId: 'pc1', nom: 'Garance', faits: { pv: [23, 26] }, tour: tourGob },
    { id: 12, characterId: 'pc1', nom: 'Garance', faits: { pv: [26, 20] }, tour: tourGob, annule: true },
    { id: 13, characterId: 'pc1', nom: 'Garance', faits: { tmp: [5, 2] }, tour: tourGob, source: 'Piège' },
  ];
  const r = J.bilanCombat({ combat, fiches, voit: (l) => !l.secret });
  const row = (n) => r.combattants.find((x) => x.nom === n);
  assert.deepEqual([row('Gobelin').infliges, row('Gobelin').recus, row('Gobelin').soins], [7, 12, 5], 'pas d’infligé à soi-même, la ligne secrète ne compte pas');
  assert.deepEqual([row('Garance').infliges, row('Garance').recus, row('Garance').soins, row('Garance').characterId], [9, 14, 3, 'pc1']);
  assert.deepEqual([row('Loup').infliges, row('Piège').infliges], [4, 3]);
  assert.deepEqual(r.total, { recus: 26, infliges: 23, soins: 8 }, 'les 3 PV que le gobelin se fait pendant son tour ne sont infligés par personne');
  // le MJ voit la ligne secrète ; un lecteur qui ne voit pas la fiche de Garance n'a pas ses PV
  assert.equal(J.bilanCombat({ combat, fiches }).combattants.find((x) => x.nom === 'Gobelin').recus, 14);
  const sansFiche = J.bilanCombat({ combat, fiches, voitFiche: () => false });
  assert.equal(sansFiche.combattants.find((x) => x.nom === 'Garance').recus, 4, 'seule l’attaque du journal du combat reste');
  assert.deepEqual(J.bilanCombat({}), { combattants: [], total: { recus: 0, infliges: 0, soins: 0 } });
});

test('lignes nouvelles du journal d’un combat (borné à 200 lignes) : la suite après la dernière ligne connue', () => {
  const L = (n) => ({ code: 'turn', p: { n } });
  assert.deepEqual(J.lignesNouvelles([], [L(1), L(2)]), [L(1), L(2)]);
  assert.deepEqual(J.lignesNouvelles([L(1), L(2)], [L(1), L(2), L(3)]), [L(3)]);
  // le début du journal a été coupé
  assert.deepEqual(J.lignesNouvelles([L(1), L(2), L(3)], [L(2), L(3), L(4), L(5)]), [L(4), L(5)]);
  // une ligne identique répétée : on vérifie ce qui précède
  assert.deepEqual(J.lignesNouvelles([L(1), L(9), L(2)], [L(1), L(9), L(2), L(9), L(2)]), [L(9), L(2)]);
});

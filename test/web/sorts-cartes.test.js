/* Sorts en cartes (3.1, lot 5, chantier fiche-sac-sorts, JO2) : école et motif, portée en tranches (filtre), gemme qui
   s'éteint au lancement, préparer en glissant (geste) et refus du moteur au-delà du maximum préparable. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../../shared/rules/index.js';
import { spellBookModel } from '../../web/src/views/_perso-logic.js';
import {
  ECOLES, ecoleDe, motifEcole, MOTIFS_ECOLES, porteeDe, filtrePortee, PORTEES, gemmeEteinte, gestePreparation, preparable,
  jeuEtReserve, vueSorts, retenirVueSorts,
} from '../../web/src/views/_sorts-cartes-logic.js';

const LIB = JSON.parse(fs.readFileSync(new URL('../../web/data/srd-sorts.json', import.meta.url), 'utf8'));
const sp = (id) => LIB.find((x) => x.id === id);
const ap = (s, a, args) => R.apply(s, a, args, { lang: 'fr', now: '2026-12-08T20:00:00.000Z' });
const memoire = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

test('école : clé du motif depuis le nom anglais ou français (SRD 5.2.1, 5.1, A5E) ; un motif dessiné par école', () => {
  assert.equal(ecoleDe({ school: 'Evocation' }), 'evocation');
  assert.equal(ecoleDe({ school: '', schoolFr: 'Invocation' }), 'conjuration');
  assert.equal(ecoleDe({ schoolFr: 'Nécromancie' }), 'necromancy');
  assert.equal(ecoleDe({ school: 'Transformation' }), 'transformation');
  assert.equal(ecoleDe({ school: 'Chronurgy' }), '');
  for (const k of [...ECOLES, '']) {
    assert.ok(MOTIFS_ECOLES.includes(k), k);
    assert.match(motifEcole(k), /^<svg class="fsc-motif-svg" viewBox="0 0 48 48" focusable="false" aria-hidden="true"><(path|circle)/);
  }
  assert.equal(motifEcole('inconnue'), motifEcole(''), 'motif générique');
  // toutes les écoles des trois versions de règles ont leur motif
  for (const f of ['srd-sorts.json', 'rulesets/srd51/srd-sorts.json', 'rulesets/a5e/srd-sorts.json']) {
    const lib = JSON.parse(fs.readFileSync(new URL(`../../web/data/${f}`, import.meta.url), 'utf8'));
    for (const r of lib) assert.ok(ecoleDe({ school: r.sch, schoolFr: r.schfr }), `${f} : ${r.id} (${r.sch})`);
  }
});

test('portée : tranches sans recouvrement, en pieds, en mètres ou en miles ; filtre', () => {
  const cas = { Self: 'self', 'Self (15-foot cone)': 'self', Personnelle: 'self', Touch: 'touch', Contact: 'touch', '5 feet': 'near', '30 feet': 'near', '9 m': 'near',
    '60 feet': 'mid', '120 feet': 'mid', '36 m': 'mid', '150 feet': 'far', '1 mile': 'far', Sight: 'far', Unlimited: 'far', Special: '', '': '' };
  for (const [r, k] of Object.entries(cas)) assert.equal(porteeDe(r), k, r);
  const l = ['Self', 'Touch', '30 feet', '60 feet', '300 feet', 'Special'].map((rng, i) => ({ id: `s${i}`, rng }));
  assert.deepEqual(filtrePortee(l, 'mid').map((v) => v.rng), ['60 feet']);
  assert.deepEqual(filtrePortee(l, 'touch').map((v) => v.rng), ['Touch']);
  assert.equal(filtrePortee(l, 'all').length, 6);
  assert.equal(filtrePortee(l, 'n’importe').length, 6, 'valeur inconnue : pas de filtre');
  assert.deepEqual(PORTEES, ['self', 'touch', 'near', 'mid', 'far']);
  // chaque sort du SRD 5.2.1 sauf « Special » tombe dans une tranche
  assert.deepEqual(LIB.filter((r) => !porteeDe(r.rng)).map((r) => r.rng), ['Special']);
});

test('gemme qui s’éteint : emplacement dépensé au lancement (niveau, rang), pacte ; rien pour un sort mineur', () => {
  let s = R.newSheet({ name: 'M', classes: [{ id: 'wizard', level: 3 }], abilities: { int: 16 } });
  s = ap(s, 'spellAdd', { spell: sp('magic-missile'), classId: 'wizard' }).sheet;
  s = ap(s, 'spellPrepare', { id: 'magic-missile' }).sheet;
  s = ap(s, 'spellAdd', { spell: sp('fire-bolt'), classId: 'wizard' }).sheet;
  const d0 = R.derive(s);
  const s1 = ap(s, 'cast', { id: 'magic-missile', level: 1 }).sheet;
  const g = gemmeEteinte(d0, R.derive(s1));
  assert.deepEqual(g, { kind: 'slot', level: 1, index: 3, max: 4 }, 'quatre emplacements de niveau 1 : la quatrième gemme s’éteint');
  const s2 = ap(s1, 'cast', { id: 'magic-missile', level: 2 }).sheet;
  assert.deepEqual(gemmeEteinte(R.derive(s1), R.derive(s2)), { kind: 'slot', level: 2, index: 1, max: 2 });
  assert.equal(gemmeEteinte(R.derive(s2), R.derive(ap(s2, 'cast', { id: 'fire-bolt' }).sheet)), null, 'sort mineur');
  // magie de pacte
  let k = R.newSheet({ name: 'K', classes: [{ id: 'warlock', level: 2 }], abilities: { cha: 16 } });
  k = ap(k, 'spellAdd', { spell: sp('hex'), classId: 'warlock', prepared: true }).sheet;
  const k0 = R.derive(k);
  const k1 = R.derive(ap(k, 'cast', { id: 'hex', pact: true }).sheet);
  assert.deepEqual(gemmeEteinte(k0, k1), { kind: 'pact', level: 1, index: 1, max: 2 });
});

test('préparer en glissant : geste selon la zone, sorts qui ne se préparent pas ; refusé par le moteur au-delà du maximum', () => {
  let s = R.newSheet({ name: 'C', classes: [{ id: 'cleric', level: 1 }], abilities: { wis: 16 } });
  for (const id of ['bless', 'cure-wounds', 'guiding-bolt', 'shield-of-faith']) s = ap(s, 'spellAdd', { spell: sp(id), classId: 'cleric', prepared: true }).sheet;
  s = ap(s, 'spellAdd', { spell: sp('healing-word'), classId: 'cleric' }).sheet;
  s = ap(s, 'spellAdd', { spell: sp('guidance'), classId: 'cleric' }).sheet;
  const m = spellBookModel(s, LIB);
  const g = m.classes[0];
  const { jeu, reserve } = jeuEtReserve(g);
  assert.deepEqual(jeu.map((v) => v.id).sort(), ['bless', 'cure-wounds', 'guidance', 'guiding-bolt', 'shield-of-faith']);
  assert.deepEqual(reserve.map((v) => v.id), ['healing-word']);
  const hw = reserve[0];
  const bless = jeu.find((v) => v.id === 'bless');
  const guidance = jeu.find((v) => v.id === 'guidance');
  assert.deepEqual(gestePreparation(hw, 'cleric', 'on'), { on: true });
  assert.equal(gestePreparation(hw, 'cleric', 'off'), null, 'déjà en réserve');
  assert.deepEqual(gestePreparation(bless, 'cleric', 'off'), { on: false });
  assert.equal(gestePreparation(guidance, 'cleric', 'off'), null, 'un sort mineur ne se prépare pas');
  assert.equal(preparable({ ...hw, ghost: true }, 'cleric'), false, 'toujours préparé');
  assert.equal(preparable(hw, ''), false, 'hors classe');
  // le geste « on » d'une carte lâchée sur le jeu plein : le moteur refuse (sur l'appareil comme sur le serveur)
  assert.equal(g.status.prepared.count, g.status.prepared.max);
  assert.throws(() => ap(s, 'spellPrepare', { id: hw.id, classId: 'cleric', ...gestePreparation(hw, 'cleric', 'on') }), (e) => e.code === 'prepared-full' && /4 sorts préparés sur 4/.test(e.message));
  // une place libérée (carte glissée vers la réserve), la carte entre
  const s2 = ap(s, 'spellPrepare', { id: 'bless', classId: 'cleric', ...gestePreparation(bless, 'cleric', 'off') }).sheet;
  assert.equal(ap(s2, 'spellPrepare', { id: hw.id, classId: 'cleric', on: true }).d, '4/4');
});

test('vue des sorts retenue sur l’appareil (liste par défaut)', () => {
  const st = memoire();
  assert.equal(vueSorts(st), 'liste');
  retenirVueSorts('cartes', st);
  assert.equal(vueSorts(st), 'cartes');
  retenirVueSorts('n’importe', st);
  assert.equal(vueSorts(st), 'liste');
  assert.equal(vueSorts({ getItem: () => { throw new Error('refusé'); } }), 'liste');
});

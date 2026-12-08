// Dés animés : file des cartes de l'écran de table (plusieurs jets presque simultanés, priorités, jets d'un même joueur
// dans l'ordre, jets trop anciens), disposition de la grille et mentions d'une carte (views/_des-logic.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createRollQueue, priorityOf, durationOf, layoutFor, badgesOf, cardOfResult, isFresh, MAX_VISIBLE, STALE_MS, MIN_SHOW_MS, MAX_WAIT,
} from '../../web/src/views/_des-logic.js';
import texts from '../../web/src/i18n/parts/des.js';
// 3.1 (lot 5, heros-prestige) : les textes de l'atelier et de la boîte à dés (dz.box.*, dz.ws.*…) sont dans leur propre fichier
import textsPrestige from '../../web/src/i18n/parts/heros-prestige.js';

let n = 0;
/** Jet de l'écran de table (forme renvoyée par GET /api/display/:jeton/dice). */
const R = (who, o = {}) => ({ id: `r${++n}`, who: { key: who, name: who }, nature: 'roll', faces: [{ f: 20, v: 10 }], total: 10, ...o });
const ids = (step) => step.visible.map((c) => c.roll.id);

test('priorités et durées : critique d’abord et plus longtemps, puis attaque / sauvegarde / initiative / mort', () => {
  assert.equal(priorityOf({ crit: true, nature: 'damage' }), 3);
  assert.equal(priorityOf({ fumble: true }), 3);
  for (const nature of ['attack', 'save', 'init', 'death']) assert.equal(priorityOf({ nature }), 2, nature);
  for (const nature of ['damage', 'skill', 'check', 'roll', 'heal']) assert.equal(priorityOf({ nature }), 1, nature);
  assert.equal(durationOf({}, 6), 6000);
  assert.equal(durationOf({ crit: true }, 6), 9000);
  assert.equal(durationOf({ faces: new Array(8).fill({ f: 6, v: 1 }) }, 6), 7000, 'plus de 6 dés : +1 s');
  assert.equal(durationOf({}, 99), 15000); assert.equal(durationOf({}, 1), 3000); assert.equal(durationOf({}, 'x'), 6000);
});

test('deux joueurs presque en même temps : deux cartes distinctes côte à côte, chacune sa durée', () => {
  const q = createRollQueue({ size: 'm', duration: 6 });
  const a = R('julien'), b = R('sarah');
  assert.equal(q.push(a, { at: 0 }), 'queued');
  assert.equal(q.push(b, { at: 40 }), 'queued');
  const s = q.step(50);
  assert.deepEqual(ids(s), [a.id, b.id]);
  assert.equal(s.changed, true);
  assert.equal(s.nextAt, 50 + 6000);
  assert.equal(q.step(100).changed, false, 'rien de nouveau');
  assert.deepEqual(ids(q.step(6049)), [a.id, b.id]);
  assert.deepEqual(ids(q.step(6050)), [], 'retirées après la durée du MJ');
  assert.equal(q.step(6100).nextAt, null);
});

test('au plus N cartes à la fois selon la taille ; les suivantes attendent leur tour', () => {
  assert.deepEqual(MAX_VISIBLE, { s: 6, m: 4, l: 2 });
  const q = createRollQueue({ size: 'm', duration: 5 });
  const rolls = ['a', 'b', 'c', 'd', 'e', 'f'].map((w) => R(w));
  rolls.forEach((r, i) => q.push(r, { at: i }));
  assert.deepEqual(ids(q.step(10)), rolls.slice(0, 4).map((r) => r.id));
  assert.deepEqual(q.waiting.map((r) => r.id), rolls.slice(4).map((r) => r.id));
  // les quatre premières partent ensemble : les deux suivantes prennent la place
  assert.deepEqual(ids(q.step(5010)), rolls.slice(4).map((r) => r.id));
  q.configure({ size: 'l' });
  rolls.slice(0, 3).forEach((r) => q.push({ ...r, id: r.id + 'b' }));
  q.clear();
  assert.deepEqual(ids(q.step(6000)), []);
});

test('places limitées : critique, puis attaque, puis le reste (ordre d’arrivée à priorité égale)', () => {
  const q = createRollQueue({ size: 'l' });
  const low = R('a', { nature: 'damage' }), low2 = R('b', { nature: 'skill' }), atk = R('c', { nature: 'attack' }), crit = R('d', { nature: 'attack', crit: true });
  for (const r of [low, low2, atk, crit]) q.push(r, { at: 0 });
  assert.deepEqual(ids(q.step(1)), [crit.id, atk.id]);
  assert.deepEqual(q.waiting.map((r) => r.id), [low.id, low2.id]);
});

test('jets d’un même joueur : dans l’ordre, le suivant remplace le premier à la même place, une fois lu', () => {
  const q = createRollQueue({ size: 'm', duration: 8 });
  const atk = R('julien', { nature: 'attack' }), dmg = R('julien', { nature: 'damage' }), other = R('sarah');
  q.push(atk, { at: 0 }); q.push(dmg, { at: 10 }); q.push(other, { at: 20 });
  const s1 = q.step(30);
  assert.deepEqual(ids(s1), [atk.id, other.id], 'une seule carte par joueur à la fois');
  assert.equal(s1.nextAt, 30 + MIN_SHOW_MS, 'revu quand la carte du joueur a été assez lue');
  assert.deepEqual(ids(q.step(30 + MIN_SHOW_MS - 1)), [atk.id, other.id]);
  const s2 = q.step(30 + MIN_SHOW_MS);
  assert.deepEqual(ids(s2), [dmg.id, other.id], 'même place, jet suivant');
  assert.equal(s2.visible[0].shownAt, 30 + MIN_SHOW_MS);
  // même un critique d'un même joueur ne passe pas devant son jet précédent
  const q2 = createRollQueue({ size: 'm' });
  const first = R('noah'), crit = R('noah', { crit: true });
  q2.push(first, { at: 0 }); q2.push(crit, { at: 1 });
  assert.deepEqual(ids(q2.step(2)), [first.id]);
});

test('doublons, jets déjà connus et jets trop anciens : jamais animés', () => {
  const q = createRollQueue();
  const a = R('a');
  assert.equal(q.push(a), 'queued');
  assert.equal(q.push(a), 'dup');
  assert.equal(q.push({ who: { key: 'x' } }), 'dup', 'sans identifiant');
  const old = R('b');
  q.markSeen([old.id]);
  assert.equal(q.push(old), 'dup', 'déjà là au chargement de l’écran');
  assert.equal(q.push(R('c'), { age: STALE_MS + 1 }), 'stale');
  assert.equal(q.push(R('d'), { age: STALE_MS }), 'queued');
  assert.equal(isFresh({ at: '2026-12-05T20:00:00.000Z' }, '2026-12-05T20:00:10.000Z'), true);
  assert.equal(isFresh({ at: '2026-12-05T20:00:00.000Z' }, '2026-12-05T20:00:30.000Z'), false);
  assert.equal(isFresh({}, '2026-12-05T20:00:30.000Z'), false);
});

test('file trop longue : les jets les moins prioritaires et les plus anciens passent directement à l’historique', () => {
  const q = createRollQueue({ size: 'l' });
  const crits = [R('k1', { crit: true }), R('k2', { fumble: true })];
  const lows = Array.from({ length: MAX_WAIT + 4 }, (_, i) => R(`p${i}`, { nature: 'damage' }));
  for (const r of [...lows.slice(0, 5), ...crits, ...lows.slice(5)]) q.push(r);
  assert.equal(q.waiting.length, MAX_WAIT);
  const w = q.waiting.map((r) => r.id);
  for (const c of crits) assert.ok(w.includes(c.id), 'un critique n’est jamais écarté au profit d’un jet ordinaire');
  assert.ok(!w.includes(lows[0].id) && w.includes(lows.at(-1).id), 'les plus anciens partent d’abord');
});

test('grille : colonnes selon le nombre de cartes et la taille, jamais l’une sur l’autre', () => {
  assert.deepEqual(layoutFor(0), { cols: 1, rows: 0 });
  assert.deepEqual(layoutFor(1), { cols: 1, rows: 1 });
  assert.deepEqual(layoutFor(2, 'm'), { cols: 2, rows: 1 });
  assert.deepEqual(layoutFor(3, 'm'), { cols: 3, rows: 1 });
  assert.deepEqual(layoutFor(4, 'm'), { cols: 2, rows: 2 });
  assert.deepEqual(layoutFor(4, 's'), { cols: 4, rows: 1 });
  assert.deepEqual(layoutFor(6, 's'), { cols: 3, rows: 2 });
  assert.deepEqual(layoutFor(2, 'l'), { cols: 2, rows: 1 });
  for (const size of ['s', 'm', 'l']) {
    for (let k = 1; k <= MAX_VISIBLE[size]; k++) {
      const L = layoutFor(k, size);
      assert.ok(L.cols * L.rows >= k && L.rows <= 2, `${size} ${k} : ${JSON.stringify(L)}`);
    }
  }
});

test('mentions d’une carte : critique ou 20 naturel, échec critique ou 1 naturel, avantage / désavantage, vrais dés', () => {
  assert.deepEqual(badgesOf({ crit: true, nat20: true, adv: true }), ['crit', 'adv']);
  assert.deepEqual(badgesOf({ nat20: true }), ['nat20']);
  assert.deepEqual(badgesOf({ fumble: true, nat1: true, dis: true, physical: true }), ['fumble', 'dis', 'physical']);
  assert.deepEqual(badgesOf({ nat1: true }), ['nat1']);
  assert.deepEqual(badgesOf({ adv: true, dis: true }), [], 'avantage et désavantage s’annulent');
  const c = cardOfResult({ id: 'x', total: 14, adv: true, dis: true, nat20: true, label: 'Essai' }, { faces: [{ f: 20, v: 20 }], nature: 'skill' });
  assert.equal(c.adv, false); assert.equal(c.dis, false); assert.equal(c.nature, 'skill'); assert.equal(c.who.key, 'me');
  assert.match(cardOfResult({}).id, /^local-/);
});

test('textes des dés animés : mêmes clés en français et en anglais, aucun mot français en anglais', () => {
  const F = { ...texts.fr, ...textsPrestige.fr }, E = { ...texts.en, ...textsPrestige.en };
  assert.deepEqual(Object.keys(F).sort(), Object.keys(E).sort());
  const FRENCH = /[éèêàùçœ]|\b(le|la|les|des|du|une?|et|ou|dés|jets?|carte|écran)\b/i;
  for (const [k, v] of Object.entries(E)) {
    const txt = typeof v === 'string' ? v : Object.values(v).join(' ');
    assert.ok(!FRENCH.test(txt), `${k} : ${txt}`);
  }
  // le calque et la carte n'utilisent que des clés qui existent
  const src = ['_des-fx.js', '_des-reglages.js', '_mj-tv.js'].map((f) => fs.readFileSync(new URL(`../../web/src/views/${f}`, import.meta.url), 'utf8')).join('\n');
  for (const m of src.matchAll(/\bt[h]?\('(dz\.[\w.]+)'/g)) {
    if (m[1].endsWith('.')) continue; // clé composée (« dz.style. » + matière) : vérifiée ci-dessous
    assert.ok(m[1] in F, `clé manquante : ${m[1]}`);
  }
  for (const k of ['style.solid', 'style.marble', 'style.pearl', 'style.metal', 'style.glass', 'style.starry', 'ink.auto', 'ink.light', 'ink.dark', 'ink.gold', 'tv.size.s', 'tv.size.m', 'tv.size.l']) assert.ok(`dz.${k}` in F, k);
});

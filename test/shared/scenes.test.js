// 2.9 (M10) : logique pure de la conduite de séance en scènes (shared/scenes.js) : plan propre, modification qui garde
// l'état de jeu, gestes de conduite (scène suivante, temps passé, indices trouvés, ordre), glissement vers la soirée
// suivante, où chaque indice peut apparaître.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanPlan, cleanScene, mergeEdit, applyOp, slipPlan, totals, spentNow, unplayed, nextTodo, cluePlaces, foundClues, placeClue,
  linksOf, allLinks, newSceneId, fmtSpent, LIMITS,
} from '../../shared/scenes.js';

const ID = (c) => c.repeat(12);
const T0 = '2026-12-05T20:00:00.000Z';
const at = (min) => new Date(Date.parse(T0) + min * 60000).toISOString();
const plan = () => cleanPlan({
  scenes: [
    { id: 'saaa', title: 'La taverne', place: ID('p'), npcs: [ID('n'), ID('n'), 'mauvais'], clues: [ID('c')], minutes: 30 },
    { id: 'sbbb', title: 'Le pont', encounters: [ID('e')], handouts: [ID('h')], minutes: 45 },
    { id: 'sccc', title: 'La crypte', clues: [ID('d')], minutes: 60 },
  ],
  clues: [ID('f')],
});

test('cleanPlan : bornes, doublons et liens invalides retirés, une seule scène en cours', () => {
  const p = plan();
  assert.equal(p.v, 1);
  assert.equal(p.status, 'draft');
  assert.deepEqual(p.scenes[0].npcs, [ID('n')]);
  assert.equal(p.scenes[0].place, ID('p'));
  assert.equal(p.scenes[1].status, 'todo');
  const two = cleanPlan({ current: 'sbbb', scenes: [{ id: 'saaa', status: 'live', startedAt: T0 }, { id: 'sbbb', status: 'live', startedAt: T0 }, { id: 'saaa', title: 'doublon' }] });
  assert.equal(two.scenes.length, 2);
  assert.equal(two.current, 'sbbb');
  assert.deepEqual(two.scenes.map((s) => s.status), ['todo', 'live']);
  assert.equal(cleanPlan(null).scenes.length, 0);
  assert.equal(cleanPlan({ scenes: Array.from({ length: 60 }, (_, i) => ({ id: `s${String(i).padStart(4, '0')}` })) }).scenes.length, LIMITS.scenes);
  assert.equal(cleanScene({ id: 'X!' }), null);
  const s = cleanScene({ id: 'sabc', title: '  Un\u0007   titre  ', minutes: 9999, notes: 'a\r\nb', status: 'played', startedAt: T0 });
  assert.deepEqual([s.title, s.minutes, s.notes, s.startedAt], ['Un titre', LIMITS.minutes, 'a\nb', null]);
  assert.ok(/^s[a-z0-9]{9}$/.test(newSceneId()));
  assert.deepEqual([...linksOf(p).clues].sort(), [ID('c'), ID('d'), ID('f')].sort());
  assert.equal(allLinks(p).size, 7);
});

test('mergeEdit : l’éditeur change l’ordre et les champs, jamais l’état de jeu', () => {
  let p = applyOp(plan(), 'start', { scene: 'saaa' }, T0).data;
  p = applyOp(p, 'next', {}, at(20)).data; // la taverne jouée (20 min), le pont en cours
  const edited = mergeEdit(p, {
    scenes: [
      { id: 'sccc', title: 'La crypte (révisée)', status: 'played', spent: 9999 },
      { id: 'sbbb', title: 'Le pont' },
      { title: 'Nouvelle scène', minutes: 15 },
    ],
    clues: [ID('f'), ID('g')],
  });
  assert.deepEqual(edited.scenes.map((s) => s.title), ['La crypte (révisée)', 'Le pont', 'Nouvelle scène']);
  assert.equal(edited.scenes[0].status, 'todo', 'statut envoyé par le client ignoré');
  assert.equal(edited.scenes[0].spent, 0);
  assert.equal(edited.scenes[1].status, 'live');
  assert.equal(edited.current, 'sbbb');
  assert.ok(edited.scenes[2].id && edited.scenes[2].status === 'todo');
  assert.deepEqual(edited.clues, [ID('f'), ID('g')]);
  // la scène en cours retirée : plus de scène en cours
  const gone = mergeEdit(p, { scenes: [{ id: 'saaa', title: 'La taverne' }] });
  assert.equal(gone.current, null);
  assert.equal(gone.scenes[0].status, 'played');
  assert.equal(gone.scenes[0].spent, 1200);
});

test('conduite : commencer, scène suivante, temps passé, passer, remettre, clore', () => {
  let r = applyOp(plan(), 'next', {}, T0);
  assert.equal(r.ok, true);
  let p = r.data;
  assert.equal(p.current, 'saaa');
  assert.equal(p.status, 'live');
  assert.equal(p.startedAt, T0);
  assert.equal(spentNow(p.scenes[0], at(10)), 600);
  p = applyOp(p, 'skip', { scene: 'sbbb' }, at(5)).data;
  assert.equal(nextTodo(p, 'saaa').id, 'sccc');
  p = applyOp(p, 'next', {}, at(25)).data;
  assert.deepEqual(p.scenes.map((s) => s.status), ['played', 'skipped', 'live']);
  assert.equal(p.scenes[0].spent, 1500);
  assert.equal(p.scenes[0].playedAt, at(25));
  // « commencer » une autre scène : la scène en cours est jouée
  p = applyOp(p, 'start', { scene: 'sbbb' }, at(40)).data;
  assert.equal(p.current, 'sbbb');
  assert.equal(p.scenes[2].status, 'played');
  assert.equal(p.scenes[2].spent, 900);
  p = applyOp(p, 'reset', { scene: 'sbbb' }, at(50)).data;
  assert.equal(p.current, null);
  assert.equal(p.scenes[1].status, 'todo');
  assert.equal(p.scenes[1].spent, 600, 'le temps passé reste');
  const t = totals(p, at(50));
  assert.deepEqual([t.count, t.planned, t.played, t.todo, t.spent, t.clues], [3, 135, 2, 1, 1500 + 600 + 900, 3]);
  p = applyOp(p, 'start', { scene: 'sbbb' }, at(60)).data;
  p = applyOp(p, 'close', {}, at(70)).data;
  assert.equal(p.status, 'closed');
  assert.equal(p.scenes[1].status, 'played');
  assert.equal(applyOp(p, 'next', {}, at(71)).error, 'closed');
  assert.equal(applyOp(p, 'reopen', {}, at(72)).data.status, 'live');
  assert.equal(applyOp(plan(), 'start', { scene: 'snone' }).error, 'no_scene');
  assert.equal(applyOp(plan(), 'fly').error, 'bad_op');
  // plus rien à jouer : « suivante » termine la scène en cours sans en ouvrir d'autre
  let q = applyOp(plan(), 'start', { scene: 'sccc' }, T0).data;
  q = applyOp(q, 'played', { scene: 'saaa' }, T0).data;
  q = applyOp(q, 'played', { scene: 'sbbb' }, T0).data;
  q = applyOp(q, 'next', {}, at(5)).data;
  assert.equal(q.current, null);
  assert.equal(applyOp(q, 'next', {}, at(6)).changed, false);
});

test('indices trouvés : une fois par plan, dans sa scène ou parmi les indices du plan', () => {
  let p = applyOp(plan(), 'found', { clue: ID('c'), scene: 'saaa' }, T0).data;
  assert.deepEqual(p.found, [{ id: ID('c'), scene: 'saaa', at: T0 }]);
  assert.equal(applyOp(p, 'found', { clue: ID('c') }).changed, false);
  p = applyOp(p, 'found', { clue: ID('f') }, at(1)).data;
  assert.equal(p.found[1].scene, null);
  assert.equal(applyOp(p, 'found', { clue: ID('z') }).error, 'no_clue', 'indice étranger au plan');
  p = applyOp(p, 'found', { clue: ID('c'), on: false }).data;
  assert.deepEqual(p.found.map((f) => f.id), [ID('f')]);
  assert.deepEqual([...foundClues([{ id: 'x', data: p }])], [ID('f')]);
});

test('ordre : réordonner (glisser) et déplacer (clavier)', () => {
  let p = applyOp(plan(), 'reorder', { ids: ['sccc', 'saaa'] }).data;
  assert.deepEqual(p.scenes.map((s) => s.id), ['sccc', 'saaa', 'sbbb']);
  assert.equal(applyOp(p, 'reorder', { ids: ['sccc', 'sccc'] }).error, 'bad_order');
  assert.equal(applyOp(p, 'reorder', { ids: ['snope'] }).error, 'bad_order');
  p = applyOp(p, 'move', { scene: 'sbbb', to: 0 }).data;
  assert.deepEqual(p.scenes.map((s) => s.id), ['sbbb', 'sccc', 'saaa']);
  p = applyOp(p, 'move', { scene: 'sbbb', to: 99 }).data;
  assert.deepEqual(p.scenes.map((s) => s.id), ['sccc', 'saaa', 'sbbb']);
});

test('glissement : ce qui n’a pas été joué part en tête du plan suivant, avec les indices pas trouvés', () => {
  let p = applyOp(plan(), 'start', { scene: 'saaa' }, T0).data;
  p = applyOp(p, 'skip', { scene: 'sbbb' }, at(1)).data;
  p = applyOp(p, 'found', { clue: ID('f') }, at(2)).data;
  // la taverne est jouée, l'indice c n'a pas été trouvé ; le pont est passé ; la crypte n'a pas été jouée
  p = applyOp(p, 'next', {}, at(30)).data; // la crypte commence
  const dst = cleanPlan({ scenes: [{ id: 'sccc', title: 'Déjà là' }], clues: [] });
  const r = slipPlan(p, dst, { source: { id: ID('A'), title: 'Soirée 4' }, target: { id: ID('B'), title: 'Soirée 5' }, now: at(60), revealed: new Set() });
  // par défaut : à jouer et en cours (pas les scènes passées)
  assert.equal(r.moved.length, 1);
  assert.notEqual(r.moved[0], 'sccc', 'identifiant déjà pris dans le plan cible : renouvelé');
  assert.equal(r.target.scenes[0].title, 'La crypte');
  assert.equal(r.target.scenes[0].status, 'todo');
  assert.equal(r.target.scenes[0].spent, 0);
  assert.deepEqual(r.target.scenes[0].from, { id: ID('A'), title: 'Soirée 4' });
  assert.equal(r.target.scenes[1].title, 'Déjà là');
  assert.deepEqual(r.clues, [ID('c')], 'l’indice de la taverne jouée, pas trouvé ; d voyage avec sa scène ; f a été trouvé');
  assert.deepEqual(r.target.clues, [ID('c')]);
  assert.equal(r.source.status, 'closed');
  assert.equal(r.source.current, null);
  assert.deepEqual(r.source.scenes.map((s) => s.status), ['played', 'skipped', 'slipped']);
  assert.deepEqual(r.source.scenes[2].to, { id: ID('B'), title: 'Soirée 5' });
  assert.ok(r.source.scenes[2].spent >= 1800);
  assert.deepEqual(r.source.to, { id: ID('B'), title: 'Soirée 5' });
  assert.deepEqual(r.target.from, { id: ID('A'), title: 'Soirée 4' });
  // choix explicite des scènes, indice déjà publié (révélé) qui ne glisse pas, sans les indices
  const r2 = slipPlan(p, cleanPlan({}), { scenes: ['sbbb', 'sccc'], revealed: new Set([ID('c')]) });
  assert.deepEqual(r2.target.scenes.map((s) => s.title), ['Le pont', 'La crypte']);
  assert.deepEqual(r2.clues, []);
  const r3 = slipPlan(p, cleanPlan({}), { scenes: [], clues: false });
  assert.equal(r3.target.scenes.length, 0);
  assert.deepEqual(r3.target.clues, []);
  assert.deepEqual(unplayed(p).map((s) => s.id), ['sbbb', 'sccc']);
});

test('indices à placer : où chaque indice peut apparaître (plusieurs scènes), placer dans des scènes', () => {
  const a = plan();
  const b = cleanPlan({ scenes: [{ id: 'sddd', clues: [ID('c')] }, { id: 'seee', status: 'slipped', clues: [ID('d')] }] });
  const closed = cleanPlan({ status: 'closed', clues: [ID('g')] });
  const m = cluePlaces([{ id: 'A', data: a }, { id: 'B', data: b }, { id: 'C', data: closed }]);
  assert.deepEqual(m.get(ID('c')), [{ plan: 'A', scene: 'saaa' }, { plan: 'B', scene: 'sddd' }]);
  assert.deepEqual(m.get(ID('d')), [{ plan: 'A', scene: 'sccc' }], 'une scène glissée ne compte pas');
  assert.deepEqual(m.get(ID('f')), [{ plan: 'A', scene: null }]);
  assert.equal(m.get(ID('g')), undefined, 'plan clos');
  const r = placeClue(a, ID('c'), [{ scene: 'sbbb' }, { scene: 'sccc' }, { scene: null }]);
  assert.deepEqual(r.data.scenes.map((s) => s.clues.includes(ID('c'))), [false, true, true]);
  assert.ok(r.data.clues.includes(ID('c')));
  const none = placeClue(r.data, ID('c'), []);
  assert.ok(!allLinks(none.data).has(ID('c')));
  const full = cleanPlan({ scenes: [{ id: 'sfff', clues: Array.from({ length: LIMITS.clues }, (_, i) => String(i).padStart(12, 'k')) }] });
  assert.equal(placeClue(full, ID('c'), [{ scene: 'sfff' }]).error, 'too_many');
  assert.equal(fmtSpent(2700), '45 min');
  assert.equal(fmtSpent(3900), '1 h 05');
});
